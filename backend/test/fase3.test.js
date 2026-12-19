// Testes da fase 3: pedidos e entregas, com o mesmo banco falso das
// fases anteriores.
//
// Regras centrais exercitadas aqui:
// - preço vem do banco e o frete é cotado pelo servidor por
//   quilômetro (base + valor por km), nunca pelo navegador;
// - confirmar baixa o estoque uma única vez, sem baixa parcial;
// - recusar não mexe no estoque e cancelar depois da confirmação
//   devolve;
// - frete/retirada/WhatsApp da loja só o dono altera (áreas de CEP
//   são legado e não entram mais na cotação).
//
// As APIs externas do frete (BrasilAPI/OSRM) são mockadas com
// distância determinística: nenhum teste chama rede de verdade.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { criarApp } = require('../app');
const { PoolFake } = require('./pool-fake');

const ORIGEM = 'https://landing-pet-kappa.vercel.app';
const SENHA = 'senha-segura';

// Mock determinístico de BrasilAPI + OSRM: qualquer CEP de Salvador
// fica a 7,2 km / 20 min da loja, exceto 40000-000, a 12 km / 30 min.
// Com o padrão R$ 8,00 + R$ 1,50/km: 7,2 km -> R$ 18,80 e
// 12 km -> R$ 26,00.
function buscarJsonMock(chamadas = []) {
    return async (url) => {
        chamadas.push(url);

        if (url.includes('brasilapi.com.br')) {
            // O CEP 40000-000 ganha coordenadas próprias para o mock
            // do OSRM reconhecer o destino na URL da rota.
            return {
                cep: url.split('/').pop(),
                state: url.endsWith('/01001000') ? 'SP' : 'BA',
                city: url.endsWith('/01001000')
                    ? 'São Paulo'
                    : 'Salvador',
                neighborhood: 'Pituba',
                street: 'Rua Exemplo',
                location: {
                    coordinates: {
                        latitude: url.endsWith('/40000000')
                            ? '-12.9000'
                            : '-12.9900',
                        longitude: '-38.5000'
                    }
                }
            };
        }

        const cep40000 = url.includes('-38.5,-12.9?');
        return {
            code: 'Ok',
            routes: [{
                distance: cep40000 ? 12000 : 7200,
                duration: cep40000 ? 1800 : 1200
            }]
        };
    };
}

async function iniciarApi(t, pool = new PoolFake()) {
    const servidor = criarApp({
        pool,
        buscarJson: buscarJsonMock()
    }).listen(0);
    t.after(() => new Promise(resolve => servidor.close(resolve)));

    const { port } = servidor.address();
    return { base: `http://127.0.0.1:${port}`, pool };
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
        cpf: role === 'cliente' ? String(10000000000 + pool.clientes.length) : null,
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

// Loja pronta para vender: dona, funcionária, cliente, um produto
// publicado com estoque e áreas de entrega legadas cadastradas (para
// provar que elas não afetam mais a cotação por quilômetro).
async function montarLoja(t) {
    const pool = new PoolFake();
    semearConta(pool, { nome: 'Dona', email: 'dona@exemplo.com', role: 'dono' });
    semearConta(pool, {
        nome: 'Funcionária',
        email: 'func@exemplo.com',
        role: 'funcionario'
    });
    semearConta(pool, { nome: 'Ana', email: 'ana@exemplo.com' });
    semearConta(pool, { nome: 'Bia', email: 'bia@exemplo.com' });
    const { base } = await iniciarApi(t, pool);

    const cookieDono = await login(base, 'dona@exemplo.com');
    const cookieFunc = await login(base, 'func@exemplo.com');
    const cookieAna = await login(base, 'ana@exemplo.com');
    const cookieBia = await login(base, 'bia@exemplo.com');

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

    // Áreas legadas (genérica e específica). Antes, para o CEP
    // 40210-000 valia a de prefixo mais longo (R$ 8,00); agora a
    // cotação é por quilômetro e ignora as áreas.
    for (const area of [
        {
            nome: 'Salvador',
            prefixo_cep: '40',
            frete_centavos: 1500,
            prazo_min: 180
        },
        {
            nome: 'Rio Vermelho e arredores',
            prefixo_cep: '40210',
            frete_centavos: 800,
            prazo_min: 90
        }
    ]) {
        const resposta = await post(
            base, '/api/admin/entregas/areas', area, cookieDono
        );
        assert.equal(resposta.status, 201);
    }

    return {
        base,
        pool,
        produto,
        cookieDono,
        cookieFunc,
        cookieAna,
        cookieBia
    };
}

const ENDERECO = {
    cep: '40210-000',
    rua: 'Rua das Flores',
    numero: '123',
    complemento: 'Casa',
    bairro: 'Rio Vermelho',
    cidade: 'Salvador'
};

async function criarPedido(base, cookie, produto, extra = {}) {
    return post(base, '/api/pedidos', {
        itens: [{ produto_id: produto.id, quantidade: 2 }],
        recebimento: 'entrega',
        endereco: ENDERECO,
        pagamento: 'pix_apos_confirmacao',
        ...extra
    }, cookie);
}

test('pedido calcula total pelo banco, ignorando preço do cliente', async (t) => {
    const { base, pool, produto, cookieAna } = await montarLoja(t);

    const resposta = await post(base, '/api/pedidos', {
        itens: [{
            produto_id: produto.id,
            quantidade: 2,
            preco_centavos: 1,
            preco_unitario_centavos: 1
        }],
        recebimento: 'entrega',
        endereco: ENDERECO,
        pagamento: 'pix_apos_confirmacao',
        subtotal_centavos: 2,
        frete_centavos: 0,
        total_centavos: 2
    }, cookieAna);

    assert.equal(resposta.status, 201);
    const { pedido } = await resposta.json();
    assert.equal(pedido.status, 'aguardando_confirmacao');
    // 2 x R$ 89,90 = R$ 179,80; frete por km cotado pelo servidor:
    // R$ 8,00 + 7,2 km x R$ 1,50 = R$ 18,80 (a área legada de
    // R$ 8,00 e o frete_centavos: 0 do navegador são ignorados).
    assert.equal(pedido.subtotal_centavos, 17980);
    assert.equal(pedido.frete_centavos, 1880);
    assert.equal(pedido.distancia_entrega_km, 7.2);
    assert.equal(pedido.total_centavos, 19860);
    assert.equal(pedido.endereco.cep, '40210000');
    assert.equal(pedido.itens.length, 1);
    assert.equal(pedido.itens[0].nome, 'Ração Premium');
    assert.equal(pedido.itens[0].preco_unitario_centavos, 8990);

    // Sem reserva: o estoque só baixa na confirmação.
    assert.equal(pool.produtos[0].estoque, 5);
});

test('cotação é por quilômetro e CEP fora de Salvador não atende', async (t) => {
    const { base, produto, cookieAna } = await montarLoja(t);

    // 7,2 km: R$ 8,00 + R$ 10,80 = R$ 18,80, sem campo area (as
    // áreas legadas cadastradas não entram na conta). Prazo: 20 min
    // de rota + 30 de preparo = 50, arredondado para 60.
    const resposta = await post(base, '/api/entregas/cotar', {
        cep: '40210-000'
    });
    assert.equal(resposta.status, 200);
    const cotacao = await resposta.json();
    assert.equal(cotacao.atende, true);
    assert.equal(cotacao.area, undefined);
    assert.equal(cotacao.frete_centavos, 1880);
    assert.equal(cotacao.prazo_min, 60);
    assert.equal(cotacao.distancia_km, 7.2);
    assert.deepEqual(cotacao.frete, {
        base_centavos: 800,
        por_km_centavos: 150,
        distancia_km: 7.2,
        valor_distancia_centavos: 1080
    });
    assert.equal(cotacao.origem, 'Shopping Barra, Salvador');

    // 12 km: R$ 8,00 + R$ 18,00 = R$ 26,00.
    const maisLonge = await post(base, '/api/entregas/cotar', {
        cep: '40000-000'
    });
    const cotacaoLonge = await maisLonge.json();
    assert.equal(cotacaoLonge.atende, true);
    assert.equal(cotacaoLonge.frete_centavos, 2600);
    assert.equal(cotacaoLonge.distancia_km, 12);

    const fora = await post(base, '/api/entregas/cotar', {
        cep: '01001-000'
    });
    assert.equal(fora.status, 200);
    assert.equal((await fora.json()).atende, false);

    const cepInvalido = await post(base, '/api/entregas/cotar', {
        cep: '4021'
    });
    assert.equal(cepInvalido.status, 400);

    // Pedido para CEP fora de Salvador: 422 e nenhum pedido criado.
    const pedidoFora = await criarPedido(base, cookieAna, produto, {
        endereco: { ...ENDERECO, cep: '01001-000' }
    });
    assert.equal(pedidoFora.status, 422);
});

test('confirmar baixa o estoque uma única vez', async (t) => {
    const { base, pool, produto, cookieAna, cookieFunc } =
        await montarLoja(t);

    const criado = await criarPedido(base, cookieAna, produto);
    const pedido = (await criado.json()).pedido;

    const confirmar = await patch(
        base, `/api/admin/pedidos/${pedido.id}/status`,
        { status: 'confirmado' }, cookieFunc
    );
    assert.equal(confirmar.status, 200);
    assert.equal(pool.produtos[0].estoque, 3);

    // Confirmar de novo não baixa outra vez.
    const confirmarDeNovo = await patch(
        base, `/api/admin/pedidos/${pedido.id}/status`,
        { status: 'confirmado' }, cookieFunc
    );
    assert.equal(confirmarDeNovo.status, 409);
    assert.equal(pool.produtos[0].estoque, 3);

    // O fluxo segue: preparando -> saiu para entrega -> concluído.
    for (const status of ['preparando', 'saiu_entrega', 'concluido']) {
        const resposta = await patch(
            base, `/api/admin/pedidos/${pedido.id}/status`,
            { status }, cookieFunc
        );
        assert.equal(resposta.status, 200, status);
    }

    assert.equal(pool.produtos[0].estoque, 3);

    // Concluído é final.
    const reabrir = await patch(
        base, `/api/admin/pedidos/${pedido.id}/status`,
        { status: 'cancelado' }, cookieFunc
    );
    assert.equal(reabrir.status, 409);
    assert.equal(pool.produtos[0].estoque, 3);
});

test('estoque insuficiente na confirmação: 409 sem baixa parcial', async (t) => {
    const { base, pool, produto, cookieAna, cookieFunc, cookieDono } =
        await montarLoja(t);

    // Segundo produto com estoque curto, para provar que nada baixa.
    const outroResposta = await post(base, '/api/produtos', {
        nome: 'Petisco Natural',
        categoria: 'Alimentação',
        preco_centavos: 1990,
        publicado: true,
        disponivel: true,
        estoque: 1
    }, cookieDono);
    const outro = (await outroResposta.json()).produto;

    const criado = await post(base, '/api/pedidos', {
        itens: [
            { produto_id: produto.id, quantidade: 2 },
            { produto_id: outro.id, quantidade: 1 }
        ],
        recebimento: 'retirada',
        pagamento: 'pagar_na_retirada'
    }, cookieAna);
    assert.equal(criado.status, 201);
    const pedido = (await criado.json()).pedido;
    assert.equal(pedido.frete_centavos, 0);
    assert.equal(pedido.distancia_entrega_km, null);
    assert.equal(pedido.endereco, null);

    // O estoque do petisco some antes da confirmação (venda no balcão).
    pool.produtos.find(item => item.id === outro.id).estoque = 0;

    const confirmar = await patch(
        base, `/api/admin/pedidos/${pedido.id}/status`,
        { status: 'confirmado' }, cookieFunc
    );
    assert.equal(confirmar.status, 409);
    assert.match((await confirmar.json()).mensagem, /Estoque insuficiente/);

    // Nada baixou, nem o produto que tinha estoque.
    assert.equal(pool.produtos.find(item => item.id === produto.id).estoque, 5);
    assert.equal(pool.pedidos[0].status, 'aguardando_confirmacao');

    // Reposto o estoque, a confirmação passa e baixa os dois.
    pool.produtos.find(item => item.id === outro.id).estoque = 1;
    const confirmarDepois = await patch(
        base, `/api/admin/pedidos/${pedido.id}/status`,
        { status: 'confirmado' }, cookieFunc
    );
    assert.equal(confirmarDepois.status, 200);
    assert.equal(pool.produtos.find(item => item.id === produto.id).estoque, 3);
    assert.equal(pool.produtos.find(item => item.id === outro.id).estoque, 0);

    // Estoque zerado não apaga a escolha manual do "tem": disponivel
    // continua true, mas um novo pedido é recusado pela falta.
    const petisco = pool.produtos.find(item => item.id === outro.id);
    assert.equal(petisco.disponivel, true);

    const novoPedido = await post(base, '/api/pedidos', {
        itens: [{ produto_id: outro.id, quantidade: 1 }],
        recebimento: 'retirada',
        pagamento: 'pix_apos_confirmacao'
    }, cookieAna);
    assert.equal(novoPedido.status, 409);
});

test('recusar não baixa e cancelar confirmado devolve o estoque', async (t) => {
    const { base, pool, produto, cookieAna, cookieFunc } =
        await montarLoja(t);

    const primeiro = await criarPedido(base, cookieAna, produto);
    const pedidoRecusado = (await primeiro.json()).pedido;

    const recusar = await patch(
        base, `/api/admin/pedidos/${pedidoRecusado.id}/status`,
        { status: 'recusado' }, cookieFunc
    );
    assert.equal(recusar.status, 200);
    assert.equal(pool.produtos[0].estoque, 5);

    const segundo = await criarPedido(base, cookieAna, produto);
    const pedidoCancelado = (await segundo.json()).pedido;

    await patch(
        base, `/api/admin/pedidos/${pedidoCancelado.id}/status`,
        { status: 'confirmado' }, cookieFunc
    );
    assert.equal(pool.produtos[0].estoque, 3);

    await patch(
        base, `/api/admin/pedidos/${pedidoCancelado.id}/status`,
        { status: 'preparando' }, cookieFunc
    );

    const cancelar = await patch(
        base, `/api/admin/pedidos/${pedidoCancelado.id}/status`,
        { status: 'cancelado' }, cookieFunc
    );
    assert.equal(cancelar.status, 200);
    assert.equal(pool.produtos[0].estoque, 5);

    // Cancelado é final: não devolve de novo.
    const cancelarDeNovo = await patch(
        base, `/api/admin/pedidos/${pedidoCancelado.id}/status`,
        { status: 'cancelado' }, cookieFunc
    );
    assert.equal(cancelarDeNovo.status, 409);
    assert.equal(pool.produtos[0].estoque, 5);
});

test('cliente só vê e cancela o próprio pedido, e só antes de confirmar', async (t) => {
    const { base, produto, cookieAna, cookieBia, cookieFunc } =
        await montarLoja(t);

    const criado = await criarPedido(base, cookieAna, produto);
    const pedido = (await criado.json()).pedido;

    const consultaBia = await get(base, `/api/pedidos/${pedido.id}`, cookieBia);
    assert.equal(consultaBia.status, 404);

    const cancelarBia = await patch(
        base, `/api/pedidos/${pedido.id}/cancelar`, {}, cookieBia
    );
    assert.equal(cancelarBia.status, 404);

    const listaBia = await get(base, '/api/pedidos', cookieBia);
    assert.deepEqual((await listaBia.json()).pedidos, []);

    // Antes da confirmação, a dona do pedido cancela.
    const cancelarAna = await patch(
        base, `/api/pedidos/${pedido.id}/cancelar`, {}, cookieAna
    );
    assert.equal(cancelarAna.status, 200);
    assert.equal((await cancelarAna.json()).pedido.status, 'cancelado');

    // Depois da confirmação, o cliente não cancela mais pelo site.
    const segundo = await criarPedido(base, cookieAna, produto);
    const pedidoConfirmado = (await segundo.json()).pedido;
    await patch(
        base, `/api/admin/pedidos/${pedidoConfirmado.id}/status`,
        { status: 'confirmado' }, cookieFunc
    );

    const cancelarTarde = await patch(
        base, `/api/pedidos/${pedidoConfirmado.id}/cancelar`, {}, cookieAna
    );
    assert.equal(cancelarTarde.status, 409);
    assert.match((await cancelarTarde.json()).mensagem, /WhatsApp/);

    // Funcionário não faz pedido como cliente.
    const pedidoFunc = await criarPedido(base, cookieFunc, produto);
    assert.equal(pedidoFunc.status, 403);
});

test('funcionário opera pedidos, mas não edita frete, área legada nem retirada', async (t) => {
    const { base, produto, cookieAna, cookieFunc, cookieDono } =
        await montarLoja(t);

    const criado = await criarPedido(base, cookieAna, produto);
    const pedido = (await criado.json()).pedido;

    // A lista da equipe traz o cliente e os itens.
    const lista = await get(base, '/api/admin/pedidos', cookieFunc);
    assert.equal(lista.status, 200);
    const pedidos = (await lista.json()).pedidos;
    assert.equal(pedidos.length, 1);
    assert.equal(pedidos[0].cliente.full_name, 'Ana');
    assert.equal(pedidos[0].itens[0].quantidade, 2);

    const filtrada = await get(
        base, '/api/admin/pedidos?status=confirmado', cookieFunc
    );
    assert.deepEqual((await filtrada.json()).pedidos, []);

    // Funcionário consulta as áreas legadas e a configuração...
    const areas = await get(base, '/api/admin/entregas/areas', cookieFunc);
    assert.equal(areas.status, 200);
    const area = (await areas.json()).areas[0];

    const configEquipe = await get(
        base, '/api/admin/entregas/config', cookieFunc
    );
    assert.equal(configEquipe.status, 200);
    assert.equal((await configEquipe.json()).frete.base_centavos, 800);

    // ...mas não cria, edita, apaga nem muda a retirada/WhatsApp.
    const criarArea = await post(base, '/api/admin/entregas/areas', {
        nome: 'Nova área',
        prefixo_cep: '41',
        frete_centavos: 100,
        prazo_min: 60
    }, cookieFunc);
    assert.equal(criarArea.status, 403);

    const editarFrete = await patch(
        base, `/api/admin/entregas/areas/${area.id}`,
        { frete_centavos: 1 }, cookieFunc
    );
    assert.equal(editarFrete.status, 403);

    const apagarArea = await requisicao(
        base, 'DELETE', `/api/admin/entregas/areas/${area.id}`,
        { cookie: cookieFunc }
    );
    assert.equal(apagarArea.status, 403);

    const mudarRetirada = await patch(
        base, '/api/admin/entregas/retirada',
        { ativa: false }, cookieFunc
    );
    assert.equal(mudarRetirada.status, 403);

    const mudarFrete = await patch(
        base, '/api/admin/entregas/config',
        { frete_base_centavos: 1 }, cookieFunc
    );
    assert.equal(mudarFrete.status, 403);

    // O dono edita normalmente, inclusive frete grátis.
    const editarDono = await patch(
        base, `/api/admin/entregas/areas/${area.id}`,
        { frete_centavos: 0 }, cookieDono
    );
    assert.equal(editarDono.status, 200);
    assert.equal((await editarDono.json()).area.frete_centavos, 0);

    // Prefixo ativo repetido é conflito.
    const repetida = await post(base, '/api/admin/entregas/areas', {
        nome: 'Repetida',
        prefixo_cep: area.prefixo_cep,
        frete_centavos: 500,
        prazo_min: 60
    }, cookieDono);
    assert.equal(repetida.status, 409);
});

test('config pública traz retirada, WhatsApp e regra do frete; dono altera', async (t) => {
    const { base, produto, cookieAna, cookieDono } = await montarLoja(t);

    // Sem configuração salva, vale o padrão informado pela dona.
    const config = await get(base, '/api/entregas/config');
    assert.equal(config.status, 200);
    const corpoConfig = await config.json();
    assert.equal(corpoConfig.retirada.ativa, true);
    assert.equal(corpoConfig.whatsapp_loja, '5574981119595');
    assert.deepEqual(corpoConfig.frete, {
        base_centavos: 800,
        por_km_centavos: 150
    });

    // WhatsApp inválido é rejeitado.
    const invalido = await patch(
        base, '/api/admin/entregas/retirada',
        { whatsapp_loja: '74981119595' }, cookieDono
    );
    assert.equal(invalido.status, 400);

    // Dono desativa a retirada, deixa orientação e troca o WhatsApp.
    const salvar = await patch(
        base, '/api/admin/entregas/retirada',
        {
            ativa: false,
            orientacao: 'Retirada temporariamente indisponível.',
            whatsapp_loja: '+55 (74) 98111-9595'
        },
        cookieDono
    );
    assert.equal(salvar.status, 200);
    const corpoSalvar = await salvar.json();
    assert.equal(corpoSalvar.retirada.ativa, false);
    assert.equal(corpoSalvar.whatsapp_loja, '5574981119595');

    const configDepois = await get(base, '/api/entregas/config');
    assert.equal((await configDepois.json()).retirada.ativa, false);

    // Retirada desativada bloqueia pedido de retirada...
    const pedidoRetirada = await post(base, '/api/pedidos', {
        itens: [{ produto_id: produto.id, quantidade: 1 }],
        recebimento: 'retirada',
        pagamento: 'pagar_na_retirada'
    }, cookieAna);
    assert.equal(pedidoRetirada.status, 409);

    // ...mas o de entrega continua funcionando.
    const pedidoEntrega = await criarPedido(base, cookieAna, produto);
    assert.equal(pedidoEntrega.status, 201);
});

test('transições inválidas e recebimento trocado respondem 409', async (t) => {
    const { base, produto, cookieAna, cookieFunc } = await montarLoja(t);

    const criado = await post(base, '/api/pedidos', {
        itens: [{ produto_id: produto.id, quantidade: 1 }],
        recebimento: 'retirada',
        pagamento: 'pagar_na_retirada'
    }, cookieAna);
    const pedido = (await criado.json()).pedido;

    // Aguardando não pula para preparando.
    const pulo = await patch(
        base, `/api/admin/pedidos/${pedido.id}/status`,
        { status: 'preparando' }, cookieFunc
    );
    assert.equal(pulo.status, 409);

    for (const status of ['confirmado', 'preparando']) {
        const resposta = await patch(
            base, `/api/admin/pedidos/${pedido.id}/status`,
            { status }, cookieFunc
        );
        assert.equal(resposta.status, 200, status);
    }

    // Pedido de retirada não sai para entrega.
    const saiu = await patch(
        base, `/api/admin/pedidos/${pedido.id}/status`,
        { status: 'saiu_entrega' }, cookieFunc
    );
    assert.equal(saiu.status, 409);

    const pronto = await patch(
        base, `/api/admin/pedidos/${pedido.id}/status`,
        { status: 'pronto_retirada' }, cookieFunc
    );
    assert.equal(pronto.status, 200);

    const concluir = await patch(
        base, `/api/admin/pedidos/${pedido.id}/status`,
        { status: 'concluido' }, cookieFunc
    );
    assert.equal(concluir.status, 200);
});

test('resumo do dono inclui pedidos pendentes e total', async (t) => {
    const { base, produto, cookieAna, cookieDono, cookieFunc } =
        await montarLoja(t);

    await criarPedido(base, cookieAna, produto);
    const segundo = await criarPedido(base, cookieAna, produto);
    const pedido = (await segundo.json()).pedido;
    await patch(
        base, `/api/admin/pedidos/${pedido.id}/status`,
        { status: 'confirmado' }, cookieFunc
    );

    const resposta = await get(base, '/api/admin/resumo', cookieDono);
    assert.equal(resposta.status, 200);

    const { resumo } = await resposta.json();
    assert.equal(resumo.pedidos.pendentes, 1);
    assert.equal(resumo.pedidos.total, 2);
    assert.equal(resumo.pedidos.por_status.aguardando_confirmacao, 1);
    assert.equal(resumo.pedidos.por_status.confirmado, 1);
});
