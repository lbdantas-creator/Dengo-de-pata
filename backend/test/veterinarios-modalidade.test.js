// Testes da modalidade e da grade de horários por veterinário,
// com o mesmo banco falso das fases anteriores (ids como string,
// como no pg de verdade).
//
// Regras centrais exercitadas aqui:
// - a dona define modalidade (presencial/teleconsulta/ambos) e
//   grade de horários ({"1":[8,9]}, 1 = segunda ... 6 = sábado)
//   de cada veterinário; funcionário recebe 403 ao tentar;
//   grade/modalidade inválidas recebem 400 e a grade é gravada
//   sem repetir hora e em ordem;
// - grade vazia ({}) é a grade padrão de segunda a sábado,
//   08:00-17:00 (veterinária já cadastrada continua igual);
// - disponibilidade com veterinario_id mostra só a grade dele
//   naquele dia, ocupado só se ELE tiver consulta no horário:
//   outro veterinário continua livre no mesmo horário, e dia
//   fora da grade devolve lista vazia;
// - agendar fora da grade responde 400, modalidade incompatível
//   400, 'ambos' sem escolher 400; modalidade fixa omitida grava
//   a do veterinário; o agendamento guarda modalidade_consulta e
//   a foto do valor, e meus agendamentos/agenda da equipe
//   devolvem a modalidade;
// - o mesmo veterinário não tem duas consultas no mesmo horário
//   (409), mas dois veterinários podem atender ao mesmo tempo;
// - o script dos veterinários do site recusa rodar sem
//   especialidade e valor definidos pela dona.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const bcrypt = require('bcryptjs');
const { criarApp } = require('../app');
const { PoolFake } = require('./pool-fake');
const {
    montarVeterinarios
} = require('../scripts/cadastrar-veterinarios-site');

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

// Próxima data (pelo menos daqui a 3 dias) com o dia da semana
// pedido (1 = segunda ... 6 = sábado, 0 = domingo), na hora de
// Salvador pedida. Salvador é UTC-3 o ano todo.
function proximaData(diaSemanaAlvo, horaSalvador = 10) {
    for (let dias = 3; dias < 30; dias++) {
        const candidato = new Date(Date.now() + dias * 86400000);
        const partes = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'America/Bahia',
            year: 'numeric', month: '2-digit', day: '2-digit',
            weekday: 'short'
        }).formatToParts(candidato);
        const valor = Object.fromEntries(
            partes.map(parte => [parte.type, parte.value]));
        const diasSemana = {
            Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6
        };

        if (diasSemana[valor.weekday] === diaSemanaAlvo) {
            const data = `${valor.year}-${valor.month}-${valor.day}`;
            return {
                data,
                dataHora: `${data}T` +
                    `${String(horaSalvador).padStart(2, '0')}:00:00`
            };
        }
    }

    throw new Error('data não encontrada');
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

function agendarConsulta(base, cookie, pet, dados = {}) {
    return post(base, '/api/agendamentos', {
        pet_id: pet.id,
        servico: 'Consulta veterinária',
        data_hora: proximaData(1, 10).dataHora,
        ...dados
    }, cookie);
}

function disponibilidade(base, { data, veterinarioId } = {}) {
    const caminho = '/api/agendamentos/disponibilidade?servico=' +
        encodeURIComponent('Consulta veterinária') +
        `&data=${data}` +
        (veterinarioId ? `&veterinario_id=${veterinarioId}` : '');
    return get(base, caminho);
}

test('dona define modalidade e grade; funcionário recebe 403', async (t) => {
    const { base, cookieDono, cookieFunc } = await montar(t);

    // Grade com hora repetida e fora de ordem é normalizada.
    const marina = await criarVeterinario(base, cookieDono, {
        modalidade: 'ambos',
        horarios: { 1: [10, 8, 8, 9], 6: [9] }
    });
    assert.equal(marina.modalidade, 'ambos');
    assert.deepEqual(marina.horarios, { 1: [8, 9, 10], 6: [9] });

    // Sem modalidade/grade: presencial e grade padrão ({}).
    const carlos = await criarVeterinario(base, cookieDono, {
        nome: 'Dr. Carlos Lima'
    });
    assert.equal(carlos.modalidade, 'presencial');
    assert.deepEqual(carlos.horarios, {});

    // Vitrine pública e lista da equipe devolvem os dois campos.
    const publica = await (await get(base, '/api/veterinarios')).json();
    const marinaPublica = publica.veterinarios
        .find(v => String(v.id) === String(marina.id));
    assert.equal(marinaPublica.modalidade, 'ambos');
    assert.deepEqual(marinaPublica.horarios, { 1: [8, 9, 10], 6: [9] });

    const equipe = await (await get(
        base, '/api/admin/veterinarios', cookieFunc
    )).json();
    assert.equal(equipe.veterinarios.length, 2);
    assert.ok(equipe.veterinarios.every(v =>
        'modalidade' in v && 'horarios' in v));

    // PATCH da dona troca modalidade e grade.
    const edicao = await patch(
        base, `/api/admin/veterinarios/${marina.id}`,
        { modalidade: 'teleconsulta', horarios: { 2: [14, 15] } },
        cookieDono
    );
    assert.equal(edicao.status, 200);
    const editada = (await edicao.json()).veterinario;
    assert.equal(editada.modalidade, 'teleconsulta');
    assert.deepEqual(editada.horarios, { 2: [14, 15] });

    // Funcionário não cadastra nem edita modalidade/grade.
    const tentativaPost = await post(base, '/api/admin/veterinarios', {
        nome: 'Dra. Beatriz Reis',
        especialidade: 'Cardiologia',
        valor_consulta_centavos: 22000,
        modalidade: 'ambos',
        horarios: { 1: [8] }
    }, cookieFunc);
    assert.equal(tentativaPost.status, 403);

    const tentativaPatch = await patch(
        base, `/api/admin/veterinarios/${marina.id}`,
        { modalidade: 'presencial', horarios: {} },
        cookieFunc
    );
    assert.equal(tentativaPatch.status, 403);
});

test('modalidade e grade inválidas recebem 400', async (t) => {
    const { base, cookieDono } = await montar(t);
    const marina = await criarVeterinario(base, cookieDono);

    const invalidos = [
        { modalidade: 'online' },
        { modalidade: 'ambas' },
        { horarios: { 0: [8] } },          // domingo não atende
        { horarios: { 7: [8] } },          // dia fora de 1-6
        { horarios: { 1: [7] } },          // antes das 08:00
        { horarios: { 1: [18] } },         // depois das 17:00
        { horarios: { 1: [8.5] } },        // hora quebrada
        { horarios: { 1: ['8'] } },        // hora como texto
        { horarios: { 1: 8 } },            // dia sem lista
        { horarios: [8, 9] },              // grade como lista
        { horarios: 'segunda de manhã' }   // grade como texto
    ];

    for (const dados of invalidos) {
        const resposta = await patch(
            base, `/api/admin/veterinarios/${marina.id}`,
            dados, cookieDono
        );
        assert.equal(
            resposta.status, 400, JSON.stringify(dados)
        );
    }

    // Nada foi gravado por cima: continua o padrão.
    const equipe = await (await get(
        base, '/api/admin/veterinarios', cookieDono
    )).json();
    assert.equal(equipe.veterinarios[0].modalidade, 'presencial');
    assert.deepEqual(equipe.veterinarios[0].horarios, {});
});

test('disponibilidade respeita a grade e a agenda de cada veterinário', async (t) => {
    const { base, pet, cookieDono, cookieAna } = await montar(t);

    // Marina só segunda 08:00/09:00; Carlos, grade padrão.
    const marina = await criarVeterinario(base, cookieDono, {
        horarios: { 1: [8, 9] }
    });
    const carlos = await criarVeterinario(base, cookieDono, {
        nome: 'Dr. Carlos Lima'
    });

    const segunda = proximaData(1, 8);
    const terca = proximaData(2, 8);

    // Dia fora da grade dela: lista vazia com aviso.
    const foraDaGrade = await disponibilidade(base, {
        data: terca.data, veterinarioId: marina.id
    });
    assert.equal(foraDaGrade.status, 200);
    const corpoFora = await foraDaGrade.json();
    assert.deepEqual(corpoFora.horarios, []);
    assert.match(corpoFora.aviso, /não atende neste dia/);

    // Segunda: só os horários da grade dela, livres.
    const antes = await (await disponibilidade(base, {
        data: segunda.data, veterinarioId: marina.id
    })).json();
    assert.deepEqual(antes.horarios, [
        { horario: '08:00', ocupado: false },
        { horario: '09:00', ocupado: false }
    ]);

    // Agenda a Marina segunda 08:00.
    const agendamento = await agendarConsulta(base, cookieAna, pet, {
        veterinario_id: marina.id,
        data_hora: segunda.dataHora
    });
    assert.equal(agendamento.status, 201);

    // Para ela, 08:00 fica ocupado; 09:00 continua livre.
    const depois = await (await disponibilidade(base, {
        data: segunda.data, veterinarioId: marina.id
    })).json();
    assert.deepEqual(depois.horarios, [
        { horario: '08:00', ocupado: true },
        { horario: '09:00', ocupado: false }
    ]);

    // Para o Carlos (grade padrão), 08:00 de segunda continua
    // livre: a ocupação é por veterinário, não do serviço.
    const doCarlos = await (await disponibilidade(base, {
        data: segunda.data, veterinarioId: carlos.id
    })).json();
    assert.equal(doCarlos.horarios.length, 10);
    assert.equal(
        doCarlos.horarios.find(h => h.horario === '08:00').ocupado,
        false
    );

    // Sem veterinario_id, comportamento de sempre: grade da loja
    // e ocupação por serviço.
    const geral = await (await disponibilidade(base, {
        data: segunda.data
    })).json();
    assert.equal(geral.horarios.length, 10);
    assert.equal(
        geral.horarios.find(h => h.horario === '08:00').ocupado,
        true
    );

    // Veterinário inexistente/inválido na disponibilidade.
    const inexistente = await disponibilidade(base, {
        data: segunda.data, veterinarioId: 9999
    });
    assert.equal(inexistente.status, 404);

    const invalido = await disponibilidade(base, {
        data: segunda.data, veterinarioId: 'abc'
    });
    assert.equal(invalido.status, 400);
});

test('agendar fora da grade ou em modalidade incompatível recebe 400', async (t) => {
    const { base, pet, cookieDono, cookieAna } = await montar(t);

    const presencial = await criarVeterinario(base, cookieDono, {
        horarios: { 1: [8, 9] }
    });
    const tele = await criarVeterinario(base, cookieDono, {
        nome: 'Dra. Tele',
        modalidade: 'teleconsulta'
    });
    const ambos = await criarVeterinario(base, cookieDono, {
        nome: 'Dr. Ambos',
        modalidade: 'ambos'
    });

    // Fora da grade: segunda 10:00 e terça 08:00.
    for (const dataHora of [
        proximaData(1, 10).dataHora,
        proximaData(2, 8).dataHora
    ]) {
        const resposta = await agendarConsulta(base, cookieAna, pet, {
            veterinario_id: presencial.id,
            data_hora: dataHora
        });
        assert.equal(resposta.status, 400, dataHora);
        assert.match(
            (await resposta.json()).mensagem, /não atende/
        );
    }

    // Modalidade incompativel com a do veterinário.
    const incompativel1 = await agendarConsulta(base, cookieAna, pet, {
        veterinario_id: presencial.id,
        data_hora: proximaData(1, 8).dataHora,
        modalidade_consulta: 'teleconsulta'
    });
    assert.equal(incompativel1.status, 400);

    const incompativel2 = await agendarConsulta(base, cookieAna, pet, {
        veterinario_id: tele.id,
        data_hora: proximaData(1, 8).dataHora,
        modalidade_consulta: 'presencial'
    });
    assert.equal(incompativel2.status, 400);

    // Modalidade que não existe.
    const invalida = await agendarConsulta(base, cookieAna, pet, {
        veterinario_id: ambos.id,
        modalidade_consulta: 'online'
    });
    assert.equal(invalida.status, 400);

    // 'ambos' sem o cliente escolher: 400 pedindo a escolha.
    const semEscolher = await agendarConsulta(base, cookieAna, pet, {
        veterinario_id: ambos.id
    });
    assert.equal(semEscolher.status, 400);
    assert.match(
        (await semEscolher.json()).mensagem, /Escolha a modalidade/
    );
});

test('modalidade gravada, foto do valor e retorno nas listas', async (t) => {
    const {
        base, pet, cookieDono, cookieFunc, cookieAna
    } = await montar(t);

    const ambos = await criarVeterinario(base, cookieDono, {
        modalidade: 'ambos',
        valor_consulta_centavos: 18000
    });
    const tele = await criarVeterinario(base, cookieDono, {
        nome: 'Dra. Tele',
        modalidade: 'teleconsulta',
        valor_consulta_centavos: 12000
    });

    // 'ambos' com a escolha do cliente: grava a escolhida e a
    // foto do valor dele.
    const segunda10 = proximaData(1, 10).dataHora;
    const respostaAmbos = await agendarConsulta(base, cookieAna, pet, {
        veterinario_id: ambos.id,
        data_hora: segunda10,
        modalidade_consulta: 'teleconsulta'
    });
    assert.equal(respostaAmbos.status, 201);
    const agendamentoAmbos = (await respostaAmbos.json()).agendamento;
    assert.equal(agendamentoAmbos.modalidade_consulta, 'teleconsulta');
    assert.equal(agendamentoAmbos.valor_consulta_centavos, 18000);
    assert.equal(
        String(agendamentoAmbos.veterinario_id), String(ambos.id)
    );

    // Modalidade fixa omitida: grava a do veterinário. Outro
    // veterinário no MESMO horário pode atender.
    const respostaTele = await agendarConsulta(base, cookieAna, pet, {
        veterinario_id: tele.id,
        data_hora: segunda10
    });
    assert.equal(respostaTele.status, 201);
    const agendamentoTele = (await respostaTele.json()).agendamento;
    assert.equal(agendamentoTele.modalidade_consulta, 'teleconsulta');
    assert.equal(agendamentoTele.valor_consulta_centavos, 12000);

    // O mesmo veterinário no mesmo horário: 409.
    const duplicado = await agendarConsulta(base, cookieAna, pet, {
        veterinario_id: ambos.id,
        data_hora: segunda10,
        modalidade_consulta: 'presencial'
    });
    assert.equal(duplicado.status, 409);

    // Meus agendamentos devolvem a modalidade.
    const meus = await (await get(
        base, '/api/agendamentos', cookieAna
    )).json();
    assert.equal(meus.agendamentos.length, 2);
    assert.ok(meus.agendamentos.every(
        a => a.modalidade_consulta === 'teleconsulta'
    ));

    // Agenda da equipe também.
    const agenda = await (await get(
        base, '/api/admin/agendamentos', cookieFunc
    )).json();
    assert.equal(agenda.agendamentos.length, 2);
    assert.ok(agenda.agendamentos.every(
        a => a.modalidade_consulta === 'teleconsulta'
    ));

    // Mudar o valor no cadastro não altera a foto já gravada.
    await patch(
        base, `/api/admin/veterinarios/${ambos.id}`,
        { valor_consulta_centavos: 25000 }, cookieDono
    );
    const meusDepois = await (await get(
        base, '/api/agendamentos', cookieAna
    )).json();
    const doAmbos = meusDepois.agendamentos.find(
        a => String(a.veterinario_id) === String(ambos.id)
    );
    assert.equal(doAmbos.valor_consulta_centavos, 18000);
});

test('grade padrão ({}) agenda de segunda a sábado, 08:00-17:00', async (t) => {
    const { base, pet, cookieDono, cookieAna } = await montar(t);

    // Como a veterinária que já estava cadastrada: sem grade
    // preenchida, presencial e grade padrão.
    const ana = await criarVeterinario(base, cookieDono, {
        nome: 'Dra Ana Souza',
        especialidade: 'Clínica Geral',
        valor_consulta_centavos: 12000
    });

    const sabado17 = await agendarConsulta(base, cookieAna, pet, {
        veterinario_id: ana.id,
        data_hora: proximaData(6, 17).dataHora
    });
    assert.equal(sabado17.status, 201);
    const agendamento = (await sabado17.json()).agendamento;
    assert.equal(agendamento.modalidade_consulta, 'presencial');
    assert.equal(agendamento.valor_consulta_centavos, 12000);
});

test('script dos veterinários do site exige especialidade e valor', () => {
    // Sem nada preenchido: recusa, listando o que falta dos três.
    const vazio = montarVeterinarios({});
    assert.ok(vazio.erros.length >= 6);
    assert.ok(vazio.erros.some(e => e.includes('MARINA_ESPECIALIDADE')));
    assert.ok(vazio.erros.some(e => e.includes('RAFAEL_VALOR_CENTAVOS')));
    assert.ok(vazio.erros.some(e => e.includes('CAMILA_ESPECIALIDADE')));

    // Valor zero/quebrado também recusa.
    const valorRuim = montarVeterinarios({
        MARINA_ESPECIALIDADE: 'Clínica geral',
        MARINA_VALOR_CENTAVOS: '0',
        RAFAEL_ESPECIALIDADE: 'Cirurgia',
        RAFAEL_VALOR_CENTAVOS: '150.5',
        CAMILA_ESPECIALIDADE: 'Dermatologia',
        CAMILA_VALOR_CENTAVOS: '18000'
    });
    assert.equal(valorRuim.erros.length, 2);

    // Completo: monta os três com padrões e opcionais validados.
    const completo = montarVeterinarios({
        MARINA_ESPECIALIDADE: 'Clínica geral',
        MARINA_VALOR_CENTAVOS: '15000',
        MARINA_MODALIDADE: 'ambos',
        MARINA_HORARIOS: '{"1":[9,8,8]}',
        RAFAEL_ESPECIALIDADE: 'Cirurgia',
        RAFAEL_VALOR_CENTAVOS: '20000',
        CAMILA_ESPECIALIDADE: 'Dermatologia',
        CAMILA_VALOR_CENTAVOS: '18000',
        CAMILA_ATIVO: 'false'
    });
    assert.equal(completo.erros, undefined);
    assert.deepEqual(
        completo.veterinarios.map(v => v.nome),
        ['Dra. Marina Alves', 'Dr. Rafael Martins', 'Dra. Camila Rocha']
    );
    assert.equal(completo.veterinarios[0].modalidade, 'ambos');
    assert.deepEqual(completo.veterinarios[0].horarios, { 1: [8, 9] });
    assert.equal(completo.veterinarios[1].modalidade, 'presencial');
    assert.deepEqual(completo.veterinarios[1].horarios, {});
    assert.equal(completo.veterinarios[2].ativo, false);
});

test('migração 009 e schema trazem modalidade, grade e índices', () => {
    const migracao = fs.readFileSync(path.join(
        __dirname, '..', 'db', 'migrations',
        '009-veterinarios-modalidade-horarios.sql'
    ), 'utf8');
    const schema = fs.readFileSync(
        path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'
    );

    for (const texto of [migracao, schema]) {
        assert.match(texto, /modalidade\s+VARCHAR\(20\)/);
        assert.match(texto, /'presencial', 'teleconsulta', 'ambos'/);
        assert.match(texto, /horarios\s+JSONB NOT NULL DEFAULT '\{\}'/);
        assert.match(texto, /modalidade_consulta\s+VARCHAR\(20\)/);
        // Anti-duplicidade: por veterinário+horário com
        // veterinário; por serviço+horário sem.
        assert.match(
            texto,
            /appointments_veterinario_horario_ativo_unique[\s\S]*?\(veterinario_id, data_hora\)[\s\S]*?veterinario_id IS NOT NULL/
        );
        assert.match(
            texto,
            /appointments_servico_horario_ativo_unique[\s\S]*?\(servico, data_hora\)[\s\S]*?veterinario_id IS NULL/
        );
    }

    // Idempotente e sem apagar dados.
    assert.match(migracao, /ADD COLUMN IF NOT EXISTS modalidade/);
    assert.match(migracao, /ADD COLUMN IF NOT EXISTS horarios/);
    assert.match(migracao, /ADD COLUMN IF NOT EXISTS modalidade_consulta/);
    assert.doesNotMatch(migracao, /DELETE FROM|DROP TABLE|TRUNCATE/);
});
