-- Migração 007: veterinários e valor da consulta por veterinário.
--
-- Aplique DEPOIS da migração 006, no banco que já está no ar, ANTES de
-- subir o backend novo no Render (o backend novo lê e grava estas
-- colunas; sem a migração, agendar e listar respondem erro):
--   psql "$DATABASE_URL" -f db/migrations/007-veterinarios.sql
--
-- Regra aprovada pela dona: ela cadastra os veterinários (nome,
-- especialidade e valor da consulta de cada um) e, ao agendar uma
-- Consulta veterinária, o cliente escolhe o veterinário e vê o
-- valor dele. O agendamento guarda o veterinário escolhido e uma
-- foto do valor na hora de agendar (valor_consulta_centavos), para
-- mudar o valor no cadastro depois não alterar consulta já marcada.
--
-- Idempotente e sem apagar dados:
-- - cria a tabela veterinarians (vazia: nenhum veterinário fictício
--   é cadastrado aqui; quem cadastra é a dona, pela Central);
-- - appointments ganha veterinario_id (FK anulável) e
--   valor_consulta_centavos (anulável): agendamentos antigos e os
--   de outros serviços ficam com NULL nos dois, como sempre foram.
--
-- Veterinário desativado (ativo = FALSE) some da lista de escolha,
-- mas a linha continua existindo para o histórico apontar para ele;
-- por isso a API desativa em vez de apagar. Se um dia a linha for
-- apagada à mão no banco, o ON DELETE SET NULL preserva o
-- agendamento e o valor cobrado.
--
-- Para instalações novas, o db/schema.sql já traz tudo isto.

-- ==========================================================
-- Veterinários cadastrados pela dona
-- ==========================================================
CREATE TABLE IF NOT EXISTS veterinarians (
    id                      BIGSERIAL PRIMARY KEY,
    nome                    VARCHAR(120) NOT NULL,
    especialidade           VARCHAR(120) NOT NULL,
    -- Valor da consulta em centavos (15000 = R$ 150,00), para não
    -- ter erro de arredondamento de ponto flutuante com dinheiro.
    valor_consulta_centavos INTEGER NOT NULL
        CHECK (valor_consulta_centavos > 0),
    ativo                   BOOLEAN NOT NULL DEFAULT TRUE,
    -- Posição na lista de escolha (menor aparece primeiro).
    ordem                   INTEGER NOT NULL DEFAULT 0,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Acelera a vitrine pública (ativos, na ordem de exibição).
CREATE INDEX IF NOT EXISTS veterinarians_ativo_ordem_idx
    ON veterinarians (ativo, ordem, nome);

-- ==========================================================
-- Veterinário e valor da consulta no agendamento
-- ==========================================================
ALTER TABLE appointments
    ADD COLUMN IF NOT EXISTS veterinario_id BIGINT
        CONSTRAINT appointments_veterinario_id_fkey
        REFERENCES veterinarians (id) ON DELETE SET NULL;

-- Foto do valor do veterinário na hora de agendar. NULL em
-- agendamento antigo, em outro serviço e em consulta marcada sem
-- veterinário (quando não havia nenhum ativo cadastrado).
ALTER TABLE appointments
    ADD COLUMN IF NOT EXISTS valor_consulta_centavos INTEGER
        CONSTRAINT appointments_valor_consulta_centavos_check
        CHECK (valor_consulta_centavos IS NULL
               OR valor_consulta_centavos > 0);

CREATE INDEX IF NOT EXISTS appointments_veterinario_id_idx
    ON appointments (veterinario_id);
