// Testes automatizados da API, com o test runner do próprio Node.
//
// A API sobe numa porta temporária com um banco falso (test/pool-fake.js), então os
// testes não precisam de PostgreSQL nem de variáveis de ambiente.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { criarApp } = require('../app');
const { PoolFake } = require('./pool-fake');

// Origem do site oficial, aceita pelas rotas que alteram dados
const ORIGEM = 'https://landing-pet-kappa.vercel.app';

// Sobe a API numa porta temporária e devolve o endereço e o banco falso.
async function iniciarApi(t, pool = new PoolFake()) {
    const servidor = criarApp({ pool }).listen(0);
    t.after(() => new Promise(resolve => servidor.close(resolve)));

    const { port } = servidor.address();
    return { base: `http://127.0.0.1:${port}`, pool };
}

// Faz uma requisição POST em JSON, como o site faria.
function post(base, caminho, corpo, origem = ORIGEM) {
    return fetch(`${base}${caminho}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Origin: origem
        },
        body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo)
    });
}

test('GET /health responde ok com o banco no ar', async (t) => {
    const { base } = await iniciarApi(t);

    const resposta = await fetch(`${base}/health`);

    assert.equal(resposta.status, 200);
    assert.deepEqual(await resposta.json(), { status: 'ok', banco: 'ok' });
});

test('GET /health responde 503 sem detalhes quando o banco está fora', async (t) => {
    const pool = new PoolFake();
    pool.bancoFora = true;
    const { base } = await iniciarApi(t, pool);

    const resposta = await fetch(`${base}/health`);
    const corpo = await resposta.json();

    assert.equal(resposta.status, 503);
    assert.equal(corpo.status, 'erro');
    assert.ok(!JSON.stringify(corpo).includes('simulado'));
});

test('rota inexistente responde 404 em JSON', async (t) => {
    const { base } = await iniciarApi(t);

    const resposta = await fetch(`${base}/nao-existe`);

    assert.equal(resposta.status, 404);
    assert.equal((await resposta.json()).mensagem, 'Rota não encontrada.');
});

test('JSON malformado responde 400 em JSON', async (t) => {
    const { base } = await iniciarApi(t);

    const resposta = await post(base, '/api/newsletter', '{quebrado');

    assert.equal(resposta.status, 400);
    assert.equal((await resposta.json()).mensagem, 'O JSON enviado é inválido.');
});

test('origem não autorizada é bloqueada com 403', async (t) => {
    const { base } = await iniciarApi(t);

    const resposta = await post(
        base,
        '/api/newsletter',
        { nome: 'Ellen', email: 'ellen@exemplo.com' },
        'https://site-malicioso.example'
    );

    assert.equal(resposta.status, 403);
});

test('newsletter válida fica pendente e repetida responde igual ' +
    '(double opt-in, migração 015)', async (t) => {
    const { base, pool } = await iniciarApi(t);
    const dados = {
        nome: 'Ellen',
        email: 'Ellen@Exemplo.com',
        whatsapp: '(71) 99999-9999',
        preferencia: 'conteudos'
    };

    const primeira = await post(base, '/api/newsletter', dados);
    assert.equal(primeira.status, 202);
    assert.equal(pool.newsletter[0].email, 'ellen@exemplo.com');
    // Sem confirmar pelo link do e-mail, a inscrição fica pendente.
    assert.equal(pool.newsletter[0].status, 'pendente');

    // Repetida: mesma resposta genérica, sem revelar que o
    // e-mail já estava cadastrado.
    const repetida = await post(base, '/api/newsletter', dados);
    assert.equal(repetida.status, 202);
    assert.equal(pool.newsletter.length, 1);
});

test('newsletter inválida é rejeitada', async (t) => {
    const { base } = await iniciarApi(t);

    const emailRuim = await post(base, '/api/newsletter', {
        nome: 'Ellen',
        email: 'nao-e-email'
    });
    assert.equal(emailRuim.status, 400);

    const preferenciaRuim = await post(base, '/api/newsletter', {
        nome: 'Ellen',
        email: 'ellen@exemplo.com',
        preferencia: 'qualquer-coisa'
    });
    assert.equal(preferenciaRuim.status, 400);

    const whatsappRuim = await post(base, '/api/newsletter', {
        nome: 'Ellen',
        email: 'ellen@exemplo.com',
        whatsapp: 'abc'
    });
    assert.equal(whatsappRuim.status, 400);
});

test('cadastro com CPF inválido é rejeitado', async (t) => {
    const { base } = await iniciarApi(t);

    const resposta = await post(base, '/api/auth/register', {
        nome: 'Ellen',
        cpf: '111.111.111-11',
        email: 'ellen@exemplo.com',
        whatsapp: '71999999999',
        senha: 'senha-segura'
    });

    assert.equal(resposta.status, 400);
});

test('cadastro válido cria a conta e a sessão', async (t) => {
    const { base, pool } = await iniciarApi(t);

    const resposta = await post(base, '/api/auth/register', {
        nome: 'Ellen',
        // CPF de exemplo, com dígitos verificadores válidos
        cpf: '529.982.247-25',
        email: 'ellen@exemplo.com',
        whatsapp: '71999999999',
        senha: 'senha-segura'
    });

    assert.equal(resposta.status, 201);
    assert.match(resposta.headers.get('set-cookie'), /dengo_session=/);
    assert.equal(pool.sessoes.length, 1);
    // A senha guardada é o hash, nunca o texto puro
    assert.notEqual(pool.clientes[0].password_hash, 'senha-segura');
});

test('login com e-mail inexistente responde 401 genérico', async (t) => {
    const { base } = await iniciarApi(t);

    const resposta = await post(base, '/api/auth/login', {
        email: 'ninguem@exemplo.com',
        senha: 'senha-segura'
    });

    assert.equal(resposta.status, 401);
    assert.equal(
        (await resposta.json()).mensagem,
        'E-mail ou senha incorretos.'
    );
});

test('login correto devolve o cookie e /me reconhece a sessão', async (t) => {
    const pool = new PoolFake();
    pool.clientes.push({
        id: 1,
        full_name: 'Ellen',
        cpf: '52998224725',
        email: 'ellen@exemplo.com',
        password_hash: bcrypt.hashSync('senha-segura', 4),
        whatsapp: '71999999999'
    });
    const { base } = await iniciarApi(t, pool);

    const login = await post(base, '/api/auth/login', {
        email: 'ellen@exemplo.com',
        senha: 'senha-segura'
    });

    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie');
    assert.match(cookie, /dengo_session=/);
    assert.match(cookie, /HttpOnly/);

    const me = await fetch(`${base}/api/auth/me`, {
        headers: { Cookie: cookie.split(';')[0] }
    });
    assert.equal(me.status, 200);
    assert.equal((await me.json()).cliente.email, 'ellen@exemplo.com');
});

test('/me sem sessão responde 401', async (t) => {
    const { base } = await iniciarApi(t);

    const resposta = await fetch(`${base}/api/auth/me`);

    assert.equal(resposta.status, 401);
});
