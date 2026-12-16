// Testes da regra "ponto só soma ao concluir" para consulta e
// demais serviços agendados (migração 014):
// - agendamento aguardando/confirmado fica PENDENTE visível em
//   GET /api/pontos (pendentes + pendentes_detalhe com origem
//   consulta/servico), sem somar no saldo;
// - concluir credita 1 ponto por R$ 1, uma única vez: consulta
//   pelo valor guardado (R$ 120,00 = 120 pontos, descrição com
//   o nome do veterinário), demais serviços pelo preço da
//   tabela services (por porte do pet — pequeno até 10 kg,
//   médio até 25 kg, grande acima — ou fixo/"a partir de" pelo
//   tabelado); repetir a conclusão responde 409, cancelar
//   depois de concluído também (concluído é final);
// - agendamento cancelado não soma e o pendente some;
// - consulta sem valor guardado e serviço por porte com pet
//   sem peso não têm valor calculável: nem pendente nem
//   crédito;
// - pedido já concluído com crédito anterior (regra antiga)
//   mantém o saldo;
// - isolamento: cliente não vê pontos de outro, deslogado 401,
//   equipe 403 em GET /api/pontos, cliente 403 e deslogado 401
//   ao tentar mudar o status pela rota da equipe;
// - migração 014 e schema.sql: appointment_id, tipos de
//   serviço, índice único por agendamento, reversão do crédito
//   de compras não concluídas e preenchimento dos concluídos.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const bcrypt = require('bcryptjs');
const { criarApp } = require('../app');
const { PoolFake } = require('./pool-fake');
const {
    calcularPontosValor,
    porteDoPeso,
    valorAgendamentoCentavos,
    estornarPontosAgendamento
} = require('../utils/pontos');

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
const patch = (base, caminho, corpo, cookie) =>
    requisicao(base, 'PATCH', caminho, { corpo, cookie });
const get = (base, caminho, cookie) =>
    requisicao(base, 'GET', caminho, { cookie });

function semearConta(pool, { nome, email, role = 'cliente' }) {
    const conta = {
        id: pool.novoId('clientes'),
        full_name: nome,
        cpf: role === 'cliente'
            ? String(10000000000 + pool.clientes.length) : null,
        email,
        password_hash: bcrypt.hashSync(SENHA, 4),
        whatsapp: '71999999999',
        role,
        ativo: true,
        ofertas_email: false,
        ofertas_whatsapp: false,
        preferencias_comunicacao_atualizadas_em: null,
        created_at: new Date()
    };
    pool.clientes.push(conta);
    return conta;
}

// Tabela de serviços como a semeada no schema.sql (valores que
// estes testes usam).
function semearServicos(pool) {
    const servicos = [
        {
            nome: 'Banho', especie: 'caes',
            preco_pequeno_centavos: 4500,
            preco_medio_centavos: 6000,
            preco_grande_centavos: 7500,
            preco_fixo_centavos: null, a_partir_de: false
        },
        {
            nome: 'Consulta veterinária', especie: 'caes_e_gatos',
            preco_pequeno_centavos: null,
            preco_medio_centavos: null,
            preco_grande_centavos: null,
            preco_fixo_centavos: 10000, a_partir_de: true
        },
        {
            nome: 'Vacinação', especie: 'caes_e_gatos',
            preco_pequeno_centavos: null,
            preco_medio_centavos: null,
            preco_grande_centavos: null,
            preco_fixo_centavos: 8000, a_partir_de: true
        }
    ];
    for (const servico of servicos) {
        pool.servicos.push({
            id: pool.novoId('servicos'),
            descricao: null,
            cobrado_por: 'atendimento',
            duracao_min: 60,
            ativo: true,
            ordem: pool.servicos.length + 1,
            imagem_url: null,
            created_at: new Date(),
            updated_at: new Date(),
            ...servico
        });
    }
}

async function login(base, email) {
    const resposta = await post(base, '/api/auth/login', {
        email, senha: SENHA
    });
    assert.equal(resposta.status, 200, `login de ${email}`);
    return resposta.headers.get('set-cookie').split(';')[0];
}

// Próximo dia útil (segunda a sábado), pelo menos daqui a 3 dias,
// na hora de Salvador pedida (Salvador é UTC-3 o ano todo).
function proximoDiaUtil(horaSalvador) {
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
            return `${data}T${String(horaSalvador).padStart(2, '0')}` +
                ':00:00';
        }
    }

    throw new Error('dia útil não encontrado');
}

// Loja com dona, funcionária, duas clientes, serviços da tabela
// e (por padrão) a Dra. Marina, consulta de R$ 120,00. O pet da
// Ana, Thor, pesa 12,5 kg (porte médio: banho de R$ 60,00).
async function montar(t, { comVeterinario = true } = {}) {
    const pool = new PoolFake();
    semearConta(pool, {
        nome: 'Dona', email: 'dona@exemplo.com', role: 'dono'
    });
    semearConta(pool, {
        nome: 'Funcionária',
        email: 'func@exemplo.com',
        role: 'funcionario'
    });
    const ana = semearConta(pool, {
        nome: 'Ana', email: 'ana@exemplo.com'
    });
    semearConta(pool, { nome: 'Bia', email: 'bia@exemplo.com' });
    semearServicos(pool);
    const base = await iniciarApi(t, pool);

    const cookieDono = await login(base, 'dona@exemplo.com');
    const cookieFunc = await login(base, 'func@exemplo.com');
    const cookieAna = await login(base, 'ana@exemplo.com');
    const cookieBia = await login(base, 'bia@exemplo.com');

    const pet = await criarPet(base, cookieAna, {
        nome: 'Thor', peso_kg: 12.5
    });

    let veterinario = null;
    if (comVeterinario) {
        const vetResposta = await post(
            base, '/api/admin/veterinarios', {
                nome: 'Dra. Marina Souza',
                especialidade: 'Clínica geral',
                valor_consulta_centavos: 12000
            }, cookieDono);
        assert.equal(vetResposta.status, 201);
        veterinario = (await vetResposta.json()).veterinario;
    }

    return {
        base, pool, pet, veterinario, ana,
        cookieDono, cookieFunc, cookieAna, cookieBia
    };
}

async function criarPet(base, cookie, dados) {
    const resposta = await post(base, '/api/pets', {
        especie: 'Cachorro',
        raca: 'Vira-lata',
        sexo: 'Macho',
        ...dados
    }, cookie);
    assert.equal(resposta.status, 201);
    return (await resposta.json()).pet;
}

async function agendar(base, cookie, pet, dados) {
    const resposta = await post(base, '/api/agendamentos', {
        pet_id: pet.id,
        ...dados
    }, cookie);
    assert.equal(resposta.status, 201);
    return (await resposta.json()).agendamento;
}

function agendarConsulta(base, cookie, pet, veterinario, hora) {
    return agendar(base, cookie, pet, {
        servico: 'Consulta veterinária',
        data_hora: proximoDiaUtil(hora),
        ...(veterinario ? { veterinario_id: veterinario.id } : {})
    });
}

function mudarStatus(base, cookie, agendamentoId, status) {
    return patch(
        base, `/api/admin/agendamentos/${agendamentoId}/status`,
        { status }, cookie
    );
}

async function concluir(base, cookieFunc, agendamentoId) {
    const confirmacao = await mudarStatus(
        base, cookieFunc, agendamentoId, 'confirmado');
    assert.equal(confirmacao.status, 200);
    const conclusao = await mudarStatus(
        base, cookieFunc, agendamentoId, 'concluido');
    assert.equal(conclusao.status, 200);
    return conclusao;
}

async function meusPontos(base, cookie) {
    const resposta = await get(base, '/api/pontos', cookie);
    assert.equal(resposta.status, 200);
    return (await resposta.json()).pontos;
}

test('regra: 1 ponto por R$ 1, porte pelo peso, valor do serviço',
    () => {
        assert.equal(calcularPontosValor(12000), 120);
        assert.equal(calcularPontosValor(12099), 120);
        assert.equal(calcularPontosValor(99), 0);
        assert.equal(calcularPontosValor(null), 0);

        assert.equal(porteDoPeso(10), 'pequeno');
        assert.equal(porteDoPeso(10.01), 'medio');
        assert.equal(porteDoPeso(25), 'medio');
        assert.equal(porteDoPeso(25.01), 'grande');
        assert.equal(porteDoPeso(null), null);
        assert.equal(porteDoPeso(0), null);

        const banho = {
            servico: 'Banho',
            preco_pequeno_centavos: 4500,
            preco_medio_centavos: 6000,
            preco_grande_centavos: 7500,
            preco_fixo_centavos: null
        };
        assert.equal(
            valorAgendamentoCentavos({ ...banho, peso_kg: 5 }), 4500);
        assert.equal(
            valorAgendamentoCentavos({ ...banho, peso_kg: 12.5 }),
            6000);
        assert.equal(
            valorAgendamentoCentavos({ ...banho, peso_kg: 30 }), 7500);
        assert.equal(
            valorAgendamentoCentavos({ ...banho, peso_kg: null }),
            null);

        // Fixo/"a partir de" usa o tabelado, sem depender do peso.
        assert.equal(valorAgendamentoCentavos({
            servico: 'Vacinação',
            preco_fixo_centavos: 8000,
            peso_kg: null
        }), 8000);

        // Consulta é pelo valor guardado, não pelo tabelado.
        assert.equal(valorAgendamentoCentavos({
            servico: 'Consulta veterinária',
            valor_consulta_centavos: 12000,
            preco_fixo_centavos: 10000,
            peso_kg: 12.5
        }), 12000);
        assert.equal(valorAgendamentoCentavos({
            servico: 'Consulta veterinária',
            valor_consulta_centavos: null,
            preco_fixo_centavos: 10000,
            peso_kg: 12.5
        }), null);
    });

test('consulta: pendente aguardando/confirmada, soma ao concluir',
    async (t) => {
        const {
            base, pool, pet, veterinario, cookieFunc, cookieAna
        } = await montar(t);
        const consulta = await agendarConsulta(
            base, cookieAna, pet, veterinario, 10);
        assert.equal(consulta.valor_consulta_centavos, 12000);

        // Aguardando e confirmada: pendente visível, saldo zero.
        for (const status of [null, 'confirmado']) {
            if (status) {
                const resposta = await mudarStatus(
                    base, cookieFunc, consulta.id, status);
                assert.equal(resposta.status, 200);
            }
            const pontos = await meusPontos(base, cookieAna);
            assert.equal(pontos.saldo, 0);
            assert.equal(pontos.pendentes, 120);
            assert.equal(pontos.pendentes_detalhe.length, 1);
            assert.equal(
                pontos.pendentes_detalhe[0].origem, 'consulta');
            assert.equal(
                pontos.pendentes_detalhe[0].descricao,
                'Consulta veterinária — Dra. Marina Souza');
            assert.equal(pontos.pendentes_detalhe[0].pontos, 120);
            assert.equal(
                String(pontos.pendentes_detalhe[0].agendamento_id),
                String(consulta.id));
            assert.deepEqual(pontos.historico, []);
        }
        assert.equal(pool.pontosMovimentos.length, 0);

        // Concluir credita os 120 pontos, uma única vez.
        const conclusao = await mudarStatus(
            base, cookieFunc, consulta.id, 'concluido');
        assert.equal(conclusao.status, 200);

        let pontos = await meusPontos(base, cookieAna);
        assert.equal(pontos.saldo, 120);
        assert.equal(pontos.pendentes, 0);
        assert.deepEqual(pontos.pendentes_detalhe, []);
        assert.equal(pontos.historico.length, 1);
        assert.equal(pontos.historico[0].tipo, 'credito_servico');
        assert.equal(pontos.historico[0].pontos, 120);
        assert.equal(
            pontos.historico[0].descricao,
            'Consulta veterinária concluída — Dra. Marina Souza');
        assert.equal(
            String(pontos.historico[0].agendamento_id),
            String(consulta.id));
        assert.equal(pontos.historico[0].pedido_id, null);

        // Repetir a conclusão e cancelar depois: 409, sem
        // duplicar nem estornar.
        assert.equal((await mudarStatus(
            base, cookieFunc, consulta.id, 'concluido')).status, 409);
        assert.equal((await mudarStatus(
            base, cookieFunc, consulta.id, 'cancelado')).status, 409);

        pontos = await meusPontos(base, cookieAna);
        assert.equal(pontos.saldo, 120);
        assert.equal(pool.pontosMovimentos.length, 1);
    });

test('outro serviço: pendente pelo porte, soma ao concluir',
    async (t) => {
        const { base, pool, pet, cookieFunc, cookieAna } =
            await montar(t);
        // Thor, 12,5 kg = porte médio: banho de R$ 60,00.
        const banho = await agendar(base, cookieAna, pet, {
            servico: 'Banho',
            data_hora: proximoDiaUtil(10)
        });

        let pontos = await meusPontos(base, cookieAna);
        assert.equal(pontos.saldo, 0);
        assert.equal(pontos.pendentes, 60);
        assert.equal(pontos.pendentes_detalhe[0].origem, 'servico');
        assert.equal(pontos.pendentes_detalhe[0].descricao, 'Banho');
        assert.equal(pontos.pendentes_detalhe[0].pontos, 60);

        await concluir(base, cookieFunc, banho.id);

        pontos = await meusPontos(base, cookieAna);
        assert.equal(pontos.saldo, 60);
        assert.equal(pontos.pendentes, 0);
        assert.equal(pontos.historico[0].tipo, 'credito_servico');
        assert.equal(pontos.historico[0].descricao, 'Banho concluído');
        assert.equal(pool.pontosMovimentos.length, 1);

        // Porte pequeno (5 kg): banho de R$ 45,00 = 45 pontos.
        const pequeno = await criarPet(base, cookieAna, {
            nome: 'Pipoca', peso_kg: 5
        });
        const banhoPequeno = await agendar(base, cookieAna, pequeno, {
            servico: 'Banho',
            data_hora: proximoDiaUtil(11)
        });
        assert.equal((await meusPontos(base, cookieAna)).pendentes, 45);
        await concluir(base, cookieFunc, banhoPequeno.id);
        assert.equal((await meusPontos(base, cookieAna)).saldo, 105);
    });

test('serviço fixo soma pelo tabelado, mesmo sem peso do pet',
    async (t) => {
        const { base, cookieFunc, cookieAna } = await montar(t);
        const semPeso = await criarPet(base, cookieAna, {
            nome: 'Sem Peso'
        });

        // Vacinação: "a partir de" R$ 80,00 tabelados.
        const vacinacao = await agendar(base, cookieAna, semPeso, {
            servico: 'Vacinação',
            data_hora: proximoDiaUtil(10)
        });
        assert.equal((await meusPontos(base, cookieAna)).pendentes, 80);
        await concluir(base, cookieFunc, vacinacao.id);

        const pontos = await meusPontos(base, cookieAna);
        assert.equal(pontos.saldo, 80);
        assert.equal(
            pontos.historico[0].descricao, 'Vacinação concluído');
    });

test('sem valor calculável: nem pendente nem crédito', async (t) => {
        // Banho (por porte) de pet sem peso.
        const { base, pool, cookieFunc, cookieAna } = await montar(t);
        const semPeso = await criarPet(base, cookieAna, {
            nome: 'Sem Peso'
        });
        const banho = await agendar(base, cookieAna, semPeso, {
            servico: 'Banho',
            data_hora: proximoDiaUtil(10)
        });
        assert.equal((await meusPontos(base, cookieAna)).pendentes, 0);
        await concluir(base, cookieFunc, banho.id);
        assert.equal((await meusPontos(base, cookieAna)).saldo, 0);
        assert.equal(pool.pontosMovimentos.length, 0);

        // Consulta sem veterinário ativo: sem valor guardado.
        const semVet = await montar(t, { comVeterinario: false });
        const consulta = await agendarConsulta(
            semVet.base, semVet.cookieAna, semVet.pet, null, 10);
        assert.equal(consulta.valor_consulta_centavos, null);
        assert.equal(
            (await meusPontos(semVet.base, semVet.cookieAna))
                .pendentes, 0);
        await concluir(semVet.base, semVet.cookieFunc, consulta.id);
        assert.equal(
            (await meusPontos(semVet.base, semVet.cookieAna)).saldo,
            0);
        assert.equal(semVet.pool.pontosMovimentos.length, 0);
    });

test('consulta com valor e sem nome: descrição simples',
    async (t) => {
        const {
            base, pool, pet, veterinario, cookieFunc, cookieAna
        } = await montar(t);
        const consulta = await agendarConsulta(
            base, cookieAna, pet, veterinario, 10);
        // Veterinário apagado depois: veterinario_id vira NULL e
        // o valor guardado fica.
        pool.agendamentos
            .find(item => String(item.id) === String(consulta.id))
            .veterinario_id = null;

        await concluir(base, cookieFunc, consulta.id);

        const pontos = await meusPontos(base, cookieAna);
        assert.equal(pontos.saldo, 120);
        assert.equal(
            pontos.historico[0].descricao,
            'Consulta veterinária concluída');
    });

test('agendamento cancelado não soma e o pendente some',
    async (t) => {
        const {
            base, pool, pet, veterinario, cookieFunc, cookieAna
        } = await montar(t);

        const consulta = await agendarConsulta(
            base, cookieAna, pet, veterinario, 10);
        const banho = await agendar(base, cookieAna, pet, {
            servico: 'Banho',
            data_hora: proximoDiaUtil(11)
        });
        assert.equal((await meusPontos(base, cookieAna)).pendentes, 180);

        // Consulta cancelada aguardando; banho cancelado depois
        // de confirmado.
        assert.equal((await mudarStatus(
            base, cookieFunc, consulta.id, 'cancelado')).status, 200);
        await mudarStatus(base, cookieFunc, banho.id, 'confirmado');
        assert.equal((await mudarStatus(
            base, cookieFunc, banho.id, 'cancelado')).status, 200);

        const pontos = await meusPontos(base, cookieAna);
        assert.equal(pontos.saldo, 0);
        assert.equal(pontos.pendentes, 0);
        assert.deepEqual(pontos.pendentes_detalhe, []);
        assert.deepEqual(pontos.historico, []);
        assert.equal(pool.pontosMovimentos.length, 0);
    });

test('pedido já concluído com crédito anterior mantém o saldo',
    async (t) => {
        // Estado de produção antes da 014: pedido concluído já
        // creditado pela regra antiga (377 pontos). A migração
        // não toca nele e o saldo continua valendo.
        const { base, pool, ana, cookieAna } = await montar(t);
        const pedidoId = pool.novoId('pedidos');
        pool.pedidos.push({
            id: pedidoId,
            customer_id: ana.id,
            status: 'concluido',
            recebimento: 'retirada',
            pagamento: 'pagar_na_retirada',
            subtotal_centavos: 37744,
            frete_centavos: 0,
            distancia_entrega_km: null,
            total_centavos: 37744,
            estoque_baixado: true,
            created_at: new Date(),
            updated_at: new Date()
        });
        pool.pontosMovimentos.push({
            id: pool.novoId('pontosMovimentos'),
            customer_id: ana.id,
            order_id: pedidoId,
            appointment_id: null,
            tipo: 'credito_compra',
            pontos: 377,
            descricao: `Compra aprovada — pedido nº ${pedidoId}`,
            created_at: new Date()
        });

        const pontos = await meusPontos(base, cookieAna);
        assert.equal(pontos.saldo, 377);
        assert.equal(pontos.pendentes, 0);
        assert.equal(pontos.historico.length, 1);
        assert.equal(pontos.historico[0].pontos, 377);
    });

test('isolamento entre clientes, 401 deslogado e 403 equipe/cliente',
    async (t) => {
        const {
            base, pet, veterinario,
            cookieDono, cookieFunc, cookieAna, cookieBia
        } = await montar(t);
        const consulta = await agendarConsulta(
            base, cookieAna, pet, veterinario, 10);
        await concluir(base, cookieFunc, consulta.id);
        assert.equal((await meusPontos(base, cookieAna)).saldo, 120);

        const pontosBia = await meusPontos(base, cookieBia);
        assert.equal(pontosBia.saldo, 0);
        assert.equal(pontosBia.pendentes, 0);
        assert.deepEqual(pontosBia.historico, []);

        assert.equal((await get(base, '/api/pontos')).status, 401);
        assert.equal(
            (await get(base, '/api/pontos', cookieDono)).status, 403);

        const outra = await agendarConsulta(
            base, cookieAna, pet, veterinario, 11);
        assert.equal((await mudarStatus(
            base, cookieAna, outra.id, 'confirmado')).status, 403);
        assert.equal((await mudarStatus(
            base, undefined, outra.id, 'confirmado')).status, 401);
    });

test('estorno de serviço espelha o crédito uma única vez',
    async (t) => {
        // Nenhuma rota chama o estorno hoje (concluído é final);
        // o util fica pronto para uma transição futura.
        const {
            base, pool, pet, cookieFunc, cookieAna
        } = await montar(t);
        const banho = await agendar(base, cookieAna, pet, {
            servico: 'Banho',
            data_hora: proximoDiaUtil(10)
        });
        await concluir(base, cookieFunc, banho.id);
        assert.equal((await meusPontos(base, cookieAna)).saldo, 60);

        const estorno = await estornarPontosAgendamento(
            pool, { id: banho.id });
        assert.equal(estorno.tipo, 'estorno_servico');
        assert.equal(estorno.pontos, -60);
        assert.equal(
            await estornarPontosAgendamento(pool, { id: banho.id }),
            null);
        assert.equal((await meusPontos(base, cookieAna)).saldo, 0);
    });

test('migração 014 e schema: coluna, tipos, reversão e preenchimento',
    () => {
        const migracao = fs.readFileSync(path.join(
            __dirname, '..', 'db', 'migrations',
            '014-pontos-conclusao.sql'), 'utf8');
        const schema = fs.readFileSync(path.join(
            __dirname, '..', 'db', 'schema.sql'), 'utf8');

        for (const conteudo of [migracao, schema]) {
            assert.match(conteudo, /appointment_id/);
            assert.match(
                conteudo,
                /REFERENCES appointments \(id\) ON DELETE SET NULL/);
            assert.match(conteudo, /credito_servico/);
            assert.match(conteudo, /estorno_servico/);
            assert.match(
                conteudo, /pontos_movimentos_agendamento_tipo_idx/);
            assert.match(
                conteudo,
                /ON pontos_movimentos \(appointment_id, tipo\)/);
        }

        // Reversão: remove crédito de compra NÃO concluída sem
        // estorno; concluída (e cancelada com estorno) intacta.
        assert.match(migracao, /DELETE FROM pontos_movimentos/);
        assert.match(migracao, /movimento\.tipo = 'credito_compra'/);
        assert.match(migracao, /pedido\.status <> 'concluido'/);
        assert.match(migracao, /estorno_cancelamento/);

        // Preenchimento de compras já concluídas sem duplicar.
        assert.match(
            migracao,
            /FROM orders\s+WHERE status = 'concluido'/);
        assert.match(migracao, /ON CONFLICT \(order_id, tipo\)/);

        // Preenchimento de agendamentos já concluídos: consulta
        // pelo valor guardado, demais pela tabela/porte.
        assert.match(
            migracao, /WHERE appointments\.status = 'concluido'/);
        assert.match(
            migracao, /appointments\.valor_consulta_centavos/);
        assert.match(migracao, /services\.preco_fixo_centavos/);
        assert.match(migracao, /pets\.peso_kg <= 10/);
        assert.match(migracao, /pets\.peso_kg <= 25/);
        assert.match(
            migracao, /ON CONFLICT \(appointment_id, tipo\)/);
    });
