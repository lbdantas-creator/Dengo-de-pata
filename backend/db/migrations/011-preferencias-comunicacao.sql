-- Migração 011: preferências de comunicação do cliente
-- (ofertas por e-mail e ofertas por WhatsApp).
--
-- Aplique no banco que já está no ar, ANTES de subir o backend novo
-- no Render:
--   psql "$DATABASE_URL" -f db/migrations/011-preferencias-comunicacao.sql
--
-- Aplique DEPOIS da migração 010 (foto do serviço). Esta migração é
-- independente dela — só depende da tabela customers (migração 002).
--
-- Padrão LGPD (opt-in): as duas preferências nascem DESLIGADAS
-- (DEFAULT FALSE). Conta existente e conta nova começam sem
-- receber ofertas; só recebe quem ligar o interruptor na tela de
-- notificações do Clube (PATCH /api/preferencias-comunicacao) e
-- pode desligar a qualquer momento pela mesma rota.
-- preferencias_comunicacao_atualizadas_em guarda quando o cliente
-- mexeu pela última vez (registro do consentimento/revogação);
-- NULL significa "nunca mexeu" — vale o padrão desligado.
--
-- Idempotente e sem apagar dados: rodar de novo não muda valores
-- já salvos pelos clientes (ADD COLUMN IF NOT EXISTS não toca nas
-- colunas existentes).

ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS ofertas_email BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS ofertas_whatsapp BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS preferencias_comunicacao_atualizadas_em TIMESTAMPTZ;
