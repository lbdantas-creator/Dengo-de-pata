// Testes da migração automática dos CPFs antigos na subida do servidor
// (utils/migrar-cpfs.js), com o banco falso.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { PoolFake } = require('./pool-fake');
const { migrarCpfsAntigos } = require('../utils/migrar-cpfs');

const CHAVE = 'chave-de-teste-bem-longa';

function comChave(t, valor) {
    const anterior = process.env.CPF_HMAC_KEY;
    if (valor === null) {
        delete process.env.CPF_HMAC_KEY;
    } else {
        process.env.CPF_HMAC_KEY = valor;
    }
    t.after(() => {
        if (anterior === undefined) {
            delete process.env.CPF_HMAC_KEY;
        } else {
            process.env.CPF_HMAC_KEY = anterior;
        }
    });
}

function semear(pool, extras = {}) {
    const conta = {
        id: String(pool.clientes.length + 1),
        full_name: 'Cliente Antiga',
        cpf: '52998224725',
        cpf_hash: null,
        cpf_ultimos_digitos: null,
        email: `conta${pool.clientes.length + 1}@exemplo.com`,
        password_hash: 'hash',
        whatsapp: '71999999999',
        role: 'cliente',
        ativo: true,
        created_at: new Date(),
        ...extras
    };
    pool.clientes.push(conta);
    return conta;
}

function logSilencioso() {
    const mensagens = [];
    return {
        mensagens,
        log: (...args) => mensagens.push(args.join(' ')),
        warn: (...args) => mensagens.push(args.join(' ')),
        error: (...args) => mensagens.push(args.join(' '))
    };
}

test('migra CPF em texto, anula o texto e não vaza CPF no log',
    async t => {
        comChave(t, CHAVE);
        const pool = new PoolFake();
        const conta = semear(pool);
        const log = logSilencioso();

        const resultado = await migrarCpfsAntigos(pool, log);

        assert.equal(resultado.executada, true);
        assert.equal(resultado.migradas, 1);
        assert.equal(conta.cpf, null);
        assert.equal(
            conta.cpf_hash,
            crypto.createHmac('sha256', CHAVE)
                .update('52998224725').digest('hex')
        );
        assert.equal(conta.cpf_ultimos_digitos, '4725');
        assert.ok(!log.mensagens.join(' ').includes('52998224725'));
        assert.ok(!log.mensagens.join(' ').includes(CHAVE));
    });

test('segunda subida é idempotente: nada muda', async t => {
    comChave(t, CHAVE);
    const pool = new PoolFake();
    const conta = semear(pool);
    const log = logSilencioso();

    await migrarCpfsAntigos(pool, log);
    const hash = conta.cpf_hash;
    const resultado = await migrarCpfsAntigos(pool, log);

    assert.equal(resultado.migradas, 0);
    assert.equal(conta.cpf, null);
    assert.equal(conta.cpf_hash, hash);
    assert.equal(conta.cpf_ultimos_digitos, '4725');
});

test('sem CPF_HMAC_KEY não migra nem quebra, só avisa', async t => {
    comChave(t, null);
    const pool = new PoolFake();
    const conta = semear(pool);
    const log = logSilencioso();

    const resultado = await migrarCpfsAntigos(pool, log);

    assert.equal(resultado.executada, false);
    assert.equal(conta.cpf, '52998224725');
    assert.equal(conta.cpf_hash, null);
    assert.ok(log.mensagens.some(m => m.includes('CPF_HMAC_KEY')));
});

test('hash duplicado não derruba: migra as demais e mantém a conta',
    async t => {
        comChave(t, CHAVE);
        const pool = new PoolFake();
        const hash = crypto.createHmac('sha256', CHAVE)
            .update('52998224725').digest('hex');
        semear(pool, { cpf: null, cpf_hash: hash, cpf_ultimos_digitos: '4725' });
        const duplicada = semear(pool);
        const outra = semear(pool, { cpf: '11144477735' });
        const log = logSilencioso();

        const resultado = await migrarCpfsAntigos(pool, log);

        assert.equal(resultado.executada, true);
        assert.equal(resultado.migradas, 1);
        assert.equal(resultado.duplicadas, 1);
        // A duplicada fica como está, para conferência manual.
        assert.equal(duplicada.cpf, '52998224725');
        assert.equal(duplicada.cpf_hash, null);
        assert.equal(outra.cpf, null);
        assert.ok(outra.cpf_hash);
    });

test('falha do banco não derruba: registra e devolve erro', async t => {
    comChave(t, CHAVE);
    const pool = new PoolFake();
    semear(pool);
    pool.bancoFora = true;
    const log = logSilencioso();

    const resultado = await migrarCpfsAntigos(pool, log);

    assert.equal(resultado.executada, false);
    assert.equal(resultado.erro, true);
    assert.ok(log.mensagens.some(m => m.includes('segue no ar')));
});
