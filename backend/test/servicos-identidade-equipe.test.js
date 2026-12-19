// Testes do pacote 017: serviços inativáveis/excluíveis,
// identidade da loja, equipe completa (+ excluir funcionário),
// clientes/Clube reais, editar nome, CEP real e frete
// nacional Correios PAC/SEDEX via Frenet (principal) e
// Correios direto (alternativa futura). APIs externas sempre
// mockadas; nenhum teste chama rede de verdade.

process.env.CPF_HMAC_KEY =
    'chave-de-teste-cpf-hmac-com-mais-de-32-caracteres';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { criarApp } = require('../app');
const { PoolFake } = require('./pool-fake');
const {
    montarPacote,
    statusIntegracaoFrete
} = require('../utils/correios');
const { limparCep, formatarCep } = require('../utils/cep');

const ORIGEM = 'https://landing-pet-kappa.vercel.app';
const SENHA = 'senha-segura';
const CPF_VALIDO = '529.982.247-25';
const FOTO_PNG =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQ' +
    'AAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';

async function iniciarApi(t, opcoes = {}) {
    const pool = opcoes.pool || new PoolFake();
    const servidor = criarApp({ pool, ...opcoes }).listen(0);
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

const get = (base, caminho, cookie) =>
    requisicao(base, 'GET', caminho, { cookie });
const post = (base, caminho, corpo, cookie) =>
    requisicao(base, 'POST', caminho, { corpo, cookie });
const patch = (base, caminho, corpo, cookie) =>
    requisicao(base, 'PATCH', caminho, { corpo, cookie });
const put = (base, caminho, corpo, cookie) =>
    requisicao(base, 'PUT', caminho, { corpo, cookie });
const del = (base, caminho, cookie) =>
    requisicao(base, 'DELETE', caminho, { cookie });

function semearConta(pool, {
    nome, email, role = 'cliente', cpfUltimos = null
}) {
    const conta = {
        id: pool.novoId('clientes'),
        full_name: nome,
        cpf: null,
        cpf_hash: null,
        cpf_ultimos_digitos: cpfUltimos,
        email,
        password_hash: bcrypt.hashSync(SENHA, 4),
        whatsapp: '5571999999999',
        role,
        ativo: true,
        anonimizado_em: null,
        created_at: new Date('2026-01-15T12:00:00Z')
    };
    pool.clientes.push(conta);
    return conta;
}

async function login(base, email, senha = SENHA) {
    const resposta = await post(base, '/api/auth/login', {
        email, senha
    });
    assert.equal(resposta.status, 200, `login de ${email}`);
    return resposta.headers.get('set-cookie').split(';')[0];
}

function proximoDiaUtil() {
    for (let dias = 3; dias < 30; dias++) {
        const candidato = new Date(Date.now() + dias * 86400000);
        const partes = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'America/Bahia',
            year: 'numeric', month: '2-digit', day: '2-digit',
            weekday: 'short'
        }).formatToParts(candidato);
        const valor = Object.fromEntries(
            partes.map(parte => [parte.type, parte.value]));
        if (valor.weekday !== 'Sun') {
            return `${valor.year}-${valor.month}-${valor.day}` +
                'T10:00:00';
        }
    }
    throw new Error('dia útil não encontrado');
}

async function montarBase(t, opcoes = {}, logins = null) {
    const { base, pool } = await iniciarApi(t, opcoes);
    const dono = semearConta(pool, {
        nome: 'Ellen Dona', email: 'dona@exemplo.com', role: 'dono'
    });
    const funcionario = semearConta(pool, {
        nome: 'Func Antigo', email: 'func@exemplo.com',
        role: 'funcionario'
    });
    pool.veterinarios.push({
        id: pool.novoId('veterinarios'), nome: 'Vet Conta',
        especialidade: 'Clínica geral',
        valor_consulta_centavos: 12000, ativo: true, ordem: 1,
        modalidade: 'presencial', horarios: {}
    });
    const veterinario = semearConta(pool, {
        nome: 'Vet Conta', email: 'vet@exemplo.com',
        role: 'veterinario'
    });
    veterinario.veterinarian_id = pool.veterinarios[0].id;
    const cliente = semearConta(pool, {
        nome: 'Ana Cliente', email: 'ana@exemplo.com',
        cpfUltimos: '4725'
    });
    const quer = nome => !logins || logins.includes(nome);
    return {
        base, pool, dono, funcionario, veterinario, cliente,
        cookieDono: quer('dono')
            ? await login(base, 'dona@exemplo.com') : null,
        cookieFunc: quer('func')
            ? await login(base, 'func@exemplo.com') : null,
        cookieVet: quer('vet')
            ? await login(base, 'vet@exemplo.com') : null,
        cookieAna: quer('ana')
            ? await login(base, 'ana@exemplo.com') : null
    };
}

// ---------- serviços ----------

test('inativar/reativar/excluir serviço com futuros e histórico', async (t) => {
    const cenario = await montarBase(t);
    const { base, pool, cookieDono, cookieFunc, cookieVet, cookieAna } =
        cenario;

    pool.servicos.push({
        id: pool.novoId('servicos'), nome: 'Banho', ordem: 1,
        ativo: true, preco_fixo_centavos: 4500
    });
    const banho = pool.servicos[0];

    const pet = {
        id: pool.novoId('pets'), customer_id: cenario.cliente.id,
        nome: 'Thor', ativo: true, peso_kg: 8
    };
    pool.pets.push(pet);
    const futuro = {
        id: pool.novoId('agendamentos'),
        customer_id: cenario.cliente.id, pet_id: pet.id,
        servico: 'Banho', servico_id: banho.id,
        data_hora: new Date(Date.now() + 3 * 86400000),
        status: 'confirmado', valor_servico_centavos: 4500,
        veterinario_id: null, created_at: new Date()
    };
    const passado = {
        ...futuro,
        id: pool.novoId('agendamentos'),
        data_hora: new Date(Date.now() - 86400000),
        status: 'concluido'
    };
    pool.agendamentos.push(futuro, passado);

    // Permissões: só a dona altera.
    for (const cookie of [cookieFunc, cookieVet, cookieAna]) {
        const resposta = await patch(
            base, `/api/admin/servicos/${banho.id}/status`,
            { ativo: false }, cookie
        );
        assert.equal(resposta.status, 403);
        const exclusao = await del(
            base, `/api/admin/servicos/${banho.id}`, cookie
        );
        assert.equal(exclusao.status, 403);
    }

    // Lista admin traz ativo + futuros; excluir com futuro é 409.
    const lista = await (await get(
        base, '/api/admin/servicos', cookieDono
    )).json();
    assert.equal(lista.servicos[0].ativo, true);
    assert.equal(lista.servicos[0].agendamentos_futuros, 1);

    const bloqueada = await del(
        base, `/api/admin/servicos/${banho.id}`, cookieDono
    );
    assert.equal(bloqueada.status, 409);
    const corpoBloqueio = await bloqueada.json();
    assert.equal(corpoBloqueio.agendamentos_futuros, 1);
    assert.ok(corpoBloqueio.erro);

    // Inativar mantém o futuro e avisa a contagem; some do
    // público e o agendamento novo é recusado.
    const inativado = await patch(
        base, `/api/admin/servicos/${banho.id}/status`,
        { ativo: false }, cookieDono
    );
    assert.equal(inativado.status, 200);
    const corpoInativado = await inativado.json();
    assert.equal(corpoInativado.servico.ativo, false);
    assert.equal(corpoInativado.agendamentos_futuros, 1);
    assert.equal(futuro.status, 'confirmado');

    const publica = await (await get(base, '/api/servicos')).json();
    assert.equal(publica.servicos.length, 0);

    const agendar = await post(base, '/api/agendamentos', {
        pet_id: pet.id, servico: 'Banho',
        data_hora: proximoDiaUtil()
    }, cookieAna);
    assert.equal(agendar.status, 400);

    // Reativar volta.
    const reativado = await patch(
        base, `/api/admin/servicos/${banho.id}/status`,
        { ativo: true }, cookieDono
    );
    assert.equal(reativado.status, 200);
    const publica2 = await (await get(base, '/api/servicos')).json();
    assert.equal(publica2.servicos.length, 1);

    // Sem futuro ativo, exclui (lógico): some de tudo, histórico
    // intacto e nome reutilizável.
    futuro.status = 'cancelado';
    const excluido = await del(
        base, `/api/admin/servicos/${banho.id}`, cookieDono
    );
    assert.equal(excluido.status, 200);
    assert.equal((await excluido.json()).servico.excluido, true);

    const listaDepois = await (await get(
        base, '/api/admin/servicos', cookieDono
    )).json();
    assert.equal(listaDepois.servicos.length, 0);
    assert.equal(passado.servico, 'Banho');
    assert.equal(passado.valor_servico_centavos, 4500);

    const agendarExcluido = await post(base, '/api/agendamentos', {
        pet_id: pet.id, servico: 'Banho',
        data_hora: proximoDiaUtil()
    }, cookieAna);
    assert.equal(agendarExcluido.status, 400);

    const reativarExcluido = await patch(
        base, `/api/admin/servicos/${banho.id}/status`,
        { ativo: true }, cookieDono
    );
    assert.equal(reativarExcluido.status, 404);

    const novoBanho = await post(base, '/api/admin/servicos', {
        nome: 'Banho', preco_fixo_centavos: 5000
    }, cookieDono);
    assert.equal(novoBanho.status, 201);
    assert.notEqual(
        (await novoBanho.json()).servico.id, banho.id
    );

    assert.ok(pool.auditoria.some(
        item => item.acao === 'servico_excluido'
    ));
});

// ---------- identidade ----------

test('identidade da loja: leitura pública e escrita só da dona', async (t) => {
    const { base, cookieDono, cookieFunc, cookieVet, cookieAna } =
        await montarBase(t);

    const inicial = await (await get(
        base, '/api/loja/identidade'
    )).json();
    assert.equal(inicial.nome, 'Dengo de Pata');
    assert.equal(inicial.whatsapp, '5574981119595');
    assert.equal(inicial.logo_url, null);

    for (const cookie of [cookieFunc, cookieVet, cookieAna]) {
        const resposta = await put(
            base, '/api/admin/loja/identidade',
            { nome: 'Outra' }, cookie
        );
        assert.equal(resposta.status, 403);
    }

    const salva = await put(base, '/api/admin/loja/identidade', {
        nome: 'Dengo de Pata Salvador',
        whatsapp: '(74) 98888-7777',
        logo_url: FOTO_PNG
    }, cookieDono);
    assert.equal(salva.status, 200);
    const corpo = await salva.json();
    assert.equal(corpo.nome, 'Dengo de Pata Salvador');
    assert.equal(corpo.whatsapp, '5574988887777');
    assert.equal(corpo.logo_url, FOTO_PNG);

    const publica = await (await get(
        base, '/api/loja/identidade'
    )).json();
    assert.equal(publica.whatsapp, '5574988887777');

    // O WhatsApp novo vale para pedidos/config de entregas.
    const config = await (await get(
        base, '/api/entregas/config'
    )).json();
    assert.equal(config.whatsapp_loja, '5574988887777');

    const whatsappRuim = await put(
        base, '/api/admin/loja/identidade',
        { whatsapp: '123' }, cookieDono
    );
    assert.equal(whatsappRuim.status, 400);

    const logoRuim = await put(
        base, '/api/admin/loja/identidade',
        { logo_url: 'data:text/html;base64,PGI+' }, cookieDono
    );
    assert.equal(logoRuim.status, 400);

    const semLogo = await put(
        base, '/api/admin/loja/identidade',
        { logo_url: null }, cookieDono
    );
    assert.equal((await semLogo.json()).logo_url, null);
});

// ---------- equipe ----------

const DADOS_EQUIPE = {
    nome: 'Maria Equipe',
    email: 'maria@exemplo.com',
    whatsapp: '(71) 97777-6666',
    cpf: CPF_VALIDO,
    senha: 'senha-inicial',
    foto_url: FOTO_PNG,
    cargo: 'Banhista',
    data_nascimento: '1995-04-10',
    data_inicio: '2026-01-05',
    endereco: {
        cep: '40210-000', rua: 'Rua das Flores', numero: '123',
        complemento: 'Casa', bairro: 'Pituba',
        cidade: 'Salvador', uf: 'ba'
    },
    contato_emergencia: {
        nome: 'João', telefone: '(71) 96666-5555'
    },
    observacoes_internas: 'Prefere turno da manhã.'
};

test('equipe completa: criar, mascarar CPF, editar e permissões', async (t) => {
    const { base, pool, cookieDono, cookieFunc, cookieVet, cookieAna } =
        await montarBase(t);

    for (const cookie of [cookieFunc, cookieVet, cookieAna]) {
        assert.equal(
            (await get(base, '/api/admin/equipe', cookie)).status, 403
        );
        assert.equal(
            (await post(base, '/api/admin/equipe', DADOS_EQUIPE, cookie))
                .status, 403
        );
    }

    const criada = await post(
        base, '/api/admin/equipe', DADOS_EQUIPE, cookieDono
    );
    assert.equal(criada.status, 201);
    const texto = await criada.text();
    assert.ok(!texto.includes('52998224725'));
    assert.ok(!texto.includes('529.982.247-25'));
    const { funcionario } = JSON.parse(texto);
    assert.equal(funcionario.cpf_mascarado, '***.***.472-5');
    assert.equal(funcionario.whatsapp, '5571977776666');
    assert.equal(funcionario.foto_url, FOTO_PNG);
    assert.equal(funcionario.cargo, 'Banhista');
    assert.equal(funcionario.endereco.cep, '40210000');
    assert.equal(funcionario.endereco.uf, 'BA');
    assert.equal(funcionario.contato_emergencia.nome, 'João');
    assert.equal(
        funcionario.observacoes_internas, 'Prefere turno da manhã.'
    );
    assert.equal(funcionario.senha, undefined);

    // No banco, CPF só protegido.
    const gravada = pool.clientes.find(
        item => item.email === 'maria@exemplo.com'
    );
    assert.equal(gravada.cpf, null);
    assert.ok(gravada.cpf_hash);
    assert.equal(gravada.cpf_ultimos_digitos, '4725');

    // Duplicidade genérica, sem dizer se foi e-mail ou CPF.
    const duplicada = await post(base, '/api/admin/equipe', {
        ...DADOS_EQUIPE, email: 'outra@exemplo.com'
    }, cookieDono);
    assert.equal(duplicada.status, 409);
    assert.match(
        (await duplicada.json()).mensagem, /E-mail ou CPF/
    );

    // Validações.
    for (const corpo of [
        { ...DADOS_EQUIPE, email: 'x@exemplo.com', cpf: '111.111.111-11' },
        { ...DADOS_EQUIPE, email: 'x@exemplo.com', endereco: { cep: '4021' } },
        { ...DADOS_EQUIPE, email: 'x@exemplo.com', endereco: { uf: 'XX' } },
        { ...DADOS_EQUIPE, email: 'x@exemplo.com', data_nascimento: '2999-01-01' },
        { ...DADOS_EQUIPE, email: 'x@exemplo.com', foto_url: 'data:image/png;base64,AAAA' },
        { ...DADOS_EQUIPE, email: 'x@exemplo.com', whatsapp: '(20) 97777-6666' }
    ]) {
        const resposta = await post(
            base, '/api/admin/equipe', corpo, cookieDono
        );
        assert.equal(resposta.status, 400, JSON.stringify(corpo));
    }

    // Editar parcial + remover foto; funcionário antigo com
    // campos vazios aparece na lista.
    const editada = await patch(
        base, `/api/admin/equipe/${funcionario.id}`,
        { cargo: 'Tosadora', foto_url: null }, cookieDono
    );
    assert.equal(editada.status, 200);
    const corpoEditada = (await editada.json()).funcionario;
    assert.equal(corpoEditada.cargo, 'Tosadora');
    assert.equal(corpoEditada.foto_url, null);
    assert.equal(corpoEditada.cpf_mascarado, '***.***.472-5');

    const lista = await (await get(
        base, '/api/admin/equipe', cookieDono
    )).json();
    const antigo = lista.funcionarios.find(
        item => item.email === 'func@exemplo.com'
    );
    assert.equal(antigo.cargo, null);
    assert.equal(antigo.endereco.cep, null);
    assert.equal(antigo.cpf_mascarado, null);
});

test('desativar é reversível; excluir anonimiza, revoga e libera recadastro', async (t) => {
    const cenario = await montarBase(t, {}, ['dono', 'func']);
    const { base, pool, cookieDono, cookieFunc } = cenario;

    const criada = await post(
        base, '/api/admin/equipe', DADOS_EQUIPE, cookieDono
    );
    const { funcionario } = await criada.json();
    const cookieMaria = await login(base, 'maria@exemplo.com', 'senha-inicial');

    // Desativar: sai o acesso, continua na lista, reativa.
    const desativada = await patch(
        base, `/api/admin/equipe/${funcionario.id}/status`,
        { ativo: false }, cookieDono
    );
    assert.equal(desativada.status, 200);
    assert.equal(
        (await get(base, '/api/auth/me', cookieMaria)).status, 401
    );

    let lista = await (await get(
        base, '/api/admin/equipe', cookieDono
    )).json();
    assert.ok(lista.funcionarios.some(
        item => item.id === funcionario.id && !item.ativo
    ));

    await patch(
        base, `/api/admin/equipe/${funcionario.id}/status`,
        { ativo: true }, cookieDono
    );
    const cookieMaria2 = await login(base, 'maria@exemplo.com', 'senha-inicial');

    // Bloqueios: si mesma, dona, veterinário e cliente.
    assert.equal((await del(
        base, `/api/admin/equipe/${cenario.dono.id}`, cookieDono
    )).status, 403);
    assert.equal((await del(
        base, `/api/admin/equipe/${cenario.veterinario.id}`, cookieDono
    )).status, 403);
    assert.equal((await del(
        base, `/api/admin/equipe/${cenario.cliente.id}`, cookieDono
    )).status, 403);
    assert.equal((await del(
        base, `/api/admin/equipe/${funcionario.id}`, cookieFunc
    )).status, 403);

    // Histórico operacional apontando para a conta fica.
    pool.auditoria.push({
        id: pool.novoId('auditoria'),
        actor_customer_id: funcionario.id,
        acao: 'pedido_status', entidade: 'pedido',
        entidade_id: '1', detalhes: {}
    });

    const excluida = await del(
        base, `/api/admin/equipe/${funcionario.id}`, cookieDono
    );
    assert.equal(excluida.status, 200);

    lista = await (await get(
        base, '/api/admin/equipe', cookieDono
    )).json();
    assert.ok(!lista.funcionarios.some(
        item => item.id === funcionario.id
    ));
    assert.equal(
        (await get(base, '/api/auth/me', cookieMaria2)).status, 401
    );
    assert.ok([401, 429].includes((await post(
        base, '/api/auth/login', {
            email: 'maria@exemplo.com', senha: 'senha-inicial'
        }
    )).status));

    const linha = pool.clientes.find(
        item => String(item.id) === String(funcionario.id)
    );
    assert.equal(linha.full_name, 'Funcionário excluído');
    assert.ok(linha.email.endsWith('@anonimizado.invalid'));
    assert.equal(linha.whatsapp, '');
    assert.equal(linha.cpf_hash, null);
    assert.equal(linha.cpf_ultimos_digitos, null);
    assert.equal(linha.foto_url, null);
    assert.equal(linha.endereco_rua, null);
    assert.equal(linha.data_nascimento, null);
    assert.equal(linha.contato_emergencia_nome, null);
    assert.equal(linha.observacoes_internas, null);
    assert.ok(linha.anonimizado_em);
    assert.ok(pool.auditoria.some(
        item => item.acao === 'funcionario_excluido' &&
            String(item.entidade_id) === String(funcionario.id)
    ));

    // Recadastro com o mesmo e-mail/CPF: conta nova, id novo.
    const recadastrada = await post(
        base, '/api/admin/equipe', DADOS_EQUIPE, cookieDono
    );
    assert.equal(recadastrada.status, 201);
    assert.notEqual(
        (await recadastrada.json()).funcionario.id, funcionario.id
    );
});

// ---------- clientes e nome ----------

test('clientes reais: plano gratuito, pontos, pets, desde e filtros', async (t) => {
    const cenario = await montarBase(t);
    const { base, pool, cookieDono, cookieFunc } = cenario;

    pool.pets.push({
        id: pool.novoId('pets'), customer_id: cenario.cliente.id,
        nome: 'Thor', ativo: true, peso_kg: 8
    });
    pool.pontosMovimentos.push({
        id: pool.novoId('pontosMovimentos'),
        customer_id: cenario.cliente.id, pontos: 377,
        tipo: 'credito_compra', order_id: '1', appointment_id: null,
        created_at: new Date()
    });
    pool.pedidos.push({
        id: pool.novoId('pedidos'),
        customer_id: cenario.cliente.id, status: 'confirmado',
        total_centavos: 10000, created_at: new Date()
    });
    pool.agendamentos.push({
        id: pool.novoId('agendamentos'),
        customer_id: cenario.cliente.id,
        pet_id: pool.pets[0].id, servico: 'Banho',
        status: 'confirmado', valor_servico_centavos: 4500,
        data_hora: new Date(Date.now() + 86400000),
        created_at: new Date()
    });

    assert.equal(
        (await get(base, '/api/admin/clientes', cookieFunc)).status,
        403
    );

    const resposta = await get(
        base, '/api/admin/clientes', cookieDono
    );
    assert.equal(resposta.status, 200);
    const corpo = await resposta.json();
    const ana = corpo.clientes.find(
        item => item.email === 'ana@exemplo.com'
    );
    assert.equal(ana.nome, 'Ana Cliente');
    assert.equal(ana.plano, 'gratuito');
    assert.equal(ana.plano_nome, 'Gratuito');
    assert.equal(ana.situacao, 'ativo');
    assert.equal(ana.pontos_creditados, 377);
    // 100 da compra confirmada + 45 do serviço confirmado.
    assert.equal(ana.pontos_pendentes, 145);
    assert.equal(ana.total_pets, 1);
    assert.deepEqual(ana.pets_nomes, ['Thor']);
    assert.equal(ana.cpf_mascarado, '***.***.472-5');
    assert.ok(ana.cliente_desde);
    assert.equal(corpo.resumo.premium, 0);
    assert.equal(corpo.resumo.gratuitos, corpo.resumo.total);

    const premium = await (await get(
        base, '/api/admin/clientes?plano=premium', cookieDono
    )).json();
    assert.equal(premium.clientes.length, 0);

    const inativos = await (await get(
        base, '/api/admin/clientes?situacao=inativo', cookieDono
    )).json();
    assert.equal(inativos.clientes.length, 0);
});

test('editar nome: só o próprio cliente; dona e funcionário bloqueados', async (t) => {
    const cenario = await montarBase(t);
    const { base, pool, cookieDono, cookieFunc, cookieAna } = cenario;

    const alterado = await patch(base, '/api/perfil/nome', {
        nome: 'Ana Maria', sobrenome: 'Souza Lima'
    }, cookieAna);
    assert.equal(alterado.status, 200);
    const corpo = await alterado.json();
    assert.equal(corpo.cliente.nome_completo, 'Ana Maria Souza Lima');
    assert.equal(corpo.cliente.iniciais, 'AL');
    assert.equal(
        pool.clientes.find(
            item => item.email === 'ana@exemplo.com'
        ).full_name,
        'Ana Maria Souza Lima'
    );

    // Campo sensível é recusado; e-mail/CPF intactos.
    const sensivel = await patch(base, '/api/perfil/nome', {
        nome: 'Ana', email: 'novo@exemplo.com'
    }, cookieAna);
    assert.equal(sensivel.status, 400);
    assert.equal(
        pool.clientes.find(
            item => String(item.id) === String(cenario.cliente.id)
        ).email,
        'ana@exemplo.com'
    );

    assert.equal((await patch(base, '/api/perfil/nome', {
        nome: 'Ana123'
    }, cookieAna)).status, 400);
    assert.equal((await patch(base, '/api/perfil/nome', {
        nome: ''
    }, cookieAna)).status, 400);

    // Funcionário altera o próprio nome, mas não o do cliente.
    assert.equal((await patch(base, '/api/perfil/nome', {
        nome_completo: 'Func Novo Nome'
    }, cookieFunc)).status, 200);
    assert.equal((await patch(
        base, `/api/admin/clientes/${cenario.cliente.id}/nome`,
        { nome: 'Outra', sobrenome: 'Pessoa' }, cookieFunc
    )).status, 403);

    // Proprietária também NÃO altera nome de cliente: 403 e o
    // nome que a própria cliente pôs continua intacto.
    const corrigido = await patch(
        base, `/api/admin/clientes/${cenario.cliente.id}/nome`,
        { nome: 'Ana', sobrenome: 'Corrigida' }, cookieDono
    );
    assert.equal(corrigido.status, 403);
    assert.equal(
        pool.clientes.find(
            item => String(item.id) === String(cenario.cliente.id)
        ).full_name,
        'Ana Maria Souza Lima'
    );

    // Nem em conta de outro papel.
    assert.equal((await patch(
        base, `/api/admin/clientes/${cenario.funcionario.id}/nome`,
        { nome: 'X', sobrenome: 'Y' }, cookieDono
    )).status, 403);
});

// ---------- CEP real ----------

function mockApisCep({ falhaConsulta = false } = {}) {
    return async (url) => {
        if (url.includes('brasilapi.com.br')) {
            if (falhaConsulta) {
                throw new Error('consulta fora do ar (simulado)');
            }
            const cep = url.split('/').pop();
            if (cep === '40000001') {
                // Genérico/sem endereço específico.
                return {
                    cep, state: 'BA', city: 'Salvador',
                    neighborhood: '', street: '',
                    location: { coordinates: {} }
                };
            }
            if (cep === '48903490') {
                return {
                    cep, state: 'BA', city: 'Juazeiro',
                    neighborhood: 'Centro',
                    street: 'Rua Exemplo',
                    location: {
                        coordinates: {
                            latitude: '-9.4100',
                            longitude: '-40.5000'
                        }
                    }
                };
            }
            if (cep === '40210001') {
                // Salvador real, sem coordenadas: geocodifica.
                return {
                    cep, state: 'BA', city: 'Salvador',
                    neighborhood: 'Pituba',
                    street: 'Rua Exemplo',
                    location: { coordinates: {} }
                };
            }
            return {
                cep, state: 'BA', city: 'Salvador',
                neighborhood: 'Pituba', street: 'Rua Exemplo',
                location: {
                    coordinates: {
                        latitude: '-12.9900',
                        longitude: '-38.5000'
                    }
                }
            };
        }
        if (url.includes('photon.komoot.io')) {
            return {
                features: [{
                    geometry: {
                        coordinates: [-38.5000, -12.9900]
                    }
                }]
            };
        }
        return {
            code: 'Ok',
            routes: [{ distance: 7200, duration: 1200 }]
        };
    };
}

test('CEP: formato, genérico, Salvador, fora e consulta fora do ar', async (t) => {
    assert.equal(limparCep('40210-000'), '40210000');
    assert.equal(limparCep('40210000'), '40210000');
    assert.equal(limparCep('4021-000'), null);
    assert.equal(formatarCep('40210000'), '40210-000');

    const { base } = await iniciarApi(t, {
        buscarJson: mockApisCep()
    });

    const formato = await get(base, '/api/cep/4021-000');
    assert.equal(formato.status, 400);
    assert.equal((await formato.json()).codigo, 'cep_formato');

    const generico = await get(base, '/api/cep/40000-001');
    assert.equal(generico.status, 404);
    assert.equal(
        (await generico.json()).codigo, 'cep_nao_encontrado'
    );

    const salvador = await get(base, '/api/cep/40210000');
    assert.equal(salvador.status, 200);
    const corpoSalvador = await salvador.json();
    assert.equal(corpoSalvador.cep, '40210000');
    assert.equal(corpoSalvador.cep_formatado, '40210-000');
    assert.equal(corpoSalvador.cidade, 'Salvador');
    assert.equal(corpoSalvador.uf, 'BA');

    // Fora de Salvador: local recusa com código próprio.
    const local = await post(base, '/api/entregas/cotar', {
        cep: '48903-490'
    });
    assert.equal(local.status, 200);
    const corpoLocal = await local.json();
    assert.equal(corpoLocal.atende, false);
    assert.equal(corpoLocal.codigo, 'cep_fora_salvador');
    assert.match(corpoLocal.erro, /Correios/);

    // Salvador sem coordenadas geocodifica e atende.
    const semCoordenadas = await post(base, '/api/entregas/cotar', {
        cep: '40210-001'
    });
    assert.equal(semCoordenadas.status, 200);
    assert.equal((await semCoordenadas.json()).atende, true);

    const foraDoAr = await iniciarApi(t, {
        buscarJson: mockApisCep({ falhaConsulta: true })
    });
    const indisponivel = await get(
        foraDoAr.base, '/api/cep/40210000'
    );
    assert.equal(indisponivel.status, 503);
    assert.equal(
        (await indisponivel.json()).codigo,
        'cep_consulta_indisponivel'
    );
});

// ---------- frete nacional / Frenet ----------

function semearProduto(pool, extras = {}) {
    const produto = {
        id: pool.novoId('produtos'),
        nome: 'Ração teste', marca: 'Marca', categoria: 'racao',
        preco_centavos: 10000, estoque: 10, disponivel: true,
        publicado: true, foto_url: null,
        peso_g: 1000, altura_cm: 10, largura_cm: 20,
        comprimento_cm: 30,
        created_at: new Date(), ...extras
    };
    pool.produtos.push(produto);
    return produto;
}

function mockFrenet(chamadas) {
    return async (url, opcoes) => {
        chamadas.push({ url, opcoes });
        return {
            ok: true, status: 200,
            json: async () => ({
                ShippingSevicesArray: [
                    {
                        Carrier: 'Correios', ServiceCode: '04014',
                        ServiceDescription: 'Correios SEDEX',
                        ShippingPrice: '45.90', DeliveryTime: 3,
                        Error: false
                    },
                    {
                        Carrier: 'Correios', ServiceCode: '04510',
                        ServiceDescription: 'Correios PAC',
                        ShippingPrice: '25,90', DeliveryTime: 7,
                        Error: false
                    },
                    {
                        Carrier: 'Jadlog', ServiceCode: '1',
                        ServiceDescription: 'Jadlog Package',
                        ShippingPrice: '10.00', DeliveryTime: 2,
                        Error: false
                    },
                    {
                        Carrier: 'Correios', ServiceCode: '2',
                        ServiceDescription: 'Correios PAC',
                        ShippingPrice: '99.00', DeliveryTime: 9,
                        Error: true, Msg: 'erro simulado'
                    }
                ]
            })
        };
    };
}

test('Frenet: sem token é honesto; com token filtra PAC/SEDEX e fecha pedido', async (t) => {
    // Sem token: aguardando conexão, sem preço inventado.
    const semToken = await montarBase(t, {
        buscarJson: mockApisCep(),
        correiosEnv: {},
        correiosFetch: async () => {
            throw new Error('não deveria chamar');
        }
    }, ['dono', 'func', 'ana']);
    const produtoSemToken = semearProduto(semToken.pool);

    const configInicial = await (await get(
        semToken.base, '/api/admin/entregas/correios',
        semToken.cookieFunc
    )).json();
    assert.equal(configInicial.provedor_frete_nacional, 'frenet');
    assert.equal(configInicial.integracao_configurada, false);
    assert.equal(
        configInicial.status_integracao,
        'aguardando_conexao_frenet'
    );

    // Funcionário lê, mas não altera a configuração.
    assert.equal((await put(
        semToken.base, '/api/admin/entregas/correios',
        { ativo: true }, semToken.cookieFunc
    )).status, 403);

    const ativar = await put(
        semToken.base, '/api/admin/entregas/correios', {
            ativo: true, cep_origem: '40210-000',
            dias_preparo: 2, taxa_embalagem_centavos: 300
        }, semToken.cookieDono
    );
    assert.equal(ativar.status, 200);
    assert.equal((await ativar.json()).cep_origem, '40210000');

    const cotacaoSemToken = await post(
        semToken.base, '/api/entregas/correios/cotacao', {
            cep_destino: '48903-490',
            itens: [{ produto_id: produtoSemToken.id, quantidade: 1 }]
        }
    );
    assert.equal(cotacaoSemToken.status, 503);
    const corpoSemToken = await cotacaoSemToken.json();
    assert.equal(corpoSemToken.integracao_configurada, false);
    assert.equal(corpoSemToken.opcoes, undefined);

    // Com token (só por env injetada no teste): filtra só
    // Correios PAC/SEDEX, soma embalagem e preparo.
    const chamadas = [];
    const comToken = await montarBase(t, {
        buscarJson: mockApisCep(),
        correiosEnv: { FRENET_TOKEN: 'token-de-teste' },
        correiosFetch: mockFrenet(chamadas)
    }, ['dono', 'func', 'ana']);
    const produto = semearProduto(comToken.pool);
    await put(comToken.base, '/api/admin/entregas/correios', {
        ativo: true, cep_origem: '40210000',
        dias_preparo: 2, taxa_embalagem_centavos: 300
    }, comToken.cookieDono);

    const cotacao = await post(
        comToken.base, '/api/entregas/correios/cotacao', {
            cep_destino: '48903490',
            itens: [{ produto_id: produto.id, quantidade: 2 }]
        }
    );
    assert.equal(cotacao.status, 200);
    const corpoCotacao = await cotacao.json();
    assert.equal(corpoCotacao.integracao_configurada, true);
    assert.deepEqual(
        corpoCotacao.opcoes.map(opcao => opcao.servico),
        ['PAC', 'SEDEX']
    );
    assert.equal(corpoCotacao.opcoes[0].preco_centavos, 2590 + 300);
    assert.equal(corpoCotacao.opcoes[0].prazo_dias_uteis, 7 + 2);
    assert.ok(corpoCotacao.opcoes[0].data_prevista);
    assert.equal(chamadas[0].opcoes.headers.token, 'token-de-teste');
    const corpoFrenet = JSON.parse(chamadas[0].opcoes.body);
    assert.equal(corpoFrenet.SellerCEP, '40210000');
    assert.equal(corpoFrenet.RecipientCEP, '48903490');

    // Produto sem peso/medidas não cota.
    const semMedidas = semearProduto(comToken.pool, {
        nome: 'Sem medidas', peso_g: null, altura_cm: null,
        largura_cm: null, comprimento_cm: null
    });
    const cotacaoSemMedidas = await post(
        comToken.base, '/api/entregas/correios/cotacao', {
            cep_destino: '48903490',
            itens: [{ produto_id: semMedidas.id, quantidade: 1 }]
        }
    );
    assert.equal(cotacaoSemMedidas.status, 422);
    assert.equal(
        (await cotacaoSemMedidas.json()).codigo,
        'dados_envio_faltando'
    );

    // Checkout recalcula no servidor (frete do navegador
    // ignorado) e grava o snapshot do envio.
    const pedidoResposta = await post(
        comToken.base, '/api/pedidos', {
            itens: [{ produto_id: produto.id, quantidade: 1 }],
            metodo_envio: 'correios_pac',
            frete_centavos: 1,
            endereco_envio: {
                destinatario: 'Ana Cliente', cep: '48903-490',
                rua: 'Rua Exemplo', numero: '10',
                bairro: 'Centro', cidade: 'Juazeiro', uf: 'BA'
            },
            pagamento: 'pix_apos_confirmacao'
        }, comToken.cookieAna
    );
    assert.equal(pedidoResposta.status, 201);
    const { pedido } = await pedidoResposta.json();
    assert.equal(pedido.metodo_envio, 'correios_pac');
    assert.equal(pedido.frete_centavos, 2590 + 300);
    assert.equal(pedido.envio.provedor, 'frenet');
    assert.equal(pedido.envio.transportadora, 'Correios');
    assert.equal(pedido.envio.servico, 'PAC');
    assert.equal(pedido.envio.cep_origem, '40210000');
    assert.equal(pedido.endereco.cep, '48903490');
    assert.equal(pedido.status_envio, 'aguardando_postagem');

    // UF divergente do CEP bloqueia.
    const divergente = await post(
        comToken.base, '/api/pedidos', {
            itens: [{ produto_id: produto.id, quantidade: 1 }],
            metodo_envio: 'correios_sedex',
            endereco_envio: {
                destinatario: 'Ana Cliente', cep: '48903490',
                rua: 'Rua Exemplo', numero: '10',
                bairro: 'Centro', cidade: 'Juazeiro', uf: 'SP'
            },
            pagamento: 'pix_apos_confirmacao'
        }, comToken.cookieAna
    );
    assert.equal(divergente.status, 422);
    assert.equal(
        (await divergente.json()).codigo,
        'cep_endereco_divergente'
    );

    // Rastreio: equipe informa, cliente lê no próprio pedido.
    assert.equal((await patch(
        comToken.base, `/api/admin/pedidos/${pedido.id}/rastreio`,
        { codigo_rastreio: 'AA123456789BR' }, comToken.cookieAna
    )).status, 403);
    const rastreio = await patch(
        comToken.base, `/api/admin/pedidos/${pedido.id}/rastreio`,
        {
            codigo_rastreio: 'aa123456789br',
            status_envio: 'postado'
        }, comToken.cookieFunc
    );
    assert.equal(rastreio.status, 200);
    const meusPedidos = await (await get(
        comToken.base, '/api/pedidos', comToken.cookieAna
    )).json();
    const meu = meusPedidos.pedidos.find(
        item => String(item.id) === String(pedido.id)
    );
    assert.equal(meu.codigo_rastreio, 'AA123456789BR');
    assert.equal(meu.status_envio, 'postado');
});

test('pacote conservador e limites; Correios direto sem credencial', async (t) => {
    const pacote = montarPacote([{
        quantidade: 2,
        produto: {
            nome: 'X', peso_g: 500, altura_cm: 10,
            largura_cm: 20, comprimento_cm: 30
        }
    }]);
    assert.equal(pacote.erro, undefined);
    assert.equal(pacote.pacote.peso_g, 1000);
    assert.equal(pacote.pacote.comprimento_cm, 30);
    assert.equal(pacote.pacote.altura_cm, 20);

    const pesado = montarPacote([{
        quantidade: 1,
        produto: {
            nome: 'Y', peso_g: 31000, altura_cm: 10,
            largura_cm: 20, comprimento_cm: 30
        }
    }]);
    assert.equal(pesado.erro, 'pacote_fora_dos_limites');

    const status = statusIntegracaoFrete(
        { provedor_frete_nacional: 'correios_direto', cep_origem: '40210000' },
        {}
    );
    assert.equal(status.integracao_configurada, false);
    assert.equal(
        status.status_integracao,
        'aguardando_contrato_credenciais'
    );

    // Direto com credenciais mockadas: token em cache.
    let chamadasToken = 0;
    const fetchDireto = async (url) => {
        if (url.includes('/token/')) {
            chamadasToken++;
            return {
                ok: true, status: 200,
                json: async () => ({
                    token: 'token-direto',
                    expiraEm: new Date(
                        Date.now() + 3600000
                    ).toISOString()
                })
            };
        }
        if (url.includes('/preco/')) {
            return {
                ok: true, status: 200,
                json: async () => [
                    { coProduto: '38202', pcFinal: '30,00' },
                    { coProduto: '38210', pcFinal: '50,00' }
                ]
            };
        }
        return {
            ok: true, status: 200,
            json: async () => [
                { coProduto: '38202', prazoEntrega: 8 },
                { coProduto: '38210', prazoEntrega: 4 }
            ]
        };
    };
    const direto = await montarBase(t, {
        buscarJson: mockApisCep(),
        correiosEnv: {
            CORREIOS_USUARIO: 'usuario-teste',
            CORREIOS_CODIGO_ACESSO: 'codigo-teste',
            CORREIOS_CARTAO_POSTAGEM: 'cartao-teste',
            CORREIOS_CONTRATO: 'contrato-teste',
            CORREIOS_DR: '12'
        },
        correiosFetch: fetchDireto
    }, ['dono']);
    const produto = semearProduto(direto.pool);
    await put(direto.base, '/api/admin/entregas/correios', {
        ativo: true, cep_origem: '40210000',
        provedor_frete_nacional: 'correios_direto'
    }, direto.cookieDono);

    for (let vez = 0; vez < 2; vez++) {
        const cotacao = await post(
            direto.base, '/api/entregas/correios/cotacao', {
                cep_destino: '48903490',
                itens: [{ produto_id: produto.id, quantidade: 1 }]
            }
        );
        assert.equal(cotacao.status, 200);
        const corpo = await cotacao.json();
        assert.equal(corpo.opcoes[0].provedor, 'correios_direto');
        assert.equal(corpo.opcoes[0].preco_centavos, 3000);
    }
    assert.equal(chamadasToken, 1);
});
