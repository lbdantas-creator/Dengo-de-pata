-- Migração 003: pedidos, itens, áreas de entrega e configurações
-- da loja (retirada e WhatsApp).
--
-- Aplique DEPOIS da migração 002, no banco que já está no ar:
--   psql "$DATABASE_URL" -f db/migrations/003-pedidos-entregas.sql
--
-- Idempotente e sem apagar dados: só cria tabelas/índices novos e a
-- linha única de configurações, com o WhatsApp da loja informado pela
-- dona (5574981119595). Se a linha já existir, ela é mantida como está.
-- Para instalações novas, o db/schema.sql já traz tudo isto.

-- ==========================================================
-- Pedidos da loja
-- ==========================================================
-- O pedido nasce aguardando a confirmação da loja, sem reservar
-- estoque. Ao confirmar, a API baixa o estoque de cada item uma única
-- vez (estoque_baixado marca que a baixa já aconteceu); recusar não
-- mexe no estoque e cancelar depois da confirmação devolve.
--
-- Pagamento nesta fase é combinado: Pix após a loja confirmar ou pagar
-- na retirada. Não há cobrança online.
CREATE TABLE IF NOT EXISTS orders (
    id                    BIGSERIAL PRIMARY KEY,
    customer_id           BIGINT NOT NULL
        REFERENCES customers (id) ON DELETE CASCADE,
    status                VARCHAR(30) NOT NULL
        DEFAULT 'aguardando_confirmacao'
        CHECK (status IN (
            'aguardando_confirmacao',
            'confirmado',
            'preparando',
            'pronto_retirada',
            'saiu_entrega',
            'concluido',
            'recusado',
            'cancelado'
        )),
    recebimento           VARCHAR(20) NOT NULL
        CHECK (recebimento IN ('retirada', 'entrega')),
    pagamento             VARCHAR(30) NOT NULL
        CHECK (pagamento IN (
            'pix_apos_confirmacao',
            'pagar_na_retirada'
        )),
    -- Valores em centavos, calculados pelo servidor a partir do banco.
    subtotal_centavos     INTEGER NOT NULL CHECK (subtotal_centavos >= 0),
    frete_centavos        INTEGER NOT NULL DEFAULT 0
        CHECK (frete_centavos >= 0),
    total_centavos        INTEGER NOT NULL CHECK (total_centavos >= 0),
    -- Endereço só em pedido de entrega; retirada guarda NULL.
    endereco_cep          CHAR(8),
    endereco_rua          VARCHAR(120),
    endereco_numero       VARCHAR(20),
    endereco_complemento  VARCHAR(80),
    endereco_bairro       VARCHAR(80),
    endereco_cidade       VARCHAR(80),
    observacoes           VARCHAR(500),
    -- TRUE depois que a confirmação baixou o estoque; volta a FALSE se
    -- o cancelamento devolver. É a trava contra baixar/devolver duas
    -- vezes.
    estoque_baixado       BOOLEAN NOT NULL DEFAULT FALSE,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT orders_entrega_exige_endereco CHECK (
        recebimento = 'retirada' OR (
            endereco_cep IS NOT NULL AND
            endereco_rua IS NOT NULL AND
            endereco_numero IS NOT NULL AND
            endereco_bairro IS NOT NULL AND
            endereco_cidade IS NOT NULL
        )
    ),
    CONSTRAINT orders_pagar_na_retirada CHECK (
        pagamento <> 'pagar_na_retirada' OR recebimento = 'retirada'
    )
);

-- Acelera "meus pedidos" e a fila de pedidos da equipe.
CREATE INDEX IF NOT EXISTS orders_customer_id_idx
    ON orders (customer_id);

CREATE INDEX IF NOT EXISTS orders_status_idx
    ON orders (status);

CREATE INDEX IF NOT EXISTS orders_created_at_idx
    ON orders (created_at DESC);

-- Itens do pedido, com foto (snapshot) do produto no momento da
-- compra: nome, marca, tamanho e preço ficam guardados aqui, mesmo que
-- o produto mude depois. Se o produto for apagado do catálogo, o item
-- continua no histórico (product_id vira NULL).
CREATE TABLE IF NOT EXISTS order_items (
    id                       BIGSERIAL PRIMARY KEY,
    order_id                 BIGINT NOT NULL
        REFERENCES orders (id) ON DELETE CASCADE,
    product_id               BIGINT
        REFERENCES products (id) ON DELETE SET NULL,
    nome                     VARCHAR(120) NOT NULL,
    marca                    VARCHAR(80),
    tamanho_volume           VARCHAR(40),
    preco_unitario_centavos  INTEGER NOT NULL
        CHECK (preco_unitario_centavos >= 0),
    quantidade               INTEGER NOT NULL
        CHECK (quantidade >= 1 AND quantidade <= 99),
    created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS order_items_order_id_idx
    ON order_items (order_id);

CREATE INDEX IF NOT EXISTS order_items_product_id_idx
    ON order_items (product_id);

-- ==========================================================
-- Áreas de entrega por CEP
-- ==========================================================
-- Cada área tem um prefixo de CEP, tarifa e prazo. Para um CEP vale a
-- área ativa de prefixo mais longo que casa com ele. Frete é preço:
-- só o dono cadastra/edita.
CREATE TABLE IF NOT EXISTS delivery_zones (
    id             BIGSERIAL PRIMARY KEY,
    nome           VARCHAR(80) NOT NULL,
    -- De 1 a 8 dígitos: "40" (região), "40210" (bairro), CEP inteiro...
    prefixo_cep    VARCHAR(8) NOT NULL
        CHECK (prefixo_cep ~ '^[0-9]{1,8}$'),
    -- Tarifa em centavos; 0 é entrega grátis.
    frete_centavos INTEGER NOT NULL DEFAULT 0
        CHECK (frete_centavos >= 0),
    prazo_min      INTEGER NOT NULL CHECK (prazo_min >= 1),
    ativo          BOOLEAN NOT NULL DEFAULT TRUE,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Um prefixo só pode ter uma área ativa por vez, para a cotação nunca
-- ficar ambígua entre duas áreas de mesmo prefixo.
CREATE UNIQUE INDEX IF NOT EXISTS delivery_zones_prefixo_ativo_unique
    ON delivery_zones (prefixo_cep)
    WHERE ativo = TRUE;

CREATE INDEX IF NOT EXISTS delivery_zones_prefixo_idx
    ON delivery_zones (prefixo_cep);

-- ==========================================================
-- Configurações da loja (linha única)
-- ==========================================================
-- Retirada na loja (ativa/orientação) e o WhatsApp que recebe os
-- pedidos. O envio do pedido ao WhatsApp é um link wa.me aberto pelo
-- cliente depois de enviar o pedido, com o resumo da compra — sem API
-- oficial do WhatsApp e sem envio automático pelo servidor.
CREATE TABLE IF NOT EXISTS store_settings (
    id                    INTEGER PRIMARY KEY CHECK (id = 1),
    retirada_ativa        BOOLEAN NOT NULL DEFAULT TRUE,
    retirada_orientacao   VARCHAR(500),
    -- Só dígitos, com DDI. Valor informado pela dona.
    whatsapp_loja         VARCHAR(13) NOT NULL DEFAULT '5574981119595'
        CHECK (whatsapp_loja ~ '^[0-9]{12,13}$'),
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO store_settings (id, whatsapp_loja)
VALUES (1, '5574981119595')
ON CONFLICT (id) DO NOTHING;
