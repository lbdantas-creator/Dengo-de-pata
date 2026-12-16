// Migração dos CPFs antigos guardados em texto para a forma protegida.
//
// Roda automaticamente na subida do servidor (server.js) quando
// CPF_HMAC_KEY está definida, porque no plano gratuito do Render não há
// shell para rodar o script manual com a chave que só existe lá. O
// script scripts/migrar-cpf.js reaproveita esta mesma função.
//
// Para cada conta com CPF em texto e cpf_hash nulo, preenche o
// HMAC-SHA256 e os 4 últimos dígitos e anula o texto, tudo numa
// transação. É idempotente: na subida seguinte não há mais CPF em texto
// pendente e nada muda. Conta cujo hash colide com outra já protegida
// (mesmo CPF em duas contas) fica como está, para conferência manual,
// sem impedir a migração das demais. Nenhum CPF nem a chave são
// impressos; o log mostra só quantidades. Falha alguma aqui derruba o
// servidor: o erro é registrado e a função devolve o resultado.

const { protegerCpf, protecaoCpfAtiva } = require('./cpf-protegido');

async function migrarCpfsAntigos(pool, log = console) {
    if (!protecaoCpfAtiva()) {
        log.warn(
            'Aviso: CPF_HMAC_KEY não configurada; CPFs antigos em ' +
            'texto não foram migrados. Configure a chave no ambiente ' +
            'e reinicie o servidor (veja o README).'
        );
        return { executada: false, migradas: 0, ignoradas: 0, duplicadas: 0 };
    }

    let client;
    let transacaoIniciada = false;

    try {
        client = await pool.connect();
        await client.query('BEGIN');
        transacaoIniciada = true;

        // Trava as linhas pendentes para nenhum cadastro mexer nelas no
        // meio da migração.
        const resultado = await client.query(
            `SELECT id, cpf
             FROM customers
             WHERE cpf IS NOT NULL AND cpf_hash IS NULL
             FOR UPDATE`
        );

        let migradas = 0;
        let ignoradas = 0;
        let duplicadas = 0;

        for (const conta of resultado.rows) {
            const cpfLimpo = String(conta.cpf).replace(/\D/g, '');
            const protegido = protegerCpf(cpfLimpo);

            // CPF fora do formato de 11 dígitos não deveria existir
            // (a API valida), mas se existir, não apagamos o dado: a
            // conta fica como está para conferência manual.
            if (!protegido) {
                ignoradas += 1;
                continue;
            }

            // Savepoint por conta: se o hash já existir em outra conta
            // (mesmo CPF cadastrado duas vezes), só esta conta é
            // desfeita e as demais migram normalmente.
            await client.query('SAVEPOINT cpf_conta');
            try {
                await client.query(
                    `UPDATE customers
                     SET cpf_hash = $2,
                         cpf_ultimos_digitos = $3,
                         cpf = NULL
                     WHERE id = $1`,
                    [
                        conta.id,
                        protegido.cpfHash,
                        protegido.cpfUltimosDigitos
                    ]
                );
                await client.query('RELEASE SAVEPOINT cpf_conta');
                migradas += 1;
            } catch (erro) {
                await client.query('ROLLBACK TO SAVEPOINT cpf_conta');
                await client.query('RELEASE SAVEPOINT cpf_conta');
                if (erro && erro.code === '23505') {
                    duplicadas += 1;
                    continue;
                }
                throw erro;
            }
        }

        await client.query('COMMIT');
        transacaoIniciada = false;

        if (migradas > 0 || ignoradas > 0 || duplicadas > 0) {
            log.log(
                `Migração automática de CPF: ${migradas} conta(s) ` +
                'protegida(s)' +
                (ignoradas > 0
                    ? `, ${ignoradas} ignorada(s) por CPF fora do ` +
                        'formato (conferir manualmente)'
                    : '') +
                (duplicadas > 0
                    ? `, ${duplicadas} com CPF já presente em outra ` +
                        'conta (conferir manualmente)'
                    : '') +
                '.'
            );
        }

        return { executada: true, migradas, ignoradas, duplicadas };
    } catch (erro) {
        if (client && transacaoIniciada) {
            try {
                await client.query('ROLLBACK');
            } catch {
                // O erro original é o que importa; o servidor sobe
                // mesmo assim e tenta de novo na próxima subida.
            }
        }

        // Só código/restrição, nunca a mensagem completa do banco, que
        // pode trazer valores das linhas.
        log.error(
            'Erro na migração automática de CPF (o servidor segue no ' +
            'ar e tenta de novo na próxima subida):' +
            (erro && erro.code ? ` código ${erro.code}` : '') +
            (erro && erro.constraint
                ? `, restrição ${erro.constraint}`
                : '') +
            '. Confira se a migração 005 já foi aplicada.'
        );
        return {
            executada: false,
            erro: true,
            migradas: 0,
            ignoradas: 0,
            duplicadas: 0
        };
    } finally {
        if (client) {
            client.release();
        }
    }
}

module.exports = { migrarCpfsAntigos };
