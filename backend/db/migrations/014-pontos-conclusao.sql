-- Migração 014: pontos do Clube Dengo só somam ao concluir —
-- compra, consulta veterinária e qualquer serviço agendado.
--
-- Aplique DEPOIS da migração 013, no banco que já está no ar,
-- IMEDIATAMENTE ANTES de subir o backend novo no Render, e
-- suba o backend novo logo em seguida (concluir pedido ou
-- agendamento credita os pontos na mesma transação da mudança
-- de status; sem a coluna/tipos novos, concluir falha, e com o
-- backend antigo no ar uma compra em andamento concluída na
-- janela entre a migração e o deploy ficaria sem o crédito
-- que esta migração devolveu para pendente):
--   psql "$DATABASE_URL" -f db/migrations/014-pontos-conclusao.sql
--
-- Regra da dona: 1 ponto por R$ 1 (arredondando para baixo),
-- mas o ponto só soma no SALDO quando está CONCLUÍDO. Enquanto
-- confirmado/em andamento, fica PENDENTE visível em
-- GET /api/pontos, sem somar. Vale para compra, consulta e
-- qualquer serviço.
--
-- O que esta migração faz, nesta ordem:
-- 1. amplia pontos_movimentos para agendamento
--    (appointment_id, tipos credito_servico/estorno_servico e
--    índice único parcial por agendamento+tipo);
-- 2. REVERTE o crédito de compras ainda NÃO concluídas: a
--    migração 013 (regra antiga) creditou compras aprovadas
--    (confirmado/preparando/pronto/saiu) já na confirmação;
--    esses créditos são removidos para os pontos voltarem a
--    pendentes, e ao concluir a compra credita normalmente,
--    uma única vez. Compra já concluída NÃO é tocada (ex.: o
--    pedido concluído com 377 pontos continua valendo), e
--    compra cancelada com crédito+estorno também não (saldo
--    já zerado, histórico preservado);
-- 3. preenche o crédito de compras já concluídas que estejam
--    sem ele (sem duplicar quem já tem);
-- 4. preenche o crédito de agendamentos já concluídos
--    (consulta pelo valor guardado; demais serviços pelo preço
--    da tabela services — fixo/"a partir de" pelo tabelado,
--    por porte pelo peso do pet: pequeno até 10 kg, médio até
--    25 kg, grande acima de 25 kg, como o site anuncia).
--
-- Não há estorno no fluxo atual: "concluido" é status final de
-- pedido e de agendamento (não dá para cancelar depois de
-- concluir). O tipo 'estorno_servico' entra no CHECK desde já,
-- espelhando o par crédito/estorno da compra, para uma
-- eventual transição futura não precisar de outra migração.
--
-- Idempotente e sem apagar histórico válido: rodar de novo não
-- duplica crédito (índices únicos parciais + ON CONFLICT DO
-- NOTHING), não remove crédito de compra concluída e não
-- reverte de novo o que já voltou a pendente.

-- ==========================================================
-- 1. Agendamento em pontos_movimentos
-- ==========================================================
-- Agendamento que gerou o movimento (serviço concluído). NULL
-- nos movimentos de compra e em ajustes futuros sem
-- agendamento; se o agendamento for apagado, o movimento
-- continua no histórico do cliente.
ALTER TABLE pontos_movimentos
    ADD COLUMN IF NOT EXISTS appointment_id BIGINT
        CONSTRAINT pontos_movimentos_appointment_id_fkey
        REFERENCES appointments (id) ON DELETE SET NULL;

-- Tipos novos de serviço no CHECK de tipo. O CHECK antigo (só
-- compra) é removido pelo conteúdo, sem depender do nome que o
-- PostgreSQL deu a ele, e recriado com os quatro tipos. Rodar
-- de novo remove e recria o mesmo CHECK, sem tocar nos dados.
DO $$
DECLARE
    restricao TEXT;
BEGIN
    FOR restricao IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'pontos_movimentos'::regclass
          AND contype = 'c'
          AND pg_get_constraintdef(oid) LIKE '%credito_compra%'
    LOOP
        EXECUTE format(
            'ALTER TABLE pontos_movimentos DROP CONSTRAINT %I',
            restricao
        );
    END LOOP;
END $$;

ALTER TABLE pontos_movimentos
    ADD CONSTRAINT pontos_movimentos_tipo_check
    CHECK (tipo IN (
        'credito_compra', 'estorno_cancelamento',
        'credito_servico', 'estorno_servico'
    ));

-- Um crédito (e um eventual estorno) por agendamento, no
-- máximo: é a trava que impede creditar duas vezes o mesmo
-- serviço, mesmo com conclusão repetida ou duas pessoas da
-- equipe ao mesmo tempo.
CREATE UNIQUE INDEX IF NOT EXISTS pontos_movimentos_agendamento_tipo_idx
    ON pontos_movimentos (appointment_id, tipo)
    WHERE appointment_id IS NOT NULL;

-- ==========================================================
-- 2. Reversão: compra não concluída volta a pendente
-- ==========================================================
-- Remove o credito_compra de pedido que ainda não concluiu
-- (aguardando, confirmado, preparando, pronto para retirada,
-- saiu para entrega — e também recusado/cancelado sem estorno,
-- que nunca vai concluir). Pedido concluído fica intacto.
-- Pedido com estorno já lançado fica intacto: crédito e
-- estorno se anulam e o histórico continua fazendo sentido.
-- Ao concluir depois, o backend novo credita uma única vez
-- (o índice único por pedido volta a estar livre).
DELETE FROM pontos_movimentos AS movimento
USING orders AS pedido
WHERE movimento.order_id = pedido.id
  AND movimento.tipo = 'credito_compra'
  AND pedido.status <> 'concluido'
  AND NOT EXISTS (
      SELECT 1
      FROM pontos_movimentos AS estorno
      WHERE estorno.order_id = pedido.id
        AND estorno.tipo = 'estorno_cancelamento'
  );

-- ==========================================================
-- 3. Preenchimento: compras já concluídas sem crédito
-- ==========================================================
-- Quem já tinha crédito (ex.: pedido concluído creditado pela
-- 013) não duplica; quem concluiu sem crédito ganha agora.
INSERT INTO pontos_movimentos
    (customer_id, order_id, tipo, pontos, descricao)
SELECT
    customer_id,
    id,
    'credito_compra',
    FLOOR(total_centavos / 100)::int,
    'Compra concluída — pedido nº ' || id
FROM orders
WHERE status = 'concluido'
  AND FLOOR(total_centavos / 100) > 0
ON CONFLICT (order_id, tipo) WHERE order_id IS NOT NULL
DO NOTHING;

-- ==========================================================
-- 4. Preenchimento: agendamentos já concluídos
-- ==========================================================
-- Consulta pelo valor guardado no agendamento; demais serviços
-- pelo preço da tabela (fixo/"a partir de" pelo tabelado, por
-- porte pelo peso do pet). Sem valor calculável (consulta sem
-- valor, pet sem peso em serviço por porte, porte sem preço)
-- ou gerando menos de 1 ponto, não entra. Agendamento
-- aguardando/confirmado/cancelado não entra: fica pendente ou
-- sem pontos. Rodar de novo não duplica.
INSERT INTO pontos_movimentos
    (customer_id, appointment_id, tipo, pontos, descricao)
SELECT
    base.customer_id,
    base.id,
    'credito_servico',
    FLOOR(base.valor_centavos / 100)::int,
    CASE
        WHEN base.servico = 'Consulta veterinária' THEN
            'Consulta veterinária concluída' ||
            CASE
                WHEN base.veterinario_nome IS NOT NULL
                    THEN ' — ' || base.veterinario_nome
                ELSE ''
            END
        ELSE base.servico || ' concluído'
    END
FROM (
    SELECT
        appointments.id,
        appointments.customer_id,
        appointments.servico,
        veterinarians.nome AS veterinario_nome,
        CASE
            WHEN appointments.servico = 'Consulta veterinária'
                THEN appointments.valor_consulta_centavos
            WHEN services.preco_fixo_centavos IS NOT NULL
                THEN services.preco_fixo_centavos
            WHEN pets.peso_kg IS NULL THEN NULL
            WHEN pets.peso_kg <= 10
                THEN services.preco_pequeno_centavos
            WHEN pets.peso_kg <= 25
                THEN services.preco_medio_centavos
            ELSE services.preco_grande_centavos
        END AS valor_centavos
    FROM appointments
    INNER JOIN pets ON pets.id = appointments.pet_id
    LEFT JOIN services ON services.nome = appointments.servico
    LEFT JOIN veterinarians
        ON veterinarians.id = appointments.veterinario_id
    WHERE appointments.status = 'concluido'
) AS base
WHERE base.valor_centavos > 0
  AND FLOOR(base.valor_centavos / 100) > 0
ON CONFLICT (appointment_id, tipo) WHERE appointment_id IS NOT NULL
DO NOTHING;
