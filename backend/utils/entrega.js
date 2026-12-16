// Regras compartilhadas de entrega e retirada.
//
// - retirada na loja, gratuita, que o dono pode ativar/desativar e
//   acompanhar de uma orientação ("retire no balcão", por exemplo);
// - entrega com frete por quilômetro (utils/frete-km.js): valor base
//   + valor por km a partir do Shopping Barra, só para CEPs de
//   Salvador. As antigas áreas de entrega por prefixo de CEP
//   (delivery_zones) viraram legado: a tabela e as rotas de áreas
//   continuam existindo para consulta/histórico, mas a cotação e o
//   pedido NÃO usam mais as áreas.
//
// Frete é preço: só o dono altera base, valor por km, coordenadas da
// loja, retirada e WhatsApp. O funcionário consulta, mas não altera.

const { normalizarConfigFrete } = require('./frete-km');

// Normaliza um CEP para os 8 dígitos, ou devolve null se não for um CEP
// válido. Aceita com ou sem hífen ("40210-000" ou "40210000").
function cepValido(valor) {
    if (typeof valor !== 'string' && typeof valor !== 'number') {
        return null;
    }

    const digitos = String(valor).replace(/\D/g, '');

    return digitos.length === 8 ? digitos : null;
}

// Normaliza o prefixo de uma área de entrega (legado): de 1 a 8
// dígitos. Devolve null quando inválido.
function prefixoCepValido(valor) {
    if (typeof valor !== 'string' && typeof valor !== 'number') {
        return null;
    }

    const digitos = String(valor).replace(/\D/g, '');

    return digitos.length >= 1 && digitos.length <= 8 ? digitos : null;
}

// LEGADO: busca a área ativa que atende o CEP (prefixo mais longo).
// Não é mais usada na cotação nem no pedido — o frete agora é por
// quilômetro. Mantida só para as rotas de áreas continuarem
// consultáveis sem apagar o histórico cadastrado.
async function buscarAreaEntrega(pool, cep) {
    const resultado = await pool.query(
        `SELECT id, nome, prefixo_cep, frete_centavos, prazo_min, ativo,
                created_at, updated_at
         FROM delivery_zones
         WHERE ativo = TRUE
           AND $1 LIKE prefixo_cep || '%'
         ORDER BY LENGTH(prefixo_cep) DESC, id ASC
         LIMIT 1`,
        [cep]
    );

    return resultado.rows[0] || null;
}

// WhatsApp da loja informado pela dona. É o número que recebe os
// pedidos: depois de enviar o pedido, o site abre um link wa.me para
// esse número com o resumo, e quem envia a mensagem é o cliente — não
// há API oficial do WhatsApp nem envio automático pelo servidor nesta
// fase. O dono pode trocar o número nas configurações da loja.
const WHATSAPP_LOJA_PADRAO = '5574981119595';

// Valida um WhatsApp da loja: só dígitos, com DDI, de 12 a 13 números
// (ex.: 5574981119595). Devolve os dígitos ou null.
function whatsappLojaValido(valor) {
    if (typeof valor !== 'string' && typeof valor !== 'number') {
        return null;
    }

    const digitos = String(valor).replace(/\D/g, '');

    return digitos.length >= 12 && digitos.length <= 13 ? digitos : null;
}

// Configuração da loja (linha única de store_settings): retirada,
// WhatsApp e frete por quilômetro (base, valor por km e coordenadas
// da loja). Sem a linha — banco antigo — vale o padrão: retirada
// ativa, sem orientação, o WhatsApp informado pela dona e o frete
// padrão (R$ 8,00 + R$ 1,50/km do Shopping Barra).
//
// Banco pré-migração 006 não tem as colunas de frete: a consulta nova
// falha com 42703 (coluna inexistente) e caímos para a consulta
// antiga com o frete padrão, para a leitura não quebrar. Mesmo assim
// a ordem de produção é migração 006 ANTES do deploy (gravar a
// configuração e o pedido de entrega usam as colunas novas).
async function obterConfiguracaoLoja(pool) {
    let resultado;

    try {
        resultado = await pool.query(
            `SELECT retirada_ativa, retirada_orientacao, whatsapp_loja,
                    frete_base_centavos, frete_por_km_centavos,
                    loja_latitude, loja_longitude
             FROM store_settings
             WHERE id = 1`
        );
    } catch (erro) {
        if (erro.code !== '42703') {
            throw erro;
        }

        resultado = await pool.query(
            `SELECT retirada_ativa, retirada_orientacao, whatsapp_loja
             FROM store_settings
             WHERE id = 1`
        );
    }

    if (resultado.rows.length === 0) {
        return {
            retirada: { ativa: true, orientacao: null },
            whatsapp_loja: WHATSAPP_LOJA_PADRAO,
            frete: normalizarConfigFrete(null)
        };
    }

    const linha = resultado.rows[0];

    return {
        retirada: {
            ativa: linha.retirada_ativa,
            orientacao: linha.retirada_orientacao
        },
        whatsapp_loja: linha.whatsapp_loja || WHATSAPP_LOJA_PADRAO,
        frete: normalizarConfigFrete({
            base_centavos: linha.frete_base_centavos,
            por_km_centavos: linha.frete_por_km_centavos,
            loja_latitude: linha.loja_latitude,
            loja_longitude: linha.loja_longitude
        })
    };
}

// Grava a configuração completa da loja (linha única), criando a
// linha se ela ainda não existir. Quem chama já validou os campos e
// mesclou com a configuração atual.
async function salvarConfiguracaoLoja(pool, configuracao) {
    await pool.query(
        `INSERT INTO store_settings
            (id, retirada_ativa, retirada_orientacao, whatsapp_loja,
             frete_base_centavos, frete_por_km_centavos,
             loja_latitude, loja_longitude)
         VALUES (1, $1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (id) DO UPDATE SET
            retirada_ativa = EXCLUDED.retirada_ativa,
            retirada_orientacao = EXCLUDED.retirada_orientacao,
            whatsapp_loja = EXCLUDED.whatsapp_loja,
            frete_base_centavos = EXCLUDED.frete_base_centavos,
            frete_por_km_centavos = EXCLUDED.frete_por_km_centavos,
            loja_latitude = EXCLUDED.loja_latitude,
            loja_longitude = EXCLUDED.loja_longitude,
            updated_at = NOW()`,
        [
            configuracao.retirada.ativa,
            configuracao.retirada.orientacao,
            configuracao.whatsapp_loja,
            configuracao.frete.base_centavos,
            configuracao.frete.por_km_centavos,
            configuracao.frete.loja_latitude,
            configuracao.frete.loja_longitude
        ]
    );
}

// Só a parte da retirada, para quem não precisa do resto.
async function obterRetirada(pool) {
    const configuracao = await obterConfiguracaoLoja(pool);
    return configuracao.retirada;
}

module.exports = {
    cepValido,
    prefixoCepValido,
    buscarAreaEntrega,
    obterRetirada,
    obterConfiguracaoLoja,
    salvarConfiguracaoLoja,
    whatsappLojaValido,
    WHATSAPP_LOJA_PADRAO
};
