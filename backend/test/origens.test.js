// Regressão: a Ellen também testa o site pelo GitHub Pages, então essa
// origem precisa continuar autorizada a chamar a API com credenciais,
// sem abrir o CORS para qualquer site.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { criarApp } = require('../app');
const { PoolFake } = require('./pool-fake');

async function iniciarApi(t) {
    const servidor = criarApp({ pool: new PoolFake() }).listen(0);
    t.after(() => new Promise(resolve => servidor.close(resolve)));
    const { port } = servidor.address();
    return `http://127.0.0.1:${port}`;
}

function preflight(base, origem) {
    return fetch(`${base}/api/auth/login`, {
        method: 'OPTIONS',
        headers: {
            Origin: origem,
            'Access-Control-Request-Method': 'POST',
            'Access-Control-Request-Headers': 'content-type'
        }
    });
}

for (const origem of [
    'https://lbdantas-creator.github.io',
    'https://landing-pet-kappa.vercel.app'
]) {
    test(`origem ${origem} é permitida com credenciais`, async (t) => {
        const base = await iniciarApi(t);

        const resposta = await preflight(base, origem);

        assert.equal(
            resposta.headers.get('access-control-allow-origin'), origem);
        assert.equal(
            resposta.headers.get('access-control-allow-credentials'), 'true');
    });
}

test('origem desconhecida continua bloqueada', async (t) => {
    const base = await iniciarApi(t);

    const resposta = await preflight(base, 'https://site-desconhecido.example');

    assert.equal(resposta.headers.get('access-control-allow-origin'), null);

    const post = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Origin: 'https://site-desconhecido.example'
        },
        body: JSON.stringify({ email: 'a@b.com', senha: 'x' })
    });
    assert.equal(post.status, 403);
});
