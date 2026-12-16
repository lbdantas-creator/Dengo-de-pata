// Rotas de notificações do cliente (a área do coração no site).
//
// Contrato com o front:
// - GET /api/notificacoes
//     { notificacoes: [{ id, tipo, titulo, mensagem, lida,
//       created_at }], nao_lidas }
//     Mais recentes primeiro, no máximo 50 por chamada; nao_lidas é
//     o total de não lidas do cliente (não só das 50 devolvidas).
// - PATCH /api/notificacoes/:id/lida
//     Marca UMA notificação própria como lida e devolve
//     { ok: true, nao_lidas, notificacao }. Notificação de outra
//     pessoa ou inexistente responde 404, igual às outras rotas do
//     cliente (não revela que ela existe).
// - PATCH /api/notificacoes/marcar-todas-lidas
//     Marca todas as próprias como lidas e devolve
//     { ok: true, nao_lidas: 0 }.
//
// Só cliente logado: deslogado responde 401 e conta da equipe
// (funcionário/dono) responde 403, como nas rotas de agendamentos e
// pedidos do cliente — a equipe não vê notificação de cliente por
// aqui. Quem gera as notificações são os eventos de agendamento e
// pedido (utils/notificacoes.js); esta rota só lê e marca como lida.

const express = require('express');
const { verificarOrigem } = require('../middleware/origem');
const { exigirPapel } = require('../middleware/papel');
const { idValido } = require('../utils/validacao');

// Teto da lista: a área do coração mostra o histórico recente, sem
// devolver anos de notificação numa chamada só.
const LIMITE_NOTIFICACOES = 50;

const COLUNAS_NOTIFICACAO = `
    id, tipo, titulo, mensagem, lida, created_at
`;

function montarNotificacao(linha) {
    return {
        id: linha.id,
        tipo: linha.tipo,
        titulo: linha.titulo,
        mensagem: linha.mensagem,
        lida: Boolean(linha.lida),
        created_at: linha.created_at
    };
}

async function contarNaoLidas(pool, customerId) {
    const resultado = await pool.query(
        `SELECT COUNT(*) AS total
         FROM notifications
         WHERE customer_id = $1 AND lida = FALSE`,
        [customerId]
    );

    // O pg devolve COUNT (bigint) como string.
    return Number(resultado.rows[0].total) || 0;
}

function criarRotasNotificacoes({ pool, exigirAutenticacao }) {
    const router = express.Router();

    router.use(exigirAutenticacao, exigirPapel('cliente'));

    // MINHAS NOTIFICAÇÕES (mais recentes primeiro)
    router.get('/', async (req, res) => {
        try {
            const resultado = await pool.query(
                `SELECT ${COLUNAS_NOTIFICACAO}
                 FROM notifications
                 WHERE customer_id = $1
                 ORDER BY created_at DESC, id DESC
                 LIMIT $2`,
                [req.cliente.id, LIMITE_NOTIFICACOES]
            );

            const naoLidas = await contarNaoLidas(pool, req.cliente.id);

            return res.status(200).json({
                notificacoes: resultado.rows.map(montarNotificacao),
                nao_lidas: naoLidas
            });

        } catch (erro) {
            console.error(
                'Erro ao listar notificações:', erro.message
            );

            return res.status(500).json({
                mensagem: 'Não foi possível listar suas notificações.'
            });
        }
    });

    // MARCAR TODAS COMO LIDAS. Vem ANTES da rota /:id/lida para
    // "marcar-todas-lidas" nunca ser lido como um id.
    router.patch(
        '/marcar-todas-lidas',
        verificarOrigem,
        async (req, res) => {
            try {
                await pool.query(
                    `UPDATE notifications
                     SET lida = TRUE
                     WHERE customer_id = $1 AND lida = FALSE`,
                    [req.cliente.id]
                );

                return res.status(200).json({
                    ok: true,
                    nao_lidas: 0
                });

            } catch (erro) {
                console.error(
                    'Erro ao marcar notificações como lidas:',
                    erro.message
                );

                return res.status(500).json({
                    mensagem: 'Não foi possível marcar suas ' +
                        'notificações como lidas.'
                });
            }
        }
    );

    // MARCAR UMA COMO LIDA (só a própria; de outra pessoa, 404).
    // Marcar de novo uma já lida devolve a mesma resposta, sem erro:
    // o clique repetido no coração não pode virar falha na tela.
    router.patch('/:id/lida', verificarOrigem, async (req, res) => {
        const id = idValido(req.params.id);

        if (!id) {
            return res.status(404).json({
                mensagem: 'Notificação não encontrada.'
            });
        }

        try {
            const resultado = await pool.query(
                `UPDATE notifications
                 SET lida = TRUE
                 WHERE id = $1 AND customer_id = $2
                 RETURNING ${COLUNAS_NOTIFICACAO}`,
                [id, req.cliente.id]
            );

            if (resultado.rows.length === 0) {
                return res.status(404).json({
                    mensagem: 'Notificação não encontrada.'
                });
            }

            const naoLidas = await contarNaoLidas(pool, req.cliente.id);

            return res.status(200).json({
                ok: true,
                nao_lidas: naoLidas,
                notificacao: montarNotificacao(resultado.rows[0])
            });

        } catch (erro) {
            console.error(
                'Erro ao marcar notificação como lida:', erro.message
            );

            return res.status(500).json({
                mensagem: 'Não foi possível marcar a notificação ' +
                    'como lida.'
            });
        }
    });

    return router;
}

module.exports = {
    criarRotasNotificacoes,
    LIMITE_NOTIFICACOES
};
