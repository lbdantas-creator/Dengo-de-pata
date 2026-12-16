-- Migração 015: pacote de segurança.
--
-- - Verificação de e-mail no cadastro de cliente (token hasheado,
--   expirável, uso único). Contas que já existem nascem
--   verificadas: ninguém antigo é travado ou passa a ver aviso.
-- - Newsletter com confirmação (double opt-in) e descadastro por
--   token. Inscrições que já existem contam como confirmadas.
-- - Exclusão/anonimização LGPD da conta do cliente
--   (anonimizado_em).
-- - Trilha de auditoria das ações da equipe (audit_log).
-- - Idempotência de pedido (chave do cliente, única por conta).
-- - Foto do preço do serviço no agendamento
--   (valor_servico_centavos) para os pontos do Clube.
-- - Índices para as listas da equipe paginadas/com período.
--
-- Idempotente: pode rodar mais de uma vez sem erro e sem remarcar
-- conta nova como verificada (o preenchimento das contas antigas
-- só acontece na primeira vez, quando a coluna é criada).
--
-- Ordem segura de publicação: aplicar esta migração ANTES de
-- publicar o código novo (o código tolera a ausência de algumas
-- tabelas novas, mas as colunas novas são usadas nas consultas).

-- ==========================================================
-- Verificação de e-mail e anonimização em customers
-- ==========================================================
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'customers'
          AND column_name = 'email_verificado_em'
    ) THEN
        ALTER TABLE customers
            ADD COLUMN email_verificado_em TIMESTAMPTZ;
        -- Conta existente é considerada verificada (desde o
        -- cadastro dela): a verificação vale para cadastro novo.
        UPDATE customers
        SET email_verificado_em = created_at
        WHERE email_verificado_em IS NULL;
    END IF;
END $$;

ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS anonimizado_em TIMESTAMPTZ;

-- Tokens de verificação de e-mail (link enviado ao cliente).
CREATE TABLE IF NOT EXISTS email_verification_tokens (
    id          BIGSERIAL PRIMARY KEY,
    customer_id BIGINT NOT NULL
        REFERENCES customers (id) ON DELETE CASCADE,
    -- Somente o hash SHA-256 do token; o token em si vai no link
    -- do e-mail e nunca fica guardado.
    token_hash  CHAR(64) NOT NULL,
    -- O link vale por 24 horas a partir do pedido.
    expires_at  TIMESTAMPTZ NOT NULL,
    -- Preenchido quando o token é usado (ou invalidado por um
    -- pedido novo): link usado não funciona de novo.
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
-- Newsletter: confirmação e descadastro por token
-- ==========================================================
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'newsletter'
          AND column_name = 'status'
    ) THEN
        ALTER TABLE newsletter
            ADD COLUMN status VARCHAR(20) NOT NULL
                DEFAULT 'pendente'
                CHECK (status IN (
                    'pendente', 'confirmado', 'descadastrado'
                )),
            ADD COLUMN confirmado_em TIMESTAMPTZ,
            ADD COLUMN descadastrado_em TIMESTAMPTZ,
            ADD COLUMN token_confirmacao_hash CHAR(64),
            ADD COLUMN token_confirmacao_expira_em TIMESTAMPTZ,
            ADD COLUMN token_descadastro_hash CHAR(64);
        -- Quem já estava inscrito antes do double opt-in conta
        -- como confirmado (desde o cadastro original).
        UPDATE newsletter
        SET status = 'confirmado',
            confirmado_em = created_at;
    END IF;
END $$;

-- Colunas também para banco onde a 015 rodou parcialmente.
ALTER TABLE newsletter
    ADD COLUMN IF NOT EXISTS confirmado_em TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS descadastrado_em TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS token_confirmacao_hash CHAR(64),
    ADD COLUMN IF NOT EXISTS token_confirmacao_expira_em TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS token_descadastro_hash CHAR(64);

CREATE UNIQUE INDEX IF NOT EXISTS newsletter_token_confirmacao_unique
    ON newsletter (token_confirmacao_hash)
    WHERE token_confirmacao_hash IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS newsletter_token_descadastro_unique
    ON newsletter (token_descadastro_hash)
    WHERE token_descadastro_hash IS NOT NULL;

-- ==========================================================
-- Trilha de auditoria da equipe
-- ==========================================================
CREATE TABLE IF NOT EXISTS audit_log (
    id                BIGSERIAL PRIMARY KEY,
    -- Quem fez. SET NULL se a conta for apagada do banco um dia;
    -- conta anonimizada continua apontada (sem dado pessoal).
    actor_customer_id BIGINT
        REFERENCES customers (id) ON DELETE SET NULL,
    actor_role        VARCHAR(20),
    acao              VARCHAR(80) NOT NULL,
    entidade          VARCHAR(40) NOT NULL,
    entidade_id       BIGINT,
    -- Detalhes mínimos (status de/para, campos, valores em
    -- centavos). Nunca dado pessoal.
    detalhes          JSONB NOT NULL DEFAULT '{}',
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS audit_log_created_at_idx
    ON audit_log (created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS audit_log_entidade_idx
    ON audit_log (entidade, entidade_id);

CREATE INDEX IF NOT EXISTS audit_log_ator_idx
    ON audit_log (actor_customer_id, created_at DESC);

-- ==========================================================
-- Idempotência de pedido
-- ==========================================================
ALTER TABLE orders
    ADD COLUMN IF NOT EXISTS chave_idempotencia VARCHAR(120);

-- Uma chave por conta: repetir o envio devolve o mesmo pedido.
-- O nome do índice é o que a API reconhece na corrida entre duas
-- repetições simultâneas.
CREATE UNIQUE INDEX IF NOT EXISTS orders_idempotencia_unique
    ON orders (customer_id, chave_idempotencia)
    WHERE chave_idempotencia IS NOT NULL;

-- ==========================================================
-- Foto do preço do serviço no agendamento
-- ==========================================================
ALTER TABLE appointments
    ADD COLUMN IF NOT EXISTS valor_servico_centavos INTEGER;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'appointments_valor_servico_centavos_check'
    ) THEN
        ALTER TABLE appointments
            ADD CONSTRAINT appointments_valor_servico_centavos_check
            CHECK (valor_servico_centavos IS NULL
                   OR valor_servico_centavos > 0);
    END IF;
END $$;

-- Consulta antiga já tinha a foto do valor do veterinário: ela é
-- também a foto do preço do serviço. Os demais agendamentos
-- antigos ficam sem foto e os pontos usam a tabela, como antes.
UPDATE appointments
SET valor_servico_centavos = valor_consulta_centavos
WHERE valor_servico_centavos IS NULL
  AND valor_consulta_centavos IS NOT NULL;

-- ==========================================================
-- Índices das listas da equipe (paginação e período)
-- ==========================================================
CREATE INDEX IF NOT EXISTS customers_role_created_idx
    ON customers (role, created_at DESC);

CREATE INDEX IF NOT EXISTS orders_status_created_idx
    ON orders (status, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS appointments_data_status_idx
    ON appointments (data_hora, status);

CREATE INDEX IF NOT EXISTS pets_created_idx
    ON pets (created_at DESC);
