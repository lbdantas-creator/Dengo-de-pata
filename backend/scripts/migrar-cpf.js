// Migra manualmente os CPFs guardados em texto para a forma protegida.
//
// Normalmente não é preciso rodar isto: o servidor faz a mesma migração
// sozinho na subida quando CPF_HMAC_KEY está definida (veja
// utils/migrar-cpfs.js). O script fica como alternativa para rodar
// fora do Render, com o .env apontando para o banco e a mesma chave.
//
// Uso (a partir da pasta backend):
//   npm run migrar-cpf
//   # ou: node scripts/migrar-cpf.js
//
// Sem CPF_HMAC_KEY, sai com erro claro e não toca no banco. Nenhum CPF
// é impresso; a saída mostra só as quantidades.

const path = require('path');
require('dotenv').config({
    path: path.resolve(__dirname, '../../.env.local'),
    quiet: true
});
require('dotenv').config({
    path: path.resolve(__dirname, '../.env'),
    quiet: true
});

const { protecaoCpfAtiva } = require('../utils/cpf-protegido');
const { migrarCpfsAntigos } = require('../utils/migrar-cpfs');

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

    const pool = require('../database');
    try {
        const resultado = await migrarCpfsAntigos(pool);
        if (resultado.erro) {
            process.exitCode = 1;
            return;
        }
        console.log(
            `Migração de CPF concluída: ${resultado.migradas} ` +
            'conta(s) migrada(s).'
        );
    } finally {
        await pool.end();
    }
}

migrarCpf();
