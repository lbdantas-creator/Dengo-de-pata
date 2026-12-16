-- Migração 009: modalidade e grade de horários por veterinário.
--
-- Aplique DEPOIS da migração 008, no banco que já está no ar, ANTES
-- de subir o backend novo no Render (o backend novo lê e grava
-- estas colunas; sem a migração, listar veterinários, consultar
-- disponibilidade e agendar respondem erro):
--   psql "$DATABASE_URL" -f db/migrations/009-veterinarios-modalidade-horarios.sql
--
-- Regra aprovada pela dona: ela define, por veterinário, a
-- modalidade da consulta ('presencial', 'teleconsulta' ou
-- 'ambos') e os horários de atendimento dele. A disponibilidade
-- respeita a grade do veterinário escolhido, um veterinário não
-- pode ter duas consultas no mesmo horário e, quando ele atende
-- nos dois formatos, o cliente escolhe a modalidade ao agendar
-- (appointments.modalidade_consulta).
--
-- A grade fica em veterinarians.horarios (JSONB), objeto
-- dia -> lista de horas cheias de início:
--   {"1":[8,9,10],"2":[14,15]}   (1 = segunda ... 6 = sábado)
-- Grade vazia ({}) é a grade padrão da loja, de segunda a sábado
-- das 08:00 às 17:00. É assim que a veterinária já cadastrada
-- fica: presencial, grade padrão, atendendo como sempre, sem a
-- dona precisar preencher nada.
--
-- Anti-duplicidade de horário, sem enfraquecer: o índice único
-- antigo era por serviço+horário para TODOS os agendamentos, o
-- que impediria dois veterinários de atenderem no mesmo horário.
-- Ele vira dois índices únicos parciais:
-- - consulta com veterinário: único por veterinario_id+data_hora
--   (o mesmo veterinário nunca tem duas consultas ativas no
--   mesmo horário; veterinários diferentes podem);
-- - demais agendamentos (sem veterinário): único por
--   servico+data_hora, como sempre foi.
-- Cancelados continuam fora dos dois índices, liberando o
-- horário. Nenhum dado existente viola os índices novos: eles
-- são mais fracos que o antigo justamente onde a regra nova
-- permite (veterinários diferentes no mesmo horário), e iguais
-- no resto.
--
-- Idempotente e sem apagar dados: colunas com ADD COLUMN IF NOT
-- EXISTS e padrões que preservam quem já está cadastrado;
-- rodar de novo não troca os índices já trocados.
--
-- Para instalações novas, o db/schema.sql já traz tudo isto.

-- ==========================================================
-- Modalidade e grade de horários do veterinário
-- ==========================================================
ALTER TABLE veterinarians
    ADD COLUMN IF NOT EXISTS modalidade VARCHAR(20) NOT NULL
        DEFAULT 'presencial'
        CONSTRAINT veterinarians_modalidade_check
        CHECK (modalidade IN ('presencial', 'teleconsulta', 'ambos'));

ALTER TABLE veterinarians
    ADD COLUMN IF NOT EXISTS horarios JSONB NOT NULL DEFAULT '{}';

-- ==========================================================
-- Modalidade escolhida na consulta
-- ==========================================================
-- NULL em agendamento antigo, em outro serviço e em consulta
-- marcada sem veterinário e sem modalidade informada.
ALTER TABLE appointments
    ADD COLUMN IF NOT EXISTS modalidade_consulta VARCHAR(20)
        CONSTRAINT appointments_modalidade_consulta_check
        CHECK (modalidade_consulta IS NULL
               OR modalidade_consulta IN ('presencial', 'teleconsulta'));

-- ==========================================================
-- Índices únicos parciais de horário
-- ==========================================================
-- Primeiro o índice por veterinário (nunca conflita com dado
-- existente, porque o índice antigo era ainda mais restrito).
CREATE UNIQUE INDEX IF NOT EXISTS appointments_veterinario_horario_ativo_unique
    ON appointments (veterinario_id, data_hora)
    WHERE status <> 'cancelado' AND veterinario_id IS NOT NULL;

-- Depois, troca o índice antigo por serviço+horário pela versão
-- que vale só para agendamento sem veterinário. Se ele já for a
-- versão nova (migração rodada de novo), não mexe.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_indexes
        WHERE indexname = 'appointments_servico_horario_ativo_unique'
          AND indexdef NOT LIKE '%veterinario_id IS NULL%'
    ) THEN
        DROP INDEX appointments_servico_horario_ativo_unique;
    END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS appointments_servico_horario_ativo_unique
    ON appointments (servico, data_hora)
    WHERE status <> 'cancelado' AND veterinario_id IS NULL;
