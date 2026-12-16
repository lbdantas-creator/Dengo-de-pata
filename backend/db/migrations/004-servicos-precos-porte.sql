-- Migração 004: serviços com preços por porte, foto e avatar do pet.
--
-- Aplique DEPOIS da migração 003, no banco que já está no ar:
--   psql "$DATABASE_URL" -f db/migrations/004-servicos-precos-porte.sql
--
-- Idempotente e sem apagar dados: cria a tabela de serviços, semeia os
-- 9 serviços com a tabela de preços aprovada pela dona e amplia a
-- lista de serviços agendáveis com "Banho" e "Tosa" (antes só existia
-- "Banho e tosa"). O seed usa ON CONFLICT (nome) DO NOTHING: rodar de
-- novo nunca sobrescreve preços que o dono já tenha editado.
-- Para instalações novas, o db/schema.sql já traz tudo isto.

-- ==========================================================
-- Serviços com preços por porte
-- ==========================================================
-- Cada serviço precifica de um jeito só:
-- - por porte: preco_pequeno/medio/grande_centavos (banho, tosa...);
-- - fixo: preco_fixo_centavos (adestramento, R$ 100 a sessão
--   para todos os portes);
-- - "a partir de": preco_fixo_centavos com a_partir_de = TRUE
--   (consulta veterinária, a partir de R$ 100; vacinação, cujo
--   valor final depende da vacina).
-- cobrado_por diz a que o preço se refere: 'atendimento' (avulso),
-- 'diaria' (creche) ou 'sessao' (adestramento). especie diz para quem
-- o serviço é: 'caes', 'gatos' ou 'caes_e_gatos'. Serviço inativo
-- (ativo = FALSE) some da vitrine pública,
-- mas continua visível para a equipe.
CREATE TABLE IF NOT EXISTS services (
    id                      BIGSERIAL PRIMARY KEY,
    nome                    VARCHAR(80) NOT NULL,
    descricao               VARCHAR(1000),
    -- Para quem é o serviço, como nos filtros da Central do lojista.
    especie                 VARCHAR(20) NOT NULL DEFAULT 'caes_e_gatos'
        CHECK (especie IN ('caes', 'gatos', 'caes_e_gatos')),
    -- A que o preço se refere: atendimento avulso, diária ou sessão.
    cobrado_por             VARCHAR(20) NOT NULL DEFAULT 'atendimento'
        CHECK (cobrado_por IN ('atendimento', 'diaria', 'sessao')),
    -- Preços em centavos (4500 = R$ 45,00), para não ter erro de
    -- arredondamento de ponto flutuante com dinheiro.
    preco_pequeno_centavos  INTEGER
        CHECK (preco_pequeno_centavos IS NULL
            OR preco_pequeno_centavos >= 0),
    preco_medio_centavos    INTEGER
        CHECK (preco_medio_centavos IS NULL
            OR preco_medio_centavos >= 0),
    preco_grande_centavos   INTEGER
        CHECK (preco_grande_centavos IS NULL
            OR preco_grande_centavos >= 0),
    preco_fixo_centavos     INTEGER
        CHECK (preco_fixo_centavos IS NULL
            OR preco_fixo_centavos >= 0),
    a_partir_de             BOOLEAN NOT NULL DEFAULT FALSE,
    -- Duração típica em minutos, para a vitrine e a agenda.
    duracao_min             INTEGER
        CHECK (duracao_min IS NULL OR duracao_min > 0),
    ativo                   BOOLEAN NOT NULL DEFAULT TRUE,
    -- Posição na vitrine (menor aparece primeiro).
    ordem                   INTEGER NOT NULL DEFAULT 0,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT services_nome_unique UNIQUE (nome)
);

-- Acelera a vitrine pública (ativos, na ordem de exibição).
CREATE INDEX IF NOT EXISTS services_ativo_ordem_idx
    ON services (ativo, ordem, id);

-- Seed com a tabela aprovada pela dona. ON CONFLICT DO NOTHING para
-- nunca sobrescrever preço editado depois.
INSERT INTO services
    (nome, descricao, especie, cobrado_por, preco_pequeno_centavos,
     preco_medio_centavos, preco_grande_centavos, preco_fixo_centavos,
     a_partir_de, duracao_min, ordem)
VALUES
    ('Banho',
     'Banho completo com shampoo próprio para pets e secagem.',
     'caes', 'atendimento', 4500, 6000, 7500, NULL, FALSE, 60, 1),
    ('Tosa',
     'Tosa no estilo escolhido pelo tutor.',
     'caes', 'atendimento', 6000, 7500, 9000, NULL, FALSE, 60, 2),
    ('Banho e tosa',
     'Banho completo e tosa no mesmo atendimento.',
     'caes', 'atendimento', 8500, 10500, 12500, NULL, FALSE, 90, 3),
    ('Tosa higiênica',
     'Tosa das patinhas e das áreas íntimas.',
     'caes', 'atendimento', 3500, 4500, 5500, NULL, FALSE, 30, 4),
    ('Hidratação e estética',
     'Hidratação da pelagem e cuidados de estética.',
     'caes', 'atendimento', 5000, 6500, 8000, NULL, FALSE, 60, 5),
    ('Consulta veterinária',
     'Avaliação clínica com o veterinário.',
     'caes_e_gatos', 'atendimento', NULL, NULL, NULL, 10000, TRUE,
     40, 6),
    ('Vacinação',
     'Aplicação de vacinas conforme a carteirinha do pet.',
     'caes_e_gatos', 'atendimento', NULL, NULL, NULL, 8000, TRUE,
     20, 7),
    ('Creche/Day Care',
     'Um dia de creche com brincadeiras e socialização.',
     'caes_e_gatos', 'diaria', 6000, 7000, 8000, NULL, FALSE, NULL, 8),
    ('Adestramento',
     'Sessão de adestramento com treinador.',
     'caes_e_gatos', 'sessao', NULL, NULL, NULL, 10000, FALSE, 60, 9)
ON CONFLICT (nome) DO NOTHING;

-- ==========================================================
-- Agendamento: "Banho" e "Tosa" também são agendáveis
-- ==========================================================
-- A lista fechada de serviços agendáveis mora num CHECK da tabela
-- appointments (criado sem nome na migração 002, então o PostgreSQL
-- deu um nome automático). Para ampliar a lista sem depender desse
-- nome, removemos qualquer CHECK sobre a coluna servico e criamos o
-- novo já nomeado. Rodar de novo repete a troca com a mesma lista,
-- sem apagar agendamento nenhum.
DO $$
DECLARE
    restricao RECORD;
BEGIN
    IF to_regclass('public.appointments') IS NOT NULL THEN
        FOR restricao IN
            SELECT conname
            FROM pg_constraint
            WHERE conrelid = 'public.appointments'::regclass
              AND contype = 'c'
              AND pg_get_constraintdef(oid) LIKE '%servico%'
        LOOP
            EXECUTE format(
                'ALTER TABLE appointments DROP CONSTRAINT %I',
                restricao.conname
            );
        END LOOP;

        ALTER TABLE appointments
            ADD CONSTRAINT appointments_servico_check CHECK (servico IN (
                'Banho',
                'Tosa',
                'Banho e tosa',
                'Tosa higiênica',
                'Hidratação e estética',
                'Consulta veterinária',
                'Vacinação',
                'Creche/Day Care',
                'Adestramento'
            ));
    END IF;
END $$;


-- ==========================================================
-- Foto do pet
-- ==========================================================
-- O cliente carrega a foto do pet no cadastro e troca quando
-- quiser. A foto vai como data URL de imagem (o site
-- redimensiona/comprime antes de enviar e a API valida formato
-- e tamanho); NULL significa pet sem foto.
ALTER TABLE pets
    ADD COLUMN IF NOT EXISTS foto_url TEXT;

-- Sem foto, o cliente pode escolher um modelo de avatar por raça
-- (ilustração própria do site). NULL = sem modelo; a foto real,
-- quando existe, tem prioridade na exibição.
ALTER TABLE pets
    ADD COLUMN IF NOT EXISTS avatar_modelo VARCHAR(40);
