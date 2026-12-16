// Testes dos pontos do Clube Dengo e de Minhas compras
// (migrações 013/014):
// - compra não concluída (aguardando, confirmada, preparando,
//   pronta) aparece em GET /api/pedidos e NÃO soma no saldo:
//   os pontos ficam pendentes visíveis (pendentes e
//   pendentes_detalhe), com pontos_estado "pendente";
// - só a conclusão credita 1 ponto por R$ 1 do total
//   (R$ 377,44 = 377 pontos), uma única vez: repetir a
//   conclusão responde 409 e não duplica;
// - cancelar/recusar antes de concluir não gera movimento
//   nenhum e o pendente some;
// - isolamento: cliente não vê pontos/pedidos de outro,
//   deslogado 401, equipe 403 em GET /api/pontos;
// - migração 013 e schema.sql trazem a tabela, o índice único
//   por pedido e o preenchimento das compras já aprovadas.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const bcrypt = require('bcryptjs');
const { criarApp } = require('../app');
const { PoolFake } = require('./pool-fake');
const { calcularPontosCompra } = require('../utils/pontos');

const ORIGEM = 'https://landing-pet-kappa.vercel.app';
const SENHA = 'senha-segura';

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

function semearConta(pool, { nome, email, role = 'cliente' }) {
    const conta = {
        id: pool.novoId('clientes'),
        full_name: nome,
        cpf: role === 'cliente'
            ? String(10000000000 + pool.clientes.length) : null,
        email,
        password_hash: bcrypt.hashSync(SENHA, 4),
        whatsapp: '71999999999',
        role,
        ativo: true,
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

// Loja com dona, duas clientes e um produto de R$ 188,72:
// comprar 2 unidades para retirada totaliza R$ 377,44, como a
// compra real que motivou este trabalho (377 pontos previstos).
async function montarLoja(t) {
    const pool = new PoolFake();
    semearConta(pool, {
        nome: 'Dona', email: 'dona@exemplo.com', role: 'dono'
    });
    semearConta(pool, { nome: 'Ana', email: 'ana@exemplo.com' });
    semearConta(pool, { nome: 'Bia', email: 'bia@exemplo.com' });
    const base = await iniciarApi(t, pool);

    const cookieDono = await login(base, 'dona@exemplo.com');
    const cookieAna = await login(base, 'ana@exemplo.com');
    const cookieBia = await login(base, 'bia@exemplo.com');

    const produtoResposta = await post(base, '/api/produtos', {
        nome: 'Ração Premium',
        marca: 'Dengo',
        categoria: 'Alimentação',
        para: 'caes',
        tamanho_volume: '10kg',
        preco_centavos: 18872,
        publicado: true,
        disponivel: true,
        estoque: 20
    }, cookieDono);
    assert.equal(produtoResposta.status, 201);
    const produto = (await produtoResposta.json()).produto;

    return { base, pool, produto, cookieDono, cookieAna, cookieBia };
}

async function comprar(base, cookie, produto, quantidade = 2) {
    const resposta = await post(base, '/api/pedidos', {
        itens: [{ produto_id: produto.id, quantidade }],
        recebimento: 'retirada',
        pagamento: 'pagar_na_retirada'
    }, cookie);
    assert.equal(resposta.status, 201);
    return (await resposta.json()).pedido;
}

async function meusPontos(base, cookie) {
    const resposta = await get(base, '/api/pontos', cookie);
    assert.equal(resposta.status, 200);
    return (await resposta.json()).pontos;
}

async function mudarStatus(base, cookie, pedidoId, status) {
    return patch(
        base, `/api/admin/pedidos/${pedidoId}/status`,
        { status }, cookie
    );
}

test('regra: 1 ponto por R$ 1 do total, arredondando para baixo', () => {
    assert.equal(calcularPontosCompra(37744), 377);
    assert.equal(calcularPontosCompra(100), 1);
    assert.equal(calcularPontosCompra(199), 1);
    assert.equal(calcularPontosCompra(99), 0);
    assert.equal(calcularPontosCompra(0), 0);
});

test('compra pendente aparece em Minhas compras e não soma pontos',
    async (t) => {
        const { base, produto, cookieAna } = await montarLoja(t);
        const pedido = await comprar(base, cookieAna, produto);
        assert.equal(pedido.status, 'aguardando_confirmacao');
        assert.equal(pedido.total_centavos, 37744);
        assert.equal(pedido.pontos_previstos, 377);
        assert.equal(pedido.pontos_estado, 'pendente');

        const pedidosResposta = await get(base, '/api/pedidos', cookieAna);
        assert.equal(pedidosResposta.status, 200);
        const { pedidos } = await pedidosResposta.json();
        assert.equal(pedidos.length, 1);
        assert.equal(pedidos[0].id, pedido.id);
        assert.equal(pedidos[0].status, 'aguardando_confirmacao');
        assert.equal(pedidos[0].recebimento, 'retirada');
        assert.equal(pedidos[0].itens.length, 1);
        assert.equal(pedidos[0].itens[0].quantidade, 2);

        const pontos = await meusPontos(base, cookieAna);
        assert.equal(pontos.saldo, 0);
        assert.equal(pontos.pendentes, 377);
        assert.equal(pontos.pendentes_detalhe.length, 1);
        assert.equal(pontos.pendentes_detalhe[0].origem, 'compra');
        assert.equal(pontos.pendentes_detalhe[0].pontos, 377);
        assert.equal(
            pontos.pendentes_detalhe[0].status,
            'aguardando_confirmacao');
        assert.equal(
            String(pontos.pendentes_detalhe[0].pedido_id),
            String(pedido.id));
        assert.deepEqual(pontos.historico, []);
        assert.equal(pontos.regra.pontos_por_real, 1);
        assert.equal(pontos.regra.pontos_para_desconto, 100);
        assert.equal(pontos.regra.desconto_centavos, 1000);
    });

test('confirmada fica pendente; concluída soma uma vez só',
    async (t) => {
        const { base, pool, produto, cookieDono, cookieAna } =
            await montarLoja(t);
        const pedido = await comprar(base, cookieAna, produto);

        // Confirmar e avançar NÃO somam no saldo: os 377 pontos
        // ficam pendentes visíveis o caminho todo.
        for (const status of ['confirmado', 'preparando',
            'pronto_retirada']) {
            const resposta = await mudarStatus(
                base, cookieDono, pedido.id, status);
            assert.equal(resposta.status, 200, status);
            assert.equal(
                (await resposta.json()).pedido.pontos_estado,
                'pendente');

            const pontos = await meusPontos(base, cookieAna);
            assert.equal(pontos.saldo, 0, status);
            assert.equal(pontos.pendentes, 377, status);
            assert.deepEqual(pontos.historico, []);
        }
        assert.equal(pool.pontosMovimentos.length, 0);

        // Concluir credita os 377 pontos, uma única vez.
        const conclusao = await mudarStatus(
            base, cookieDono, pedido.id, 'concluido');
        assert.equal(conclusao.status, 200);
        assert.equal(
            (await conclusao.json()).pedido.pontos_estado,
            'creditado');

        let pontos = await meusPontos(base, cookieAna);
        assert.equal(pontos.saldo, 377);
        assert.equal(pontos.pendentes, 0);
        assert.deepEqual(pontos.pendentes_detalhe, []);
        assert.equal(pontos.historico.length, 1);
        assert.equal(pontos.historico[0].tipo, 'credito_compra');
        assert.equal(pontos.historico[0].pontos, 377);
        assert.equal(
            pontos.historico[0].descricao,
            `Compra concluída — pedido nº ${pedido.id}`);
        assert.equal(
            String(pontos.historico[0].pedido_id), String(pedido.id));

        // Repetir a conclusão: 409 e nenhum crédito novo.
        // Cancelar depois de concluído também é 409 (concluído
        // é final), sem estorno.
        const repeticao = await mudarStatus(
            base, cookieDono, pedido.id, 'concluido');
        assert.equal(repeticao.status, 409);
        const cancelamento = await mudarStatus(
            base, cookieDono, pedido.id, 'cancelado');
        assert.equal(cancelamento.status, 409);

        pontos = await meusPontos(base, cookieAna);
        assert.equal(pontos.saldo, 377);
        assert.equal(pontos.historico.length, 1);
        assert.equal(pool.pontosMovimentos.length, 1);
    });

test('cancelar antes de concluir não gera movimento nem saldo',
    async (t) => {
        const { base, pool, produto, cookieDono, cookieAna } =
            await montarLoja(t);
        const pedido = await comprar(base, cookieAna, produto);

        await mudarStatus(base, cookieDono, pedido.id, 'confirmado');
        await mudarStatus(base, cookieDono, pedido.id, 'preparando');
        let pontos = await meusPontos(base, cookieAna);
        assert.equal(pontos.saldo, 0);
        assert.equal(pontos.pendentes, 377);

        const cancelamento = await mudarStatus(
            base, cookieDono, pedido.id, 'cancelado');
        assert.equal(cancelamento.status, 200);
        assert.equal(
            (await cancelamento.json()).pedido.pontos_estado,
            'sem_pontos');

        pontos = await meusPontos(base, cookieAna);
        assert.equal(pontos.saldo, 0);
        assert.equal(pontos.pendentes, 0);
        assert.deepEqual(pontos.pendentes_detalhe, []);
        assert.deepEqual(pontos.historico, []);
        assert.equal(pool.pontosMovimentos.length, 0);
    });

test('recusar ou cancelar compra pendente não gera movimento',
    async (t) => {
        const { base, pool, produto, cookieDono, cookieAna } =
            await montarLoja(t);

        const recusado = await comprar(base, cookieAna, produto, 1);
        const recusa = await mudarStatus(
            base, cookieDono, recusado.id, 'recusado');
        assert.equal(recusa.status, 200);

        const cancelado = await comprar(base, cookieAna, produto, 1);
        const cancelamento = await patch(
            base, `/api/pedidos/${cancelado.id}/cancelar`,
            {}, cookieAna);
        assert.equal(cancelamento.status, 200);

        const pontos = await meusPontos(base, cookieAna);
        assert.equal(pontos.saldo, 0);
        assert.equal(pontos.pendentes, 0);
        assert.deepEqual(pontos.historico, []);
        assert.equal(pool.pontosMovimentos.length, 0);
    });

test('isolamento entre clientes, deslogado 401 e equipe 403',
    async (t) => {
        const { base, produto, cookieDono, cookieAna, cookieBia } =
            await montarLoja(t);
        const pedido = await comprar(base, cookieAna, produto);
        for (const status of ['confirmado', 'preparando',
            'pronto_retirada', 'concluido']) {
            await mudarStatus(base, cookieDono, pedido.id, status);
        }
        assert.equal((await meusPontos(base, cookieAna)).saldo, 377);

        // Bia não vê os pontos nem os pedidos da Ana.
        const pontosBia = await meusPontos(base, cookieBia);
        assert.equal(pontosBia.saldo, 0);
        assert.equal(pontosBia.pendentes, 0);
        assert.deepEqual(pontosBia.historico, []);

        const pedidosBia = await get(base, '/api/pedidos', cookieBia);
        assert.equal(pedidosBia.status, 200);
        assert.deepEqual((await pedidosBia.json()).pedidos, []);

        const pedidoDaAna = await get(
            base, `/api/pedidos/${pedido.id}`, cookieBia);
        assert.equal(pedidoDaAna.status, 404);

        const deslogado = await get(base, '/api/pontos');
        assert.equal(deslogado.status, 401);

        const equipe = await get(base, '/api/pontos', cookieDono);
        assert.equal(equipe.status, 403);
    });

test('migração 013 e schema têm tabela, trava única e preenchimento',
    () => {
        const migracao = fs.readFileSync(path.join(
            __dirname, '..', 'db', 'migrations',
            '013-pontos-clube.sql'), 'utf8');
        const schema = fs.readFileSync(path.join(
            __dirname, '..', 'db', 'schema.sql'), 'utf8');

        for (const conteudo of [migracao, schema]) {
            assert.match(conteudo,
                /CREATE TABLE IF NOT EXISTS pontos_movimentos/);
            assert.match(conteudo,
                /pontos_movimentos_pedido_tipo_idx/);
            assert.match(conteudo,
                /ON pontos_movimentos \(order_id, tipo\)/);
            assert.match(conteudo, /credito_compra/);
            assert.match(conteudo, /estorno_cancelamento/);
        }

        // Preenchimento só de compra já aprovada, sem duplicar.
        assert.match(migracao, /INSERT INTO pontos_movimentos/);
        assert.match(migracao, /'confirmado', 'preparando'/);
        assert.match(migracao, /ON CONFLICT \(order_id, tipo\)/);
        assert.doesNotMatch(migracao, /aguardando_confirmacao'/);
    });
