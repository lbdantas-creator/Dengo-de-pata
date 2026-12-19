// Testes das notificações do cliente (área do coração).
//
// Regras centrais exercitadas aqui:
// - agendar (inclusive consulta com veterinário/modalidade) e
//   comprar geram notificação para o próprio cliente, com serviço,
//   data/hora em America/Bahia, número do pedido, total em R$ e
//   retirada/entrega no texto;
// - confirmar/cancelar/concluir agendamento e avançar o pedido
//   (confirmado, recusado, preparando, pronto para retirada, saiu
//   para entrega, concluído, cancelado) geram nova notificação;
//   repetir a mesma transição responde 409 e não duplica;
// - cancelar pelo próprio cliente também registra, dizendo que foi
//   ele quem cancelou;
// - GET /api/notificacoes devolve mais recentes primeiro com a
//   contagem de não lidas; marcar uma/todas só mexe nas próprias;
//   outra pessoa responde 404, deslogado 401 e equipe 403;
// - se gravar a notificação falhar (banco pré-migração 012),
//   agendamento e pedido continuam valendo.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const bcrypt = require('bcryptjs');
const { criarApp } = require('../app');
const { PoolFake } = require('./pool-fake');
const {
    formatarDataHora,
    formatarReais
} = require('../utils/notificacoes');

const ORIGEM = 'https://landing-pet-kappa.vercel.app';
const SENHA = 'senha-segura';

// Mock determinístico de BrasilAPI + OSRM (mesmo padrão da fase 3):
// qualquer CEP fica a 7,2 km da loja.
function buscarJsonMock() {
    return async (url) => {
        if (url.includes('brasilapi.com.br')) {
            return {
                cep: '40210000',
                state: 'BA',
                city: 'Salvador',
                neighborhood: 'Pituba',
                street: 'Rua Exemplo',
                location: {
                    coordinates: {
                        latitude: '-12.9900',
                        longitude: '-38.5000'
                    }
                }
            };
        }
        return {
            code: 'Ok',
            routes: [{ distance: 7200, duration: 1200 }]
        };
    };
}

async function iniciarApi(t, pool = new PoolFake()) {
    const servidor = criarApp({
        pool,
        buscarJson: buscarJsonMock()
    }).listen(0);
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

// Próximo dia útil (segunda a sábado), pelo menos daqui a 3 dias, na
// hora de Salvador pedida. Devolve o ISO local e a data formatada
// como a notificação deve mostrar (dd/mm/aaaa).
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
            return {
                isoLocal: `${valor.year}-${valor.month}-${valor.day}` +
                    `T${String(horaSalvador).padStart(2, '0')}:00:00`,
                dataFormatada:
                    `${valor.day}/${valor.month}/${valor.year}`,
                horaFormatada:
                    `${String(horaSalvador).padStart(2, '0')}:00`
            };
        }
    }

    throw new Error('dia útil não encontrado');
}

// Loja pronta: dona, funcionária, duas clientes, pet da Ana, um
// produto publicado e uma veterinária (nome em minúsculas de
// propósito, para a notificação capitalizar).
async function montarLoja(t) {
    const pool = new PoolFake();
    semearConta(pool, { nome: 'Dona', email: 'dona@exemplo.com', role: 'dono' });
    semearConta(pool, {
        nome: 'Funcionária',
        email: 'func@exemplo.com',
        role: 'funcionario'
    });
    const ana = semearConta(pool, { nome: 'Ana', email: 'ana@exemplo.com' });
    const bia = semearConta(pool, { nome: 'Bia', email: 'bia@exemplo.com' });

    const produto = {
        id: pool.novoId('produtos'),
        nome: 'Areia higiênica',
        marca: 'Viva Verde',
        categoria: 'Higiene',
        para: 'gatos',
        tamanho_volume: '4kg',
        descricao: null,
        preco_centavos: 6990,
        imagem_url: null,
        disponivel: true,
        estoque: 20,
        publicado: true,
        created_at: new Date(),
        updated_at: new Date()
    };
    pool.produtos.push(produto);

    const veterinaria = {
        id: pool.novoId('veterinarios'),
        nome: 'ana souza',
        especialidade: 'Clínica geral',
        valor_consulta_centavos: 12000,
        ativo: true,
        ordem: 1,
        modalidade: 'ambos',
        horarios: {},
        created_at: new Date(),
        updated_at: new Date()
    };
    pool.veterinarios.push(veterinaria);

    const { base } = await iniciarApi(t, pool);
    const cookieDono = await login(base, 'dona@exemplo.com');
    const cookieFunc = await login(base, 'func@exemplo.com');
    const cookieAna = await login(base, 'ana@exemplo.com');
    const cookieBia = await login(base, 'bia@exemplo.com');

    const petResposta = await post(base, '/api/pets', {
        nome: 'Bolinha',
        especie: 'Gato',
        raca: 'SRD',
        sexo: 'Fêmea',
        peso_kg: 4.2
    }, cookieAna);
    assert.equal(petResposta.status, 201);
    const pet = (await petResposta.json()).pet;

    return {
        base, pool, ana, bia, produto, veterinaria, pet,
        cookieDono, cookieFunc, cookieAna, cookieBia
    };
}

async function notificacoes(base, cookie) {
    const resposta = await get(base, '/api/notificacoes', cookie);
    assert.equal(resposta.status, 200);
    return resposta.json();
}

async function agendar(base, cookie, petId, servico, quando, extra = {}) {
    const resposta = await post(base, '/api/agendamentos', {
        pet_id: petId,
        servico,
        data_hora: quando.isoLocal,
        ...extra
    }, cookie);
    assert.equal(resposta.status, 201, `agendar ${servico}`);
    return (await resposta.json()).agendamento;
}

async function comprarRetirada(base, cookie, produtoId) {
    const resposta = await post(base, '/api/pedidos', {
        recebimento: 'retirada',
        pagamento: 'pagar_na_retirada',
        itens: [{ produto_id: produtoId, quantidade: 1 }]
    }, cookie);
    assert.equal(resposta.status, 201, 'comprar retirada');
    return (await resposta.json()).pedido;
}

async function mudarStatusPedido(base, cookieEquipe, pedidoId, status) {
    return patch(
        base, `/api/admin/pedidos/${pedidoId}/status`, { status },
        cookieEquipe
    );
}

test('formatadores: data/hora em America/Bahia e valor em R$', () => {
    // 13:00 UTC é 10:00 em Salvador; 21/12/2026 é segunda-feira.
    assert.equal(
        formatarDataHora('2026-12-21T13:00:00.000Z'),
        'segunda-feira, 21/12/2026, às 10:00'
    );
    assert.equal(formatarReais(6990), 'R$ 69,90');
    assert.equal(formatarReais(12000), 'R$ 120,00');
    assert.equal(formatarReais(123456), 'R$ 1.234,56');
});

test('agendar consulta gera notificação; loja confirma e conclui', async (t) => {
    const {
        base, pet, veterinaria, cookieAna, cookieFunc
    } = await montarLoja(t);
    const quando = proximoDiaUtil(10);

    const agendamento = await agendar(
        base, cookieAna, pet.id, 'Consulta veterinária', quando,
        {
            veterinario_id: veterinaria.id,
            modalidade_consulta: 'teleconsulta'
        }
    );

    let lista = await notificacoes(base, cookieAna);
    assert.equal(lista.nao_lidas, 1);
    assert.equal(lista.notificacoes.length, 1);
    const criada = lista.notificacoes[0];
    assert.equal(criada.tipo, 'agendamento_criado');
    assert.equal(criada.titulo, 'Agendamento solicitado');
    assert.equal(criada.lida, false);
    assert.match(criada.mensagem, /Você agendou uma consulta veterinária/);
    assert.ok(criada.mensagem.includes(quando.dataFormatada));
    assert.ok(criada.mensagem.includes(`às ${quando.horaFormatada}`));
    assert.match(criada.mensagem, /Ana Souza \(teleconsulta\)/);
    assert.ok(criada.created_at);

    // Loja confirma: nova notificação, mais recente primeiro.
    const confirmar = await patch(
        base, `/api/admin/agendamentos/${agendamento.id}/status`,
        { status: 'confirmado' }, cookieFunc
    );
    assert.equal(confirmar.status, 200);

    lista = await notificacoes(base, cookieAna);
    assert.equal(lista.nao_lidas, 2);
    assert.deepEqual(
        lista.notificacoes.map(item => item.tipo),
        ['agendamento_confirmado', 'agendamento_criado']
    );
    assert.match(
        lista.notificacoes[0].mensagem,
        /foi confirmado pela Dengo de Pata/
    );

    // Repetir a confirmação responde 409 e não duplica.
    const repetir = await patch(
        base, `/api/admin/agendamentos/${agendamento.id}/status`,
        { status: 'confirmado' }, cookieFunc
    );
    assert.equal(repetir.status, 409);
    lista = await notificacoes(base, cookieAna);
    assert.equal(lista.notificacoes.length, 2);

    // Loja conclui o atendimento.
    const concluir = await patch(
        base, `/api/admin/agendamentos/${agendamento.id}/status`,
        { status: 'concluido' }, cookieFunc
    );
    assert.equal(concluir.status, 200);

    lista = await notificacoes(base, cookieAna);
    assert.equal(lista.notificacoes[0].tipo, 'agendamento_concluido');
    assert.equal(lista.nao_lidas, 3);
});

test('cancelamento pela loja e pelo cliente geram registro claro', async (t) => {
    const {
        base, pet, cookieAna, cookieFunc
    } = await montarLoja(t);

    const banho = await agendar(
        base, cookieAna, pet.id, 'Banho', proximoDiaUtil(11)
    );
    const tosa = await agendar(
        base, cookieAna, pet.id, 'Tosa', proximoDiaUtil(14)
    );

    const cancelarLoja = await patch(
        base, `/api/admin/agendamentos/${banho.id}/status`,
        { status: 'cancelado' }, cookieFunc
    );
    assert.equal(cancelarLoja.status, 200);

    const cancelarCliente = await patch(
        base, `/api/agendamentos/${tosa.id}/cancelar`, {}, cookieAna
    );
    assert.equal(cancelarCliente.status, 200);

    const lista = await notificacoes(base, cookieAna);
    const canceladas = lista.notificacoes
        .filter(item => item.tipo === 'agendamento_cancelado');
    assert.equal(canceladas.length, 2);
    assert.match(canceladas[0].mensagem, /Você cancelou seu agendamento de Tosa/);
    assert.match(
        canceladas[1].mensagem,
        /A Dengo de Pata cancelou seu agendamento de Banho/
    );

    // Cancelar de novo responde 409 e não duplica.
    const repetir = await patch(
        base, `/api/agendamentos/${tosa.id}/cancelar`, {}, cookieAna
    );
    assert.equal(repetir.status, 409);
    const depois = await notificacoes(base, cookieAna);
    assert.equal(
        depois.notificacoes
            .filter(item => item.tipo === 'agendamento_cancelado').length,
        2
    );
});

test('comprar para retirada gera notificação e o pedido avança', async (t) => {
    const {
        base, produto, cookieAna, cookieFunc
    } = await montarLoja(t);

    const pedido = await comprarRetirada(base, cookieAna, produto.id);

    let lista = await notificacoes(base, cookieAna);
    assert.equal(lista.nao_lidas, 1);
    assert.equal(lista.notificacoes[0].tipo, 'pedido_criado');
    assert.equal(lista.notificacoes[0].titulo, 'Compra registrada');
    assert.match(
        lista.notificacoes[0].mensagem,
        new RegExp(
            `Você fez uma compra na Dengo de Pata: pedido ` +
            `nº ${pedido.id}, total de R\\$ 69,90, ` +
            'para retirada na loja'
        )
    );

    for (const status of [
        'confirmado', 'preparando', 'pronto_retirada', 'concluido'
    ]) {
        const resposta = await mudarStatusPedido(
            base, cookieFunc, pedido.id, status
        );
        assert.equal(resposta.status, 200, `status ${status}`);
    }

    lista = await notificacoes(base, cookieAna);
    assert.deepEqual(
        lista.notificacoes.map(item => item.tipo),
        [
            'pedido_concluido',
            'pedido_pronto_retirada',
            'pedido_preparando',
            'pedido_confirmado',
            'pedido_criado'
        ]
    );
    assert.match(
        lista.notificacoes[1].mensagem, /pronto para retirada na loja/
    );
    assert.match(lista.notificacoes[0].mensagem, /foi retirado/);

    // Repetir o último status responde 409 e não duplica.
    const repetir = await mudarStatusPedido(
        base, cookieFunc, pedido.id, 'concluido'
    );
    assert.equal(repetir.status, 409);
    lista = await notificacoes(base, cookieAna);
    assert.equal(lista.notificacoes.length, 5);
});

test('pedido de entrega, recusado, cancelado pela loja e pelo cliente', async (t) => {
    const {
        base, produto, cookieAna, cookieFunc
    } = await montarLoja(t);

    // Entrega: criado, confirmado, preparando, saiu, entregue.
    const entregaResposta = await post(base, '/api/pedidos', {
        recebimento: 'entrega',
        pagamento: 'pix_apos_confirmacao',
        endereco: {
            cep: '40140000',
            rua: 'Rua das Flores',
            numero: '123',
            bairro: 'Barra',
            cidade: 'Salvador'
        },
        itens: [{ produto_id: produto.id, quantidade: 1 }]
    }, cookieAna);
    assert.equal(entregaResposta.status, 201);
    const entrega = (await entregaResposta.json()).pedido;

    let lista = await notificacoes(base, cookieAna);
    assert.match(lista.notificacoes[0].mensagem, /para entrega/);
    assert.ok(
        lista.notificacoes[0].mensagem.includes(
            formatarReais(entrega.total_centavos)
        )
    );

    for (const status of [
        'confirmado', 'preparando', 'saiu_entrega', 'concluido'
    ]) {
        const resposta = await mudarStatusPedido(
            base, cookieFunc, entrega.id, status
        );
        assert.equal(resposta.status, 200, `status ${status}`);
    }

    lista = await notificacoes(base, cookieAna);
    assert.deepEqual(
        lista.notificacoes.slice(0, 4).map(item => item.tipo),
        [
            'pedido_concluido',
            'pedido_saiu_entrega',
            'pedido_preparando',
            'pedido_confirmado'
        ]
    );
    assert.match(lista.notificacoes[0].mensagem, /foi entregue/);
    assert.match(lista.notificacoes[1].mensagem, /saiu para entrega/);

    // Recusado pela loja.
    const recusado = await comprarRetirada(base, cookieAna, produto.id);
    assert.equal(
        (await mudarStatusPedido(base, cookieFunc, recusado.id, 'recusado'))
            .status,
        200
    );

    // Cancelado pela loja depois de confirmado.
    const canceladoLoja = await comprarRetirada(
        base, cookieAna, produto.id
    );
    assert.equal(
        (await mudarStatusPedido(
            base, cookieFunc, canceladoLoja.id, 'confirmado'
        )).status,
        200
    );
    assert.equal(
        (await mudarStatusPedido(
            base, cookieFunc, canceladoLoja.id, 'cancelado'
        )).status,
        200
    );

    // Cancelado pelo próprio cliente antes da confirmação.
    const canceladoCliente = await comprarRetirada(
        base, cookieAna, produto.id
    );
    const cancelar = await patch(
        base, `/api/pedidos/${canceladoCliente.id}/cancelar`, {}, cookieAna
    );
    assert.equal(cancelar.status, 200);

    lista = await notificacoes(base, cookieAna);
    const porTipo = tipo => lista.notificacoes
        .filter(item => item.tipo === tipo);
    assert.equal(porTipo('pedido_recusado').length, 1);
    assert.match(
        porTipo('pedido_recusado')[0].mensagem,
        /não conseguiu atender/
    );
    assert.equal(porTipo('pedido_cancelado').length, 2);
    assert.match(
        porTipo('pedido_cancelado')[0].mensagem,
        /Você cancelou seu pedido/
    );
    assert.match(
        porTipo('pedido_cancelado')[1].mensagem,
        /A Dengo de Pata cancelou seu pedido/
    );
});

test('listar, marcar uma/todas, isolamento, deslogado e equipe', async (t) => {
    const {
        base, produto, cookieAna, cookieBia, cookieFunc, cookieDono
    } = await montarLoja(t);

    await comprarRetirada(base, cookieAna, produto.id);
    await comprarRetirada(base, cookieAna, produto.id);
    await comprarRetirada(base, cookieBia, produto.id);

    // Isolamento: cada cliente só vê as próprias.
    const listaAna = await notificacoes(base, cookieAna);
    const listaBia = await notificacoes(base, cookieBia);
    assert.equal(listaAna.notificacoes.length, 2);
    assert.equal(listaAna.nao_lidas, 2);
    assert.equal(listaBia.notificacoes.length, 1);
    assert.equal(listaBia.nao_lidas, 1);

    // Marcar a da outra pessoa responde 404 e não mexe em nada.
    const daBia = listaBia.notificacoes[0];
    const marcarAlheia = await patch(
        base, `/api/notificacoes/${daBia.id}/lida`, {}, cookieAna
    );
    assert.equal(marcarAlheia.status, 404);
    assert.equal((await notificacoes(base, cookieBia)).nao_lidas, 1);

    // Inexistente e id inválido também 404.
    assert.equal(
        (await patch(base, '/api/notificacoes/999999/lida', {}, cookieAna))
            .status,
        404
    );
    assert.equal(
        (await patch(base, '/api/notificacoes/abc/lida', {}, cookieAna))
            .status,
        404
    );

    // Marcar uma própria: ok, contagem cai e a notificação volta lida.
    const primeira = listaAna.notificacoes[0];
    const marcar = await patch(
        base, `/api/notificacoes/${primeira.id}/lida`, {}, cookieAna
    );
    assert.equal(marcar.status, 200);
    const corpoMarcar = await marcar.json();
    assert.equal(corpoMarcar.ok, true);
    assert.equal(corpoMarcar.nao_lidas, 1);
    assert.equal(corpoMarcar.notificacao.id, primeira.id);
    assert.equal(corpoMarcar.notificacao.lida, true);

    // Marcar de novo não é erro.
    const remarcar = await patch(
        base, `/api/notificacoes/${primeira.id}/lida`, {}, cookieAna
    );
    assert.equal(remarcar.status, 200);
    assert.equal((await remarcar.json()).nao_lidas, 1);

    // Marcar todas: zera só as próprias (a da Bia continua não lida).
    const todas = await patch(
        base, '/api/notificacoes/marcar-todas-lidas', {}, cookieAna
    );
    assert.equal(todas.status, 200);
    assert.deepEqual(await todas.json(), { ok: true, nao_lidas: 0 });

    const depoisAna = await notificacoes(base, cookieAna);
    assert.equal(depoisAna.nao_lidas, 0);
    assert.ok(depoisAna.notificacoes.every(item => item.lida));
    assert.equal((await notificacoes(base, cookieBia)).nao_lidas, 1);

    // Deslogado: 401 nas três rotas.
    assert.equal((await get(base, '/api/notificacoes')).status, 401);
    assert.equal(
        (await patch(base, `/api/notificacoes/${primeira.id}/lida`, {}))
            .status,
        401
    );
    assert.equal(
        (await patch(base, '/api/notificacoes/marcar-todas-lidas', {}))
            .status,
        401
    );

    // Equipe (funcionário e dono) não vê notificação de cliente: 403.
    for (const cookieEquipe of [cookieFunc, cookieDono]) {
        assert.equal(
            (await get(base, '/api/notificacoes', cookieEquipe)).status,
            403
        );
        assert.equal(
            (await patch(
                base, '/api/notificacoes/marcar-todas-lidas', {},
                cookieEquipe
            )).status,
            403
        );
    }
});

test('falha ao gravar notificação não quebra agendamento nem pedido', async (t) => {
    const {
        base, pool, pet, produto, cookieAna, cookieFunc
    } = await montarLoja(t);

    // Banco pré-migração 012: INSERT em notifications falha.
    pool.semNotificacoes = true;

    const agendamento = await agendar(
        base, cookieAna, pet.id, 'Banho', proximoDiaUtil(10)
    );
    const confirmarAgendamento = await patch(
        base, `/api/admin/agendamentos/${agendamento.id}/status`,
        { status: 'confirmado' }, cookieFunc
    );
    assert.equal(confirmarAgendamento.status, 200);

    const pedido = await comprarRetirada(base, cookieAna, produto.id);
    const confirmarPedido = await mudarStatusPedido(
        base, cookieFunc, pedido.id, 'confirmado'
    );
    assert.equal(confirmarPedido.status, 200);
    // O estoque foi baixado mesmo sem a notificação.
    assert.equal(pool.produtos[0].estoque, 19);
    assert.equal(pool.notificacoes.length, 0);
});

test('migração 012 e schema criam notifications com índices', () => {
    const migracao = fs.readFileSync(
        path.join(
            __dirname, '..', 'db', 'migrations',
            '012-notificacoes.sql'
        ),
        'utf8'
    );
    const schema = fs.readFileSync(
        path.join(__dirname, '..', 'db', 'schema.sql'),
        'utf8'
    );

    for (const texto of [migracao, schema]) {
        assert.match(texto, /CREATE TABLE IF NOT EXISTS notifications/);
        assert.match(texto, /customer_id BIGINT NOT NULL/);
        assert.match(texto, /REFERENCES customers \(id\) ON DELETE CASCADE/);
        assert.match(texto, /lida\s+BOOLEAN NOT NULL DEFAULT FALSE/);
        assert.match(texto, /notifications_customer_created_idx/);
        assert.match(texto, /notifications_customer_nao_lidas_idx/);
        assert.match(texto, /'agendamento_criado'/);
        assert.match(texto, /'pedido_saiu_entrega'/);
    }

    // A 011 fica livre para as preferências de comunicação paralelas.
    assert.match(migracao, /011 foi deixado livre/);
});
