-- Migração 006: frete por quilômetro.
--
-- Aplique DEPOIS da migração 005, no banco que já está no ar, ANTES de
-- subir o backend novo no Render:
--   psql "$DATABASE_URL" -f db/migrations/006-frete-por-km.sql
--
-- Regra aprovada pela dona: sai o frete fixo por zona de CEP e entra
-- valor base + valor por km a partir do Shopping Barra, só para CEPs
-- de Salvador (prefixo de 3 dígitos entre 400 e 425). Padrões:
-- R$ 8,00 de base + R$ 1,50/km.
--
-- Idempotente e sem apagar dados:
-- - store_settings ganha frete_base_centavos, frete_por_km_centavos e
--   as coordenadas da loja (origem das entregas), com os padrões
--   acima; o dono edita depois na Central do lojista;
-- - orders ganha distancia_entrega_km (a distância de rota cotada no
--   pedido de entrega; NULL em retirada e em pedidos antigos);
-- - delivery_zones NÃO é apagada: vira legado/histórico. A cotação e
--   o pedido não usam mais as zonas.
--
-- As coordenadas padrão são aproximadas do Shopping Barra
-- (Av. Centenário, 2992, Salvador/BA), ponto de retirada e origem das
-- entregas. Para instalações novas, o db/schema.sql já traz tudo isto.

-- ==========================================================
-- Frete por quilômetro e coordenadas da loja
-- ==========================================================
ALTER TABLE store_settings
    ADD COLUMN IF NOT EXISTS frete_base_centavos INTEGER NOT NULL
        DEFAULT 800 CHECK (frete_base_centavos >= 0);

ALTER TABLE store_settings
    ADD COLUMN IF NOT EXISTS frete_por_km_centavos INTEGER NOT NULL
        DEFAULT 150 CHECK (frete_por_km_centavos >= 0);

ALTER TABLE store_settings
    ADD COLUMN IF NOT EXISTS loja_latitude DOUBLE PRECISION NOT NULL
        DEFAULT -13.0068;

ALTER TABLE store_settings
    ADD COLUMN IF NOT EXISTS loja_longitude DOUBLE PRECISION NOT NULL
        DEFAULT -38.5247;

-- Garante a linha única de configurações (com os padrões acima, se
-- ela ainda não existir). Linha existente fica como está e recebe os
-- padrões de frete nas colunas novas.
INSERT INTO store_settings (id, whatsapp_loja)
VALUES (1, '5574981119595')
ON CONFLICT (id) DO NOTHING;

-- ==========================================================
-- Distância cotada no pedido de entrega
-- ==========================================================
-- Km de rota (2 casas) usados na conta do frete do pedido. NULL em
-- pedido de retirada e nos pedidos anteriores a esta migração.
ALTER TABLE orders
    ADD COLUMN IF NOT EXISTS distancia_entrega_km NUMERIC(8,2)
        CHECK (distancia_entrega_km IS NULL
               OR distancia_entrega_km >= 0);
