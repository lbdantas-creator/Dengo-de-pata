// Testes do acesso do veterinário + WhatsApp oficial
// (migração 016), com o mesmo banco falso (ids string, como o pg).
//
// Cobertura: cadastro whatsapp/crmv/link e o que cada papel vê;
// criar/desativar/redefinir acesso só pela dona; permissões
// cruzadas da área do veterinário, do clínico do tutor e da
// Central; agenda/pontos; prontuário/receita/arquivo/download
// com revisão e magic bytes; consentimento de lembretes; janelas
// 24h/1h com catch-up e atraso; link padrão/por consulta e link
// atualizado; webhook com assinatura e deduplicação; token de
// confirmação idempotente; sem credenciais/consentimento/número
// nada finge envio; confirmação avisa veterinário, proprietária
// e equipe sem duplicar.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const { criarApp } = require('../app');
const { PoolFake } = require('./pool-fake');
const {
    VERSAO_PADRAO_WHATSAPP_API,
    configuracaoWhatsapp,
    processarWhatsapp,
    assinarToken,
    enfileirarMensagem
} = require('../utils/whatsapp');

const ORIGEM = 'https://landing-pet-kappa.vercel.app';
const SENHA = 'senha-segura';

const ENV_WHATSAPP = {
    WHATSAPP_API_TOKEN: 'token-de-teste',
    WHATSAPP_PHONE_NUMBER_ID: '123456789',
    WHATSAPP_BUSINESS_ACCOUNT_ID: '987654321',
    WHATSAPP_APP_SECRET: 'segredo-do-app-teste',
    WHATSAPP_WEBHOOK_VERIFY_TOKEN: 'verifica-teste',
    WHATSAPP_TEMPLATE_LEMBRETE_24H: 'lembrete_24h',
    WHATSAPP_TEMPLATE_LEMBRETE_1H_PRESENCIAL: 'lembrete_1h_presencial',
    WHATSAPP_TEMPLATE_LEMBRETE_1H_TELECONSULTA: 'lembrete_1h_tele',
    WHATSAPP_TEMPLATE_LEMBRETE_1H_TELECONSULTA_SEM_LINK:
        'lembrete_1h_tele_sem_link',
    WHATSAPP_TEMPLATE_PRESENCA_CONFIRMADA_VETERINARIO:
        'presenca_veterinario',
    WHATSAPP_TEMPLATE_PRESENCA_CONFIRMADA_PROPRIETARIO:
        'presenca_proprietario',
    WHATSAPP_PROPRIETARIO_NUMERO: '5574999990000',
    WHATSAPP_NUMERO_REMETENTE: '5574981119595',
    WHATSAPP_CONFIRMACAO_SEGREDO:
        'segredo-confirmacao-teste-1234567890',
    WHATSAPP_CRON_SEGREDO: 'segredo-cron-teste'
};

function fetchFake({ falhar = false } = {}) {
    const chamadas = [];
    const fetchImpl = async (url, opcoes) => {
        chamadas.push({
            url,
            corpo: JSON.parse(opcoes.body),
            autorizacao: opcoes.headers.Authorization
        });
        if (falhar) {
            return {
                ok: false,
                status: 400,
                json: async () => ({
                    error: {
                        code: 132000,
                        message: 'Template não existe (teste)'
                    }
                })
            };
        }
        return {
            ok: true,
            status: 200,
            json: async () => ({
                messages: [{ id: `wamid.${chamadas.length}` }]
            })
        };
    };
    return { chamadas, fetchImpl };
}

async function iniciarApi(t, pool = new PoolFake(), opcoes = {}) {
    const servidor = criarApp({
        pool,
        whatsappEnv: opcoes.env ?? ENV_WHATSAPP,
        whatsappFetch: opcoes.fetchImpl ?? fetchFake().fetchImpl
    }).listen(0);
    t.after(() => new Promise(resolve => servidor.close(resolve)));
    const { port } = servidor.address();
    return { base: `http://127.0.0.1:${port}`, pool };
}

function requisicao(base, metodo, caminho, {
    corpo,
    cookie,
    headers = {},
    corpoBruto
} = {}) {
    return fetch(`${base}${caminho}`, {
        method: metodo,
        redirect: 'manual',
        headers: {
            ...(corpoBruto === undefined
                ? { 'Content-Type': 'application/json' }
                : {}),
            Origin: ORIGEM,
            ...(cookie ? { Cookie: cookie } : {}),
            ...headers
        },
        body: corpoBruto !== undefined
            ? corpoBruto
            : corpo === undefined
                ? undefined
                : JSON.stringify(corpo)
    });
}

const post = (base, caminho, corpo, cookie) =>
    requisicao(base, 'POST', caminho, { corpo, cookie });
const patch = (base, caminho, corpo, cookie) =>
    requisicao(base, 'PATCH', caminho, { corpo, cookie });
const get = (base, caminho, cookie) =>
    requisicao(base, 'GET', caminho, { cookie });

function semearConta(pool, {
    nome,
    email,
    role = 'cliente',
    whatsapp = '71999998888',
    veterinarianId = null
}) {
    const conta = {
        id: pool.novoId('clientes'),
        full_name: nome,
        cpf: null,
        cpf_hash: null,
        cpf_ultimos_digitos: null,
        email,
        password_hash: bcrypt.hashSync(SENHA, 4),
        whatsapp,
        role,
        veterinarian_id: veterinarianId,
        ativo: true,
        email_verificado_em: new Date(),
        anonimizado_em: null,
        created_at: new Date()
    };
    pool.clientes.push(conta);
    return conta;
}

// Sessão direta no banco falso (evita gastar o limite de login
// nos testes que não são de login).
function cookiePara(pool, conta) {
    const token = crypto.randomBytes(32).toString('hex');
    pool.sessoes.push({
        customer_id: conta.id,
        token_hash: crypto.createHash('sha256')
            .update(token).digest('hex'),
        expires_at: new Date(Date.now() + 7 * 24 * 3600 * 1000)
    });
    return `dengo_session=${token}`;
}

async function login(base, email, senha = SENHA) {
    const resposta = await post(base, '/api/auth/login', {
        email,
        senha
    });
    assert.equal(resposta.status, 200, `login de ${email}`);
    const corpo = await resposta.json();
    return {
        cookie: resposta.headers.get('set-cookie').split(';')[0],
        cliente: corpo.cliente
    };
}

function semearVeterinario(pool, dados = {}) {
    const veterinario = {
        id: pool.novoId('veterinarios'),
        nome: 'Dra. Marina Alves',
        especialidade: 'Clínica geral',
        valor_consulta_centavos: 12000,
        ativo: true,
        ordem: 0,
        modalidade: 'ambos',
        horarios: {},
        whatsapp: '71988887777',
        crmv: 'CRMV-BA 12345',
        link_teleconsulta_padrao: null,
        created_at: new Date(),
        updated_at: new Date(),
        ...dados
    };
    pool.veterinarios.push(veterinario);
    return veterinario;
}

function semearPet(pool, tutor, dados = {}) {
    const pet = {
        id: pool.novoId('pets'),
        customer_id: tutor.id,
        nome: 'Thor',
        especie: 'Cachorro',
        raca: 'Vira-lata',
        sexo: 'Macho',
        data_nascimento: null,
        peso_kg: 12.5,
        informacoes_saude: null,
        foto_url: null,
        avatar_modelo: null,
        ativo: true,
        created_at: new Date(),
        updated_at: new Date(),
        ...dados
    };
    pool.pets.push(pet);
    return pet;
}

function semearConsulta(pool, {
    tutor,
    pet,
    veterinario,
    dataHora,
    modalidade = 'presencial',
    status = 'confirmado',
    consentimento = true,
    link = null
}) {
    const consulta = {
        id: pool.novoId('agendamentos'),
        customer_id: tutor.id,
        pet_id: pet.id,
        servico: 'Consulta veterinária',
        data_hora: dataHora,
        status,
        observacoes: null,
        veterinario_id: veterinario ? veterinario.id : null,
        valor_consulta_centavos: 12000,
        valor_servico_centavos: 12000,
        modalidade_consulta: modalidade,
        link_teleconsulta: link,
        presenca_confirmada_em: null,
        presenca_confirmada_via: null,
        lembretes_whatsapp_consentidos: consentimento,
        lembretes_whatsapp_consentimento_em: consentimento
            ? new Date()
            : null,
        created_at: new Date(),
        updated_at: new Date()
    };
    pool.agendamentos.push(consulta);
    return consulta;
}

// Cenário completo semeado: dona, funcionária, tutora + pet,
// duas veterinárias com acesso e uma consulta de cada.
function montarCenario() {
    const pool = new PoolFake();
    const dona = semearConta(pool, {
        nome: 'Dona', email: 'dona@exemplo.com', role: 'dono'
    });
    const func = semearConta(pool, {
        nome: 'Funcionária',
        email: 'func@exemplo.com',
        role: 'funcionario'
    });
    const tutora = semearConta(pool, {
        nome: 'Ana Tutora', email: 'ana@exemplo.com'
    });
    const outraTutora = semearConta(pool, {
        nome: 'Bia Tutora', email: 'bia@exemplo.com'
    });
    const pet = semearPet(pool, tutora);
    const petOutra = semearPet(pool, outraTutora, { nome: 'Mel' });

    const marina = semearVeterinario(pool);
    const contaMarina = semearConta(pool, {
        nome: marina.nome,
        email: 'marina@exemplo.com',
        role: 'veterinario',
        whatsapp: marina.whatsapp,
        veterinarianId: marina.id
    });
    const carlos = semearVeterinario(pool, {
        nome: 'Dr. Carlos Lima',
        especialidade: 'Dermatologia',
        whatsapp: '71977776666'
    });
    const contaCarlos = semearConta(pool, {
        nome: carlos.nome,
        email: 'carlos@exemplo.com',
        role: 'veterinario',
        whatsapp: carlos.whatsapp,
        veterinarianId: carlos.id
    });

    const consulta = semearConsulta(pool, {
        tutor: tutora,
        pet,
        veterinario: marina,
        dataHora: new Date(Date.now() + 3 * 24 * 3600 * 1000),
        modalidade: 'teleconsulta'
    });
    const consultaCarlos = semearConsulta(pool, {
        tutor: outraTutora,
        pet: petOutra,
        veterinario: carlos,
        dataHora: new Date(Date.now() + 3 * 24 * 3600 * 1000 + 3600000)
    });

    return {
        pool,
        dona,
        func,
        tutora,
        outraTutora,
        pet,
        petOutra,
        marina,
        contaMarina,
        carlos,
        contaCarlos,
        consulta,
        consultaCarlos,
        cookieDona: cookiePara(pool, dona),
        cookieFunc: cookiePara(pool, func),
        cookieTutora: cookiePara(pool, tutora),
        cookieOutra: cookiePara(pool, outraTutora),
        cookieMarina: cookiePara(pool, contaMarina),
        cookieCarlos: cookiePara(pool, contaCarlos)
    };
}

function proximoDiaUtil(horaSalvador = 10, diasMinimos = 3) {
    const agora = new Date();
    for (let dias = diasMinimos; dias < 30; dias++) {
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
            return `${valor.year}-${valor.month}-${valor.day}` +
                `T${String(horaSalvador).padStart(2, '0')}:00:00`;
        }
    }
    throw new Error('dia útil não encontrado');
}

const PDF_BASE64 = Buffer.concat([
    Buffer.from('%PDF-1.4\n'),
    Buffer.alloc(200, 65)
]).toString('base64');

test('versão da Graph API é determinística e configurável', () => {
    assert.equal(VERSAO_PADRAO_WHATSAPP_API, 'v27.0');
    assert.equal(
        configuracaoWhatsapp({}).versao,
        VERSAO_PADRAO_WHATSAPP_API
    );
    assert.equal(
        configuracaoWhatsapp({
            WHATSAPP_API_VERSAO: 'v21.0'
        }).versao,
        'v21.0'
    );
});

test('cadastro do veterinário: whatsapp/crmv/link e quem vê o quê', async (t) => {
    const c = montarCenario();
    const { base } = await iniciarApi(t, c.pool);

    const criada = await post(base, '/api/admin/veterinarios', {
        nome: 'Dra. Paula Reis',
        especialidade: 'Nutrição',
        valor_consulta_centavos: 13000,
        whatsapp: '(71) 96666-5555',
        crmv: 'CRMV-BA 9999',
        link_teleconsulta_padrao: 'https://meet.exemplo.com/paula'
    }, c.cookieDona);
    assert.equal(criada.status, 201);
    const paula = (await criada.json()).veterinario;
    assert.equal(paula.whatsapp, '(71) 96666-5555');
    assert.equal(paula.crmv, 'CRMV-BA 9999');
    assert.equal(
        paula.link_teleconsulta_padrao,
        'https://meet.exemplo.com/paula'
    );
    assert.equal(paula.acesso, null);

    // Link fora de https e WhatsApp inválido são recusados.
    const linkRuim = await post(base, '/api/admin/veterinarios', {
        nome: 'Dr. X',
        especialidade: 'Geral',
        valor_consulta_centavos: 10000,
        link_teleconsulta_padrao: 'http://meet.exemplo.com/x'
    }, c.cookieDona);
    assert.equal(linkRuim.status, 400);

    const whatsRuim = await patch(
        base, `/api/admin/veterinarios/${paula.id}`,
        { whatsapp: '123' }, c.cookieDona
    );
    assert.equal(whatsRuim.status, 400);

    // Vitrine pública: crmv pode, whatsapp/link nunca.
    const publica = await get(base, '/api/veterinarios');
    const paulaPublica = (await publica.json()).veterinarios
        .find(v => v.id === paula.id);
    assert.equal(paulaPublica.crmv, 'CRMV-BA 9999');
    assert.equal('whatsapp' in paulaPublica, false);
    assert.equal('link_teleconsulta_padrao' in paulaPublica, false);
    assert.equal('acesso' in paulaPublica, false);

    // Funcionário: operacional, sem whatsapp/link/acesso.
    const listaFunc = await get(
        base, '/api/admin/veterinarios', c.cookieFunc
    );
    const paulaFunc = (await listaFunc.json()).veterinarios
        .find(v => v.id === paula.id);
    assert.equal(paulaFunc.crmv, 'CRMV-BA 9999');
    assert.equal('whatsapp' in paulaFunc, false);
    assert.equal('acesso' in paulaFunc, false);

    // Dona vê tudo, inclusive o acesso da Marina já semeado.
    const listaDona = await get(
        base, '/api/admin/veterinarios', c.cookieDona
    );
    const veterinarios = (await listaDona.json()).veterinarios;
    const marinaDona = veterinarios.find(v => v.id === c.marina.id);
    assert.equal(marinaDona.whatsapp, '71988887777');
    assert.deepEqual(marinaDona.acesso, {
        customer_id: c.contaMarina.id,
        email: 'marina@exemplo.com',
        ativo: true
    });

    // Funcionário não cadastra/edita veterinário.
    const funcCria = await post(base, '/api/admin/veterinarios', {
        nome: 'Dr. Y',
        especialidade: 'Geral',
        valor_consulta_centavos: 10000
    }, c.cookieFunc);
    assert.equal(funcCria.status, 403);
});

test('acesso do veterinário: criar, duplicar, desativar, redefinir', async (t) => {
    const pool = new PoolFake();
    const dona = semearConta(pool, {
        nome: 'Dona', email: 'dona@exemplo.com', role: 'dono'
    });
    const func = semearConta(pool, {
        nome: 'Funcionária',
        email: 'func@exemplo.com',
        role: 'funcionario'
    });
    const semWhats = semearVeterinario(pool, {
        nome: 'Dra. Sem Whats',
        whatsapp: null
    });
    const { base } = await iniciarApi(t, pool);
    const cookieDona = cookiePara(pool, dona);
    const cookieFunc = cookiePara(pool, func);

    // Sem WhatsApp no cadastro nem no corpo: não cria acesso.
    const semNumero = await post(
        base, `/api/admin/veterinarios/${semWhats.id}/acesso`,
        { email: 'sem@exemplo.com', senha: 'senha-inicial' },
        cookieDona
    );
    assert.equal(semNumero.status, 400);

    // Funcionário não cria acesso.
    const funcCria = await post(
        base, `/api/admin/veterinarios/${semWhats.id}/acesso`,
        {
            email: 'sem@exemplo.com',
            senha: 'senha-inicial',
            whatsapp: '71955554444'
        },
        cookieFunc
    );
    assert.equal(funcCria.status, 403);

    // Com WhatsApp no corpo: cria e grava no cadastro.
    const criado = await post(
        base, `/api/admin/veterinarios/${semWhats.id}/acesso`,
        {
            email: 'sem@exemplo.com',
            senha: 'senha-inicial',
            whatsapp: '71955554444'
        },
        cookieDona
    );
    assert.equal(criado.status, 201);
    const corpoCriado = await criado.json();
    assert.equal(corpoCriado.acesso.email, 'sem@exemplo.com');
    assert.equal(corpoCriado.veterinario.whatsapp, '71955554444');
    assert.equal(
        corpoCriado.veterinario.acesso.customer_id,
        corpoCriado.acesso.customer_id
    );

    // Segundo acesso para o mesmo veterinário: 409.
    const duplicado = await post(
        base, `/api/admin/veterinarios/${semWhats.id}/acesso`,
        { email: 'outro@exemplo.com', senha: 'senha-inicial' },
        cookieDona
    );
    assert.equal(duplicado.status, 409);

    // E-mail já usado em outro veterinário: 409.
    const outro = semearVeterinario(pool, {
        nome: 'Dr. Outro', whatsapp: '71944443333'
    });
    const emailDuplicado = await post(
        base, `/api/admin/veterinarios/${outro.id}/acesso`,
        { email: 'sem@exemplo.com', senha: 'senha-inicial' },
        cookieDona
    );
    assert.equal(emailDuplicado.status, 409);

    // Login devolve role, vínculo e o veterinário.
    const sessao = await login(base, 'sem@exemplo.com', 'senha-inicial');
    assert.equal(sessao.cliente.role, 'veterinario');
    assert.equal(sessao.cliente.veterinario_id, semWhats.id);
    assert.equal(sessao.cliente.veterinario.nome, 'Dra. Sem Whats');
    assert.equal(sessao.cliente.veterinario.whatsapp, '71955554444');
    assert.equal(sessao.cliente.email_verificado, true);

    const me = await get(base, '/api/auth/me', sessao.cookie);
    assert.equal(me.status, 200);
    assert.equal(
        (await me.json()).cliente.veterinario_id, semWhats.id
    );

    // Desativar apaga a sessão e bloqueia o login.
    const desativado = await patch(
        base, `/api/admin/veterinarios/${semWhats.id}/acesso`,
        { ativo: false }, cookieDona
    );
    assert.equal(desativado.status, 200);
    const meDepois = await get(base, '/api/auth/me', sessao.cookie);
    assert.equal(meDepois.status, 401);
    const loginDesativado = await post(base, '/api/auth/login', {
        email: 'sem@exemplo.com', senha: 'senha-inicial'
    });
    assert.equal(loginDesativado.status, 403);

    // Reativar e redefinir a senha (sessões caem de novo).
    await patch(
        base, `/api/admin/veterinarios/${semWhats.id}/acesso`,
        { ativo: true }, cookieDona
    );
    const sessao2 = await login(
        base, 'sem@exemplo.com', 'senha-inicial'
    );
    const redefinida = await post(
        base,
        `/api/admin/veterinarios/${semWhats.id}/acesso/redefinir-senha`,
        { senha: 'senha-nova-123' },
        cookieDona
    );
    assert.equal(redefinida.status, 200);
    const meAntigo = await get(base, '/api/auth/me', sessao2.cookie);
    assert.equal(meAntigo.status, 401);

    const loginSenhaAntiga = await post(base, '/api/auth/login', {
        email: 'sem@exemplo.com', senha: 'senha-inicial'
    });
    assert.equal(loginSenhaAntiga.status, 401);
    const sessao3 = await login(
        base, 'sem@exemplo.com', 'senha-nova-123'
    );
    assert.equal(sessao3.cliente.role, 'veterinario');
});

test('permissões cruzadas: veterinário, tutor, funcionário e dona', async (t) => {
    const c = montarCenario();
    const { base } = await iniciarApi(t, c.pool);

    // Sem login 401; papéis errados 403 na área do veterinário.
    assert.equal((await get(base, '/api/veterinario/agenda')).status, 401);
    for (const cookie of [c.cookieTutora, c.cookieFunc, c.cookieDona]) {
        const resposta = await get(base, '/api/veterinario/agenda', cookie);
        assert.equal(resposta.status, 403);
    }

    // Marina vê a agenda dela; a consulta do Carlos não aparece.
    const agenda = await get(base, '/api/veterinario/agenda', c.cookieMarina);
    assert.equal(agenda.status, 200);
    const agendamentos = (await agenda.json()).agendamentos;
    assert.deepEqual(
        agendamentos.map(a => a.id), [c.consulta.id]
    );
    assert.equal(agendamentos[0].pet.nome, 'Thor');
    assert.equal(agendamentos[0].cliente.full_name, 'Ana Tutora');

    // Acesso cruzado responde 404 em tudo.
    const cruzados = [
        await patch(
            base,
            `/api/veterinario/agenda/${c.consultaCarlos.id}/status`,
            { status: 'concluido' }, c.cookieMarina
        ),
        await patch(
            base,
            `/api/veterinario/agenda/${c.consultaCarlos.id}/link-teleconsulta`,
            { link_teleconsulta: 'https://meet.exemplo.com/x' },
            c.cookieMarina
        ),
        await get(
            base, `/api/veterinario/pacientes/${c.petOutra.id}`,
            c.cookieMarina
        ),
        await post(
            base,
            `/api/veterinario/pacientes/${c.petOutra.id}/prontuarios`,
            {
                appointment_id: c.consultaCarlos.id,
                motivo: 'Consulta'
            },
            c.cookieMarina
        )
    ];
    for (const resposta of cruzados) {
        assert.equal(resposta.status, 404);
    }

    // Pacientes da Marina: só o Thor, com contagens.
    const pacientes = await get(
        base, '/api/veterinario/pacientes', c.cookieMarina
    );
    const lista = (await pacientes.json()).pacientes;
    assert.equal(lista.length, 1);
    assert.equal(lista[0].nome, 'Thor');
    assert.equal(lista[0].total_consultas, 1);
    assert.ok(lista[0].proxima_consulta_em);

    // Clínico do tutor: só a tutora dona; os demais papéis 403.
    for (const cookie of [c.cookieFunc, c.cookieDona, c.cookieMarina]) {
        const resposta = await get(
            base, `/api/clinico/pets/${c.pet.id}`, cookie
        );
        assert.equal(resposta.status, 403);
    }
    const outra = await get(
        base, `/api/clinico/pets/${c.pet.id}`, c.cookieOutra
    );
    assert.equal(outra.status, 404);

    // Central clínica: só a dona.
    const funcClinico = await get(
        base, `/api/admin/clinico/pets/${c.pet.id}`, c.cookieFunc
    );
    assert.equal(funcClinico.status, 403);
    const donaClinico = await get(
        base, `/api/admin/clinico/pets/${c.pet.id}`, c.cookieDona
    );
    assert.equal(donaClinico.status, 200);
});

test('agenda do veterinário: status, pontos, notificação e lembretes', async (t) => {
    const c = montarCenario();
    const { base } = await iniciarApi(t, c.pool);

    // Lembrete pendente da consulta é cancelado ao concluir.
    await enfileirarMensagem(c.pool, {
        chaveIdempotencia: `lembrete_1h:${c.consulta.id}`,
        tipo: 'lembrete_1h',
        appointmentId: c.consulta.id,
        destinatarioTipo: 'cliente',
        numeroDestino: '5571999998888'
    });

    // Transição inválida: confirmado não volta para aguardando.
    const invalida = await patch(
        base, `/api/veterinario/agenda/${c.consulta.id}/status`,
        { status: 'aguardando_confirmacao' }, c.cookieMarina
    );
    assert.equal(invalida.status, 409);

    const concluida = await patch(
        base, `/api/veterinario/agenda/${c.consulta.id}/status`,
        { status: 'concluido' }, c.cookieMarina
    );
    assert.equal(concluida.status, 200);
    assert.equal(
        (await concluida.json()).agendamento.status, 'concluido'
    );

    const lembrete = c.pool.whatsappMensagens.find(
        m => m.tipo === 'lembrete_1h'
    );
    assert.equal(lembrete.status, 'cancelado');

    // Pontos da consulta concluída: R$ 120 = 120 pontos no saldo.
    const pontos = await get(base, '/api/pontos', c.cookieTutora);
    assert.equal((await pontos.json()).pontos.saldo, 120);

    // Tutora foi notificada da conclusão.
    const notificacoes = await get(
        base, '/api/notificacoes', c.cookieTutora
    );
    const tipos = (await notificacoes.json()).notificacoes
        .map(n => n.tipo);
    assert.ok(tipos.includes('agendamento_concluido'));

    // Repetir a conclusão: 409, sem creditar de novo.
    const repetida = await patch(
        base, `/api/veterinario/agenda/${c.consulta.id}/status`,
        { status: 'concluido' }, c.cookieMarina
    );
    assert.equal(repetida.status, 409);
    const pontosDepois = await get(base, '/api/pontos', c.cookieTutora);
    assert.equal((await pontosDepois.json()).pontos.saldo, 120);
});

test('prontuário, receita e arquivo com revisão, download e sigilo', async (t) => {
    const c = montarCenario();
    const { base } = await iniciarApi(t, c.pool);

    // Prontuário com observação interna.
    const criado = await post(
        base, `/api/veterinario/pacientes/${c.pet.id}/prontuarios`,
        {
            appointment_id: c.consulta.id,
            motivo: 'Check-up anual',
            observacoes_exame: 'Peso estável',
            diagnostico: 'Saudável',
            conduta: 'Vacina em dia',
            retorno_recomendado: '6 meses',
            observacao_interna: 'Tutor ansioso, explicar devagar'
        },
        c.cookieMarina
    );
    assert.equal(criado.status, 201);
    const prontuario = (await criado.json()).prontuario;
    assert.equal(
        prontuario.observacao_interna,
        'Tutor ansioso, explicar devagar'
    );
    assert.equal(prontuario.versao, 1);

    // Um prontuário por consulta.
    const duplicado = await post(
        base, `/api/veterinario/pacientes/${c.pet.id}/prontuarios`,
        { appointment_id: c.consulta.id, motivo: 'Outro' },
        c.cookieMarina
    );
    assert.equal(duplicado.status, 409);

    // Editar grava revisão com a foto anterior e sobe a versão.
    const editado = await patch(
        base, `/api/veterinario/prontuarios/${prontuario.id}`,
        { diagnostico: 'Saudável, leve sobrepeso' },
        c.cookieMarina
    );
    assert.equal(editado.status, 200);
    const prontuarioEditado = (await editado.json()).prontuario;
    assert.equal(prontuarioEditado.versao, 2);
    assert.equal(
        prontuarioEditado.diagnostico, 'Saudável, leve sobrepeso'
    );
    assert.equal(c.pool.prontuarioRevisoes.length, 1);
    assert.equal(
        c.pool.prontuarioRevisoes[0].snapshot.diagnostico, 'Saudável'
    );
    assert.equal(c.pool.prontuarioRevisoes[0].versao, 1);

    // Outro veterinário não edita o prontuário dela.
    const cruzado = await patch(
        base, `/api/veterinario/prontuarios/${prontuario.id}`,
        { diagnostico: 'Invadido' }, c.cookieCarlos
    );
    assert.equal(cruzado.status, 404);

    // Receita: itens validados (1 a 30, medicamento obrigatório).
    const receitaInvalida = await post(
        base, `/api/veterinario/pacientes/${c.pet.id}/receitas`,
        { appointment_id: c.consulta.id, itens: [] },
        c.cookieMarina
    );
    assert.equal(receitaInvalida.status, 400);

    const receitaCriada = await post(
        base, `/api/veterinario/pacientes/${c.pet.id}/receitas`,
        {
            appointment_id: c.consulta.id,
            orientacoes_gerais: 'Dar com comida',
            itens: [{
                medicamento: 'Dipirona 500mg',
                dose: '1 comprimido',
                frequencia: '12/12h',
                duracao: '3 dias',
                orientacoes: null
            }]
        },
        c.cookieMarina
    );
    assert.equal(receitaCriada.status, 201);
    const receita = (await receitaCriada.json()).receita;
    assert.equal(receita.itens[0].medicamento, 'Dipirona 500mg');

    const receitaEditada = await patch(
        base, `/api/veterinario/receitas/${receita.id}`,
        { orientacoes_gerais: 'Dar após a refeição' },
        c.cookieMarina
    );
    assert.equal((await receitaEditada.json()).receita.versao, 2);
    assert.equal(c.pool.receitaRevisoes.length, 1);
    assert.equal(
        c.pool.receitaRevisoes[0].snapshot.orientacoes_gerais,
        'Dar com comida'
    );

    // Arquivo PDF válido, ligado ao prontuário.
    const arquivoCriado = await post(
        base, `/api/veterinario/pacientes/${c.pet.id}/arquivos`,
        {
            appointment_id: c.consulta.id,
            prontuario_id: prontuario.id,
            titulo: 'Hemograma',
            nome_original: 'hemograma.pdf',
            mime_type: 'application/pdf',
            conteudo_base64: PDF_BASE64
        },
        c.cookieMarina
    );
    assert.equal(arquivoCriado.status, 201);
    const arquivo = (await arquivoCriado.json()).arquivo;
    assert.equal(arquivo.mime_type, 'application/pdf');
    assert.ok(arquivo.tamanho_bytes > 0);
    assert.equal('conteudo' in arquivo, false);

    // Magic bytes: PDF disfarçado de PNG é recusado; tipo fora da
    // lista também; acima de 5 MiB também.
    const disfarcado = await post(
        base, `/api/veterinario/pacientes/${c.pet.id}/arquivos`,
        {
            titulo: 'Foto',
            nome_original: 'foto.png',
            mime_type: 'image/png',
            conteudo_base64: PDF_BASE64
        },
        c.cookieMarina
    );
    assert.equal(disfarcado.status, 400);

    const tipoRuim = await post(
        base, `/api/veterinario/pacientes/${c.pet.id}/arquivos`,
        {
            titulo: 'Texto',
            nome_original: 'nota.txt',
            mime_type: 'text/plain',
            conteudo_base64: Buffer.from('oi').toString('base64')
        },
        c.cookieMarina
    );
    assert.equal(tipoRuim.status, 400);

    const grande = Buffer.concat([
        Buffer.from('%PDF-1.4\n'),
        Buffer.alloc(5 * 1024 * 1024, 66)
    ]).toString('base64');
    const arquivoGrande = await post(
        base, `/api/veterinario/pacientes/${c.pet.id}/arquivos`,
        {
            titulo: 'Grande',
            nome_original: 'grande.pdf',
            mime_type: 'application/pdf',
            conteudo_base64: grande
        },
        c.cookieMarina
    );
    assert.equal(arquivoGrande.status, 400);

    // Arquivo sem consulta, só por ser paciente dela: pode.
    const semConsulta = await post(
        base, `/api/veterinario/pacientes/${c.pet.id}/arquivos`,
        {
            titulo: 'Carteirinha',
            nome_original: 'carteirinha.pdf',
            mime_type: 'application/pdf',
            conteudo_base64: PDF_BASE64
        },
        c.cookieMarina
    );
    assert.equal(semConsulta.status, 201);

    // Download: veterinária dona, tutora e dona baixam o mesmo
    // binário; outro veterinário e outra tutora recebem 404.
    for (const [caminho, cookie] of [
        [`/api/veterinario/arquivos/${arquivo.id}/download`,
            c.cookieMarina],
        [`/api/clinico/arquivos/${arquivo.id}/download`,
            c.cookieTutora],
        [`/api/admin/clinico/arquivos/${arquivo.id}/download`,
            c.cookieDona]
    ]) {
        const download = await get(base, caminho, cookie);
        assert.equal(download.status, 200, caminho);
        assert.equal(
            download.headers.get('content-type'), 'application/pdf'
        );
        const bytes = Buffer.from(await download.arrayBuffer());
        assert.equal(bytes.toString('base64'), PDF_BASE64);
    }
    assert.equal(
        (await get(
            base,
            `/api/veterinario/arquivos/${arquivo.id}/download`,
            c.cookieCarlos
        )).status,
        404
    );
    assert.equal(
        (await get(
            base, `/api/clinico/arquivos/${arquivo.id}/download`,
            c.cookieOutra
        )).status,
        404
    );
    assert.equal(
        (await get(
            base,
            `/api/admin/clinico/arquivos/${arquivo.id}/download`,
            c.cookieFunc
        )).status,
        403
    );

    // Ficha da tutora: sem observação interna, com documentos.
    const fichaTutora = await get(
        base, `/api/clinico/pets/${c.pet.id}`, c.cookieTutora
    );
    const ficha = await fichaTutora.json();
    assert.equal(ficha.prontuarios.length, 1);
    assert.equal(
        'observacao_interna' in ficha.prontuarios[0], false
    );
    assert.equal(ficha.receitas.length, 1);
    assert.equal(ficha.arquivos.length, 2);

    // Ficha da dona: com observação interna.
    const fichaDona = await get(
        base, `/api/admin/clinico/pets/${c.pet.id}`, c.cookieDona
    );
    const fichaCompleta = await fichaDona.json();
    assert.equal(
        fichaCompleta.prontuarios[0].observacao_interna,
        'Tutor ansioso, explicar devagar'
    );

    // Tutora foi notificada dos três documentos, uma vez cada
    // criação (arquivo foram dois).
    const notificacoes = await get(
        base, '/api/notificacoes', c.cookieTutora
    );
    const tipos = (await notificacoes.json()).notificacoes
        .map(n => n.tipo);
    assert.equal(
        tipos.filter(tipo => tipo === 'prontuario_disponivel').length,
        1
    );
    assert.equal(
        tipos.filter(tipo => tipo === 'receita_disponivel').length, 1
    );
    assert.equal(
        tipos.filter(
            tipo => tipo === 'arquivo_clinico_disponivel'
        ).length,
        2
    );
});

test('consentimento de lembretes e link efetivo no agendamento', async (t) => {
    const c = montarCenario();
    // Link padrão da Marina para a teleconsulta.
    c.marina.link_teleconsulta_padrao =
        'https://meet.exemplo.com/marina';
    const { base } = await iniciarApi(t, c.pool);

    const agendada = await post(base, '/api/agendamentos', {
        pet_id: c.pet.id,
        servico: 'Consulta veterinária',
        data_hora: proximoDiaUtil(10),
        veterinario_id: c.marina.id,
        modalidade_consulta: 'teleconsulta',
        lembretes_whatsapp: true
    }, c.cookieTutora);
    assert.equal(agendada.status, 201);
    const agendamento = (await agendada.json()).agendamento;
    assert.equal(agendamento.lembretes_whatsapp_consentidos, true);
    assert.equal(
        agendamento.link_teleconsulta_efetivo,
        'https://meet.exemplo.com/marina'
    );
    assert.equal(agendamento.presenca_confirmada_em, null);

    const gravado = c.pool.agendamentos.find(
        a => a.id === agendamento.id
    );
    assert.ok(gravado.lembretes_whatsapp_consentimento_em);

    // Sem consentimento: padrão false.
    const semConsentimento = await post(base, '/api/agendamentos', {
        pet_id: c.pet.id,
        servico: 'Consulta veterinária',
        data_hora: proximoDiaUtil(11),
        veterinario_id: c.marina.id,
        modalidade_consulta: 'presencial'
    }, c.cookieTutora);
    assert.equal(semConsentimento.status, 201);
    const presencial = (await semConsentimento.json()).agendamento;
    assert.equal(presencial.lembretes_whatsapp_consentidos, false);
    assert.equal(presencial.link_teleconsulta_efetivo, null);

    // Outro serviço ignora o consentimento (não grava).
    const banho = await post(base, '/api/agendamentos', {
        pet_id: c.pet.id,
        servico: 'Banho',
        data_hora: proximoDiaUtil(14),
        lembretes_whatsapp: true
    }, c.cookieTutora);
    assert.equal(banho.status, 201);
    assert.equal(
        (await banho.json()).agendamento
            .lembretes_whatsapp_consentidos,
        false
    );

    // Tipo inválido responde 400.
    const invalido = await post(base, '/api/agendamentos', {
        pet_id: c.pet.id,
        servico: 'Consulta veterinária',
        data_hora: proximoDiaUtil(15),
        veterinario_id: c.marina.id,
        modalidade_consulta: 'presencial',
        lembretes_whatsapp: 'sim'
    }, c.cookieTutora);
    assert.equal(invalido.status, 400);

    // Listagem do tutor traz os campos novos.
    const lista = await get(base, '/api/agendamentos', c.cookieTutora);
    const tele = (await lista.json()).agendamentos
        .find(a => a.id === agendamento.id);
    assert.equal(
        tele.link_teleconsulta_efetivo,
        'https://meet.exemplo.com/marina'
    );
    assert.equal(tele.lembretes_whatsapp_consentidos, true);
});

test('link padrão, link da consulta e quem pode editar', async (t) => {
    const c = montarCenario();
    const { base } = await iniciarApi(t, c.pool);

    // Veterinária define o link padrão no perfil.
    const perfil = await patch(base, '/api/veterinario/perfil', {
        link_teleconsulta_padrao: 'https://meet.exemplo.com/padrao'
    }, c.cookieMarina);
    assert.equal(perfil.status, 200);
    assert.equal(
        (await perfil.json()).veterinario.link_teleconsulta_padrao,
        'https://meet.exemplo.com/padrao'
    );

    // Agenda mostra o efetivo vindo do padrão.
    let agenda = await get(
        base, '/api/veterinario/agenda', c.cookieMarina
    );
    assert.equal(
        (await agenda.json()).agendamentos[0]
            .link_teleconsulta_efetivo,
        'https://meet.exemplo.com/padrao'
    );

    // Link próprio da consulta prevalece; limpar volta ao padrão.
    const proprio = await patch(
        base,
        `/api/veterinario/agenda/${c.consulta.id}/link-teleconsulta`,
        { link_teleconsulta: 'https://meet.exemplo.com/consulta' },
        c.cookieMarina
    );
    assert.equal(
        (await proprio.json()).agendamento
            .link_teleconsulta_efetivo,
        'https://meet.exemplo.com/consulta'
    );

    const limpo = await patch(
        base,
        `/api/veterinario/agenda/${c.consulta.id}/link-teleconsulta`,
        { link_teleconsulta: null },
        c.cookieMarina
    );
    assert.equal(
        (await limpo.json()).agendamento.link_teleconsulta_efetivo,
        'https://meet.exemplo.com/padrao'
    );

    // Dona edita o link da consulta; funcionário não.
    const daDona = await patch(
        base,
        `/api/admin/agendamentos/${c.consulta.id}/link-teleconsulta`,
        { link_teleconsulta: 'https://meet.exemplo.com/dona' },
        c.cookieDona
    );
    assert.equal(daDona.status, 200);
    const doFunc = await patch(
        base,
        `/api/admin/agendamentos/${c.consulta.id}/link-teleconsulta`,
        { link_teleconsulta: 'https://meet.exemplo.com/func' },
        c.cookieFunc
    );
    assert.equal(doFunc.status, 403);

    // Consulta presencial não tem link.
    const presencial = await patch(
        base,
        `/api/admin/agendamentos/${c.consultaCarlos.id}/link-teleconsulta`,
        { link_teleconsulta: 'https://meet.exemplo.com/x' },
        c.cookieDona
    );
    assert.equal(presencial.status, 400);

    // Agenda da Central mostra presença, link e consentimento.
    const agendaCentral = await get(
        base, '/api/admin/agendamentos', c.cookieFunc
    );
    const item = (await agendaCentral.json()).agendamentos
        .find(a => a.id === c.consulta.id);
    assert.equal(
        item.link_teleconsulta_efetivo,
        'https://meet.exemplo.com/dona'
    );
    assert.equal(item.lembretes_whatsapp_consentidos, true);
    assert.equal(item.presenca_confirmada_em, null);
});

function cenarioWhatsapp({
    dataHora,
    modalidade = 'presencial',
    consentimento = true,
    tutorWhatsapp = '71999998888',
    vetWhatsapp = '71988887777',
    linkPadrao = null,
    link = null
}) {
    const pool = new PoolFake();
    const tutora = semearConta(pool, {
        nome: 'Ana Tutora',
        email: 'ana@exemplo.com',
        whatsapp: tutorWhatsapp
    });
    const pet = semearPet(pool, tutora);
    const marina = semearVeterinario(pool, {
        whatsapp: vetWhatsapp,
        link_teleconsulta_padrao: linkPadrao
    });
    const consulta = semearConsulta(pool, {
        tutor: tutora,
        pet,
        veterinario: marina,
        dataHora,
        modalidade,
        consentimento,
        link
    });
    return { pool, tutora, pet, marina, consulta };
}

test('lembrete 24h: janela, template, parâmetros e botões assinados', async () => {
    // Consulta segunda 21/12/2026 às 10:00 em Salvador.
    const consultaEm = new Date('2026-12-21T13:00:00Z');
    const { pool, consulta } = cenarioWhatsapp({
        dataHora: consultaEm
    });
    const { chamadas, fetchImpl } = fetchFake();

    // Antes da janela (T-25h): nada enfileira nem envia.
    let resumo = await processarWhatsapp(pool, {
        env: ENV_WHATSAPP,
        fetchImpl,
        agora: new Date(consultaEm.getTime() - 25 * 3600 * 1000)
    });
    assert.equal(resumo.enfileiradas, 0);
    assert.equal(chamadas.length, 0);

    // Dentro da janela (T-23h): envia o template de 24h.
    resumo = await processarWhatsapp(pool, {
        env: ENV_WHATSAPP,
        fetchImpl,
        agora: new Date(consultaEm.getTime() - 23 * 3600 * 1000)
    });
    assert.equal(resumo.enviadas, 1);
    assert.equal(chamadas.length, 1);

    const envio = chamadas[0];
    assert.equal(
        envio.url,
        'https://graph.facebook.com/' +
            `${VERSAO_PADRAO_WHATSAPP_API}/123456789/messages`
    );
    assert.equal(envio.autorizacao, 'Bearer token-de-teste');
    assert.equal(envio.corpo.to, '5571999998888');
    assert.equal(envio.corpo.template.name, 'lembrete_24h');
    assert.equal(envio.corpo.template.language.code, 'pt_BR');

    const componentes = envio.corpo.template.components;
    assert.deepEqual(
        componentes[0].parameters.map(p => p.text),
        [
            'Ana Tutora',
            'Thor',
            'Dra. Marina Alves',
            '21/12/2026',
            '10:00',
            'presencial no Shopping Barra, Salvador'
        ]
    );
    // Botão 0: resposta rápida com payload assinado; botão 1:
    // URL com o mesmo token de confirmação.
    assert.equal(componentes[1].sub_type, 'quick_reply');
    assert.equal(componentes[1].index, '0');
    assert.equal(componentes[2].sub_type, 'url');
    assert.equal(componentes[2].index, '1');
    const tokenBotao = componentes[1].parameters[0].payload;
    assert.equal(componentes[2].parameters[0].text, tokenBotao);
    assert.equal(tokenBotao.includes('Ana'), false);

    const linha = pool.whatsappMensagens.find(
        m => m.tipo === 'lembrete_24h'
    );
    assert.equal(linha.status, 'enviado');
    assert.equal(linha.provider_message_id, 'wamid.1');
    assert.equal(linha.appointment_id, consulta.id);

    // Processar de novo não duplica nem reenvia.
    resumo = await processarWhatsapp(pool, {
        env: ENV_WHATSAPP,
        fetchImpl,
        agora: new Date(consultaEm.getTime() - 22 * 3600 * 1000)
    });
    assert.equal(resumo.enviadas, 0);
    assert.equal(chamadas.length, 1);
    assert.equal(pool.whatsappMensagens.length, 1);
});

test('janelas 24h/1h: catch-up, atraso e lembrete de 1h presencial', async () => {
    const agora = new Date('2026-12-20T15:00:00Z');

    // Consulta em 90 minutos: 24h já atrasou, 1h ainda não abriu.
    const a = cenarioWhatsapp({
        dataHora: new Date(agora.getTime() + 90 * 60 * 1000)
    });
    const fakeA = fetchFake();
    let resumo = await processarWhatsapp(a.pool, {
        env: ENV_WHATSAPP, fetchImpl: fakeA.fetchImpl, agora
    });
    assert.equal(fakeA.chamadas.length, 0);
    assert.equal(
        a.pool.whatsappMensagens.find(m => m.tipo === 'lembrete_24h')
            .status,
        'nao_enviado_atrasado'
    );
    assert.equal(
        a.pool.whatsappMensagens.some(m => m.tipo === 'lembrete_1h'),
        false
    );

    // A 30 minutos: lembrete de 1h presencial sai, sem botões.
    resumo = await processarWhatsapp(a.pool, {
        env: ENV_WHATSAPP,
        fetchImpl: fakeA.fetchImpl,
        agora: new Date(agora.getTime() + 60 * 60 * 1000)
    });
    assert.equal(resumo.enviadas, 1);
    assert.equal(
        fakeA.chamadas[0].corpo.template.name,
        'lembrete_1h_presencial'
    );
    assert.equal(
        fakeA.chamadas[0].corpo.template.components.length, 1
    );

    // Catch-up: servidor acorda a 30 minutos da consulta; o 24h
    // registra atraso e o 1h ainda sai na janela.
    const b = cenarioWhatsapp({
        dataHora: new Date(agora.getTime() + 30 * 60 * 1000)
    });
    const fakeB = fetchFake();
    resumo = await processarWhatsapp(b.pool, {
        env: ENV_WHATSAPP, fetchImpl: fakeB.fetchImpl, agora
    });
    assert.equal(resumo.enviadas, 1);
    assert.equal(
        b.pool.whatsappMensagens.find(m => m.tipo === 'lembrete_24h')
            .status,
        'nao_enviado_atrasado'
    );
    assert.equal(
        b.pool.whatsappMensagens.find(m => m.tipo === 'lembrete_1h')
            .status,
        'enviado'
    );

    // Atraso total: a 3 minutos, nenhum dos dois sai.
    const c = cenarioWhatsapp({
        dataHora: new Date(agora.getTime() + 3 * 60 * 1000)
    });
    const fakeC = fetchFake();
    resumo = await processarWhatsapp(c.pool, {
        env: ENV_WHATSAPP, fetchImpl: fakeC.fetchImpl, agora
    });
    assert.equal(resumo.enviadas, 0);
    assert.equal(fakeC.chamadas.length, 0);
    assert.deepEqual(
        c.pool.whatsappMensagens.map(m => m.status).sort(),
        ['nao_enviado_atrasado', 'nao_enviado_atrasado']
    );
});

test('sem consentimento, sem número e sem credenciais não finge envio', async () => {
    const agora = new Date('2026-12-20T15:00:00Z');
    const em23h = new Date(agora.getTime() + 23 * 3600 * 1000);

    // Sem consentimento: registra o motivo uma vez, não envia.
    const semConsentimento = cenarioWhatsapp({
        dataHora: em23h, consentimento: false
    });
    const fake1 = fetchFake();
    await processarWhatsapp(semConsentimento.pool, {
        env: ENV_WHATSAPP, fetchImpl: fake1.fetchImpl, agora
    });
    await processarWhatsapp(semConsentimento.pool, {
        env: ENV_WHATSAPP, fetchImpl: fake1.fetchImpl, agora
    });
    assert.equal(fake1.chamadas.length, 0);
    assert.equal(semConsentimento.pool.whatsappMensagens.length, 1);
    assert.equal(
        semConsentimento.pool.whatsappMensagens[0].status,
        'nao_enviado_sem_consentimento'
    );

    // Sem número válido do tutor.
    const semNumero = cenarioWhatsapp({
        dataHora: em23h, tutorWhatsapp: '123'
    });
    const fake2 = fetchFake();
    await processarWhatsapp(semNumero.pool, {
        env: ENV_WHATSAPP, fetchImpl: fake2.fetchImpl, agora
    });
    assert.equal(fake2.chamadas.length, 0);
    assert.equal(
        semNumero.pool.whatsappMensagens[0].status,
        'nao_enviado_sem_numero'
    );

    // Sem credenciais: nao_enviado_configuracao com os nomes que
    // faltam; configurando depois, o scheduler retoma e envia.
    const semCredenciais = cenarioWhatsapp({ dataHora: em23h });
    const fake3 = fetchFake();
    await processarWhatsapp(semCredenciais.pool, {
        env: {}, fetchImpl: fake3.fetchImpl, agora
    });
    assert.equal(fake3.chamadas.length, 0);
    const linha = semCredenciais.pool.whatsappMensagens[0];
    assert.equal(linha.status, 'nao_enviado_configuracao');
    assert.match(linha.erro, /WHATSAPP_API_TOKEN/);
    assert.match(linha.erro, /WHATSAPP_TEMPLATE_LEMBRETE_24H/);

    const resumo = await processarWhatsapp(semCredenciais.pool, {
        env: ENV_WHATSAPP, fetchImpl: fake3.fetchImpl, agora
    });
    assert.equal(resumo.enviadas, 1);
    assert.equal(linha.status, 'enviado');
    assert.equal(fake3.chamadas.length, 1);

    // Recusa definitiva da Meta (400): falha sem nova tentativa.
    const recusada = cenarioWhatsapp({ dataHora: em23h });
    const fake4 = fetchFake({ falhar: true });
    await processarWhatsapp(recusada.pool, {
        env: ENV_WHATSAPP, fetchImpl: fake4.fetchImpl, agora
    });
    const linhaFalha = recusada.pool.whatsappMensagens[0];
    assert.equal(linhaFalha.status, 'falha');
    assert.match(linhaFalha.erro, /132000/);
    assert.equal(linhaFalha.proxima_tentativa_em, null);
    await processarWhatsapp(recusada.pool, {
        env: ENV_WHATSAPP, fetchImpl: fake4.fetchImpl, agora
    });
    assert.equal(fake4.chamadas.length, 1);
});

test('teleconsulta 1h: com link, sem link, link atualizado e redirect', async (t) => {
    const agora = new Date('2026-12-20T15:00:00Z');
    const em30min = new Date(agora.getTime() + 30 * 60 * 1000);

    // Com link padrão: template com botão URL assinado.
    const comLink = cenarioWhatsapp({
        dataHora: em30min,
        modalidade: 'teleconsulta',
        linkPadrao: 'https://meet.exemplo.com/marina'
    });
    const fake1 = fetchFake();
    await processarWhatsapp(comLink.pool, {
        env: ENV_WHATSAPP, fetchImpl: fake1.fetchImpl, agora
    });
    const envioTele = fake1.chamadas.find(
        chamada =>
            chamada.corpo.template.name === 'lembrete_1h_tele'
    );
    assert.ok(envioTele);
    const botao = envioTele.corpo.template.components[1];
    assert.equal(botao.sub_type, 'url');
    const tokenTele = botao.parameters[0].text;

    // O redirect usa o link mais recente: troca o padrão depois
    // do lembrete e o mesmo token cai no link novo.
    comLink.marina.link_teleconsulta_padrao =
        'https://meet.exemplo.com/novo';
    const { base } = await iniciarApi(t, comLink.pool);
    const redirect = await get(base, `/api/teleconsulta/${tokenTele}`);
    assert.equal(redirect.status, 302);
    assert.equal(
        redirect.headers.get('location'),
        'https://meet.exemplo.com/novo'
    );

    // Token adulterado e expirado não redirecionam.
    const adulterado = await get(
        base, `/api/teleconsulta/${tokenTele}x`
    );
    assert.equal(adulterado.status, 400);
    const expirado = assinarToken({
        tipo: 't',
        appointmentId: comLink.consulta.id,
        expiraEm: new Date(Date.now() - 1000)
    }, ENV_WHATSAPP.WHATSAPP_CONFIRMACAO_SEGREDO);
    assert.equal(
        (await get(base, `/api/teleconsulta/${expirado}`)).status,
        410
    );

    // Sem link: template sem botão + alerta para equipe/dona/vet.
    const semLink = cenarioWhatsapp({
        dataHora: em30min, modalidade: 'teleconsulta'
    });
    const fake2 = fetchFake();
    await processarWhatsapp(semLink.pool, {
        env: ENV_WHATSAPP, fetchImpl: fake2.fetchImpl, agora
    });
    const envioSemLink = fake2.chamadas.find(
        chamada => chamada.corpo.template.name ===
            'lembrete_1h_tele_sem_link'
    );
    assert.ok(envioSemLink);
    assert.equal(
        envioSemLink.corpo.template.components.length, 1
    );
    assert.deepEqual(
        semLink.pool.alertasInternos
            .map(a => a.destinatario_tipo).sort(),
        ['dono', 'equipe', 'veterinario']
    );

    // Token válido mas sem link: JSON honesto, sem redirect.
    const tokenSemLink = assinarToken({
        tipo: 't',
        appointmentId: semLink.consulta.id,
        expiraEm: new Date(Date.now() + 3600 * 1000)
    }, ENV_WHATSAPP.WHATSAPP_CONFIRMACAO_SEGREDO);
    const apiSemLink = await iniciarApi(t, semLink.pool);
    const respostaSemLink = await get(
        apiSemLink.base, `/api/teleconsulta/${tokenSemLink}`
    );
    assert.equal(respostaSemLink.status, 200);
    assert.equal(
        (await respostaSemLink.json()).link_disponivel, false
    );

    // Link cadastrado depois de enfileirar (sem credenciais na
    // primeira passada): o envio usa o template com link.
    const atualizado = cenarioWhatsapp({
        dataHora: em30min, modalidade: 'teleconsulta'
    });
    const fake3 = fetchFake();
    await processarWhatsapp(atualizado.pool, {
        env: {}, fetchImpl: fake3.fetchImpl, agora
    });
    const linha1h = atualizado.pool.whatsappMensagens
        .find(m => m.tipo === 'lembrete_1h');
    assert.equal(linha1h.variante, 'teleconsulta_sem_link');
    assert.equal(linha1h.status, 'nao_enviado_configuracao');

    atualizado.marina.link_teleconsulta_padrao =
        'https://meet.exemplo.com/depois';
    await processarWhatsapp(atualizado.pool, {
        env: ENV_WHATSAPP, fetchImpl: fake3.fetchImpl, agora
    });
    assert.equal(linha1h.variante, 'teleconsulta_com_link');
    assert.equal(linha1h.status, 'enviado');
    assert.ok(fake3.chamadas.some(
        chamada =>
            chamada.corpo.template.name === 'lembrete_1h_tele'
    ));
});

test('confirmar presença avisa veterinário, proprietária e equipe uma vez', async (t) => {
    const c = montarCenario();
    const fake = fetchFake();
    const { base } = await iniciarApi(t, c.pool, {
        fetchImpl: fake.fetchImpl
    });

    // Outra tutora não confirma a consulta alheia.
    const alheia = await post(
        base,
        `/api/agendamentos/${c.consulta.id}/confirmar-presenca`,
        {}, c.cookieOutra
    );
    assert.equal(alheia.status, 404);

    const confirmada = await post(
        base,
        `/api/agendamentos/${c.consulta.id}/confirmar-presenca`,
        {}, c.cookieTutora
    );
    assert.equal(confirmada.status, 200);
    const corpo = await confirmada.json();
    assert.equal(corpo.confirmada, true);
    assert.equal(corpo.ja_confirmada, false);
    assert.equal(
        corpo.agendamento.presenca_confirmada_via, 'clube'
    );

    // Alertas internos: equipe, dona e veterinária.
    assert.deepEqual(
        c.pool.alertasInternos.map(a => a.destinatario_tipo).sort(),
        ['dono', 'equipe', 'veterinario']
    );

    // Avisos enfileirados para veterinária e proprietária.
    assert.equal(c.pool.whatsappMensagens.length, 2);
    const paraVet = c.pool.whatsappMensagens.find(
        m => m.tipo === 'presenca_confirmada_veterinario'
    );
    const paraDona = c.pool.whatsappMensagens.find(
        m => m.tipo === 'presenca_confirmada_proprietario'
    );
    assert.equal(paraVet.numero_destino, '5571988887777');
    assert.equal(paraVet.status, 'pendente');
    assert.equal(paraDona.numero_destino, '5574999990000');
    assert.equal(paraDona.status, 'pendente');

    // Repetir não duplica alerta nem aviso.
    const repetida = await post(
        base,
        `/api/agendamentos/${c.consulta.id}/confirmar-presenca`,
        {}, c.cookieTutora
    );
    assert.equal(repetida.status, 200);
    assert.equal((await repetida.json()).ja_confirmada, true);
    assert.equal(c.pool.alertasInternos.length, 3);
    assert.equal(c.pool.whatsappMensagens.length, 2);

    // O scheduler envia os dois avisos com os templates certos.
    const resumo = await processarWhatsapp(c.pool, {
        env: ENV_WHATSAPP, fetchImpl: fake.fetchImpl
    });
    assert.equal(resumo.enviadas, 2);
    assert.deepEqual(
        fake.chamadas.map(chamada => chamada.corpo.template.name)
            .sort(),
        ['presenca_proprietario', 'presenca_veterinario']
    );
    assert.deepEqual(
        fake.chamadas.map(chamada => chamada.corpo.to).sort(),
        ['5571988887777', '5574999990000']
    );

    // Agenda da Central e da veterinária mostram a presença.
    const agendaCentral = await get(
        base, '/api/admin/agendamentos', c.cookieFunc
    );
    const itemCentral = (await agendaCentral.json()).agendamentos
        .find(a => a.id === c.consulta.id);
    assert.ok(itemCentral.presenca_confirmada_em);
    assert.equal(itemCentral.presenca_confirmada_via, 'clube');

    const agendaVet = await get(
        base, '/api/veterinario/agenda', c.cookieMarina
    );
    assert.equal(
        (await agendaVet.json()).agendamentos[0]
            .presenca_confirmada_via,
        'clube'
    );
});

test('confirmação pelo link do site é idempotente e valida o token', async (t) => {
    const c = montarCenario();
    const { base } = await iniciarApi(t, c.pool);

    const token = assinarToken({
        tipo: 'c',
        appointmentId: c.consulta.id,
        expiraEm: new Date(Date.now() + 3600 * 1000)
    }, ENV_WHATSAPP.WHATSAPP_CONFIRMACAO_SEGREDO);

    const primeira = await post(base, '/api/confirmacao-presenca', {
        token
    });
    assert.equal(primeira.status, 200);
    const corpo = await primeira.json();
    assert.equal(corpo.confirmada, true);
    assert.equal(corpo.ja_confirmada, false);
    assert.equal(corpo.consulta.pet_nome, 'Thor');
    assert.equal(c.pool.alertasInternos.length, 3);
    assert.equal(c.pool.whatsappMensagens.length, 2);

    const segunda = await post(base, '/api/confirmacao-presenca', {
        token
    });
    assert.equal(segunda.status, 200);
    assert.equal((await segunda.json()).ja_confirmada, true);
    assert.equal(c.pool.alertasInternos.length, 3);
    assert.equal(c.pool.whatsappMensagens.length, 2);
    assert.equal(
        c.pool.agendamentos.find(a => a.id === c.consulta.id)
            .presenca_confirmada_via,
        'link_confirmacao'
    );

    // Token adulterado, de outro tipo e expirado são recusados.
    const adulterado = await post(base, '/api/confirmacao-presenca', {
        token: `${token}x`
    });
    assert.equal(adulterado.status, 400);

    const tokenTele = assinarToken({
        tipo: 't',
        appointmentId: c.consulta.id,
        expiraEm: new Date(Date.now() + 3600 * 1000)
    }, ENV_WHATSAPP.WHATSAPP_CONFIRMACAO_SEGREDO);
    assert.equal(
        (await post(base, '/api/confirmacao-presenca', {
            token: tokenTele
        })).status,
        400
    );

    const expirado = assinarToken({
        tipo: 'c',
        appointmentId: c.consulta.id,
        expiraEm: new Date(Date.now() - 1000)
    }, ENV_WHATSAPP.WHATSAPP_CONFIRMACAO_SEGREDO);
    assert.equal(
        (await post(base, '/api/confirmacao-presenca', {
            token: expirado
        })).status,
        410
    );
});

test('webhook: verificação, assinatura, botão, status e deduplicação', async (t) => {
    const c = montarCenario();
    const { base } = await iniciarApi(t, c.pool);

    // Verificação da Meta.
    const verificacao = await get(
        base,
        '/api/whatsapp/webhook?hub.mode=subscribe' +
            '&hub.verify_token=verifica-teste&hub.challenge=abc123'
    );
    assert.equal(verificacao.status, 200);
    assert.equal(await verificacao.text(), 'abc123');

    const verificacaoRuim = await get(
        base,
        '/api/whatsapp/webhook?hub.mode=subscribe' +
            '&hub.verify_token=errado&hub.challenge=abc123'
    );
    assert.equal(verificacaoRuim.status, 403);

    const token = assinarToken({
        tipo: 'c',
        appointmentId: c.consulta.id,
        expiraEm: new Date(Date.now() + 3600 * 1000)
    }, ENV_WHATSAPP.WHATSAPP_CONFIRMACAO_SEGREDO);

    const payloadBotao = JSON.stringify({
        entry: [{
            changes: [{
                value: {
                    messages: [{
                        id: 'wamid.botao1',
                        from: '5571999998888',
                        type: 'button',
                        button: {
                            payload: token,
                            text: 'Confirmar presença'
                        }
                    }]
                }
            }]
        }]
    });

    const assinar = corpo => 'sha256=' + crypto
        .createHmac('sha256', ENV_WHATSAPP.WHATSAPP_APP_SECRET)
        .update(corpo)
        .digest('hex');

    // Assinatura inválida: 403 e nada confirma.
    const forjado = await requisicao(
        base, 'POST', '/api/whatsapp/webhook',
        {
            corpoBruto: payloadBotao,
            headers: {
                'Content-Type': 'application/json',
                'X-Hub-Signature-256': 'sha256=0000'
            }
        }
    );
    assert.equal(forjado.status, 403);
    assert.equal(c.pool.alertasInternos.length, 0);

    // Assinatura válida: botão confirma a presença.
    const valido = await requisicao(
        base, 'POST', '/api/whatsapp/webhook',
        {
            corpoBruto: payloadBotao,
            headers: {
                'Content-Type': 'application/json',
                'X-Hub-Signature-256': assinar(payloadBotao)
            }
        }
    );
    assert.equal(valido.status, 200);
    assert.equal(c.pool.alertasInternos.length, 3);
    assert.equal(c.pool.whatsappMensagens.length, 2);
    assert.equal(
        c.pool.agendamentos.find(a => a.id === c.consulta.id)
            .presenca_confirmada_via,
        'whatsapp_botao'
    );

    // Reenvio do mesmo evento (Meta): deduplicado, sem duplicar.
    const reenvio = await requisicao(
        base, 'POST', '/api/whatsapp/webhook',
        {
            corpoBruto: payloadBotao,
            headers: {
                'Content-Type': 'application/json',
                'X-Hub-Signature-256': assinar(payloadBotao)
            }
        }
    );
    assert.equal(reenvio.status, 200);
    assert.equal(c.pool.alertasInternos.length, 3);
    assert.equal(c.pool.whatsappMensagens.length, 2);
    assert.equal(c.pool.whatsappEventos.length, 1);

    // Status de entrega atualiza a outbox e não regride.
    const mensagem = c.pool.whatsappMensagens[0];
    mensagem.status = 'enviado';
    mensagem.provider_message_id = 'wamid.aviso1';

    const payloadStatus = status => JSON.stringify({
        entry: [{
            changes: [{
                value: {
                    statuses: [{
                        id: 'wamid.aviso1',
                        status,
                        recipient_id: '5571988887777'
                    }]
                }
            }]
        }]
    });

    for (const status of ['delivered', 'read', 'delivered']) {
        const corpo = payloadStatus(status);
        const resposta = await requisicao(
            base, 'POST', '/api/whatsapp/webhook',
            {
                corpoBruto: corpo,
                headers: {
                    'Content-Type': 'application/json',
                    'X-Hub-Signature-256': assinar(corpo)
                }
            }
        );
        assert.equal(resposta.status, 200);
    }
    assert.equal(mensagem.status, 'lido');
    assert.ok(mensagem.entregue_em);
    assert.ok(mensagem.lido_em);
});

test('webhook sem WHATSAPP_APP_SECRET recusa sem processar', async (t) => {
    const c = montarCenario();
    const envSemSegredo = { ...ENV_WHATSAPP };
    delete envSemSegredo.WHATSAPP_APP_SECRET;
    const { base } = await iniciarApi(t, c.pool, {
        env: envSemSegredo
    });

    const resposta = await requisicao(
        base, 'POST', '/api/whatsapp/webhook',
        {
            corpoBruto: JSON.stringify({ entry: [] }),
            headers: { 'Content-Type': 'application/json' }
        }
    );
    assert.equal(resposta.status, 403);
    assert.equal(c.pool.whatsappEventos.length, 0);
});

test('proprietária no mesmo número e veterinário sem WhatsApp', async (t) => {
    // Proprietária = remetente: não envia para o próprio número.
    const c = montarCenario();
    const envMesmoNumero = {
        ...ENV_WHATSAPP,
        WHATSAPP_PROPRIETARIO_NUMERO:
            ENV_WHATSAPP.WHATSAPP_NUMERO_REMETENTE
    };
    const api1 = await iniciarApi(t, c.pool, { env: envMesmoNumero });
    const confirmada = await post(
        api1.base,
        `/api/agendamentos/${c.consulta.id}/confirmar-presenca`,
        {}, c.cookieTutora
    );
    assert.equal(confirmada.status, 200);
    const paraDona = c.pool.whatsappMensagens.find(
        m => m.tipo === 'presenca_confirmada_proprietario'
    );
    assert.equal(paraDona.status, 'nao_enviado_mesmo_numero');
    assert.ok(c.pool.alertasInternos.some(
        a => a.tipo === 'whatsapp_proprietario_mesmo_numero' &&
            a.destinatario_tipo === 'dono'
    ));

    // Veterinária sem WhatsApp cadastrado: aviso registra o
    // motivo e a dona é alertada; o da proprietária segue normal.
    const d = montarCenario();
    d.marina.whatsapp = null;
    const api2 = await iniciarApi(t, d.pool);
    await post(
        api2.base,
        `/api/agendamentos/${d.consulta.id}/confirmar-presenca`,
        {}, d.cookieTutora
    );
    const paraVet = d.pool.whatsappMensagens.find(
        m => m.tipo === 'presenca_confirmada_veterinario'
    );
    assert.equal(paraVet.status, 'nao_enviado_sem_numero');
    assert.ok(d.pool.alertasInternos.some(
        a => a.tipo === 'whatsapp_veterinario_sem_numero'
    ));
    assert.equal(
        d.pool.whatsappMensagens.find(
            m => m.tipo === 'presenca_confirmada_proprietario'
        ).status,
        'pendente'
    );
});

test('Central: status do WhatsApp mascarado, mensagens e alertas', async (t) => {
    const c = montarCenario();
    const { base } = await iniciarApi(t, c.pool);

    await post(
        base,
        `/api/agendamentos/${c.consulta.id}/confirmar-presenca`,
        {}, c.cookieTutora
    );

    // Funcionário vê o status resumido, sem segredo nem número
    // completo.
    const statusResposta = await get(
        base, '/api/admin/whatsapp/status', c.cookieFunc
    );
    assert.equal(statusResposta.status, 200);
    const textoStatus = await statusResposta.text();
    assert.equal(textoStatus.includes('token-de-teste'), false);
    assert.equal(textoStatus.includes('5571988887777'), false);
    assert.equal(textoStatus.includes('5574999990000'), false);
    const status = JSON.parse(textoStatus);
    assert.equal(status.configurado, true);
    assert.deepEqual(status.faltando, []);
    assert.equal(status.fila.pendentes, 2);
    assert.equal(
        status.ultimas_mensagens[0].numero_mascarado,
        '+55 *****0000'
    );

    // Lista de mensagens: só a dona.
    assert.equal(
        (await get(
            base, '/api/admin/whatsapp/mensagens', c.cookieFunc
        )).status,
        403
    );
    const mensagens = await get(
        base, '/api/admin/whatsapp/mensagens', c.cookieDona
    );
    assert.equal(mensagens.status, 200);
    assert.equal((await mensagens.json()).mensagens.length, 2);

    // Alertas: funcionário vê o da equipe, não o da dona.
    const alertasFunc = await get(
        base, '/api/admin/alertas', c.cookieFunc
    );
    const listaFunc = (await alertasFunc.json()).alertas;
    assert.deepEqual(
        listaFunc.map(a => a.destinatario_tipo), ['equipe']
    );
    const alertasDona = await get(
        base, '/api/admin/alertas', c.cookieDona
    );
    assert.deepEqual(
        (await alertasDona.json()).alertas
            .map(a => a.destinatario_tipo).sort(),
        ['dono', 'equipe']
    );

    const alertaDono = c.pool.alertasInternos.find(
        a => a.destinatario_tipo === 'dono'
    );
    const funcMarcaDono = await patch(
        base, `/api/admin/alertas/${alertaDono.id}/lida`,
        {}, c.cookieFunc
    );
    assert.equal(funcMarcaDono.status, 404);

    const alertaEquipe = c.pool.alertasInternos.find(
        a => a.destinatario_tipo === 'equipe'
    );
    const marcada = await patch(
        base, `/api/admin/alertas/${alertaEquipe.id}/lida`,
        {}, c.cookieFunc
    );
    assert.equal(marcada.status, 200);
    assert.equal((await marcada.json()).alerta.lida, true);

    // Veterinária vê e marca só os alertas dela.
    const alertasVet = await get(
        base, '/api/veterinario/alertas', c.cookieMarina
    );
    const listaVet = (await alertasVet.json()).alertas;
    assert.equal(listaVet.length, 1);
    assert.equal(listaVet[0].destinatario_tipo, 'veterinario');
    const carlosMarca = await patch(
        base, `/api/veterinario/alertas/${listaVet[0].id}/lida`,
        {}, c.cookieCarlos
    );
    assert.equal(carlosMarca.status, 404);
    const marinaMarca = await patch(
        base, `/api/veterinario/alertas/${listaVet[0].id}/lida`,
        {}, c.cookieMarina
    );
    assert.equal(marinaMarca.status, 200);

    // Sem credenciais, o status conta o que falta (só nomes).
    const apiSemEnv = await iniciarApi(t, new PoolFake(), { env: {} });
    const dona = semearConta(apiSemEnv.pool, {
        nome: 'Dona', email: 'dona@exemplo.com', role: 'dono'
    });
    const statusSemEnv = await get(
        apiSemEnv.base, '/api/admin/whatsapp/status',
        cookiePara(apiSemEnv.pool, dona)
    );
    const corpoSemEnv = await statusSemEnv.json();
    assert.equal(corpoSemEnv.configurado, false);
    assert.ok(corpoSemEnv.faltando.includes('WHATSAPP_API_TOKEN'));
    assert.ok(
        corpoSemEnv.faltando.includes('WHATSAPP_CRON_SEGREDO')
    );
});

test('cron externo processa a fila com o segredo certo', async (t) => {
    const agora = new Date();
    const cenario = cenarioWhatsapp({
        dataHora: new Date(agora.getTime() + 23 * 3600 * 1000)
    });
    const fake = fetchFake();
    const { base } = await iniciarApi(t, cenario.pool, {
        fetchImpl: fake.fetchImpl
    });

    const semSegredo = await requisicao(
        base, 'POST', '/api/whatsapp/processar', { corpo: {} }
    );
    assert.equal(semSegredo.status, 403);

    const errado = await requisicao(
        base, 'POST', '/api/whatsapp/processar',
        {
            corpo: {},
            headers: { 'x-dengo-cron-secret': 'errado' }
        }
    );
    assert.equal(errado.status, 403);
    assert.equal(fake.chamadas.length, 0);

    const certo = await requisicao(
        base, 'POST', '/api/whatsapp/processar',
        {
            corpo: {},
            headers: {
                'x-dengo-cron-secret':
                    ENV_WHATSAPP.WHATSAPP_CRON_SEGREDO
            }
        }
    );
    assert.equal(certo.status, 200);
    assert.equal((await certo.json()).resumo.enviadas, 1);
    assert.equal(fake.chamadas.length, 1);

    // Sem a variável configurada, a rota fica fechada (503).
    const envSemCron = { ...ENV_WHATSAPP };
    delete envSemCron.WHATSAPP_CRON_SEGREDO;
    const apiSemCron = await iniciarApi(t, new PoolFake(), {
        env: envSemCron
    });
    const fechado = await requisicao(
        apiSemCron.base, 'POST', '/api/whatsapp/processar',
        {
            corpo: {},
            headers: { 'x-dengo-cron-secret': 'qualquer' }
        }
    );
    assert.equal(fechado.status, 503);
});

test('migração 016, schema e docs trazem a estrutura completa', () => {
    const raiz = path.join(__dirname, '..');
    const migracao = fs.readFileSync(
        path.join(
            raiz,
            'db/migrations/016-veterinario-acesso-whatsapp.sql'
        ),
        'utf8'
    );
    const schema = fs.readFileSync(
        path.join(raiz, 'db/schema.sql'), 'utf8'
    );
    const docs = fs.readFileSync(
        path.join(raiz, '..', 'docs/whatsapp-oficial.md'), 'utf8'
    );
    const envExemplo = fs.readFileSync(
        path.join(raiz, '.env.example'), 'utf8'
    );

    for (const trecho of [
        'veterinarian_id',
        'customers_veterinarian_id_unique',
        'link_teleconsulta_padrao',
        'presenca_confirmada_em',
        'lembretes_whatsapp_consentidos',
        'CREATE TABLE IF NOT EXISTS prontuarios',
        'prontuarios_appointment_unique',
        'CREATE TABLE IF NOT EXISTS prontuario_revisoes',
        'CREATE TABLE IF NOT EXISTS receitas',
        'CREATE TABLE IF NOT EXISTS receita_revisoes',
        'CREATE TABLE IF NOT EXISTS arquivos_clinicos',
        'CREATE TABLE IF NOT EXISTS alertas_internos',
        'CREATE TABLE IF NOT EXISTS whatsapp_mensagens',
        'CREATE TABLE IF NOT EXISTS whatsapp_eventos',
        'nao_enviado_configuracao',
        'prontuario_disponivel'
    ]) {
        assert.ok(migracao.includes(trecho), `migração: ${trecho}`);
        assert.ok(schema.includes(trecho), `schema: ${trecho}`);
    }

    // Templates exatos, parâmetros, botões e limitação do Render.
    for (const trecho of [
        'Confirmar presença',
        'Confirmar pelo site',
        'Entrar na teleconsulta',
        'Shopping Barra',
        '/api/teleconsulta/{{1}}',
        'confirmar-presenca={{1}}',
        'Render',
        'nao_enviado_mesmo_numero'
    ]) {
        assert.ok(docs.includes(trecho), `docs: ${trecho}`);
    }

    // .env.example só com nomes das variáveis do WhatsApp.
    for (const nome of [
        'WHATSAPP_API_TOKEN',
        'WHATSAPP_PHONE_NUMBER_ID',
        'WHATSAPP_BUSINESS_ACCOUNT_ID',
        'WHATSAPP_APP_SECRET',
        'WHATSAPP_WEBHOOK_VERIFY_TOKEN',
        'WHATSAPP_API_VERSAO',
        'WHATSAPP_IDIOMA_TEMPLATE',
        'WHATSAPP_TEMPLATE_LEMBRETE_24H',
        'WHATSAPP_TEMPLATE_LEMBRETE_1H_PRESENCIAL',
        'WHATSAPP_TEMPLATE_LEMBRETE_1H_TELECONSULTA',
        'WHATSAPP_TEMPLATE_LEMBRETE_1H_TELECONSULTA_SEM_LINK',
        'WHATSAPP_TEMPLATE_PRESENCA_CONFIRMADA_VETERINARIO',
        'WHATSAPP_TEMPLATE_PRESENCA_CONFIRMADA_PROPRIETARIO',
        'WHATSAPP_PROPRIETARIO_NUMERO',
        'WHATSAPP_NUMERO_REMETENTE',
        'WHATSAPP_CONFIRMACAO_SEGREDO',
        'WHATSAPP_CRON_SEGREDO'
    ]) {
        assert.ok(envExemplo.includes(nome), `.env.example: ${nome}`);
        assert.ok(docs.includes(nome), `docs env: ${nome}`);
    }
});

test('confirmar presença só vale para consulta e download saneia o nome', async (t) => {
    const c = montarCenario();
    const banho = {
        id: c.pool.novoId('agendamentos'),
        customer_id: c.tutora.id,
        pet_id: c.pet.id,
        servico: 'Banho',
        data_hora: new Date(Date.now() + 24 * 3600 * 1000),
        status: 'confirmado',
        observacoes: null,
        veterinario_id: null,
        valor_consulta_centavos: null,
        valor_servico_centavos: 6000,
        modalidade_consulta: null,
        link_teleconsulta: null,
        presenca_confirmada_em: null,
        presenca_confirmada_via: null,
        lembretes_whatsapp_consentidos: false,
        created_at: new Date(),
        updated_at: new Date()
    };
    c.pool.agendamentos.push(banho);

    const { base } = await iniciarApi(t, c.pool);
    const resposta = await post(
        base, `/api/agendamentos/${banho.id}/confirmar-presenca`,
        {}, c.cookieTutora
    );
    assert.equal(resposta.status, 409);
    assert.equal(c.pool.alertasInternos.length, 0);
    assert.equal(c.pool.whatsappMensagens.length, 0);

    // Nome com emoji não quebra o Content-Disposition.
    const arquivo = await post(
        base, `/api/veterinario/pacientes/${c.pet.id}/arquivos`,
        {
            titulo: 'Exame',
            nome_original: 'exame-🐾.pdf',
            mime_type: 'application/pdf',
            conteudo_base64: PDF_BASE64
        },
        c.cookieMarina
    );
    assert.equal(arquivo.status, 201);
    const arquivoId = (await arquivo.json()).arquivo.id;
    const download = await get(
        base, `/api/clinico/arquivos/${arquivoId}/download`,
        c.cookieTutora
    );
    assert.equal(download.status, 200);
    assert.match(
        download.headers.get('content-disposition'),
        /filename="exame-\.pdf"/
    );
});
