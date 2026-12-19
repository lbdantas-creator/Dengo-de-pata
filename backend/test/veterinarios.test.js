// Testes dos veterinários: cadastro pela dona e escolha do cliente
// ao agendar a Consulta veterinária, com o mesmo banco falso das
// fases anteriores (ids como string, como no pg de verdade).
//
// Regras centrais exercitadas aqui:
// - a vitrine pública mostra só veterinários ativos, ordenados por
//   ordem e nome; a equipe vê todos, inclusive os inativos;
// - só a dona cadastra/edita/desativa: funcionário recebe 403 e
//   quem não está logado, 401. DELETE desativa (preserva o
//   histórico) e o PATCH reativa;
// - havendo veterinário ativo, consulta sem escolha responde 400
//   pedindo para escolher; veterinário inexistente, 404; inativo,
//   409. Sem nenhum veterinário ativo, a consulta agenda sem
//   veterinário, como antes;
// - o agendamento guarda o veterinário e uma foto do valor dele:
//   mudar o valor no cadastro depois não altera consulta marcada;
// - nos outros serviços, veterinario_id enviado é ignorado.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const bcrypt = require('bcryptjs');
const { criarApp } = require('../app');
const { PoolFake } = require('./pool-fake');

const ORIGEM = 'https://landing-pet-kappa.vercel.app';
const SENHA = 'senha-segura';

async function iniciarApi(t, pool = new PoolFake()) {
    const servidor = criarApp({ pool }).listen(0);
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
const del = (base, caminho, cookie) =>
    requisicao(base, 'DELETE', caminho, { cookie });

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

// Próximo dia útil (segunda a sábado), pelo menos daqui a 3 dias, na
// hora de Salvador pedida (Salvador é UTC-3 o ano todo).
function proximoDiaUtil(horaSalvador = 10) {
    const agora = new Date();

    for (let dias = 3; dias < 30; dias++) {
        const candidato = new Date(agora.getTime() + dias * 86400000);
        const partes = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'America/Bahia',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            weekday: 'short'
        }).formatToParts(candidato);
        const valor = Object.fromEntries(
            partes.map(parte => [parte.type, parte.value])
        );

        if (valor.weekday !== 'Sun') {
            const data = `${valor.year}-${valor.month}-${valor.day}`;
            return `${data}T${String(horaSalvador).padStart(2, '0')}:00:00`;
        }
    }

    throw new Error('dia útil não encontrado');
}

async function montar(t) {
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
    const { base } = await iniciarApi(t, pool);

    const cookieAna = await login(base, 'ana@exemplo.com');
    const petResposta = await post(base, '/api/pets', {
        nome: 'Thor',
        especie: 'Cachorro',
        raca: 'Vira-lata',
        sexo: 'Macho',
        peso_kg: 12.5
    }, cookieAna);
    assert.equal(petResposta.status, 201);
    const pet = (await petResposta.json()).pet;

    return {
        base,
        pool,
        pet,
        cookieDono: await login(base, 'dona@exemplo.com'),
        cookieFunc: await login(base, 'func@exemplo.com'),
        cookieAna
    };
}

async function criarVeterinario(base, cookieDono, dados = {}) {
    const resposta = await post(base, '/api/admin/veterinarios', {
        nome: 'Dra. Marina Souza',
        especialidade: 'Clínica geral',
        valor_consulta_centavos: 15000,
        ...dados
    }, cookieDono);

    assert.equal(resposta.status, 201);
    return (await resposta.json()).veterinario;
}

function agendar(base, cookie, pet, dados = {}) {
    return post(base, '/api/agendamentos', {
        pet_id: pet.id,
        servico: 'Consulta veterinária',
        data_hora: proximoDiaUtil(10),
        ...dados
    }, cookie);
}

test('dona cadastra, edita, desativa e reativa veterinário', async (t) => {
    const { base, cookieDono, cookieFunc } = await montar(t);

    const marina = await criarVeterinario(base, cookieDono, { ordem: 2 });
    // Id volta como string, como o bigint do pg de verdade.
    assert.equal(typeof marina.id, 'string');
    assert.deepEqual(marina, {
        id: marina.id,
        nome: 'Dra. Marina Souza',
        especialidade: 'Clínica geral',
        valor_consulta_centavos: 15000,
        ativo: true,
        ordem: 2,
        // Sem modalidade/grade informadas: presencial e grade
        // padrão ({} = segunda a sábado, 08:00-17:00).
        modalidade: 'presencial',
        horarios: {},
        // Migração 016: cadastro sem whatsapp/crmv/link e ainda
        // sem acesso, na visão da dona.
        crmv: null,
        whatsapp: null,
        link_teleconsulta_padrao: null,
        acesso: null
    });

    const carlos = await criarVeterinario(base, cookieDono, {
        nome: 'Dr. Carlos Lima',
        especialidade: 'Dermatologia',
        valor_consulta_centavos: 18000,
        ordem: 1
    });
    await criarVeterinario(base, cookieDono, {
        nome: 'Dra. Beatriz Reis',
        especialidade: 'Cardiologia',
        valor_consulta_centavos: 22000,
        ordem: 1
    });

    // Vitrine pública (sem login): só ativos, por ordem e nome.
    const publica = await get(base, '/api/veterinarios');
    assert.equal(publica.status, 200);
    assert.deepEqual(
        (await publica.json()).veterinarios.map(v => v.nome),
        ['Dr. Carlos Lima', 'Dra. Beatriz Reis', 'Dra. Marina Souza']
    );

    // Editar valor e especialidade.
    const edicao = await patch(
        base, `/api/admin/veterinarios/${marina.id}`,
        { valor_consulta_centavos: 16000, especialidade: 'Cirurgia' },
        cookieDono
    );
    assert.equal(edicao.status, 200);
    const editada = (await edicao.json()).veterinario;
    assert.equal(editada.valor_consulta_centavos, 16000);
    assert.equal(editada.especialidade, 'Cirurgia');
    assert.equal(editada.nome, 'Dra. Marina Souza');

    // DELETE desativa, não apaga: sai da vitrine, fica na lista da
    // equipe (dono e funcionário veem todos).
    const desativacao = await del(
        base, `/api/admin/veterinarios/${carlos.id}`, cookieDono
    );
    assert.equal(desativacao.status, 200);
    assert.equal((await desativacao.json()).veterinario.ativo, false);

    const publicaDepois = await get(base, '/api/veterinarios');
    assert.deepEqual(
        (await publicaDepois.json()).veterinarios.map(v => v.nome),
        ['Dra. Beatriz Reis', 'Dra. Marina Souza']
    );

    const equipe = await get(
        base, '/api/admin/veterinarios', cookieFunc
    );
    assert.equal(equipe.status, 200);
    const todos = (await equipe.json()).veterinarios;
    assert.equal(todos.length, 3);
    assert.equal(
        todos.find(v => String(v.id) === String(carlos.id)).ativo,
        false
    );

    // Repetir o DELETE em quem já está inativo responde 200.
    const deNovo = await del(
        base, `/api/admin/veterinarios/${carlos.id}`, cookieDono
    );
    assert.equal(deNovo.status, 200);

    // PATCH reativa.
    const reativacao = await patch(
        base, `/api/admin/veterinarios/${carlos.id}`,
        { ativo: true }, cookieDono
    );
    assert.equal(reativacao.status, 200);
    assert.equal((await reativacao.json()).veterinario.ativo, true);
});

test('funcionário recebe 403 e deslogado 401 ao mexer em veterinário', async (t) => {
    const { base, cookieDono, cookieFunc, cookieAna } =
        await montar(t);
    const marina = await criarVeterinario(base, cookieDono);
    const dados = {
        nome: 'Dr. Novo',
        especialidade: 'Clínica geral',
        valor_consulta_centavos: 10000
    };

    assert.equal(
        (await post(base, '/api/admin/veterinarios', dados, cookieFunc))
            .status,
        403
    );
    assert.equal(
        (await patch(
            base, `/api/admin/veterinarios/${marina.id}`,
            { valor_consulta_centavos: 1 }, cookieFunc
        )).status,
        403
    );
    assert.equal(
        (await del(base, `/api/admin/veterinarios/${marina.id}`, cookieFunc))
            .status,
        403
    );

    assert.equal(
        (await post(base, '/api/admin/veterinarios', dados)).status,
        401
    );
    assert.equal(
        (await patch(
            base, `/api/admin/veterinarios/${marina.id}`,
            { valor_consulta_centavos: 1 }
        )).status,
        401
    );
    assert.equal(
        (await del(base, `/api/admin/veterinarios/${marina.id}`)).status,
        401
    );
    assert.equal(
        (await get(base, '/api/admin/veterinarios')).status,
        401
    );

    // Cliente não vê a lista da equipe, mas vê a vitrine pública.
    assert.equal(
        (await get(base, '/api/admin/veterinarios', cookieAna)).status,
        403
    );
    assert.equal((await get(base, '/api/veterinarios')).status, 200);
});

test('validação do cadastro de veterinário', async (t) => {
    const { base, cookieDono } = await montar(t);
    const valido = {
        nome: 'Dra. Marina Souza',
        especialidade: 'Clínica geral',
        valor_consulta_centavos: 15000
    };

    for (const corpo of [
        { ...valido, nome: '' },
        { ...valido, nome: undefined },
        { ...valido, especialidade: '   ' },
        { ...valido, especialidade: undefined },
        { ...valido, valor_consulta_centavos: 0 },
        { ...valido, valor_consulta_centavos: -15000 },
        { ...valido, valor_consulta_centavos: 150.5 },
        { ...valido, valor_consulta_centavos: '15000' },
        { ...valido, valor_consulta_centavos: undefined },
        { ...valido, ativo: 'sim' },
        { ...valido, ordem: -1 }
    ]) {
        const resposta = await post(
            base, '/api/admin/veterinarios', corpo, cookieDono
        );
        assert.equal(
            resposta.status, 400, JSON.stringify(corpo)
        );
    }

    const marina = await criarVeterinario(base, cookieDono);

    const edicaoInvalida = await patch(
        base, `/api/admin/veterinarios/${marina.id}`,
        { valor_consulta_centavos: 0 }, cookieDono
    );
    assert.equal(edicaoInvalida.status, 400);

    const edicaoVazia = await patch(
        base, `/api/admin/veterinarios/${marina.id}`, {}, cookieDono
    );
    assert.equal(edicaoVazia.status, 400);

    assert.equal(
        (await patch(
            base, '/api/admin/veterinarios/9999',
            { nome: 'Ninguém' }, cookieDono
        )).status,
        404
    );
    assert.equal(
        (await del(base, '/api/admin/veterinarios/9999', cookieDono))
            .status,
        404
    );
});

test('consulta com veterinário grava id e foto do valor', async (t) => {
    const { base, pool, pet, cookieDono, cookieFunc, cookieAna } =
        await montar(t);
    const marina = await criarVeterinario(base, cookieDono);

    const resposta = await agendar(base, cookieAna, pet, {
        veterinario_id: marina.id
    });
    assert.equal(resposta.status, 201);
    const agendamento = (await resposta.json()).agendamento;
    assert.equal(String(agendamento.veterinario_id), String(marina.id));
    assert.equal(agendamento.veterinario_nome, 'Dra. Marina Souza');
    assert.equal(agendamento.valor_consulta_centavos, 15000);
    assert.equal(
        String(pool.agendamentos[0].veterinario_id), String(marina.id)
    );
    assert.equal(pool.agendamentos[0].valor_consulta_centavos, 15000);

    // A dona muda o valor depois: a consulta marcada não muda.
    const edicao = await patch(
        base, `/api/admin/veterinarios/${marina.id}`,
        { valor_consulta_centavos: 20000 }, cookieDono
    );
    assert.equal(edicao.status, 200);

    // Meus agendamentos trazem veterinário e valor da época.
    const meus = await get(base, '/api/agendamentos', cookieAna);
    assert.equal(meus.status, 200);
    const meu = (await meus.json()).agendamentos[0];
    assert.equal(String(meu.veterinario_id), String(marina.id));
    assert.equal(meu.veterinario_nome, 'Dra. Marina Souza');
    assert.equal(meu.valor_consulta_centavos, 15000);

    // A agenda da Central também.
    const agenda = await get(
        base, '/api/admin/agendamentos', cookieFunc
    );
    assert.equal(agenda.status, 200);
    const daAgenda = (await agenda.json()).agendamentos[0];
    assert.equal(String(daAgenda.veterinario_id), String(marina.id));
    assert.equal(daAgenda.veterinario_nome, 'Dra. Marina Souza');
    assert.equal(daAgenda.valor_consulta_centavos, 15000);
});

test('consulta sem escolha, com veterinário ativo, pede para escolher', async (t) => {
    const { base, pet, cookieDono, cookieAna } = await montar(t);
    await criarVeterinario(base, cookieDono);

    for (const dados of [{}, { veterinario_id: null }]) {
        const resposta = await agendar(base, cookieAna, pet, dados);
        assert.equal(resposta.status, 400);
        assert.match(
            (await resposta.json()).mensagem,
            /Escolha o veterinário/
        );
    }
});

test('veterinário inativo, inexistente ou inválido é recusado', async (t) => {
    const { base, pet, cookieDono, cookieAna } = await montar(t);
    const marina = await criarVeterinario(base, cookieDono);
    await del(base, `/api/admin/veterinarios/${marina.id}`, cookieDono);
    await criarVeterinario(base, cookieDono, {
        nome: 'Dr. Carlos Lima',
        especialidade: 'Dermatologia',
        valor_consulta_centavos: 18000
    });

    const inativo = await agendar(base, cookieAna, pet, {
        veterinario_id: marina.id
    });
    assert.equal(inativo.status, 409);
    assert.match(
        (await inativo.json()).mensagem, /Escolha outro veterinário/
    );

    const inexistente = await agendar(base, cookieAna, pet, {
        data_hora: proximoDiaUtil(11),
        veterinario_id: 9999
    });
    assert.equal(inexistente.status, 404);

    const invalido = await agendar(base, cookieAna, pet, {
        data_hora: proximoDiaUtil(14),
        veterinario_id: 'marina'
    });
    assert.equal(invalido.status, 400);
});

test('sem veterinário ativo, a consulta agenda sem veterinário', async (t) => {
    const { base, pet, cookieDono, cookieAna } = await montar(t);

    // Nenhum cadastrado ainda: não trava a loja.
    const semNenhum = await agendar(base, cookieAna, pet);
    assert.equal(semNenhum.status, 201);
    const primeiro = (await semNenhum.json()).agendamento;
    assert.equal(primeiro.veterinario_id, null);
    assert.equal(primeiro.veterinario_nome, null);
    assert.equal(primeiro.valor_consulta_centavos, null);

    // Só inativo cadastrado: também agenda sem veterinário.
    const marina = await criarVeterinario(base, cookieDono);
    await del(base, `/api/admin/veterinarios/${marina.id}`, cookieDono);

    const soInativo = await agendar(base, cookieAna, pet, {
        data_hora: proximoDiaUtil(11)
    });
    assert.equal(soInativo.status, 201);
    assert.equal(
        (await soInativo.json()).agendamento.veterinario_id, null
    );
});

test('outro serviço ignora veterinario_id enviado', async (t) => {
    const { base, pool, pet, cookieDono, cookieAna } = await montar(t);
    const marina = await criarVeterinario(base, cookieDono);

    const resposta = await agendar(base, cookieAna, pet, {
        servico: 'Banho',
        veterinario_id: marina.id
    });
    assert.equal(resposta.status, 201);
    const agendamento = (await resposta.json()).agendamento;
    assert.equal(agendamento.veterinario_id, null);
    assert.equal(agendamento.veterinario_nome, null);
    assert.equal(agendamento.valor_consulta_centavos, null);
    assert.equal(pool.agendamentos[0].veterinario_id, null);
});

test('migração 007 e schema criam veterinários sem semear ninguém', () => {
    const migracao = fs.readFileSync(path.join(
        __dirname, '..', 'db', 'migrations', '007-veterinarios.sql'
    ), 'utf8');
    const schema = fs.readFileSync(path.join(
        __dirname, '..', 'db', 'schema.sql'
    ), 'utf8');

    for (const sql of [migracao, schema]) {
        assert.match(sql, /CREATE TABLE IF NOT EXISTS veterinarians/);
        assert.match(sql, /valor_consulta_centavos INTEGER NOT NULL/);
        assert.match(sql, /CHECK \(valor_consulta_centavos > 0\)/);
        assert.match(sql, /ativo\s+BOOLEAN NOT NULL DEFAULT TRUE/);
        assert.match(sql, /ordem\s+INTEGER NOT NULL DEFAULT 0/);
        assert.match(sql, /veterinario_id BIGINT/);
        assert.match(
            sql, /REFERENCES veterinarians \(id\) ON DELETE SET NULL/
        );
        // Nenhum veterinário fictício semeado.
        assert.doesNotMatch(sql, /INSERT INTO veterinarians/);
    }

    // A migração é idempotente nas colunas novas do agendamento.
    assert.match(
        migracao, /ADD COLUMN IF NOT EXISTS veterinario_id/
    );
    assert.match(
        migracao, /ADD COLUMN IF NOT EXISTS valor_consulta_centavos/
    );
});
