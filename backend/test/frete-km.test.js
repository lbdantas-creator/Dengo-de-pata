// Testes do frete por quilômetro: R$ 8,00 de base + R$ 1,50/km a
// partir do Shopping Barra, só para endereço confirmado em
// Salvador/BA pela consulta real do CEP (não pela faixa).
//
// BrasilAPI, Photon e OSRM são sempre mockados via buscarJson
// injetado — nenhum teste chama rede de verdade.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { criarApp } = require('../app');
const { PoolFake } = require('./pool-fake');
const { criarCotadorFrete } = require('../utils/frete-km');

const ORIGEM = 'https://landing-pet-kappa.vercel.app';
const SENHA = 'senha-segura';
const FRETE_PADRAO = {
    base_centavos: 800,
    por_km_centavos: 150,
    loja_latitude: -13.0068,
    loja_longitude: -38.5247
};

// Mock de BrasilAPI + OSRM com distância/duração configuráveis e
// falhas simuláveis em cada etapa.
function criarMockApis({
    distanciaMetros = 7200,
    duracaoSegundos = 1200,
    falhaBrasilApi = false,
    falhaOsrm = false,
    semCoordenadas = false
} = {}) {
    const chamadas = [];

    const buscarJson = async (url) => {
        chamadas.push(url);

        if (url.includes('brasilapi.com.br')) {
            if (falhaBrasilApi) {
                throw new Error('BrasilAPI fora do ar (simulado)');
            }

            const cep = url.split('/').pop();
            const foraSalvador = {
                '39900000': ['Camaçari', 'BA'],
                '42600000': ['Lauro de Freitas', 'BA'],
                '01001000': ['São Paulo', 'SP'],
                '48903490': ['Juazeiro', 'BA']
            }[cep];
            const [city, state] = foraSalvador ||
                ['Salvador', 'BA'];

            if (semCoordenadas) {
                return {
                    cep, state, city,
                    neighborhood: 'Pituba',
                    street: 'Rua Exemplo',
                    location: { coordinates: {} }
                };
            }

            return {
                cep, state, city,
                neighborhood: 'Pituba',
                street: 'Rua Exemplo',
                location: {
                    coordinates: {
                        latitude: '-12.9900',
                        longitude: '-38.5000'
                    }
                }
            };
        }

        if (url.includes('photon.komoot.io')) {
            if (falhaOsrm) {
                throw new Error('Photon fora do ar (simulado)');
            }
            return {
                features: [{
                    geometry: {
                        coordinates: [-38.5000, -12.9900]
                    }
                }]
            };
        }

        if (falhaOsrm) {
            throw new Error('OSRM fora do ar (simulado)');
        }

        return {
            code: 'Ok',
            routes: [{
                distance: distanciaMetros,
                duration: duracaoSegundos
            }]
        };
    };

    return { buscarJson, chamadas };
}

async function iniciarApi(t, { pool = new PoolFake(), buscarJson } = {}) {
    const servidor = criarApp({ pool, buscarJson }).listen(0);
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
        cpf: role === 'cliente'
            ? String(10000000000 + pool.clientes.length)
            : null,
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

// Loja mínima: dona, funcionária, cliente e um produto publicado.
async function montarLoja(t, opcoesMock = {}) {
    const pool = new PoolFake();
    semearConta(pool, {
        nome: 'Dona', email: 'dona@exemplo.com', role: 'dono'
    });
    semearConta(pool, {
        nome: 'Funcionária',
        email: 'func@exemplo.com',
        role: 'funcionario'
    });
    semearConta(pool, { nome: 'Ana', email: 'ana@exemplo.com' });

    const produto = {
        id: pool.novoId('produtos'),
        nome: 'Ração Premium',
        marca: 'Dengo',
        categoria: 'Alimentação',
        para: 'caes',
        tamanho_volume: '1kg',
        preco_centavos: 8990,
        publicado: true,
        disponivel: true,
        estoque: 5,
        created_at: new Date(),
        updated_at: new Date()
    };
    pool.produtos.push(produto);

    const mock = criarMockApis(opcoesMock);
    const { base } = await iniciarApi(t, {
        pool,
        buscarJson: mock.buscarJson
    });

    return {
        base,
        pool,
        produto,
        chamadas: mock.chamadas,
        cookieDono: await login(base, 'dona@exemplo.com'),
        cookieFunc: await login(base, 'func@exemplo.com'),
        cookieAna: await login(base, 'ana@exemplo.com')
    };
}

const ENDERECO = {
    cep: '40210-000',
    rua: 'Rua das Flores',
    numero: '123',
    bairro: 'Rio Vermelho',
    cidade: 'Salvador'
};

test('conta base + km e arredondamento da distância', async () => {
    // 7,2 km: 800 + round(150 x 7,2) = 800 + 1080 = 1880.
    // Prazo: 22 min de rota + 30 de preparo = 52 -> 60 (múltiplo de
    // 15 para cima, mínimo 60).
    const mock = criarMockApis({
        distanciaMetros: 7200,
        duracaoSegundos: 22 * 60
    });
    const cotar = criarCotadorFrete({ buscarJson: mock.buscarJson });
    const cotacao = await cotar('40210000', FRETE_PADRAO);

    assert.equal(cotacao.atende, true);
    assert.equal(cotacao.frete_centavos, 1880);
    assert.equal(cotacao.distancia_km, 7.2);
    assert.equal(cotacao.prazo_min, 60);
    assert.deepEqual(cotacao.frete, {
        base_centavos: 800,
        por_km_centavos: 150,
        distancia_km: 7.2,
        valor_distancia_centavos: 1080
    });
    assert.equal(cotacao.origem, 'Shopping Barra, Salvador');

    // A URL do OSRM é loja -> CEP, em lng,lat.
    assert.match(
        mock.chamadas[1],
        /router\.project-osrm\.org\/route\/v1\/driving\/-38\.5247,-13\.0068;-38\.5,-12\.99/
    );

    // Distância exibida arredonda a 2 casas, mas o valor usa o km
    // exato: 1,234 km exibe 1,23 e cobra round(150 x 1,234) = 185.
    const mock2 = criarMockApis({
        distanciaMetros: 1234,
        duracaoSegundos: 10 * 60
    });
    const cotar2 = criarCotadorFrete({ buscarJson: mock2.buscarJson });
    const cotacao2 = await cotar2('40210000', FRETE_PADRAO);

    assert.equal(cotacao2.distancia_km, 1.23);
    assert.equal(cotacao2.frete.valor_distancia_centavos, 185);
    assert.equal(cotacao2.frete_centavos, 985);
    // 10 + 30 = 40 -> múltiplo de 15 seria 45, mas o mínimo é 60.
    assert.equal(cotacao2.prazo_min, 60);

    // Rota longa: 50 + 30 = 80 -> 90.
    const mock3 = criarMockApis({
        distanciaMetros: 20000,
        duracaoSegundos: 50 * 60
    });
    const cotar3 = criarCotadorFrete({ buscarJson: mock3.buscarJson });
    assert.equal((await cotar3('40210000', FRETE_PADRAO)).prazo_min, 90);
});

test('CEP fora de Salvador recusa pelo endereço real, oferecendo Correios', async () => {
    const mock = criarMockApis();
    const cotar = criarCotadorFrete({ buscarJson: mock.buscarJson });

    for (const cep of ['39900000', '42600000', '01001000', '48903490']) {
        const cotacao = await cotar(cep, FRETE_PADRAO);
        assert.equal(cotacao.atende, false, cep);
        assert.equal(cotacao.codigo, 'cep_fora_salvador', cep);
        assert.match(cotacao.mensagem, /Correios/, cep);
    }

    // Salvador confirmado pela consulta atende.
    assert.equal((await cotar('40210000', FRETE_PADRAO)).atende, true);
});

test('falha na BrasilAPI ou no OSRM vira 503 honesto, sem inventar frete', async (t) => {
    for (const opcoes of [
        { falhaBrasilApi: true },
        { falhaOsrm: true }
    ]) {
        const mock = criarMockApis(opcoes);
        const { base } = await iniciarApi(t, {
            buscarJson: mock.buscarJson
        });

        const resposta = await post(base, '/api/entregas/cotar', {
            cep: '40210-000'
        });

        assert.equal(resposta.status, 503, JSON.stringify(opcoes));
        const corpo = await resposta.json();
        assert.equal(corpo.atende, false);
        assert.equal(corpo.frete_centavos, undefined);
        assert.match(corpo.mensagem, /WhatsApp/);
    }
});

test('distância de rota acima de 80 km é rota indisponível', async (t) => {
    const mock = criarMockApis({ distanciaMetros: 95000 });
    const { base } = await iniciarApi(t, { buscarJson: mock.buscarJson });

    const resposta = await post(base, '/api/entregas/cotar', {
        cep: '40210-000'
    });

    assert.equal(resposta.status, 503);
    const corpo = await resposta.json();
    assert.equal(corpo.atende, false);
    assert.equal(corpo.codigo, 'cep_rota_indisponivel');
    assert.match(corpo.mensagem, /Correios|WhatsApp/);
});

test('cache evita a segunda chamada externa para o mesmo CEP', async (t) => {
    const mock = criarMockApis();
    const { base } = await iniciarApi(t, { buscarJson: mock.buscarJson });

    const primeira = await post(base, '/api/entregas/cotar', {
        cep: '40210-000'
    });
    assert.equal(primeira.status, 200);
    assert.equal(mock.chamadas.length, 2); // BrasilAPI + OSRM

    const segunda = await post(base, '/api/entregas/cotar', {
        cep: '40210-000'
    });
    assert.equal(segunda.status, 200);
    assert.equal((await segunda.json()).frete_centavos, 1880);
    assert.equal(mock.chamadas.length, 2); // veio do cache
});

test('dono edita base e por km; funcionário consulta mas recebe 403', async (t) => {
    const { base, chamadas, cookieDono, cookieFunc, cookieAna } =
        await montarLoja(t);

    // Funcionário consulta a configuração completa...
    const configFunc = await get(
        base, '/api/admin/entregas/config', cookieFunc
    );
    assert.equal(configFunc.status, 200);
    const corpoConfig = await configFunc.json();
    assert.deepEqual(corpoConfig.frete, FRETE_PADRAO);
    assert.equal(corpoConfig.whatsapp_loja, '5574981119595');
    assert.equal(corpoConfig.retirada.ativa, true);

    // ...mas não edita frete (é preço).
    const editarFunc = await patch(
        base, '/api/admin/entregas/config',
        { frete_base_centavos: 100, frete_por_km_centavos: 100 },
        cookieFunc
    );
    assert.equal(editarFunc.status, 403);

    // Cliente nem consulta a configuração da equipe.
    const configCliente = await get(
        base, '/api/admin/entregas/config', cookieAna
    );
    assert.equal(configCliente.status, 403);

    // Validação: centavos inteiros 0..100000, coordenadas no limite.
    for (const corpo of [
        { frete_base_centavos: -1 },
        { frete_base_centavos: 100001 },
        { frete_por_km_centavos: 1.5 },
        { loja_latitude: 91 },
        { loja_longitude: -181 },
        { loja_latitude: '-13.0' },
        {}
    ]) {
        const resposta = await patch(
            base, '/api/admin/entregas/config', corpo, cookieDono
        );
        assert.equal(resposta.status, 400, JSON.stringify(corpo));
    }

    // Cotação antes da edição (enche o cache de distância).
    const antes = await post(base, '/api/entregas/cotar', {
        cep: '40210-000'
    });
    assert.equal((await antes.json()).frete_centavos, 1880);
    const chamadasAntes = chamadas.length;

    // Dono edita base e por km.
    const editar = await patch(
        base, '/api/admin/entregas/config',
        { frete_base_centavos: 1000, frete_por_km_centavos: 200 },
        cookieDono
    );
    assert.equal(editar.status, 200);
    const corpoEditar = await editar.json();
    assert.equal(corpoEditar.frete.base_centavos, 1000);
    assert.equal(corpoEditar.frete.por_km_centavos, 200);
    assert.equal(corpoEditar.frete.loja_latitude, -13.0068);

    // A regra pública reflete a edição...
    const configPublica = await get(base, '/api/entregas/config');
    assert.deepEqual((await configPublica.json()).frete, {
        base_centavos: 1000,
        por_km_centavos: 200
    });

    // ...e a cotação usa o preço novo na hora, reaproveitando a
    // distância em cache: 1000 + round(200 x 7,2) = 2440.
    const depois = await post(base, '/api/entregas/cotar', {
        cep: '40210-000'
    });
    assert.equal((await depois.json()).frete_centavos, 2440);
    assert.equal(chamadas.length, chamadasAntes);

    // PATCH /retirada (endereço antigo) continua funcionando e não
    // apaga o frete editado.
    const retirada = await patch(
        base, '/api/admin/entregas/retirada',
        { orientacao: 'Retire no balcão do Shopping Barra.' },
        cookieDono
    );
    assert.equal(retirada.status, 200);
    const corpoRetirada = await retirada.json();
    assert.equal(
        corpoRetirada.retirada.orientacao,
        'Retire no balcão do Shopping Barra.'
    );
    assert.equal(corpoRetirada.frete.base_centavos, 1000);
});

test('pedido de entrega usa o frete cotado pelo servidor e grava a distância', async (t) => {
    const { base, pool, produto, cookieAna, cookieFunc } =
        await montarLoja(t);

    const resposta = await post(base, '/api/pedidos', {
        itens: [{ produto_id: produto.id, quantidade: 1 }],
        recebimento: 'entrega',
        endereco: ENDERECO,
        pagamento: 'pix_apos_confirmacao',
        // O navegador tenta mandar frete grátis: ignorado.
        frete_centavos: 0,
        distancia_entrega_km: 0
    }, cookieAna);

    assert.equal(resposta.status, 201);
    const { pedido } = await resposta.json();
    assert.equal(pedido.frete_centavos, 1880);
    assert.equal(pedido.distancia_entrega_km, 7.2);
    assert.equal(typeof pedido.distancia_entrega_km, 'number');
    assert.equal(pedido.total_centavos, 8990 + 1880);

    // No banco, NUMERIC fica como o pg devolve: string com 2 casas.
    assert.equal(pool.pedidos[0].distancia_entrega_km, '7.20');
    assert.equal(pool.pedidos[0].frete_centavos, 1880);

    // A lista da equipe também expõe a distância como número.
    const lista = await get(base, '/api/admin/pedidos', cookieFunc);
    assert.equal(lista.status, 200);
    assert.equal(
        (await lista.json()).pedidos[0].distancia_entrega_km, 7.2
    );
});

test('pedido fora de Salvador responde 422 específico, sem rota', async (t) => {
    const { base, pool, produto, chamadas, cookieAna } =
        await montarLoja(t);

    const resposta = await post(base, '/api/pedidos', {
        itens: [{ produto_id: produto.id, quantidade: 1 }],
        recebimento: 'entrega',
        endereco: { ...ENDERECO, cep: '42600-000', cidade: 'Lauro de Freitas' },
        pagamento: 'pix_apos_confirmacao'
    }, cookieAna);

    assert.equal(resposta.status, 422);
    const corpo = await resposta.json();
    assert.equal(corpo.codigo, 'cep_fora_salvador');
    assert.match(corpo.mensagem, /Correios/);
    assert.equal(pool.pedidos.length, 0);
    // Consulta o CEP (BrasilAPI), mas não calcula rota (OSRM).
    assert.equal(chamadas.length, 1);
    assert.match(chamadas[0], /brasilapi/);
});

test('pedido com cotação indisponível responde 503 e não é criado', async (t) => {
    const { base, pool, produto, cookieAna } =
        await montarLoja(t, { falhaOsrm: true });

    const resposta = await post(base, '/api/pedidos', {
        itens: [{ produto_id: produto.id, quantidade: 1 }],
        recebimento: 'entrega',
        endereco: ENDERECO,
        pagamento: 'pix_apos_confirmacao'
    }, cookieAna);

    assert.equal(resposta.status, 503);
    assert.match((await resposta.json()).mensagem, /WhatsApp/);
    assert.equal(pool.pedidos.length, 0);
});

test('banco pré-migração 006 lê a config com o frete padrão', async (t) => {
    const pool = new PoolFake();
    pool.semColunasFrete = true;
    pool.configuracaoLoja = {
        retirada_ativa: true,
        retirada_orientacao: 'Retire no balcão.',
        whatsapp_loja: '5574981119595'
    };
    const mock = criarMockApis();
    const { base } = await iniciarApi(t, {
        pool,
        buscarJson: mock.buscarJson
    });

    const config = await get(base, '/api/entregas/config');
    assert.equal(config.status, 200);
    const corpo = await config.json();
    assert.equal(corpo.retirada.orientacao, 'Retire no balcão.');
    assert.deepEqual(corpo.frete, {
        base_centavos: 800,
        por_km_centavos: 150
    });

    const cotacao = await post(base, '/api/entregas/cotar', {
        cep: '40210-000'
    });
    assert.equal(cotacao.status, 200);
    assert.equal((await cotacao.json()).frete_centavos, 1880);
});
