-- Migração 002: papéis/permissões, pets, agendamentos e produtos.
--
-- Para o banco que já está no ar (Neon em produção), onde as tabelas
-- newsletter, customers e customer_sessions já existem com dados.
-- Para instalação nova, use db/schema.sql, que já traz a estrutura
-- completa; esta migração não é necessária lá.
--
-- Como aplicar (exemplo com o Neon), ANTES de subir o backend novo:
--   psql "$DATABASE_URL" -f backend/db/migrations/002-papeis-pets-agendamentos-produtos.sql
--
-- É idempotente (pode rodar mais de uma vez) e NÃO apaga dados: só
-- adiciona colunas/tabelas/índices e relaxa o CPF para aceitar NULL.
-- Depois dela, promova a conta da dona com scripts/promover-dono.js.

-- ==========================================================
-- Contas ganham papel e situação (ativo/inativo)
-- ==========================================================
-- Contas que já existem viram "cliente" ativo, que é o que elas são hoje.
ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS role VARCHAR(20) NOT NULL DEFAULT 'cliente';

ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS ativo BOOLEAN NOT NULL DEFAULT TRUE;

-- CHECK do papel, adicionado só se ainda não existir (o PostgreSQL não
-- tem "ADD CONSTRAINT IF NOT EXISTS").
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'customers_role_check'
          AND conrelid = 'customers'::regclass
    ) THEN
        ALTER TABLE customers
            ADD CONSTRAINT customers_role_check
            CHECK (role IN ('cliente', 'funcionario', 'dono'));
    END IF;
END $$;

-- Funcionário pode não ter CPF cadastrado. O cadastro público de cliente
-- continua exigindo CPF na API; isto só relaxa a coluna no banco.
ALTER TABLE customers
    ALTER COLUMN cpf DROP NOT NULL;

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
