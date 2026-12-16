-- Migração 013: pontos do Clube Dengo (Minhas compras aprovadas).
--
-- Aplique no banco que já está no ar, ANTES de subir o backend novo
-- no Render (a confirmação de pedido credita os pontos na mesma
-- transação; sem esta tabela, confirmar pedido falha):
--   psql "$DATABASE_URL" -f db/migrations/013-pontos-clube.sql
--
-- O número 012 ficou para o trabalho paralelo de notificações do
-- cliente. Esta migração é independente da 012 — só depende de
-- customers (002) e orders (003) — e pode ser aplicada antes ou
-- depois dela.
--
-- Regra anunciada na tela de Pontos do Clube: 1 ponto a cada
-- R$ 1 elegível gasto (sobre o total do pedido, arredondando
-- para baixo: R$ 377,44 = 377 pontos) e 100 pontos equivalem a
-- R$ 10 de desconto. O crédito só nasce na confirmação da compra
-- pela loja; compra pendente não soma. Cancelar compra aprovada
-- estorna o mesmo valor creditado.
--
-- Idempotente e sem apagar dados: rodar de novo não duplica
-- crédito (índice único parcial por pedido+tipo e ON CONFLICT
-- DO NOTHING no preenchimento abaixo).

CREATE TABLE IF NOT EXISTS pontos_movimentos (
    id          BIGSERIAL PRIMARY KEY,
    customer_id BIGINT NOT NULL
        REFERENCES customers (id) ON DELETE CASCADE,
    -- Pedido que gerou o movimento. NULL fica reservado para
    -- ajustes futuros sem pedido (ex.: bônus manual da dona);
    -- se o pedido for apagado, o movimento continua no histórico.
    order_id    BIGINT
        REFERENCES orders (id) ON DELETE SET NULL,
    tipo        VARCHAR(30) NOT NULL
        CHECK (tipo IN ('credito_compra', 'estorno_cancelamento')),
    -- Crédito positivo, estorno negativo; zero não é movimento.
    pontos      INTEGER NOT NULL CHECK (pontos <> 0),
    descricao   VARCHAR(160) NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Um crédito e um estorno por pedido, no máximo: é a trava que
-- impede creditar/estornar duas vezes o mesmo pedido, mesmo com
-- confirmação repetida ou duas pessoas da equipe ao mesmo tempo.
CREATE UNIQUE INDEX IF NOT EXISTS pontos_movimentos_pedido_tipo_idx
    ON pontos_movimentos (order_id, tipo)
    WHERE order_id IS NOT NULL;

-- Acelera saldo e histórico do cliente no Clube.
CREATE INDEX IF NOT EXISTS pontos_movimentos_cliente_idx
    ON pontos_movimentos (customer_id, created_at DESC, id DESC);

-- Preenchimento: compras já aprovadas antes desta migração
-- (confirmado em diante, inclusive concluídas) ganham o crédito
-- que teriam recebido na confirmação, para ninguém perder ponto
-- de compra real já feita. Pedido pendente, recusado ou
-- cancelado não entra. Rodar de novo não duplica.
INSERT INTO pontos_movimentos
    (customer_id, order_id, tipo, pontos, descricao)
SELECT
    customer_id,
    id,
    'credito_compra',
    FLOOR(total_centavos / 100)::int,
    'Compra aprovada — pedido nº ' || id
FROM orders
WHERE status IN (
        'confirmado', 'preparando', 'pronto_retirada',
        'saiu_entrega', 'concluido'
    )
  AND FLOOR(total_centavos / 100) > 0
ON CONFLICT (order_id, tipo) WHERE order_id IS NOT NULL
DO NOTHING;
