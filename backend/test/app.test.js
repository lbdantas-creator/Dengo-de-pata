// Testes automatizados da API, com o test runner do próprio Node.
//
// A API sobe numa porta temporária com um banco falso (PoolFake), então os
// testes não precisam de PostgreSQL nem de variáveis de ambiente.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { criarApp } = require('../app');

// Origem do site oficial, aceita pelas rotas que alteram dados
const ORIGEM = 'https://landing-pet-kappa.vercel.app';

// Banco falso: imita as consultas que as rotas fazem, guardando os dados
// em memória.
class PoolFake {
    constructor() {
        this.newsletter = [];
        this.clientes = [];
        this.sessoes = [];
        this.bancoFora = false;
        this.proximoId = 1;
    }

    async connect() {
        return {
            query: (sql, params) => this.query(sql, params),
            release: () => {}
        };
    }

    async query(sql, params = []) {
        if (this.bancoFora) {
            throw new Error('banco indisponível (simulado)');
        }

        const consulta = sql.replace(/\s+/g, ' ').trim();

        if (consulta === 'SELECT 1') {
            return { rows: [{ '?column?': 1 }] };
        }

        if (consulta === 'BEGIN' || consulta === 'COMMIT' || consulta === 'ROLLBACK') {
            return { rows: [] };
        }

        if (consulta.startsWith('INSERT INTO newsletter')) {
            const [nome, email, whatsapp, preferencia] = params;

            if (this.newsletter.some(item => item.email === email)) {
                const erro = new Error('duplicate key');
                erro.code = '23505';
                throw erro;
            }

            this.newsletter.push({ nome, email, whatsapp, preferencia });
            return { rows: [] };
        }

        if (consulta.startsWith('INSERT INTO customers')) {
            const [full_name, cpf, email, password_hash, whatsapp] = params;

            if (this.clientes.some(cliente => cliente.cpf === cpf)) {
                const erro = new Error('duplicate key');
                erro.code = '23505';
                erro.constraint = 'customers_cpf_unique';
                throw erro;
            }

            if (this.clientes.some(cliente => cliente.email === email)) {
                const erro = new Error('duplicate key');
                erro.code = '23505';
                erro.constraint = 'customers_email_unique';
                throw erro;
            }

            const cliente = {
                id: this.proximoId++,
                full_name,
                cpf,
                email,
                password_hash,
                whatsapp
            };
            this.clientes.push(cliente);

            return {
                rows: [{
                    id: cliente.id,
                    full_name,
                    email,
                    whatsapp
                }]
            };
        }

        if (consulta.startsWith('INSERT INTO customer_sessions')) {
            const [customer_id, token_hash, expires_at] = params;
            this.sessoes.push({ customer_id, token_hash, expires_at });
            return { rows: [] };
        }

        if (consulta.startsWith('DELETE FROM customer_sessions') &&
            consulta.includes('expires_at <= NOW()')) {
            const [customer_id] = params;
            this.sessoes = this.sessoes.filter(sessao =>
                !(sessao.customer_id === customer_id &&
                    sessao.expires_at <= new Date())
            );
            return { rows: [] };
        }

        if (consulta.startsWith('DELETE FROM customer_sessions') &&
            consulta.includes('NOT IN')) {
            const [customer_id, limite] = params;
            const doCliente = this.sessoes
                .filter(sessao => sessao.customer_id === customer_id)
                .sort((a, b) => b.expires_at - a.expires_at);
            const manter = new Set(
                doCliente.slice(0, limite).map(sessao => sessao.token_hash)
            );
            this.sessoes = this.sessoes.filter(sessao =>
                sessao.customer_id !== customer_id || manter.has(sessao.token_hash)
            );
            return { rows: [] };
        }

        if (consulta.startsWith('DELETE FROM customer_sessions')) {
            const [token_hash] = params;
            this.sessoes = this.sessoes.filter(
                sessao => sessao.token_hash !== token_hash
            );
            return { rows: [] };
        }

        if (consulta.includes('FROM customer_sessions') &&
            consulta.includes('INNER JOIN customers')) {
            const [token_hash] = params;
            const sessao = this.sessoes.find(item =>
                item.token_hash === token_hash && item.expires_at > new Date()
            );

            if (!sessao) {
                return { rows: [] };
            }

            const cliente = this.clientes.find(
                item => item.id === sessao.customer_id
            );

            return {
                rows: [{
                    id: cliente.id,
                    full_name: cliente.full_name,
                    email: cliente.email,
                    whatsapp: cliente.whatsapp
                }]
            };
        }

        if (consulta.includes('FROM customers')) {
            const [email] = params;
            const cliente = this.clientes.find(
                item => item.email.toLowerCase() === email
            );
            return { rows: cliente ? [{ ...cliente }] : [] };
        }

        throw new Error(`Consulta não prevista no banco falso: ${consulta}`);
    }
}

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

test('newsletter válida cadastra e repetida responde 409', async (t) => {
    const { base, pool } = await iniciarApi(t);
    const dados = {
        nome: 'Ellen',
        email: 'Ellen@Exemplo.com',
        whatsapp: '(71) 99999-9999',
        preferencia: 'conteudos'
    };

    const primeira = await post(base, '/api/newsletter', dados);
    assert.equal(primeira.status, 201);
    assert.equal(pool.newsletter[0].email, 'ellen@exemplo.com');

    const repetida = await post(base, '/api/newsletter', dados);
    assert.equal(repetida.status, 409);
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
