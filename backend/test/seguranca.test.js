// Testes do pacote de segurança: recuperação de senha por e-mail
// (Resend) e CPF protegido por HMAC (LGPD).
//
// Como os outros testes, a API sobe numa porta temporária com o banco
// falso. O envio de e-mail é injetado (capturamos o link em vez de
// mandar de verdade), exceto no teste que confere que a falta de
// RESEND_API_KEY não quebra nada.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { criarApp } = require('../app');
const { PoolFake } = require('./pool-fake');

const ORIGEM = 'https://landing-pet-kappa.vercel.app';
const MENSAGEM_GENERICA =
    'Se este e-mail estiver cadastrado, você receberá um link para ' +
    'redefinir a senha.';

// Define variáveis de ambiente só durante o teste e restaura depois.
function comAmbiente(t, variaveis) {
    const anteriores = {};
    for (const [nome, valor] of Object.entries(variaveis)) {
        anteriores[nome] = process.env[nome];
        if (valor === null) {
            delete process.env[nome];
        } else {
            process.env[nome] = valor;
        }
    }
    t.after(() => {
        for (const [nome, valor] of Object.entries(anteriores)) {
            if (valor === undefined) {
                delete process.env[nome];
            } else {
                process.env[nome] = valor;
            }
        }
    });
}

async function iniciarApi(t, { pool = new PoolFake(), enviarEmail } = {}) {
    const servidor = criarApp({ pool, enviarEmail }).listen(0);
    t.after(() => new Promise(resolve => servidor.close(resolve)));

    const { port } = servidor.address();
    return { base: `http://127.0.0.1:${port}`, pool };
}

function post(base, caminho, corpo, cookie) {
    return fetch(`${base}${caminho}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Origin: ORIGEM,
            ...(cookie ? { Cookie: cookie } : {})
        },
        body: JSON.stringify(corpo)
    });
}

// Conta já cadastrada, com senha conhecida e id como string (como o pg
// devolve bigint).
function semearConta(pool, extras = {}) {
    const conta = {
        id: String(pool.clientes.length + 1),
        full_name: 'Ellen',
        cpf: null,
        cpf_hash: null,
        cpf_ultimos_digitos: null,
        email: 'ellen@exemplo.com',
        password_hash: bcrypt.hashSync('senha-antiga', 4),
        whatsapp: '71999999999',
        role: 'cliente',
        ativo: true,
        created_at: new Date(),
        ...extras
    };
    pool.clientes.push(conta);
    return conta;
}

// O e-mail sai em segundo plano, depois da resposta; espera ele chegar.
async function esperarEmail(enviados, quantidade = 1) {
    for (let tentativa = 0; tentativa < 100; tentativa++) {
        if (enviados.length >= quantidade) {
            return enviados[quantidade - 1];
        }
        await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw new Error('e-mail de recuperação não foi disparado');
}

function tokenDoLink(link) {
    const casamento = link.match(/\?redefinir-senha=([0-9a-f]{64})$/);
    assert.ok(casamento, `link fora do formato esperado: ${link}`);
    return casamento[1];
}

test('esqueci-senha responde genérico com e sem conta', async (t) => {
    comAmbiente(t, { APP_URL: 'https://landing-pet-kappa.vercel.app' });
    const enviados = [];
    const pool = new PoolFake();
    semearConta(pool);
    const { base } = await iniciarApi(t, {
        pool,
        enviarEmail: async (dados) => { enviados.push(dados); }
    });

    // Com conta: mensagem genérica, token guardado só como hash e
    // e-mail com o link no formato que o frontend vai ler.
    const comConta = await post(base, '/api/auth/esqueci-senha', {
        email: 'Ellen@Exemplo.com'
    });
    assert.equal(comConta.status, 200);
    assert.equal((await comConta.json()).mensagem, MENSAGEM_GENERICA);

    const email = await esperarEmail(enviados);
    assert.equal(email.para, 'ellen@exemplo.com');
    assert.ok(email.link.startsWith(
        'https://landing-pet-kappa.vercel.app/?redefinir-senha='
    ));
    const token = tokenDoLink(email.link);

    assert.equal(pool.tokensRedefinicao.length, 1);
    const guardado = pool.tokensRedefinicao[0];
    assert.notEqual(guardado.token_hash, token);
    assert.equal(
        guardado.token_hash,
        crypto.createHash('sha256').update(token).digest('hex')
    );
    // Validade de 1 hora (com folga para o tempo do teste).
    const validade = guardado.expires_at - Date.now();
    assert.ok(validade > 59 * 60 * 1000 && validade <= 60 * 60 * 1000);

    // Sem conta e com e-mail inválido: a mesma resposta, nenhum
    // e-mail e nenhum token novo.
    for (const emailPedido of ['ninguem@exemplo.com', 'nao-e-email']) {
        const resposta = await post(base, '/api/auth/esqueci-senha', {
            email: emailPedido
        });
        assert.equal(resposta.status, 200);
        assert.equal((await resposta.json()).mensagem, MENSAGEM_GENERICA);
    }
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(enviados.length, 1);
    assert.equal(pool.tokensRedefinicao.length, 1);
});

test('esqueci-senha sem RESEND_API_KEY não quebra e responde genérico',
    async (t) => {
        comAmbiente(t, {
            APP_URL: 'https://landing-pet-kappa.vercel.app',
            RESEND_API_KEY: null,
            EMAIL_FROM: null
        });
        const pool = new PoolFake();
        semearConta(pool);
        // Sem injetar o envio: usa o de verdade, que deve pular o
        // envio com aviso no log em vez de quebrar.
        const { base } = await iniciarApi(t, { pool });

        const resposta = await post(base, '/api/auth/esqueci-senha', {
            email: 'ellen@exemplo.com'
        });

        assert.equal(resposta.status, 200);
        assert.equal((await resposta.json()).mensagem, MENSAGEM_GENERICA);
        assert.equal(pool.tokensRedefinicao.length, 1);
    });

test('pedido novo invalida o link anterior', async (t) => {
    comAmbiente(t, { APP_URL: 'https://landing-pet-kappa.vercel.app' });
    const enviados = [];
    const pool = new PoolFake();
    semearConta(pool);
    const { base } = await iniciarApi(t, {
        pool,
        enviarEmail: async (dados) => { enviados.push(dados); }
    });

    await post(base, '/api/auth/esqueci-senha', {
        email: 'ellen@exemplo.com'
    });
    const primeiro = tokenDoLink((await esperarEmail(enviados, 1)).link);

    await post(base, '/api/auth/esqueci-senha', {
        email: 'ellen@exemplo.com'
    });
    const segundo = tokenDoLink((await esperarEmail(enviados, 2)).link);
    assert.notEqual(primeiro, segundo);

    const comAntigo = await post(base, '/api/auth/redefinir-senha', {
        token: primeiro,
        nova_senha: 'senha-nova-segura'
    });
    assert.equal(comAntigo.status, 400);

    const comNovo = await post(base, '/api/auth/redefinir-senha', {
        token: segundo,
        nova_senha: 'senha-nova-segura'
    });
    assert.equal(comNovo.status, 200);
});

test('token expirado é recusado e a senha não muda', async (t) => {
    comAmbiente(t, { APP_URL: 'https://landing-pet-kappa.vercel.app' });
    const enviados = [];
    const pool = new PoolFake();
    const conta = semearConta(pool);
    const hashAntes = conta.password_hash;
    const { base } = await iniciarApi(t, {
        pool,
        enviarEmail: async (dados) => { enviados.push(dados); }
    });

    await post(base, '/api/auth/esqueci-senha', {
        email: 'ellen@exemplo.com'
    });
    const token = tokenDoLink((await esperarEmail(enviados)).link);

    // Faz o token vencer, como se tivesse passado 1 hora.
    pool.tokensRedefinicao[0].expires_at = new Date(Date.now() - 1000);

    const resposta = await post(base, '/api/auth/redefinir-senha', {
        token,
        nova_senha: 'senha-nova-segura'
    });
    assert.equal(resposta.status, 400);
    assert.equal(conta.password_hash, hashAntes);
});

test('redefinição troca a senha, derruba sessões e é de uso único',
    async (t) => {
        comAmbiente(t, { APP_URL: 'https://landing-pet-kappa.vercel.app' });
        const enviados = [];
        const pool = new PoolFake();
        semearConta(pool);
        const { base } = await iniciarApi(t, {
            pool,
            enviarEmail: async (dados) => { enviados.push(dados); }
        });

        // Entra com a senha antiga para ter uma sessão ativa.
        const login = await post(base, '/api/auth/login', {
            email: 'ellen@exemplo.com',
            senha: 'senha-antiga'
        });
        assert.equal(login.status, 200);
        const cookie = login.headers.get('set-cookie').split(';')[0];
        assert.equal(pool.sessoes.length, 1);

        await post(base, '/api/auth/esqueci-senha', {
            email: 'ellen@exemplo.com'
        });
        const token = tokenDoLink((await esperarEmail(enviados)).link);

        // Senha fora da regra do cadastro é recusada sem queimar o link.
        const senhaCurta = await post(base, '/api/auth/redefinir-senha', {
            token,
            nova_senha: 'curta'
        });
        assert.equal(senhaCurta.status, 400);

        const redefinicao = await post(base, '/api/auth/redefinir-senha', {
            token,
            nova_senha: 'senha-nova-segura'
        });
        assert.equal(redefinicao.status, 200);

        // Todas as sessões caíram, inclusive a que estava logada.
        assert.equal(pool.sessoes.length, 0);
        const me = await fetch(`${base}/api/auth/me`, {
            headers: { Cookie: cookie }
        });
        assert.equal(me.status, 401);

        // Senha antiga não entra mais; a nova entra.
        const loginAntigo = await post(base, '/api/auth/login', {
            email: 'ellen@exemplo.com',
            senha: 'senha-antiga'
        });
        assert.equal(loginAntigo.status, 401);

        const loginNovo = await post(base, '/api/auth/login', {
            email: 'ellen@exemplo.com',
            senha: 'senha-nova-segura'
        });
        assert.equal(loginNovo.status, 200);

        // O mesmo link não funciona uma segunda vez.
        const reuso = await post(base, '/api/auth/redefinir-senha', {
            token,
            nova_senha: 'outra-senha-segura'
        });
        assert.equal(reuso.status, 400);
    });

test('cadastro com CPF_HMAC_KEY não grava CPF em texto e detecta ' +
    'duplicado pelo hash', async (t) => {
    comAmbiente(t, { CPF_HMAC_KEY: 'chave-de-teste-bem-longa' });
    const { base, pool } = await iniciarApi(t);

    const resposta = await post(base, '/api/auth/register', {
        nome: 'Ellen',
        cpf: '529.982.247-25',
        email: 'ellen@exemplo.com',
        whatsapp: '71999999999',
        senha: 'senha-segura'
    });
    assert.equal(resposta.status, 201);
    const corpo = await resposta.json();
    assert.ok(!JSON.stringify(corpo).includes('52998224725'));

    const conta = pool.clientes[0];
    assert.equal(conta.cpf, null);
    assert.equal(
        conta.cpf_hash,
        crypto.createHmac('sha256', 'chave-de-teste-bem-longa')
            .update('52998224725')
            .digest('hex')
    );
    assert.equal(conta.cpf_ultimos_digitos, '4725');

    // Mesmo CPF, outro e-mail: duplicidade detectada pelo hash, com
    // a mensagem genérica que não diz se foi CPF ou e-mail
    // (anti-enumeração, migração 015).
    const duplicado = await post(base, '/api/auth/register', {
        nome: 'Outra Pessoa',
        cpf: '52998224725',
        email: 'outra@exemplo.com',
        whatsapp: '71999999999',
        senha: 'senha-segura'
    });
    assert.equal(duplicado.status, 409);
    const corpoDuplicado = await duplicado.json();
    assert.ok(!corpoDuplicado.mensagem.includes('CPF'));
    assert.ok(!corpoDuplicado.mensagem.includes('e-mail já'));
    assert.equal(corpoDuplicado.codigo, 'cadastro_nao_concluido');
});

test('cadastro sem CPF_HMAC_KEY mantém o comportamento antigo',
    async (t) => {
        comAmbiente(t, { CPF_HMAC_KEY: null });
        const { base, pool } = await iniciarApi(t);

        const resposta = await post(base, '/api/auth/register', {
            nome: 'Ellen',
            cpf: '529.982.247-25',
            email: 'ellen@exemplo.com',
            whatsapp: '71999999999',
            senha: 'senha-segura'
        });
        assert.equal(resposta.status, 201);

        const conta = pool.clientes[0];
        assert.equal(conta.cpf, '52998224725');
        assert.equal(conta.cpf_hash, null);
        assert.equal(conta.cpf_ultimos_digitos, null);
    });

test('dono vê cliente com CPF mascarado, nunca o completo', async (t) => {
    const pool = new PoolFake();
    semearConta(pool, {
        email: 'dona@exemplo.com',
        role: 'dono'
    });
    semearConta(pool, {
        email: 'cliente@exemplo.com',
        cpf_ultimos_digitos: '4725'
    });
    const { base } = await iniciarApi(t, { pool });

    const login = await post(base, '/api/auth/login', {
        email: 'dona@exemplo.com',
        senha: 'senha-antiga'
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie').split(';')[0];

    const resposta = await fetch(`${base}/api/admin/clientes`, {
        headers: { Cookie: cookie }
    });
    assert.equal(resposta.status, 200);
    const { clientes } = await resposta.json();

    assert.equal(clientes.length, 1);
    assert.equal(clientes[0].cpf_mascarado, '***.***.472-5');
    assert.ok(!('cpf' in clientes[0]));
    assert.ok(!('cpf_hash' in clientes[0]));
    assert.ok(!('cpf_ultimos_digitos' in clientes[0]));
});
