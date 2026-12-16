-- Estrutura do banco de dados da Dengo de Pata.
--
-- Como aplicar (exemplo com o Neon):
--   psql "$DATABASE_URL" -f backend/db/schema.sql
--
-- Este arquivo é idempotente: pode ser executado mais de uma vez sem erro.
-- Atenção: "CREATE TABLE IF NOT EXISTS" NÃO altera tabelas que já existem.
-- Se o banco de produção já tiver essas tabelas com outra estrutura, este
-- script não as corrige; nesse caso é preciso uma migração separada,
-- revisada antes de ser aplicada.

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
-- Clientes cadastrados (Clube Dengo)
-- ==========================================================
CREATE TABLE IF NOT EXISTS customers (
    id            BIGSERIAL PRIMARY KEY,
    full_name     VARCHAR(100) NOT NULL,
    cpf           CHAR(11) NOT NULL,
    email         VARCHAR(254) NOT NULL,
    -- Somente o hash bcrypt da senha, nunca a senha em si.
    password_hash TEXT NOT NULL,
    whatsapp      VARCHAR(30) NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- O nome desta constraint é usado pela API para distinguir, na resposta
    -- 409, um CPF duplicado de um e-mail duplicado.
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
