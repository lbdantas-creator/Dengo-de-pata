// Testes do serviço novo cadastrado pela dona na Central:
// - sem ordem informada, nasce no fim da vitrine (maior ordem + 1),
//   para aparecer por último na página principal;
// - serviço ativo novo é agendável (disponibilidade + criação);
// - serviço desativado ou inexistente continua recusado.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { criarApp } = require('../app');
const { PoolFake } = require('./pool-fake');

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
        email, senha: SENHA
    });
    assert.equal(resposta.status, 200, `login de ${email}`);
    return resposta.headers.get('set-cookie').split(';')[0];
}

function proximoDiaUtil(horaSalvador = 10) {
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
            return {
                data: `${valor.year}-${valor.month}-${valor.day}`,
                dataHora: `${valor.year}-${valor.month}-${valor.day}` +
                    `T${String(horaSalvador).padStart(2, '0')}:00:00`
            };
        }
    }
    throw new Error('dia útil não encontrado');
}

async function montar(t) {
    const pool = new PoolFake();
    // Serviços já existentes, como o seed (ordem 1..9).
    pool.servicos.push(
        { id: pool.novoId('servicos'), nome: 'Banho', ordem: 1, ativo: true },
        { id: pool.novoId('servicos'), nome: 'Adestramento', ordem: 9, ativo: true }
    );
    semearConta(pool, { nome: 'Dona', email: 'dona@exemplo.com', role: 'dono' });
    semearConta(pool, { nome: 'Ana', email: 'ana@exemplo.com' });
    const base = await iniciarApi(t, pool);
    const cookieAna = await login(base, 'ana@exemplo.com');
    const petResposta = await post(base, '/api/pets', {
        nome: 'Thor', especie: 'Cachorro', raca: 'Vira-lata',
        sexo: 'Macho', peso_kg: 12.5
    }, cookieAna);
    assert.equal(petResposta.status, 201);
    return {
        base, pool,
        pet: (await petResposta.json()).pet,
        cookieDono: await login(base, 'dona@exemplo.com'),
        cookieAna
    };
}

test('serviço novo sem ordem nasce no fim da vitrine', async (t) => {
    const { base, cookieDono } = await montar(t);

    const resposta = await post(base, '/api/admin/servicos', {
        nome: 'Banho de lama terapêutico',
        descricao: 'Banho de lama para a pele.',
        especie: 'caes',
        cobrado_por: 'atendimento',
        preco_fixo_centavos: 9000
    }, cookieDono);
    assert.equal(resposta.status, 201);
    const servico = (await resposta.json()).servico;
    assert.equal(servico.ordem, 10);

    const vitrine = await (await get(base, '/api/servicos')).json();
    const nomes = vitrine.servicos.map(item => item.nome);
    assert.deepEqual(nomes, [
        'Banho', 'Adestramento', 'Banho de lama terapêutico'
    ]);
});

test('serviço ativo novo é agendável e tem disponibilidade', async (t) => {
    const { base, cookieDono, cookieAna, pet } = await montar(t);
    await post(base, '/api/admin/servicos', {
        nome: 'Banho de lama terapêutico',
        preco_fixo_centavos: 9000
    }, cookieDono);

    const { data, dataHora } = proximoDiaUtil(10);
    const disponibilidade = await get(base,
        '/api/agendamentos/disponibilidade?servico=' +
        encodeURIComponent('Banho de lama terapêutico') +
        `&data=${data}`);
    assert.equal(disponibilidade.status, 200);
    const corpoDisp = await disponibilidade.json();
    assert.equal(corpoDisp.servico, 'Banho de lama terapêutico');
    assert.ok(corpoDisp.horarios.length > 0);

    const resposta = await post(base, '/api/agendamentos', {
        pet_id: pet.id,
        servico: 'Banho de lama terapêutico',
        data_hora: dataHora
    }, cookieAna);
    assert.equal(resposta.status, 201);
    const agendamento = (await resposta.json()).agendamento;
    assert.equal(agendamento.servico, 'Banho de lama terapêutico');
});

test('serviço desativado ou inexistente não agenda', async (t) => {
    const { base, pool, cookieAna, pet } = await montar(t);
    pool.servicos.push({
        id: pool.novoId('servicos'),
        nome: 'Serviço desativado', ordem: 20, ativo: false
    });
    const { data, dataHora } = proximoDiaUtil(11);

    for (const nome of ['Serviço desativado', 'Não existe']) {
        const resposta = await post(base, '/api/agendamentos', {
            pet_id: pet.id, servico: nome, data_hora: dataHora
        }, cookieAna);
        assert.equal(resposta.status, 400, nome);

        const disponibilidade = await get(base,
            '/api/agendamentos/disponibilidade?servico=' +
            encodeURIComponent(nome) + `&data=${data}`);
        assert.equal(disponibilidade.status, 400, nome);
    }
});
