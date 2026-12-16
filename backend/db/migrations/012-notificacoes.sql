-- Migração 012: notificações do cliente (tabela notifications).
--
-- Aplique no banco que já está no ar, ANTES de subir o backend novo
-- no Render:
--   psql "$DATABASE_URL" -f db/migrations/012-notificacoes.sql
--
-- O número 011 foi deixado livre de propósito: há trabalho paralelo
-- de preferências de comunicação (ofertas por e-mail/WhatsApp) que
-- pode ocupar a 011. Esta migração é independente dela — só depende
-- da tabela customers — e pode ser aplicada antes ou depois da 011,
-- sem conflito. Se a 011 nunca existir, o buraco na numeração não
-- faz mal nenhum.
--
-- Pedido da dona: quando o cliente agenda um serviço (inclusive
-- consulta) ou faz uma compra, aparece uma notificação para ele na
-- área do coração ("Você agendou uma consulta para tal dia, tal
-- hora", "Você fez uma compra..."), e a loja confirma/cancela/
-- avança o pedido gerando novas notificações. Título e mensagem já
-- nascem prontos em português (utils/notificacoes.js); aqui fica só
-- o registro, com lida = FALSE até o cliente abrir.
--
-- Idempotente e sem apagar dados: rodar de novo não duplica tabela
-- nem índices, e nenhuma notificação existente é tocada.

CREATE TABLE IF NOT EXISTS notifications (
    id          BIGSERIAL PRIMARY KEY,
    customer_id BIGINT NOT NULL
        REFERENCES customers (id) ON DELETE CASCADE,
    -- Evento que gerou a notificação (o front pode usar para o
    -- ícone; título/mensagem já vêm prontos para exibir). A lista é
    -- a mesma de TIPOS_NOTIFICACAO em utils/notificacoes.js.
    tipo        VARCHAR(50) NOT NULL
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
            'pedido_cancelado'
        )),
    titulo      VARCHAR(120) NOT NULL,
    mensagem    VARCHAR(500) NOT NULL,
    lida        BOOLEAN NOT NULL DEFAULT FALSE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Acelera "minhas notificações" (mais recentes primeiro).
CREATE INDEX IF NOT EXISTS notifications_customer_created_idx
    ON notifications (customer_id, created_at DESC, id DESC);

-- Acelera a contagem de não lidas (o selo do coração): só as não
-- lidas entram no índice.
CREATE INDEX IF NOT EXISTS notifications_customer_nao_lidas_idx
    ON notifications (customer_id)
    WHERE lida = FALSE;
