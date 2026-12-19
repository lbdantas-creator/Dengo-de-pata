// Testes da fase 4: serviços com preços por porte, com o mesmo banco
// falso das fases anteriores.
//
// Regras centrais exercitadas aqui:
// - a vitrine pública mostra só serviços ativos, na ordem de exibição;
// - o seed da migração 004 (e do schema.sql) traz exatamente a tabela
//   aprovada pela dona: preços, espécie, cobrança e durações;
// - funcionário vê a lista da equipe, mas só o dono cria/edita;
// - preço de porte null é porte não atendido, e validação rejeita
//   preço negativo/não inteiro e enum inválido;
// - "Banho" e "Tosa" entraram na lista de serviços agendáveis.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const bcrypt = require('bcryptjs');
const { criarApp } = require('../app');
const { PoolFake } = require('./pool-fake');
const {
    SERVICOS_AGENDAMENTO,
    normalizarServico
} = require('../utils/agendamento');

const ORIGEM = 'https://landing-pet-kappa.vercel.app';
const SENHA = 'senha-segura';

// Tabela aprovada pela dona (centavos), na ordem de exibição.
const SERVICOS_APROVADOS = [
    {
        nome: 'Banho', especie: 'caes', cobrado_por: 'atendimento',
        preco_pequeno_centavos: 4500, preco_medio_centavos: 6000,
        preco_grande_centavos: 7500, preco_fixo_centavos: null,
        a_partir_de: false, duracao_min: 60, ordem: 1
    },
    {
        nome: 'Tosa', especie: 'caes', cobrado_por: 'atendimento',
        preco_pequeno_centavos: 6000, preco_medio_centavos: 7500,
        preco_grande_centavos: 9000, preco_fixo_centavos: null,
        a_partir_de: false, duracao_min: 60, ordem: 2
    },
    {
        nome: 'Banho e tosa', especie: 'caes',
        cobrado_por: 'atendimento',
        preco_pequeno_centavos: 8500, preco_medio_centavos: 10500,
        preco_grande_centavos: 12500, preco_fixo_centavos: null,
        a_partir_de: false, duracao_min: 90, ordem: 3
    },
    {
        nome: 'Tosa higiênica', especie: 'caes',
        cobrado_por: 'atendimento',
        preco_pequeno_centavos: 3500, preco_medio_centavos: 4500,
        preco_grande_centavos: 5500, preco_fixo_centavos: null,
        a_partir_de: false, duracao_min: 30, ordem: 4
    },
    {
        nome: 'Hidratação e estética', especie: 'caes',
        cobrado_por: 'atendimento',
        preco_pequeno_centavos: 5000, preco_medio_centavos: 6500,
        preco_grande_centavos: 8000, preco_fixo_centavos: null,
        a_partir_de: false, duracao_min: 60, ordem: 5
    },
    {
        nome: 'Consulta veterinária', especie: 'caes_e_gatos',
        cobrado_por: 'atendimento',
        preco_pequeno_centavos: null, preco_medio_centavos: null,
        preco_grande_centavos: null, preco_fixo_centavos: 10000,
        a_partir_de: true, duracao_min: 40, ordem: 6
    },
    {
        nome: 'Vacinação', especie: 'caes_e_gatos',
        cobrado_por: 'atendimento',
        preco_pequeno_centavos: null, preco_medio_centavos: null,
        preco_grande_centavos: null, preco_fixo_centavos: 8000,
        a_partir_de: true, duracao_min: 20, ordem: 7
    },
    {
        nome: 'Creche/Day Care', especie: 'caes_e_gatos',
        cobrado_por: 'diaria',
        preco_pequeno_centavos: 6000, preco_medio_centavos: 7000,
        preco_grande_centavos: 8000, preco_fixo_centavos: null,
        a_partir_de: false, duracao_min: null, ordem: 8
    },
    {
        nome: 'Adestramento', especie: 'caes_e_gatos',
        cobrado_por: 'sessao',
        preco_pequeno_centavos: null, preco_medio_centavos: null,
        preco_grande_centavos: null, preco_fixo_centavos: 10000,
        a_partir_de: false, duracao_min: 60, ordem: 9
    }
];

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
        email,
        senha: SENHA
    });

    assert.equal(resposta.status, 200, `login de ${email}`);
    return resposta.headers.get('set-cookie').split(';')[0];
}

// Semeia os serviços aprovados no banco falso (fora de ordem, para a
// ordenação ser da consulta, não da inserção).
function semearServicos(pool) {
    const embaralhados = [...SERVICOS_APROVADOS].reverse();

    for (const servico of embaralhados) {
        pool.servicos.push({
            id: pool.novoId('servicos'),
            descricao: `Descrição de ${servico.nome}.`,
            ativo: true,
            ...servico
        });
    }

    return pool.servicos;
}

async function montarEquipe(t) {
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
    semearServicos(pool);
    const { base } = await iniciarApi(t, pool);

    return {
        base,
        pool,
        cookieDono: await login(base, 'dona@exemplo.com'),
        cookieFunc: await login(base, 'func@exemplo.com'),
        cookieAna: await login(base, 'ana@exemplo.com')
    };
}

function servicoPorNome(pool, nome) {
    return pool.servicos.find(servico => servico.nome === nome);
}

// Lê o INSERT de seed de um arquivo SQL e devolve as linhas como
// objetos, para conferir os valores aprovados sem banco de verdade.
function lerSeedServicos(caminho) {
    const sql = fs.readFileSync(caminho, 'utf8');
    const inicio = sql.indexOf('INSERT INTO services');
    assert.notEqual(inicio, -1, `seed em ${caminho}`);

    const trecho = sql.slice(inicio, sql.indexOf('ON CONFLICT', inicio));
    const colunas = trecho
        .slice(trecho.indexOf('(') + 1, trecho.indexOf(')'))
        .split(',')
        .map(coluna => coluna.trim());

    const valoresTexto = trecho.slice(trecho.indexOf('VALUES') + 6);
    const linhas = [];
    let atual = null;
    let texto = '';
    let entreAspas = false;

    for (const caractere of valoresTexto) {
        if (entreAspas) {
            texto += caractere;
            if (caractere === "'") {
                entreAspas = false;
            }
        } else if (caractere === "'") {
            entreAspas = true;
            texto += caractere;
        } else if (caractere === '(') {
            atual = [];
            texto = '';
        } else if (caractere === ',' && atual) {
            atual.push(texto.trim());
            texto = '';
        } else if (caractere === ')' && atual) {
            atual.push(texto.trim());
            linhas.push(atual);
            atual = null;
            texto = '';
        } else if (atual) {
            texto += caractere;
        }
    }

    const converter = valor => {
        if (valor === 'NULL') return null;
        if (valor === 'TRUE') return true;
        if (valor === 'FALSE') return false;
        if (valor.startsWith("'")) return valor.slice(1, -1);
        return Number(valor);
    };

    return linhas.map(valores => Object.fromEntries(
        colunas.map((coluna, indice) => [
            coluna, converter(valores[indice])
        ])
    ));
}

test('seed da migração 004 e do schema traz a tabela aprovada', () => {
    const arquivos = [
        path.join(
            __dirname, '..', 'db', 'migrations',
            '004-servicos-precos-porte.sql'
        ),
        path.join(__dirname, '..', 'db', 'schema.sql')
    ];

    for (const arquivo of arquivos) {
        const sql = fs.readFileSync(arquivo, 'utf8');
        // Rodar de novo nunca sobrescreve preço editado pelo dono.
        assert.match(sql, /ON CONFLICT \(nome\)( WHERE excluido_em IS NULL)? DO NOTHING/);

        const seed = lerSeedServicos(arquivo);
        assert.equal(seed.length, 9, arquivo);

        for (const esperado of SERVICOS_APROVADOS) {
            const linha = seed.find(item => item.nome === esperado.nome);
            assert.ok(linha, `${esperado.nome} em ${arquivo}`);
            assert.ok(
                typeof linha.descricao === 'string' &&
                    linha.descricao.length > 0,
                `descrição de ${esperado.nome}`
            );

            for (const [campo, valor] of Object.entries(esperado)) {
                assert.equal(
                    linha[campo], valor,
                    `${esperado.nome}.${campo} em ${arquivo}`
                );
            }
        }
    }
});

test('vitrine pública lista só ativos, ordenada por ordem e id', async (t) => {
    const pool = new PoolFake();
    semearServicos(pool);
    servicoPorNome(pool, 'Vacinação').ativo = false;
    const { base } = await iniciarApi(t, pool);

    const resposta = await get(base, '/api/servicos');
    assert.equal(resposta.status, 200);
    const { servicos } = await resposta.json();

    assert.deepEqual(
        servicos.map(servico => servico.nome),
        SERVICOS_APROVADOS
            .filter(servico => servico.nome !== 'Vacinação')
            .map(servico => servico.nome)
    );

    // Contrato do objeto serviço, campo a campo.
    const banho = servicos[0];
    assert.deepEqual(
        Object.keys(banho).sort(),
        [
            'a_partir_de', 'ativo', 'cobrado_por', 'descricao',
            'duracao_min', 'especie', 'id', 'imagem_url', 'nome',
            'ordem',
            'preco_fixo_centavos', 'preco_grande_centavos',
            'preco_medio_centavos', 'preco_pequeno_centavos'
        ]
    );
    assert.equal(banho.preco_pequeno_centavos, 4500);
    assert.equal(banho.especie, 'caes');
    assert.equal(banho.cobrado_por, 'atendimento');

    const creche = servicos.find(
        servico => servico.nome === 'Creche/Day Care'
    );
    assert.equal(creche.cobrado_por, 'diaria');
    assert.equal(creche.duracao_min, null);
});

test('funcionário vê a lista da equipe, mas não cria nem edita', async (t) => {
    const { base, pool, cookieFunc, cookieAna } = await montarEquipe(t);
    servicoPorNome(pool, 'Vacinação').ativo = false;
    const banho = servicoPorNome(pool, 'Banho');

    // Equipe vê todos, inclusive o inativo.
    const lista = await get(base, '/api/admin/servicos', cookieFunc);
    assert.equal(lista.status, 200);
    const { servicos } = await lista.json();
    assert.equal(servicos.length, 9);
    assert.equal(
        servicos.find(servico => servico.nome === 'Vacinação').ativo,
        false
    );

    const criar = await post(base, '/api/admin/servicos', {
        nome: 'Banho de gato',
        especie: 'gatos',
        preco_fixo_centavos: 5000
    }, cookieFunc);
    assert.equal(criar.status, 403);

    const editar = await patch(
        base, `/api/admin/servicos/${banho.id}`,
        { preco_pequeno_centavos: 1 }, cookieFunc
    );
    assert.equal(editar.status, 403);
    assert.equal(banho.preco_pequeno_centavos, 4500);

    // Cliente não é equipe; sem login, 401.
    const listaCliente = await get(
        base, '/api/admin/servicos', cookieAna
    );
    assert.equal(listaCliente.status, 403);

    const semLogin = await get(base, '/api/admin/servicos');
    assert.equal(semLogin.status, 401);

    const criarSemLogin = await post(base, '/api/admin/servicos', {
        nome: 'Banho de gato'
    });
    assert.equal(criarSemLogin.status, 401);

    const editarSemLogin = await patch(
        base, `/api/admin/servicos/${banho.id}`,
        { preco_pequeno_centavos: 1 }
    );
    assert.equal(editarSemLogin.status, 401);
});

test('dono cria serviço com padrões e nome repetido responde 409', async (t) => {
    const { base, cookieDono } = await montarEquipe(t);

    const resposta = await post(base, '/api/admin/servicos', {
        nome: 'Banho de gato',
        descricao: 'Banho pensado para gatos.',
        especie: 'gatos',
        // Porte grande não atendido: null explícito.
        preco_pequeno_centavos: 4000,
        preco_medio_centavos: 5000,
        preco_grande_centavos: null,
        duracao_min: 45,
        ordem: 10
    }, cookieDono);
    assert.equal(resposta.status, 201);

    const { servico } = await resposta.json();
    assert.equal(servico.nome, 'Banho de gato');
    assert.equal(servico.especie, 'gatos');
    assert.equal(servico.cobrado_por, 'atendimento');
    assert.equal(servico.preco_grande_centavos, null);
    assert.equal(servico.preco_fixo_centavos, null);
    assert.equal(servico.a_partir_de, false);
    assert.equal(servico.ativo, true);

    // Aparece na vitrine, na posição da ordem.
    const vitrine = await (await get(base, '/api/servicos')).json();
    assert.equal(vitrine.servicos.at(-1).nome, 'Banho de gato');

    const repetido = await post(base, '/api/admin/servicos', {
        nome: 'Banho'
    }, cookieDono);
    assert.equal(repetido.status, 409);

    const semNome = await post(base, '/api/admin/servicos', {
        preco_fixo_centavos: 5000
    }, cookieDono);
    assert.equal(semNome.status, 400);
});

test('dono edita preço, espécie e cobrança, e persiste', async (t) => {
    const { base, pool, cookieDono } = await montarEquipe(t);
    const banho = servicoPorNome(pool, 'Banho');

    const resposta = await patch(
        base, `/api/admin/servicos/${banho.id}`,
        {
            preco_pequeno_centavos: 4800,
            // Porte grande deixa de ser atendido.
            preco_grande_centavos: null,
            especie: 'caes_e_gatos',
            cobrado_por: 'sessao',
            duracao_min: null,
            descricao: 'Banho completo, agora também para gatos.'
        },
        cookieDono
    );
    assert.equal(resposta.status, 200);

    const { servico } = await resposta.json();
    assert.equal(servico.preco_pequeno_centavos, 4800);
    assert.equal(servico.preco_medio_centavos, 6000);
    assert.equal(servico.preco_grande_centavos, null);
    assert.equal(servico.especie, 'caes_e_gatos');
    assert.equal(servico.cobrado_por, 'sessao');
    assert.equal(servico.duracao_min, null);

    // Persistiu: a vitrine pública já mostra o preço novo.
    const vitrine = await (await get(base, '/api/servicos')).json();
    const banhoVitrine = vitrine.servicos.find(
        item => item.nome === 'Banho'
    );
    assert.equal(banhoVitrine.preco_pequeno_centavos, 4800);

    // Desativar tira da vitrine, mas a equipe continua vendo.
    const desativar = await patch(
        base, `/api/admin/servicos/${banho.id}`,
        { ativo: false }, cookieDono
    );
    assert.equal(desativar.status, 200);

    const vitrineDepois = await (await get(base, '/api/servicos')).json();
    assert.ok(!vitrineDepois.servicos.some(
        item => item.nome === 'Banho'
    ));

    const equipe = await (
        await get(base, '/api/admin/servicos', cookieDono)
    ).json();
    assert.equal(equipe.servicos.length, 9);
});

test('validação rejeita preço e enum inválidos, e id inexistente é 404', async (t) => {
    const { base, pool, cookieDono } = await montarEquipe(t);
    const banho = servicoPorNome(pool, 'Banho');
    const caminho = `/api/admin/servicos/${banho.id}`;

    for (const corpo of [
        { preco_pequeno_centavos: -1 },
        { preco_medio_centavos: 60.5 },
        { preco_fixo_centavos: '12000' },
        { duracao_min: 0 },
        { duracao_min: -30 },
        { duracao_min: 1.5 },
        { a_partir_de: 'sim' },
        { ativo: 'true' },
        { especie: 'peixes' },
        { cobrado_por: 'mensal' },
        { ordem: -1 },
        { nome: '   ' },
        {}
    ]) {
        const resposta = await patch(base, caminho, corpo, cookieDono);
        assert.equal(
            resposta.status, 400, JSON.stringify(corpo)
        );
    }

    // Nada foi alterado pelas tentativas inválidas.
    assert.equal(banho.preco_pequeno_centavos, 4500);
    assert.equal(banho.especie, 'caes');

    const enumCriacao = await post(base, '/api/admin/servicos', {
        nome: 'Serviço novo',
        cobrado_por: 'mensal'
    }, cookieDono);
    assert.equal(enumCriacao.status, 400);

    const inexistente = await patch(
        base, '/api/admin/servicos/99999',
        { preco_pequeno_centavos: 100 }, cookieDono
    );
    assert.equal(inexistente.status, 404);

    const idInvalido = await patch(
        base, '/api/admin/servicos/abc',
        { preco_pequeno_centavos: 100 }, cookieDono
    );
    assert.equal(idInvalido.status, 404);
});

test('Banho e Tosa são agendáveis, mantendo os demais e o alias', async (t) => {
    assert.equal(SERVICOS_AGENDAMENTO.length, 9);
    assert.equal(normalizarServico('Banho'), 'Banho');
    assert.equal(normalizarServico('Tosa'), 'Tosa');
    assert.equal(
        normalizarServico('Atendimento veterinário'),
        'Consulta veterinária'
    );
    assert.equal(normalizarServico('Táxi Pet'), null);

    // E o agendamento de Banho passa de verdade pela API.
    const pool = new PoolFake();
    semearConta(pool, { nome: 'Ana', email: 'ana@exemplo.com' });
    const { base } = await iniciarApi(t, pool);
    const cookie = await login(base, 'ana@exemplo.com');

    const petResposta = await post(base, '/api/pets', {
        nome: 'Thor',
        especie: 'Cachorro'
    }, cookie);
    assert.equal(petResposta.status, 201);
    const pet = (await petResposta.json()).pet;

    // Um dia de segunda a sábado daqui a pelo menos 3 dias, às 10:00
    // de Salvador (horário sem fuso é lido como horário de lá).
    let dataHora = null;
    for (let dias = 3; dias < 30 && !dataHora; dias++) {
        const candidato = new Date(Date.now() + dias * 86400000);
        const partes = Object.fromEntries(
            new Intl.DateTimeFormat('en-CA', {
                timeZone: 'America/Bahia',
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
                weekday: 'short'
            }).formatToParts(candidato)
                .map(parte => [parte.type, parte.value])
        );

        if (partes.weekday !== 'Sun') {
            dataHora =
                `${partes.year}-${partes.month}-${partes.day}T10:00:00`;
        }
    }

    const resposta = await post(base, '/api/agendamentos', {
        pet_id: pet.id,
        servico: 'Banho',
        data_hora: dataHora
    }, cookie);
    assert.equal(resposta.status, 201);
    assert.equal((await resposta.json()).agendamento.servico, 'Banho');
});

// ---------- disponibilidade de horários ----------

// Próxima data (AAAA-MM-DD em Salvador) com o dia da semana pedido
// (0 = domingo), pelo menos 3 dias à frente.
function proximaDataSemana(diaSemana) {
    for (let dias = 3; dias < 30; dias++) {
        const candidato = new Date(Date.now() + dias * 86400000);
        const partes = Object.fromEntries(
            new Intl.DateTimeFormat('en-CA', {
                timeZone: 'America/Bahia',
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
                weekday: 'short'
            }).formatToParts(candidato)
                .map(parte => [parte.type, parte.value])
        );
        const numero = {
            Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6
        }[partes.weekday];

        if (numero === diaSemana) {
            return `${partes.year}-${partes.month}-${partes.day}`;
        }
    }

    throw new Error('data não encontrada');
}

async function consultarDisponibilidade(base, servico, data) {
    const resposta = await get(base,
        '/api/agendamentos/disponibilidade' +
        `?servico=${encodeURIComponent(servico)}&data=${data}`);
    return { status: resposta.status, corpo: await resposta.json() };
}

test('disponibilidade pública mostra horários livres e ocupados por serviço', async (t) => {
    const pool = new PoolFake();
    semearConta(pool, { nome: 'Ana', email: 'ana@exemplo.com' });
    semearConta(pool, { nome: 'Bia', email: 'bia@exemplo.com' });
    const { base } = await iniciarApi(t, pool);
    const cookieAna = await login(base, 'ana@exemplo.com');
    const cookieBia = await login(base, 'bia@exemplo.com');
    const data = proximaDataSemana(1);

    async function criarPet(cookie, nome) {
        const resposta = await post(base, '/api/pets', {
            nome, especie: 'Cachorro'
        }, cookie);
        assert.equal(resposta.status, 201);
        return (await resposta.json()).pet;
    }

    // Sem login e sem agendamentos: 08:00–17:00, tudo livre.
    const livre = await consultarDisponibilidade(base, 'Banho e tosa', data);
    assert.equal(livre.status, 200);
    assert.equal(livre.corpo.horarios.length, 10);
    assert.equal(livre.corpo.horarios[0].horario, '08:00');
    assert.equal(livre.corpo.horarios[9].horario, '17:00');
    assert.ok(livre.corpo.horarios.every(item => item.ocupado === false));

    // Ana agenda Banho e tosa às 10:00; o horário passa a ocupado.
    const petAna = await criarPet(cookieAna, 'Thor');
    const criado = await post(base, '/api/agendamentos', {
        pet_id: petAna.id,
        servico: 'Banho e tosa',
        data_hora: `${data}T10:00:00`
    }, cookieAna);
    assert.equal(criado.status, 201);
    const agendamento = (await criado.json()).agendamento;

    const ocupado = await consultarDisponibilidade(
        base, 'Banho e tosa', data
    );
    const dez = ocupado.corpo.horarios.find(i => i.horario === '10:00');
    const onze = ocupado.corpo.horarios.find(i => i.horario === '11:00');
    assert.equal(dez.ocupado, true);
    assert.equal(onze.ocupado, false);
    // Nenhum dado de cliente/pet vaza na resposta pública.
    assert.equal(JSON.stringify(ocupado.corpo).includes('Thor'), false);
    assert.equal(JSON.stringify(ocupado.corpo).includes('ana@'), false);

    // Outro serviço no mesmo horário continua livre.
    const outro = await consultarDisponibilidade(base, 'Vacinação', data);
    assert.equal(
        outro.corpo.horarios.find(i => i.horario === '10:00').ocupado,
        false
    );

    // Bia agenda Vacinação às 10:00 sem choque com o Banho e tosa.
    const petBia = await criarPet(cookieBia, 'Mel');
    const criadoBia = await post(base, '/api/agendamentos', {
        pet_id: petBia.id,
        servico: 'Vacinação',
        data_hora: `${data}T10:00:00`
    }, cookieBia);
    assert.equal(criadoBia.status, 201);

    // Cancelar libera o horário de novo.
    const cancelar = await patch(
        base, `/api/agendamentos/${agendamento.id}/cancelar`, {}, cookieAna
    );
    assert.equal(cancelar.status, 200);

    const liberado = await consultarDisponibilidade(
        base, 'Banho e tosa', data
    );
    assert.equal(
        liberado.corpo.horarios.find(i => i.horario === '10:00').ocupado,
        false
    );
});

test('disponibilidade: domingo sem horários e validações', async (t) => {
    const { base } = await iniciarApi(t, new PoolFake());

    const domingo = await consultarDisponibilidade(
        base, 'Banho', proximaDataSemana(0)
    );
    assert.equal(domingo.status, 200);
    assert.deepEqual(domingo.corpo.horarios, []);
    assert.match(domingo.corpo.aviso, /domingos/);

    const servicoInvalido = await consultarDisponibilidade(
        base, 'Táxi pet', proximaDataSemana(1)
    );
    assert.equal(servicoInvalido.status, 400);

    const dataInvalida = await consultarDisponibilidade(
        base, 'Banho', '2026-02-31'
    );
    assert.equal(dataInvalida.status, 400);

    const semData = await get(
        base, '/api/agendamentos/disponibilidade?servico=Banho'
    );
    assert.equal(semData.status, 400);
});


// ---------- foto do pet ----------

// Imagens de verdade (1x1): desde a migração 015 a foto é
// conferida pelos magic bytes e dimensões, não só pelo prefixo.
const FOTO_PET = 'data:image/jpeg;base64,' +
    '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////' +
    '////////////////////////////////////////////////////////////' +
    '2wBDAf//////////////////////////////////////////////////////' +
    '////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QA' +
    'FAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAU' +
    'AQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwD' +
    'AQACEQMRAD8AvwH/2Q==';
const FOTO_PET_NOVA = 'data:image/png;base64,' +
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8' +
    'Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';

test('foto do pet: salvar, trocar, remover e ler de volta', async (t) => {
    const { base, cookieAna, cookieDono } = await montarEquipe(t);

    const criado = await post(base, '/api/pets', {
        nome: 'Thor', especie: 'Cachorro', foto_url: FOTO_PET
    }, cookieAna);
    assert.equal(criado.status, 201);
    const pet = (await criado.json()).pet;
    assert.equal(pet.foto_url, FOTO_PET);

    const lista = await get(base, '/api/pets', cookieAna);
    assert.equal((await lista.json()).pets[0].foto_url, FOTO_PET);

    // Trocar a foto quando quiser.
    const trocado = await patch(base, `/api/pets/${pet.id}`, {
        foto_url: FOTO_PET_NOVA
    }, cookieAna);
    assert.equal(trocado.status, 200);
    assert.equal((await trocado.json()).pet.foto_url, FOTO_PET_NOVA);

    // A equipe vê a foto na lista de pets.
    const listaEquipe = await get(base, '/api/admin/pets', cookieDono);
    assert.equal(
        (await listaEquipe.json()).pets[0].foto_url, FOTO_PET_NOVA);

    // Remover com null.
    const removido = await patch(base, `/api/pets/${pet.id}`, {
        foto_url: null
    }, cookieAna);
    assert.equal(removido.status, 200);
    assert.equal((await removido.json()).pet.foto_url, null);
});

test('foto do pet: formato/tamanho inválidos e pet alheio', async (t) => {
    const pool = new PoolFake();
    semearConta(pool, { nome: 'Ana', email: 'ana@exemplo.com' });
    semearConta(pool, { nome: 'Bia', email: 'bia@exemplo.com' });
    const { base } = await iniciarApi(t, pool);
    const cookieAna = await login(base, 'ana@exemplo.com');
    const cookieBia = await login(base, 'bia@exemplo.com');

    for (const foto_url of [
        'https://exemplo.com/foto.jpg',
        'data:image/gif;base64,R0lGODlhAQABAAAAADs=',
        'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
        'data:image/jpeg;base64,' + 'A'.repeat(401 * 1024)
    ]) {
        const resposta = await post(base, '/api/pets', {
            nome: 'Thor', especie: 'Cachorro', foto_url
        }, cookieAna);
        assert.equal(resposta.status, 400, foto_url.slice(0, 40));
    }

    const criado = await post(base, '/api/pets', {
        nome: 'Thor', especie: 'Cachorro', foto_url: FOTO_PET
    }, cookieAna);
    const pet = (await criado.json()).pet;

    // Outro cliente não troca nem remove a foto do pet alheio.
    const alheio = await patch(base, `/api/pets/${pet.id}`, {
        foto_url: FOTO_PET_NOVA
    }, cookieBia);
    assert.equal(alheio.status, 404);

    const leitura = await get(base, `/api/pets/${pet.id}`, cookieAna);
    assert.equal((await leitura.json()).pet.foto_url, FOTO_PET);
});


test('avatar do pet: modelo por raça salvo, trocado e validado', async (t) => {
    const { base, cookieAna, cookieDono } = await montarEquipe(t);

    const criado = await post(base, '/api/pets', {
        nome: 'Mel', especie: 'Cachorro', raca: 'Shih Tzu',
        avatar_modelo: 'cao-shih-tzu'
    }, cookieAna);
    assert.equal(criado.status, 201);
    const pet = (await criado.json()).pet;
    assert.equal(pet.avatar_modelo, 'cao-shih-tzu');
    assert.equal(pet.foto_url, null);

    // Foto e modelo coexistem; a exibição prioriza a foto.
    const comFoto = await patch(base, `/api/pets/${pet.id}`, {
        foto_url: FOTO_PET
    }, cookieAna);
    const petComFoto = (await comFoto.json()).pet;
    assert.equal(petComFoto.foto_url, FOTO_PET);
    assert.equal(petComFoto.avatar_modelo, 'cao-shih-tzu');

    // Trocar e remover o modelo.
    const trocado = await patch(base, `/api/pets/${pet.id}`, {
        avatar_modelo: 'cao-srd'
    }, cookieAna);
    assert.equal((await trocado.json()).pet.avatar_modelo, 'cao-srd');
    const removido = await patch(base, `/api/pets/${pet.id}`, {
        avatar_modelo: null
    }, cookieAna);
    assert.equal((await removido.json()).pet.avatar_modelo, null);

    // Modelo fora da lista é rejeitado.
    const invalido = await post(base, '/api/pets', {
        nome: 'Rex', especie: 'Cachorro',
        avatar_modelo: 'cao-inventado'
    }, cookieAna);
    assert.equal(invalido.status, 400);

    // Equipe lê o modelo na lista de pets.
    await patch(base, `/api/pets/${pet.id}`, {
        avatar_modelo: 'cao-shih-tzu'
    }, cookieAna);
    const listaEquipe = await get(base, '/api/admin/pets', cookieDono);
    assert.equal(
        (await listaEquipe.json()).pets[0].avatar_modelo, 'cao-shih-tzu');
});
