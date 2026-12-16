// Regras compartilhadas de entrega e retirada.
//
// O protótipo "Central do lojista" prevê:
// - retirada na loja, gratuita, que o dono pode ativar/desativar e
//   acompanhar de uma orientação ("retire no balcão", por exemplo);
// - entrega por áreas de CEP: cada área tem um prefixo de CEP, uma
//   tarifa (frete) e um prazo estimado. Para um CEP, vale a área ativa
//   de prefixo MAIS LONGO que casa com ele — assim uma área genérica
//   ("40", Salvador) pode conviver com uma específica ("40210", um
//   bairro) com tarifa diferente.
//
// Frete é preço: só o dono cadastra/edita áreas e a retirada. O
// funcionário consulta e simula, mas não altera valores.

// Normaliza um CEP para os 8 dígitos, ou devolve null se não for um CEP
// válido. Aceita com ou sem hífen ("40210-000" ou "40210000").
function cepValido(valor) {
    if (typeof valor !== 'string' && typeof valor !== 'number') {
        return null;
    }

    const digitos = String(valor).replace(/\D/g, '');

    return digitos.length === 8 ? digitos : null;
}

// Normaliza o prefixo de uma área de entrega: de 1 a 8 dígitos.
// Devolve null quando inválido.
function prefixoCepValido(valor) {
    if (typeof valor !== 'string' && typeof valor !== 'number') {
        return null;
    }

    const digitos = String(valor).replace(/\D/g, '');

    return digitos.length >= 1 && digitos.length <= 8 ? digitos : null;
}

// Busca a área ativa que atende o CEP: a de prefixo mais longo que casa.
// Devolve a linha da área ou null quando nenhuma atende.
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

// Configuração da loja (linha única de store_settings): retirada e
// WhatsApp. Se a linha ainda não existir — banco antigo, antes da
// migração 003 — vale o padrão: retirada ativa, sem orientação e o
// WhatsApp informado pela dona.
async function obterConfiguracaoLoja(pool) {
    const resultado = await pool.query(
        `SELECT retirada_ativa, retirada_orientacao, whatsapp_loja
         FROM store_settings
         WHERE id = 1`
    );

    if (resultado.rows.length === 0) {
        return {
            retirada: { ativa: true, orientacao: null },
            whatsapp_loja: WHATSAPP_LOJA_PADRAO
        };
    }

    return {
        retirada: {
            ativa: resultado.rows[0].retirada_ativa,
            orientacao: resultado.rows[0].retirada_orientacao
        },
        whatsapp_loja: resultado.rows[0].whatsapp_loja ||
            WHATSAPP_LOJA_PADRAO
    };
}

// Só a parte da retirada, para quem não precisa do WhatsApp.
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
    whatsappLojaValido,
    WHATSAPP_LOJA_PADRAO
};
