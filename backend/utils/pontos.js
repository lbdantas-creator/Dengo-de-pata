// Pontos do Clube Dengo.
//
// Regra anunciada na tela de Pontos do Clube: 1 ponto a cada
// R$ 1 elegível gasto e 100 pontos equivalem a R$ 10 de desconto.
// O crédito só nasce quando a loja confirma a compra (transição
// do pedido para "confirmado"); compra pendente mostra os pontos
// previstos, mas não soma no saldo. Cancelar uma compra já
// aprovada estorna exatamente os pontos creditados.
//
// A conta é sobre o total do pedido (o valor gasto, em centavos),
// arredondando para baixo: R$ 377,44 gera 377 pontos; os centavos
// abaixo de R$ 1 não geram ponto.
//
// Idempotência: a tabela pontos_movimentos tem índice único
// parcial (order_id, tipo) para movimentos de pedido, e os
// INSERTs usam ON CONFLICT DO NOTHING. Repetir a confirmação,
// avançar o status ou cancelar de novo nunca credita/estorna
// duas vezes o mesmo pedido. Tudo roda na mesma transação da
// mudança de status do pedido (routes/pedidos.js): ou o status
// e os pontos mudam juntos, ou nada muda.

const PONTOS_POR_REAL = 1;
const PONTOS_PARA_DESCONTO = 100;
const DESCONTO_CENTAVOS = 1000; // R$ 10,00

// Status em que a compra já foi aprovada pela loja e os pontos
// já foram creditados (concluído também, é o fim do fluxo).
const STATUS_COMPRA_APROVADA = [
    'confirmado',
    'preparando',
    'pronto_retirada',
    'saiu_entrega',
    'concluido'
];

function calcularPontosCompra(totalCentavos) {
    const total = Number(totalCentavos);
    if (!Number.isFinite(total) || total <= 0) {
        return 0;
    }
    return Math.floor(total / 100) * PONTOS_POR_REAL;
}

// Credita os pontos da compra aprovada. `client` é a conexão da
// transação do pedido. Devolve o movimento criado, ou null se o
// pedido não gera ponto ou o crédito já existia.
async function creditarPontosCompra(client, pedido) {
    const pontos = calcularPontosCompra(pedido.total_centavos);
    if (pontos <= 0) {
        return null;
    }

    const resultado = await client.query(
        `INSERT INTO pontos_movimentos
            (customer_id, order_id, tipo, pontos, descricao)
         VALUES ($1, $2, 'credito_compra', $3, $4)
         ON CONFLICT (order_id, tipo) WHERE order_id IS NOT NULL
         DO NOTHING
         RETURNING id, tipo, pontos, descricao, order_id, created_at`,
        [
            pedido.customer_id,
            pedido.id,
            pontos,
            `Compra aprovada — pedido nº ${pedido.id}`
        ]
    );

    return resultado.rows[0] || null;
}

// Estorna os pontos de uma compra aprovada que foi cancelada.
// Só estorna o que foi creditado de verdade (compra aprovada
// antes da migração 013 sem crédito não gera estorno negativo);
// o valor é o espelho do crédito, nunca recalculado do total.
async function estornarPontosCompra(client, pedido) {
    const resultado = await client.query(
        `INSERT INTO pontos_movimentos
            (customer_id, order_id, tipo, pontos, descricao)
         SELECT customer_id, order_id, 'estorno_cancelamento',
                -pontos, $2
         FROM pontos_movimentos
         WHERE order_id = $1 AND tipo = 'credito_compra'
         ON CONFLICT (order_id, tipo) WHERE order_id IS NOT NULL
         DO NOTHING
         RETURNING id, tipo, pontos, descricao, order_id, created_at`,
        [
            pedido.id,
            `Estorno do cancelamento — pedido nº ${pedido.id}`
        ]
    );

    return resultado.rows[0] || null;
}

module.exports = {
    PONTOS_POR_REAL,
    PONTOS_PARA_DESCONTO,
    DESCONTO_CENTAVOS,
    STATUS_COMPRA_APROVADA,
    calcularPontosCompra,
    creditarPontosCompra,
    estornarPontosCompra
};
