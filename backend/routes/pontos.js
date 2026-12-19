// Rota dos pontos do Clube Dengo (saldo, pendentes e histórico).
//
// Só o papel cliente usa esta rota (como pets, agendamentos e
// preferências); dono e funcionário recebem 403 e deslogado 401.
// O saldo é sempre o da conta da sessão (req.cliente.id): não há
// parâmetro para consultar os pontos de outra pessoa.
//
// Regra da dona (migração 014): ponto só soma no saldo quando
// está CONCLUÍDO — compra concluída, consulta ou qualquer
// serviço concluído. Antes disso fica pendente visível.
//
// - saldo: soma dos movimentos creditados (compras e serviços
//   concluídos, menos eventuais estornos);
// - pendentes: total de pontos previstos do que ainda não
//   concluiu — pedidos aguardando/confirmados/em andamento e
//   agendamentos aguardando/confirmados com valor calculável.
//   Aparecem para o cliente acompanhar, mas NÃO fazem parte do
//   saldo até concluir;
// - pendentes_detalhe: a lista desses pendentes, com origem
//   (compra, consulta ou servico), descrição, pontos, status e
//   pedido_id/agendamento_id conforme a origem;
// - historico: movimentos creditados, mais recentes primeiro,
//   com pedido_id/agendamento_id conforme a origem;
// - regra: a regra anunciada no Clube, para a tela exibir sem
//   número mágico duplicado no front.

const express = require('express');
const { exigirPapel } = require('../middleware/papel');
const {
    PONTOS_POR_REAL,
    PONTOS_PARA_DESCONTO,
    DESCONTO_CENTAVOS,
    STATUS_COMPRA_PONTOS_PENDENTES,
    STATUS_AGENDAMENTO_PONTOS_PENDENTES,
    SERVICO_CONSULTA_VETERINARIA,
    calcularPontosCompra,
    calcularPontosValor,
    valorAgendamentoCentavos,
    origemAgendamento
} = require('../utils/pontos');

function criarRotasPontos({ pool, exigirAutenticacao }) {
    const router = express.Router();

    router.use(exigirAutenticacao, exigirPapel('cliente'));

    // MEUS PONTOS: saldo, pendentes, histórico e regra
    router.get('/', async (req, res) => {
        try {
            const saldoResultado = await pool.query(
                `SELECT COALESCE(SUM(pontos), 0)::int AS saldo
                 FROM pontos_movimentos
                 WHERE customer_id = $1`,
                [req.cliente.id]
            );

            // Compras ainda não concluídas: pontos pendentes.
            const comprasPendentesResultado = await pool.query(
                `SELECT id, status, total_centavos FROM orders
                 WHERE customer_id = $1
                   AND status = ANY($2::text[])
                 ORDER BY created_at ASC, id ASC`,
                [req.cliente.id, STATUS_COMPRA_PONTOS_PENDENTES]
            );

            // Agendamentos ainda não concluídos, com o valor
            // calculável (consulta pelo valor guardado; demais
            // serviços pelo preço da tabela/porte do pet — a
            // conta é de utils/pontos.js, a mesma da conclusão).
            const servicosPendentesResultado = await pool.query(
                `SELECT appointments.id, appointments.servico,
                        appointments.status,
                        appointments.valor_consulta_centavos,
                        appointments.valor_servico_centavos,
                        veterinarians.nome AS veterinario_nome,
                        pets.peso_kg,
                        services.preco_pequeno_centavos,
                        services.preco_medio_centavos,
                        services.preco_grande_centavos,
                        services.preco_fixo_centavos
                 FROM appointments
                 INNER JOIN pets ON pets.id = appointments.pet_id
                 LEFT JOIN veterinarians
                    ON veterinarians.id = appointments.veterinario_id
                 LEFT JOIN services
                    ON services.nome = appointments.servico
                   AND services.excluido_em IS NULL
                 WHERE appointments.customer_id = $1
                   AND appointments.status = ANY($2::text[])
                 ORDER BY appointments.data_hora ASC,
                          appointments.id ASC`,
                [req.cliente.id, STATUS_AGENDAMENTO_PONTOS_PENDENTES]
            );

            const historicoResultado = await pool.query(
                `SELECT id, tipo, pontos, descricao, order_id,
                        appointment_id, created_at
                 FROM pontos_movimentos
                 WHERE customer_id = $1
                 ORDER BY created_at DESC, id DESC
                 LIMIT 50`,
                [req.cliente.id]
            );

            const pendentesDetalhe = [];

            for (const pedido of comprasPendentesResultado.rows) {
                const pontos = calcularPontosCompra(
                    pedido.total_centavos
                );
                if (pontos > 0) {
                    pendentesDetalhe.push({
                        origem: 'compra',
                        descricao: `Compra — pedido nº ${pedido.id}`,
                        pontos,
                        status: pedido.status,
                        pedido_id: pedido.id,
                        agendamento_id: null
                    });
                }
            }

            for (const agendamento of servicosPendentesResultado.rows) {
                const pontos = calcularPontosValor(
                    valorAgendamentoCentavos(agendamento)
                );
                if (pontos > 0) {
                    const descricao =
                        agendamento.servico ===
                            SERVICO_CONSULTA_VETERINARIA &&
                        agendamento.veterinario_nome
                            ? 'Consulta veterinária — ' +
                                agendamento.veterinario_nome
                            : agendamento.servico;
                    pendentesDetalhe.push({
                        origem: origemAgendamento(agendamento.servico),
                        descricao,
                        pontos,
                        status: agendamento.status,
                        pedido_id: null,
                        agendamento_id: agendamento.id
                    });
                }
            }

            const saldo = Number(saldoResultado.rows[0]?.saldo) || 0;
            const pendentes = pendentesDetalhe.reduce(
                (soma, pendente) => soma + pendente.pontos, 0
            );

            return res.status(200).json({
                pontos: {
                    saldo,
                    pendentes,
                    pendentes_detalhe: pendentesDetalhe,
                    regra: {
                        pontos_por_real: PONTOS_POR_REAL,
                        pontos_para_desconto: PONTOS_PARA_DESCONTO,
                        desconto_centavos: DESCONTO_CENTAVOS
                    },
                    historico: historicoResultado.rows.map(movimento => ({
                        id: movimento.id,
                        tipo: movimento.tipo,
                        pontos: Number(movimento.pontos),
                        descricao: movimento.descricao,
                        pedido_id: movimento.order_id,
                        agendamento_id:
                            movimento.appointment_id ?? null,
                        created_at: movimento.created_at
                    }))
                }
            });

        } catch (erro) {
            console.error('Erro ao ler pontos do clube:', erro.message);

            return res.status(500).json({
                mensagem: 'Não foi possível carregar seus pontos.'
            });
        }
    });

    return router;
}

module.exports = {
    criarRotasPontos
};
