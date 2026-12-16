// Trilha de auditoria das ações da equipe (migração 015).
//
// Quem confirmou/cancelou um pedido ou agendamento, quem alterou
// preço, produto, serviço, funcionário, veterinário, área e
// configuração da loja: cada ação grava uma linha em audit_log com o
// ator (conta + papel), a ação, a entidade e detalhes mínimos —
// status de/para, campos alterados e valores em centavos. Detalhes
// nunca levam dado pessoal (nome, e-mail, WhatsApp, CPF, endereço):
// a trilha é para responder "quem fez o quê", não para virar uma
// segunda cópia da base de clientes.
//
// Gravar é "melhor esforço": se a tabela ainda não existir (código
// publicado antes da migração 015) ou a gravação falhar, a ação
// principal continua valendo e o erro vai para o log. Dentro de uma
// transação aberta, o savepoint isola a falha para não envenenar a
// transação inteira (mesmo padrão das notificações).

async function inserirAuditoria(executor, registro) {
    const ator = registro.ator || {};
    await executor.query(
        `INSERT INTO audit_log
            (actor_customer_id, actor_role, acao, entidade,
             entidade_id, detalhes)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
        [
            ator.id ?? null,
            ator.role ?? null,
            registro.acao,
            registro.entidade,
            registro.entidadeId ?? null,
            JSON.stringify(registro.detalhes || {})
        ]
    );
}

// Fora de transação (executor é o pool ou um client ocioso).
async function registrarAuditoria(executor, registro) {
    try {
        await inserirAuditoria(executor, registro);
    } catch (erro) {
        console.error(
            'Não foi possível gravar a trilha de auditoria:',
            erro.message
        );
    }
}

// Dentro de uma transação aberta no client.
async function registrarAuditoriaNaTransacao(client, registro) {
    try {
        await client.query('SAVEPOINT trilha_auditoria');
        try {
            await inserirAuditoria(client, registro);
            await client.query('RELEASE SAVEPOINT trilha_auditoria');
        } catch (erro) {
            await client.query(
                'ROLLBACK TO SAVEPOINT trilha_auditoria'
            );
            await client.query('RELEASE SAVEPOINT trilha_auditoria');
            throw erro;
        }
    } catch (erro) {
        console.error(
            'Não foi possível gravar a trilha de auditoria:',
            erro.message
        );
    }
}

module.exports = {
    registrarAuditoria,
    registrarAuditoriaNaTransacao
};
