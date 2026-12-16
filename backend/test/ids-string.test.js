// Regressão (2026-12-16): em produção, POST /api/pedidos respondia
// 400 "Um dos produtos do pedido não existe mais" para produto
// existente. O pg devolve bigint como string e o idValido devolve
// número, então o Map de produtos por id não casava as chaves. O
// pool fake agora devolve ids como string, igual ao pg, e este
// teste trava o comportamento de ponta a ponta.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { criarApp } = require('../app');
const { PoolFake } = require('./pool-fake');

const ORIGEM = 'https://landing-pet-kappa.vercel.app';
const SENHA = 'senha-segura';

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

function semearConta(pool, { nome, email, role = 'cliente' }) {
    const conta = {
        id: pool.novoId('clientes'),
        full_name: nome,
        cpf: role === 'cliente' ? '12345678901' : null,
        email,
        password_hash: bcrypt.hashSync(SENHA, 4),
        whatsapp: '71999999999',
        role,
        ativo: true,
        created_at: new Date()
    };
    pool.clientes.push(conta);
    return conta;
}

async function login(base, email) {
    const resposta = await post(base, '/api/auth/login', {
        email,
        senha: SENHA
    });
    assert.equal(resposta.status, 200, `login de ${email}`);
    return resposta.headers.get('set-cookie').split(';')[0];
}

test('pedido com ids string do banco: cria, detalha com itens e ' +
    'dono não desativa a si mesmo', async (t) => {
    const pool = new PoolFake();
    const dona = semearConta(pool, {
        nome: 'Dona', email: 'dona@exemplo.com', role: 'dono'
    });
    semearConta(pool, { nome: 'Ana', email: 'ana@exemplo.com' });

    const servidor = criarApp({ pool }).listen(0);
    t.after(() => new Promise(resolve => servidor.close(resolve)));
    const base = `http://127.0.0.1:${servidor.address().port}`;

    const cookieDono = await login(base, 'dona@exemplo.com');
    const cookieAna = await login(base, 'ana@exemplo.com');

    const produtoResposta = await post(base, '/api/produtos', {
        nome: 'Ração Premium',
        marca: 'Dengo',
        categoria: 'Alimentação',
        para: 'caes',
        tamanho_volume: '1kg',
        preco_centavos: 8990,
        publicado: true,
        disponivel: true,
        estoque: 5
    }, cookieDono);
    assert.equal(produtoResposta.status, 201);
    const produto = (await produtoResposta.json()).produto;

    // Premissa do bug: o id volta do "banco" como string.
    assert.equal(typeof produto.id, 'string');

    // O navegador manda produto_id como número.
    const pedidoResposta = await post(base, '/api/pedidos', {
        itens: [{ produto_id: Number(produto.id), quantidade: 2 }],
        recebimento: 'retirada',
        pagamento: 'pagar_na_retirada'
    }, cookieAna);
    assert.equal(pedidoResposta.status, 201);
    const pedido = (await pedidoResposta.json()).pedido;
    assert.equal(pedido.itens.length, 1);
    assert.equal(pedido.total_centavos, 2 * 8990);

    // Detalhe busca itens por id numérico da URL: também precisa
    // casar com o order_id string vindo do banco.
    const detalhe = await get(base, `/api/pedidos/${pedido.id}`, cookieAna);
    assert.equal(detalhe.status, 200);
    assert.equal((await detalhe.json()).pedido.itens.length, 1);

    // Mesma família de bug: dono desativando a própria conta.
    const autoDesativar = await patch(
        base, `/api/admin/funcionarios/${dona.id}`,
        { ativo: false }, cookieDono
    );
    assert.equal(autoDesativar.status, 403);
});
