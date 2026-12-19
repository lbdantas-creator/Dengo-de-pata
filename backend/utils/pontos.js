// Pontos do Clube Dengo.
//
// Regra da dona: 1 ponto a cada R$ 1 elegível gasto
// (arredondando para baixo; R$ 377,44 = 377 pontos) e 100
// pontos equivalem a R$ 10 de desconto — mas o ponto só soma
// no SALDO quando o atendimento/compra está CONCLUÍDO.
// Enquanto está confirmado ou em andamento, a pontuação fica
// PENDENTE: visível em GET /api/pontos (pendentes e
// pendentes_detalhe), sem somar no saldo. Vale para compra,
// consulta veterinária e qualquer outro serviço agendado
// (migração 014).
//
// Valores:
// - compra: total do pedido (total_centavos);
// - consulta veterinária: valor guardado no agendamento
//   (valor_consulta_centavos, foto do valor do veterinário na
//   hora de agendar). Consulta sem valor guardado (marcada sem
//   veterinário ativo) não tem valor calculável e não gera
//   ponto, nem pendente nem creditado;
// - demais serviços: desde a migração 015 o agendamento guarda
//   uma foto do preço na hora de agendar
//   (valor_servico_centavos: fixo/"a partir de" pelo tabelado,
//   por porte pelo peso do pet naquele momento), e é ela que
//   vale para pendente e crédito — editar a tabela depois não
//   muda o que já foi agendado. Agendamento antigo, sem a foto,
//   cai na conta antiga: preço da tabela services na hora de
//   calcular. Porte pelo peso, como o site já anuncia: pequeno
//   até 10 kg, médio até 25 kg, grande acima de 25 kg. Pet sem
//   peso em serviço precificado por porte (ou porte sem preço
//   na tabela) não tem valor calculável e não gera ponto.
//
// Cancelar/recusar antes de concluir não gera movimento: nada
// foi creditado, o pendente só some. "Concluido" é status
// final de pedido e de agendamento (não dá para cancelar
// depois), então não há estorno no fluxo atual; os estornos
// abaixo espelham um crédito existente se um cancelamento um
// dia for permitido após o crédito (e cobrem crédito legado da
// regra antiga, anterior à migração 014).
//
// Idempotência: pontos_movimentos tem índices únicos parciais
// (order_id, tipo) e (appointment_id, tipo), e os INSERTs usam
// ON CONFLICT DO NOTHING. Repetir a conclusão nunca credita
// duas vezes. Tudo roda na mesma transação da mudança de
// status (routes/pedidos.js e routes/admin.js): ou o status e
// os pontos mudam juntos, ou nada muda.

const PONTOS_POR_REAL = 1;
const PONTOS_PARA_DESCONTO = 100;
const DESCONTO_CENTAVOS = 1000; // R$ 10,00

// Pedido ainda não concluído (nem recusado/cancelado): os
// pontos dele estão pendentes, visíveis sem somar no saldo.
const STATUS_COMPRA_PONTOS_PENDENTES = [
    'aguardando_confirmacao',
    'confirmado',
    'preparando',
    'pronto_retirada',
    'saiu_entrega'
];

// Agendamento ainda não concluído (nem cancelado): idem.
const STATUS_AGENDAMENTO_PONTOS_PENDENTES = [
    'aguardando_confirmacao',
    'confirmado'
];

// Nome canônico da consulta (o mesmo de utils/agendamento.js;
// o alias antigo já é normalizado para ele ao agendar).
const SERVICO_CONSULTA_VETERINARIA = 'Consulta veterinária';

function calcularPontosValor(valorCentavos) {
    const valor = Number(valorCentavos);
    if (!Number.isFinite(valor) || valor <= 0) {
        return 0;
    }
    return Math.floor(valor / 100) * PONTOS_POR_REAL;
}

const calcularPontosCompra = calcularPontosValor;
const calcularPontosConsulta = calcularPontosValor;

// Porte pelo peso do pet, como anunciado no site. Sem peso
// válido, null (valor por porte não calculável).
function porteDoPeso(pesoKg) {
    const peso = Number(pesoKg);
    if (!Number.isFinite(peso) || peso <= 0) {
        return null;
    }
    if (peso <= 10) {
        return 'pequeno';
    }
    if (peso <= 25) {
        return 'medio';
    }
    return 'grande';
}

// Valor em centavos de um agendamento, a partir da linha com
// servico, valor_consulta_centavos, peso_kg do pet e os preços
// da tabela services (preco_*_centavos, null quando o serviço
// não está na tabela). Devolve null quando não é calculável.
function valorAgendamentoCentavos(linha) {
    if (!linha) {
        return null;
    }

    // Foto do preço guardada no agendamento (migração 015): vale
    // para todos os serviços, inclusive a consulta, e não muda
    // quando a tabela é editada depois.
    const snapshot = Number(linha.valor_servico_centavos);
    if (Number.isFinite(snapshot) && snapshot > 0) {
        return snapshot;
    }

    if (linha.servico === SERVICO_CONSULTA_VETERINARIA) {
        const valor = Number(linha.valor_consulta_centavos);
        return Number.isFinite(valor) && valor > 0 ? valor : null;
    }

    if (linha.preco_fixo_centavos !== null &&
        linha.preco_fixo_centavos !== undefined) {
        const fixo = Number(linha.preco_fixo_centavos);
        return Number.isFinite(fixo) && fixo > 0 ? fixo : null;
    }

    const porte = porteDoPeso(linha.peso_kg);
    if (!porte) {
        return null;
    }

    const preco = Number(linha[`preco_${porte}_centavos`]);
    return Number.isFinite(preco) && preco > 0 ? preco : null;
}

// Origem do pendente/crédito de um agendamento, para o
// contrato de GET /api/pontos.
function origemAgendamento(servico) {
    return servico === SERVICO_CONSULTA_VETERINARIA
        ? 'consulta'
        : 'servico';
}

// Descrição do crédito de um serviço concluído: a consulta
// leva o nome do veterinário quando conhecido; os demais são
// "<Serviço> concluído".
function descricaoCreditoServico(servico, veterinarioNome) {
    if (servico === SERVICO_CONSULTA_VETERINARIA) {
        return veterinarioNome
            ? `Consulta veterinária concluída — ${veterinarioNome}`
            : 'Consulta veterinária concluída';
    }
    return `${servico} concluído`;
}

// Linha de valor de um agendamento (preços da tabela + peso do
// pet), para creditar na conclusão dentro da transação.
async function buscarValorAgendamento(client, agendamentoId) {
    const resultado = await client.query(
        `SELECT appointments.id, appointments.customer_id,
                appointments.servico,
                appointments.valor_consulta_centavos,
                appointments.valor_servico_centavos,
                pets.peso_kg,
                services.preco_pequeno_centavos,
                services.preco_medio_centavos,
                services.preco_grande_centavos,
                services.preco_fixo_centavos
         FROM appointments
         INNER JOIN pets ON pets.id = appointments.pet_id
         LEFT JOIN services
            ON services.nome = appointments.servico
           AND services.excluido_em IS NULL
         WHERE appointments.id = $1`,
        [agendamentoId]
    );
    return resultado.rows[0] || null;
}

// Credita os pontos da compra CONCLUÍDA. `client` é a conexão
// da transação do pedido. Devolve o movimento criado, ou null
// se o pedido não gera ponto ou o crédito já existia.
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
            `Compra concluída — pedido nº ${pedido.id}`
        ]
    );

    return resultado.rows[0] || null;
}

// Estorna os pontos de uma compra creditada que foi cancelada.
// Só estorna o que foi creditado de verdade; o valor é o
// espelho do crédito, nunca recalculado do total. No fluxo
// atual o cancelamento acontece antes da conclusão (sem
// crédito, nada nasce); a função cobre crédito legado e um
// eventual cancelar após concluir.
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

// Credita os pontos de um agendamento CONCLUÍDO pela loja
// (consulta ou qualquer serviço). `client` é a conexão da
// transação do agendamento (routes/admin.js). Sem valor
// calculável, ou gerando menos de 1 ponto, devolve null sem
// gravar movimento. Devolve o movimento criado, ou null se o
// crédito já existia.
async function creditarPontosAgendamento(
    client, agendamento, veterinarioNome
) {
    const linha = await buscarValorAgendamento(client, agendamento.id);
    const valorCentavos = valorAgendamentoCentavos(linha);
    const pontos = calcularPontosValor(valorCentavos);
    if (pontos <= 0) {
        return null;
    }

    const resultado = await client.query(
        `INSERT INTO pontos_movimentos
            (customer_id, appointment_id, tipo, pontos, descricao)
         VALUES ($1, $2, 'credito_servico', $3, $4)
         ON CONFLICT (appointment_id, tipo)
             WHERE appointment_id IS NOT NULL
         DO NOTHING
         RETURNING id, tipo, pontos, descricao, appointment_id,
                   created_at`,
        [
            agendamento.customer_id,
            agendamento.id,
            pontos,
            descricaoCreditoServico(
                agendamento.servico, veterinarioNome
            )
        ]
    );

    return resultado.rows[0] || null;
}

// Estorna os pontos de um agendamento creditado, espelhando o
// crédito. Hoje nenhuma rota chama esta função: "concluido" é
// status final e não existe cancelar após concluir. Ela fica
// pronta, junto do tipo 'estorno_servico' da migração 014,
// para o dia em que essa transição existir.
async function estornarPontosAgendamento(client, agendamento) {
    const resultado = await client.query(
        `INSERT INTO pontos_movimentos
            (customer_id, appointment_id, tipo, pontos, descricao)
         SELECT customer_id, appointment_id, 'estorno_servico',
                -pontos, $2
         FROM pontos_movimentos
         WHERE appointment_id = $1 AND tipo = 'credito_servico'
         ON CONFLICT (appointment_id, tipo)
             WHERE appointment_id IS NOT NULL
         DO NOTHING
         RETURNING id, tipo, pontos, descricao, appointment_id,
                   created_at`,
        [
            agendamento.id,
            `Estorno do serviço — agendamento nº ${agendamento.id}`
        ]
    );

    return resultado.rows[0] || null;
}

module.exports = {
    PONTOS_POR_REAL,
    PONTOS_PARA_DESCONTO,
    DESCONTO_CENTAVOS,
    STATUS_COMPRA_PONTOS_PENDENTES,
    STATUS_AGENDAMENTO_PONTOS_PENDENTES,
    SERVICO_CONSULTA_VETERINARIA,
    calcularPontosValor,
    calcularPontosCompra,
    calcularPontosConsulta,
    porteDoPeso,
    valorAgendamentoCentavos,
    origemAgendamento,
    descricaoCreditoServico,
    creditarPontosCompra,
    estornarPontosCompra,
    creditarPontosAgendamento,
    estornarPontosAgendamento
};
