// Rota dos pontos do Clube Dengo (saldo, pendentes e histórico).
//
// Só o papel cliente usa esta rota (como pets, agendamentos e
// preferências); dono e funcionário recebem 403 e deslogado 401.
// O saldo é sempre o da conta da sessão (req.cliente.id): não há
// parâmetro para consultar os pontos de outra pessoa.
//
// - saldo: soma dos movimentos (créditos de compra aprovada
//   menos estornos de cancelamento);
// - pendentes: pontos previstos das compras ainda aguardando
//   confirmação — aparecem para o cliente acompanhar, mas NÃO
//   fazem parte do saldo até a loja aprovar;
// - historico: movimentos mais recentes primeiro;
// - regra: a regra anunciada no Clube, para a tela exibir sem
//   número mágico duplicado no front.

const express = require('express');
const { exigirPapel } = require('../middleware/papel');
const {
    PONTOS_POR_REAL,
    PONTOS_PARA_DESCONTO,
    DESCONTO_CENTAVOS,
    calcularPontosCompra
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

            const pendentesResultado = await pool.query(
                `SELECT total_centavos FROM orders
                 WHERE customer_id = $1
                   AND status = 'aguardando_confirmacao'`,
                [req.cliente.id]
            );

            const historicoResultado = await pool.query(
                `SELECT id, tipo, pontos, descricao, order_id,
                        created_at
                 FROM pontos_movimentos
                 WHERE customer_id = $1
                 ORDER BY created_at DESC, id DESC
                 LIMIT 50`,
                [req.cliente.id]
            );

            const saldo = Number(saldoResultado.rows[0]?.saldo) || 0;
            const pendentes = pendentesResultado.rows.reduce(
                (soma, pedido) =>
                    soma + calcularPontosCompra(pedido.total_centavos),
                0
            );

            return res.status(200).json({
                pontos: {
                    saldo,
                    pendentes,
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
