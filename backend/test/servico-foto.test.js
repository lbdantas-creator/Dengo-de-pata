// Testes da foto do serviço (imagem_url, migração 010):
// - o dono cria/edita com URL https:// ou data URL de imagem
//   (JPEG/PNG/WebP em base64, mesmo padrão da foto do pet) e a foto
//   volta na vitrine pública e na lista da equipe;
// - PATCH sem imagem_url mantém a foto; null explícito remove;
// - http://, javascript:, data:text, data:image/gif, foto gigante e
//   tipos errados são recusados com 400;
// - funcionário recebe 403 e deslogado, 401, como no resto do
//   cadastro de serviço (só o dono);
// - o teto de JSON maior vale só para /api/admin/servicos (e
//   /api/pets): o resto da API continua em 10kb (413).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { criarApp } = require('../app');
const { PoolFake } = require('./pool-fake');

const ORIGEM = 'https://landing-pet-kappa.vercel.app';
const SENHA = 'senha-segura';

// Data URL válida e maior que 10kb, para provar a exceção de tamanho
// do JSON nas rotas admin de serviços. É um JPEG de verdade
// (segmentos de comentário + SOF 1x1): desde a migração 015 os
// magic bytes e as dimensões são conferidos.
function jpegGrandeDataUrl() {
    const partes = [Buffer.from([0xff, 0xd8])];
    for (let i = 0; i < 4; i++) {
        const segmento = Buffer.alloc(2 + 2 + 8000);
        segmento[0] = 0xff;
        segmento[1] = 0xfe;
        segmento.writeUInt16BE(8002, 2);
        segmento.fill(0x61, 4);
        partes.push(segmento);
    }
    partes.push(Buffer.from([
        0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x01, 0x00, 0x01,
        0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11,
        0x01, 0xff, 0xd9
    ]));
    return 'data:image/jpeg;base64,' +
        Buffer.concat(partes).toString('base64');
}
const FOTO_DATA_URL = jpegGrandeDataUrl();
const FOTO_HTTPS = 'https://exemplo.com/fotos/banho.jpg';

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
    // Serviço do seed, sem foto: imagem_url nasce null.
    pool.servicos.push({
        id: pool.novoId('servicos'),
        nome: 'Banho', ordem: 1, ativo: true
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
        base, pool,
        cookieDono: await login(base, 'dona@exemplo.com'),
        cookieFuncionaria: await login(base, 'funcionaria@exemplo.com')
    };
}

test('dono cria serviço com foto https e ela volta na vitrine',
    async (t) => {
        const { base, cookieDono } = await montar(t);

        const resposta = await post(base, '/api/admin/servicos', {
            nome: 'Banho com foto',
            preco_fixo_centavos: 5000,
            imagem_url: FOTO_HTTPS
        }, cookieDono);
        assert.equal(resposta.status, 201);
        const servico = (await resposta.json()).servico;
        assert.equal(servico.imagem_url, FOTO_HTTPS);

        const vitrine = await (await get(base, '/api/servicos')).json();
        const daVitrine = vitrine.servicos
            .find(item => item.nome === 'Banho com foto');
        assert.equal(daVitrine.imagem_url, FOTO_HTTPS);

        // Serviço do seed, sem foto: null, sem foto fictícia.
        const banho = vitrine.servicos
            .find(item => item.nome === 'Banho');
        assert.equal(banho.imagem_url, null);

        const equipe = await (await get(
            base, '/api/admin/servicos', cookieDono)).json();
        assert.equal(
            equipe.servicos.find(item => item.id === servico.id)
                .imagem_url,
            FOTO_HTTPS
        );
    });

test('dono cria com data URL válida maior que 10kb', async (t) => {
    const { base, cookieDono } = await montar(t);
    assert.ok(FOTO_DATA_URL.length > 10 * 1024);

    const resposta = await post(base, '/api/admin/servicos', {
        nome: 'Tosa com foto enviada',
        preco_fixo_centavos: 6000,
        imagem_url: FOTO_DATA_URL
    }, cookieDono);
    assert.equal(resposta.status, 201);
    assert.equal(
        (await resposta.json()).servico.imagem_url, FOTO_DATA_URL);

    const vitrine = await (await get(base, '/api/servicos')).json();
    assert.equal(
        vitrine.servicos
            .find(item => item.nome === 'Tosa com foto enviada')
            .imagem_url,
        FOTO_DATA_URL
    );
});

test('PATCH ausente mantém a foto e null explícito remove',
    async (t) => {
        const { base, cookieDono } = await montar(t);

        const criado = await (await post(base, '/api/admin/servicos', {
            nome: 'Creche com foto',
            preco_fixo_centavos: 7000,
            imagem_url: FOTO_HTTPS
        }, cookieDono)).json();
        const id = criado.servico.id;

        // Editar outro campo sem mandar imagem_url mantém a foto.
        const editado = await patch(base, `/api/admin/servicos/${id}`, {
            descricao: 'Creche o dia todo.'
        }, cookieDono);
        assert.equal(editado.status, 200);
        assert.equal(
            (await editado.json()).servico.imagem_url, FOTO_HTTPS);

        // Trocar a foto por data URL também vale.
        const trocado = await patch(base, `/api/admin/servicos/${id}`, {
            imagem_url: FOTO_DATA_URL
        }, cookieDono);
        assert.equal(trocado.status, 200);
        assert.equal(
            (await trocado.json()).servico.imagem_url, FOTO_DATA_URL);

        // null explícito remove.
        const removido = await patch(base, `/api/admin/servicos/${id}`, {
            imagem_url: null
        }, cookieDono);
        assert.equal(removido.status, 200);
        assert.equal((await removido.json()).servico.imagem_url, null);

        const vitrine = await (await get(base, '/api/servicos')).json();
        assert.equal(
            vitrine.servicos
                .find(item => item.nome === 'Creche com foto')
                .imagem_url,
            null
        );
    });

test('foto inválida é recusada com 400', async (t) => {
    const { base, cookieDono } = await montar(t);

    const invalidas = [
        'http://exemplo.com/foto.jpg',
        'javascript:alert(1)',
        'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
        'data:image/gif;base64,R0lGODlhAQABAAAAACw=',
        'data:image/jpeg;base64,',
        'https://',
        'https://usuario:senha@exemplo.com/foto.jpg',
        'https://exemplo.com/foto com espaco.jpg',
        '/fotos/banho.jpg',
        123,
        { url: FOTO_HTTPS },
        // Gigante: acima do teto de ~400 mil caracteres (mas abaixo
        // do teto de JSON da rota, para a recusa ser o 400 da
        // validação, não o 413 do parser).
        'data:image/png;base64,' + 'QUJD'.repeat(125000)
    ];

    for (const [indice, imagem_url] of invalidas.entries()) {
        const resposta = await post(base, '/api/admin/servicos', {
            nome: `Serviço inválido ${indice}`,
            preco_fixo_centavos: 5000,
            imagem_url
        }, cookieDono);
        assert.equal(resposta.status, 400, String(imagem_url).slice(0, 60));
        const corpo = await resposta.json();
        assert.match(corpo.mensagem, /foto do serviço/i);
    }

    // No PATCH também, e a foto anterior fica intacta.
    const criado = await (await post(base, '/api/admin/servicos', {
        nome: 'Serviço com foto boa',
        preco_fixo_centavos: 5000,
        imagem_url: FOTO_HTTPS
    }, cookieDono)).json();
    const resposta = await patch(
        base, `/api/admin/servicos/${criado.servico.id}`,
        { imagem_url: 'http://exemplo.com/foto.jpg' }, cookieDono);
    assert.equal(resposta.status, 400);

    const vitrine = await (await get(base, '/api/servicos')).json();
    assert.equal(
        vitrine.servicos
            .find(item => item.nome === 'Serviço com foto boa')
            .imagem_url,
        FOTO_HTTPS
    );
});

test('funcionário recebe 403 e deslogado 401 na foto do serviço',
    async (t) => {
        const { base, pool, cookieFuncionaria } = await montar(t);
        const idBanho = pool.servicos[0].id;

        const postFuncionaria = await post(base, '/api/admin/servicos', {
            nome: 'Serviço da funcionária',
            imagem_url: FOTO_HTTPS
        }, cookieFuncionaria);
        assert.equal(postFuncionaria.status, 403);

        const patchFuncionaria = await patch(
            base, `/api/admin/servicos/${idBanho}`,
            { imagem_url: FOTO_HTTPS }, cookieFuncionaria);
        assert.equal(patchFuncionaria.status, 403);

        const postDeslogado = await post(base, '/api/admin/servicos', {
            nome: 'Serviço sem login',
            imagem_url: FOTO_HTTPS
        });
        assert.equal(postDeslogado.status, 401);

        const patchDeslogado = await patch(
            base, `/api/admin/servicos/${idBanho}`,
            { imagem_url: FOTO_HTTPS });
        assert.equal(patchDeslogado.status, 401);
    });

test('teto de JSON maior não abre o resto da API', async (t) => {
    const { base, cookieDono } = await montar(t);

    // Corpo acima de 10kb fora das rotas com foto: 413.
    const resposta = await post(base, '/api/newsletter', {
        email: `${'a'.repeat(20000)}@exemplo.com`
    });
    assert.equal(resposta.status, 413);

    // E a rota pública de serviços não ganha o teto maior.
    const publica = await post(base, '/api/servicos', {
        nome: 'x'.repeat(20000)
    }, cookieDono);
    assert.equal(publica.status, 413);
});
