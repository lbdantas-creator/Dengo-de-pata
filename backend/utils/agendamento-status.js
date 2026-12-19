// Mudança de status de agendamento compartilhada entre a Central
// (dono/funcionário) e a área do veterinário: mesmas transições,
// mesmos pontos do Clube na conclusão, mesma notificação ao
// tutor, mesma auditoria e o cancelamento dos lembretes de
// WhatsApp pendentes ao cancelar/concluir.
//
// Com veterinarioId, a consulta só é encontrada se for daquele
// veterinário (acesso cruzado responde como não encontrada).

const {
    TRANSICOES_STATUS
} = require('./agendamento');
const { creditarPontosAgendamento } = require('./pontos');
const {
    notificacaoAgendamentoStatus,
    nomeDoVeterinario,
    notificarCliente
} = require('./notificacoes');
const {
    registrarAuditoriaNaTransacao
} = require('./auditoria');
const { cancelarLembretesPendentes } = require('./whatsapp');

// Devolve { estado, agendamento?, statusAtual? } com estado em
// 'ok' | 'nao_encontrado' | 'mesmo_status' | 'transicao_invalida'
// | 'conflito'. Erro de banco sobe para a rota responder 500.
async function mudarStatusAgendamento(pool, {
    id,
    novoStatus,
    ator,
    veterinarioId = null
}) {
    let client;
    let transacaoIniciada = false;

    const desfazer = async () => {
        if (client && transacaoIniciada) {
            transacaoIniciada = false;
            await client.query('ROLLBACK');
        }
    };

    try {
        client = await pool.connect();
        await client.query('BEGIN');
        transacaoIniciada = true;

        const atual = veterinarioId
            ? await client.query(
                `SELECT id, status FROM appointments
                 WHERE id = $1 AND veterinario_id = $2
                 FOR UPDATE`,
                [id, veterinarioId]
            )
            : await client.query(
                `SELECT id, status FROM appointments
                 WHERE id = $1
                 FOR UPDATE`,
                [id]
            );

        if (atual.rows.length === 0) {
            await desfazer();
            return { estado: 'nao_encontrado' };
        }

        const statusAtual = atual.rows[0].status;

        if (statusAtual === novoStatus) {
            await desfazer();
            return { estado: 'mesmo_status', statusAtual };
        }

        if (!TRANSICOES_STATUS[statusAtual].includes(novoStatus)) {
            await desfazer();
            return {
                estado: 'transicao_invalida',
                statusAtual
            };
        }

        const resultado = await client.query(
            `UPDATE appointments
             SET status = $2, updated_at = NOW()
             WHERE id = $1 AND status = $3
             RETURNING id, pet_id, customer_id, servico,
                       data_hora, status, observacoes,
                       veterinario_id, valor_consulta_centavos,
                       valor_servico_centavos,
                       modalidade_consulta, link_teleconsulta,
                       presenca_confirmada_em,
                       presenca_confirmada_via,
                       lembretes_whatsapp_consentidos,
                       created_at, updated_at`,
            [id, novoStatus, statusAtual]
        );

        if (resultado.rows.length === 0) {
            await desfazer();
            return { estado: 'conflito', statusAtual };
        }

        const agendamento = resultado.rows[0];
        const veterinarioNome = await nomeDoVeterinario(
            pool, agendamento.veterinario_id
        );

        if (novoStatus === 'concluido') {
            await creditarPontosAgendamento(
                client, agendamento, veterinarioNome
            );
        }

        await registrarAuditoriaNaTransacao(client, {
            ator,
            acao: 'agendamento_status',
            entidade: 'agendamento',
            entidadeId: id,
            detalhes: { de: statusAtual, para: novoStatus }
        });

        await client.query('COMMIT');
        transacaoIniciada = false;

        if (novoStatus === 'cancelado' ||
            novoStatus === 'concluido') {
            await cancelarLembretesPendentes(pool, id);
        }

        await notificarCliente(
            pool,
            agendamento.customer_id,
            notificacaoAgendamentoStatus({
                status: novoStatus,
                servico: agendamento.servico,
                dataHora: agendamento.data_hora,
                veterinarioNome,
                modalidadeConsulta:
                    agendamento.modalidade_consulta,
                pelaLoja: true
            })
        );

        return { estado: 'ok', agendamento, statusAtual };
    } catch (erro) {
        try {
            await desfazer();
        } catch (erroRollback) {
            console.error(
                'Erro ao desfazer mudança de agendamento:',
                erroRollback.message
            );
        }
        throw erro;
    } finally {
        if (client) {
            client.release();
        }
    }
}

module.exports = {
    mudarStatusAgendamento
};
