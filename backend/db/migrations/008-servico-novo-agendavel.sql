-- Migração 008: serviço novo cadastrado pela dona é agendável.
--
-- Aplique DEPOIS da migração 007, no banco que já está no ar, ANTES
-- de subir o backend novo no Render:
--   psql "$DATABASE_URL" -f db/migrations/008-servico-novo-agendavel.sql
--
-- Regra aprovada pela dona: serviço adicionado na seção Serviços da
-- Central aparece na página principal (Universo de cuidados, por
-- último) e pode ser agendado. A tabela appointments tinha um CHECK
-- com a lista fechada dos nove serviços canônicos, que recusaria o
-- agendamento de qualquer serviço novo; a validação passa a ser da
-- API (nome canônico ou serviço ativo da tabela services).
--
-- Idempotente e sem apagar dados: alarga a coluna, remove o CHECK
-- de lista fechada se ele ainda existir e renumera serviços com
-- ordem 0 (cadastrados antes desta correção, que nasciam no início
-- da vitrine) para o fim da ordem, na ordem em que foram criados.

ALTER TABLE appointments
    ALTER COLUMN servico TYPE VARCHAR(120);

DO $$
DECLARE
    restricao TEXT;
BEGIN
    SELECT conname INTO restricao
    FROM pg_constraint
    WHERE conrelid = 'appointments'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%servico%IN (%Banho%'
    LIMIT 1;

    IF restricao IS NOT NULL THEN
        EXECUTE format(
            'ALTER TABLE appointments DROP CONSTRAINT %I', restricao);
    END IF;
END $$;

WITH base AS (
    SELECT COALESCE(MAX(ordem), 0) AS maior FROM services
), zeros AS (
    SELECT id, ROW_NUMBER() OVER (ORDER BY id) AS posicao
    FROM services
    WHERE ordem = 0
)
UPDATE services AS servico
SET ordem = base.maior + zeros.posicao
FROM base, zeros
WHERE servico.id = zeros.id;
