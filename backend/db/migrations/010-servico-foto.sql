-- Migração 010: foto do serviço (imagem_url em services).
--
-- Aplique no banco que já está no ar, ANTES de subir o backend novo
-- no Render:
--   psql "$DATABASE_URL" -f db/migrations/010-servico-foto.sql
--
-- Aplique DEPOIS da migração 009 (modalidade/horários dos
-- veterinários). Esta migração é independente dela — só depende da
-- tabela services (migração 004).
--
-- Pedido da dona: ao criar/editar um serviço na Central, o
-- proprietário coloca a foto do serviço, que aparece na lateral do
-- cartão na página principal. A coluna segue o mesmo nome da foto do
-- produto (imagem_url), mas é TEXT: além de URL https://, a API
-- aceita data URL de imagem (JPEG/PNG/WebP em base64, até cerca de
-- 400 mil caracteres, como a foto do pet). A validação do formato é
-- da API; aqui a coluna é só texto anulável.
--
-- Idempotente e sem apagar dados: os serviços existentes (inclusive
-- o seed dos 9) ficam com imagem_url NULL — sem foto fictícia — até
-- o proprietário colocar uma foto na Central.

ALTER TABLE services
    ADD COLUMN IF NOT EXISTS imagem_url TEXT;
