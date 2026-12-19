// Testes do pacote equipe/veterinário/prontuário (migração 018):
// nome só do próprio cliente (proprietária/funcionário 403),
// permissões do cadastro de veterinário, receita em arquivo
// (magic bytes, vínculos atendimento/agendamento, download,
// notificação), linha do tempo única agrupada por atendimento
// (veterinário e Clube, item avulso preservado) e auditoria com
// descrição/detalhe humanos sem JSON cru nem dado pessoal.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const { criarApp } = require('../app');
const { PoolFake } = require('./pool-fake');

const ORIGEM = 'https://landing-pet-kappa.vercel.app';
const SENHA = 'senha-segura';
const PDF_BASE64 = Buffer.from('%PDF-1.4 receita de teste')
    .toString('base64');
const PNG_BASE64 = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01
]).toString('base64');

async function iniciarApi(t) {
    const pool = new PoolFake();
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

const get = (base, caminho, cookie) =>
    requisicao(base, 'GET', caminho, { cookie });
const post = (base, caminho, corpo, cookie) =>
    requisicao(base, 'POST', caminho, { corpo, cookie });
const patch = (base, caminho, corpo, cookie) =>
    requisicao(base, 'PATCH', caminho, { corpo, cookie });
const del = (base, caminho, cookie) =>
    requisicao(base, 'DELETE', caminho, { cookie });

function semearConta(pool, {
    nome, email, role = 'cliente', veterinarianId = null
}) {
    const conta = {
        id: pool.novoId('clientes'),
        full_name: nome,
        cpf: null,
        cpf_hash: null,
        cpf_ultimos_digitos: null,
        email,
        password_hash: bcrypt.hashSync(SENHA, 4),
        whatsapp: '71999998888',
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
        link_teleconsulta_padrao: 'https://meet.exemplo.com/vet',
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

function semearConsulta(pool, { tutor, pet, veterinario, dataHora }) {
    const consulta = {
        id: pool.novoId('agendamentos'),
        customer_id: tutor.id,
        pet_id: pet.id,
        servico: 'Consulta veterinária',
        data_hora: dataHora,
        status: 'concluido',
        observacoes: null,
        veterinario_id: veterinario ? veterinario.id : null,
        valor_consulta_centavos: 12000,
        valor_servico_centavos: 12000,
        modalidade_consulta: 'presencial',
        link_teleconsulta: null,
        presenca_confirmada_em: null,
        presenca_confirmada_via: null,
        lembretes_whatsapp_consentidos: false,
        created_at: new Date(),
        updated_at: new Date()
    };
    pool.agendamentos.push(consulta);
    return consulta;
}

async function montarCenario(t) {
    const { base, pool } = await iniciarApi(t);
    const dona = semearConta(pool, {
        nome: 'Ellen Dona', email: 'dona@exemplo.com', role: 'dono'
    });
    const funcionario = semearConta(pool, {
        nome: 'Func Loja', email: 'func@exemplo.com',
        role: 'funcionario'
    });
    const tutor = semearConta(pool, {
        nome: 'Ana Cliente', email: 'ana@exemplo.com'
    });
    const outroTutor = semearConta(pool, {
        nome: 'Beto Cliente', email: 'beto@exemplo.com'
    });
    const vetCadastro = semearVeterinario(pool);
    const vetConta = semearConta(pool, {
        nome: vetCadastro.nome, email: 'marina@exemplo.com',
        role: 'veterinario', veterinarianId: vetCadastro.id
    });
    const outroVetCadastro = semearVeterinario(pool, {
        nome: 'Dr. Rafael Martins',
        especialidade: 'Dermatologia',
        whatsapp: '71977776666'
    });
    const outroVetConta = semearConta(pool, {
        nome: outroVetCadastro.nome, email: 'rafael@exemplo.com',
        role: 'veterinario', veterinarianId: outroVetCadastro.id
    });
    const pet = semearPet(pool, tutor);
    const outroPet = semearPet(pool, outroTutor, { nome: 'Mel' });
    const consulta = semearConsulta(pool, {
        tutor, pet, veterinario: vetCadastro,
        dataHora: new Date('2026-12-10T13:00:00Z')
    });
    // Segundo atendimento do mesmo pet, com o outro veterinário:
    // prova vínculo de outro veterinário e bloco separado.
    const consultaOutroVet = semearConsulta(pool, {
        tutor, pet, veterinario: outroVetCadastro,
        dataHora: new Date('2026-12-12T13:00:00Z')
    });

    return {
        base, pool, dona, funcionario, tutor, outroTutor,
        vetCadastro, vetConta, outroVetCadastro, outroVetConta,
        pet, outroPet, consulta, consultaOutroVet,
        cookieDona: cookiePara(pool, dona),
        cookieFunc: cookiePara(pool, funcionario),
        cookieTutor: cookiePara(pool, tutor),
        cookieOutroTutor: cookiePara(pool, outroTutor),
        cookieVet: cookiePara(pool, vetConta),
        cookieOutroVet: cookiePara(pool, outroVetConta)
    };
}

// Prontuário + receita estruturada pelo atendimento + receita em
// arquivo + exame vinculado + foto avulsa, tudo pela API.
async function montarDocumentos(c) {
    const prontuarioResposta = await post(
        c.base, `/api/veterinario/pacientes/${c.pet.id}/prontuarios`,
        {
            appointment_id: c.consulta.id,
            motivo: 'Check-up anual',
            diagnostico: 'Saudável',
            conduta: 'Manter ração',
            retorno_recomendado: 'Retorno em 30 dias',
            observacao_interna: 'anotação só da equipe clínica'
        },
        c.cookieVet
    );
    assert.equal(prontuarioResposta.status, 201);
    const prontuario = (await prontuarioResposta.json()).prontuario;

    const receitaResposta = await post(
        c.base, `/api/veterinario/pacientes/${c.pet.id}/receitas`,
        {
            atendimento_id: prontuario.id,
            orientacoes_gerais: 'Com comida',
            itens: [{ medicamento: 'Dipirona', dose: '1 gota/kg' }]
        },
        c.cookieVet
    );
    assert.equal(receitaResposta.status, 201);
    const receita = (await receitaResposta.json()).receita;
    assert.equal(receita.agendamento_id, String(c.consulta.id));
    assert.equal(receita.atendimento_id, String(prontuario.id));

    const receitaArquivoResposta = await post(
        c.base, `/api/veterinario/pets/${c.pet.id}/receitas-arquivo`,
        {
            titulo: 'Receita assinada',
            data: '2026-12-09',
            arquivo_nome: 'receita-thor.pdf',
            mime_tipo: 'application/pdf',
            conteudo_base64: PDF_BASE64,
            atendimento_id: prontuario.id,
            receita_id: receita.id
        },
        c.cookieVet
    );
    assert.equal(receitaArquivoResposta.status, 201);
    const receitaArquivo =
        (await receitaArquivoResposta.json()).receita_arquivo;

    const exameResposta = await post(
        c.base, `/api/veterinario/pacientes/${c.pet.id}/arquivos`,
        {
            titulo: 'Hemograma',
            nome_original: 'hemograma.pdf',
            mime_type: 'application/pdf',
            conteudo_base64: PDF_BASE64,
            categoria: 'exame',
            agendamento_id: c.consulta.id
        },
        c.cookieVet
    );
    assert.equal(exameResposta.status, 201);
    const exame = (await exameResposta.json()).arquivo;

    const fotoResposta = await post(
        c.base, `/api/veterinario/pacientes/${c.pet.id}/arquivos`,
        {
            titulo: 'Foto da pata',
            nome_original: 'pata.png',
            mime_type: 'image/png',
            conteudo_base64: PNG_BASE64,
            categoria: 'foto'
        },
        c.cookieVet
    );
    assert.equal(fotoResposta.status, 201);
    const foto = (await fotoResposta.json()).arquivo;

    return { prontuario, receita, receitaArquivo, exame, foto };
}

test('nome: cliente só a si; proprietária e funcionário 403', async (t) => {
    const c = await montarCenario(t);

    const proprio = await patch(c.base, '/api/perfil/nome', {
        nome: 'Ana Maria', sobrenome: 'Souza'
    }, c.cookieTutor);
    assert.equal(proprio.status, 200);
    assert.equal(
        (await proprio.json()).cliente.nome_completo,
        'Ana Maria Souza'
    );
    assert.ok(c.pool.auditoria.some(
        item => item.acao === 'nome_atualizado' &&
            String(item.actor_customer_id) === String(c.tutor.id)
    ));

    // Nem passando o id de outra pessoa: campo sensível, 400, e o
    // nome do outro cliente não muda.
    const comId = await patch(c.base, '/api/perfil/nome', {
        nome: 'Invasor', sobrenome: 'Teste', id: c.outroTutor.id
    }, c.cookieTutor);
    assert.equal(comId.status, 400);
    assert.equal(c.outroTutor.full_name, 'Beto Cliente');

    for (const cookie of [c.cookieDona, c.cookieFunc]) {
        const resposta = await patch(
            c.base, `/api/admin/clientes/${c.tutor.id}/nome`,
            { nome: 'Nome', sobrenome: 'Trocado' }, cookie
        );
        assert.equal(resposta.status, 403);
    }
    assert.equal(c.tutor.full_name, 'Ana Maria Souza');
});

test('veterinários: só a dona escreve; funcionário/público sem dados sensíveis', async (t) => {
    const c = await montarCenario(t);

    const publico = await (await get(
        c.base, '/api/veterinarios'
    )).json();
    assert.ok(publico.veterinarios.length >= 2);
    for (const vet of publico.veterinarios) {
        assert.equal('whatsapp' in vet, false);
        assert.equal('link_teleconsulta_padrao' in vet, false);
        assert.equal('acesso' in vet, false);
    }

    const listaFunc = await (await get(
        c.base, '/api/admin/veterinarios', c.cookieFunc
    )).json();
    for (const vet of listaFunc.veterinarios) {
        assert.equal('whatsapp' in vet, false);
        assert.equal('link_teleconsulta_padrao' in vet, false);
        assert.equal('acesso' in vet, false);
    }

    const listaDona = await (await get(
        c.base, '/api/admin/veterinarios', c.cookieDona
    )).json();
    const marina = listaDona.veterinarios.find(
        vet => vet.id === String(c.vetCadastro.id)
    );
    assert.equal(marina.whatsapp, '71988887777');
    assert.ok(marina.link_teleconsulta_padrao);
    assert.equal(marina.acesso.email, 'marina@exemplo.com');

    const corpo = {
        nome: 'Dra. Nova Vet', especialidade: 'Cirurgia',
        valor_consulta_centavos: 20000, modalidade: 'ambos',
        whatsapp: '71966665555', crmv: 'CRMV-BA 99999'
    };
    assert.equal((await post(
        c.base, '/api/admin/veterinarios', corpo, c.cookieFunc
    )).status, 403);
    assert.equal((await patch(
        c.base, `/api/admin/veterinarios/${c.vetCadastro.id}`,
        { ativo: false }, c.cookieFunc
    )).status, 403);
    assert.equal((await del(
        c.base, `/api/admin/veterinarios/${c.vetCadastro.id}`,
        c.cookieFunc
    )).status, 403);

    const criado = await post(
        c.base, '/api/admin/veterinarios', corpo, c.cookieDona
    );
    assert.equal(criado.status, 201);

    // Desativar e reativar pela dona.
    assert.equal((await del(
        c.base, `/api/admin/veterinarios/${c.vetCadastro.id}`,
        c.cookieDona
    )).status, 200);
    const reativado = await patch(
        c.base, `/api/admin/veterinarios/${c.vetCadastro.id}`,
        { ativo: true }, c.cookieDona
    );
    assert.equal(reativado.status, 200);
    assert.equal((await reativado.json()).veterinario.ativo, true);
});

test('receita em arquivo: válido, inválido, permissões, download e notificação', async (t) => {
    const c = await montarCenario(t);
    const caminho = `/api/veterinario/pets/${c.pet.id}/receitas-arquivo`;
    const corpoValido = {
        titulo: 'Receita assinada',
        data: '2026-12-09',
        arquivo_nome: 'receita.pdf',
        mime_tipo: 'application/pdf',
        conteudo_base64: PDF_BASE64
    };

    const antes = c.pool.notificacoes.filter(
        item => item.tipo === 'receita_disponivel'
    ).length;
    const criado = await post(c.base, caminho, corpoValido, c.cookieVet);
    assert.equal(criado.status, 201);
    const arquivo = (await criado.json()).receita_arquivo;
    assert.equal(arquivo.categoria, 'receita');
    assert.equal(arquivo.data_documento, '2026-12-09T12:00:00.000Z');
    assert.equal(arquivo.atendimento_id, null);
    assert.equal(arquivo.agendamento_id, null);
    assert.ok(arquivo.download_url.endsWith(
        `/api/veterinario/arquivos/${arquivo.id}/download`
    ));
    const notificacoes = c.pool.notificacoes.filter(
        item => item.tipo === 'receita_disponivel' &&
            String(item.customer_id) === String(c.tutor.id)
    );
    assert.equal(notificacoes.length, antes + 1);
    assert.doesNotMatch(
        notificacoes.at(-1).mensagem,
        /anotaç|interna/i
    );

    // Magic bytes não conferem com o mime declarado.
    assert.equal((await post(c.base, caminho, {
        ...corpoValido, conteudo_base64: PNG_BASE64
    }, c.cookieVet)).status, 400);
    // Tipo fora da lista.
    assert.equal((await post(c.base, caminho, {
        ...corpoValido, mime_tipo: 'text/plain'
    }, c.cookieVet)).status, 400);
    // Data inválida e título longo demais.
    assert.equal((await post(c.base, caminho, {
        ...corpoValido, data: '09/12/2026'
    }, c.cookieVet)).status, 400);
    assert.equal((await post(c.base, caminho, {
        ...corpoValido, titulo: 'x'.repeat(161)
    }, c.cookieVet)).status, 400);

    // Tutor não cria; funcionário não cria; dona não cria.
    for (const cookie of [c.cookieTutor, c.cookieFunc, c.cookieDona]) {
        assert.equal((await post(
            c.base, caminho, corpoValido, cookie
        )).status, 403);
    }
    // Pet que não é paciente deste veterinário: 404.
    assert.equal((await post(
        c.base,
        `/api/veterinario/pets/${c.outroPet.id}/receitas-arquivo`,
        corpoValido, c.cookieVet
    )).status, 404);

    // Download: veterinário autor e tutor dono baixam; outro
    // tutor e outro veterinário, 404; funcionário, 403.
    const downloadVet = await get(
        c.base, arquivo.download_url, c.cookieVet
    );
    assert.equal(downloadVet.status, 200);
    assert.match(
        downloadVet.headers.get('content-type'), /application\/pdf/
    );
    assert.equal((await get(
        c.base, `/api/clube/arquivos/${arquivo.id}/download`,
        c.cookieTutor
    )).status, 200);
    assert.equal((await get(
        c.base, `/api/clinico/arquivos/${arquivo.id}/download`,
        c.cookieTutor
    )).status, 200);
    assert.equal((await get(
        c.base, `/api/clube/arquivos/${arquivo.id}/download`,
        c.cookieOutroTutor
    )).status, 404);
    assert.equal((await get(
        c.base, arquivo.download_url, c.cookieOutroVet
    )).status, 404);
    assert.equal((await get(
        c.base, `/api/clube/arquivos/${arquivo.id}/download`,
        c.cookieFunc
    )).status, 403);
});

test('vínculos: atendimento válido, outro pet/vet 404, contraditório 400', async (t) => {
    const c = await montarCenario(t);
    const { prontuario } = await montarDocumentos(c);
    const caminho = `/api/veterinario/pets/${c.pet.id}/receitas-arquivo`;
    const corpo = {
        titulo: 'Outra receita',
        arquivo_nome: 'receita.pdf',
        mime_tipo: 'application/pdf',
        conteudo_base64: PDF_BASE64
    };

    // Atendimento de outro pet (prontuário do Thor no pet da Mel,
    // que nem é paciente): 404.
    assert.equal((await post(
        c.base,
        `/api/veterinario/pets/${c.outroPet.id}/receitas-arquivo`,
        { ...corpo, atendimento_id: prontuario.id }, c.cookieVet
    )).status, 404);

    // Outro veterinário (também atende o Thor) usando o
    // atendimento da Dra. Marina: 404.
    assert.equal((await post(
        c.base, caminho,
        { ...corpo, atendimento_id: prontuario.id },
        c.cookieOutroVet
    )).status, 404);

    // Atendimento de uma consulta + agendamento de outra
    // consulta do mesmo veterinário: 400.
    const outraConsulta = semearConsulta(c.pool, {
        tutor: c.tutor, pet: c.pet, veterinario: c.vetCadastro,
        dataHora: new Date('2026-12-15T13:00:00Z')
    });
    assert.equal((await post(
        c.base, caminho,
        {
            ...corpo,
            atendimento_id: prontuario.id,
            agendamento_id: outraConsulta.id
        },
        c.cookieVet
    )).status, 400);

    // Receita estruturada com atendimento de outro veterinário.
    assert.equal((await post(
        c.base, `/api/veterinario/pacientes/${c.pet.id}/receitas`,
        {
            atendimento_id: prontuario.id,
            itens: [{ medicamento: 'X' }]
        },
        c.cookieOutroVet
    )).status, 404);

    // Arquivo clínico com atendimento válido guarda os dois ids.
    const exame = await post(
        c.base, `/api/veterinario/pacientes/${c.pet.id}/arquivos`,
        {
            titulo: 'Raio-x',
            nome_original: 'raio-x.pdf',
            mime_type: 'application/pdf',
            conteudo_base64: PDF_BASE64,
            categoria: 'exame',
            atendimento_id: prontuario.id
        },
        c.cookieVet
    );
    assert.equal(exame.status, 201);
    const exameCorpo = (await exame.json()).arquivo;
    assert.equal(exameCorpo.atendimento_id, String(prontuario.id));
    assert.equal(exameCorpo.agendamento_id, String(c.consulta.id));
});

test('linha do tempo: bloco por atendimento, avulso, ordem e sigilo do tutor', async (t) => {
    const c = await montarCenario(t);
    const docs = await montarDocumentos(c);

    // Arquivo antigo, sem categoria (pré-018): vira 'arquivo'.
    c.pool.arquivosClinicos.push({
        id: c.pool.novoId('arquivosClinicos'),
        pet_id: c.pet.id,
        appointment_id: null,
        prontuario_id: null,
        veterinario_id: c.vetCadastro.id,
        titulo: 'Arquivo antigo',
        nome_original: 'antigo.pdf',
        mime_type: 'application/pdf',
        tamanho_bytes: 10,
        conteudo: Buffer.from('%PDF-antigo'),
        created_at: new Date('2026-11-01T10:00:00Z')
    });

    // Editar o prontuário gera revisão (só o veterinário vê).
    const edicao = await patch(
        c.base, `/api/veterinario/prontuarios/${docs.prontuario.id}`,
        { conduta: 'Manter ração e caminhadas' }, c.cookieVet
    );
    assert.equal(edicao.status, 200);

    const vetResposta = await get(
        c.base, `/api/veterinario/pets/${c.pet.id}/prontuario`,
        c.cookieVet
    );
    assert.equal(vetResposta.status, 200);
    const vet = await vetResposta.json();
    assert.equal(vet.pet.nome, 'Thor');
    assert.equal('tutor' in vet.pet, false);

    // Itens planos ordenados por data desc.
    const datas = vet.itens.map(item => new Date(item.data).getTime());
    assert.deepEqual(datas, [...datas].sort((a, b) => b - a));
    const tipos = vet.itens.map(item => item.tipo);
    for (const tipo of [
        'agendamento', 'atendimento', 'receita', 'receita_arquivo',
        'arquivo', 'foto', 'revisao'
    ]) {
        assert.ok(tipos.includes(tipo), `tipo ${tipo} na linha do tempo`);
    }
    const atendimento = vet.itens.find(
        item => item.tipo === 'atendimento'
    );
    assert.equal(
        atendimento.observacao_interna,
        'anotação só da equipe clínica'
    );
    assert.equal(atendimento.retorno_recomendado, 'Retorno em 30 dias');

    // Bloco único da consulta reunindo os filhos vinculados.
    const bloco = vet.grupos.find(
        grupo => grupo.agendamento_id === String(c.consulta.id)
    );
    assert.ok(bloco);
    assert.equal(bloco.tipo, 'atendimento');
    assert.equal(bloco.atendimento_id, String(docs.prontuario.id));
    assert.equal(bloco.modalidade, 'presencial');
    assert.equal(bloco.veterinario_nome, 'Dra. Marina Alves');
    assert.equal(bloco.retorno_recomendado, 'Retorno em 30 dias');
    const tiposFilhos = bloco.itens.map(item => item.tipo);
    for (const tipo of [
        'atendimento', 'receita', 'receita_arquivo', 'arquivo',
        'revisao'
    ]) {
        assert.ok(tiposFilhos.includes(tipo), `filho ${tipo} no bloco`);
    }
    const receitaArquivoItem = bloco.itens.find(
        item => item.tipo === 'receita_arquivo'
    );
    assert.equal(
        receitaArquivoItem.atendimento_id, String(docs.prontuario.id)
    );
    assert.equal(
        receitaArquivoItem.receita_id, String(docs.receita.id)
    );
    assert.ok(receitaArquivoItem.detalhes.download_url);

    // Foto sem vínculo e arquivo antigo: avulsos, sem vínculo
    // inventado.
    const avulsos = vet.grupos.filter(grupo => grupo.tipo === 'avulso');
    assert.ok(avulsos.some(
        grupo => grupo.itens[0].arquivo_id === String(docs.foto.id)
    ));
    const antigo = vet.itens.find(
        item => item.titulo === 'Arquivo antigo'
    );
    assert.equal(antigo.tipo, 'arquivo');
    assert.equal(antigo.atendimento_id, null);
    assert.equal(antigo.agendamento_id, null);

    // Clube: mesma linha do tempo agrupada, sem revisão e sem
    // nenhum texto/campo de anotação interna.
    const clubeResposta = await get(
        c.base, `/api/clube/pets/${c.pet.id}/prontuario`,
        c.cookieTutor
    );
    assert.equal(clubeResposta.status, 200);
    const clubeTexto = await clubeResposta.text();
    assert.doesNotMatch(clubeTexto, /observacao_interna/);
    assert.doesNotMatch(clubeTexto, /anotaç/i);
    assert.doesNotMatch(clubeTexto, /equipe clínica/);
    const clube = JSON.parse(clubeTexto);
    assert.equal(
        clube.itens.some(item => item.tipo === 'revisao'), false
    );
    const blocoClube = clube.grupos.find(
        grupo => grupo.agendamento_id === String(c.consulta.id)
    );
    assert.ok(blocoClube);
    assert.ok(blocoClube.itens.some(
        item => item.tipo === 'receita_arquivo' &&
            item.detalhes.download_url.startsWith('/api/clube/')
    ));
    // As duas consultas do pet aparecem para o tutor.
    assert.ok(clube.grupos.some(
        grupo => grupo.agendamento_id ===
            String(c.consultaOutroVet.id)
    ));

    // IDOR e papéis errados.
    assert.equal((await get(
        c.base, `/api/clube/pets/${c.pet.id}/prontuario`,
        c.cookieOutroTutor
    )).status, 404);
    assert.equal((await get(
        c.base, `/api/clube/pets/${c.pet.id}/prontuario`,
        c.cookieFunc
    )).status, 403);
    assert.equal((await get(
        c.base, `/api/veterinario/pets/${c.outroPet.id}/prontuario`,
        c.cookieVet
    )).status, 404);
    assert.equal((await get(
        c.base, `/api/veterinario/pets/${c.pet.id}/prontuario`,
        c.cookieTutor
    )).status, 403);
});

test('auditoria humana: descrição e detalhe sem JSON cru nem PII', async (t) => {
    const c = await montarCenario(t);
    const semear = (acao, entidade, detalhes) => {
        c.pool.auditoria.push({
            id: c.pool.novoId('auditoria'),
            actor_customer_id: c.dona.id,
            actor_role: 'dono',
            acao,
            entidade,
            entidade_id: '1',
            detalhes,
            created_at: new Date()
        });
    };
    semear('funcionario_desativado', 'funcionario', {
        campos: ['ativo']
    });
    semear('funcionario_editado', 'funcionario', {
        campos: ['nome', 'whatsapp'], email: 'segredo@exemplo.com'
    });
    semear('pedido_status', 'pedido', {
        de: 'confirmado', para: 'concluido'
    });
    semear('servico_desativado', 'servico', {
        ativo: false, agendamentos_futuros: 2
    });
    semear('receita_arquivo_criado', 'arquivo_clinico', {
        mime_type: 'application/pdf', tamanho_bytes: 2048,
        categoria: 'receita'
    });

    assert.equal((await get(
        c.base, '/api/admin/auditoria', c.cookieFunc
    )).status, 403);

    const resposta = await get(
        c.base, '/api/admin/auditoria', c.cookieDona
    );
    assert.equal(resposta.status, 200);
    const { registros } = await resposta.json();
    const porAcao = Object.fromEntries(
        registros.map(registro => [registro.acao, registro])
    );

    assert.equal(
        porAcao.funcionario_desativado.descricao_humana,
        'Funcionário desativado'
    );
    assert.equal(
        porAcao.funcionario_desativado.detalhe_humano,
        'Acesso desativado.'
    );
    assert.equal(
        porAcao.funcionario_editado.detalhe_humano,
        'Campos alterados: nome, WhatsApp.'
    );
    assert.equal(
        porAcao.pedido_status.detalhe_humano,
        'De confirmado para concluído.'
    );
    assert.match(
        porAcao.servico_desativado.detalhe_humano,
        /Serviço desativado/
    );
    assert.equal(
        porAcao.receita_arquivo_criado.descricao_humana,
        'Receita em arquivo enviada'
    );
    assert.match(
        porAcao.receita_arquivo_criado.detalhe_humano, /PDF/
    );

    for (const registro of registros) {
        // Campos antigos preservados para o front atual.
        assert.ok('acao' in registro && 'detalhes' in registro);
        assert.doesNotMatch(registro.descricao_humana, /[{}"]/);
        assert.doesNotMatch(registro.detalhe_humano, /[{}"]/);
        assert.doesNotMatch(
            registro.detalhe_humano, /segredo@exemplo\.com/
        );
    }
});

test('migração 018 idempotente e schema espelhado', () => {
    const raiz = path.join(__dirname, '..');
    const migracao = fs.readFileSync(path.join(
        raiz, 'db/migrations/018-equipe-vet-prontuario.sql'
    ), 'utf8');
    const schema = fs.readFileSync(
        path.join(raiz, 'db/schema.sql'), 'utf8'
    );
    for (const texto of [migracao, schema]) {
        assert.match(texto, /categoria/);
        assert.match(texto, /'receita'/);
        assert.match(texto, /receita_id/);
        assert.match(texto, /data_documento/);
        assert.match(
            texto, /arquivos_clinicos_pet_categoria_idx/
        );
    }
    assert.match(migracao, /ADD COLUMN IF NOT EXISTS categoria/);
    assert.match(migracao, /ADD COLUMN IF NOT EXISTS receita_id/);
    assert.match(
        migracao, /ADD COLUMN IF NOT EXISTS data_documento/
    );
    assert.match(migracao, /DEFAULT 'arquivo'/);
    assert.match(migracao, /ADD COLUMN IF NOT EXISTS assinatura_url/);
    assert.match(schema, /assinatura_url/);
});

const ASSINATURA_PNG =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQ' +
    'AAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';

test('assinatura: só o próprio veterinário envia/troca/remove; impressão na receita', async (t) => {
    const c = await montarCenario(t);
    const docs = await montarDocumentos(c);

    // Sem assinatura cadastrada, nada é inventado.
    const perfilAntes = await (await get(
        c.base, '/api/veterinario/perfil', c.cookieVet
    )).json();
    assert.equal(perfilAntes.veterinario.assinatura_url, null);
    assert.equal(perfilAntes.veterinario.assinatura_disponivel, false);

    // Tipo inválido: texto disfarçado e PDF não são assinatura.
    for (const invalida of [
        'data:image/png;base64,' +
            Buffer.from('não é imagem').toString('base64'),
        `data:application/pdf;base64,${PDF_BASE64}`,
        'https://exemplo.com/assinatura.png'
    ]) {
        assert.equal((await patch(
            c.base, '/api/veterinario/perfil',
            { assinatura_url: invalida }, c.cookieVet
        )).status, 400);
    }

    // Funcionário, cliente e dona não mexem na assinatura alheia:
    // a rota do perfil é só do veterinário, e o cadastro da dona
    // ignora assinatura_url.
    for (const cookie of [c.cookieFunc, c.cookieTutor, c.cookieDona]) {
        assert.equal((await patch(
            c.base, '/api/veterinario/perfil',
            { assinatura_url: ASSINATURA_PNG }, cookie
        )).status, 403);
    }
    const donaTentou = await patch(
        c.base, `/api/admin/veterinarios/${c.vetCadastro.id}`,
        { assinatura_url: ASSINATURA_PNG, ordem: 1 }, c.cookieDona
    );
    assert.equal(donaTentou.status, 200);
    assert.equal(c.vetCadastro.assinatura_url ?? null, null);
    assert.equal(
        'assinatura_url' in (await donaTentou.json()).veterinario,
        false
    );

    // O próprio veterinário envia e vê a prévia no Meu perfil.
    const enviado = await patch(
        c.base, '/api/veterinario/perfil',
        { assinatura_url: ASSINATURA_PNG }, c.cookieVet
    );
    assert.equal(enviado.status, 200);
    const perfil = (await enviado.json()).veterinario;
    assert.equal(perfil.assinatura_url, ASSINATURA_PNG);
    assert.equal(perfil.assinatura_disponivel, true);

    // Nunca pública nem para funcionário.
    const publico = await (await get(c.base, '/api/veterinarios')).json();
    assert.equal(JSON.stringify(publico).includes('assinatura'), false);
    const listaFunc = await (await get(
        c.base, '/api/admin/veterinarios', c.cookieFunc
    )).json();
    assert.equal(
        JSON.stringify(listaFunc).includes(ASSINATURA_PNG), false
    );
    const listaDona = await (await get(
        c.base, '/api/admin/veterinarios', c.cookieDona
    )).json();
    assert.equal(
        JSON.stringify(listaDona).includes(ASSINATURA_PNG), false
    );

    // Tutor do pet recebe os dados de impressão na receita da
    // linha do tempo; tutor de outro pet não acessa nada.
    const clube = await (await get(
        c.base, `/api/clube/pets/${c.pet.id}/prontuario`,
        c.cookieTutor
    )).json();
    const receitaItem = clube.itens.find(
        item => item.tipo === 'receita'
    );
    const impressao = receitaItem.detalhes.impressao;
    assert.equal(impressao.paciente.nome, 'Thor');
    assert.equal(impressao.tutor.nome, 'Ana Cliente');
    assert.equal(impressao.veterinario.nome, 'Dra. Marina Alves');
    assert.equal(impressao.veterinario.especialidade, 'Clínica geral');
    assert.equal(impressao.veterinario.crmv, 'CRMV-BA 12345');
    assert.equal(impressao.veterinario.assinatura_url, ASSINATURA_PNG);
    assert.equal(impressao.veterinario.assinatura_disponivel, true);
    assert.equal(impressao.loja.nome, 'Dengo de Pata');
    assert.ok(impressao.loja.whatsapp);
    assert.ok(impressao.data);
    assert.equal(impressao.medicamentos[0].medicamento, 'Dipirona');
    assert.equal(impressao.orientacoes_gerais, 'Com comida');
    assert.equal(docs.receita.id, receitaItem.receita_id);

    const outroTutorResposta = await get(
        c.base, `/api/clube/pets/${c.pet.id}/prontuario`,
        c.cookieOutroTutor
    );
    assert.equal(outroTutorResposta.status, 404);
    assert.equal(
        (await outroTutorResposta.text()).includes(ASSINATURA_PNG),
        false
    );

    // Remover: DELETE e depois PATCH null também vale.
    const removido = await del(
        c.base, '/api/veterinario/perfil/assinatura', c.cookieVet
    );
    assert.equal(removido.status, 200);
    assert.equal(
        (await removido.json()).veterinario.assinatura_url, null
    );
    await patch(
        c.base, '/api/veterinario/perfil',
        { assinatura_url: ASSINATURA_PNG }, c.cookieVet
    );
    const removidoPatch = await patch(
        c.base, '/api/veterinario/perfil',
        { assinatura_url: null }, c.cookieVet
    );
    assert.equal(
        (await removidoPatch.json()).veterinario.assinatura_disponivel,
        false
    );
    // Funcionário/cliente não removem assinatura alheia.
    for (const cookie of [c.cookieFunc, c.cookieTutor]) {
        assert.equal((await del(
            c.base, '/api/veterinario/perfil/assinatura', cookie
        )).status, 403);
    }
});

test('modal Nova compra: produtos, cotação, pedido idempotente e pontos pendentes', async (t) => {
    const c = await montarCenario(t);
    const produto = {
        id: c.pool.novoId('produtos'),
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
        peso_g: 4000,
        altura_cm: 10,
        largura_cm: 20,
        comprimento_cm: 30,
        created_at: new Date(),
        updated_at: new Date()
    };
    c.pool.produtos.push(produto);
    c.pool.produtos.push({
        ...produto,
        id: c.pool.novoId('produtos'),
        nome: 'Produto esgotado',
        disponivel: true,
        estoque: 0
    });
    c.pool.produtos.push({
        ...produto,
        id: c.pool.novoId('produtos'),
        nome: 'Produto não publicado',
        publicado: false
    });

    // Lista para o modal: publicados com preço, com foto/preço/
    // estoque/disponibilidade (esgotado vem marcado pelo estoque).
    const lista = await (await get(
        c.base, '/api/produtos', c.cookieTutor
    )).json();
    const nomes = lista.produtos.map(item => item.nome);
    assert.ok(nomes.includes('Areia higiênica'));
    assert.ok(nomes.includes('Produto esgotado'));
    assert.equal(nomes.includes('Produto não publicado'), false);
    const areia = lista.produtos.find(
        item => item.nome === 'Areia higiênica'
    );
    assert.equal(areia.imagem_url, 'https://exemplo.com/areia.jpg');
    assert.equal(areia.preco_centavos, 6990);
    assert.equal(areia.estoque, 10);
    assert.equal(areia.disponivel, true);

    // Configuração de retirada/frete e cotações existentes.
    const config = await (await get(
        c.base, '/api/entregas/config', c.cookieTutor
    )).json();
    assert.ok('retirada' in config && 'frete' in config);
    const cepInvalido = await post(
        c.base, '/api/entregas/cotar', { cep: '123' }, c.cookieTutor
    );
    assert.equal(cepInvalido.status, 400);
    assert.equal((await cepInvalido.json()).codigo, 'cep_formato');
    const correios = await post(
        c.base, '/api/entregas/correios/cotacao',
        {
            cep_destino: '40000000',
            itens: [{ produto_id: Number(produto.id), quantidade: 1 }]
        },
        c.cookieTutor
    );
    const correiosCorpo = await correios.json();
    // Sem Frenet conectada: 503 honesto, sem preço inventado.
    // Com integração ativa: opções PAC/SEDEX cotadas no servidor.
    if (correios.status === 200) {
        assert.equal(correiosCorpo.integracao_configurada, true);
        assert.ok(Array.isArray(correiosCorpo.opcoes));
    } else {
        assert.equal(correiosCorpo.integracao_configurada, false);
        assert.ok(correiosCorpo.codigo || correiosCorpo.erro);
    }

    // Pedido pelo modal, idempotente: repetir não duplica.
    const corpo = {
        metodo_envio: 'retirada',
        pagamento: 'pagar_na_retirada',
        itens: [{ produto_id: Number(produto.id), quantidade: 1 }],
        chave_idempotencia: 'modal-clube-compra-0001'
    };
    const primeiro = await post(
        c.base, '/api/pedidos', corpo, c.cookieTutor
    );
    assert.equal(primeiro.status, 201);
    const pedido = (await primeiro.json()).pedido;
    assert.equal(pedido.status, 'aguardando_confirmacao');
    assert.equal(pedido.total_centavos, 6990);

    const repetido = await post(
        c.base, '/api/pedidos', corpo, c.cookieTutor
    );
    assert.equal(repetido.status, 200);
    assert.equal((await repetido.json()).idempotente, true);
    assert.equal(c.pool.pedidos.length, 1);

    // Estoque não é reservado na criação (baixa só na confirmação
    // da equipe) e os pontos ficam pendentes até concluir.
    assert.equal(produto.estoque, 10);
    const pontos = await (await get(
        c.base, '/api/pontos', c.cookieTutor
    )).json();
    assert.equal(pontos.pontos.pendentes, 69);
    assert.ok(pontos.pontos.pendentes_detalhe.some(
        item => item.origem === 'compra'
    ));
});
