// Testes das preferências de comunicação (migração 011):
// - padrão LGPD (opt-in): cliente novo/existente lê as duas
//   ofertas DESLIGADAS e atualizado_em null;
// - salvar (PATCH parcial ou dos dois campos) e reler (GET);
// - validação booleana estrita: "true", 1, null, campo
//   desconhecido e corpo vazio respondem 400 sem gravar nada;
// - deslogado recebe 401 no GET e no PATCH;
// - isolamento: id/customer_id no corpo é recusado (400) e um
//   cliente nunca altera a preferência do outro — vale sempre a
//   conta da sessão;
// - papéis: dono e funcionário recebem 403 (só cliente, como
//   pets e agendamentos).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { criarApp } = require('../app');
const { PoolFake } = require('./pool-fake');

const ORIGEM = 'https://landing-pet-kappa.vercel.app';
const SENHA = 'senha-segura';
const ROTA = '/api/preferencias-comunicacao';

async function iniciarApi(t, pool) {
    const servidor = criarApp({ pool }).listen(0);
    t.after(() => new Promise(resolve => servidor.close(resolve)));
    const { port } = servidor.address();
    return `http://127.0.0.1:${port}`;
}

function requisicao(base, metodo, caminho, { corpo, cookie } = {}) {
    return fetch(`${base}${caminho}`, {
        method: metodo,
        headers: {
            'Content-Type': 'application/json',
            Origin: ORIGEM,
            ...(cookie ? { Cookie: cookie } : {})
        },
        body: corpo === undefined ? undefined : JSON.stringify(corpo)
    });
}

const post = (base, caminho, corpo, cookie) =>
    requisicao(base, 'POST', caminho, { corpo, cookie });
const patch = (base, caminho, corpo, cookie) =>
    requisicao(base, 'PATCH', caminho, { corpo, cookie });
const get = (base, caminho, cookie) =>
    requisicao(base, 'GET', caminho, { cookie });

function semearConta(pool, { nome, email, role }) {
    const conta = {
        id: pool.novoId('clientes'),
        full_name: nome,
        cpf: null,
        email,
        password_hash: bcrypt.hashSync(SENHA, 4),
        whatsapp: '71999999999',
        role,
        ativo: true,
        // Como a migração 011 deixa conta existente: desligado.
        ofertas_email: false,
        ofertas_whatsapp: false,
        preferencias_comunicacao_atualizadas_em: null,
        created_at: new Date()
    };
    pool.clientes.push(conta);
    return conta;
}

async function login(base, email) {
    const resposta = await post(base, '/api/auth/login', {
        email, senha: SENHA
    });
    assert.equal(resposta.status, 200, `login de ${email}`);
    return resposta.headers.get('set-cookie').split(';')[0];
}

async function montar(t) {
    const pool = new PoolFake();
    const clienteA = semearConta(pool, {
        nome: 'Cliente A', email: 'a@exemplo.com', role: 'cliente'
    });
    const clienteB = semearConta(pool, {
        nome: 'Cliente B', email: 'b@exemplo.com', role: 'cliente'
    });
    semearConta(pool, {
        nome: 'Dona', email: 'dona@exemplo.com', role: 'dono'
    });
    semearConta(pool, {
        nome: 'Funcionária',
        email: 'funcionaria@exemplo.com',
        role: 'funcionario'
    });
    const base = await iniciarApi(t, pool);
    return {
        base, pool, clienteA, clienteB,
        cookieA: await login(base, 'a@exemplo.com'),
        cookieB: await login(base, 'b@exemplo.com'),
        cookieDono: await login(base, 'dona@exemplo.com'),
        cookieFuncionaria: await login(base, 'funcionaria@exemplo.com')
    };
}

async function lerPreferencias(base, cookie) {
    const resposta = await get(base, ROTA, cookie);
    assert.equal(resposta.status, 200);
    return (await resposta.json()).preferencias;
}

test('padrão opt-in: as duas ofertas nascem desligadas',
    async (t) => {
        const { base, cookieA } = await montar(t);

        assert.deepEqual(await lerPreferencias(base, cookieA), {
            ofertas_email: false,
            ofertas_whatsapp: false,
            atualizado_em: null
        });
    });

test('salvar os dois campos e reler; PATCH parcial mantém o outro',
    async (t) => {
        const { base, cookieA } = await montar(t);

        const salva = await patch(base, ROTA, {
            ofertas_email: true,
            ofertas_whatsapp: true
        }, cookieA);
        assert.equal(salva.status, 200);
        const corpo = await salva.json();
        assert.equal(corpo.preferencias.ofertas_email, true);
        assert.equal(corpo.preferencias.ofertas_whatsapp, true);
        assert.ok(corpo.preferencias.atualizado_em);

        assert.deepEqual(
            (({ ofertas_email, ofertas_whatsapp }) =>
                ({ ofertas_email, ofertas_whatsapp }))(
                await lerPreferencias(base, cookieA)),
            { ofertas_email: true, ofertas_whatsapp: true }
        );

        // Desligar só o WhatsApp (revogar) mantém o e-mail ligado.
        const parcial = await patch(base, ROTA, {
            ofertas_whatsapp: false
        }, cookieA);
        assert.equal(parcial.status, 200);
        const depois = await lerPreferencias(base, cookieA);
        assert.equal(depois.ofertas_email, true);
        assert.equal(depois.ofertas_whatsapp, false);
        assert.ok(depois.atualizado_em);
    });

test('validação booleana estrita: nada inválido é gravado',
    async (t) => {
        const { base, cookieA } = await montar(t);

        const invalidos = [
            { ofertas_email: 'true' },
            { ofertas_email: 1 },
            { ofertas_whatsapp: null },
            { ofertas_email: true, ofertas_whatsapp: 'sim' },
            { ofertas_sms: true },
            {}
        ];

        for (const corpo of invalidos) {
            const resposta = await patch(base, ROTA, corpo, cookieA);
            assert.equal(
                resposta.status, 400, JSON.stringify(corpo)
            );
        }

        // Nem o campo válido do corpo misto foi gravado.
        assert.deepEqual(await lerPreferencias(base, cookieA), {
            ofertas_email: false,
            ofertas_whatsapp: false,
            atualizado_em: null
        });
    });

test('deslogado recebe 401 no GET e no PATCH', async (t) => {
    const { base } = await montar(t);

    assert.equal((await get(base, ROTA)).status, 401);
    assert.equal(
        (await patch(base, ROTA, { ofertas_email: true })).status,
        401
    );
});

test('isolamento: id no corpo é recusado e o outro cliente ' +
    'não é alterado', async (t) => {
    const { base, cookieA, cookieB, clienteB } = await montar(t);

    for (const corpo of [
        { id: clienteB.id, ofertas_email: true },
        { customer_id: clienteB.id, ofertas_whatsapp: true }
    ]) {
        const resposta = await patch(base, ROTA, corpo, cookieA);
        assert.equal(resposta.status, 400, JSON.stringify(corpo));
    }

    // A salva legítima de A não encosta em B.
    const salva = await patch(base, ROTA, {
        ofertas_email: true
    }, cookieA);
    assert.equal(salva.status, 200);
    assert.equal(
        (await lerPreferencias(base, cookieA)).ofertas_email, true
    );
    assert.deepEqual(await lerPreferencias(base, cookieB), {
        ofertas_email: false,
        ofertas_whatsapp: false,
        atualizado_em: null
    });
});

test('dono e funcionário recebem 403 (só cliente)', async (t) => {
    const { base, cookieDono, cookieFuncionaria } = await montar(t);

    for (const cookie of [cookieDono, cookieFuncionaria]) {
        assert.equal((await get(base, ROTA, cookie)).status, 403);
        assert.equal(
            (await patch(base, ROTA, { ofertas_email: true }, cookie))
                .status,
            403
        );
    }
});
