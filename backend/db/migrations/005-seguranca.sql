-- Migração 005: segurança — recuperação de senha por e-mail e CPF
-- protegido (LGPD).
--
-- Aplique DEPOIS da migração 004, no banco que já está no ar, ANTES de
-- subir o backend novo no Render:
--   psql "$DATABASE_URL" -f db/migrations/005-seguranca.sql
--
-- Idempotente e sem apagar dados:
-- - cria a tabela password_reset_tokens (só o hash SHA-256 do token do
--   link de redefinição, com validade de 1 hora e uso único);
-- - adiciona customers.cpf_hash (HMAC-SHA256 do CPF, calculado pela API
--   com a chave CPF_HMAC_KEY) e customers.cpf_ultimos_digitos (os 4
--   últimos dígitos, para a equipe reconhecer a conta sem ver o CPF
--   inteiro), com índice único parcial no hash para a duplicidade
--   continuar sendo detectada sem guardar o CPF em texto.
--
-- Esta migração NÃO apaga os CPFs em texto que já existem: depois de
-- configurar CPF_HMAC_KEY no Render, rode uma vez
--   node scripts/migrar-cpf.js
-- que preenche hash/últimos dígitos e anula o texto, em transação.
-- Para instalações novas, o db/schema.sql já traz tudo isto.

-- ==========================================================
-- Tokens de redefinição de senha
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

-- Acelera invalidar os links anteriores de uma conta e a limpeza dos
-- tokens vencidos.
CREATE INDEX IF NOT EXISTS password_reset_tokens_customer_id_idx
    ON password_reset_tokens (customer_id);

CREATE INDEX IF NOT EXISTS password_reset_tokens_expires_at_idx
    ON password_reset_tokens (expires_at);

-- ==========================================================
-- CPF protegido em customers
-- ==========================================================
-- cpf_hash: HMAC-SHA256 dos 11 dígitos do CPF (64 caracteres hex).
-- Sem a chave CPF_HMAC_KEY não dá para reverter nem conferir o CPF a
-- partir do hash; com ela, a API detecta CPF duplicado comparando
-- hashes. cpf_ultimos_digitos: os 4 últimos dígitos, só para exibição
-- mascarada à equipe ("***.***.472-5").
ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS cpf_hash CHAR(64);

ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS cpf_ultimos_digitos CHAR(4);

-- Um CPF (hash) por conta. Parcial porque contas sem CPF (funcionário
-- sem CPF informado, ou cadastros antigos ainda não migrados) têm
-- cpf_hash NULL e não devem conflitar entre si. O nome deste índice é
-- o que a API recebe na violação e traduz para "Este CPF já possui
-- uma conta.".
CREATE UNIQUE INDEX IF NOT EXISTS customers_cpf_hash_unique
    ON customers (cpf_hash)
    WHERE cpf_hash IS NOT NULL;
