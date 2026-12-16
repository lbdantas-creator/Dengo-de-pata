// Banco falso dos testes: imita as consultas que as rotas fazem,
// guardando os dados em memória.
//
// Ele reconhece cada consulta pelo começo do SQL (normalizado) e aplica
// as mesmas regras importantes do PostgreSQL: unicidade de e-mail/CPF,
// um agendamento ativo por serviço/horário, sessões expiradas, etc.
// Assim os testes exercitam as rotas de verdade, sem precisar de um
// PostgreSQL instalado.

class PoolFake {
    constructor() {
        this.newsletter = [];
        this.clientes = [];
        this.sessoes = [];
        this.pets = [];
        this.agendamentos = [];
        this.produtos = [];
        this.bancoFora = false;
        this.proximosIds = {
            clientes: 1,
            pets: 1,
            agendamentos: 1,
            produtos: 1
        };
    }

    novoId(tabela) {
        return this.proximosIds[tabela]++;
    }

    async connect() {
        return {
            query: (sql, params) => this.query(sql, params),
            release: () => {}
        };
    }

    erroDuplicado(constraint) {
        const erro = new Error('duplicate key');
        erro.code = '23505';
        erro.constraint = constraint;
        return erro;
    }

    // Aplica um UPDATE dinâmico ("campo = $3, outro = $4, updated_at =
    // NOW()") sobre o registro, usando os parâmetros a partir do índice
    // informado.
    aplicarUpdate(registro, consulta, params, primeiroParametro) {
        const trechoSet = consulta
            .slice(consulta.indexOf(' SET ') + 5, consulta.indexOf(' WHERE '));

        for (const atribuicao of trechoSet.split(', ')) {
            const casamento = atribuicao.match(/^(\w+) = \$(\d+)$/);

            if (casamento) {
                registro[casamento[1]] = params[Number(casamento[2]) - 1];
            } else if (atribuicao === 'ativo = FALSE') {
                registro.ativo = false;
            }
        }

        registro.updated_at = new Date();
        void primeiroParametro;
    }

    async query(sql, params = []) {
        if (this.bancoFora) {
            throw new Error('banco indisponível (simulado)');
        }

        const consulta = sql.replace(/\s+/g, ' ').trim();

        if (consulta === 'SELECT 1') {
            return { rows: [{ '?column?': 1 }] };
        }

        if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(consulta)) {
            return { rows: [] };
        }

        // ---------- newsletter ----------
        if (consulta.startsWith('INSERT INTO newsletter')) {
            const [nome, email, whatsapp, preferencia] = params;

            if (this.newsletter.some(item => item.email === email)) {
                throw this.erroDuplicado('newsletter_email_unique');
            }

            this.newsletter.push({ nome, email, whatsapp, preferencia });
            return { rows: [] };
        }

        // ---------- contas (clientes, funcionários, dono) ----------
        if (consulta.startsWith('INSERT INTO customers')) {
            const [full_name, cpf, email, password_hash, whatsapp] = params;
            const role = consulta.includes("'funcionario'")
                ? 'funcionario'
                : 'cliente';

            if (cpf && this.clientes.some(cliente => cliente.cpf === cpf)) {
                throw this.erroDuplicado('customers_cpf_unique');
            }

            if (this.clientes.some(cliente => cliente.email === email)) {
                throw this.erroDuplicado('customers_email_unique');
            }

            const cliente = {
                id: this.novoId('clientes'),
                full_name,
                cpf,
                email,
                password_hash,
                whatsapp,
                role,
                ativo: true,
                created_at: new Date()
            };
            this.clientes.push(cliente);

            return {
                rows: [{
                    id: cliente.id,
                    full_name,
                    email,
                    whatsapp,
                    role,
                    ativo: true,
                    created_at: cliente.created_at
                }]
            };
        }

        if (consulta.startsWith('INSERT INTO customer_sessions')) {
            const [customer_id, token_hash, expires_at] = params;
            this.sessoes.push({ customer_id, token_hash, expires_at });
            return { rows: [] };
        }

        if (consulta.startsWith('DELETE FROM customer_sessions') &&
            consulta.includes('expires_at <= NOW()')) {
            const [customer_id] = params;
            this.sessoes = this.sessoes.filter(sessao =>
                !(sessao.customer_id === customer_id &&
                    sessao.expires_at <= new Date())
            );
            return { rows: [] };
        }

        if (consulta.startsWith('DELETE FROM customer_sessions') &&
            consulta.includes('NOT IN')) {
            const [customer_id, limite] = params;
            const doCliente = this.sessoes
                .filter(sessao => sessao.customer_id === customer_id)
                .sort((a, b) => b.expires_at - a.expires_at);
            const manter = new Set(
                doCliente.slice(0, limite).map(sessao => sessao.token_hash)
            );
            this.sessoes = this.sessoes.filter(sessao =>
                sessao.customer_id !== customer_id || manter.has(sessao.token_hash)
            );
            return { rows: [] };
        }

        // Desativar funcionário apaga todas as sessões dele.
        if (consulta.startsWith('DELETE FROM customer_sessions') &&
            consulta.includes('WHERE customer_id = $1')) {
            const [customer_id] = params;
            this.sessoes = this.sessoes.filter(
                sessao => sessao.customer_id !== customer_id
            );
            return { rows: [] };
        }

        if (consulta.startsWith('DELETE FROM customer_sessions')) {
            const [token_hash] = params;
            this.sessoes = this.sessoes.filter(
                sessao => sessao.token_hash !== token_hash
            );
            return { rows: [] };
        }

        if (consulta.includes('FROM customer_sessions') &&
            consulta.includes('INNER JOIN customers')) {
            const [token_hash] = params;
            const sessao = this.sessoes.find(item =>
                item.token_hash === token_hash && item.expires_at > new Date()
            );

            if (!sessao) {
                return { rows: [] };
            }

            const cliente = this.clientes.find(
                item => item.id === sessao.customer_id
            );

            if (!cliente) {
                return { rows: [] };
            }

            return {
                rows: [{
                    id: cliente.id,
                    full_name: cliente.full_name,
                    email: cliente.email,
                    whatsapp: cliente.whatsapp,
                    role: cliente.role || 'cliente',
                    ativo: cliente.ativo !== false
                }]
            };
        }

        // Login: busca a conta pelo e-mail, com o hash da senha.
        if (consulta.includes('password_hash') &&
            consulta.includes('LOWER(email)')) {
            const [email] = params;
            const cliente = this.clientes.find(
                item => item.email.toLowerCase() === email
            );

            if (!cliente) {
                return { rows: [] };
            }

            return {
                rows: [{
                    ...cliente,
                    role: cliente.role || 'cliente',
                    ativo: cliente.ativo !== false
                }]
            };
        }

        // ---------- pets ----------
        if (consulta.startsWith('INSERT INTO pets')) {
            const [customer_id, nome, especie, raca, sexo,
                data_nascimento, peso_kg, informacoes_saude] = params;

            const pet = {
                id: this.novoId('pets'),
                customer_id,
                nome,
                especie,
                raca,
                sexo,
                data_nascimento,
                peso_kg,
                informacoes_saude,
                ativo: true,
                created_at: new Date(),
                updated_at: new Date()
            };
            this.pets.push(pet);

            return { rows: [{ ...pet }] };
        }

        if (consulta.startsWith('UPDATE pets')) {
            const [id, customer_id] = params;
            const pet = this.pets.find(
                item => item.id === id && item.customer_id === customer_id
            );

            if (!pet) {
                return { rows: [] };
            }

            this.aplicarUpdate(pet, consulta, params, 3);
            return { rows: [{ ...pet }] };
        }

        // Checagem de posse antes de agendar.
        if (consulta.startsWith('SELECT id FROM pets')) {
            const [id, customer_id] = params;
            const pet = this.pets.find(item =>
                item.id === id &&
                item.customer_id === customer_id &&
                item.ativo
            );
            return { rows: pet ? [{ id: pet.id }] : [] };
        }

        // Lista de pets do dono (com tutor).
        if (consulta.includes('FROM pets') &&
            consulta.includes('cliente_nome')) {
            const rows = [...this.pets]
                .sort((a, b) => a.nome.localeCompare(b.nome))
                .map(pet => {
                    const tutor = this.clientes.find(
                        cliente => cliente.id === pet.customer_id
                    );
                    return {
                        ...pet,
                        cliente_id: tutor.id,
                        cliente_nome: tutor.full_name,
                        cliente_whatsapp: tutor.whatsapp
                    };
                });
            return { rows };
        }

        // Lista "meus pets".
        if (consulta.includes('FROM pets') &&
            consulta.includes('incluir') === false &&
            consulta.includes('WHERE customer_id = $1')) {
            const [customer_id, incluirArquivados] = params;
            const rows = this.pets
                .filter(pet => pet.customer_id === customer_id &&
                    (incluirArquivados || pet.ativo))
                .sort((a, b) => a.nome.localeCompare(b.nome))
                .map(pet => ({ ...pet }));
            return { rows };
        }

        // Um pet meu.
        if (consulta.includes('FROM pets') &&
            consulta.includes('WHERE id = $1 AND customer_id = $2')) {
            const [id, customer_id] = params;
            const pet = this.pets.find(
                item => item.id === id && item.customer_id === customer_id
            );
            return { rows: pet ? [{ ...pet }] : [] };
        }

        // ---------- agendamentos ----------
        if (consulta.startsWith('SELECT id FROM appointments')) {
            const [servico, data_hora] = params;
            const conflito = this.agendamentos.find(item =>
                item.servico === servico &&
                new Date(item.data_hora).getTime() ===
                    new Date(data_hora).getTime() &&
                item.status !== 'cancelado'
            );
            return { rows: conflito ? [{ id: conflito.id }] : [] };
        }

        if (consulta.startsWith('INSERT INTO appointments')) {
            const [customer_id, pet_id, servico, data_hora, observacoes] =
                params;

            const conflito = this.agendamentos.some(item =>
                item.servico === servico &&
                new Date(item.data_hora).getTime() ===
                    new Date(data_hora).getTime() &&
                item.status !== 'cancelado'
            );

            if (conflito) {
                throw this.erroDuplicado(
                    'appointments_servico_horario_ativo_unique'
                );
            }

            const agendamento = {
                id: this.novoId('agendamentos'),
                customer_id,
                pet_id,
                servico,
                data_hora,
                status: 'aguardando_confirmacao',
                observacoes,
                created_at: new Date(),
                updated_at: new Date()
            };
            this.agendamentos.push(agendamento);

            return { rows: [{ ...agendamento }] };
        }

        // Agenda da equipe (com pet e tutor).
        if (consulta.includes('FROM appointments') &&
            consulta.includes('cliente_nome')) {
            const [status, inicio, fim] = params;
            const rows = this.agendamentos
                .filter(item =>
                    (!status || item.status === status) &&
                    (!inicio ||
                        (new Date(item.data_hora) >= new Date(inicio) &&
                            new Date(item.data_hora) < new Date(fim))))
                .sort((a, b) =>
                    new Date(a.data_hora) - new Date(b.data_hora))
                .map(item => {
                    const pet = this.pets.find(p => p.id === item.pet_id);
                    const tutor = this.clientes.find(
                        cliente => cliente.id === item.customer_id
                    );
                    return {
                        id: item.id,
                        servico: item.servico,
                        data_hora: item.data_hora,
                        status: item.status,
                        observacoes: item.observacoes,
                        pet_id: pet.id,
                        pet_nome: pet.nome,
                        pet_especie: pet.especie,
                        pet_raca: pet.raca,
                        cliente_id: tutor.id,
                        cliente_nome: tutor.full_name,
                        cliente_whatsapp: tutor.whatsapp,
                        cliente_email: tutor.email
                    };
                });
            return { rows };
        }

        // Meus agendamentos.
        if (consulta.includes('FROM appointments') &&
            consulta.includes('pet_nome')) {
            const [customer_id, status] = params;
            const rows = this.agendamentos
                .filter(item => item.customer_id === customer_id &&
                    (!status || item.status === status))
                .sort((a, b) =>
                    new Date(b.data_hora) - new Date(a.data_hora))
                .map(item => {
                    const pet = this.pets.find(p => p.id === item.pet_id);
                    return {
                        ...item,
                        pet_nome: pet.nome,
                        pet_especie: pet.especie
                    };
                });
            return { rows };
        }

        // Um agendamento meu (antes de cancelar).
        if (consulta.startsWith('SELECT id, data_hora, status')) {
            const [id, customer_id] = params;
            const item = this.agendamentos.find(
                agendamento => agendamento.id === id &&
                    agendamento.customer_id === customer_id
            );
            return { rows: item ? [{ ...item }] : [] };
        }

        // Status atual (antes de a equipe mudar).
        if (consulta.startsWith('SELECT id, status FROM appointments')) {
            const [id] = params;
            const item = this.agendamentos.find(
                agendamento => agendamento.id === id
            );
            return { rows: item ? [{ ...item }] : [] };
        }

        if (consulta.startsWith('UPDATE appointments')) {
            // Cancelamento pelo cliente.
            if (consulta.includes("status = 'cancelado'")) {
                const [id, customer_id] = params;
                const item = this.agendamentos.find(agendamento =>
                    agendamento.id === id &&
                    agendamento.customer_id === customer_id &&
                    ['aguardando_confirmacao', 'confirmado']
                        .includes(agendamento.status)
                );

                if (!item) {
                    return { rows: [] };
                }

                item.status = 'cancelado';
                item.updated_at = new Date();
                return { rows: [{ ...item }] };
            }

            // Mudança de status pela equipe.
            const [id, novoStatus, statusAtual] = params;
            const item = this.agendamentos.find(agendamento =>
                agendamento.id === id &&
                agendamento.status === statusAtual
            );

            if (!item) {
                return { rows: [] };
            }

            item.status = novoStatus;
            item.updated_at = new Date();
            return { rows: [{ ...item }] };
        }

        // ---------- produtos ----------
        if (consulta.startsWith('INSERT INTO products')) {
            const [nome, marca, categoria, para, tamanho_volume, descricao,
                preco_centavos, imagem_url, disponivel, estoque, publicado] =
                params;

            const produto = {
                id: this.novoId('produtos'),
                nome,
                marca,
                categoria,
                para,
                tamanho_volume,
                descricao,
                preco_centavos,
                imagem_url,
                disponivel,
                estoque,
                publicado,
                created_at: new Date(),
                updated_at: new Date()
            };
            this.produtos.push(produto);

            return { rows: [{ ...produto }] };
        }

        if (consulta.startsWith('UPDATE products')) {
            const [id] = params;
            const produto = this.produtos.find(item => item.id === id);

            if (!produto) {
                return { rows: [] };
            }

            this.aplicarUpdate(produto, consulta, params, 2);
            return { rows: [{ ...produto }] };
        }

        if (consulta.includes('aguardando_preco')) {
            return {
                rows: [{
                    publicados: this.produtos
                        .filter(produto => produto.publicado).length,
                    indisponiveis: this.produtos.filter(produto =>
                        produto.publicado && !produto.disponivel
                    ).length,
                    aguardando_preco: this.produtos
                        .filter(produto => produto.preco_centavos === null)
                        .length
                }]
            };
        }

        if (consulta.includes('FROM products') &&
            consulta.includes('WHERE id = $1')) {
            const [id] = params;
            const produto = this.produtos.find(item => item.id === id);
            return { rows: produto ? [{ ...produto }] : [] };
        }

        if (consulta.includes('FROM products') &&
            consulta.includes('publicado = TRUE')) {
            const rows = this.produtos
                .filter(produto => produto.publicado &&
                    produto.preco_centavos !== null)
                .sort((a, b) => a.nome.localeCompare(b.nome))
                .map(produto => ({ ...produto }));
            return { rows };
        }

        if (consulta.includes('FROM products') &&
            consulta.includes('ORDER BY created_at DESC')) {
            const rows = [...this.produtos]
                .sort((a, b) => b.created_at - a.created_at)
                .map(produto => ({ ...produto }));
            return { rows };
        }

        // ---------- administração ----------
        if (consulta.includes("WHERE role = 'funcionario'") &&
            consulta.startsWith('SELECT')) {
            const rows = this.clientes
                .filter(cliente => cliente.role === 'funcionario')
                .sort((a, b) => a.full_name.localeCompare(b.full_name))
                .map(cliente => ({
                    id: cliente.id,
                    full_name: cliente.full_name,
                    email: cliente.email,
                    whatsapp: cliente.whatsapp,
                    role: cliente.role,
                    ativo: cliente.ativo !== false,
                    created_at: cliente.created_at || new Date()
                }));
            return { rows };
        }

        if (consulta.startsWith('SELECT id, role FROM customers')) {
            const [id] = params;
            const cliente = this.clientes.find(item => item.id === id);
            return {
                rows: cliente
                    ? [{ id: cliente.id, role: cliente.role || 'cliente' }]
                    : []
            };
        }

        if (consulta.startsWith('UPDATE customers')) {
            const [id, ativo] = params;
            const cliente = this.clientes.find(item =>
                item.id === id && item.role === 'funcionario'
            );

            if (!cliente) {
                return { rows: [] };
            }

            cliente.ativo = ativo;

            return {
                rows: [{
                    id: cliente.id,
                    full_name: cliente.full_name,
                    email: cliente.email,
                    whatsapp: cliente.whatsapp,
                    role: cliente.role,
                    ativo: cliente.ativo,
                    created_at: cliente.created_at || new Date()
                }]
            };
        }

        if (consulta.includes('total_pets')) {
            const rows = this.clientes
                .filter(cliente => (cliente.role || 'cliente') === 'cliente')
                .sort((a, b) => a.full_name.localeCompare(b.full_name))
                .map(cliente => ({
                    id: cliente.id,
                    full_name: cliente.full_name,
                    email: cliente.email,
                    whatsapp: cliente.whatsapp,
                    ativo: cliente.ativo !== false,
                    created_at: cliente.created_at || new Date(),
                    total_pets: this.pets.filter(pet =>
                        pet.customer_id === cliente.id && pet.ativo
                    ).length
                }));
            return { rows };
        }

        // ---------- resumo do dono ----------
        if (consulta.includes('GROUP BY status')) {
            const contagem = {};

            for (const item of this.agendamentos) {
                contagem[item.status] = (contagem[item.status] || 0) + 1;
            }

            return {
                rows: Object.entries(contagem).map(([status, total]) => ({
                    status,
                    total
                }))
            };
        }

        if (consulta.includes('FROM appointments') &&
            consulta.includes("status <> 'cancelado'") &&
            consulta.includes('COUNT')) {
            const [inicio, fim] = params;
            const total = this.agendamentos.filter(item =>
                new Date(item.data_hora) >= new Date(inicio) &&
                new Date(item.data_hora) < new Date(fim) &&
                item.status !== 'cancelado'
            ).length;
            return { rows: [{ total }] };
        }

        if (consulta.includes("role = 'cliente'") &&
            consulta.includes('COUNT')) {
            const total = this.clientes.filter(cliente =>
                (cliente.role || 'cliente') === 'cliente' &&
                cliente.ativo !== false
            ).length;
            return { rows: [{ total }] };
        }

        if (consulta.includes('FROM pets') && consulta.includes('COUNT')) {
            const total = this.pets.filter(pet => pet.ativo).length;
            return { rows: [{ total }] };
        }

        throw new Error(`Consulta não prevista no banco falso: ${consulta}`);
    }
}

module.exports = {
    PoolFake
};
