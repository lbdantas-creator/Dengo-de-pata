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
    -- Double opt-in (migração 015): a inscrição só vale depois de
    -- confirmar pelo link do e-mail. Token de confirmação vale 48h
    -- e é de uso único; o de descadastro não tem prazo e morre ao
    -- descadastrar. Só os hashes ficam guardados.
    status      VARCHAR(20) NOT NULL DEFAULT 'pendente'
        CHECK (status IN ('pendente', 'confirmado', 'descadastrado')),
    confirmado_em TIMESTAMPTZ,
    descadastrado_em TIMESTAMPTZ,
    token_confirmacao_hash CHAR(64),
    token_confirmacao_expira_em TIMESTAMPTZ,
    token_descadastro_hash CHAR(64),

    -- Um cadastro por e-mail. A API responde genérico tanto para
    -- e-mail novo quanto repetido (anti-enumeração).
    CONSTRAINT newsletter_email_unique UNIQUE (email)
);

CREATE UNIQUE INDEX IF NOT EXISTS newsletter_token_confirmacao_unique
    ON newsletter (token_confirmacao_hash)
    WHERE token_confirmacao_hash IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS newsletter_token_descadastro_unique
    ON newsletter (token_descadastro_hash)
    WHERE token_descadastro_hash IS NOT NULL;

-- ==========================================================
-- Contas: clientes, funcionários e dono
-- ==========================================================
-- Todas as contas moram na mesma tabela; o que muda é o papel (role):
-- - cliente: cadastro público pelo site, sempre com CPF;
-- - funcionario: criado pelo dono, CPF opcional;
-- - dono: promovido uma única vez fora do site
--   (scripts/promover-dono.js);
-- - veterinario: criado pela dona e vinculado a um cadastro em
--   veterinarians (veterinarian_id, migração 016).
-- Conta inativa (ativo = FALSE) não consegue entrar e perde as sessões;
-- é assim que um funcionário que sai da equipe perde o acesso.
CREATE TABLE IF NOT EXISTS customers (
    id            BIGSERIAL PRIMARY KEY,
    full_name     VARCHAR(100) NOT NULL,
    -- Opcional no banco porque funcionário pode não ter CPF cadastrado.
    -- O cadastro público de cliente continua exigindo CPF na API.
    -- Com CPF_HMAC_KEY configurada, o CPF não fica em texto: cpf fica
    -- NULL e valem cpf_hash/cpf_ultimos_digitos abaixo. A coluna cpf
    -- continua existindo para cadastros antigos ainda não migrados
    -- (scripts/migrar-cpf.js) e para o modo sem chave.
    cpf           CHAR(11),
    -- HMAC-SHA256 dos 11 dígitos do CPF (chave CPF_HMAC_KEY do
    -- ambiente). Detecta duplicidade sem guardar o CPF em texto.
    cpf_hash      CHAR(64),
    -- Os 4 últimos dígitos do CPF, só para exibição mascarada à
    -- equipe ("***.***.472-5"). Nunca o CPF completo na API.
    cpf_ultimos_digitos CHAR(4),
    email         VARCHAR(254) NOT NULL,
    -- Somente o hash bcrypt da senha, nunca a senha em si.
    password_hash TEXT NOT NULL,
    whatsapp      VARCHAR(30) NOT NULL,
    role          VARCHAR(20) NOT NULL DEFAULT 'cliente'
        CONSTRAINT customers_role_veterinario_check
        CHECK (role IN (
            'cliente', 'funcionario', 'dono', 'veterinario'
        )),
    -- Vínculo do acesso do veterinário (migração 016): obrigatório
    -- só no papel veterinario, proibido nos demais. A FK entra
    -- depois da tabela veterinarians, mais abaixo neste arquivo.
    veterinarian_id BIGINT,
    CONSTRAINT customers_veterinario_vinculo_check
        CHECK (
            (role = 'veterinario' AND veterinarian_id IS NOT NULL)
            OR (role <> 'veterinario' AND veterinarian_id IS NULL)
        ),
    ativo         BOOLEAN NOT NULL DEFAULT TRUE,
    -- Preferências de comunicação (ofertas), migração 011.
    -- Padrão LGPD (opt-in): DESLIGADAS por padrão; só ligam quando
    -- o próprio cliente salva na tela de notificações do Clube
    -- (PATCH /api/preferencias-comunicacao) e pode desligar quando
    -- quiser. O carimbo guarda a última mexida (registro do
    -- consentimento/revogação); NULL = nunca mexeu.
    ofertas_email    BOOLEAN NOT NULL DEFAULT FALSE,
    ofertas_whatsapp BOOLEAN NOT NULL DEFAULT FALSE,
    preferencias_comunicacao_atualizadas_em TIMESTAMPTZ,
    -- Verificação de e-mail (migração 015): NULL = ainda não
    -- confirmou pelo link. A conta funciona sem verificar; o
    -- status fica visível no perfil, com reenvio. Funcionário
    -- nasce verificado (criado pelo dono) e conta antiga foi
    -- marcada verificada pela migração.
    email_verificado_em TIMESTAMPTZ,
    -- Exclusão LGPD (migração 015): carimbado quando a conta é
    -- anonimizada. Conta anonimizada não entra mais e some das
    -- listas da equipe. Excluir funcionário (migração 017) usa
    -- o mesmo carimbo, apagando os campos pessoais abaixo.
    anonimizado_em TIMESTAMPTZ,
    -- Cadastro completo do funcionário (migração 017), tudo
    -- opcional e só visível para a dona: foto (data URL
    -- validada na API), cargo, nascimento, início, endereço,
    -- contato de emergência e observações internas da dona.
    foto_url      TEXT,
    cargo         VARCHAR(80),
    data_nascimento DATE,
    data_inicio   DATE,
    endereco_cep  VARCHAR(8)
        CONSTRAINT customers_endereco_cep_check
        CHECK (endereco_cep IS NULL
               OR endereco_cep ~ '^[0-9]{8}$'),
    endereco_rua  VARCHAR(160),
    endereco_numero VARCHAR(20),
    endereco_complemento VARCHAR(80),
    endereco_bairro VARCHAR(80),
    endereco_cidade VARCHAR(80),
    endereco_uf   CHAR(2)
        CONSTRAINT customers_endereco_uf_check
        CHECK (endereco_uf IS NULL
               OR endereco_uf ~ '^[A-Z]{2}$'),
    contato_emergencia_nome VARCHAR(100),
    contato_emergencia_telefone VARCHAR(30),
    observacoes_internas VARCHAR(1000),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- CPFs nulos não conflitam entre si no PostgreSQL. No cadastro
    -- público, duplicidade de CPF ou de e-mail responde a mesma
    -- mensagem genérica (anti-enumeração).
    CONSTRAINT customers_cpf_unique UNIQUE (cpf),
    CONSTRAINT customers_email_unique UNIQUE (email)
);

-- O login busca por LOWER(email); este índice acelera essa consulta.
CREATE INDEX IF NOT EXISTS customers_email_lower_idx
    ON customers (LOWER(email));

-- Um CPF (hash) por conta. Parcial porque contas sem hash (sem CPF ou
-- ainda não migradas) não devem conflitar entre si.
CREATE UNIQUE INDEX IF NOT EXISTS customers_cpf_hash_unique
    ON customers (cpf_hash)
    WHERE cpf_hash IS NOT NULL;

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
-- Tokens de redefinição de senha (link enviado por e-mail)
-- ==========================================================
CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id          BIGSERIAL PRIMARY KEY,
    customer_id BIGINT NOT NULL
        REFERENCES customers (id) ON DELETE CASCADE,
    -- Somente o hash SHA-256 do token; o token em si vai no link do
    -- e-mail e nunca fica guardado.
    token_hash  CHAR(64) NOT NULL,
    -- O link vale por 1 hora a partir do pedido.
    expires_at  TIMESTAMPTZ NOT NULL,
    -- Preenchido quando o token é usado (ou invalidado por um pedido
    -- novo): link usado não funciona de novo.
    used_at     TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT password_reset_tokens_token_hash_unique
        UNIQUE (token_hash)
);

-- Acelera invalidar os links anteriores de uma conta.
CREATE INDEX IF NOT EXISTS password_reset_tokens_customer_id_idx
    ON password_reset_tokens (customer_id);

-- Acelera a limpeza dos tokens vencidos.
CREATE INDEX IF NOT EXISTS password_reset_tokens_expires_at_idx
    ON password_reset_tokens (expires_at);

-- ==========================================================
-- Tokens de verificação de e-mail (link enviado no cadastro)
-- ==========================================================
CREATE TABLE IF NOT EXISTS email_verification_tokens (
    id          BIGSERIAL PRIMARY KEY,
    customer_id BIGINT NOT NULL
        REFERENCES customers (id) ON DELETE CASCADE,
    -- Somente o hash SHA-256 do token; o token em si vai no link.
    token_hash  CHAR(64) NOT NULL,
    -- O link vale por 24 horas a partir do pedido.
    expires_at  TIMESTAMPTZ NOT NULL,
    used_at     TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT email_verification_tokens_token_hash_unique
        UNIQUE (token_hash)
);

CREATE INDEX IF NOT EXISTS email_verification_tokens_customer_id_idx
    ON email_verification_tokens (customer_id);

CREATE INDEX IF NOT EXISTS email_verification_tokens_expires_at_idx
    ON email_verification_tokens (expires_at);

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
    -- Foto do pet enviada pelo cliente (data URL de imagem,
    -- redimensionada no navegador e validada na API).
    foto_url          TEXT,
    -- Modelo de avatar por raça (ilustração do site), usado
    -- quando o pet não tem foto. Lista validada na API.
    avatar_modelo     VARCHAR(40),
    ativo             BOOLEAN NOT NULL DEFAULT TRUE,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Acelera a lista "meus pets" de cada cliente.
CREATE INDEX IF NOT EXISTS pets_customer_id_idx
    ON pets (customer_id);

-- ==========================================================
-- Veterinários
-- ==========================================================
-- Cadastrados pela dona (nome, especialidade, valor da consulta,
-- modalidade e grade de horários de cada um). O cliente escolhe o
-- veterinário ao agendar uma Consulta veterinária; desativado
-- (ativo = FALSE) some da lista de escolha, mas a linha continua
-- para o histórico de consultas apontar para ele. Nenhum
-- veterinário vem semeado: quem cadastra é a dona.
CREATE TABLE IF NOT EXISTS veterinarians (
    id                      BIGSERIAL PRIMARY KEY,
    nome                    VARCHAR(120) NOT NULL,
    especialidade           VARCHAR(120) NOT NULL,
    -- Valor da consulta em centavos (15000 = R$ 150,00), para não
    -- ter erro de arredondamento de ponto flutuante com dinheiro.
    valor_consulta_centavos INTEGER NOT NULL
        CHECK (valor_consulta_centavos > 0),
    ativo                   BOOLEAN NOT NULL DEFAULT TRUE,
    -- Posição na lista de escolha (menor aparece primeiro).
    ordem                   INTEGER NOT NULL DEFAULT 0,
    -- Como ele atende: presencial, teleconsulta ou os dois.
    modalidade              VARCHAR(20) NOT NULL DEFAULT 'presencial'
        CONSTRAINT veterinarians_modalidade_check
        CHECK (modalidade IN ('presencial', 'teleconsulta', 'ambos')),
    -- Grade de horários da consulta: objeto dia -> horas cheias de
    -- início, {"1":[8,9,10]} com 1 = segunda e 6 = sábado.
    -- Vazia ({}) é a grade padrão de segunda a sábado, 08:00-17:00.
    horarios                JSONB NOT NULL DEFAULT '{}',
    -- WhatsApp do veterinário (migração 016): opcional no
    -- cadastro, obrigatório para criar o acesso e para os avisos
    -- de presença. Nunca sai na vitrine pública.
    whatsapp                VARCHAR(30),
    crmv                    VARCHAR(40),
    -- Link padrão de teleconsulta (https); a consulta pode ter o
    -- seu próprio, que prevalece.
    link_teleconsulta_padrao TEXT,
    -- Assinatura do próprio veterinário (migração 018): data URL
    -- PNG/JPEG/WebP de até cerca de 300 KB, para a receita
    -- impressa. Nunca sai na vitrine pública nem para
    -- funcionário; só o próprio veterinário altera.
    assinatura_url          TEXT
        CONSTRAINT veterinarians_assinatura_url_check
        CHECK (
            assinatura_url IS NULL
            OR (
                length(assinatura_url) <= 450000
                AND assinatura_url LIKE 'data:image/%;base64,%'
            )
        ),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Acelera a vitrine pública (ativos, na ordem de exibição).
CREATE INDEX IF NOT EXISTS veterinarians_ativo_ordem_idx
    ON veterinarians (ativo, ordem, nome);

-- Vínculo do acesso do veterinário (migração 016): a FK só pode
-- nascer depois das duas tabelas. Um acesso por veterinário.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'customers_veterinarian_id_fkey'
    ) THEN
        ALTER TABLE customers
            ADD CONSTRAINT customers_veterinarian_id_fkey
            FOREIGN KEY (veterinarian_id)
            REFERENCES veterinarians (id) ON DELETE RESTRICT;
    END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS customers_veterinarian_id_unique
    ON customers (veterinarian_id)
    WHERE veterinarian_id IS NOT NULL;

-- ==========================================================
-- Agendamentos
-- ==========================================================
-- A tabela se chama appointments (inglês, como customers), mas a API
-- fala português: /api/agendamentos, com os campos servico, data_hora,
-- status e observacoes.
--
-- Regras: segunda a sábado, inícios de hora em hora das 08:00 às 17:00
-- em America/Bahia (validado na API, que conhece o fuso), um agendamento
-- ativo por horário (índices únicos parciais abaixo: consulta com
-- veterinário é única por veterinário+horário; os demais, por
-- serviço+horário). Consulta veterinária guarda o veterinário
-- escolhido, uma foto do valor dele e a modalidade na hora de agendar
-- (veterinario_id/valor_consulta_centavos/modalidade_consulta, NULL nos
-- outros serviços e em consulta sem veterinário ativo cadastrado).
CREATE TABLE IF NOT EXISTS appointments (
    id          BIGSERIAL PRIMARY KEY,
    customer_id BIGINT NOT NULL
        REFERENCES customers (id) ON DELETE CASCADE,
    pet_id      BIGINT NOT NULL
        REFERENCES pets (id) ON DELETE CASCADE,
    -- Nome do serviço agendado: um dos canônicos ou um serviço novo
    -- cadastrado pela dona na Central (validado na API contra a
    -- tabela services, só ativos). Sem CHECK de lista fechada.
    servico     VARCHAR(120) NOT NULL,
    -- Vínculo com o serviço agendado (migração 017). O nome
    -- acima e o valor abaixo são a foto do agendamento: excluir
    -- ou inativar o serviço não muda o histórico.
    servico_id  BIGINT,
    data_hora   TIMESTAMPTZ NOT NULL,
    status      VARCHAR(30) NOT NULL DEFAULT 'aguardando_confirmacao'
        CHECK (status IN (
            'aguardando_confirmacao',
            'confirmado',
            'concluido',
            'cancelado'
        )),
    observacoes VARCHAR(500),
    veterinario_id BIGINT
        CONSTRAINT appointments_veterinario_id_fkey
        REFERENCES veterinarians (id) ON DELETE SET NULL,
    valor_consulta_centavos INTEGER
        CONSTRAINT appointments_valor_consulta_centavos_check
        CHECK (valor_consulta_centavos IS NULL
               OR valor_consulta_centavos > 0),
    modalidade_consulta VARCHAR(20)
        CONSTRAINT appointments_modalidade_consulta_check
        CHECK (modalidade_consulta IS NULL
               OR modalidade_consulta IN ('presencial', 'teleconsulta')),
    -- Foto do preço do serviço na hora de agendar (migração 015),
    -- para todos os serviços: é ela que os pontos do Clube usam.
    -- NULL em agendamento antigo sem foto ou sem valor calculável
    -- (ex.: pet sem peso em serviço por porte).
    valor_servico_centavos INTEGER
        CONSTRAINT appointments_valor_servico_centavos_check
        CHECK (valor_servico_centavos IS NULL
               OR valor_servico_centavos > 0),
    -- Teleconsulta, presença e lembretes (migração 016): link
    -- próprio da consulta (sem ele vale o padrão do veterinário),
    -- presença confirmada uma única vez e consentimento dos
    -- lembretes por WhatsApp com carimbo (só consulta grava).
    link_teleconsulta TEXT,
    presenca_confirmada_em TIMESTAMPTZ,
    presenca_confirmada_via VARCHAR(30)
        CONSTRAINT appointments_presenca_via_check
        CHECK (
            presenca_confirmada_via IS NULL
            OR presenca_confirmada_via IN (
                'whatsapp_botao', 'link_confirmacao', 'clube'
            )
        ),
    lembretes_whatsapp_consentidos BOOLEAN NOT NULL DEFAULT FALSE,
    lembretes_whatsapp_consentimento_em TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Anti-duplicidade de horário. Consulta com veterinário é única por
-- veterinário+horário (dois veterinários podem atender no mesmo
-- horário, o mesmo não pode ter duas consultas); os demais
-- agendamentos são únicos por serviço+horário. Cancelados saem dos
-- índices, liberando o horário para outra pessoa.
CREATE UNIQUE INDEX IF NOT EXISTS appointments_veterinario_horario_ativo_unique
    ON appointments (veterinario_id, data_hora)
    WHERE status <> 'cancelado' AND veterinario_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS appointments_servico_horario_ativo_unique
    ON appointments (servico, data_hora)
    WHERE status <> 'cancelado' AND veterinario_id IS NULL;

-- Acelera "meus agendamentos" e a agenda da equipe por data/status.
CREATE INDEX IF NOT EXISTS appointments_customer_id_idx
    ON appointments (customer_id);

CREATE INDEX IF NOT EXISTS appointments_data_hora_idx
    ON appointments (data_hora);

CREATE INDEX IF NOT EXISTS appointments_status_idx
    ON appointments (status);

CREATE INDEX IF NOT EXISTS appointments_veterinario_id_idx
    ON appointments (veterinario_id);

CREATE INDEX IF NOT EXISTS appointments_servico_id_idx
    ON appointments (servico_id);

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
    -- Peso/dimensões de envio (migração 017), opcionais no
    -- cadastro e necessários para cotar PAC/SEDEX.
    peso_g         INTEGER,
    altura_cm      INTEGER,
    largura_cm     INTEGER,
    comprimento_cm INTEGER,
    CONSTRAINT products_medidas_envio_check CHECK (
        (peso_g IS NULL OR peso_g BETWEEN 1 AND 30000)
        AND (altura_cm IS NULL OR altura_cm BETWEEN 1 AND 105)
        AND (largura_cm IS NULL OR largura_cm BETWEEN 1 AND 105)
        AND (comprimento_cm IS NULL
             OR comprimento_cm BETWEEN 1 AND 105)
    ),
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

-- ==========================================================
-- Pedidos da loja
-- ==========================================================
-- O pedido nasce aguardando a confirmação da loja, sem reservar
-- estoque. Ao confirmar, a API baixa o estoque de cada item uma única
-- vez (estoque_baixado marca que a baixa já aconteceu); recusar não
-- mexe no estoque e cancelar depois da confirmação devolve.
--
-- Pagamento nesta fase é combinado: Pix após a loja confirmar ou pagar
-- na retirada. Não há cobrança online.
CREATE TABLE IF NOT EXISTS orders (
    id                    BIGSERIAL PRIMARY KEY,
    customer_id           BIGINT NOT NULL
        REFERENCES customers (id) ON DELETE CASCADE,
    status                VARCHAR(30) NOT NULL
        DEFAULT 'aguardando_confirmacao'
        CHECK (status IN (
            'aguardando_confirmacao',
            'confirmado',
            'preparando',
            'pronto_retirada',
            'saiu_entrega',
            'concluido',
            'recusado',
            'cancelado'
        )),
    recebimento           VARCHAR(20) NOT NULL
        CHECK (recebimento IN ('retirada', 'entrega')),
    pagamento             VARCHAR(30) NOT NULL
        CHECK (pagamento IN (
            'pix_apos_confirmacao',
            'pagar_na_retirada'
        )),
    -- Valores em centavos, calculados pelo servidor a partir do banco.
    subtotal_centavos     INTEGER NOT NULL CHECK (subtotal_centavos >= 0),
    frete_centavos        INTEGER NOT NULL DEFAULT 0
        CHECK (frete_centavos >= 0),
    -- Distância de rota (km, 2 casas) usada na conta do frete por
    -- quilômetro. NULL em retirada e em pedidos antigos (antes da
    -- migração 006).
    distancia_entrega_km  NUMERIC(8,2)
        CHECK (distancia_entrega_km IS NULL
               OR distancia_entrega_km >= 0),
    total_centavos        INTEGER NOT NULL CHECK (total_centavos >= 0),
    -- Endereço só em pedido de entrega; retirada guarda NULL.
    endereco_cep          CHAR(8),
    endereco_rua          VARCHAR(120),
    endereco_numero       VARCHAR(20),
    endereco_complemento  VARCHAR(80),
    endereco_bairro       VARCHAR(80),
    endereco_cidade       VARCHAR(80),
    -- Envio nacional (migração 017): método, snapshot da
    -- cotação recalculada no fechamento, rastreio informado
    -- pela equipe e endereço de envio completo.
    metodo_envio          VARCHAR(30)
        CONSTRAINT orders_metodo_envio_check
        CHECK (metodo_envio IS NULL OR metodo_envio IN (
            'retirada', 'entrega_local',
            'correios_pac', 'correios_sedex'
        )),
    provedor_envio        VARCHAR(30),
    transportadora        VARCHAR(60),
    servico_envio         VARCHAR(30),
    frete_prazo_dias_uteis INTEGER,
    frete_data_prevista   DATE,
    cep_origem_envio      VARCHAR(8),
    peso_envio_g          INTEGER,
    altura_envio_cm       INTEGER,
    largura_envio_cm      INTEGER,
    comprimento_envio_cm  INTEGER,
    codigo_rastreio       VARCHAR(30),
    status_envio          VARCHAR(30)
        CONSTRAINT orders_status_envio_check
        CHECK (status_envio IS NULL OR status_envio IN (
            'aguardando_postagem', 'postado', 'em_transito',
            'saiu_para_entrega', 'entregue', 'devolvido',
            'extraviado'
        )),
    endereco_destinatario VARCHAR(100),
    endereco_uf           CHAR(2),
    endereco_referencia   VARCHAR(120),
    observacoes           VARCHAR(500),
    -- TRUE depois que a confirmação baixou o estoque; volta a FALSE se
    -- o cancelamento devolver. É a trava contra baixar/devolver duas
    -- vezes.
    estoque_baixado       BOOLEAN NOT NULL DEFAULT FALSE,
    -- Chave de idempotência enviada pelo cliente (migração 015):
    -- repetir o envio com a mesma chave devolve este pedido em
    -- vez de criar outro. NULL em pedido sem chave/antigo.
    chave_idempotencia    VARCHAR(120),
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT orders_entrega_exige_endereco CHECK (
        recebimento = 'retirada' OR (
            endereco_cep IS NOT NULL AND
            endereco_rua IS NOT NULL AND
            endereco_numero IS NOT NULL AND
            endereco_bairro IS NOT NULL AND
            endereco_cidade IS NOT NULL
        )
    ),
    CONSTRAINT orders_pagar_na_retirada CHECK (
        pagamento <> 'pagar_na_retirada' OR recebimento = 'retirada'
    )
);

-- Acelera "meus pedidos" e a fila de pedidos da equipe.
CREATE INDEX IF NOT EXISTS orders_customer_id_idx
    ON orders (customer_id);

CREATE INDEX IF NOT EXISTS orders_status_idx
    ON orders (status);

CREATE INDEX IF NOT EXISTS orders_created_at_idx
    ON orders (created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS orders_idempotencia_unique
    ON orders (customer_id, chave_idempotencia)
    WHERE chave_idempotencia IS NOT NULL;

-- Itens do pedido, com foto (snapshot) do produto no momento da
-- compra: nome, marca, tamanho e preço ficam guardados aqui, mesmo que
-- o produto mude depois. Se o produto for apagado do catálogo, o item
-- continua no histórico (product_id vira NULL).
CREATE TABLE IF NOT EXISTS order_items (
    id                       BIGSERIAL PRIMARY KEY,
    order_id                 BIGINT NOT NULL
        REFERENCES orders (id) ON DELETE CASCADE,
    product_id               BIGINT
        REFERENCES products (id) ON DELETE SET NULL,
    nome                     VARCHAR(120) NOT NULL,
    marca                    VARCHAR(80),
    tamanho_volume           VARCHAR(40),
    preco_unitario_centavos  INTEGER NOT NULL
        CHECK (preco_unitario_centavos >= 0),
    quantidade               INTEGER NOT NULL
        CHECK (quantidade >= 1 AND quantidade <= 99),
    created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS order_items_order_id_idx
    ON order_items (order_id);

CREATE INDEX IF NOT EXISTS order_items_product_id_idx
    ON order_items (product_id);

-- ==========================================================
-- Pontos do Clube Dengo (migrações 013 e 014)
-- ==========================================================
-- Regra da dona: 1 ponto a cada R$ 1 elegível gasto
-- (arredondando para baixo) e 100 pontos equivalem a R$ 10 de
-- desconto — mas o ponto só soma no saldo quando está
-- CONCLUÍDO. Compra concluída credita sobre o total do
-- pedido; consulta concluída, sobre o valor guardado no
-- agendamento (valor_consulta_centavos); qualquer outro
-- serviço concluído, sobre o preço da tabela services (fixo/
-- "a partir de" pelo tabelado, por porte pelo peso do pet).
-- Antes de concluir, os pontos ficam pendentes visíveis em
-- GET /api/pontos, sem somar. Como concluído é status final
-- de pedido e de agendamento, não há estorno no fluxo atual
-- (os tipos de estorno existem para uma transição futura e
-- para o histórico da regra antiga). O saldo do cliente é a
-- soma dos movimentos dele.
CREATE TABLE IF NOT EXISTS pontos_movimentos (
    id          BIGSERIAL PRIMARY KEY,
    customer_id BIGINT NOT NULL
        REFERENCES customers (id) ON DELETE CASCADE,
    -- Pedido que gerou o movimento; NULL nos movimentos de
    -- consulta e em ajustes futuros sem pedido. Se o pedido for
    -- apagado, o movimento continua no histórico.
    order_id    BIGINT
        REFERENCES orders (id) ON DELETE SET NULL,
    -- Agendamento que gerou o movimento (serviço concluído);
    -- NULL nos movimentos de compra. Se o agendamento for
    -- apagado, o movimento continua no histórico.
    appointment_id BIGINT
        CONSTRAINT pontos_movimentos_appointment_id_fkey
        REFERENCES appointments (id) ON DELETE SET NULL,
    tipo        VARCHAR(30) NOT NULL
        CONSTRAINT pontos_movimentos_tipo_check
        CHECK (tipo IN (
            'credito_compra', 'estorno_cancelamento',
            'credito_servico', 'estorno_servico'
        )),
    -- Crédito positivo, estorno negativo; zero não é movimento.
    pontos      INTEGER NOT NULL CHECK (pontos <> 0),
    descricao   VARCHAR(160) NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Um crédito e um estorno por pedido, no máximo (idempotência
-- da confirmação/cancelamento, junto do ON CONFLICT DO NOTHING).
CREATE UNIQUE INDEX IF NOT EXISTS pontos_movimentos_pedido_tipo_idx
    ON pontos_movimentos (order_id, tipo)
    WHERE order_id IS NOT NULL;

-- Um crédito (e um eventual estorno) por agendamento, no
-- máximo (idempotência da conclusão do serviço).
CREATE UNIQUE INDEX IF NOT EXISTS pontos_movimentos_agendamento_tipo_idx
    ON pontos_movimentos (appointment_id, tipo)
    WHERE appointment_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS pontos_movimentos_cliente_idx
    ON pontos_movimentos (customer_id, created_at DESC, id DESC);

-- ==========================================================
-- Áreas de entrega por CEP (LEGADO)
-- ==========================================================
-- O frete fixo por zona foi substituído pelo frete por quilômetro
-- (migração 006): a cotação e o pedido NÃO usam mais esta tabela.
-- Ela permanece para não apagar o cadastro/histórico das zonas; as
-- rotas de áreas continuam consultáveis na Central do lojista.
CREATE TABLE IF NOT EXISTS delivery_zones (
    id             BIGSERIAL PRIMARY KEY,
    nome           VARCHAR(80) NOT NULL,
    -- De 1 a 8 dígitos: "40" (região), "40210" (bairro), CEP inteiro...
    prefixo_cep    VARCHAR(8) NOT NULL
        CHECK (prefixo_cep ~ '^[0-9]{1,8}$'),
    -- Tarifa em centavos; 0 é entrega grátis.
    frete_centavos INTEGER NOT NULL DEFAULT 0
        CHECK (frete_centavos >= 0),
    prazo_min      INTEGER NOT NULL CHECK (prazo_min >= 1),
    ativo          BOOLEAN NOT NULL DEFAULT TRUE,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Um prefixo só pode ter uma área ativa por vez, para a cotação nunca
-- ficar ambígua entre duas áreas de mesmo prefixo.
CREATE UNIQUE INDEX IF NOT EXISTS delivery_zones_prefixo_ativo_unique
    ON delivery_zones (prefixo_cep)
    WHERE ativo = TRUE;

CREATE INDEX IF NOT EXISTS delivery_zones_prefixo_idx
    ON delivery_zones (prefixo_cep);

-- ==========================================================
-- Configurações da loja (linha única)
-- ==========================================================
-- Retirada na loja (ativa/orientação), o WhatsApp que recebe os
-- pedidos e o frete por quilômetro (base + valor por km a partir das
-- coordenadas da loja). O envio do pedido ao WhatsApp é um link wa.me
-- aberto pelo cliente depois de enviar o pedido, com o resumo da
-- compra — sem API oficial do WhatsApp e sem envio automático pelo
-- servidor. Frete é preço: só o dono altera.
CREATE TABLE IF NOT EXISTS store_settings (
    id                    INTEGER PRIMARY KEY CHECK (id = 1),
    -- Identidade da loja (migração 017): nome exibido no site e
    -- foto/logo (data URL validada na API; NULL = desenho
    -- padrão). Editados só pela dona na Central.
    nome_loja             VARCHAR(80) NOT NULL DEFAULT 'Dengo de Pata',
    logo_url              TEXT,
    -- Frete nacional (migração 017): Frenet principal, CEP de
    -- origem configurável pela dona (nasce vazio).
    correios_ativo        BOOLEAN NOT NULL DEFAULT FALSE,
    correios_cep_origem   VARCHAR(8)
        CONSTRAINT store_settings_correios_cep_origem_check
        CHECK (correios_cep_origem IS NULL
               OR correios_cep_origem ~ '^[0-9]{8}$'),
    correios_dias_preparo INTEGER NOT NULL DEFAULT 1,
    correios_taxa_embalagem_centavos INTEGER NOT NULL DEFAULT 0,
    provedor_frete_nacional VARCHAR(30) NOT NULL DEFAULT 'frenet'
        CONSTRAINT store_settings_provedor_frete_check
        CHECK (provedor_frete_nacional IN
               ('frenet', 'correios_direto')),
    CONSTRAINT store_settings_correios_preparo_check
        CHECK (correios_dias_preparo BETWEEN 0 AND 30
               AND correios_taxa_embalagem_centavos >= 0),
    retirada_ativa        BOOLEAN NOT NULL DEFAULT TRUE,
    retirada_orientacao   VARCHAR(500),
    -- Só dígitos, com DDI. Valor informado pela dona.
    whatsapp_loja         VARCHAR(13) NOT NULL DEFAULT '5574981119595'
        CHECK (whatsapp_loja ~ '^[0-9]{12,13}$'),
    -- Frete por quilômetro: R$ 8,00 de base + R$ 1,50/km (padrões
    -- aprovados pela dona; editáveis na Central do lojista).
    frete_base_centavos   INTEGER NOT NULL DEFAULT 800
        CHECK (frete_base_centavos >= 0),
    frete_por_km_centavos INTEGER NOT NULL DEFAULT 150
        CHECK (frete_por_km_centavos >= 0),
    -- Origem das entregas: coordenadas aproximadas do Shopping Barra
    -- (Av. Centenário, 2992, Salvador/BA), ponto de retirada.
    loja_latitude         DOUBLE PRECISION NOT NULL DEFAULT -13.0068,
    loja_longitude        DOUBLE PRECISION NOT NULL DEFAULT -38.5247,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO store_settings (id, whatsapp_loja)
VALUES (1, '5574981119595')
ON CONFLICT (id) DO NOTHING;

-- ==========================================================
-- Serviços com preços por porte
-- ==========================================================
-- Cada serviço precifica de um jeito só:
-- - por porte: preco_pequeno/medio/grande_centavos (banho, tosa...);
-- - fixo: preco_fixo_centavos (adestramento, R$ 100 a sessão
--   para todos os portes);
-- - "a partir de": preco_fixo_centavos com a_partir_de = TRUE
--   (consulta veterinária, a partir de R$ 100; vacinação, cujo
--   valor final depende da vacina).
-- cobrado_por diz a que o preço se refere: 'atendimento' (avulso),
-- 'diaria' (creche) ou 'sessao' (adestramento). especie diz para quem
-- o serviço é: 'caes', 'gatos' ou 'caes_e_gatos'. Serviço inativo
-- (ativo = FALSE) some da vitrine pública,
-- mas continua visível para a equipe. Preço só o dono altera.
CREATE TABLE IF NOT EXISTS services (
    id                      BIGSERIAL PRIMARY KEY,
    nome                    VARCHAR(80) NOT NULL,
    descricao               VARCHAR(1000),
    -- Para quem é o serviço, como nos filtros da Central do lojista.
    especie                 VARCHAR(20) NOT NULL DEFAULT 'caes_e_gatos'
        CHECK (especie IN ('caes', 'gatos', 'caes_e_gatos')),
    -- A que o preço se refere: atendimento avulso, diária ou sessão.
    cobrado_por             VARCHAR(20) NOT NULL DEFAULT 'atendimento'
        CHECK (cobrado_por IN ('atendimento', 'diaria', 'sessao')),
    -- Preços em centavos (4500 = R$ 45,00), para não ter erro de
    -- arredondamento de ponto flutuante com dinheiro.
    preco_pequeno_centavos  INTEGER
        CHECK (preco_pequeno_centavos IS NULL
            OR preco_pequeno_centavos >= 0),
    preco_medio_centavos    INTEGER
        CHECK (preco_medio_centavos IS NULL
            OR preco_medio_centavos >= 0),
    preco_grande_centavos   INTEGER
        CHECK (preco_grande_centavos IS NULL
            OR preco_grande_centavos >= 0),
    preco_fixo_centavos     INTEGER
        CHECK (preco_fixo_centavos IS NULL
            OR preco_fixo_centavos >= 0),
    a_partir_de             BOOLEAN NOT NULL DEFAULT FALSE,
    -- Duração típica em minutos, para a vitrine e a agenda.
    duracao_min             INTEGER
        CHECK (duracao_min IS NULL OR duracao_min > 0),
    ativo                   BOOLEAN NOT NULL DEFAULT TRUE,
    -- Posição na vitrine (menor aparece primeiro).
    ordem                   INTEGER NOT NULL DEFAULT 0,
    -- Foto do serviço (lateral do cartão na página principal), como
    -- a imagem_url do produto: URL https:// ou data URL de imagem
    -- (JPEG/PNG/WebP em base64), validada na API. NULL = sem foto;
    -- o seed abaixo não traz foto fictícia.
    imagem_url              TEXT,
    -- Exclusão lógica (migração 017): carimbado, o serviço some
    -- da Central, da vitrine e do agendamento, sem apagar o
    -- histórico. NULL = vigente (ativo ou inativo).
    excluido_em             TIMESTAMPTZ,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Nome único só entre os não excluídos: o nome de um serviço
-- excluído pode ser reutilizado num cadastro novo.
CREATE UNIQUE INDEX IF NOT EXISTS services_nome_nao_excluido_unique
    ON services (nome)
    WHERE excluido_em IS NULL;

-- Acelera a vitrine pública (ativos, na ordem de exibição).
CREATE INDEX IF NOT EXISTS services_ativo_ordem_idx
    ON services (ativo, ordem, id);

-- Seed com a tabela aprovada pela dona. ON CONFLICT DO NOTHING para
-- nunca sobrescrever preço editado depois.
INSERT INTO services
    (nome, descricao, especie, cobrado_por, preco_pequeno_centavos,
     preco_medio_centavos, preco_grande_centavos, preco_fixo_centavos,
     a_partir_de, duracao_min, ordem)
VALUES
    ('Banho',
     'Banho completo com shampoo próprio para pets e secagem.',
     'caes', 'atendimento', 4500, 6000, 7500, NULL, FALSE, 60, 1),
    ('Tosa',
     'Tosa no estilo escolhido pelo tutor.',
     'caes', 'atendimento', 6000, 7500, 9000, NULL, FALSE, 60, 2),
    ('Banho e tosa',
     'Banho completo e tosa no mesmo atendimento.',
     'caes', 'atendimento', 8500, 10500, 12500, NULL, FALSE, 90, 3),
    ('Tosa higiênica',
     'Tosa das patinhas e das áreas íntimas.',
     'caes', 'atendimento', 3500, 4500, 5500, NULL, FALSE, 30, 4),
    ('Hidratação e estética',
     'Hidratação da pelagem e cuidados de estética.',
     'caes', 'atendimento', 5000, 6500, 8000, NULL, FALSE, 60, 5),
    ('Consulta veterinária',
     'Avaliação clínica com o veterinário.',
     'caes_e_gatos', 'atendimento', NULL, NULL, NULL, 10000, TRUE,
     40, 6),
    ('Vacinação',
     'Aplicação de vacinas conforme a carteirinha do pet.',
     'caes_e_gatos', 'atendimento', NULL, NULL, NULL, 8000, TRUE,
     20, 7),
    ('Creche/Day Care',
     'Um dia de creche com brincadeiras e socialização.',
     'caes_e_gatos', 'diaria', 6000, 7000, 8000, NULL, FALSE, NULL, 8),
    ('Adestramento',
     'Sessão de adestramento com treinador.',
     'caes_e_gatos', 'sessao', NULL, NULL, NULL, 10000, FALSE, 60, 9)
ON CONFLICT (nome) WHERE excluido_em IS NULL DO NOTHING;

-- Vínculo do agendamento com o serviço (migração 017); entra
-- aqui porque services só existe depois de appointments neste
-- arquivo.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'appointments_servico_id_fkey'
    ) THEN
        ALTER TABLE appointments
            ADD CONSTRAINT appointments_servico_id_fkey
            FOREIGN KEY (servico_id)
            REFERENCES services (id) ON DELETE SET NULL;
    END IF;
END $$;

-- ==========================================================
-- Notificações do cliente (área do coração)
-- ==========================================================
-- Quando o cliente agenda um serviço ou faz uma compra — e quando a
-- loja confirma, cancela ou avança o pedido — nasce uma linha aqui,
-- com título e mensagem prontos em português (utils/notificacoes.js),
-- lida = FALSE até o cliente abrir. A lista de tipos é a mesma de
-- TIPOS_NOTIFICACAO em utils/notificacoes.js e da migração 012.
CREATE TABLE IF NOT EXISTS notifications (
    id          BIGSERIAL PRIMARY KEY,
    customer_id BIGINT NOT NULL
        REFERENCES customers (id) ON DELETE CASCADE,
    tipo        VARCHAR(50) NOT NULL
        CONSTRAINT notifications_tipo_clinico_check
        CHECK (tipo IN (
            'agendamento_criado',
            'agendamento_confirmado',
            'agendamento_cancelado',
            'agendamento_concluido',
            'pedido_criado',
            'pedido_confirmado',
            'pedido_recusado',
            'pedido_preparando',
            'pedido_pronto_retirada',
            'pedido_saiu_entrega',
            'pedido_concluido',
            'pedido_cancelado',
            'prontuario_disponivel',
            'receita_disponivel',
            'arquivo_clinico_disponivel'
        )),
    titulo      VARCHAR(120) NOT NULL,
    mensagem    VARCHAR(500) NOT NULL,
    lida        BOOLEAN NOT NULL DEFAULT FALSE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Acelera "minhas notificações" (mais recentes primeiro).
CREATE INDEX IF NOT EXISTS notifications_customer_created_idx
    ON notifications (customer_id, created_at DESC, id DESC);

-- Acelera a contagem de não lidas (o selo do coração).
CREATE INDEX IF NOT EXISTS notifications_customer_nao_lidas_idx
    ON notifications (customer_id)
    WHERE lida = FALSE;


-- ==========================================================
-- Trilha de auditoria da equipe (migração 015)
-- ==========================================================
-- Quem confirmou/cancelou pedido ou agendamento, quem alterou
-- preço, produto, serviço, funcionário, veterinário, área e
-- configuração da loja. Detalhes mínimos, nunca dado pessoal.
CREATE TABLE IF NOT EXISTS audit_log (
    id                BIGSERIAL PRIMARY KEY,
    actor_customer_id BIGINT
        REFERENCES customers (id) ON DELETE SET NULL,
    actor_role        VARCHAR(20),
    acao              VARCHAR(80) NOT NULL,
    entidade          VARCHAR(40) NOT NULL,
    entidade_id       BIGINT,
    detalhes          JSONB NOT NULL DEFAULT '{}',
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS audit_log_created_at_idx
    ON audit_log (created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS audit_log_entidade_idx
    ON audit_log (entidade, entidade_id);

CREATE INDEX IF NOT EXISTS audit_log_ator_idx
    ON audit_log (actor_customer_id, created_at DESC);

-- Índices das listas da equipe (paginação e período, migração 015).
CREATE INDEX IF NOT EXISTS customers_role_created_idx
    ON customers (role, created_at DESC);

CREATE INDEX IF NOT EXISTS orders_status_created_idx
    ON orders (status, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS appointments_data_status_idx
    ON appointments (data_hora, status);

CREATE INDEX IF NOT EXISTS pets_created_idx
    ON pets (created_at DESC);

-- ==========================================================
-- Área clínica e WhatsApp oficial (migração 016)
-- ==========================================================
-- Prontuários (um por consulta), receitas, arquivos clínicos
-- (binário até 5 MiB, download só com permissão), revisões de
-- cada edição, alertas internos idempotentes e a outbox do
-- WhatsApp oficial com os eventos do webhook deduplicados.
CREATE TABLE IF NOT EXISTS prontuarios (
    id                   BIGSERIAL PRIMARY KEY,
    pet_id               BIGINT NOT NULL
        REFERENCES pets (id) ON DELETE CASCADE,
    -- Um prontuário por consulta.
    appointment_id       BIGINT NOT NULL
        CONSTRAINT prontuarios_appointment_unique UNIQUE
        REFERENCES appointments (id) ON DELETE CASCADE,
    veterinario_id       BIGINT NOT NULL
        REFERENCES veterinarians (id) ON DELETE RESTRICT,
    criado_por           BIGINT
        REFERENCES customers (id) ON DELETE SET NULL,
    atualizado_por       BIGINT
        REFERENCES customers (id) ON DELETE SET NULL,
    motivo               TEXT NOT NULL,
    observacoes_exame    TEXT,
    diagnostico          TEXT,
    conduta              TEXT,
    retorno_recomendado  TEXT,
    -- Nunca sai para o tutor; só veterinário autor e dona.
    observacao_interna   TEXT,
    versao               INTEGER NOT NULL DEFAULT 1
        CHECK (versao > 0),
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS prontuarios_pet_idx
    ON prontuarios (pet_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS prontuarios_veterinario_idx
    ON prontuarios (veterinario_id, created_at DESC, id DESC);

-- Foto do prontuário antes de cada edição (revisão/auditoria).
CREATE TABLE IF NOT EXISTS prontuario_revisoes (
    id             BIGSERIAL PRIMARY KEY,
    prontuario_id  BIGINT NOT NULL
        REFERENCES prontuarios (id) ON DELETE CASCADE,
    versao         INTEGER NOT NULL,
    snapshot       JSONB NOT NULL,
    alterado_por   BIGINT
        REFERENCES customers (id) ON DELETE SET NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS prontuario_revisoes_prontuario_idx
    ON prontuario_revisoes (prontuario_id, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS receitas (
    id                  BIGSERIAL PRIMARY KEY,
    pet_id              BIGINT NOT NULL
        REFERENCES pets (id) ON DELETE CASCADE,
    appointment_id      BIGINT NOT NULL
        REFERENCES appointments (id) ON DELETE CASCADE,
    veterinario_id      BIGINT NOT NULL
        REFERENCES veterinarians (id) ON DELETE RESTRICT,
    criado_por          BIGINT
        REFERENCES customers (id) ON DELETE SET NULL,
    atualizado_por      BIGINT
        REFERENCES customers (id) ON DELETE SET NULL,
    orientacoes_gerais  TEXT,
    -- [{medicamento, dose, frequencia, duracao, orientacoes}],
    -- de 1 a 30 itens (regra da API).
    itens               JSONB NOT NULL,
    versao              INTEGER NOT NULL DEFAULT 1
        CHECK (versao > 0),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS receitas_pet_idx
    ON receitas (pet_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS receitas_veterinario_idx
    ON receitas (veterinario_id, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS receita_revisoes (
    id             BIGSERIAL PRIMARY KEY,
    receita_id     BIGINT NOT NULL
        REFERENCES receitas (id) ON DELETE CASCADE,
    versao         INTEGER NOT NULL,
    snapshot       JSONB NOT NULL,
    alterado_por   BIGINT
        REFERENCES customers (id) ON DELETE SET NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS receita_revisoes_receita_idx
    ON receita_revisoes (receita_id, created_at DESC, id DESC);

-- Arquivo clínico (exame, foto, PDF): o binário mora no banco
-- (BYTEA, até 5 MiB) e só sai pela rota de download com a
-- permissão conferida. Tipo conferido pelos magic bytes na API.
-- Migração 018: categoria ('arquivo' padrão dos antigos, 'exame',
-- 'foto' ou 'receita' enviada como arquivo), receita_id opcional
-- ligando à receita estruturada e data_documento opcional (data
-- da receita/exame, usada na linha do tempo do prontuário).
CREATE TABLE IF NOT EXISTS arquivos_clinicos (
    id              BIGSERIAL PRIMARY KEY,
    pet_id          BIGINT NOT NULL
        REFERENCES pets (id) ON DELETE CASCADE,
    appointment_id  BIGINT
        REFERENCES appointments (id) ON DELETE SET NULL,
    prontuario_id   BIGINT
        REFERENCES prontuarios (id) ON DELETE SET NULL,
    veterinario_id  BIGINT NOT NULL
        REFERENCES veterinarians (id) ON DELETE RESTRICT,
    criado_por      BIGINT
        REFERENCES customers (id) ON DELETE SET NULL,
    titulo          VARCHAR(160) NOT NULL,
    nome_original   VARCHAR(255) NOT NULL,
    mime_type       VARCHAR(50) NOT NULL
        CHECK (mime_type IN (
            'image/jpeg', 'image/png', 'image/webp',
            'application/pdf'
        )),
    tamanho_bytes   INTEGER NOT NULL
        CHECK (tamanho_bytes > 0
               AND tamanho_bytes <= 5242880),
    conteudo        BYTEA NOT NULL,
    categoria       VARCHAR(20) NOT NULL DEFAULT 'arquivo'
        CONSTRAINT arquivos_clinicos_categoria_check
        CHECK (categoria IN (
            'arquivo', 'exame', 'foto', 'receita'
        )),
    receita_id      BIGINT
        CONSTRAINT arquivos_clinicos_receita_id_fkey
        REFERENCES receitas (id) ON DELETE SET NULL,
    data_documento  TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS arquivos_clinicos_pet_idx
    ON arquivos_clinicos (pet_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS arquivos_clinicos_veterinario_idx
    ON arquivos_clinicos (veterinario_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS arquivos_clinicos_pet_categoria_idx
    ON arquivos_clinicos (
        pet_id, categoria,
        COALESCE(data_documento, created_at) DESC, id DESC
    );

-- ==========================================================
-- Alertas internos (equipe, dona, veterinário)
-- ==========================================================
CREATE TABLE IF NOT EXISTS alertas_internos (
    id                   BIGSERIAL PRIMARY KEY,
    tipo                 VARCHAR(60) NOT NULL,
    titulo               VARCHAR(160) NOT NULL,
    mensagem             VARCHAR(1000) NOT NULL,
    destinatario_tipo    VARCHAR(20) NOT NULL
        CHECK (destinatario_tipo IN (
            'equipe', 'dono', 'veterinario'
        )),
    veterinario_id       BIGINT
        REFERENCES veterinarians (id) ON DELETE CASCADE,
    appointment_id       BIGINT
        REFERENCES appointments (id) ON DELETE SET NULL,
    pet_id               BIGINT
        REFERENCES pets (id) ON DELETE SET NULL,
    -- Repetir o evento não duplica o alerta.
    chave_idempotencia   VARCHAR(160) NOT NULL
        CONSTRAINT alertas_internos_chave_unique UNIQUE,
    lida                 BOOLEAN NOT NULL DEFAULT FALSE,
    lida_por             BIGINT
        REFERENCES customers (id) ON DELETE SET NULL,
    lida_em              TIMESTAMPTZ,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CHECK (
        (destinatario_tipo = 'veterinario'
            AND veterinario_id IS NOT NULL)
        OR (destinatario_tipo <> 'veterinario'
            AND veterinario_id IS NULL)
    )
);

CREATE INDEX IF NOT EXISTS alertas_internos_destinatario_idx
    ON alertas_internos (
        destinatario_tipo, veterinario_id, lida,
        created_at DESC, id DESC
    );

-- ==========================================================
-- WhatsApp oficial: outbox e eventos do webhook
-- ==========================================================
CREATE TABLE IF NOT EXISTS whatsapp_mensagens (
    id                    BIGSERIAL PRIMARY KEY,
    -- Ex.: lembrete_24h:123, presenca-confirmada-veterinario:123.
    chave_idempotencia    VARCHAR(160) NOT NULL
        CONSTRAINT whatsapp_mensagens_chave_unique UNIQUE,
    tipo                  VARCHAR(50) NOT NULL
        CHECK (tipo IN (
            'lembrete_24h',
            'lembrete_1h',
            'presenca_confirmada_veterinario',
            'presenca_confirmada_proprietario'
        )),
    -- Só no lembrete_1h: presencial, teleconsulta_com_link ou
    -- teleconsulta_sem_link (decide o template).
    variante              VARCHAR(40),
    appointment_id        BIGINT
        REFERENCES appointments (id) ON DELETE SET NULL,
    destinatario_tipo     VARCHAR(20) NOT NULL
        CHECK (destinatario_tipo IN (
            'cliente', 'veterinario', 'proprietario'
        )),
    -- Só dígitos com DDI; NULL quando não há número válido.
    numero_destino        VARCHAR(20),
    template_nome         VARCHAR(120),
    idioma                VARCHAR(20) NOT NULL DEFAULT 'pt_BR',
    parametros            JSONB NOT NULL DEFAULT '[]',
    botoes                JSONB NOT NULL DEFAULT '[]',
    status                VARCHAR(50) NOT NULL DEFAULT 'pendente'
        CHECK (status IN (
            'pendente',
            'enviando',
            'enviado',
            'entregue',
            'lido',
            'falha',
            'cancelado',
            'nao_enviado_configuracao',
            'nao_enviado_sem_consentimento',
            'nao_enviado_sem_numero',
            'nao_enviado_mesmo_numero',
            'nao_enviado_atrasado'
        )),
    erro                  TEXT,
    tentativas            INTEGER NOT NULL DEFAULT 0,
    proxima_tentativa_em  TIMESTAMPTZ,
    provider_message_id   VARCHAR(120),
    provider_status       VARCHAR(30),
    enviado_em            TIMESTAMPTZ,
    entregue_em           TIMESTAMPTZ,
    lido_em               TIMESTAMPTZ,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS
    whatsapp_mensagens_provider_id_unique
    ON whatsapp_mensagens (provider_message_id)
    WHERE provider_message_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS whatsapp_mensagens_fila_idx
    ON whatsapp_mensagens (status, proxima_tentativa_em, created_at);
CREATE INDEX IF NOT EXISTS whatsapp_mensagens_appointment_idx
    ON whatsapp_mensagens (appointment_id, tipo);
CREATE INDEX IF NOT EXISTS whatsapp_mensagens_created_idx
    ON whatsapp_mensagens (created_at DESC, id DESC);

-- Eventos do webhook já processados (a Meta reenvia até receber
-- 200; o mesmo wamid/status não processa duas vezes). O resumo
-- guarda só tipo/status e número mascarado, nunca o payload.
CREATE TABLE IF NOT EXISTS whatsapp_eventos (
    id          BIGSERIAL PRIMARY KEY,
    evento_id   VARCHAR(200) NOT NULL
        CONSTRAINT whatsapp_eventos_evento_unique UNIQUE,
    tipo        VARCHAR(30) NOT NULL,
    resumo      JSONB NOT NULL DEFAULT '{}',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

