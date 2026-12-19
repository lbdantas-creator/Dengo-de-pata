-- Migração 017: serviços inativáveis/excluíveis, identidade da
-- loja, cadastro completo da equipe e lista de clientes real.
--
-- - services ganha excluido_em (exclusão lógica): serviço
--   excluído some da Central, da vitrine e do agendamento, o
--   histórico fica e o nome pode ser reutilizado (o índice
--   único de nome vira parcial, só entre não excluídos).
--   Inativar continua sendo ativo = FALSE.
-- - appointments ganha servico_id (vínculo com o serviço
--   agendado), preenchido para os agendamentos existentes pelo
--   nome guardado. O nome (servico) e o valor
--   (valor_servico_centavos) já eram foto do agendamento e
--   continuam sendo: excluir/inativar serviço não muda
--   agendamento antigo nem pontos.
-- - store_settings ganha nome_loja (padrão 'Dengo de Pata') e
--   logo_url (data URL validada na API, ou NULL). O WhatsApp
--   da loja continua sendo whatsapp_loja.
-- - customers ganha os campos do cadastro completo do
--   funcionário (foto, cargo, nascimento, início, endereço,
--   contato de emergência, observações internas da dona), todos
--   opcionais: funcionário antigo continua válido com eles
--   vazios. CPF segue protegido (cpf_hash + últimos dígitos);
--   excluir funcionário anonimiza a linha pela API, sem apagar
--   auditoria nem histórico operacional.
-- - Frete nacional Correios PAC/SEDEX com provedor Frenet
--   principal (configuração, peso/dimensões do produto,
--   snapshot/rastreio/endereço do pedido). CEP guardado só
--   com dígitos em todo o banco.
-- - Clientes/Clube e editar nome não precisam de coluna nova:
--   plano é Gratuito para todos (não existe assinatura Premium
--   no banco) e pontos já vivem em pontos_movimentos/pedidos/
--   agendamentos.
--
-- Idempotente: pode rodar mais de uma vez sem erro.
--
-- Ordem segura de publicação: aplicar esta migração ANTES de
-- publicar o código novo (as colunas novas são usadas nas
-- consultas). Não aplicar sem aprovação da dona.

-- ==========================================================
-- Serviços: exclusão lógica + nome reutilizável
-- ==========================================================
ALTER TABLE services
    ADD COLUMN IF NOT EXISTS excluido_em TIMESTAMPTZ;

-- O nome era único para sempre; agora é único só entre os
-- serviços não excluídos, para o nome de um excluído poder
-- nascer de novo num cadastro novo.
ALTER TABLE services
    DROP CONSTRAINT IF EXISTS services_nome_unique;

CREATE UNIQUE INDEX IF NOT EXISTS services_nome_nao_excluido_unique
    ON services (nome)
    WHERE excluido_em IS NULL;

-- ==========================================================
-- Agendamentos: vínculo com o serviço agendado
-- ==========================================================
ALTER TABLE appointments
    ADD COLUMN IF NOT EXISTS servico_id BIGINT;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'appointments_servico_id_fkey'
    ) THEN
        ALTER TABLE appointments
            ADD CONSTRAINT appointments_servico_id_fkey
            FOREIGN KEY (servico_id)
            REFERENCES services (id) ON DELETE SET NULL;
    END IF;
END $$;

-- Preenche o vínculo dos agendamentos existentes pelo nome
-- guardado (só linhas ainda sem vínculo; nome e valor do
-- agendamento não são tocados).
UPDATE appointments
SET servico_id = services.id
FROM services
WHERE services.nome = appointments.servico
  AND services.excluido_em IS NULL
  AND appointments.servico_id IS NULL;

CREATE INDEX IF NOT EXISTS appointments_servico_id_idx
    ON appointments (servico_id);

-- ==========================================================
-- Identidade da loja (linha única de store_settings)
-- ==========================================================
ALTER TABLE store_settings
    ADD COLUMN IF NOT EXISTS nome_loja VARCHAR(80)
        NOT NULL DEFAULT 'Dengo de Pata',
    ADD COLUMN IF NOT EXISTS logo_url TEXT;

-- ==========================================================
-- Equipe: cadastro completo do funcionário (tudo opcional)
-- ==========================================================
ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS foto_url TEXT,
    ADD COLUMN IF NOT EXISTS cargo VARCHAR(80),
    ADD COLUMN IF NOT EXISTS data_nascimento DATE,
    ADD COLUMN IF NOT EXISTS data_inicio DATE,
    ADD COLUMN IF NOT EXISTS endereco_cep VARCHAR(8),
    ADD COLUMN IF NOT EXISTS endereco_rua VARCHAR(160),
    ADD COLUMN IF NOT EXISTS endereco_numero VARCHAR(20),
    ADD COLUMN IF NOT EXISTS endereco_complemento VARCHAR(80),
    ADD COLUMN IF NOT EXISTS endereco_bairro VARCHAR(80),
    ADD COLUMN IF NOT EXISTS endereco_cidade VARCHAR(80),
    ADD COLUMN IF NOT EXISTS endereco_uf CHAR(2),
    ADD COLUMN IF NOT EXISTS contato_emergencia_nome VARCHAR(100),
    ADD COLUMN IF NOT EXISTS contato_emergencia_telefone VARCHAR(30),
    ADD COLUMN IF NOT EXISTS observacoes_internas VARCHAR(1000);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'customers_endereco_cep_check'
    ) THEN
        ALTER TABLE customers
            ADD CONSTRAINT customers_endereco_cep_check
            CHECK (endereco_cep IS NULL
                   OR endereco_cep ~ '^[0-9]{8}$');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'customers_endereco_uf_check'
    ) THEN
        ALTER TABLE customers
            ADD CONSTRAINT customers_endereco_uf_check
            CHECK (endereco_uf IS NULL
                   OR endereco_uf ~ '^[A-Z]{2}$');
    END IF;
END $$;

-- ==========================================================
-- Frete nacional Correios PAC/SEDEX (Frenet principal)
-- ==========================================================
-- Configuração na linha única da loja: ativação, CEP de
-- origem das postagens (configurável pela dona; nasce vazio,
-- nada é fixado sem confirmação dela), dias de preparo, taxa
-- de embalagem e provedor ('frenet' principal, decisão da
-- Ellen; 'correios_direto' é a alternativa futura com
-- contrato próprio). Token/credenciais nunca ficam no banco:
-- só no ambiente do servidor.
ALTER TABLE store_settings
    ADD COLUMN IF NOT EXISTS correios_ativo BOOLEAN
        NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS correios_cep_origem VARCHAR(8),
    ADD COLUMN IF NOT EXISTS correios_dias_preparo INTEGER
        NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS correios_taxa_embalagem_centavos
        INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS provedor_frete_nacional VARCHAR(30)
        NOT NULL DEFAULT 'frenet';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'store_settings_correios_cep_origem_check'
    ) THEN
        ALTER TABLE store_settings
            ADD CONSTRAINT store_settings_correios_cep_origem_check
            CHECK (correios_cep_origem IS NULL
                   OR correios_cep_origem ~ '^[0-9]{8}$');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'store_settings_provedor_frete_check'
    ) THEN
        ALTER TABLE store_settings
            ADD CONSTRAINT store_settings_provedor_frete_check
            CHECK (provedor_frete_nacional IN
                   ('frenet', 'correios_direto'));
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'store_settings_correios_preparo_check'
    ) THEN
        ALTER TABLE store_settings
            ADD CONSTRAINT store_settings_correios_preparo_check
            CHECK (correios_dias_preparo BETWEEN 0 AND 30
                   AND correios_taxa_embalagem_centavos >= 0);
    END IF;
END $$;

-- Peso e dimensões de envio do produto (opcionais no cadastro;
-- necessários para cotar PAC/SEDEX).
ALTER TABLE products
    ADD COLUMN IF NOT EXISTS peso_g INTEGER,
    ADD COLUMN IF NOT EXISTS altura_cm INTEGER,
    ADD COLUMN IF NOT EXISTS largura_cm INTEGER,
    ADD COLUMN IF NOT EXISTS comprimento_cm INTEGER;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'products_medidas_envio_check'
    ) THEN
        ALTER TABLE products
            ADD CONSTRAINT products_medidas_envio_check
            CHECK (
                (peso_g IS NULL OR peso_g BETWEEN 1 AND 30000)
                AND (altura_cm IS NULL
                     OR altura_cm BETWEEN 1 AND 105)
                AND (largura_cm IS NULL
                     OR largura_cm BETWEEN 1 AND 105)
                AND (comprimento_cm IS NULL
                     OR comprimento_cm BETWEEN 1 AND 105)
            );
    END IF;
END $$;

-- Pedido: método de envio, snapshot da cotação nacional,
-- rastreio e endereço de envio completo. Pedido antigo fica
-- com metodo_envio derivado do recebimento.
ALTER TABLE orders
    ADD COLUMN IF NOT EXISTS metodo_envio VARCHAR(30),
    ADD COLUMN IF NOT EXISTS provedor_envio VARCHAR(30),
    ADD COLUMN IF NOT EXISTS transportadora VARCHAR(60),
    ADD COLUMN IF NOT EXISTS servico_envio VARCHAR(30),
    ADD COLUMN IF NOT EXISTS frete_prazo_dias_uteis INTEGER,
    ADD COLUMN IF NOT EXISTS frete_data_prevista DATE,
    ADD COLUMN IF NOT EXISTS cep_origem_envio VARCHAR(8),
    ADD COLUMN IF NOT EXISTS peso_envio_g INTEGER,
    ADD COLUMN IF NOT EXISTS altura_envio_cm INTEGER,
    ADD COLUMN IF NOT EXISTS largura_envio_cm INTEGER,
    ADD COLUMN IF NOT EXISTS comprimento_envio_cm INTEGER,
    ADD COLUMN IF NOT EXISTS codigo_rastreio VARCHAR(30),
    ADD COLUMN IF NOT EXISTS status_envio VARCHAR(30),
    ADD COLUMN IF NOT EXISTS endereco_destinatario VARCHAR(100),
    ADD COLUMN IF NOT EXISTS endereco_uf CHAR(2),
    ADD COLUMN IF NOT EXISTS endereco_referencia VARCHAR(120);

UPDATE orders
SET metodo_envio = CASE
        WHEN recebimento = 'retirada' THEN 'retirada'
        ELSE 'entrega_local'
    END
WHERE metodo_envio IS NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'orders_metodo_envio_check'
    ) THEN
        ALTER TABLE orders
            ADD CONSTRAINT orders_metodo_envio_check
            CHECK (metodo_envio IS NULL OR metodo_envio IN (
                'retirada', 'entrega_local',
                'correios_pac', 'correios_sedex'
            ));
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'orders_status_envio_check'
    ) THEN
        ALTER TABLE orders
            ADD CONSTRAINT orders_status_envio_check
            CHECK (status_envio IS NULL OR status_envio IN (
                'aguardando_postagem', 'postado', 'em_transito',
                'saiu_para_entrega', 'entregue', 'devolvido',
                'extraviado'
            ));
    END IF;
END $$;
