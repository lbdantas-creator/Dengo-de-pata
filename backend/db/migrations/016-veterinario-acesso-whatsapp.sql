-- Migração 016: acesso do veterinário + WhatsApp oficial.
--
-- - Novo papel 'veterinario' em customers, vinculado a um
--   cadastro em veterinarians (veterinarian_id, único parcial,
--   obrigatório só nesse papel).
-- - veterinarians ganha whatsapp (opcional no cadastro,
--   obrigatório para criar acesso/aviso — regra da API), crmv
--   opcional e link_teleconsulta_padrao (https, regra da API).
-- - appointments ganha link_teleconsulta (da consulta),
--   presenca_confirmada_em/via e o consentimento dos lembretes
--   por WhatsApp com carimbo.
-- - Prontuários (um por consulta), receitas e arquivos clínicos,
--   com revisões (foto anterior a cada edição, sem DELETE).
-- - Alertas internos (equipe/dona/veterinário) idempotentes.
-- - Outbox do WhatsApp oficial (whatsapp_mensagens) e eventos
--   do webhook deduplicados (whatsapp_eventos).
-- - Notificações clínicas novas para o tutor.
--
-- Idempotente: pode rodar mais de uma vez sem erro.
--
-- Ordem segura de publicação: aplicar esta migração ANTES de
-- publicar o código novo (as colunas e tabelas novas são usadas
-- nas consultas). Não aplicar sem aprovação da dona.

-- ==========================================================
-- Veterinários: whatsapp, crmv e link padrão de teleconsulta
-- ==========================================================
ALTER TABLE veterinarians
    ADD COLUMN IF NOT EXISTS whatsapp VARCHAR(30),
    ADD COLUMN IF NOT EXISTS crmv VARCHAR(40),
    ADD COLUMN IF NOT EXISTS link_teleconsulta_padrao TEXT;

-- ==========================================================
-- Contas: papel veterinario vinculado
-- ==========================================================
ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS veterinarian_id BIGINT;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'customers_veterinarian_id_fkey'
    ) THEN
        ALTER TABLE customers
            ADD CONSTRAINT customers_veterinarian_id_fkey
            FOREIGN KEY (veterinarian_id)
            REFERENCES veterinarians (id) ON DELETE RESTRICT;
    END IF;
END $$;

-- O CHECK de papel antigo (inline no schema) sai e entra o novo,
-- com nome próprio. Se a 016 rodar de novo, o novo já existe e
-- nada muda.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'customers_role_check'
    ) THEN
        ALTER TABLE customers
            DROP CONSTRAINT customers_role_check;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'customers_role_veterinario_check'
    ) THEN
        ALTER TABLE customers
            ADD CONSTRAINT customers_role_veterinario_check
            CHECK (role IN (
                'cliente', 'funcionario', 'dono', 'veterinario'
            ));
    END IF;

    -- Vínculo obrigatório só no papel veterinario: conta de
    -- veterinário sem cadastro e conta comum apontando para um
    -- veterinário são os dois proibidos.
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'customers_veterinario_vinculo_check'
    ) THEN
        ALTER TABLE customers
            ADD CONSTRAINT customers_veterinario_vinculo_check
            CHECK (
                (role = 'veterinario'
                    AND veterinarian_id IS NOT NULL)
                OR (role <> 'veterinario'
                    AND veterinarian_id IS NULL)
            );
    END IF;
END $$;

-- Um acesso por veterinário.
CREATE UNIQUE INDEX IF NOT EXISTS customers_veterinarian_id_unique
    ON customers (veterinarian_id)
    WHERE veterinarian_id IS NOT NULL;

-- ==========================================================
-- Agendamentos: link, presença e consentimento
-- ==========================================================
ALTER TABLE appointments
    ADD COLUMN IF NOT EXISTS link_teleconsulta TEXT,
    ADD COLUMN IF NOT EXISTS presenca_confirmada_em TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS presenca_confirmada_via VARCHAR(30),
    ADD COLUMN IF NOT EXISTS lembretes_whatsapp_consentidos
        BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS lembretes_whatsapp_consentimento_em
        TIMESTAMPTZ;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'appointments_presenca_via_check'
    ) THEN
        ALTER TABLE appointments
            ADD CONSTRAINT appointments_presenca_via_check
            CHECK (
                presenca_confirmada_via IS NULL
                OR presenca_confirmada_via IN (
                    'whatsapp_botao', 'link_confirmacao', 'clube'
                )
            );
    END IF;
END $$;

-- ==========================================================
-- Prontuários, receitas e arquivos clínicos
-- ==========================================================
CREATE TABLE IF NOT EXISTS prontuarios (
    id                   BIGSERIAL PRIMARY KEY,
    pet_id               BIGINT NOT NULL
        REFERENCES pets (id) ON DELETE CASCADE,
    -- Um prontuário por consulta.
    appointment_id       BIGINT NOT NULL
        CONSTRAINT prontuarios_appointment_unique UNIQUE
        REFERENCES appointments (id) ON DELETE CASCADE,
    veterinario_id       BIGINT NOT NULL
        REFERENCES veterinarians (id) ON DELETE RESTRICT,
    criado_por           BIGINT
        REFERENCES customers (id) ON DELETE SET NULL,
    atualizado_por       BIGINT
        REFERENCES customers (id) ON DELETE SET NULL,
    motivo               TEXT NOT NULL,
    observacoes_exame    TEXT,
    diagnostico          TEXT,
    conduta              TEXT,
    retorno_recomendado  TEXT,
    -- Nunca sai para o tutor; só veterinário autor e dona.
    observacao_interna   TEXT,
    versao               INTEGER NOT NULL DEFAULT 1
        CHECK (versao > 0),
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS prontuarios_pet_idx
    ON prontuarios (pet_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS prontuarios_veterinario_idx
    ON prontuarios (veterinario_id, created_at DESC, id DESC);

-- Foto do prontuário antes de cada edição (revisão/auditoria).
CREATE TABLE IF NOT EXISTS prontuario_revisoes (
    id             BIGSERIAL PRIMARY KEY,
    prontuario_id  BIGINT NOT NULL
        REFERENCES prontuarios (id) ON DELETE CASCADE,
    versao         INTEGER NOT NULL,
    snapshot       JSONB NOT NULL,
    alterado_por   BIGINT
        REFERENCES customers (id) ON DELETE SET NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS prontuario_revisoes_prontuario_idx
    ON prontuario_revisoes (prontuario_id, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS receitas (
    id                  BIGSERIAL PRIMARY KEY,
    pet_id              BIGINT NOT NULL
        REFERENCES pets (id) ON DELETE CASCADE,
    appointment_id      BIGINT NOT NULL
        REFERENCES appointments (id) ON DELETE CASCADE,
    veterinario_id      BIGINT NOT NULL
        REFERENCES veterinarians (id) ON DELETE RESTRICT,
    criado_por          BIGINT
        REFERENCES customers (id) ON DELETE SET NULL,
    atualizado_por      BIGINT
        REFERENCES customers (id) ON DELETE SET NULL,
    orientacoes_gerais  TEXT,
    -- [{medicamento, dose, frequencia, duracao, orientacoes}],
    -- de 1 a 30 itens (regra da API).
    itens               JSONB NOT NULL,
    versao              INTEGER NOT NULL DEFAULT 1
        CHECK (versao > 0),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS receitas_pet_idx
    ON receitas (pet_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS receitas_veterinario_idx
    ON receitas (veterinario_id, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS receita_revisoes (
    id             BIGSERIAL PRIMARY KEY,
    receita_id     BIGINT NOT NULL
        REFERENCES receitas (id) ON DELETE CASCADE,
    versao         INTEGER NOT NULL,
    snapshot       JSONB NOT NULL,
    alterado_por   BIGINT
        REFERENCES customers (id) ON DELETE SET NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS receita_revisoes_receita_idx
    ON receita_revisoes (receita_id, created_at DESC, id DESC);

-- Arquivo clínico (exame, foto, PDF): o binário mora no banco
-- (BYTEA, até 5 MiB) e só sai pela rota de download com a
-- permissão conferida. Tipo conferido pelos magic bytes na API.
CREATE TABLE IF NOT EXISTS arquivos_clinicos (
    id              BIGSERIAL PRIMARY KEY,
    pet_id          BIGINT NOT NULL
        REFERENCES pets (id) ON DELETE CASCADE,
    appointment_id  BIGINT
        REFERENCES appointments (id) ON DELETE SET NULL,
    prontuario_id   BIGINT
        REFERENCES prontuarios (id) ON DELETE SET NULL,
    veterinario_id  BIGINT NOT NULL
        REFERENCES veterinarians (id) ON DELETE RESTRICT,
    criado_por      BIGINT
        REFERENCES customers (id) ON DELETE SET NULL,
    titulo          VARCHAR(160) NOT NULL,
    nome_original   VARCHAR(255) NOT NULL,
    mime_type       VARCHAR(50) NOT NULL
        CHECK (mime_type IN (
            'image/jpeg', 'image/png', 'image/webp',
            'application/pdf'
        )),
    tamanho_bytes   INTEGER NOT NULL
        CHECK (tamanho_bytes > 0
               AND tamanho_bytes <= 5242880),
    conteudo        BYTEA NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS arquivos_clinicos_pet_idx
    ON arquivos_clinicos (pet_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS arquivos_clinicos_veterinario_idx
    ON arquivos_clinicos (veterinario_id, created_at DESC, id DESC);

-- ==========================================================
-- Alertas internos (equipe, dona, veterinário)
-- ==========================================================
CREATE TABLE IF NOT EXISTS alertas_internos (
    id                   BIGSERIAL PRIMARY KEY,
    tipo                 VARCHAR(60) NOT NULL,
    titulo               VARCHAR(160) NOT NULL,
    mensagem             VARCHAR(1000) NOT NULL,
    destinatario_tipo    VARCHAR(20) NOT NULL
        CHECK (destinatario_tipo IN (
            'equipe', 'dono', 'veterinario'
        )),
    veterinario_id       BIGINT
        REFERENCES veterinarians (id) ON DELETE CASCADE,
    appointment_id       BIGINT
        REFERENCES appointments (id) ON DELETE SET NULL,
    pet_id               BIGINT
        REFERENCES pets (id) ON DELETE SET NULL,
    -- Repetir o evento não duplica o alerta.
    chave_idempotencia   VARCHAR(160) NOT NULL
        CONSTRAINT alertas_internos_chave_unique UNIQUE,
    lida                 BOOLEAN NOT NULL DEFAULT FALSE,
    lida_por             BIGINT
        REFERENCES customers (id) ON DELETE SET NULL,
    lida_em              TIMESTAMPTZ,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CHECK (
        (destinatario_tipo = 'veterinario'
            AND veterinario_id IS NOT NULL)
        OR (destinatario_tipo <> 'veterinario'
            AND veterinario_id IS NULL)
    )
);

CREATE INDEX IF NOT EXISTS alertas_internos_destinatario_idx
    ON alertas_internos (
        destinatario_tipo, veterinario_id, lida,
        created_at DESC, id DESC
    );

-- ==========================================================
-- WhatsApp oficial: outbox e eventos do webhook
-- ==========================================================
CREATE TABLE IF NOT EXISTS whatsapp_mensagens (
    id                    BIGSERIAL PRIMARY KEY,
    -- Ex.: lembrete_24h:123, presenca-confirmada-veterinario:123.
    chave_idempotencia    VARCHAR(160) NOT NULL
        CONSTRAINT whatsapp_mensagens_chave_unique UNIQUE,
    tipo                  VARCHAR(50) NOT NULL
        CHECK (tipo IN (
            'lembrete_24h',
            'lembrete_1h',
            'presenca_confirmada_veterinario',
            'presenca_confirmada_proprietario'
        )),
    -- Só no lembrete_1h: presencial, teleconsulta_com_link ou
    -- teleconsulta_sem_link (decide o template).
    variante              VARCHAR(40),
    appointment_id        BIGINT
        REFERENCES appointments (id) ON DELETE SET NULL,
    destinatario_tipo     VARCHAR(20) NOT NULL
        CHECK (destinatario_tipo IN (
            'cliente', 'veterinario', 'proprietario'
        )),
    -- Só dígitos com DDI; NULL quando não há número válido.
    numero_destino        VARCHAR(20),
    template_nome         VARCHAR(120),
    idioma                VARCHAR(20) NOT NULL DEFAULT 'pt_BR',
    parametros            JSONB NOT NULL DEFAULT '[]',
    botoes                JSONB NOT NULL DEFAULT '[]',
    status                VARCHAR(50) NOT NULL DEFAULT 'pendente'
        CHECK (status IN (
            'pendente',
            'enviando',
            'enviado',
            'entregue',
            'lido',
            'falha',
            'cancelado',
            'nao_enviado_configuracao',
            'nao_enviado_sem_consentimento',
            'nao_enviado_sem_numero',
            'nao_enviado_mesmo_numero',
            'nao_enviado_atrasado'
        )),
    erro                  TEXT,
    tentativas            INTEGER NOT NULL DEFAULT 0,
    proxima_tentativa_em  TIMESTAMPTZ,
    provider_message_id   VARCHAR(120),
    provider_status       VARCHAR(30),
    enviado_em            TIMESTAMPTZ,
    entregue_em           TIMESTAMPTZ,
    lido_em               TIMESTAMPTZ,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS
    whatsapp_mensagens_provider_id_unique
    ON whatsapp_mensagens (provider_message_id)
    WHERE provider_message_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS whatsapp_mensagens_fila_idx
    ON whatsapp_mensagens (status, proxima_tentativa_em, created_at);
CREATE INDEX IF NOT EXISTS whatsapp_mensagens_appointment_idx
    ON whatsapp_mensagens (appointment_id, tipo);
CREATE INDEX IF NOT EXISTS whatsapp_mensagens_created_idx
    ON whatsapp_mensagens (created_at DESC, id DESC);

-- Eventos do webhook já processados (a Meta reenvia até receber
-- 200; o mesmo wamid/status não processa duas vezes). O resumo
-- guarda só tipo/status e número mascarado, nunca o payload.
CREATE TABLE IF NOT EXISTS whatsapp_eventos (
    id          BIGSERIAL PRIMARY KEY,
    evento_id   VARCHAR(200) NOT NULL
        CONSTRAINT whatsapp_eventos_evento_unique UNIQUE,
    tipo        VARCHAR(30) NOT NULL,
    resumo      JSONB NOT NULL DEFAULT '{}',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ==========================================================
-- Notificações clínicas do tutor
-- ==========================================================
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'notifications_tipo_check'
    ) THEN
        ALTER TABLE notifications
            DROP CONSTRAINT notifications_tipo_check;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'notifications_tipo_clinico_check'
    ) THEN
        ALTER TABLE notifications
            ADD CONSTRAINT notifications_tipo_clinico_check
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
                'pedido_cancelado',
                'prontuario_disponivel',
                'receita_disponivel',
                'arquivo_clinico_disponivel'
            ));
    END IF;
END $$;
