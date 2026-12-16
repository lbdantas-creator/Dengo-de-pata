// Testes da fase 2: papéis/permissões, pets, agendamentos, produtos e
// rotas administrativas, com o mesmo banco falso da fase 1.

const { test } = require('node:test');
const assert = require('node:assert/strict');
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

// Cria uma conta direto no banco falso, com o papel informado.
function semearConta(pool, { nome, email, role = 'cliente' }) {
    const conta = {
        id: pool.novoId('clientes'),
        full_name: nome,
        cpf: role === 'cliente' ? String(10000000000 + pool.clientes.length) : null,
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

// Faz login e devolve o cookie de sessão.
async function login(base, email) {
    const resposta = await post(base, '/api/auth/login', {
        email,
        senha: SENHA
    });

    assert.equal(resposta.status, 200, `login de ${email}`);
    return resposta.headers.get('set-cookie').split(';')[0];
}

// Próximo dia com o dia da semana pedido (0=domingo ... 6=sábado), pelo
// menos daqui a 3 dias, às 10:00 de Salvador (13:00 UTC).
function proximaData(diaSemanaDesejado, horaSalvador = 10) {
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
        const diasSemana = {
            Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6
        };

        if (diasSemana[valor.weekday] === diaSemanaDesejado) {
            const data = `${valor.year}-${valor.month}-${valor.day}`;
            return {
                data,
                isoUtc: `${data}T${String(horaSalvador + 3).padStart(2, '0')}:00:00.000Z`,
                isoLocal: `${data}T${String(horaSalvador).padStart(2, '0')}:00:00`
            };
        }
    }

    throw new Error('data não encontrada');
}

// Um dia útil (segunda a sábado) no futuro.
function proximoDiaUtil(horaSalvador = 10) {
    for (let dia = 1; dia <= 6; dia++) {
        const candidato = proximaData(dia, horaSalvador);

        if (new Date(candidato.isoUtc) > new Date(Date.now() + 86400000)) {
            // O mais próximo entre os dias úteis candidatos
            const todos = [1, 2, 3, 4, 5, 6]
                .map(d => proximaData(d, horaSalvador))
                .sort((a, b) => a.isoUtc.localeCompare(b.isoUtc));
            return todos[0];
        }
    }

    throw new Error('dia útil não encontrado');
}

async function criarPet(base, cookie, nome = 'Thor') {
    const resposta = await post(base, '/api/pets', {
        nome,
        especie: 'Cachorro',
        raca: 'Vira-lata',
        sexo: 'Macho',
        peso_kg: 12.5
    }, cookie);

    assert.equal(resposta.status, 201);
    return (await resposta.json()).pet;
}

test('cadastro público não vira dono mesmo enviando role', async (t) => {
    const { base, pool } = await iniciarApi(t);

    const resposta = await post(base, '/api/auth/register', {
        nome: 'Ellen',
        cpf: '529.982.247-25',
        email: 'ellen@exemplo.com',
        whatsapp: '71999999999',
        senha: SENHA,
        role: 'dono',
        ativo: false
    });

    assert.equal(resposta.status, 201);
    const corpo = await resposta.json();
    assert.equal(corpo.cliente.role, 'cliente');
    assert.equal(pool.clientes[0].role, 'cliente');
    assert.equal(pool.clientes[0].ativo, true);
});

test('/me devolve o papel e cliente não acessa a área administrativa', async (t) => {
    const pool = new PoolFake();
    semearConta(pool, { nome: 'Cliente', email: 'cliente@exemplo.com' });
    semearConta(pool, {
        nome: 'Funcionária',
        email: 'func@exemplo.com',
        role: 'funcionario'
    });
    const { base } = await iniciarApi(t, pool);

    const cookieCliente = await login(base, 'cliente@exemplo.com');
    const me = await get(base, '/api/auth/me', cookieCliente);
    assert.equal((await me.json()).cliente.role, 'cliente');

    const agendaCliente = await get(
        base, '/api/admin/agendamentos', cookieCliente
    );
    assert.equal(agendaCliente.status, 403);

    const resumoCliente = await get(base, '/api/admin/resumo', cookieCliente);
    assert.equal(resumoCliente.status, 403);

    const cookieFunc = await login(base, 'func@exemplo.com');

    // Funcionário vê a agenda, mas não o resumo do dono.
    const agendaFunc = await get(base, '/api/admin/agendamentos', cookieFunc);
    assert.equal(agendaFunc.status, 200);

    const resumoFunc = await get(base, '/api/admin/resumo', cookieFunc);
    assert.equal(resumoFunc.status, 403);

    // Sem login, rota protegida responde 401.
    const semLogin = await get(base, '/api/admin/agendamentos');
    assert.equal(semLogin.status, 401);
});

test('pet de outro cliente responde 404 e não aparece na lista', async (t) => {
    const pool = new PoolFake();
    semearConta(pool, { nome: 'Ana', email: 'ana@exemplo.com' });
    semearConta(pool, { nome: 'Bia', email: 'bia@exemplo.com' });
    const { base } = await iniciarApi(t, pool);

    const cookieAna = await login(base, 'ana@exemplo.com');
    const cookieBia = await login(base, 'bia@exemplo.com');
    const pet = await criarPet(base, cookieAna);

    const consultaBia = await get(base, `/api/pets/${pet.id}`, cookieBia);
    assert.equal(consultaBia.status, 404);

    const edicaoBia = await patch(
        base, `/api/pets/${pet.id}`, { nome: 'Outro' }, cookieBia
    );
    assert.equal(edicaoBia.status, 404);

    const listaBia = await get(base, '/api/pets', cookieBia);
    assert.deepEqual((await listaBia.json()).pets, []);

    // A dona do pet edita e arquiva normalmente.
    const edicaoAna = await patch(
        base, `/api/pets/${pet.id}`, { peso_kg: '13,2' }, cookieAna
    );
    assert.equal(edicaoAna.status, 200);
    assert.equal((await edicaoAna.json()).pet.peso_kg, 13.2);

    const arquivar = await requisicao(
        base, 'DELETE', `/api/pets/${pet.id}`, { cookie: cookieAna }
    );
    assert.equal(arquivar.status, 200);
    assert.equal((await arquivar.json()).pet.ativo, false);

    const listaAna = await get(base, '/api/pets', cookieAna);
    assert.deepEqual((await listaAna.json()).pets, []);
});

test('agendamento válido nasce aguardando confirmação, no fuso de Salvador', async (t) => {
    const pool = new PoolFake();
    semearConta(pool, { nome: 'Ana', email: 'ana@exemplo.com' });
    const { base } = await iniciarApi(t, pool);
    const cookie = await login(base, 'ana@exemplo.com');
    const pet = await criarPet(base, cookie);
    const quando = proximoDiaUtil(10);

    // Horário sem fuso é interpretado como horário de Salvador:
    // 10:00 lá são 13:00 UTC.
    const resposta = await post(base, '/api/agendamentos', {
        pet_id: pet.id,
        servico: 'Atendimento veterinário',
        data_hora: quando.isoLocal,
        observacoes: 'Ele é medroso com secador.'
    }, cookie);

    assert.equal(resposta.status, 201);
    const { agendamento } = await resposta.json();
    assert.equal(agendamento.status, 'aguardando_confirmacao');
    // O nome antigo do serviço é normalizado para o canônico.
    assert.equal(agendamento.servico, 'Consulta veterinária');
    assert.equal(
        new Date(agendamento.data_hora).toISOString(),
        quando.isoUtc
    );
});

test('agendamento fora das regras é rejeitado: domingo, fora de hora e passado', async (t) => {
    const pool = new PoolFake();
    semearConta(pool, { nome: 'Ana', email: 'ana@exemplo.com' });
    const { base } = await iniciarApi(t, pool);
    const cookie = await login(base, 'ana@exemplo.com');
    const pet = await criarPet(base, cookie);

    const domingo = await post(base, '/api/agendamentos', {
        pet_id: pet.id,
        servico: 'Banho e tosa',
        data_hora: proximaData(0, 10).isoLocal
    }, cookie);
    assert.equal(domingo.status, 400);

    const foraDeHora = await post(base, '/api/agendamentos', {
        pet_id: pet.id,
        servico: 'Banho e tosa',
        data_hora: proximoDiaUtil(18).isoLocal
    }, cookie);
    assert.equal(foraDeHora.status, 400);

    const quebrado = await post(base, '/api/agendamentos', {
        pet_id: pet.id,
        servico: 'Banho e tosa',
        data_hora: `${proximoDiaUtil(10).data}T10:30:00`
    }, cookie);
    assert.equal(quebrado.status, 400);

    const passado = await post(base, '/api/agendamentos', {
        pet_id: pet.id,
        servico: 'Banho e tosa',
        data_hora: '2020-01-06T10:00:00'
    }, cookie);
    assert.equal(passado.status, 400);

    const taxi = await post(base, '/api/agendamentos', {
        pet_id: pet.id,
        servico: 'Táxi pet',
        data_hora: proximoDiaUtil(10).isoLocal
    }, cookie);
    assert.equal(taxi.status, 400);
});

test('conflito de serviço/horário responde 409 e cancelar libera o horário', async (t) => {
    const pool = new PoolFake();
    semearConta(pool, { nome: 'Ana', email: 'ana@exemplo.com' });
    semearConta(pool, { nome: 'Bia', email: 'bia@exemplo.com' });
    const { base } = await iniciarApi(t, pool);
    const cookieAna = await login(base, 'ana@exemplo.com');
    const cookieBia = await login(base, 'bia@exemplo.com');
    const petAna = await criarPet(base, cookieAna, 'Thor');
    const petBia = await criarPet(base, cookieBia, 'Mel');
    const quando = proximoDiaUtil(11);

    const primeiro = await post(base, '/api/agendamentos', {
        pet_id: petAna.id,
        servico: 'Banho e tosa',
        data_hora: quando.isoUtc
    }, cookieAna);
    assert.equal(primeiro.status, 201);
    const agendamento = (await primeiro.json()).agendamento;

    const conflito = await post(base, '/api/agendamentos', {
        pet_id: petBia.id,
        servico: 'Banho e tosa',
        data_hora: quando.isoUtc
    }, cookieBia);
    assert.equal(conflito.status, 409);

    // Outro serviço no mesmo horário pode.
    const outroServico = await post(base, '/api/agendamentos', {
        pet_id: petBia.id,
        servico: 'Vacinação',
        data_hora: quando.isoUtc
    }, cookieBia);
    assert.equal(outroServico.status, 201);

    // Ana cancela dentro do prazo e o horário libera para a Bia.
    const cancelar = await patch(
        base, `/api/agendamentos/${agendamento.id}/cancelar`, {}, cookieAna
    );
    assert.equal(cancelar.status, 200);
    assert.equal((await cancelar.json()).agendamento.status, 'cancelado');

    const depois = await post(base, '/api/agendamentos', {
        pet_id: petBia.id,
        servico: 'Banho e tosa',
        data_hora: quando.isoUtc
    }, cookieBia);
    assert.equal(depois.status, 201);
});

test('cancelamento fora do prazo de 2 horas é recusado', async (t) => {
    const pool = new PoolFake();
    const ana = semearConta(pool, { nome: 'Ana', email: 'ana@exemplo.com' });
    const { base } = await iniciarApi(t, pool);
    const cookie = await login(base, 'ana@exemplo.com');
    const pet = await criarPet(base, cookie);

    // Agendamento daqui a 1 hora, semeado direto no banco falso.
    pool.agendamentos.push({
        id: pool.novoId('agendamentos'),
        customer_id: ana.id,
        pet_id: pet.id,
        servico: 'Banho e tosa',
        data_hora: new Date(Date.now() + 60 * 60 * 1000),
        status: 'confirmado',
        observacoes: null,
        created_at: new Date(),
        updated_at: new Date()
    });

    const resposta = await patch(
        base,
        `/api/agendamentos/${pool.agendamentos[0].id}/cancelar`,
        {},
        cookie
    );

    assert.equal(resposta.status, 409);
    assert.match((await resposta.json()).mensagem, /2 horas/);
});

test('equipe muda status só pelas transições válidas', async (t) => {
    const pool = new PoolFake();
    semearConta(pool, { nome: 'Ana', email: 'ana@exemplo.com' });
    semearConta(pool, {
        nome: 'Funcionária',
        email: 'func@exemplo.com',
        role: 'funcionario'
    });
    const { base } = await iniciarApi(t, pool);
    const cookieCliente = await login(base, 'ana@exemplo.com');
    const cookieFunc = await login(base, 'func@exemplo.com');
    const pet = await criarPet(base, cookieCliente);

    const criado = await post(base, '/api/agendamentos', {
        pet_id: pet.id,
        servico: 'Banho e tosa',
        data_hora: proximoDiaUtil(14).isoUtc
    }, cookieCliente);
    const agendamento = (await criado.json()).agendamento;

    // A agenda da equipe traz pet e contato do tutor.
    const agenda = await get(base, '/api/admin/agendamentos', cookieFunc);
    const itens = (await agenda.json()).agendamentos;
    assert.equal(itens.length, 1);
    assert.equal(itens[0].pet.nome, 'Thor');
    assert.equal(itens[0].cliente.whatsapp, '71999999999');

    // Aguardando não pula direto para concluído.
    const pulo = await patch(
        base,
        `/api/admin/agendamentos/${agendamento.id}/status`,
        { status: 'concluido' },
        cookieFunc
    );
    assert.equal(pulo.status, 409);

    const confirmar = await patch(
        base,
        `/api/admin/agendamentos/${agendamento.id}/status`,
        { status: 'confirmado' },
        cookieFunc
    );
    assert.equal(confirmar.status, 200);

    const concluir = await patch(
        base,
        `/api/admin/agendamentos/${agendamento.id}/status`,
        { status: 'concluido' },
        cookieFunc
    );
    assert.equal(concluir.status, 200);

    // Concluído é final.
    const reabrir = await patch(
        base,
        `/api/admin/agendamentos/${agendamento.id}/status`,
        { status: 'cancelado' },
        cookieFunc
    );
    assert.equal(reabrir.status, 409);
});

test('funcionário cadastra produto sem preço; preço e publicação são do dono', async (t) => {
    const pool = new PoolFake();
    semearConta(pool, {
        nome: 'Dona',
        email: 'dona@exemplo.com',
        role: 'dono'
    });
    semearConta(pool, {
        nome: 'Funcionária',
        email: 'func@exemplo.com',
        role: 'funcionario'
    });
    semearConta(pool, { nome: 'Cliente', email: 'cliente@exemplo.com' });
    const { base } = await iniciarApi(t, pool);
    const cookieDono = await login(base, 'dona@exemplo.com');
    const cookieFunc = await login(base, 'func@exemplo.com');
    const cookieCliente = await login(base, 'cliente@exemplo.com');

    // Cliente não cadastra produto.
    const clienteTentando = await post(base, '/api/produtos', {
        nome: 'Ração',
        categoria: 'Alimentação'
    }, cookieCliente);
    assert.equal(clienteTentando.status, 403);

    // Funcionário cadastra sem preço: nasce aguardando precificação.
    const criado = await post(base, '/api/produtos', {
        nome: 'Ração Premium',
        marca: 'Dengo',
        categoria: 'Alimentação',
        para: 'caes',
        tamanho_volume: '1kg',
        estoque: 10,
        disponivel: true
    }, cookieFunc);
    assert.equal(criado.status, 201);
    const produto = (await criado.json()).produto;
    assert.equal(produto.preco_centavos, null);
    assert.equal(produto.publicado, false);
    assert.equal(produto.marca, 'Dengo');
    assert.equal(produto.para, 'caes');
    assert.equal(produto.tamanho_volume, '1kg');
    assert.equal(produto.estoque, 10);

    // Público fora da lista da Central do lojista é rejeitado.
    const paraInvalido = await post(base, '/api/produtos', {
        nome: 'Petisco',
        categoria: 'Alimentação',
        para: 'passaros'
    }, cookieFunc);
    assert.equal(paraInvalido.status, 400);

    // Funcionário tentando definir preço ou publicar: 403, sem aplicar.
    const precoFunc = await patch(
        base, `/api/produtos/${produto.id}`,
        { preco_centavos: 8990 }, cookieFunc
    );
    assert.equal(precoFunc.status, 403);

    const publicarFunc = await patch(
        base, `/api/produtos/${produto.id}`,
        { publicado: true }, cookieFunc
    );
    assert.equal(publicarFunc.status, 403);

    const criarComPreco = await post(base, '/api/produtos', {
        nome: 'Petisco',
        categoria: 'Alimentação',
        preco_centavos: 1990
    }, cookieFunc);
    assert.equal(criarComPreco.status, 403);

    // Funcionário marca tem/não tem normalmente.
    const semEstoque = await patch(
        base, `/api/produtos/${produto.id}`,
        { disponivel: false, estoque: 0 }, cookieFunc
    );
    assert.equal(semEstoque.status, 200);

    // A vitrine pública ainda não mostra o produto sem preço/publicação.
    const vitrineAntes = await get(base, '/api/produtos');
    assert.deepEqual((await vitrineAntes.json()).produtos, []);

    // Dono não publica sem preço...
    const publicarSemPreco = await patch(
        base, `/api/produtos/${produto.id}`,
        { publicado: true }, cookieDono
    );
    assert.equal(publicarSemPreco.status, 400);

    // ...mas define o preço e publica; o produto aparece na vitrine,
    // mesmo indisponível (para mostrar esgotado).
    const precificar = await patch(
        base, `/api/produtos/${produto.id}`,
        { preco_centavos: 8990, publicado: true }, cookieDono
    );
    assert.equal(precificar.status, 200);

    const vitrineDepois = await get(base, '/api/produtos');
    const produtos = (await vitrineDepois.json()).produtos;
    assert.equal(produtos.length, 1);
    assert.equal(produtos[0].preco_centavos, 8990);
    assert.equal(produtos[0].disponivel, false);

    // A equipe logada vê todos, inclusive os não publicados.
    const listaEquipe = await get(base, '/api/produtos', cookieFunc);
    assert.equal((await listaEquipe.json()).produtos.length, 1);
});

test('dono cria funcionário; desativar derruba sessão e login', async (t) => {
    const pool = new PoolFake();
    const dono = semearConta(pool, {
        nome: 'Dona',
        email: 'dona@exemplo.com',
        role: 'dono'
    });
    const cliente = semearConta(pool, {
        nome: 'Cliente',
        email: 'cliente@exemplo.com'
    });
    const { base } = await iniciarApi(t, pool);
    const cookieDono = await login(base, 'dona@exemplo.com');

    // Sem CPF também pode; a senha inicial é definida pelo dono.
    const criado = await post(base, '/api/admin/funcionarios', {
        nome: 'Maria Funcionária',
        email: 'maria@exemplo.com',
        whatsapp: '71988887777',
        senha: SENHA
    }, cookieDono);
    assert.equal(criado.status, 201);
    const funcionario = (await criado.json()).funcionario;
    assert.equal(funcionario.role, 'funcionario');

    const cookieFunc = await login(base, 'maria@exemplo.com');
    const meAntes = await get(base, '/api/auth/me', cookieFunc);
    assert.equal(meAntes.status, 200);
    assert.equal((await meAntes.json()).cliente.role, 'funcionario');

    // Dono não se desativa por essa rota, nem desativa cliente por ela.
    const desativarDono = await patch(
        base, `/api/admin/funcionarios/${dono.id}`,
        { ativo: false }, cookieDono
    );
    assert.equal(desativarDono.status, 403);

    const desativarCliente = await patch(
        base, `/api/admin/funcionarios/${cliente.id}`,
        { ativo: false }, cookieDono
    );
    assert.equal(desativarCliente.status, 403);

    const desativar = await patch(
        base, `/api/admin/funcionarios/${funcionario.id}`,
        { ativo: false }, cookieDono
    );
    assert.equal(desativar.status, 200);

    // A sessão antiga cai e o login é recusado enquanto inativa.
    const meDepois = await get(base, '/api/auth/me', cookieFunc);
    assert.equal(meDepois.status, 401);

    const loginDepois = await post(base, '/api/auth/login', {
        email: 'maria@exemplo.com',
        senha: SENHA
    });
    assert.equal(loginDepois.status, 403);

    // Reativar devolve o acesso pelo login normal.
    const reativar = await patch(
        base, `/api/admin/funcionarios/${funcionario.id}`,
        { ativo: true }, cookieDono
    );
    assert.equal(reativar.status, 200);
    await login(base, 'maria@exemplo.com');
});

test('resumo do dono conta agendamentos, clientes, pets e produtos', async (t) => {
    const pool = new PoolFake();
    semearConta(pool, {
        nome: 'Dona',
        email: 'dona@exemplo.com',
        role: 'dono'
    });
    semearConta(pool, { nome: 'Ana', email: 'ana@exemplo.com' });
    const { base } = await iniciarApi(t, pool);
    const cookieDono = await login(base, 'dona@exemplo.com');
    const cookieCliente = await login(base, 'ana@exemplo.com');
    const pet = await criarPet(base, cookieCliente);

    await post(base, '/api/agendamentos', {
        pet_id: pet.id,
        servico: 'Banho e tosa',
        data_hora: proximoDiaUtil(9).isoUtc
    }, cookieCliente);

    await post(base, '/api/produtos', {
        nome: 'Ração Premium',
        categoria: 'Alimentação',
        preco_centavos: 8990,
        publicado: true,
        disponivel: false,
        estoque: 0
    }, cookieDono);

    await post(base, '/api/produtos', {
        nome: 'Brinquedo',
        categoria: 'Brinquedos'
    }, cookieDono);

    const resposta = await get(base, '/api/admin/resumo', cookieDono);
    assert.equal(resposta.status, 200);

    const { resumo } = await resposta.json();
    assert.equal(resumo.agendamentos_por_status.aguardando_confirmacao, 1);
    assert.equal(resumo.agendamentos_por_status.confirmado, 0);
    assert.equal(resumo.total_clientes, 1);
    assert.equal(resumo.pets_ativos, 1);
    assert.equal(resumo.produtos.publicados, 1);
    assert.equal(resumo.produtos.indisponiveis, 1);
    assert.equal(resumo.produtos.aguardando_preco, 1);
});
