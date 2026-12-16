// Migra os CPFs guardados em texto para a forma protegida (LGPD).
//
// Para cada conta que ainda tem CPF em texto (customers.cpf), calcula o
// HMAC-SHA256 (cpf_hash) e os 4 últimos dígitos (cpf_ultimos_digitos) e
// depois anula o texto. Tudo numa transação só: ou migra todo mundo, ou
// não migra ninguém. É idempotente: rodar de novo não encontra CPF em
// texto e não muda nada. Nenhum CPF é impresso; a saída mostra só a
// quantidade de contas migradas.
//
// Pré-requisitos, nesta ordem:
//   1. migração 005 aplicada no banco (colunas cpf_hash e
//      cpf_ultimos_digitos);
//   2. CPF_HMAC_KEY definida no ambiente (a mesma chave que o backend
//      usa no Render — se a chave mudar depois, os hashes já gravados
//      não batem mais e a duplicidade deixa de ser detectada).
//
// Uso (a partir da pasta backend, com o .env apontando para o banco):
//   npm run migrar-cpf
//   # ou: node scripts/migrar-cpf.js
//
// Sem CPF_HMAC_KEY, o script sai com erro claro e não toca no banco.

// Carrega o .env (mesmos caminhos do database.js) antes de conferir a
// chave, para rodar localmente com a chave no backend/.env também
// funcionar. No Render, as variáveis já vêm do ambiente.
const path = require('path');
require('dotenv').config({
    path: path.resolve(__dirname, '../../.env.local'),
    quiet: true
});
require('dotenv').config({
    path: path.resolve(__dirname, '../.env'),
    quiet: true
});

const { protegerCpf, protecaoCpfAtiva } = require('../utils/cpf-protegido');

async function migrarCpf() {
    if (!protecaoCpfAtiva()) {
        console.error(
            'CPF_HMAC_KEY não está definida. Configure a chave no ' +
            'ambiente (a mesma do Render) antes de rodar a migração ' +
            'dos CPFs. Nada foi alterado.'
        );
        process.exitCode = 1;
        return;
    }

    // O pool só é carregado depois da checagem da chave, para o erro
    // acima sair limpo mesmo sem configuração de banco.
    const pool = require('../database');
    let client;
    let transacaoIniciada = false;

    try {
        client = await pool.connect();
        await client.query('BEGIN');
        transacaoIniciada = true;

        // Trava as linhas que ainda têm CPF em texto, para nenhum
        // cadastro novo mexer nelas no meio da migração.
        const resultado = await client.query(
            `SELECT id, cpf
             FROM customers
             WHERE cpf IS NOT NULL
             FOR UPDATE`
        );

        let migradas = 0;
        let ignoradas = 0;

        for (const conta of resultado.rows) {
            const cpfLimpo = String(conta.cpf).replace(/\D/g, '');
            const protegido = protegerCpf(cpfLimpo);

            // CPF fora do formato de 11 dígitos não deveria existir
            // (a API valida), mas se existir, não apagamos o dado:
            // a conta fica como está para conferência manual.
            if (!protegido) {
                ignoradas += 1;
                continue;
            }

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
            migradas += 1;
        }

        await client.query('COMMIT');
        transacaoIniciada = false;

        console.log(
            `Migração de CPF concluída: ${migradas} conta(s) migrada(s)` +
            (ignoradas > 0
                ? `, ${ignoradas} ignorada(s) por CPF fora do formato ` +
                    '(conferir manualmente, sem apagar o dado).'
                : '.')
        );
        console.log(
            'Os CPFs migrados não estão mais em texto no banco; ' +
            'restam o HMAC e os 4 últimos dígitos.'
        );

    } catch (erro) {
        if (client && transacaoIniciada) {
            try {
                await client.query('ROLLBACK');
            } catch (erroRollback) {
                console.error(
                    'Erro ao desfazer a migração de CPF:',
                    erroRollback.message
                );
            }
        }

        console.error('Erro ao migrar os CPFs:', erro.message);
        console.error(
            'Nada foi alterado (a transação foi desfeita). Confira se ' +
            'a migração 005 já foi aplicada e tente de novo.'
        );
        process.exitCode = 1;

    } finally {
        if (client) {
            client.release();
        }
        await pool.end();
    }
}

migrarCpf();
