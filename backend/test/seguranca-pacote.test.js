// Testes do pacote de segurança (migração 015):
// - verificação de e-mail no cadastro (token hasheado, conta
//   funciona sem verificar, reenvio, resposta honesta sem envio);
// - cadastro duplicado genérico (anti-enumeração CPF/e-mail);
// - newsletter double opt-in e descadastro por token;
// - exclusão/anonimização LGPD com senha;
// - fail-closed de produção e origens por ambiente;
// - paginação/período das listas da equipe e trilha de auditoria;
// - tetos por conta (pets, pedidos pendentes, agendamentos
//   futuros) e idempotência de pedido;
// - foto do preço do serviço no agendamento (pontos);
// - Cache-Control no-store em resposta autenticada;
// - imagem de produto só https e foto com magic bytes/dimensões;
// - migração 015 e schema com as estruturas novas.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { criarApp } = require('../app');
const { PoolFake } = require('./pool-fake');
const { origensParaAmbiente } = require('../config');
const {
    validarConfiguracaoProducao
} = require('../utils/configuracao-producao');
const { validarDataUrlImagem } = require('../utils/imagem');
const {
    analisarPaginacao,
    analisarPeriodo
} = require('../utils/paginacao');

const ORIGEM = 'https://landing-pet-kappa.vercel.app';
const SENHA = 'senha-segura';
const CPF_VALIDO = '529.982.247-25';
const CPF_VALIDO_2 = '111.444.777-35';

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

async function iniciarApi(t, opcoes = {}) {
    const pool = opcoes.pool || new PoolFake();
    const servidor = criarApp({ pool, ...opcoes }).listen(0);
    t.after(() => new Promise(resolve => servidor.close(resolve)));
    const { port } = servidor.address();
    return { base: `http://127.0.0.1:${port}`, pool };
}

function requisicao(base, metodo, caminho, { corpo, cookie, headers } = {}) {
    return fetch(`${base}${caminho}`, {
        method: metodo,
        headers: {
            'Content-Type': 'application/json',
            Origin: ORIGEM,
            ...(cookie ? { Cookie: cookie } : {}),
            ...(headers || {})
        },
        body: corpo === undefined ? undefined : JSON.stringify(corpo)
    });
}

const post = (base, caminho, corpo, cookie, headers) =>
    requisicao(base, 'POST', caminho, { corpo, cookie, headers });
const patch = (base, caminho, corpo, cookie) =>
    requisicao(base, 'PATCH', caminho, { corpo, cookie });
const get = (base, caminho, cookie) =>
    requisicao(base, 'GET', caminho, { cookie });

function semearConta(pool, extras = {}) {
    const conta = {
        id: pool.novoId('clientes'),
        full_name: extras.full_name || 'Cliente Teste',
        cpf: null,
        cpf_hash: null,
        cpf_ultimos_digitos: null,
        email: 'cliente@exemplo.com',
        password_hash: bcrypt.hashSync(SENHA, 4),
        whatsapp: '71999999999',
        role: 'cliente',
        ativo: true,
        email_verificado_em: new Date(),
        anonimizado_em: null,
        ofertas_email: false,
        ofertas_whatsapp: false,
        created_at: new Date(),
        ...extras
    };
    pool.clientes.push(conta);
    return conta;
}

async function login(base, email, senha = SENHA) {
    const resposta = await post(base, '/api/auth/login', { email, senha });
    assert.equal(resposta.status, 200, `login de ${email}`);
    return resposta.headers.get('set-cookie').split(';')[0];
}

function tokenDoLink(link, parametro) {
    const casamento = link.match(
        new RegExp(`\\?${parametro}=([0-9a-f]{64})$`)
    );
    assert.ok(casamento, `link fora do formato: ${link}`);
    return casamento[1];
}

// Próximo dia útil (segunda a sábado) às 10h de Salvador, como ISO.
function proximoDiaUtil(hora = 10) {
    const agora = new Date();
    for (let dias = 1; dias < 10; dias++) {
        const candidato = new Date(agora.getTime() +
            dias * 24 * 60 * 60 * 1000);
        const diaSemana = new Intl.DateTimeFormat('en-US', {
            timeZone: 'America/Bahia', weekday: 'short'
        }).format(candidato);
        if (diaSemana !== 'Sun') {
            const data = new Intl.DateTimeFormat('en-CA', {
                timeZone: 'America/Bahia',
                year: 'numeric', month: '2-digit', day: '2-digit'
            }).format(candidato);
            return `${data}T${String(hora).padStart(2, '0')}:00:00`;
        }
    }
    throw new Error('sem dia útil');
}

// ---------- verificação de e-mail ----------

test('cadastro envia verificação, conta funciona sem verificar e ' +
    'o link verifica uma vez só', async (t) => {
    comAmbiente(t, {
        APP_URL: 'https://landing-pet-kappa.vercel.app',
        RESEND_API_KEY: 're_teste',
        EMAIL_FROM: 'Dengo de Pata <contato@exemplo.com>'
    });
    const enviados = [];
    const { base, pool } = await iniciarApi(t, {
        enviarEmailVerificacao: async (dados) => {
            enviados.push(dados);
            return true;
        }
    });

    const cadastro = await post(base, '/api/auth/register', {
        nome: 'Ana',
        cpf: CPF_VALIDO,
        email: 'ana@exemplo.com',
        whatsapp: '71999999999',
        senha: SENHA
    });
    assert.equal(cadastro.status, 201);
    const corpo = await cadastro.json();
    assert.equal(corpo.cliente.email_verificado, false);
    assert.deepEqual(corpo.verificacao_email, {
        status: 'pendente',
        enviado: true
    });
    const cookie = cadastro.headers.get('set-cookie').split(';')[0];

    // A conta já funciona sem verificar.
    const me = await get(base, '/api/auth/me', cookie);
    assert.equal(me.status, 200);
    assert.equal((await me.json()).cliente.email_verificado, false);
    assert.equal(me.headers.get('cache-control'), 'no-store');

    // Token guardado só como hash, com validade.
    assert.equal(enviados.length, 1);
    assert.equal(enviados[0].para, 'ana@exemplo.com');
    const token = tokenDoLink(enviados[0].link, 'verificar-email');
    assert.equal(pool.tokensVerificacao.length, 1);
    assert.equal(
        pool.tokensVerificacao[0].token_hash,
        crypto.createHash('sha256').update(token).digest('hex')
    );
    assert.ok(
        new Date(pool.tokensVerificacao[0].expires_at) > new Date()
    );

    // Token errado: genérico. Token certo: verifica. Repetir: 400.
    const errado = await post(base, '/api/auth/verificar-email', {
        token: 'a'.repeat(64)
    });
    assert.equal(errado.status, 400);

    const certo = await post(base, '/api/auth/verificar-email', {
        token
    });
    assert.equal(certo.status, 200);
    assert.equal((await certo.json()).email_verificado, true);

    const repetido = await post(base, '/api/auth/verificar-email', {
        token
    });
    assert.equal(repetido.status, 400);

    const meDepois = await get(base, '/api/auth/me', cookie);
    assert.equal(
        (await meDepois.json()).cliente.email_verificado, true
    );

    // Reenviar já verificado não envia nada.
    const reenvio = await post(
        base, '/api/auth/reenviar-verificacao-email', {}, cookie
    );
    assert.equal(reenvio.status, 200);
    const corpoReenvio = await reenvio.json();
    assert.equal(corpoReenvio.email_verificado, true);
    assert.equal(corpoReenvio.enviado, false);
    assert.equal(enviados.length, 1);
});

test('sem envio configurado, cadastro não finge envio e reenvio ' +
    'é honesto', async (t) => {
    comAmbiente(t, {
        APP_URL: null,
        RESEND_API_KEY: null,
        EMAIL_FROM: null
    });
    const { base } = await iniciarApi(t);

    const cadastro = await post(base, '/api/auth/register', {
        nome: 'Ana',
        cpf: CPF_VALIDO,
        email: 'ana@exemplo.com',
        whatsapp: '71999999999',
        senha: SENHA
    });
    assert.equal(cadastro.status, 201);
    const corpo = await cadastro.json();
    assert.equal(corpo.verificacao_email.enviado, false);
    assert.equal(corpo.verificacao_email.status, 'pendente');
    const cookie = cadastro.headers.get('set-cookie').split(';')[0];

    const reenvio = await post(
        base, '/api/auth/reenviar-verificacao-email', {}, cookie
    );
    assert.equal(reenvio.status, 200);
    const corpoReenvio = await reenvio.json();
    assert.equal(corpoReenvio.enviado, false);
    assert.match(corpoReenvio.mensagem, /não foi possível enviar/);

    // Reenvio exige login.
    const semLogin = await post(
        base, '/api/auth/reenviar-verificacao-email', {}
    );
    assert.equal(semLogin.status, 401);
});

test('cadastro duplicado não diz se foi CPF ou e-mail', async (t) => {
    const { base } = await iniciarApi(t, {
        enviarEmailVerificacao: async () => true
    });
    comAmbiente(t, { APP_URL: 'https://landing-pet-kappa.vercel.app' });

    const dados = {
        nome: 'Ana',
        cpf: CPF_VALIDO,
        email: 'ana@exemplo.com',
        whatsapp: '71999999999',
        senha: SENHA
    };
    assert.equal(
        (await post(base, '/api/auth/register', dados)).status, 201
    );

    const mesmoEmail = await post(base, '/api/auth/register', {
        ...dados, cpf: CPF_VALIDO_2
    });
    const mesmoCpf = await post(base, '/api/auth/register', {
        ...dados, email: 'outra@exemplo.com'
    });

    assert.equal(mesmoEmail.status, 409);
    assert.equal(mesmoCpf.status, 409);
    const corpoEmail = await mesmoEmail.json();
    const corpoCpf = await mesmoCpf.json();
    assert.equal(corpoEmail.mensagem, corpoCpf.mensagem);
    assert.equal(corpoEmail.codigo, 'cadastro_nao_concluido');
});

// ---------- newsletter double opt-in ----------

test('newsletter: pendente, confirma, descadastra e pode assinar ' +
    'de novo', async (t) => {
    comAmbiente(t, {
        APP_URL: 'https://landing-pet-kappa.vercel.app',
        RESEND_API_KEY: 're_teste',
        EMAIL_FROM: 'Dengo de Pata <contato@exemplo.com>'
    });
    const enviados = [];
    const enviadosJaInscrito = [];
    const { base, pool } = await iniciarApi(t, {
        enviarEmailNewsletter: async (dados) => {
            enviados.push(dados);
            return true;
        },
        enviarEmailNewsletterJaInscrito: async (dados) => {
            enviadosJaInscrito.push(dados);
            return true;
        }
    });

    const pedido = await post(base, '/api/newsletter', {
        nome: 'Ana',
        email: 'ana@exemplo.com',
        preferencia: 'conteudos'
    });
    assert.equal(pedido.status, 202);
    const corpoPedido = await pedido.json();
    assert.equal(corpoPedido.status, 'aguardando_confirmacao');
    assert.equal(corpoPedido.envio_disponivel, true);
    assert.equal(pool.newsletter[0].status, 'pendente');
    assert.equal(enviados.length, 1);

    const tokenConfirmacao = tokenDoLink(
        enviados[0].linkConfirmacao, 'newsletter-confirmar'
    );
    const tokenDescadastro = tokenDoLink(
        enviados[0].linkDescadastro, 'newsletter-descadastrar'
    );
    // Só hashes no banco.
    assert.notEqual(
        pool.newsletter[0].token_confirmacao_hash, tokenConfirmacao
    );

    const confirmar = await post(base, '/api/newsletter/confirmar', {
        token: tokenConfirmacao
    });
    assert.equal(confirmar.status, 200);
    assert.equal(pool.newsletter[0].status, 'confirmado');
    assert.ok(pool.newsletter[0].confirmado_em);

    // Confirmar de novo com o mesmo token: inválido.
    assert.equal(
        (await post(base, '/api/newsletter/confirmar', {
            token: tokenConfirmacao
        })).status,
        400
    );

    // Assinar já confirmado: resposta igual e um e-mail "já está
    // inscrito" com link de descadastro novo (caminho de saída
    // também para inscrição antiga). O token antigo de
    // descadastro é substituído pelo novo.
    const deNovo = await post(base, '/api/newsletter', {
        nome: 'Ana', email: 'ana@exemplo.com'
    });
    assert.equal(deNovo.status, 202);
    assert.equal(enviados.length, 1);
    assert.equal(enviadosJaInscrito.length, 1);
    assert.equal(pool.newsletter[0].status, 'confirmado');
    const tokenDescadastroNovo = tokenDoLink(
        enviadosJaInscrito[0].linkDescadastro,
        'newsletter-descadastrar'
    );

    // O token de descadastro antigo não vale mais.
    assert.equal(
        (await post(base, '/api/newsletter/descadastrar', {
            token: tokenDescadastro
        })).status,
        400
    );

    const descadastrar = await post(
        base, '/api/newsletter/descadastrar',
        { token: tokenDescadastroNovo }
    );
    assert.equal(descadastrar.status, 200);
    assert.equal(pool.newsletter[0].status, 'descadastrado');

    // Token de descadastro morre depois do uso.
    assert.equal(
        (await post(base, '/api/newsletter/descadastrar', {
            token: tokenDescadastroNovo
        })).status,
        400
    );

    // Assinar de novo volta a pendente e exige confirmar outra vez.
    const reassinar = await post(base, '/api/newsletter', {
        nome: 'Ana', email: 'ana@exemplo.com'
    });
    assert.equal(reassinar.status, 202);
    assert.equal(pool.newsletter[0].status, 'pendente');
    assert.equal(enviados.length, 2);
});

test('newsletter sem envio configurado fica pendente e avisa', async (t) => {
    comAmbiente(t, {
        APP_URL: null,
        RESEND_API_KEY: null,
        EMAIL_FROM: null
    });
    const { base, pool } = await iniciarApi(t);

    const pedido = await post(base, '/api/newsletter', {
        nome: 'Ana', email: 'ana@exemplo.com'
    });
    assert.equal(pedido.status, 202);
    const corpo = await pedido.json();
    assert.equal(corpo.envio_disponivel, false);
    assert.match(corpo.mensagem, /indisponível/);
    assert.equal(pool.newsletter[0].status, 'pendente');
    assert.equal(pool.newsletter[0].confirmado_em, null);
});

// ---------- exclusão LGPD ----------

test('excluir conta anonimiza, derruba sessão e preserva o ' +
    'histórico sem dado pessoal', async (t) => {
    const pool = new PoolFake();
    const ana = semearConta(pool, {
        full_name: 'Ana Silva',
        email: 'ana@exemplo.com',
        cpf_ultimos_digitos: '4725'
    });
    pool.pets.push({
        id: pool.novoId('pets'),
        customer_id: ana.id,
        nome: 'Thor',
        especie: 'Cachorro',
        raca: 'Golden',
        foto_url: 'data:image/png;base64,abc',
        informacoes_saude: 'alergia a frango',
        ativo: true,
        created_at: new Date()
    });
    const petId = pool.pets[0].id;
    pool.pedidos.push({
        id: pool.novoId('pedidos'),
        customer_id: ana.id,
        status: 'concluido',
        recebimento: 'entrega',
        pagamento: 'pix_apos_confirmacao',
        subtotal_centavos: 10000,
        frete_centavos: 800,
        total_centavos: 10800,
        endereco_cep: '40140000',
        endereco_rua: 'Rua das Flores',
        endereco_numero: '10',
        endereco_complemento: null,
        endereco_bairro: 'Barra',
        endereco_cidade: 'Salvador',
        observacoes: 'tocar a campainha',
        estoque_baixado: true,
        created_at: new Date(),
        updated_at: new Date()
    }, {
        id: pool.novoId('pedidos'),
        customer_id: ana.id,
        status: 'aguardando_confirmacao',
        recebimento: 'retirada',
        pagamento: 'pagar_na_retirada',
        subtotal_centavos: 5000,
        frete_centavos: 0,
        total_centavos: 5000,
        endereco_cep: null,
        endereco_rua: null,
        endereco_numero: null,
        endereco_complemento: null,
        endereco_bairro: null,
        endereco_cidade: null,
        observacoes: null,
        estoque_baixado: false,
        created_at: new Date(),
        updated_at: new Date()
    });
    pool.agendamentos.push({
        id: pool.novoId('agendamentos'),
        customer_id: ana.id,
        pet_id: petId,
        servico: 'Banho',
        data_hora: new Date(Date.now() + 24 * 60 * 60 * 1000),
        status: 'confirmado',
        observacoes: 'pet medroso',
        created_at: new Date(),
        updated_at: new Date()
    });
    pool.newsletter.push({
        id: '1', nome: 'Ana', email: 'ana@exemplo.com',
        status: 'confirmado'
    });
    pool.notificacoes.push({
        id: '1', customer_id: ana.id, tipo: 'pedido_criado',
        titulo: 'x', mensagem: 'y', lida: false,
        created_at: new Date()
    });

    const { base } = await iniciarApi(t, { pool });
    const cookie = await login(base, 'ana@exemplo.com');

    // Senha errada não exclui.
    const errada = await post(base, '/api/auth/excluir-conta', {
        senha: 'senha-errada'
    }, cookie);
    assert.equal(errada.status, 401);
    assert.equal(pool.clientes[0].full_name, 'Ana Silva');

    const excluir = await post(base, '/api/auth/excluir-conta', {
        senha: SENHA
    }, cookie);
    assert.equal(excluir.status, 200);

    const conta = pool.clientes[0];
    assert.equal(conta.full_name, 'Conta excluída');
    assert.match(conta.email, /@anonimizado\.invalid$/);
    assert.equal(conta.whatsapp, '');
    assert.equal(conta.cpf_ultimos_digitos, null);
    assert.equal(conta.ativo, false);
    assert.ok(conta.anonimizado_em);
    assert.equal(pool.sessoes.length, 0);
    assert.equal(pool.notificacoes.length, 0);
    assert.equal(pool.newsletter.length, 0);

    // Pet anonimizado e arquivado.
    assert.equal(pool.pets[0].nome, 'Pet');
    assert.equal(pool.pets[0].foto_url, null);
    assert.equal(pool.pets[0].informacoes_saude, null);
    assert.equal(pool.pets[0].ativo, false);

    // Pedido concluído fica (valor/status), sem endereço.
    const concluido = pool.pedidos[0];
    assert.equal(concluido.status, 'concluido');
    assert.equal(concluido.total_centavos, 10800);
    assert.equal(concluido.endereco_rua, null);
    assert.equal(concluido.observacoes, null);
    // Pedido aguardando é cancelado.
    assert.equal(pool.pedidos[1].status, 'cancelado');
    // Agendamento futuro cancelado, sem observações.
    assert.equal(pool.agendamentos[0].status, 'cancelado');
    assert.equal(pool.agendamentos[0].observacoes, null);

    // Sessão antiga caiu e login não volta.
    assert.equal((await get(base, '/api/auth/me', cookie)).status, 401);
    const relogin = await post(base, '/api/auth/login', {
        email: 'ana@exemplo.com', senha: SENHA
    });
    assert.equal(relogin.status, 401);

    // Trilha registra a anonimização sem dado pessoal.
    const registro = pool.auditoria.find(
        item => item.acao === 'conta_anonimizada'
    );
    assert.ok(registro);
    assert.deepEqual(registro.detalhes, {});
});

test('funcionário não exclui a própria conta por essa rota', async (t) => {
    const pool = new PoolFake();
    semearConta(pool, {
        email: 'func@exemplo.com', role: 'funcionario'
    });
    const { base } = await iniciarApi(t, { pool });
    const cookie = await login(base, 'func@exemplo.com');

    const resposta = await post(base, '/api/auth/excluir-conta', {
        senha: SENHA
    }, cookie);
    assert.equal(resposta.status, 403);
});

// ---------- fail-closed, origens, imagem, paginação ----------

test('produção recusa subir sem configuração essencial', () => {
    const base = {
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://u:s@host/banco?sslmode=require',
        CPF_HMAC_KEY: 'x'.repeat(64),
        APP_URL: 'https://landing-pet-kappa.vercel.app',
        RESEND_API_KEY: 're_x',
        EMAIL_FROM: 'Dengo <contato@exemplo.com>'
    };

    assert.deepEqual(
        validarConfiguracaoProducao(base).erros, []
    );
    assert.deepEqual(
        validarConfiguracaoProducao(base).avisos, []
    );

    // Sem CPF_HMAC_KEY: erro (CPF voltaria a texto).
    const semChave = { ...base };
    delete semChave.CPF_HMAC_KEY;
    assert.equal(validarConfiguracaoProducao(semChave).erros.length, 1);

    // Chave curta também é erro.
    assert.equal(validarConfiguracaoProducao({
        ...base, CPF_HMAC_KEY: 'curta'
    }).erros.length, 1);

    // Sem DATABASE_URL ou com sslmode=disable: erro.
    const semBanco = { ...base };
    delete semBanco.DATABASE_URL;
    assert.equal(validarConfiguracaoProducao(semBanco).erros.length, 1);
    assert.equal(validarConfiguracaoProducao({
        ...base,
        DATABASE_URL: 'postgresql://u:s@host/banco?sslmode=disable'
    }).erros.length, 1);

    // APP_URL fora de https: erro.
    assert.equal(validarConfiguracaoProducao({
        ...base, APP_URL: 'http://exemplo.com'
    }).erros.length, 1);

    // Sem Resend: aviso alto, mas não derruba a loja.
    const semEmail = { ...base };
    delete semEmail.RESEND_API_KEY;
    delete semEmail.EMAIL_FROM;
    const conferencia = validarConfiguracaoProducao(semEmail);
    assert.deepEqual(conferencia.erros, []);
    assert.equal(conferencia.avisos.length, 1);
    assert.match(conferencia.avisos[0], /ATENÇÃO/);

    // Fora de produção nada bloqueia.
    assert.deepEqual(validarConfiguracaoProducao({
        NODE_ENV: 'development'
    }), { emProducao: false, erros: [], avisos: [] });
});

test('origens: localhost só fora de produção; GitHub Pages fica', () => {
    const producao = origensParaAmbiente({
        NODE_ENV: 'production',
        APP_URL: 'https://loja.exemplo.com.br/caminho'
    });
    assert.ok(producao.includes(
        'https://landing-pet-kappa.vercel.app'
    ));
    assert.ok(producao.includes('https://lbdantas-creator.github.io'));
    assert.ok(producao.includes('https://loja.exemplo.com.br'));
    assert.ok(!producao.some(origem => origem.includes('localhost')));
    assert.ok(!producao.some(origem => origem.includes('127.0.0.1')));

    const desenvolvimento = origensParaAmbiente({
        NODE_ENV: 'development'
    });
    assert.ok(desenvolvimento.includes('http://localhost:5500'));
    assert.ok(desenvolvimento.includes('http://127.0.0.1:5500'));

    // Extra só entra se for https válida.
    const comExtra = origensParaAmbiente({
        NODE_ENV: 'production',
        ORIGENS_PERMITIDAS_EXTRA:
            'https://parceiro.exemplo.com, http://inseguro.exemplo.com'
    });
    assert.ok(comExtra.includes('https://parceiro.exemplo.com'));
    assert.ok(!comExtra.some(origem => origem.includes('inseguro')));
});

test('foto: magic bytes e dimensões são conferidos', () => {
    const png = 'data:image/png;base64,' +
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8' +
        'Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';
    assert.deepEqual(validarDataUrlImagem(png), {
        ok: true, formato: 'png', largura: 1, altura: 1, bytes: 68
    });

    const webp = 'data:image/webp;base64,' +
        'UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=';
    assert.equal(validarDataUrlImagem(webp).ok, true);
    assert.equal(validarDataUrlImagem(webp).formato, 'webp');

    // Texto qualquer em base64 não é imagem.
    assert.equal(validarDataUrlImagem(
        'data:image/jpeg;base64,' +
        Buffer.from('foto-de-teste').toString('base64')
    ).ok, false);

    // PNG declarado como JPEG é recusado.
    assert.equal(validarDataUrlImagem(
        png.replace('image/png', 'image/jpeg')
    ).ok, false);

    // Base64 com preenchimento errado é recusado.
    assert.equal(validarDataUrlImagem(
        'data:image/png;base64,QUJDRA'
    ).ok, false);

    // Dimensão absurda no cabeçalho PNG é recusada.
    const pngGrande = Buffer.from(
        png.split(',')[1], 'base64'
    );
    pngGrande.writeUInt32BE(5000, 16);
    assert.equal(validarDataUrlImagem(
        'data:image/png;base64,' + pngGrande.toString('base64')
    ).ok, false);
});

test('paginação e período: padrões, teto e erros', () => {
    assert.deepEqual(analisarPaginacao({}, { padrao: 50, maximo: 100 }), {
        pagina: 1, porPagina: 50, limite: 50, deslocamento: 0
    });
    assert.deepEqual(
        analisarPaginacao(
            { pagina: '3', por_pagina: '500' },
            { padrao: 50, maximo: 100 }
        ),
        { pagina: 3, porPagina: 100, limite: 100, deslocamento: 200 }
    );
    assert.ok(analisarPaginacao({ pagina: '0' }).erro);
    assert.ok(analisarPaginacao({ por_pagina: 'abc' }).erro);

    const periodo = analisarPeriodo({
        de: '2026-12-01', ate: '2026-12-16'
    });
    // Salvador é UTC-3: o dia começa às 03:00Z e "ate" cobre o
    // dia inteiro (fim exclusivo no dia seguinte).
    assert.equal(periodo.inicio.toISOString(), '2026-12-01T03:00:00.000Z');
    assert.equal(periodo.fim.toISOString(), '2026-12-17T03:00:00.000Z');
    assert.deepEqual(analisarPeriodo({}), { inicio: null, fim: null });
    assert.ok(analisarPeriodo({ de: '16/12/2026' }).erro);
    assert.ok(analisarPeriodo({
        de: '2026-12-16', ate: '2026-12-01'
    }).erro);
    assert.ok(analisarPeriodo({
        de: '2024-01-01', ate: '2026-12-31'
    }).erro);
});

// ---------- listas da equipe e auditoria ----------

test('listas da equipe paginam e filtram por período', async (t) => {
    const pool = new PoolFake();
    semearConta(pool, { email: 'dona@exemplo.com', role: 'dono' });
    for (let i = 1; i <= 3; i++) {
        semearConta(pool, {
            full_name: `Cliente ${i}`,
            email: `cliente${i}@exemplo.com`,
            created_at: new Date(`2026-12-0${i}T12:00:00Z`)
        });
    }
    // Conta anonimizada não aparece na lista de clientes.
    semearConta(pool, {
        full_name: 'Conta excluída',
        email: 'excluida+9@anonimizado.invalid',
        anonimizado_em: new Date()
    });

    const { base } = await iniciarApi(t, { pool });
    const cookieDona = await login(base, 'dona@exemplo.com');

    const pagina1 = await get(
        base, '/api/admin/clientes?por_pagina=2&pagina=1', cookieDona
    );
    assert.equal(pagina1.status, 200);
    assert.equal(pagina1.headers.get('cache-control'), 'no-store');
    const corpo1 = await pagina1.json();
    assert.equal(corpo1.clientes.length, 2);
    assert.deepEqual(corpo1.paginacao, {
        pagina: 1, por_pagina: 2, total: 3, total_paginas: 2
    });
    assert.equal(corpo1.clientes[0].email_verificado, true);

    const pagina2 = await get(
        base, '/api/admin/clientes?por_pagina=2&pagina=2', cookieDona
    );
    assert.equal((await pagina2.json()).clientes.length, 1);

    const periodo = await get(
        base,
        '/api/admin/clientes?de=2026-12-02&ate=2026-12-02',
        cookieDona
    );
    const corpoPeriodo = await periodo.json();
    assert.equal(corpoPeriodo.paginacao.total, 1);
    assert.equal(corpoPeriodo.clientes[0].full_name, 'Cliente 2');

    // Parâmetro inválido é 400, não despejo da tabela.
    assert.equal(
        (await get(base, '/api/admin/clientes?pagina=abc', cookieDona))
            .status,
        400
    );
    assert.equal(
        (await get(
            base, '/api/admin/pedidos?de=2026-13-01', cookieDona
        )).status,
        400
    );
    assert.equal(
        (await get(
            base,
            '/api/admin/agendamentos?data=2026-12-16&de=2026-12-01',
            cookieDona
        )).status,
        400
    );
});

test('auditoria registra ações da equipe e só o dono lê', async (t) => {
    const pool = new PoolFake();
    const dona = semearConta(pool, {
        email: 'dona@exemplo.com', role: 'dono'
    });
    semearConta(pool, {
        email: 'func@exemplo.com', role: 'funcionario'
    });
    const cliente = semearConta(pool, { email: 'ana@exemplo.com' });
    pool.produtos.push({
        id: pool.novoId('produtos'),
        nome: 'Ração',
        marca: null,
        categoria: 'Alimentos',
        para: 'caes',
        tamanho_volume: '1kg',
        descricao: null,
        preco_centavos: 10000,
        imagem_url: 'https://exemplo.com/racao.jpg',
        disponivel: true,
        estoque: 5,
        publicado: true,
        created_at: new Date(),
        updated_at: new Date()
    });
    const produtoId = pool.produtos[0].id;
    pool.pedidos.push({
        id: pool.novoId('pedidos'),
        customer_id: cliente.id,
        status: 'aguardando_confirmacao',
        recebimento: 'retirada',
        pagamento: 'pagar_na_retirada',
        subtotal_centavos: 10000,
        frete_centavos: 0,
        distancia_entrega_km: null,
        total_centavos: 10000,
        endereco_cep: null, endereco_rua: null, endereco_numero: null,
        endereco_complemento: null, endereco_bairro: null,
        endereco_cidade: null, observacoes: null,
        estoque_baixado: false,
        created_at: new Date(), updated_at: new Date()
    });
    pool.itensPedido.push({
        id: pool.novoId('itensPedido'),
        order_id: pool.pedidos[0].id,
        product_id: produtoId,
        nome: 'Ração',
        marca: null,
        tamanho_volume: '1kg',
        preco_unitario_centavos: 10000,
        quantidade: 1
    });

    const { base } = await iniciarApi(t, { pool });
    const cookieDona = await login(base, 'dona@exemplo.com');
    const cookieFunc = await login(base, 'func@exemplo.com');

    // Dono altera preço; funcionário confirma o pedido.
    const preco = await patch(base, `/api/produtos/${produtoId}`, {
        preco_centavos: 12000
    }, cookieDona);
    assert.equal(preco.status, 200);

    const confirmar = await patch(
        base, `/api/admin/pedidos/${pool.pedidos[0].id}/status`,
        { status: 'confirmado' }, cookieFunc
    );
    assert.equal(confirmar.status, 200);

    // Funcionário não lê a trilha.
    assert.equal(
        (await get(base, '/api/admin/auditoria', cookieFunc)).status,
        403
    );

    const trilha = await get(base, '/api/admin/auditoria', cookieDona);
    assert.equal(trilha.status, 200);
    const { registros, paginacao } = await trilha.json();
    assert.equal(paginacao.total, 2);

    const doPreco = registros.find(
        item => item.acao === 'produto_editado'
    );
    assert.equal(String(doPreco.ator_id), String(dona.id));
    assert.equal(doPreco.ator_papel, 'dono');
    assert.equal(doPreco.detalhes.preco_centavos_de, 10000);
    assert.equal(doPreco.detalhes.preco_centavos_para, 12000);

    const doPedido = registros.find(
        item => item.acao === 'pedido_status'
    );
    assert.equal(doPedido.ator_papel, 'funcionario');
    assert.deepEqual(doPedido.detalhes, {
        de: 'aguardando_confirmacao', para: 'confirmado'
    });

    // Filtro por ação.
    const filtrada = await get(
        base, '/api/admin/auditoria?acao=pedido_status', cookieDona
    );
    assert.equal((await filtrada.json()).paginacao.total, 1);
});

// ---------- tetos, idempotência e snapshot ----------

function semearProduto(pool, extras = {}) {
    const produto = {
        id: pool.novoId('produtos'),
        nome: 'Areia higiênica',
        marca: 'Viva Verde',
        categoria: 'Higiene',
        para: 'gatos',
        tamanho_volume: '4kg',
        descricao: null,
        preco_centavos: 6990,
        imagem_url: 'https://exemplo.com/areia.jpg',
        disponivel: true,
        estoque: 10,
        publicado: true,
        created_at: new Date(),
        updated_at: new Date(),
        ...extras
    };
    pool.produtos.push(produto);
    return produto;
}

test('pedido com chave de idempotência não duplica', async (t) => {
    const pool = new PoolFake();
    semearConta(pool, { email: 'ana@exemplo.com' });
    const produto = semearProduto(pool);
    const { base } = await iniciarApi(t, { pool });
    const cookie = await login(base, 'ana@exemplo.com');

    const corpo = {
        recebimento: 'retirada',
        pagamento: 'pagar_na_retirada',
        itens: [{ produto_id: Number(produto.id), quantidade: 1 }],
        chave_idempotencia: 'compra-ana-0001'
    };

    const primeiro = await post(base, '/api/pedidos', corpo, cookie);
    assert.equal(primeiro.status, 201);
    const pedido = (await primeiro.json()).pedido;
    assert.equal(pedido.chave_idempotencia, 'compra-ana-0001');

    // Repetição (clique duplo/rede): mesmo pedido, 200.
    const repetido = await post(base, '/api/pedidos', corpo, cookie);
    assert.equal(repetido.status, 200);
    const corpoRepetido = await repetido.json();
    assert.equal(corpoRepetido.idempotente, true);
    assert.equal(corpoRepetido.pedido.id, pedido.id);
    assert.equal(pool.pedidos.length, 1);

    // Cabeçalho Idempotency-Key também vale.
    const viaCabecalho = await post(base, '/api/pedidos', {
        recebimento: 'retirada',
        pagamento: 'pagar_na_retirada',
        itens: [{ produto_id: Number(produto.id), quantidade: 1 }]
    }, cookie, { 'Idempotency-Key': 'compra-ana-0002' });
    assert.equal(viaCabecalho.status, 201);
    assert.equal(pool.pedidos.length, 2);

    // Chave inválida é 400.
    const invalida = await post(base, '/api/pedidos', {
        ...corpo, chave_idempotencia: 'x'
    }, cookie);
    assert.equal(invalida.status, 400);
});

test('tetos por conta: pets, pedidos pendentes e agendamentos', async (t) => {
    const pool = new PoolFake();
    const ana = semearConta(pool, { email: 'ana@exemplo.com' });
    const produto = semearProduto(pool);
    const { base } = await iniciarApi(t, { pool });
    const cookie = await login(base, 'ana@exemplo.com');

    // 10 pets ativos: o 11º é recusado.
    for (let i = 0; i < 10; i++) {
        pool.pets.push({
            id: pool.novoId('pets'),
            customer_id: ana.id,
            nome: `Pet ${i}`,
            especie: 'Cachorro',
            ativo: true,
            created_at: new Date()
        });
    }
    const pet11 = await post(base, '/api/pets', {
        nome: 'Extra', especie: 'Gato'
    }, cookie);
    assert.equal(pet11.status, 409);
    assert.match((await pet11.json()).mensagem, /limite/);

    // 5 pedidos aguardando: o 6º é recusado.
    for (let i = 0; i < 5; i++) {
        pool.pedidos.push({
            id: pool.novoId('pedidos'),
            customer_id: ana.id,
            status: 'aguardando_confirmacao',
            created_at: new Date()
        });
    }
    const pedido6 = await post(base, '/api/pedidos', {
        recebimento: 'retirada',
        pagamento: 'pagar_na_retirada',
        itens: [{ produto_id: Number(produto.id), quantidade: 1 }]
    }, cookie);
    assert.equal(pedido6.status, 409);
    assert.match((await pedido6.json()).mensagem, /limite/);

    // 10 agendamentos futuros: o próximo é recusado.
    for (let i = 0; i < 10; i++) {
        pool.agendamentos.push({
            id: pool.novoId('agendamentos'),
            customer_id: ana.id,
            pet_id: pool.pets[0].id,
            servico: 'Banho',
            data_hora: new Date(Date.now() + (i + 2) * 86400000),
            status: 'confirmado',
            created_at: new Date()
        });
    }
    const agendamento = await post(base, '/api/agendamentos', {
        pet_id: Number(pool.pets[0].id),
        servico: 'Tosa',
        data_hora: proximoDiaUtil(10)
    }, cookie);
    assert.equal(agendamento.status, 409);
    assert.match((await agendamento.json()).mensagem, /limite/);
});

test('agendamento guarda foto do preço e pontos usam a foto', async (t) => {
    const pool = new PoolFake();
    semearConta(pool, { email: 'dona@exemplo.com', role: 'dono' });
    semearConta(pool, {
        email: 'func@exemplo.com', role: 'funcionario'
    });
    semearConta(pool, { email: 'ana@exemplo.com' });
    pool.servicos.push({
        id: pool.novoId('servicos'),
        nome: 'Banho',
        preco_pequeno_centavos: 4500,
        preco_medio_centavos: 6000,
        preco_grande_centavos: 7500,
        preco_fixo_centavos: null,
        ativo: true,
        ordem: 1
    });

    const { base } = await iniciarApi(t, { pool });
    const cookieAna = await login(base, 'ana@exemplo.com');
    const cookieFunc = await login(base, 'func@exemplo.com');
    const cookieDona = await login(base, 'dona@exemplo.com');

    // Pet médio (15 kg): banho de R$ 60 na foto.
    const pet = await post(base, '/api/pets', {
        nome: 'Thor', especie: 'Cachorro', peso_kg: 15
    }, cookieAna);
    assert.equal(pet.status, 201);
    const petId = (await pet.json()).pet.id;

    const agendamento = await post(base, '/api/agendamentos', {
        pet_id: Number(petId),
        servico: 'Banho',
        data_hora: proximoDiaUtil(10)
    }, cookieAna);
    assert.equal(agendamento.status, 201);
    const corpoAgendamento = (await agendamento.json()).agendamento;
    assert.equal(corpoAgendamento.valor_servico_centavos, 6000);

    // Dona sobe o preço depois: pendente e crédito continuam 60.
    const servicoId = pool.servicos[0].id;
    const subir = await patch(
        base, `/api/admin/servicos/${servicoId}`,
        { preco_medio_centavos: 9000 }, cookieDona
    );
    assert.equal(subir.status, 200);

    const pontosAntes = await get(base, '/api/pontos', cookieAna);
    assert.equal((await pontosAntes.json()).pontos.pendentes, 60);

    const agendamentoId = corpoAgendamento.id;
    for (const status of ['confirmado', 'concluido']) {
        const mudanca = await patch(
            base, `/api/admin/agendamentos/${agendamentoId}/status`,
            { status }, cookieFunc
        );
        assert.equal(mudanca.status, 200);
    }

    const pontosDepois = await get(base, '/api/pontos', cookieAna);
    assert.equal((await pontosDepois.json()).pontos.saldo, 60);
});

test('imagem de produto: http é recusado, https e caminho do ' +
    'site passam', async (t) => {
    const pool = new PoolFake();
    semearConta(pool, { email: 'dona@exemplo.com', role: 'dono' });
    const { base } = await iniciarApi(t, { pool });
    const cookie = await login(base, 'dona@exemplo.com');

    const baseProduto = {
        nome: 'Ração',
        categoria: 'Alimentos',
        preco_centavos: 10000
    };

    const http = await post(base, '/api/produtos', {
        ...baseProduto,
        imagem_url: 'http://exemplo.com/racao.jpg'
    }, cookie);
    assert.equal(http.status, 400);

    const protocoloRelativo = await post(base, '/api/produtos', {
        ...baseProduto,
        imagem_url: '//exemplo.com/racao.jpg'
    }, cookie);
    assert.equal(protocoloRelativo.status, 400);

    const https = await post(base, '/api/produtos', {
        ...baseProduto,
        imagem_url: 'https://exemplo.com/racao.jpg'
    }, cookie);
    assert.equal(https.status, 201);

    const caminho = await post(base, '/api/produtos', {
        ...baseProduto,
        nome: 'Petisco',
        imagem_url: 'img/petisco.jpg'
    }, cookie);
    assert.equal(caminho.status, 201);
});

test('migração 015 e schema trazem as estruturas do pacote', () => {
    const migracao = fs.readFileSync(path.join(
        __dirname, '..', 'db', 'migrations',
        '015-seguranca-pacote.sql'
    ), 'utf8');
    const schema = fs.readFileSync(path.join(
        __dirname, '..', 'db', 'schema.sql'
    ), 'utf8');

    for (const trecho of [
        'email_verificado_em',
        'anonimizado_em',
        'email_verification_tokens',
        'token_confirmacao_hash',
        'token_descadastro_hash',
        'audit_log',
        'chave_idempotencia',
        'orders_idempotencia_unique',
        'valor_servico_centavos'
    ]) {
        assert.ok(migracao.includes(trecho), `migração: ${trecho}`);
        assert.ok(schema.includes(trecho), `schema: ${trecho}`);
    }

    // Idempotente e sem remarcar conta nova: preenchimento só na
    // criação da coluna.
    assert.ok(migracao.includes('IF NOT EXISTS'));
    assert.ok(migracao.includes('information_schema.columns'));
});
