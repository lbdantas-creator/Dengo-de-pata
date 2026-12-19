-- Migração 018: receita em arquivo e linha do tempo do prontuário.
--
-- - arquivos_clinicos ganha categoria: 'arquivo' (padrão, inclusive
--   para os arquivos já existentes), 'exame', 'foto' ou 'receita'
--   (receita enviada como arquivo pelo veterinário, em
--   POST /api/veterinario/pets/:petId/receitas-arquivo). O binário,
--   o limite de 5 MiB e a conferência por magic bytes continuam os
--   mesmos da migração 016 — nenhuma tabela nova de arquivo.
-- - receita_id (opcional) liga o arquivo a uma receita estruturada
--   já existente, quando o veterinário envia o arquivo dela.
-- - data_documento (opcional) é a data da receita/exame, que pode
--   ser anterior ao envio; a linha do tempo única do prontuário
--   (GET /api/veterinario/pets/:petId/prontuario e
--   GET /api/clube/pets/:petId/prontuario) ordena o arquivo por ela
--   quando existe e por created_at quando não existe.
--
-- - veterinarians ganha assinatura_url: imagem da assinatura do
--   próprio veterinário (data URL PNG/JPEG/WebP de até cerca de
--   300 KB, conferida por magic bytes na API), para imprimir na
--   receita. Só o próprio veterinário envia/troca/remove (Meu
--   perfil); nunca sai na vitrine pública nem para funcionário —
--   o tutor só a recebe na receita liberada do pet dele.
--
-- Nome do cliente não precisa de coluna nova: só o próprio cliente
-- altera o nome (PATCH /api/perfil/nome); a rota da proprietária
-- corrigir nome de cliente passa a responder 403. Auditoria humana
-- (descricao_humana/detalhe_humano) é tradução na API, sem coluna.
--
-- Idempotente: pode rodar mais de uma vez sem erro.
--
-- Ordem segura de publicação: aplicar esta migração ANTES de
-- publicar o código novo (as colunas novas são usadas nas
-- consultas). Não aplicar sem aprovação da dona.

ALTER TABLE arquivos_clinicos
    ADD COLUMN IF NOT EXISTS categoria VARCHAR(20)
        NOT NULL DEFAULT 'arquivo';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'arquivos_clinicos_categoria_check'
    ) THEN
        ALTER TABLE arquivos_clinicos
            ADD CONSTRAINT arquivos_clinicos_categoria_check
            CHECK (categoria IN (
                'arquivo', 'exame', 'foto', 'receita'
            ));
    END IF;
END $$;

ALTER TABLE arquivos_clinicos
    ADD COLUMN IF NOT EXISTS receita_id BIGINT;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'arquivos_clinicos_receita_id_fkey'
    ) THEN
        ALTER TABLE arquivos_clinicos
            ADD CONSTRAINT arquivos_clinicos_receita_id_fkey
            FOREIGN KEY (receita_id)
            REFERENCES receitas (id) ON DELETE SET NULL;
    END IF;
END $$;

ALTER TABLE arquivos_clinicos
    ADD COLUMN IF NOT EXISTS data_documento TIMESTAMPTZ;

-- Arquivos antigos ficam como 'arquivo' (o padrão da coluna);
-- esta linha só corrige um eventual NULL de uma aplicação parcial.
UPDATE arquivos_clinicos
SET categoria = 'arquivo'
WHERE categoria IS NULL;

CREATE INDEX IF NOT EXISTS arquivos_clinicos_pet_categoria_idx
    ON arquivos_clinicos (
        pet_id, categoria,
        COALESCE(data_documento, created_at) DESC, id DESC
    );

-- ==========================================================
-- Assinatura do veterinário (receita para impressão)
-- ==========================================================
ALTER TABLE veterinarians
    ADD COLUMN IF NOT EXISTS assinatura_url TEXT;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'veterinarians_assinatura_url_check'
    ) THEN
        ALTER TABLE veterinarians
            ADD CONSTRAINT veterinarians_assinatura_url_check
            CHECK (
                assinatura_url IS NULL
                OR (
                    length(assinatura_url) <= 450000
                    AND assinatura_url LIKE 'data:image/%;base64,%'
                )
            );
    END IF;
END $$;
