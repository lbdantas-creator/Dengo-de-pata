-- Estrutura do banco de dados da Dengo de Pata.
--
-- Como aplicar (exemplo com o Neon):
--   psql "$DATABASE_URL" -f backend/db/schema.sql
--
-- Este arquivo é idempotente: pode ser executado mais de uma vez sem erro.
-- Atenção: "CREATE TABLE IF NOT EXISTS" NÃO altera tabelas que já existem.
-- Para um banco que já está no ar (produção no Neon), aplique a migração
-- da fase correspondente em db/migrations/, que altera as tabelas
-- existentes sem apagar dados. Este arquivo é a foto completa da
-- estrutura para instalações novas.

-- ==========================================================
-- Newsletter: cadastros do formulário do site
-- ==========================================================
CREATE TABLE IF NOT EXISTS newsletter (
    id          BIGSERIAL PRIMARY KEY,
    nome        VARCHAR(100) NOT NULL,
    email       VARCHAR(254) NOT NULL,
    whatsapp    VARCHAR(30),
    -- Somente as preferências oferecidas no formulário do site.
    preferencia VARCHAR(50) CHECK (
        preferencia IS NULL OR preferencia IN (
            'bem-estar-e-cuidados',
            'novidades-da-marca',
            'conteudos'
        )
    ),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- Um cadastro por e-mail; a API responde 409 quando ele se repete.
    CONSTRAINT newsletter_email_unique UNIQUE (email)
);

-- ==========================================================
-- Contas: clientes, funcionários e dono
-- ==========================================================
-- Todas as contas moram na mesma tabela; o que muda é o papel (role):
-- - cliente: cadastro público pelo site, sempre com CPF;
-- - funcionario: criado pelo dono, CPF opcional;
-- - dono: promovido uma única vez fora do site
--   (scripts/promover-dono.js).
-- Conta inativa (ativo = FALSE) não consegue entrar e perde as sessões;
-- é assim que um funcionário que sai da equipe perde o acesso.
CREATE TABLE IF NOT EXISTS customers (
    id            BIGSERIAL PRIMARY KEY,
    full_name     VARCHAR(100) NOT NULL,
    -- Opcional no banco porque funcionário pode não ter CPF cadastrado.
    -- O cadastro público de cliente continua exigindo CPF na API.
    cpf           CHAR(11),
    email         VARCHAR(254) NOT NULL,
    -- Somente o hash bcrypt da senha, nunca a senha em si.
    password_hash TEXT NOT NULL,
    whatsapp      VARCHAR(30) NOT NULL,
    role          VARCHAR(20) NOT NULL DEFAULT 'cliente'
        CHECK (role IN ('cliente', 'funcionario', 'dono')),
    ativo         BOOLEAN NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- O nome desta constraint é usado pela API para distinguir, na resposta
    -- 409, um CPF duplicado de um e-mail duplicado. CPFs nulos não
    -- conflitam entre si no PostgreSQL.
    CONSTRAINT customers_cpf_unique UNIQUE (cpf),
    CONSTRAINT customers_email_unique UNIQUE (email)
);

-- O login busca por LOWER(email); este índice acelera essa consulta.
CREATE INDEX IF NOT EXISTS customers_email_lower_idx
    ON customers (LOWER(email));

-- ==========================================================
-- Sessões de login dos clientes
-- ==========================================================
CREATE TABLE IF NOT EXISTS customer_sessions (
    id          BIGSERIAL PRIMARY KEY,
    customer_id BIGINT NOT NULL
        REFERENCES customers (id) ON DELETE CASCADE,
    -- Somente o hash SHA-256 do token; o token em si fica no cookie.
    token_hash  CHAR(64) NOT NULL,
    expires_at  TIMESTAMPTZ NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT customer_sessions_token_hash_unique UNIQUE (token_hash)
);

-- Acelera a busca das sessões de um cliente (limpeza e teto de sessões).
CREATE INDEX IF NOT EXISTS customer_sessions_customer_id_idx
    ON customer_sessions (customer_id);

-- Acelera a remoção de sessões expiradas.
CREATE INDEX IF NOT EXISTS customer_sessions_expires_at_idx
    ON customer_sessions (expires_at);

-- ==========================================================
-- Pets dos clientes
-- ==========================================================
-- Excluir um pet é arquivar (ativo = FALSE), para o histórico de
-- agendamentos continuar fazendo sentido.
CREATE TABLE IF NOT EXISTS pets (
    id                BIGSERIAL PRIMARY KEY,
    customer_id       BIGINT NOT NULL
        REFERENCES customers (id) ON DELETE CASCADE,
    nome              VARCHAR(80) NOT NULL,
    especie           VARCHAR(20) NOT NULL
        CHECK (especie IN ('Cachorro', 'Gato', 'Outro')),
    raca              VARCHAR(80),
    sexo              VARCHAR(10)
        CHECK (sexo IS NULL OR sexo IN ('Macho', 'Fêmea')),
    data_nascimento   DATE,
    peso_kg           NUMERIC(6, 2)
        CHECK (peso_kg IS NULL OR (peso_kg > 0 AND peso_kg <= 200)),
    informacoes_saude VARCHAR(1000),
    ativo             BOOLEAN NOT NULL DEFAULT TRUE,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Acelera a lista "meus pets" de cada cliente.
CREATE INDEX IF NOT EXISTS pets_customer_id_idx
    ON pets (customer_id);

-- ==========================================================
-- Agendamentos
-- ==========================================================
-- A tabela se chama appointments (inglês, como customers), mas a API
-- fala português: /api/agendamentos, com os campos servico, data_hora,
-- status e observacoes.
--
-- Regras: segunda a sábado, inícios de hora em hora das 08:00 às 17:00
-- em America/Bahia (validado na API, que conhece o fuso), um agendamento
-- ativo por serviço/horário (índice único parcial abaixo).
CREATE TABLE IF NOT EXISTS appointments (
    id          BIGSERIAL PRIMARY KEY,
    customer_id BIGINT NOT NULL
        REFERENCES customers (id) ON DELETE CASCADE,
    pet_id      BIGINT NOT NULL
        REFERENCES pets (id) ON DELETE CASCADE,
    servico     VARCHAR(60) NOT NULL CHECK (servico IN (
        'Banho e tosa',
        'Tosa higiênica',
        'Hidratação e estética',
        'Consulta veterinária',
        'Vacinação',
        'Creche/Day Care',
        'Adestramento'
    )),
    data_hora   TIMESTAMPTZ NOT NULL,
    status      VARCHAR(30) NOT NULL DEFAULT 'aguardando_confirmacao'
        CHECK (status IN (
            'aguardando_confirmacao',
            'confirmado',
            'concluido',
            'cancelado'
        )),
    observacoes VARCHAR(500),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Um agendamento ativo por serviço em cada horário. Cancelados saem do
-- índice, liberando o horário para outra pessoa.
CREATE UNIQUE INDEX IF NOT EXISTS appointments_servico_horario_ativo_unique
    ON appointments (servico, data_hora)
    WHERE status <> 'cancelado';

-- Acelera "meus agendamentos" e a agenda da equipe por data/status.
CREATE INDEX IF NOT EXISTS appointments_customer_id_idx
    ON appointments (customer_id);

CREATE INDEX IF NOT EXISTS appointments_data_hora_idx
    ON appointments (data_hora);

CREATE INDEX IF NOT EXISTS appointments_status_idx
    ON appointments (status);

-- ==========================================================
-- Produtos da loja
-- ==========================================================
-- Funcionário cadastra/edita e marca se tem ou não tem
-- (disponivel/estoque); preço só o dono define. Produto sem preço é
-- "aguardando precificação" e nunca pode estar publicado.
--
-- Modelo da "Central do lojista": cada linha pode representar uma
-- variação (ex.: a mesma ração em 1kg e em 3kg são duas linhas), cada
-- uma com seu tamanho_volume e sua quantidade em estoque. Agrupar
-- variações sob um produto pai fica para uma fase futura.
CREATE TABLE IF NOT EXISTS products (
    id             BIGSERIAL PRIMARY KEY,
    nome           VARCHAR(120) NOT NULL,
    marca          VARCHAR(80),
    categoria      VARCHAR(60) NOT NULL,
    -- Para quem é o produto, como nos filtros da Central do lojista.
    para           VARCHAR(20)
        CHECK (para IS NULL OR para IN ('caes', 'gatos', 'caes_e_gatos')),
    -- Tamanho/volume da variação, como texto livre: 1kg, 500ml, P/M/G...
    tamanho_volume VARCHAR(40),
    descricao      VARCHAR(1000),
    -- Preço em centavos (8990 = R$ 89,90), para não ter erro de
    -- arredondamento de ponto flutuante com dinheiro.
    preco_centavos INTEGER
        CHECK (preco_centavos IS NULL OR preco_centavos >= 0),
    -- Caminho ou URL da foto. Upload de arquivo entra numa fase futura.
    imagem_url     VARCHAR(500),
    disponivel     BOOLEAN NOT NULL DEFAULT FALSE,
    -- Quantidade em estoque DESTA variação.
    estoque        INTEGER NOT NULL DEFAULT 0 CHECK (estoque >= 0),
    publicado      BOOLEAN NOT NULL DEFAULT FALSE,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT products_publicado_exige_preco
        CHECK (publicado = FALSE OR preco_centavos IS NOT NULL)
);

-- Acelera a vitrine pública (publicados) e a fila de precificação.
CREATE INDEX IF NOT EXISTS products_publicado_idx
    ON products (publicado);

CREATE INDEX IF NOT EXISTS products_sem_preco_idx
    ON products (preco_centavos)
    WHERE preco_centavos IS NULL;
