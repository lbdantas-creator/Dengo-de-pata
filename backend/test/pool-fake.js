// Banco falso dos testes: imita as consultas que as rotas fazem,
// guardando os dados em memória.
//
// Ele reconhece cada consulta pelo começo do SQL (normalizado) e aplica
// as mesmas regras importantes do PostgreSQL: unicidade de e-mail/CPF,
// um agendamento ativo por horário (consulta com veterinário é
// única por veterinário+horário; os demais, por serviço+horário),
// sessões expiradas, etc.
// Assim os testes exercitam as rotas de verdade, sem precisar de um
// PostgreSQL instalado.
//
// Como o pg de verdade, os ids (bigint) voltam como STRING. As
// comparações internas usam mesmoId() para imitar a coerção que o
// PostgreSQL faz ao comparar bigint com número no SQL; as rotas é
// que precisam lidar com id string ao montar Map/comparar em JS.

function mesmoId(a, b) {
    return String(a) === String(b);
}

class PoolFake {
    constructor() {
        this.newsletter = [];
        this.clientes = [];
        this.sessoes = [];
        this.tokensRedefinicao = [];
        this.tokensVerificacao = [];
        this.auditoria = [];
        this.pets = [];
        this.agendamentos = [];
        this.produtos = [];
        this.pedidos = [];
        this.pontosMovimentos = [];
        this.itensPedido = [];
        this.areasEntrega = [];
        this.servicos = [];
        this.veterinarios = [];
        this.notificacoes = [];
        // Migração 016: clínica, alertas e WhatsApp.
        this.prontuarios = [];
        this.prontuarioRevisoes = [];
        this.receitas = [];
        this.receitaRevisoes = [];
        this.arquivosClinicos = [];
        this.alertasInternos = [];
        this.whatsappMensagens = [];
        this.whatsappEventos = [];
        // Linha única de configurações; null simula banco sem a linha
        // (a API usa o padrão: retirada ativa, WhatsApp da dona e
        // frete R$ 8,00 + R$ 1,50/km do Shopping Barra).
        this.configuracaoLoja = null;
        // true simula banco pré-migração 006: consultar as colunas de
        // frete de store_settings falha com 42703, como no PostgreSQL.
        this.semColunasFrete = false;
        // true simula banco pré-migração 012: gravar notificação
        // falha com 42P01 (tabela inexistente), como no PostgreSQL.
        // Serve para provar que agendamento/pedido não quebram.
        this.semNotificacoes = false;
        this.bancoFora = false;
        this.proximosIds = {
            clientes: 1,
            pets: 1,
            agendamentos: 1,
            produtos: 1,
            pedidos: 1,
            pontosMovimentos: 1,
            itensPedido: 1,
            areasEntrega: 1,
            servicos: 1,
            veterinarios: 1,
            notificacoes: 1,
            auditoria: 1,
            prontuarios: 1,
            prontuarioRevisoes: 1,
            receitas: 1,
            receitaRevisoes: 1,
            arquivosClinicos: 1,
            alertasInternos: 1,
            whatsappMensagens: 1,
            whatsappEventos: 1
        };
    }

    novoId(tabela) {
        return String(this.proximosIds[tabela]++);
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

    // Projeção do veterinário como a API devolve (migração 016:
    // whatsapp/crmv/link incluídos; quem filtra por papel é a
    // rota, como no banco de verdade a consulta traz as colunas).
    projetarVeterinario(veterinario) {
        const grade = valor => {
            if (!valor) return {};
            return typeof valor === 'string'
                ? JSON.parse(valor)
                : valor;
        };
        return {
            id: veterinario.id,
            nome: veterinario.nome,
            especialidade: veterinario.especialidade,
            valor_consulta_centavos:
                veterinario.valor_consulta_centavos,
            ativo: veterinario.ativo !== false,
            ordem: veterinario.ordem ?? 0,
            modalidade: veterinario.modalidade ?? 'presencial',
            horarios: grade(veterinario.horarios),
            whatsapp: veterinario.whatsapp ?? null,
            crmv: veterinario.crmv ?? null,
            link_teleconsulta_padrao:
                veterinario.link_teleconsulta_padrao ?? null,
            // Migração 018: quem filtra por papel é a rota.
            assinatura_url: veterinario.assinatura_url ?? null
        };
    }

    // INSERT genérico das tabelas clínicas: lê as colunas da
    // consulta e casa com os parâmetros ($n). Um prontuário por
    // consulta é o único índice que barra com erro (23505).
    inserirClinico(tabela, consulta, params, padroes) {
        const casamento = consulta.match(
            /\(([^)]+)\) VALUES \(([^)]+)\)/
        );
        const colunas = casamento[1].split(', ')
            .map(coluna => coluna.trim());
        const valores = casamento[2].split(', ')
            .map(valor => valor.trim());

        const registro = {
            id: this.novoId(tabela),
            ...padroes,
            created_at: new Date(),
            updated_at: new Date()
        };

        colunas.forEach((coluna, indice) => {
            const valor = valores[indice];
            const parametro = valor.match(/^\$(\d+)/);
            let dado = parametro
                ? params[Number(parametro[1]) - 1]
                : null;
            if ((coluna === 'itens' || coluna === 'snapshot') &&
                typeof dado === 'string') {
                dado = JSON.parse(dado);
            }
            registro[coluna] = dado ?? null;
        });

        if (tabela === 'prontuarios' &&
            this.prontuarios.some(item =>
                mesmoId(item.appointment_id,
                    registro.appointment_id)
            )) {
            throw this.erroDuplicado(
                'prontuarios_appointment_unique'
            );
        }

        this[tabela].push(registro);
        return { rows: [{ ...registro }] };
    }

    // Aplica um UPDATE dinâmico ("campo = $3, outro = $4, updated_at =
    // NOW()") sobre o registro, usando os parâmetros a partir do índice
    // informado.
    aplicarUpdate(registro, consulta, params, primeiroParametro) {
        const trechoSet = consulta
            .slice(consulta.indexOf(' SET ') + 5, consulta.indexOf(' WHERE '));

        for (const atribuicao of trechoSet.split(', ')) {
            const casamento = atribuicao.match(
                /^(\w+) = \$(\d+)(::jsonb)?$/
            );

            if (casamento) {
                const valor = params[Number(casamento[2]) - 1];
                registro[casamento[1]] =
                    casamento[3] && typeof valor === 'string'
                        ? JSON.parse(valor)
                        : valor;
            } else if (atribuicao === 'ativo = FALSE') {
                registro.ativo = false;
            }
        }

        registro.updated_at = new Date();
        void primeiroParametro;
    }

    // Aplica LIMIT $n OFFSET $m da consulta sobre as linhas já
    // filtradas/ordenadas, como o PostgreSQL faria.
    aplicarLimite(rows, consulta, params) {
        const casamento = consulta.match(
            /LIMIT \$(\d+) OFFSET \$(\d+)/
        );
        if (!casamento) {
            return rows;
        }
        const limite = params[Number(casamento[1]) - 1];
        const deslocamento = params[Number(casamento[2]) - 1];
        return rows.slice(deslocamento, deslocamento + limite);
    }

    // Filtro de período [inicio, fim) sobre um campo de data;
    // null em qualquer extremo é sem limite daquele lado.
    noPeriodo(valor, inicio, fim) {
        const instante = new Date(valor).getTime();
        if (inicio && instante < new Date(inicio).getTime()) {
            return false;
        }
        if (fim && instante >= new Date(fim).getTime()) {
            return false;
        }
        return true;
    }

    async query(sql, params = []) {
        if (this.bancoFora) {
            throw new Error('banco indisponível (simulado)');
        }

        const consulta = sql.replace(/\s+/g, ' ').trim();

        if (consulta === 'SELECT 1') {
            return { rows: [{ '?column?': 1 }] };
        }

        if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(consulta) ||
            consulta.startsWith('SAVEPOINT ') ||
            consulta.startsWith('RELEASE SAVEPOINT ') ||
            consulta.startsWith('ROLLBACK TO SAVEPOINT ')) {
            return { rows: [] };
        }


        // ---------- serviços/identidade/equipe/clientes (017) ----------
        // Consultas novas têm marcadores próprios e são tratadas
        // antes dos ramos genéricos antigos.

        // Identidade da loja: leitura e gravação em store_settings
        // (preserva retirada/frete já gravados, e vice-versa).
        if (consulta.includes('nome_loja') &&
            consulta.includes('store_settings')) {
            if (consulta.startsWith('INSERT INTO store_settings')) {
                const [nome_loja, whatsapp_loja, logo_url] = params;
                this.configuracaoLoja = {
                    ...(this.configuracaoLoja || {}),
                    nome_loja,
                    whatsapp_loja,
                    logo_url
                };
                return { rows: [] };
            }
            return {
                rows: this.configuracaoLoja
                    ? [{
                        nome_loja:
                            this.configuracaoLoja.nome_loja ?? null,
                        whatsapp_loja:
                            this.configuracaoLoja.whatsapp_loja ??
                            null,
                        logo_url:
                            this.configuracaoLoja.logo_url ?? null
                    }]
                    : []
            };
        }

        // Alvo da equipe (editar/status/excluir).
        if (consulta.startsWith(
            'SELECT id, role, anonimizado_em FROM customers')) {
            const [id] = params;
            const conta = this.clientes.find(
                item => mesmoId(item.id, id)
            );
            return {
                rows: conta
                    ? [{
                        id: conta.id,
                        role: conta.role || 'cliente',
                        anonimizado_em: conta.anonimizado_em ?? null
                    }]
                    : []
            };
        }

        // Equipe: lista e contagem (sem excluídos/anonimizados).
        if (consulta.includes("role = 'funcionario'") &&
            consulta.includes('anonimizado_em IS NULL') &&
            consulta.startsWith('SELECT')) {
            const [inicio, fim] = params;
            const filtrados = this.clientes.filter(cliente =>
                cliente.role === 'funcionario' &&
                !cliente.anonimizado_em &&
                this.noPeriodo(
                    cliente.created_at || new Date(), inicio, fim));

            if (consulta.includes('COUNT')) {
                return { rows: [{ total: filtrados.length }] };
            }

            const rows = this.aplicarLimite(
                [...filtrados].sort((a, b) =>
                    a.full_name.localeCompare(b.full_name)),
                consulta, params
            ).map(cliente => ({ ...cliente }));
            return { rows };
        }

        // Equipe: criar funcionário (colunas dinâmicas).
        if (consulta.startsWith('INSERT INTO customers') &&
            consulta.includes("'funcionario', NOW()")) {
            const casamento = consulta.match(
                /\(([^)]+)\) VALUES \(([^)]+)\)/
            );
            const colunas = casamento[1].split(', ')
                .map(coluna => coluna.trim());
            const valores = casamento[2].split(', ')
                .map(valor => valor.trim());
            const conta = {
                id: this.novoId('clientes'),
                cpf: null,
                cpf_hash: null,
                cpf_ultimos_digitos: null,
                role: 'funcionario',
                ativo: true,
                anonimizado_em: null,
                email_verificado_em: new Date(),
                created_at: new Date()
            };
            colunas.forEach((coluna, indice) => {
                const parametro = valores[indice].match(/^\$(\d+)/);
                if (parametro) {
                    conta[coluna] =
                        params[Number(parametro[1]) - 1] ?? null;
                }
            });

            if (this.clientes.some(
                cliente => cliente.email === conta.email)) {
                throw this.erroDuplicado('customers_email_unique');
            }
            if (conta.cpf && this.clientes.some(
                cliente => cliente.cpf === conta.cpf)) {
                throw this.erroDuplicado('customers_cpf_unique');
            }
            if (conta.cpf_hash && this.clientes.some(
                cliente => cliente.cpf_hash === conta.cpf_hash)) {
                throw this.erroDuplicado(
                    'customers_cpf_hash_unique'
                );
            }

            this.clientes.push(conta);
            return { rows: [{ ...conta }] };
        }

        // Equipe: excluir funcionário (anonimização).
        if (consulta.startsWith('UPDATE customers') &&
            consulta.includes("'Funcionário excluído'")) {
            const [id, email, password_hash] = params;
            const conta = this.clientes.find(item =>
                mesmoId(item.id, id) &&
                item.role === 'funcionario' &&
                !item.anonimizado_em
            );
            if (!conta) {
                return { rows: [] };
            }
            Object.assign(conta, {
                full_name: 'Funcionário excluído',
                email,
                whatsapp: '',
                cpf: null,
                cpf_hash: null,
                cpf_ultimos_digitos: null,
                password_hash,
                foto_url: null,
                cargo: null,
                data_nascimento: null,
                data_inicio: null,
                endereco_cep: null,
                endereco_rua: null,
                endereco_numero: null,
                endereco_complemento: null,
                endereco_bairro: null,
                endereco_cidade: null,
                endereco_uf: null,
                contato_emergencia_nome: null,
                contato_emergencia_telefone: null,
                observacoes_internas: null,
                ativo: false,
                ofertas_email: false,
                ofertas_whatsapp: false,
                email_verificado_em: null,
                anonimizado_em: new Date()
            });
            return { rows: [{ id: conta.id }] };
        }

        // Equipe: editar funcionário (colunas dinâmicas, com
        // unicidade de e-mail/CPF como no PostgreSQL).
        if (consulta.startsWith('UPDATE customers') &&
            consulta.includes("role = 'funcionario'") &&
            consulta.includes('foto_url')) {
            const [id] = params;
            const conta = this.clientes.find(item =>
                mesmoId(item.id, id) &&
                item.role === 'funcionario' &&
                !item.anonimizado_em
            );
            if (!conta) {
                return { rows: [] };
            }
            const copia = { ...conta };
            this.aplicarUpdate(copia, consulta, params, 2);

            const outro = this.clientes.filter(
                item => !mesmoId(item.id, id)
            );
            if (outro.some(item => item.email === copia.email)) {
                throw this.erroDuplicado('customers_email_unique');
            }
            if (copia.cpf && outro.some(
                item => item.cpf === copia.cpf)) {
                throw this.erroDuplicado('customers_cpf_unique');
            }
            if (copia.cpf_hash && outro.some(
                item => item.cpf_hash === copia.cpf_hash)) {
                throw this.erroDuplicado(
                    'customers_cpf_hash_unique'
                );
            }

            Object.assign(conta, copia);
            return { rows: [{ ...conta }] };
        }

        // Nome da própria conta / correção pela dona.
        if (consulta.startsWith('UPDATE customers') &&
            consulta.includes('SET full_name = $2')) {
            const [id, full_name] = params;
            const conta = this.clientes.find(item =>
                mesmoId(item.id, id) &&
                !item.anonimizado_em &&
                (!consulta.includes("role = 'cliente'") ||
                    (item.role || 'cliente') === 'cliente')
            );
            if (!conta) {
                return { rows: [] };
            }
            conta.full_name = full_name;
            return {
                rows: [{
                    id: conta.id,
                    full_name: conta.full_name,
                    role: conta.role || 'cliente'
                }]
            };
        }

        // Clientes: contadores do resumo (total/ativos/inativos).
        if (consulta.includes('AS total_ativos')) {
            const clientes = this.clientes.filter(cliente =>
                (cliente.role || 'cliente') === 'cliente' &&
                !cliente.anonimizado_em
            );
            return {
                rows: [{
                    total: clientes.length,
                    total_ativos: clientes.filter(
                        cliente => cliente.ativo !== false
                    ).length,
                    total_inativos: clientes.filter(
                        cliente => cliente.ativo === false
                    ).length
                }]
            };
        }

        // Clientes: pontos pendentes de compras da página.
        if (consulta.startsWith(
            'SELECT customer_id, total_centavos FROM orders')) {
            const [ids, statusPendentes] = params;
            return {
                rows: this.pedidos
                    .filter(pedido =>
                        ids.some(id =>
                            mesmoId(id, pedido.customer_id)) &&
                        statusPendentes.includes(pedido.status))
                    .map(pedido => ({
                        customer_id: pedido.customer_id,
                        total_centavos: pedido.total_centavos
                    }))
            };
        }

        // Clientes: nomes dos pets ativos da página.
        if (consulta.startsWith(
            'SELECT customer_id, nome FROM pets')) {
            const [ids] = params;
            return {
                rows: this.pets
                    .filter(pet =>
                        ids.some(id =>
                            mesmoId(id, pet.customer_id)) &&
                        pet.ativo)
                    .sort((a, b) => a.nome.localeCompare(b.nome))
                    .map(pet => ({
                        customer_id: pet.customer_id,
                        nome: pet.nome
                    }))
            };
        }



        // Frete nacional: configuração em store_settings.
        if (consulta.includes('correios_ativo') &&
            consulta.includes('store_settings')) {
            if (consulta.startsWith('INSERT INTO store_settings')) {
                const [correios_ativo, correios_cep_origem,
                    correios_dias_preparo,
                    correios_taxa_embalagem_centavos,
                    provedor_frete_nacional] = params;
                this.configuracaoLoja = {
                    ...(this.configuracaoLoja || {}),
                    correios_ativo,
                    correios_cep_origem,
                    correios_dias_preparo,
                    correios_taxa_embalagem_centavos,
                    provedor_frete_nacional
                };
                return { rows: [] };
            }
            return {
                rows: this.configuracaoLoja
                    ? [{
                        correios_ativo:
                            this.configuracaoLoja.correios_ativo ??
                            null,
                        correios_cep_origem:
                            this.configuracaoLoja
                                .correios_cep_origem ?? null,
                        correios_dias_preparo:
                            this.configuracaoLoja
                                .correios_dias_preparo ?? null,
                        correios_taxa_embalagem_centavos:
                            this.configuracaoLoja
                                .correios_taxa_embalagem_centavos ??
                            null,
                        provedor_frete_nacional:
                            this.configuracaoLoja
                                .provedor_frete_nacional ?? null
                    }]
                    : []
            };
        }

        // Rastreio do pedido nacional (equipe).
        if (consulta.startsWith('SELECT id, metodo_envio')) {
            const [id] = params;
            const pedido = this.pedidos.find(
                item => mesmoId(item.id, id)
            );
            return {
                rows: pedido
                    ? [{
                        id: pedido.id,
                        metodo_envio: pedido.metodo_envio ?? null,
                        transportadora:
                            pedido.transportadora ?? null,
                        codigo_rastreio:
                            pedido.codigo_rastreio ?? null,
                        status_envio: pedido.status_envio ?? null
                    }]
                    : []
            };
        }

        if (consulta.startsWith('UPDATE orders') &&
            consulta.includes('codigo_rastreio = $2')) {
            const [id, codigo_rastreio, status_envio] = params;
            const pedido = this.pedidos.find(
                item => mesmoId(item.id, id)
            );
            if (!pedido) {
                return { rows: [] };
            }
            pedido.codigo_rastreio = codigo_rastreio;
            pedido.status_envio = status_envio;
            pedido.updated_at = new Date();
            return { rows: [{ ...pedido }] };
        }

        // ---------- veterinário + WhatsApp (migração 016) ----------
        // Consultas novas têm marcadores próprios (aliases) e são
        // tratadas antes dos ramos genéricos antigos, que casariam
        // por substring (FROM veterinarians, FROM appointments...).

        // Acesso do veterinário: criar conta vinculada.
        if (consulta.startsWith('INSERT INTO customers') &&
            consulta.includes('veterinarian_id')) {
            const [full_name, email, password_hash, whatsapp,
                veterinarian_id] = params;
            if (this.clientes.some(
                cliente => cliente.email === email
            )) {
                throw this.erroDuplicado('customers_email_unique');
            }
            if (this.clientes.some(cliente =>
                mesmoId(cliente.veterinarian_id, veterinarian_id)
            )) {
                throw this.erroDuplicado(
                    'customers_veterinarian_id_unique'
                );
            }
            const conta = {
                id: this.novoId('clientes'),
                full_name,
                cpf: null,
                cpf_hash: null,
                cpf_ultimos_digitos: null,
                email,
                password_hash,
                whatsapp,
                role: 'veterinario',
                veterinarian_id: String(veterinarian_id),
                ativo: true,
                ofertas_email: false,
                ofertas_whatsapp: false,
                preferencias_comunicacao_atualizadas_em: null,
                email_verificado_em: new Date(),
                anonimizado_em: null,
                created_at: new Date()
            };
            this.clientes.push(conta);
            return { rows: [{ ...conta }] };
        }

        // Acesso existente de um veterinário.
        if (consulta.includes('FROM customers') &&
            consulta.includes('WHERE veterinarian_id = $1')) {
            const [veterinarian_id] = params;
            const conta = this.clientes.find(cliente =>
                mesmoId(cliente.veterinarian_id, veterinarian_id)
            );
            return {
                rows: conta
                    ? [{
                        acesso_customer_id: conta.id,
                        acesso_email: conta.email,
                        acesso_ativo: conta.ativo !== false
                    }]
                    : []
            };
        }

        // Ativar/desativar acesso do veterinário.
        if (consulta.startsWith('UPDATE customers') &&
            consulta.includes('veterinarian_id = $2')) {
            const [id, veterinarian_id, ativo] = params;
            const conta = this.clientes.find(cliente =>
                mesmoId(cliente.id, id) &&
                mesmoId(cliente.veterinarian_id, veterinarian_id)
            );
            if (!conta) {
                return { rows: [] };
            }
            conta.ativo = ativo;
            return {
                rows: [{
                    id: conta.id,
                    email: conta.email,
                    ativo: conta.ativo
                }]
            };
        }

        // Sincroniza o WhatsApp da conta com o do cadastro.
        if (consulta.startsWith('UPDATE customers') &&
            consulta.includes('SET whatsapp = $2')) {
            const [id, whatsapp] = params;
            const conta = this.clientes.find(
                cliente => mesmoId(cliente.id, id)
            );
            if (conta) {
                conta.whatsapp = whatsapp;
            }
            return { rows: conta ? [{ id: conta.id }] : [] };
        }

        // Central: veterinários com o acesso vinculado.
        if (consulta.includes('FROM veterinarians') &&
            consulta.includes('acesso_customer_id')) {
            const rows = [...this.veterinarios]
                .sort((a, b) =>
                    (a.ordem ?? 0) - (b.ordem ?? 0) ||
                    a.nome.localeCompare(b.nome))
                .map(veterinario => {
                    const acesso = this.clientes.find(cliente =>
                        mesmoId(
                            cliente.veterinarian_id, veterinario.id
                        )
                    );
                    return {
                        ...this.projetarVeterinario(veterinario),
                        acesso_customer_id: acesso
                            ? acesso.id
                            : null,
                        acesso_email: acesso ? acesso.email : null,
                        acesso_ativo: acesso
                            ? acesso.ativo !== false
                            : null
                    };
                });
            return { rows };
        }

        // Consulta completa para WhatsApp/presença/teleconsulta.
        if (consulta.includes('AS agendamento_id')) {
            const montar = item => {
                const pet = this.pets.find(
                    p => mesmoId(p.id, item.pet_id)
                );
                const tutor = this.clientes.find(
                    cliente => mesmoId(cliente.id, item.customer_id)
                );
                const veterinario = this.veterinarios.find(
                    v => mesmoId(v.id, item.veterinario_id)
                );
                return {
                    agendamento_id: item.id,
                    customer_id: item.customer_id,
                    pet_id: item.pet_id,
                    servico: item.servico,
                    data_hora: item.data_hora,
                    status: item.status,
                    observacoes: item.observacoes ?? null,
                    veterinario_id: item.veterinario_id ?? null,
                    valor_consulta_centavos:
                        item.valor_consulta_centavos ?? null,
                    modalidade_consulta:
                        item.modalidade_consulta ?? null,
                    link_teleconsulta:
                        item.link_teleconsulta ?? null,
                    presenca_confirmada_em:
                        item.presenca_confirmada_em ?? null,
                    presenca_confirmada_via:
                        item.presenca_confirmada_via ?? null,
                    lembretes_whatsapp_consentidos:
                        item.lembretes_whatsapp_consentidos === true,
                    pet_nome: pet ? pet.nome : null,
                    cliente_nome: tutor ? tutor.full_name : null,
                    cliente_whatsapp: tutor ? tutor.whatsapp : null,
                    cliente_email: tutor ? tutor.email : null,
                    veterinario_nome: veterinario
                        ? veterinario.nome
                        : null,
                    veterinario_whatsapp: veterinario
                        ? veterinario.whatsapp ?? null
                        : null,
                    veterinario_link_padrao: veterinario
                        ? veterinario.link_teleconsulta_padrao ??
                            null
                        : null
                };
            };

            if (consulta.includes('a.id = $1')) {
                const [id] = params;
                const item = this.agendamentos.find(
                    agendamento => mesmoId(agendamento.id, id)
                );
                return { rows: item ? [montar(item)] : [] };
            }

            const [inicio, fim] = params;
            const rows = this.agendamentos
                .filter(item =>
                    item.servico === 'Consulta veterinária' &&
                    item.veterinario_id != null &&
                    ['aguardando_confirmacao', 'confirmado']
                        .includes(item.status) &&
                    new Date(item.data_hora) >= new Date(inicio) &&
                    new Date(item.data_hora) <= new Date(fim))
                .sort((a, b) =>
                    new Date(a.data_hora) - new Date(b.data_hora))
                .map(montar);
            return { rows };
        }

        // Agenda do veterinário (e consultas do paciente dele).
        if (consulta.includes('AS agenda_id')) {
            const [veterinario_id, pet_id, status, inicio, fim] =
                params;
            const rows = this.agendamentos
                .filter(item =>
                    mesmoId(item.veterinario_id, veterinario_id) &&
                    (!pet_id || mesmoId(item.pet_id, pet_id)) &&
                    (!status || item.status === status) &&
                    this.noPeriodo(item.data_hora, inicio, fim))
                .sort((a, b) =>
                    new Date(a.data_hora) - new Date(b.data_hora) ||
                    Number(a.id) - Number(b.id))
                .slice(0, 500)
                .map(item => {
                    const pet = this.pets.find(
                        p => mesmoId(p.id, item.pet_id)
                    );
                    const tutor = this.clientes.find(cliente =>
                        mesmoId(cliente.id, item.customer_id)
                    );
                    const veterinario = this.veterinarios.find(
                        v => mesmoId(v.id, item.veterinario_id)
                    );
                    return {
                        agenda_id: item.id,
                        servico: item.servico,
                        data_hora: item.data_hora,
                        status: item.status,
                        observacoes: item.observacoes ?? null,
                        modalidade_consulta:
                            item.modalidade_consulta ?? null,
                        valor_consulta_centavos:
                            item.valor_consulta_centavos ?? null,
                        link_teleconsulta:
                            item.link_teleconsulta ?? null,
                        presenca_confirmada_em:
                            item.presenca_confirmada_em ?? null,
                        presenca_confirmada_via:
                            item.presenca_confirmada_via ?? null,
                        lembretes_whatsapp_consentidos:
                            item.lembretes_whatsapp_consentidos ===
                                true,
                        pet_id: item.pet_id,
                        customer_id: item.customer_id,
                        veterinario_id: item.veterinario_id,
                        pet_nome: pet.nome,
                        pet_especie: pet.especie,
                        pet_raca: pet.raca ?? null,
                        pet_foto_url: pet.foto_url ?? null,
                        pet_avatar_modelo:
                            pet.avatar_modelo ?? null,
                        cliente_nome: tutor.full_name,
                        cliente_whatsapp: tutor.whatsapp,
                        cliente_email: tutor.email,
                        veterinario_link_padrao: veterinario
                            ? veterinario
                                .link_teleconsulta_padrao ?? null
                            : null
                    };
                });
            return { rows };
        }

        // Pacientes do veterinário (consultas dele com pet/tutor).
        if (consulta.includes('AS paciente_consulta_id')) {
            const [veterinario_id] = params;
            const rows = this.agendamentos
                .filter(item =>
                    mesmoId(item.veterinario_id, veterinario_id))
                .sort((a, b) =>
                    new Date(a.data_hora) - new Date(b.data_hora))
                .map(item => {
                    const pet = this.pets.find(
                        p => mesmoId(p.id, item.pet_id)
                    );
                    const tutor = this.clientes.find(cliente =>
                        mesmoId(cliente.id, item.customer_id)
                    );
                    return {
                        paciente_consulta_id: item.id,
                        pet_id: item.pet_id,
                        data_hora: item.data_hora,
                        status: item.status,
                        pet_nome: pet.nome,
                        pet_especie: pet.especie,
                        pet_raca: pet.raca ?? null,
                        pet_foto_url: pet.foto_url ?? null,
                        pet_avatar_modelo:
                            pet.avatar_modelo ?? null,
                        customer_id: item.customer_id,
                        tutor_nome: tutor.full_name,
                        tutor_whatsapp: tutor.whatsapp,
                        tutor_email: tutor.email
                    };
                });
            return { rows };
        }

        // Pet com tutor (ficha clínica).
        if (consulta.includes('AS ficha_pet_id')) {
            const [id] = params;
            const pet = this.pets.find(
                item => mesmoId(item.id, id)
            );
            if (!pet) {
                return { rows: [] };
            }
            const tutor = this.clientes.find(cliente =>
                mesmoId(cliente.id, pet.customer_id)
            );
            return {
                rows: [{
                    ficha_pet_id: pet.id,
                    customer_id: pet.customer_id,
                    nome: pet.nome,
                    especie: pet.especie,
                    raca: pet.raca ?? null,
                    sexo: pet.sexo ?? null,
                    data_nascimento: pet.data_nascimento ?? null,
                    peso_kg: pet.peso_kg ?? null,
                    informacoes_saude:
                        pet.informacoes_saude ?? null,
                    foto_url: pet.foto_url ?? null,
                    avatar_modelo: pet.avatar_modelo ?? null,
                    ativo: pet.ativo !== false,
                    tutor_nome: tutor ? tutor.full_name : null,
                    tutor_whatsapp: tutor ? tutor.whatsapp : null,
                    tutor_email: tutor ? tutor.email : null
                }]
            };
        }

        // Vínculo paciente-veterinário.
        if (consulta.includes('AS paciente_vinculo_id')) {
            const [veterinario_id, pet_id] = params;
            const item = this.agendamentos.find(agendamento =>
                mesmoId(agendamento.veterinario_id, veterinario_id) &&
                mesmoId(agendamento.pet_id, pet_id)
            );
            return {
                rows: item
                    ? [{ paciente_vinculo_id: item.id }]
                    : []
            };
        }

        // Consulta de um veterinário (com pet opcional) ou pelo id.
        if (consulta.includes('AS consulta_vinculo_id')) {
            const [id, veterinario_id, pet_id] = params;
            const item = this.agendamentos.find(agendamento =>
                mesmoId(agendamento.id, id) &&
                (veterinario_id === undefined ||
                    veterinario_id === null ||
                    mesmoId(
                        agendamento.veterinario_id, veterinario_id
                    )) &&
                (pet_id === undefined || pet_id === null ||
                    mesmoId(agendamento.pet_id, pet_id))
            );
            return {
                rows: item
                    ? [{
                        consulta_vinculo_id: item.id,
                        id: item.id,
                        customer_id: item.customer_id,
                        pet_id: item.pet_id,
                        veterinario_id:
                            item.veterinario_id ?? null,
                        status: item.status,
                        data_hora: item.data_hora,
                        servico: item.servico,
                        modalidade_consulta:
                            item.modalidade_consulta ?? null,
                        link_teleconsulta:
                            item.link_teleconsulta ?? null
                    }]
                    : []
            };
        }

        // Confirmar presença (uma vez só).
        if (consulta.startsWith('UPDATE appointments') &&
            consulta.includes('presenca_confirmada_em = $2')) {
            const [id, presenca_confirmada_em,
                presenca_confirmada_via] = params;
            const item = this.agendamentos.find(agendamento =>
                mesmoId(agendamento.id, id) &&
                !agendamento.presenca_confirmada_em
            );
            if (!item) {
                return { rows: [] };
            }
            item.presenca_confirmada_em = presenca_confirmada_em;
            item.presenca_confirmada_via = presenca_confirmada_via;
            item.updated_at = new Date();
            return { rows: [{ ...item }] };
        }

        // Link da teleconsulta da consulta.
        if (consulta.startsWith('UPDATE appointments') &&
            consulta.includes('SET link_teleconsulta = $2')) {
            const [id, link_teleconsulta, veterinario_id] = params;
            const item = this.agendamentos.find(agendamento =>
                mesmoId(agendamento.id, id) &&
                (veterinario_id === undefined ||
                    mesmoId(
                        agendamento.veterinario_id, veterinario_id
                    ))
            );
            if (!item) {
                return { rows: [] };
            }
            item.link_teleconsulta = link_teleconsulta;
            item.updated_at = new Date();
            return { rows: [{ ...item }] };
        }


        // Linha do tempo: agendamentos do pet (veterinário ou
        // tutor opcionais).
        if (consulta.includes('AS linha_tempo_agendamento_id')) {
            const [pet_id, veterinario_id, customer_id] = params;
            const rows = this.agendamentos
                .filter(item =>
                    mesmoId(item.pet_id, pet_id) &&
                    (!veterinario_id ||
                        mesmoId(item.veterinario_id, veterinario_id)) &&
                    (!customer_id ||
                        mesmoId(item.customer_id, customer_id)))
                .sort((a, b) =>
                    new Date(b.data_hora) - new Date(a.data_hora) ||
                    Number(b.id) - Number(a.id))
                .map(item => {
                    const veterinario = this.veterinarios.find(
                        v => mesmoId(v.id, item.veterinario_id)
                    );
                    return {
                        linha_tempo_agendamento_id: item.id,
                        pet_id: item.pet_id,
                        customer_id: item.customer_id,
                        veterinario_id: item.veterinario_id ?? null,
                        servico: item.servico,
                        data_hora: item.data_hora,
                        status: item.status,
                        modalidade_consulta:
                            item.modalidade_consulta ?? null,
                        veterinario_nome: veterinario
                            ? veterinario.nome
                            : null
                    };
                });
            return { rows };
        }

        // Linha do tempo: revisões de prontuário/receita do pet.
        if (consulta.includes('AS linha_tempo_revisao_id')) {
            const [pet_id, veterinario_id] = params;
            const deProntuario =
                consulta.includes('FROM prontuario_revisoes');
            const revisoes = deProntuario
                ? this.prontuarioRevisoes
                : this.receitaRevisoes;
            const pais = deProntuario
                ? this.prontuarios
                : this.receitas;
            const rows = revisoes
                .map(revisao => {
                    const pai = pais.find(item => mesmoId(
                        item.id,
                        deProntuario
                            ? revisao.prontuario_id
                            : revisao.receita_id
                    ));
                    if (!pai || !mesmoId(pai.pet_id, pet_id) ||
                        (veterinario_id &&
                            !mesmoId(
                                pai.veterinario_id, veterinario_id
                            ))) {
                        return null;
                    }
                    const veterinario = this.veterinarios.find(
                        v => mesmoId(v.id, pai.veterinario_id)
                    );
                    return {
                        linha_tempo_revisao_id: revisao.id,
                        prontuario_id:
                            revisao.prontuario_id ?? null,
                        receita_id: revisao.receita_id ?? null,
                        versao: revisao.versao,
                        snapshot: revisao.snapshot,
                        created_at: revisao.created_at,
                        appointment_id: pai.appointment_id,
                        veterinario_id: pai.veterinario_id,
                        veterinario_nome: veterinario
                            ? veterinario.nome
                            : null
                    };
                })
                .filter(Boolean)
                .sort((a, b) =>
                    new Date(b.created_at) -
                        new Date(a.created_at) ||
                    Number(b.linha_tempo_revisao_id) -
                        Number(a.linha_tempo_revisao_id));
            return { rows };
        }

        // Vínculo receita estruturada (mesmo pet/veterinário).
        if (consulta.includes('AS receita_vinculo_id')) {
            const [id, veterinario_id, pet_id] = params;
            const item = this.receitas.find(receita =>
                mesmoId(receita.id, id) &&
                mesmoId(receita.veterinario_id, veterinario_id) &&
                mesmoId(receita.pet_id, pet_id)
            );
            return {
                rows: item
                    ? [{
                        receita_vinculo_id: item.id,
                        appointment_id: item.appointment_id,
                        pet_id: item.pet_id,
                        veterinario_id: item.veterinario_id
                    }]
                    : []
            };
        }

        // ---------- prontuários, receitas, arquivos ----------
        if (consulta.includes('AS prontuario_vinculo_id')) {
            const [id, veterinario_id, pet_id] = params;
            const item = this.prontuarios.find(prontuario =>
                mesmoId(prontuario.id, id) &&
                mesmoId(prontuario.veterinario_id, veterinario_id) &&
                mesmoId(prontuario.pet_id, pet_id)
            );
            return {
                rows: item
                    ? [{
                        prontuario_vinculo_id: item.id,
                        appointment_id: item.appointment_id,
                        pet_id: item.pet_id,
                        veterinario_id: item.veterinario_id
                    }]
                    : []
            };
        }

        if (consulta.startsWith('INSERT INTO prontuarios')) {
            return this.inserirClinico(
                'prontuarios', consulta, params,
                { versao: 1 }
            );
        }

        if (consulta.startsWith('INSERT INTO prontuario_revisoes')) {
            return this.inserirClinico(
                'prontuarioRevisoes', consulta, params, {}
            );
        }

        if (consulta.startsWith('INSERT INTO receitas')) {
            return this.inserirClinico(
                'receitas', consulta, params,
                { versao: 1 }
            );
        }

        if (consulta.startsWith('INSERT INTO receita_revisoes')) {
            return this.inserirClinico(
                'receitaRevisoes', consulta, params, {}
            );
        }

        if (consulta.startsWith('INSERT INTO arquivos_clinicos')) {
            return this.inserirClinico(
                'arquivosClinicos', consulta, params,
                // Migração 018: arquivo antigo nasce 'arquivo'.
                { categoria: 'arquivo', receita_id: null,
                    data_documento: null }
            );
        }

        if (consulta.startsWith('UPDATE prontuarios') ||
            consulta.startsWith('UPDATE receitas')) {
            const tabela = consulta.startsWith('UPDATE prontuarios')
                ? this.prontuarios
                : this.receitas;
            const [id] = params;
            const item = tabela.find(
                registro => mesmoId(registro.id, id)
            );
            if (!item) {
                return { rows: [] };
            }
            this.aplicarUpdate(item, consulta, params, 2);
            if (consulta.includes('versao = versao + 1')) {
                item.versao = (Number(item.versao) || 1) + 1;
            }
            return { rows: [{ ...item }] };
        }

        if (consulta.includes('FROM prontuarios') ||
            consulta.includes('FROM receitas') ||
            consulta.includes('FROM arquivos_clinicos')) {
            const nomeTabela = consulta.includes('FROM prontuarios')
                ? 'prontuarios'
                : consulta.includes('FROM receitas')
                    ? 'receitas'
                    : 'arquivosClinicos';
            const tabela = this[nomeTabela];

            // Download do arquivo (com o tutor do pet).
            if (consulta.includes('ar.conteudo')) {
                const [id] = params;
                const arquivo = tabela.find(
                    item => mesmoId(item.id, id)
                );
                if (!arquivo) {
                    return { rows: [] };
                }
                const pet = this.pets.find(
                    item => mesmoId(item.id, arquivo.pet_id)
                );
                return {
                    rows: [{
                        ...arquivo,
                        tutor_id: pet ? pet.customer_id : null
                    }]
                };
            }

            const comVeterinario = item => {
                const veterinario = this.veterinarios.find(
                    v => mesmoId(v.id, item.veterinario_id)
                );
                return {
                    ...item,
                    veterinario_nome: veterinario
                        ? veterinario.nome
                        : null,
                    veterinario_especialidade: veterinario
                        ? veterinario.especialidade
                        : null,
                    crmv: veterinario
                        ? veterinario.crmv ?? null
                        : null,
                    assinatura_url: veterinario
                        ? veterinario.assinatura_url ?? null
                        : null
                };
            };

            // Um documento pelo id e veterinário (edição).
            if (consulta.includes('.id = $1')) {
                const [id, veterinario_id] = params;
                const item = tabela.find(registro =>
                    mesmoId(registro.id, id) &&
                    mesmoId(
                        registro.veterinario_id, veterinario_id
                    )
                );
                return {
                    rows: item ? [comVeterinario(item)] : []
                };
            }

            // Lista da ficha: por pet, veterinário opcional.
            const [pet_id, veterinario_id] = params;
            const rows = tabela
                .filter(item =>
                    mesmoId(item.pet_id, pet_id) &&
                    (!veterinario_id ||
                        mesmoId(
                            item.veterinario_id, veterinario_id
                        )))
                .sort((a, b) =>
                    new Date(b.created_at) -
                        new Date(a.created_at) ||
                    Number(b.id) - Number(a.id))
                .map(item => {
                    const linha = comVeterinario(item);
                    delete linha.conteudo;
                    return linha;
                });
            return { rows };
        }

        // ---------- alertas internos ----------
        if (consulta.startsWith('INSERT INTO alertas_internos')) {
            const [tipo, titulo, mensagem, destinatario_tipo,
                veterinario_id, appointment_id, pet_id,
                chave_idempotencia] = params;
            if (this.alertasInternos.some(alerta =>
                alerta.chave_idempotencia === chave_idempotencia
            )) {
                return { rows: [] };
            }
            const alerta = {
                id: this.novoId('alertasInternos'),
                tipo,
                titulo,
                mensagem,
                destinatario_tipo,
                veterinario_id: veterinario_id ?? null,
                appointment_id: appointment_id ?? null,
                pet_id: pet_id ?? null,
                chave_idempotencia,
                lida: false,
                lida_por: null,
                lida_em: null,
                created_at: new Date()
            };
            this.alertasInternos.push(alerta);
            return { rows: [{ id: alerta.id }] };
        }

        if (consulta.includes('FROM alertas_internos')) {
            const [destinatarios, veterinario_id, somenteNaoLidas] =
                params;
            const rows = this.alertasInternos
                .filter(alerta =>
                    destinatarios.includes(
                        alerta.destinatario_tipo
                    ) &&
                    (!veterinario_id ||
                        mesmoId(
                            alerta.veterinario_id, veterinario_id
                        )) &&
                    (!somenteNaoLidas || !alerta.lida))
                .sort((a, b) =>
                    new Date(b.created_at) -
                        new Date(a.created_at) ||
                    Number(b.id) - Number(a.id))
                .slice(0, 100)
                .map(alerta => ({ ...alerta }));
            return { rows };
        }

        if (consulta.startsWith('UPDATE alertas_internos')) {
            const [id, destinatarios, veterinario_id, lida_por] =
                params;
            const alerta = this.alertasInternos.find(item =>
                mesmoId(item.id, id) &&
                destinatarios.includes(item.destinatario_tipo) &&
                (!veterinario_id ||
                    mesmoId(item.veterinario_id, veterinario_id))
            );
            if (!alerta) {
                return { rows: [] };
            }
            alerta.lida = true;
            alerta.lida_por = lida_por;
            alerta.lida_em = new Date();
            return { rows: [{ ...alerta }] };
        }

        // ---------- WhatsApp: outbox e eventos ----------
        if (consulta.startsWith('INSERT INTO whatsapp_mensagens')) {
            const [chave_idempotencia, tipo, variante,
                appointment_id, destinatario_tipo, numero_destino,
                template_nome, idioma, parametros, botoes, status,
                erro] = params;
            if (this.whatsappMensagens.some(mensagem =>
                mensagem.chave_idempotencia === chave_idempotencia
            )) {
                return { rows: [] };
            }
            const mensagem = {
                id: this.novoId('whatsappMensagens'),
                chave_idempotencia,
                tipo,
                variante: variante ?? null,
                appointment_id: appointment_id ?? null,
                destinatario_tipo,
                numero_destino: numero_destino ?? null,
                template_nome: template_nome ?? null,
                idioma: idioma || 'pt_BR',
                parametros: typeof parametros === 'string'
                    ? JSON.parse(parametros)
                    : parametros,
                botoes: typeof botoes === 'string'
                    ? JSON.parse(botoes)
                    : botoes,
                status: status || 'pendente',
                erro: erro ?? null,
                tentativas: 0,
                proxima_tentativa_em: null,
                provider_message_id: null,
                provider_status: null,
                enviado_em: null,
                entregue_em: null,
                lido_em: null,
                created_at: new Date(),
                updated_at: new Date()
            };
            this.whatsappMensagens.push(mensagem);
            return { rows: [{ id: mensagem.id }] };
        }

        if (consulta.startsWith('INSERT INTO whatsapp_eventos')) {
            const [evento_id, tipo, resumo] = params;
            if (this.whatsappEventos.some(evento =>
                evento.evento_id === evento_id
            )) {
                return { rows: [] };
            }
            const evento = {
                id: this.novoId('whatsappEventos'),
                evento_id,
                tipo,
                resumo: typeof resumo === 'string'
                    ? JSON.parse(resumo)
                    : resumo,
                created_at: new Date()
            };
            this.whatsappEventos.push(evento);
            return { rows: [{ id: evento.id }] };
        }

        // Destrava linha presa em 'enviando'.
        if (consulta.startsWith('UPDATE whatsapp_mensagens') &&
            consulta.includes("status = 'pendente'") &&
            consulta.includes("status = 'enviando'")) {
            const [limite] = params;
            for (const mensagem of this.whatsappMensagens) {
                if (mensagem.status === 'enviando' &&
                    new Date(mensagem.updated_at) <
                        new Date(limite)) {
                    mensagem.status = 'pendente';
                    mensagem.updated_at = new Date();
                }
            }
            return { rows: [] };
        }

        // Cancela lembretes pendentes da consulta.
        if (consulta.startsWith('UPDATE whatsapp_mensagens') &&
            consulta.includes("status = 'cancelado'")) {
            const [appointment_id] = params;
            for (const mensagem of this.whatsappMensagens) {
                if (mesmoId(mensagem.appointment_id, appointment_id) &&
                    ['lembrete_24h', 'lembrete_1h']
                        .includes(mensagem.tipo) &&
                    ['pendente', 'nao_enviado_configuracao']
                        .includes(mensagem.status)) {
                    mensagem.status = 'cancelado';
                    mensagem.updated_at = new Date();
                }
            }
            return { rows: [] };
        }

        // Reserva a linha para envio (claim).
        if (consulta.startsWith('UPDATE whatsapp_mensagens') &&
            consulta.includes("status = 'enviando'")) {
            const [id] = params;
            const mensagem = this.whatsappMensagens.find(item =>
                mesmoId(item.id, id) &&
                ['pendente', 'nao_enviado_configuracao', 'falha']
                    .includes(item.status)
            );
            if (!mensagem) {
                return { rows: [] };
            }
            mensagem.status = 'enviando';
            mensagem.tentativas =
                (Number(mensagem.tentativas) || 0) + 1;
            mensagem.updated_at = new Date();
            return {
                rows: [{
                    id: mensagem.id,
                    tentativas: mensagem.tentativas
                }]
            };
        }

        // Resultado do envio / atualização da linha.
        if (consulta.startsWith('UPDATE whatsapp_mensagens') &&
            consulta.includes('provider_message_id =')) {
            const [id, status, erro, proxima_tentativa_em,
                provider_message_id, template_nome, parametros,
                botoes, variante, enviado_em] = params;
            const mensagem = this.whatsappMensagens.find(item =>
                mesmoId(item.id, id)
            );
            if (!mensagem) {
                return { rows: [] };
            }
            mensagem.status = status;
            mensagem.erro = erro ?? null;
            mensagem.proxima_tentativa_em =
                proxima_tentativa_em ?? null;
            if (provider_message_id) {
                mensagem.provider_message_id = provider_message_id;
            }
            if (template_nome) {
                mensagem.template_nome = template_nome;
            }
            if (parametros !== null && parametros !== undefined) {
                mensagem.parametros =
                    typeof parametros === 'string'
                        ? JSON.parse(parametros)
                        : parametros;
            }
            if (botoes !== null && botoes !== undefined) {
                mensagem.botoes = typeof botoes === 'string'
                    ? JSON.parse(botoes)
                    : botoes;
            }
            if (variante) {
                mensagem.variante = variante;
            }
            if (enviado_em) {
                mensagem.enviado_em = enviado_em;
            }
            mensagem.updated_at = new Date();
            return { rows: [{ id: mensagem.id }] };
        }

        // Status do provedor (webhook).
        if (consulta.startsWith('UPDATE whatsapp_mensagens') &&
            consulta.includes('provider_status = $3')) {
            const [id, status, provider_status, erro, entregue_em,
                lido_em] = params;
            const mensagem = this.whatsappMensagens.find(item =>
                mesmoId(item.id, id)
            );
            if (!mensagem) {
                return { rows: [] };
            }
            mensagem.status = status;
            mensagem.provider_status = provider_status;
            if (erro) {
                mensagem.erro = erro;
            }
            if (entregue_em) {
                mensagem.entregue_em = entregue_em;
            }
            if (lido_em) {
                mensagem.lido_em = lido_em;
            }
            mensagem.updated_at = new Date();
            return { rows: [{ id: mensagem.id }] };
        }

        if (consulta.includes('FROM whatsapp_mensagens') &&
            consulta.includes('provider_message_id = $1')) {
            const [provider_message_id] = params;
            const mensagem = this.whatsappMensagens.find(item =>
                item.provider_message_id === provider_message_id
            );
            return {
                rows: mensagem
                    ? [{
                        id: mensagem.id,
                        status: mensagem.status
                    }]
                    : []
            };
        }

        if (consulta.includes('FROM whatsapp_mensagens') &&
            consulta.includes('GROUP BY status')) {
            const contagem = {};
            for (const mensagem of this.whatsappMensagens) {
                contagem[mensagem.status] =
                    (contagem[mensagem.status] || 0) + 1;
            }
            return {
                rows: Object.entries(contagem).map(
                    ([status, total]) => ({ status, total })
                )
            };
        }

        // Fila para envio.
        if (consulta.includes('FROM whatsapp_mensagens') &&
            consulta.includes('proxima_tentativa_em <= $1')) {
            const [agora] = params;
            const rows = this.whatsappMensagens
                .filter(mensagem =>
                    ['pendente', 'nao_enviado_configuracao',
                        'falha'].includes(mensagem.status) &&
                    (!mensagem.proxima_tentativa_em ||
                        new Date(mensagem.proxima_tentativa_em) <=
                            new Date(agora)))
                .sort((a, b) =>
                    new Date(a.created_at) -
                        new Date(b.created_at) ||
                    Number(a.id) - Number(b.id))
                .slice(0, 100)
                .map(mensagem => ({ ...mensagem }));
            return { rows };
        }

        // Últimas mensagens (Central).
        if (consulta.includes('FROM whatsapp_mensagens')) {
            const [limite] = params;
            const rows = [...this.whatsappMensagens]
                .sort((a, b) =>
                    new Date(b.created_at) -
                        new Date(a.created_at) ||
                    Number(b.id) - Number(a.id))
                .slice(0, limite || 20)
                .map(mensagem => ({ ...mensagem }));
            return { rows };
        }

        // ---------- auditoria (migração 015) ----------
        if (consulta.startsWith('INSERT INTO audit_log')) {
            const [actor_customer_id, actor_role, acao, entidade,
                entidade_id, detalhes] = params;
            this.auditoria.push({
                id: this.novoId('auditoria'),
                actor_customer_id,
                actor_role,
                acao,
                entidade,
                entidade_id,
                detalhes: typeof detalhes === 'string'
                    ? JSON.parse(detalhes)
                    : detalhes,
                created_at: new Date()
            });
            return { rows: [] };
        }

        if (consulta.includes('FROM audit_log')) {
            const [acao, entidade, inicio, fim] = params;
            const filtrados = this.auditoria.filter(item =>
                (!acao || item.acao === acao) &&
                (!entidade || item.entidade === entidade) &&
                this.noPeriodo(item.created_at, inicio, fim));

            if (consulta.includes('COUNT')) {
                return { rows: [{ total: filtrados.length }] };
            }

            const rows = [...filtrados]
                .sort((a, b) =>
                    new Date(b.created_at) - new Date(a.created_at) ||
                    Number(b.id) - Number(a.id))
                .map(item => {
                    const ator = this.clientes.find(cliente =>
                        mesmoId(cliente.id, item.actor_customer_id));
                    return {
                        id: item.id,
                        ator_id: item.actor_customer_id,
                        ator_nome: ator ? ator.full_name : null,
                        ator_papel: item.actor_role,
                        acao: item.acao,
                        entidade: item.entidade,
                        entidade_id: item.entidade_id,
                        detalhes: item.detalhes,
                        created_at: item.created_at
                    };
                });
            return {
                rows: this.aplicarLimite(rows, consulta, params)
            };
        }

        // ---------- verificação de e-mail (migração 015) ----------
        if (consulta.startsWith('UPDATE email_verification_tokens')) {
            const [customer_id] = params;
            for (const token of this.tokensVerificacao) {
                if (mesmoId(token.customer_id, customer_id) &&
                    !token.used_at) {
                    token.used_at = new Date();
                }
            }
            return { rows: [] };
        }

        if (consulta.startsWith('INSERT INTO email_verification_tokens')) {
            const [customer_id, token_hash, expires_at] = params;
            this.tokensVerificacao.push({
                id: String(this.tokensVerificacao.length + 1),
                customer_id,
                token_hash,
                expires_at,
                used_at: null,
                created_at: new Date()
            });
            return { rows: [] };
        }

        if (consulta.includes('FROM email_verification_tokens') &&
            consulta.includes('token_hash = $1')) {
            const [token_hash] = params;
            const token = this.tokensVerificacao.find(
                item => item.token_hash === token_hash
            );
            return { rows: token ? [{ ...token }] : [] };
        }

        if (consulta.startsWith('DELETE FROM email_verification_tokens')) {
            const [customer_id] = params;
            this.tokensVerificacao = this.tokensVerificacao.filter(
                token => !mesmoId(token.customer_id, customer_id)
            );
            return { rows: [] };
        }

        if (consulta.startsWith('UPDATE customers') &&
            consulta.includes('email_verificado_em =') &&
            consulta.includes('COALESCE')) {
            const [id] = params;
            const cliente = this.clientes.find(
                item => mesmoId(item.id, id)
            );
            if (cliente && !cliente.email_verificado_em) {
                cliente.email_verificado_em = new Date();
            }
            return { rows: cliente ? [{ id: cliente.id }] : [] };
        }

        // ---------- exclusão LGPD (migração 015) ----------
        if (consulta.startsWith(
            'SELECT id, email, password_hash FROM customers')) {
            const [id] = params;
            const cliente = this.clientes.find(
                item => mesmoId(item.id, id)
            );
            return {
                rows: cliente
                    ? [{
                        id: cliente.id,
                        email: cliente.email,
                        password_hash: cliente.password_hash
                    }]
                    : []
            };
        }

        if (consulta.startsWith('UPDATE orders') &&
            consulta.includes("status = 'cancelado'") &&
            consulta.includes('WHERE customer_id = $1')) {
            const [customer_id] = params;
            for (const pedido of this.pedidos) {
                if (mesmoId(pedido.customer_id, customer_id) &&
                    pedido.status === 'aguardando_confirmacao') {
                    pedido.status = 'cancelado';
                    pedido.updated_at = new Date();
                }
            }
            return { rows: [] };
        }

        if (consulta.startsWith('UPDATE orders') &&
            consulta.includes('endereco_cep = NULL')) {
            const [customer_id] = params;
            const emAndamento = [
                'confirmado', 'preparando', 'pronto_retirada',
                'saiu_entrega'
            ];
            for (const pedido of this.pedidos) {
                if (mesmoId(pedido.customer_id, customer_id) &&
                    !emAndamento.includes(pedido.status)) {
                    pedido.endereco_cep = null;
                    pedido.endereco_rua = null;
                    pedido.endereco_numero = null;
                    pedido.endereco_complemento = null;
                    pedido.endereco_bairro = null;
                    pedido.endereco_cidade = null;
                    pedido.observacoes = null;
                    pedido.updated_at = new Date();
                }
            }
            return { rows: [] };
        }

        if (consulta.startsWith('UPDATE appointments') &&
            consulta.includes('WHERE customer_id = $1')) {
            const [customer_id] = params;
            for (const item of this.agendamentos) {
                if (!mesmoId(item.customer_id, customer_id)) {
                    continue;
                }
                if (consulta.includes("status = 'cancelado'") &&
                    ['aguardando_confirmacao', 'confirmado']
                        .includes(item.status) &&
                    new Date(item.data_hora) > new Date()) {
                    item.status = 'cancelado';
                }
                item.observacoes = null;
                item.updated_at = new Date();
            }
            return { rows: [] };
        }

        if (consulta.startsWith('UPDATE pets') &&
            consulta.includes("nome = 'Pet'")) {
            const [customer_id] = params;
            for (const pet of this.pets) {
                if (mesmoId(pet.customer_id, customer_id)) {
                    pet.nome = 'Pet';
                    pet.raca = null;
                    pet.data_nascimento = null;
                    pet.informacoes_saude = null;
                    pet.foto_url = null;
                    pet.avatar_modelo = null;
                    pet.ativo = false;
                    pet.updated_at = new Date();
                }
            }
            return { rows: [] };
        }

        if (consulta.startsWith('DELETE FROM notifications')) {
            const [customer_id] = params;
            this.notificacoes = this.notificacoes.filter(
                item => !mesmoId(item.customer_id, customer_id)
            );
            return { rows: [] };
        }

        if (consulta.startsWith('DELETE FROM newsletter')) {
            const [email] = params;
            this.newsletter = this.newsletter.filter(
                item => item.email.toLowerCase() !== email
            );
            return { rows: [] };
        }

        if (consulta.startsWith('DELETE FROM password_reset_tokens')) {
            const [customer_id] = params;
            this.tokensRedefinicao = this.tokensRedefinicao.filter(
                token => !mesmoId(token.customer_id, customer_id)
            );
            return { rows: [] };
        }

        if (consulta.startsWith('UPDATE customers') &&
            consulta.includes('anonimizado_em = NOW()')) {
            const [id, email, password_hash] = params;
            const cliente = this.clientes.find(
                item => mesmoId(item.id, id)
            );
            if (cliente) {
                cliente.full_name = 'Conta excluída';
                cliente.email = email;
                cliente.whatsapp = '';
                cliente.cpf = null;
                cliente.cpf_hash = null;
                cliente.cpf_ultimos_digitos = null;
                cliente.password_hash = password_hash;
                cliente.ativo = false;
                cliente.ofertas_email = false;
                cliente.ofertas_whatsapp = false;
                cliente.preferencias_comunicacao_atualizadas_em =
                    new Date();
                cliente.email_verificado_em = null;
                cliente.anonimizado_em = new Date();
            }
            return { rows: cliente ? [{ id: cliente.id }] : [] };
        }

        // ---------- tetos por conta (migração 015) ----------
        if (consulta.startsWith('SELECT COUNT') &&
            consulta.includes('FROM pets') &&
            consulta.includes('customer_id = $1')) {
            const [customer_id] = params;
            const total = this.pets.filter(pet =>
                mesmoId(pet.customer_id, customer_id) && pet.ativo
            ).length;
            return { rows: [{ total }] };
        }

        if (consulta.startsWith('SELECT COUNT') &&
            consulta.includes('FROM orders') &&
            consulta.includes('customer_id = $1')) {
            const [customer_id] = params;
            const total = this.pedidos.filter(pedido =>
                mesmoId(pedido.customer_id, customer_id) &&
                pedido.status === 'aguardando_confirmacao'
            ).length;
            return { rows: [{ total }] };
        }

        if (consulta.startsWith('SELECT COUNT') &&
            consulta.includes('FROM appointments') &&
            consulta.includes('customer_id = $1')) {
            const [customer_id] = params;
            const total = this.agendamentos.filter(item =>
                mesmoId(item.customer_id, customer_id) &&
                ['aguardando_confirmacao', 'confirmado']
                    .includes(item.status) &&
                new Date(item.data_hora) > new Date()
            ).length;
            return { rows: [{ total }] };
        }

// ---------- notificações do cliente ----------
        if (consulta.startsWith('INSERT INTO notifications')) {
            if (this.semNotificacoes) {
                const erro = new Error(
                    'relation "notifications" does not exist'
                );
                erro.code = '42P01';
                throw erro;
            }

            const [customer_id, tipo, titulo, mensagem] = params;
            this.notificacoes.push({
                id: this.novoId('notificacoes'),
                customer_id,
                tipo,
                titulo,
                mensagem,
                lida: false,
                created_at: new Date()
            });
            return { rows: [] };
        }

        if (consulta.includes('FROM notifications') &&
            consulta.includes('COUNT')) {
            const [customerId] = params;
            const total = this.notificacoes.filter(item =>
                mesmoId(item.customer_id, customerId) && !item.lida
            ).length;
            // COUNT volta como string no pg de verdade.
            return { rows: [{ total: String(total) }] };
        }

        if (consulta.includes('FROM notifications')) {
            const [customerId, limite] = params;
            const rows = this.notificacoes
                .filter(item => mesmoId(item.customer_id, customerId))
                .sort((a, b) =>
                    new Date(b.created_at) - new Date(a.created_at) ||
                    Number(b.id) - Number(a.id))
                .slice(0, limite)
                .map(item => ({ ...item }));
            return { rows };
        }

        if (consulta.startsWith('UPDATE notifications') &&
            consulta.includes('WHERE id = $1')) {
            const [id, customerId] = params;
            const notificacao = this.notificacoes.find(item =>
                mesmoId(item.id, id) &&
                mesmoId(item.customer_id, customerId)
            );

            if (!notificacao) {
                return { rows: [] };
            }

            notificacao.lida = true;
            return { rows: [{ ...notificacao }] };
        }

        if (consulta.startsWith('UPDATE notifications')) {
            const [customerId] = params;
            for (const item of this.notificacoes) {
                if (mesmoId(item.customer_id, customerId)) {
                    item.lida = true;
                }
            }
            return { rows: [] };
        }

        // Migração automática de CPF: contas com CPF em texto e sem
        // hash ainda.
        if (consulta.startsWith('SELECT id, cpf FROM customers')) {
            return {
                rows: this.clientes
                    .filter(cliente => cliente.cpf && !cliente.cpf_hash)
                    .map(cliente => ({ id: cliente.id, cpf: cliente.cpf }))
            };
        }

        if (consulta.startsWith('UPDATE customers') &&
            consulta.includes('cpf_hash = $2')) {
            const [id, cpf_hash, cpf_ultimos_digitos] = params;
            if (this.clientes.some(cliente =>
                !mesmoId(cliente.id, id) &&
                cliente.cpf_hash === cpf_hash)) {
                throw this.erroDuplicado('customers_cpf_hash_unique');
            }
            const cliente = this.clientes.find(item =>
                mesmoId(item.id, id));
            if (cliente) {
                cliente.cpf_hash = cpf_hash;
                cliente.cpf_ultimos_digitos = cpf_ultimos_digitos;
                cliente.cpf = null;
            }
            return { rows: [] };
        }

        // ---------- preferências de comunicação (migração 011) ----------
        if (consulta.startsWith('SELECT ofertas_email, ofertas_whatsapp')) {
            const [id] = params;
            const cliente = this.clientes.find(
                item => mesmoId(item.id, id)
            );
            if (!cliente) {
                return { rows: [] };
            }
            return {
                rows: [{
                    ofertas_email: cliente.ofertas_email === true,
                    ofertas_whatsapp: cliente.ofertas_whatsapp === true,
                    preferencias_comunicacao_atualizadas_em:
                        cliente.preferencias_comunicacao_atualizadas_em ??
                        null
                }]
            };
        }

        if (consulta.startsWith('UPDATE customers') &&
            consulta.includes('preferencias_comunicacao_atualizadas_em = NOW()')) {
            const [id] = params;
            const cliente = this.clientes.find(
                item => mesmoId(item.id, id)
            );
            if (!cliente) {
                return { rows: [] };
            }
            // Aplica só as atribuições ofertas_* = $n do SET.
            const trechoSet = consulta.slice(
                consulta.indexOf(' SET ') + 5,
                consulta.indexOf(' WHERE ')
            );
            for (const atribuicao of trechoSet.split(', ')) {
                const casamento = atribuicao.match(
                    /^(ofertas_email|ofertas_whatsapp) = \$(\d+)$/
                );
                if (casamento) {
                    cliente[casamento[1]] =
                        params[Number(casamento[2]) - 1];
                }
            }
            cliente.preferencias_comunicacao_atualizadas_em = new Date();
            return {
                rows: [{
                    ofertas_email: cliente.ofertas_email === true,
                    ofertas_whatsapp: cliente.ofertas_whatsapp === true,
                    preferencias_comunicacao_atualizadas_em:
                        cliente.preferencias_comunicacao_atualizadas_em
                }]
            };
        }

        // ---------- newsletter (double opt-in, migração 015) ----------
        if (consulta.startsWith('SELECT id, status FROM newsletter')) {
            const [email] = params;
            const item = this.newsletter.find(
                registro => registro.email.toLowerCase() === email
            );
            return {
                rows: item
                    ? [{ id: item.id, status: item.status }]
                    : []
            };
        }

        if (consulta.startsWith('INSERT INTO newsletter')) {
            const [nome, email, whatsapp, preferencia,
                token_confirmacao_hash, token_confirmacao_expira_em,
                token_descadastro_hash] = params;

            if (this.newsletter.some(item => item.email === email)) {
                throw this.erroDuplicado('newsletter_email_unique');
            }

            this.newsletter.push({
                id: String(this.newsletter.length + 1),
                nome,
                email,
                whatsapp,
                preferencia,
                status: 'pendente',
                confirmado_em: null,
                descadastrado_em: null,
                token_confirmacao_hash,
                token_confirmacao_expira_em,
                token_descadastro_hash,
                created_at: new Date()
            });
            return { rows: [] };
        }

        if (consulta.startsWith('UPDATE newsletter') &&
            consulta.includes('nome = $2')) {
            const [id, nome, whatsapp, preferencia,
                token_confirmacao_hash, token_confirmacao_expira_em,
                token_descadastro_hash] = params;
            const item = this.newsletter.find(
                registro => mesmoId(registro.id, id)
            );
            if (item) {
                Object.assign(item, {
                    nome,
                    whatsapp,
                    preferencia,
                    status: 'pendente',
                    confirmado_em: null,
                    descadastrado_em: null,
                    token_confirmacao_hash,
                    token_confirmacao_expira_em,
                    token_descadastro_hash
                });
            }
            return { rows: item ? [{ id: item.id }] : [] };
        }

        if (consulta.startsWith('UPDATE newsletter') &&
            consulta.includes('token_descadastro_hash = $2')) {
            const [id, token_descadastro_hash] = params;
            const item = this.newsletter.find(
                registro => mesmoId(registro.id, id)
            );
            if (item) {
                item.token_descadastro_hash = token_descadastro_hash;
            }
            return { rows: item ? [{ id: item.id }] : [] };
        }

        if (consulta.startsWith('UPDATE newsletter') &&
            consulta.includes('confirmado_em = NOW()')) {
            const [token_hash] = params;
            const item = this.newsletter.find(registro =>
                registro.token_confirmacao_hash === token_hash &&
                registro.status === 'pendente' &&
                new Date(registro.token_confirmacao_expira_em) >
                    new Date()
            );
            if (!item) {
                return { rows: [] };
            }
            item.status = 'confirmado';
            item.confirmado_em = new Date();
            item.token_confirmacao_hash = null;
            item.token_confirmacao_expira_em = null;
            return { rows: [{ id: item.id }] };
        }

        if (consulta.startsWith('UPDATE newsletter') &&
            consulta.includes('descadastrado_em = NOW()')) {
            const [token_hash] = params;
            const item = this.newsletter.find(registro =>
                registro.token_descadastro_hash === token_hash &&
                registro.status !== 'descadastrado'
            );
            if (!item) {
                return { rows: [] };
            }
            item.status = 'descadastrado';
            item.descadastrado_em = new Date();
            item.token_confirmacao_hash = null;
            item.token_confirmacao_expira_em = null;
            item.token_descadastro_hash = null;
            return { rows: [{ id: item.id }] };
        }

        // ---------- contas (clientes, funcionários, dono) ----------
        if (consulta.startsWith('INSERT INTO customers')) {
            // Com a proteção de CPF ativa, a rota grava HMAC + últimos
            // dígitos e cpf NULL; sem a chave, grava o CPF em texto
            // (comportamento antigo). Os parâmetros mudam de posição.
            const protegido = consulta.includes('cpf_hash');
            const [full_name, cpfOuHash, ultimosOuEmail] = params;
            const cpf = protegido ? null : cpfOuHash;
            const cpf_hash = protegido ? cpfOuHash : null;
            const cpf_ultimos_digitos = protegido ? ultimosOuEmail : null;
            const email = protegido ? params[3] : params[2];
            const password_hash = protegido ? params[4] : params[3];
            const whatsapp = protegido ? params[5] : params[4];
            const role = consulta.includes("'funcionario'")
                ? 'funcionario'
                : 'cliente';

            if (cpf && this.clientes.some(cliente => cliente.cpf === cpf)) {
                throw this.erroDuplicado('customers_cpf_unique');
            }

            if (cpf_hash && this.clientes.some(
                cliente => cliente.cpf_hash === cpf_hash
            )) {
                throw this.erroDuplicado('customers_cpf_hash_unique');
            }

            if (this.clientes.some(cliente => cliente.email === email)) {
                throw this.erroDuplicado('customers_email_unique');
            }

            const cliente = {
                id: this.novoId('clientes'),
                full_name,
                cpf,
                cpf_hash,
                cpf_ultimos_digitos,
                email,
                password_hash,
                whatsapp,
                role,
                ativo: true,
                // Migração 011: opt-in, ofertas desligadas por
                // padrão e sem carimbo de mexida.
                ofertas_email: false,
                ofertas_whatsapp: false,
                preferencias_comunicacao_atualizadas_em: null,
                // Funcionário nasce verificado (NOW() na consulta);
                // cliente nasce pendente (migração 015).
                email_verificado_em: role === 'funcionario'
                    ? new Date()
                    : null,
                anonimizado_em: null,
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
                    email_verificado_em: cliente.email_verificado_em,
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
                !(mesmoId(sessao.customer_id, customer_id) &&
                    sessao.expires_at <= new Date())
            );
            return { rows: [] };
        }

        if (consulta.startsWith('DELETE FROM customer_sessions') &&
            consulta.includes('NOT IN')) {
            const [customer_id, limite] = params;
            const doCliente = this.sessoes
                .filter(sessao => mesmoId(sessao.customer_id, customer_id))
                .sort((a, b) => b.expires_at - a.expires_at);
            const manter = new Set(
                doCliente.slice(0, limite).map(sessao => sessao.token_hash)
            );
            this.sessoes = this.sessoes.filter(sessao =>
                !mesmoId(sessao.customer_id, customer_id) || manter.has(sessao.token_hash)
            );
            return { rows: [] };
        }

        // Desativar funcionário apaga todas as sessões dele.
        if (consulta.startsWith('DELETE FROM customer_sessions') &&
            consulta.includes('WHERE customer_id = $1')) {
            const [customer_id] = params;
            this.sessoes = this.sessoes.filter(
                sessao => !mesmoId(sessao.customer_id, customer_id)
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
                item => mesmoId(item.id, sessao.customer_id)
            );

            if (!cliente) {
                return { rows: [] };
            }

            const veterinario = this.veterinarios.find(item =>
                mesmoId(item.id, cliente.veterinarian_id)
            );
            return {
                rows: [{
                    id: cliente.id,
                    full_name: cliente.full_name,
                    email: cliente.email,
                    whatsapp: cliente.whatsapp,
                    role: cliente.role || 'cliente',
                    ativo: cliente.ativo !== false,
                    email_verificado_em:
                        cliente.email_verificado_em ?? null,
                    veterinarian_id:
                        cliente.veterinarian_id ?? null,
                    veterinario_nome: veterinario
                        ? veterinario.nome
                        : null,
                    veterinario_especialidade: veterinario
                        ? veterinario.especialidade
                        : null,
                    veterinario_modalidade: veterinario
                        ? veterinario.modalidade ?? 'presencial'
                        : null,
                    veterinario_crmv: veterinario
                        ? veterinario.crmv ?? null
                        : null,
                    veterinario_whatsapp: veterinario
                        ? veterinario.whatsapp ?? null
                        : null,
                    veterinario_link_padrao: veterinario
                        ? veterinario.link_teleconsulta_padrao ??
                            null
                        : null
                }]
            };
        }

        // Esqueci minha senha: busca a conta pelo e-mail, sem a senha.
        if (consulta.startsWith('SELECT id, email, ativo FROM customers')) {
            const [email] = params;
            const cliente = this.clientes.find(
                item => item.email.toLowerCase() === email
            );

            if (!cliente) {
                return { rows: [] };
            }

            return {
                rows: [{
                    id: cliente.id,
                    email: cliente.email,
                    ativo: cliente.ativo !== false
                }]
            };
        }

        // Invalida os links de redefinição pendentes da conta.
        if (consulta.startsWith('UPDATE password_reset_tokens')) {
            const [customer_id] = params;
            for (const token of this.tokensRedefinicao) {
                if (mesmoId(token.customer_id, customer_id) &&
                    !token.used_at) {
                    token.used_at = new Date();
                }
            }
            return { rows: [] };
        }

        if (consulta.startsWith('INSERT INTO password_reset_tokens')) {
            const [customer_id, token_hash, expires_at] = params;
            this.tokensRedefinicao.push({
                id: String(this.tokensRedefinicao.length + 1),
                customer_id,
                token_hash,
                expires_at,
                used_at: null,
                created_at: new Date()
            });
            return { rows: [] };
        }

        // Redefinir senha: busca o token pelo hash (com FOR UPDATE).
        if (consulta.includes('FROM password_reset_tokens') &&
            consulta.includes('token_hash = $1')) {
            const [token_hash] = params;
            const token = this.tokensRedefinicao.find(
                item => item.token_hash === token_hash
            );
            return { rows: token ? [{ ...token }] : [] };
        }

        // Redefinir senha: troca o hash da senha da conta.
        if (consulta.startsWith('UPDATE customers') &&
            consulta.includes('password_hash = $2')) {
            const [id, password_hash] = params;
            const cliente = this.clientes.find(
                item => mesmoId(item.id, id)
            );
            if (cliente) {
                cliente.password_hash = password_hash;
            }
            return { rows: cliente ? [{ id: cliente.id }] : [] };
        }

        // Login: busca a conta pelo e-mail, com o hash da senha.
        if (consulta.includes('password_hash') &&
            consulta.includes('LOWER(')) {
            const [email] = params;
            const cliente = this.clientes.find(
                item => item.email.toLowerCase() === email
            );

            if (!cliente) {
                return { rows: [] };
            }

            const veterinarioLogin = this.veterinarios.find(item =>
                mesmoId(item.id, cliente.veterinarian_id)
            );
            return {
                rows: [{
                    ...cliente,
                    role: cliente.role || 'cliente',
                    ativo: cliente.ativo !== false,
                    veterinarian_id:
                        cliente.veterinarian_id ?? null,
                    veterinario_nome: veterinarioLogin
                        ? veterinarioLogin.nome
                        : null,
                    veterinario_especialidade: veterinarioLogin
                        ? veterinarioLogin.especialidade
                        : null,
                    veterinario_modalidade: veterinarioLogin
                        ? veterinarioLogin.modalidade ??
                            'presencial'
                        : null,
                    veterinario_crmv: veterinarioLogin
                        ? veterinarioLogin.crmv ?? null
                        : null,
                    veterinario_whatsapp: veterinarioLogin
                        ? veterinarioLogin.whatsapp ?? null
                        : null,
                    veterinario_link_padrao: veterinarioLogin
                        ? veterinarioLogin
                            .link_teleconsulta_padrao ?? null
                        : null
                }]
            };
        }

        // ---------- pets ----------
        if (consulta.startsWith('INSERT INTO pets')) {
            const [customer_id, nome, especie, raca, sexo,
                data_nascimento, peso_kg, informacoes_saude,
                foto_url, avatar_modelo] = params;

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
                foto_url: foto_url ?? null,
                avatar_modelo: avatar_modelo ?? null,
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
                item => mesmoId(item.id, id) && mesmoId(item.customer_id, customer_id)
            );

            if (!pet) {
                return { rows: [] };
            }

            this.aplicarUpdate(pet, consulta, params, 3);
            return { rows: [{ ...pet }] };
        }

        // Checagem de posse antes de agendar (com o peso, para a
        // foto do preço por porte).
        if (consulta.startsWith('SELECT id, peso_kg FROM pets') ||
            consulta.startsWith('SELECT id FROM pets')) {
            const [id, customer_id] = params;
            const pet = this.pets.find(item =>
                mesmoId(item.id, id) &&
                mesmoId(item.customer_id, customer_id) &&
                item.ativo
            );
            return {
                rows: pet
                    ? [{ id: pet.id, peso_kg: pet.peso_kg ?? null }]
                    : []
            };
        }

        // Total de pets do dono (paginação).
        if (consulta.startsWith('SELECT COUNT') &&
            consulta.includes('FROM pets') &&
            consulta.includes('pets.created_at')) {
            const [inicio, fim] = params;
            const total = this.pets.filter(pet =>
                this.noPeriodo(
                    pet.created_at || new Date(), inicio, fim)
            ).length;
            return { rows: [{ total }] };
        }

        // Lista de pets do dono (com tutor).
        if (consulta.includes('FROM pets') &&
            consulta.includes('cliente_nome')) {
            const [inicio, fim] = params;
            const rows = this.aplicarLimite(
                [...this.pets]
                    .filter(pet => this.noPeriodo(
                        pet.created_at || new Date(), inicio, fim))
                    .sort((a, b) =>
                        a.nome.localeCompare(b.nome) ||
                        Number(a.id) - Number(b.id)),
                consulta, params
            )
                .map(pet => {
                    const tutor = this.clientes.find(
                        cliente => mesmoId(cliente.id, pet.customer_id)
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
                .filter(pet => mesmoId(pet.customer_id, customer_id) &&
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
                item => mesmoId(item.id, id) && mesmoId(item.customer_id, customer_id)
            );
            return { rows: pet ? [{ ...pet }] : [] };
        }

        // ---------- agendamentos ----------
        // Valor do agendamento para os pontos (migração 014):
        // preços da tabela services + peso do pet + nome do
        // veterinário. Serve para o crédito na conclusão (por
        // id) e para os pendentes de GET /api/pontos (por
        // cliente e status ainda não concluídos).
        if (consulta.includes('LEFT JOIN services')) {
            const montarLinha = item => {
                const pet = this.pets.find(
                    p => mesmoId(p.id, item.pet_id));
                const servico = this.servicos.find(
                    sv => sv.nome === item.servico &&
                        !sv.excluido_em);
                const veterinario = this.veterinarios.find(
                    v => mesmoId(v.id, item.veterinario_id));
                return {
                    id: item.id,
                    customer_id: item.customer_id,
                    servico: item.servico,
                    status: item.status,
                    valor_consulta_centavos:
                        item.valor_consulta_centavos ?? null,
                    valor_servico_centavos:
                        item.valor_servico_centavos ?? null,
                    veterinario_nome: veterinario
                        ? veterinario.nome : null,
                    peso_kg: pet ? pet.peso_kg ?? null : null,
                    preco_pequeno_centavos: servico
                        ? servico.preco_pequeno_centavos ?? null
                        : null,
                    preco_medio_centavos: servico
                        ? servico.preco_medio_centavos ?? null
                        : null,
                    preco_grande_centavos: servico
                        ? servico.preco_grande_centavos ?? null
                        : null,
                    preco_fixo_centavos: servico
                        ? servico.preco_fixo_centavos ?? null
                        : null
                };
            };

            if (consulta.includes('appointments.customer_id = ANY')) {
                const [ids, statusPendentes] = params;
                const rows = this.agendamentos
                    .filter(item =>
                        ids.some(id =>
                            mesmoId(id, item.customer_id)) &&
                        statusPendentes.includes(item.status))
                    .map(montarLinha);
                return { rows };
            }

            if (consulta.includes('appointments.customer_id = $1')) {
                const [customer_id, statusPendentes] = params;
                const rows = this.agendamentos
                    .filter(item =>
                        mesmoId(item.customer_id, customer_id) &&
                        statusPendentes.includes(item.status))
                    .sort((a, b) =>
                        new Date(a.data_hora) - new Date(b.data_hora) ||
                        Number(a.id) - Number(b.id))
                    .map(montarLinha);
                return { rows };
            }

            const [id] = params;
            const item = this.agendamentos.find(
                agendamento => mesmoId(agendamento.id, id));
            return { rows: item ? [montarLinha(item)] : [] };
        }

        // Disponibilidade pública do dia (só horários ocupados):
        // por veterinário, quando ele foi escolhido na consulta;
        // senão, por serviço, como sempre.
        if (consulta.startsWith('SELECT data_hora FROM appointments')) {
            const [chave, inicio, fim] = params;
            const porVeterinario =
                consulta.includes('WHERE veterinario_id = $1');
            const rows = this.agendamentos
                .filter(item =>
                    (porVeterinario
                        ? mesmoId(item.veterinario_id, chave)
                        : item.servico === chave) &&
                    item.status !== 'cancelado' &&
                    new Date(item.data_hora) >= new Date(inicio) &&
                    new Date(item.data_hora) < new Date(fim))
                .map(item => ({ data_hora: item.data_hora }));
            return { rows };
        }

        // Conflito ao agendar: consulta com veterinário conflita
        // só com o mesmo veterinário; os demais, por
        // serviço+horário entre agendamentos sem veterinário.
        if (consulta.startsWith('SELECT id FROM appointments')) {
            const [chave, data_hora] = params;
            const porVeterinario =
                consulta.includes('WHERE veterinario_id = $1');
            const conflito = this.agendamentos.find(item =>
                (porVeterinario
                    ? mesmoId(item.veterinario_id, chave)
                    : item.servico === chave &&
                        (item.veterinario_id ?? null) === null) &&
                new Date(item.data_hora).getTime() ===
                    new Date(data_hora).getTime() &&
                item.status !== 'cancelado'
            );
            return { rows: conflito ? [{ id: conflito.id }] : [] };
        }

        if (consulta.startsWith('INSERT INTO appointments')) {
            const [customer_id, pet_id, servico, data_hora, observacoes,
                veterinario_id, valor_consulta_centavos,
                modalidade_consulta, valor_servico_centavos,
                lembretes_whatsapp_consentidos,
                lembretes_whatsapp_consentimento_em,
                servico_id] = params;

            // Índices únicos parciais: com veterinário, único por
            // veterinário+horário; sem, por serviço+horário.
            const conflito = this.agendamentos.some(item =>
                new Date(item.data_hora).getTime() ===
                    new Date(data_hora).getTime() &&
                item.status !== 'cancelado' &&
                (veterinario_id != null
                    ? mesmoId(item.veterinario_id, veterinario_id)
                    : item.servico === servico &&
                        (item.veterinario_id ?? null) === null)
            );

            if (conflito) {
                throw this.erroDuplicado(
                    veterinario_id != null
                        ? 'appointments_veterinario_horario_ativo_unique'
                        : 'appointments_servico_horario_ativo_unique'
                );
            }

            const agendamento = {
                id: this.novoId('agendamentos'),
                customer_id,
                pet_id,
                servico,
                servico_id: servico_id ?? null,
                data_hora,
                status: 'aguardando_confirmacao',
                observacoes,
                veterinario_id: veterinario_id ?? null,
                valor_consulta_centavos:
                    valor_consulta_centavos ?? null,
                modalidade_consulta: modalidade_consulta ?? null,
                valor_servico_centavos:
                    valor_servico_centavos ?? null,
                link_teleconsulta: null,
                presenca_confirmada_em: null,
                presenca_confirmada_via: null,
                lembretes_whatsapp_consentidos:
                    lembretes_whatsapp_consentidos === true,
                lembretes_whatsapp_consentimento_em:
                    lembretes_whatsapp_consentimento_em ?? null,
                created_at: new Date(),
                updated_at: new Date()
            };
            this.agendamentos.push(agendamento);

            return { rows: [{ ...agendamento }] };
        }

        // Total da agenda da equipe (paginação).
        if (consulta.startsWith('SELECT COUNT') &&
            consulta.includes('FROM appointments') &&
            consulta.includes('appointments.status')) {
            const [status, inicio, fim] = params;
            const total = this.agendamentos.filter(item =>
                (!status || item.status === status) &&
                this.noPeriodo(item.data_hora, inicio, fim)
            ).length;
            return { rows: [{ total }] };
        }

        // Agenda da equipe (com pet e tutor).
        if (consulta.includes('FROM appointments') &&
            consulta.includes('cliente_nome')) {
            const [status, inicio, fim] = params;
            const rows = this.aplicarLimite(
                this.agendamentos
                    .filter(item =>
                        (!status || item.status === status) &&
                        this.noPeriodo(item.data_hora, inicio, fim))
                    .sort((a, b) =>
                        new Date(a.data_hora) -
                            new Date(b.data_hora) ||
                        Number(a.id) - Number(b.id)),
                consulta, params
            )
                .map(item => {
                    const pet = this.pets.find(p => mesmoId(p.id, item.pet_id));
                    const tutor = this.clientes.find(
                        cliente => mesmoId(cliente.id, item.customer_id)
                    );
                    const veterinario = this.veterinarios.find(
                        v => mesmoId(v.id, item.veterinario_id)
                    );
                    return {
                        id: item.id,
                        servico: item.servico,
                        data_hora: item.data_hora,
                        status: item.status,
                        observacoes: item.observacoes,
                        veterinario_id: item.veterinario_id ?? null,
                        veterinario_nome: veterinario
                            ? veterinario.nome
                            : null,
                        valor_consulta_centavos:
                            item.valor_consulta_centavos ?? null,
                        valor_servico_centavos:
                            item.valor_servico_centavos ?? null,
                        modalidade_consulta:
                            item.modalidade_consulta ?? null,
                        link_teleconsulta:
                            item.link_teleconsulta ?? null,
                        presenca_confirmada_em:
                            item.presenca_confirmada_em ?? null,
                        presenca_confirmada_via:
                            item.presenca_confirmada_via ?? null,
                        lembretes_whatsapp_consentidos:
                            item.lembretes_whatsapp_consentidos ===
                                true,
                        veterinario_link_padrao: veterinario
                            ? veterinario
                                .link_teleconsulta_padrao ?? null
                            : null,
                        pet_id: pet.id,
                        pet_nome: pet.nome,
                        pet_especie: pet.especie,
                        pet_raca: pet.raca,
                        pet_foto_url: pet.foto_url ?? null,
                        pet_avatar_modelo: pet.avatar_modelo ?? null,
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
                .filter(item => mesmoId(item.customer_id, customer_id) &&
                    (!status || item.status === status))
                .sort((a, b) =>
                    new Date(b.data_hora) - new Date(a.data_hora))
                .map(item => {
                    const pet = this.pets.find(p => mesmoId(p.id, item.pet_id));
                    const veterinario = this.veterinarios.find(
                        v => mesmoId(v.id, item.veterinario_id)
                    );
                    return {
                        ...item,
                        veterinario_id: item.veterinario_id ?? null,
                        veterinario_nome: veterinario
                            ? veterinario.nome
                            : null,
                        valor_consulta_centavos:
                            item.valor_consulta_centavos ?? null,
                        modalidade_consulta:
                            item.modalidade_consulta ?? null,
                        veterinario_link_padrao: veterinario
                            ? veterinario
                                .link_teleconsulta_padrao ?? null
                            : null,
                        pet_nome: pet.nome,
                        pet_especie: pet.especie,
                        pet_foto_url: pet.foto_url ?? null,
                        pet_avatar_modelo: pet.avatar_modelo ?? null
                    };
                });
            return { rows };
        }

        // Um agendamento meu (antes de cancelar).
        if (consulta.startsWith('SELECT id, data_hora, status')) {
            const [id, customer_id] = params;
            const item = this.agendamentos.find(
                agendamento => mesmoId(agendamento.id, id) &&
                    mesmoId(agendamento.customer_id, customer_id)
            );
            return { rows: item ? [{ ...item }] : [] };
        }

        // Status atual (antes de a equipe ou o veterinário mudar;
        // com veterinario_id, só a consulta dele é encontrada).
        if (consulta.startsWith('SELECT id, status FROM appointments')) {
            const [id, veterinario_id] = params;
            const item = this.agendamentos.find(
                agendamento => mesmoId(agendamento.id, id) &&
                    (veterinario_id === undefined ||
                        mesmoId(
                            agendamento.veterinario_id,
                            veterinario_id
                        ))
            );
            return { rows: item ? [{ ...item }] : [] };
        }

        if (consulta.startsWith('UPDATE appointments')) {
            // Cancelamento pelo cliente.
            if (consulta.includes("status = 'cancelado'")) {
                const [id, customer_id] = params;
                const item = this.agendamentos.find(agendamento =>
                    mesmoId(agendamento.id, id) &&
                    mesmoId(agendamento.customer_id, customer_id) &&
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
                mesmoId(agendamento.id, id) &&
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
                preco_centavos, imagem_url, disponivel, estoque, publicado,
                peso_g, altura_cm, largura_cm, comprimento_cm] =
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
                peso_g: peso_g ?? null,
                altura_cm: altura_cm ?? null,
                largura_cm: largura_cm ?? null,
                comprimento_cm: comprimento_cm ?? null,
                created_at: new Date(),
                updated_at: new Date()
            };
            this.produtos.push(produto);

            return { rows: [{ ...produto }] };
        }

        // Edição de produto (a baixa/devolução de estoque tem regra
        // própria, mais abaixo).
        if (consulta.startsWith('UPDATE products') &&
            !consulta.includes('estoque = estoque')) {
            const [id] = params;
            const produto = this.produtos.find(item => mesmoId(item.id, id));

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
                        produto.publicado &&
                        (!produto.disponivel || produto.estoque === 0)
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
            const produto = this.produtos.find(item => mesmoId(item.id, id));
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


        // ---------- pontos do Clube ----------
        // Crédito na confirmação: ON CONFLICT DO NOTHING imita o
        // índice único (order_id, tipo) — repetir não duplica.
        if (consulta.startsWith('INSERT INTO pontos_movimentos') &&
            consulta.includes("VALUES ($1, $2, 'credito_compra'")) {
            const [customer_id, order_id, pontos, descricao] = params;
            const existente = this.pontosMovimentos.find(movimento =>
                mesmoId(movimento.order_id, order_id) &&
                movimento.tipo === 'credito_compra');
            if (existente) {
                return { rows: [] };
            }
            const movimento = {
                id: this.novoId('pontosMovimentos'),
                customer_id,
                order_id,
                appointment_id: null,
                tipo: 'credito_compra',
                pontos,
                descricao,
                created_at: new Date()
            };
            this.pontosMovimentos.push(movimento);
            return { rows: [{ ...movimento }] };
        }

        // Estorno: INSERT ... SELECT espelha o crédito do pedido;
        // sem crédito (ou com estorno já feito), nada nasce.
        if (consulta.startsWith('INSERT INTO pontos_movimentos') &&
            consulta.includes("'estorno_cancelamento'")) {
            const [order_id, descricao] = params;
            const credito = this.pontosMovimentos.find(movimento =>
                mesmoId(movimento.order_id, order_id) &&
                movimento.tipo === 'credito_compra');
            const jaEstornado = this.pontosMovimentos.some(movimento =>
                mesmoId(movimento.order_id, order_id) &&
                movimento.tipo === 'estorno_cancelamento');
            if (!credito || jaEstornado) {
                return { rows: [] };
            }
            const movimento = {
                id: this.novoId('pontosMovimentos'),
                customer_id: credito.customer_id,
                order_id: credito.order_id,
                appointment_id: null,
                tipo: 'estorno_cancelamento',
                pontos: -credito.pontos,
                descricao,
                created_at: new Date()
            };
            this.pontosMovimentos.push(movimento);
            return { rows: [{ ...movimento }] };
        }

        // Crédito do serviço concluído (migração
        // 014): ON CONFLICT DO NOTHING imita o índice único
        // (appointment_id, tipo) — concluir de novo não duplica.
        if (consulta.startsWith('INSERT INTO pontos_movimentos') &&
            consulta.includes("VALUES ($1, $2, 'credito_servico'")) {
            const [customer_id, appointment_id, pontos, descricao] =
                params;
            const existente = this.pontosMovimentos.find(movimento =>
                mesmoId(movimento.appointment_id, appointment_id) &&
                movimento.tipo === 'credito_servico');
            if (existente) {
                return { rows: [] };
            }
            const movimento = {
                id: this.novoId('pontosMovimentos'),
                customer_id,
                order_id: null,
                appointment_id,
                tipo: 'credito_servico',
                pontos,
                descricao,
                created_at: new Date()
            };
            this.pontosMovimentos.push(movimento);
            return { rows: [{ ...movimento }] };
        }

        // Estorno de serviço: INSERT ... SELECT espelha o
        // crédito do agendamento; sem crédito (ou com estorno já
        // feito), nada nasce. Nenhuma rota chama hoje (concluído
        // é status final); o falso acompanha utils/pontos.js.
        if (consulta.startsWith('INSERT INTO pontos_movimentos') &&
            consulta.includes("'estorno_servico'")) {
            const [appointment_id, descricao] = params;
            const credito = this.pontosMovimentos.find(movimento =>
                mesmoId(movimento.appointment_id, appointment_id) &&
                movimento.tipo === 'credito_servico');
            const jaEstornado = this.pontosMovimentos.some(movimento =>
                mesmoId(movimento.appointment_id, appointment_id) &&
                movimento.tipo === 'estorno_servico');
            if (!credito || jaEstornado) {
                return { rows: [] };
            }
            const movimento = {
                id: this.novoId('pontosMovimentos'),
                customer_id: credito.customer_id,
                order_id: null,
                appointment_id: credito.appointment_id,
                tipo: 'estorno_servico',
                pontos: -credito.pontos,
                descricao,
                created_at: new Date()
            };
            this.pontosMovimentos.push(movimento);
            return { rows: [{ ...movimento }] };
        }

        if (consulta.includes('FROM pontos_movimentos') &&
            consulta.includes('COALESCE(SUM(pontos)') &&
            !consulta.includes('total_pets')) {
            const [customer_id] = params;
            const saldo = this.pontosMovimentos
                .filter(movimento =>
                    mesmoId(movimento.customer_id, customer_id))
                .reduce((soma, movimento) => soma + movimento.pontos, 0);
            return { rows: [{ saldo }] };
        }

        if (consulta.includes('FROM pontos_movimentos') &&
            consulta.includes('ORDER BY created_at DESC')) {
            const [customer_id] = params;
            const rows = this.pontosMovimentos
                .filter(movimento =>
                    mesmoId(movimento.customer_id, customer_id))
                .sort((a, b) => b.created_at - a.created_at ||
                    b.id - a.id)
                .slice(0, 50)
                .map(movimento => ({ ...movimento }));
            return { rows };
        }

        // Compras não concluídas: pontos pendentes (não somam
        // no saldo até concluir — migração 014).
        if (consulta.startsWith(
            'SELECT id, status, total_centavos FROM orders')) {
            const [customer_id, statusPendentes] = params;
            const rows = this.pedidos
                .filter(pedido =>
                    mesmoId(pedido.customer_id, customer_id) &&
                    statusPendentes.includes(pedido.status))
                .map(pedido => ({
                    id: pedido.id,
                    status: pedido.status,
                    total_centavos: pedido.total_centavos
                }));
            return { rows };
        }

        // ---------- pedidos ----------
        if (consulta.startsWith('INSERT INTO orders')) {
            const casamento = consulta.match(
                /\(([^)]+)\) VALUES \(([^)]+)\)/
            );
            const colunas = casamento[1].split(', ')
                .map(coluna => coluna.trim());
            const valores = casamento[2].split(', ')
                .map(valor => valor.trim());
            const pedido = {
                id: this.novoId('pedidos'),
                status: 'aguardando_confirmacao',
                estoque_baixado: false,
                metodo_envio: null,
                provedor_envio: null,
                transportadora: null,
                servico_envio: null,
                frete_prazo_dias_uteis: null,
                frete_data_prevista: null,
                cep_origem_envio: null,
                peso_envio_g: null,
                altura_envio_cm: null,
                largura_envio_cm: null,
                comprimento_envio_cm: null,
                codigo_rastreio: null,
                status_envio: null,
                endereco_destinatario: null,
                endereco_uf: null,
                endereco_referencia: null,
                created_at: new Date(),
                updated_at: new Date()
            };
            colunas.forEach((coluna, indice) => {
                const parametro = valores[indice].match(/^\$(\d+)/);
                if (parametro) {
                    pedido[coluna] =
                        params[Number(parametro[1]) - 1] ?? null;
                }
            });
            // Como o pg de verdade: NUMERIC volta como string.
            pedido.distancia_entrega_km =
                pedido.distancia_entrega_km === null ||
                pedido.distancia_entrega_km === undefined
                    ? null
                    : Number(pedido.distancia_entrega_km)
                        .toFixed(2);

            if (pedido.chave_idempotencia &&
                this.pedidos.some(item =>
                    mesmoId(item.customer_id, pedido.customer_id) &&
                    item.chave_idempotencia ===
                        pedido.chave_idempotencia
                )) {
                throw this.erroDuplicado(
                    'orders_idempotencia_unique'
                );
            }

            this.pedidos.push(pedido);
            return { rows: [{ ...pedido }] };
        }

        if (consulta.startsWith('INSERT INTO order_items')) {
            const [order_id, product_id, nome, marca, tamanho_volume,
                preco_unitario_centavos, quantidade] = params;

            const item = {
                id: this.novoId('itensPedido'),
                order_id,
                product_id,
                nome,
                marca,
                tamanho_volume,
                preco_unitario_centavos,
                quantidade
            };
            this.itensPedido.push(item);

            return { rows: [{ ...item }] };
        }

        if (consulta.includes('FROM order_items') &&
            consulta.includes('ANY')) {
            const [ids] = params;
            const rows = this.itensPedido
                .filter(item => ids.some(id => mesmoId(id, item.order_id)))
                .sort((a, b) => a.id - b.id)
                .map(item => ({ ...item }));
            return { rows };
        }

        if (consulta.includes('FROM order_items') &&
            consulta.includes('WHERE order_id = $1')) {
            const [order_id] = params;
            const rows = this.itensPedido
                .filter(item => mesmoId(item.order_id, order_id))
                .sort((a, b) =>
                    (a.product_id ?? Infinity) - (b.product_id ?? Infinity) ||
                    a.id - b.id)
                .map(item => ({ ...item }));
            return { rows };
        }

        // Pedido pela chave de idempotência.
        if (consulta.includes('FROM orders') &&
            consulta.includes('chave_idempotencia = $2')) {
            const [customer_id, chave] = params;
            const pedido = this.pedidos.find(item =>
                mesmoId(item.customer_id, customer_id) &&
                item.chave_idempotencia === chave
            );
            return { rows: pedido ? [{ ...pedido }] : [] };
        }

        // Total de pedidos da equipe (paginação).
        if (consulta.startsWith('SELECT COUNT') &&
            consulta.includes('FROM orders') &&
            consulta.includes('orders.status')) {
            const [status, inicio, fim] = params;
            const total = this.pedidos.filter(pedido =>
                (!status || pedido.status === status) &&
                this.noPeriodo(pedido.created_at, inicio, fim)
            ).length;
            return { rows: [{ total }] };
        }

        // Lista de pedidos da equipe (com o cliente).
        if (consulta.includes('FROM orders') &&
            consulta.includes('cliente_nome')) {
            const [status, inicio, fim] = params;
            const rows = this.aplicarLimite(
                this.pedidos
                    .filter(pedido =>
                        (!status || pedido.status === status) &&
                        this.noPeriodo(
                            pedido.created_at, inicio, fim))
                    .sort((a, b) =>
                        b.created_at - a.created_at || b.id - a.id),
                consulta, params
            )
                .map(pedido => {
                    const cliente = this.clientes.find(
                        item => mesmoId(item.id, pedido.customer_id)
                    );
                    return {
                        ...pedido,
                        cliente_id: cliente.id,
                        cliente_nome: cliente.full_name,
                        cliente_whatsapp: cliente.whatsapp,
                        cliente_email: cliente.email
                    };
                });
            return { rows };
        }

        // Um pedido travado para mudar o status (equipe).
        if (consulta.includes('FROM orders') &&
            consulta.includes('FOR UPDATE')) {
            const [id] = params;
            const pedido = this.pedidos.find(item => mesmoId(item.id, id));
            return { rows: pedido ? [{ ...pedido }] : [] };
        }

        // Meus pedidos.
        if (consulta.includes('FROM orders') &&
            consulta.includes('WHERE customer_id = $1')) {
            const [customer_id] = params;
            const rows = this.pedidos
                .filter(pedido => mesmoId(pedido.customer_id, customer_id))
                .sort((a, b) => b.created_at - a.created_at || b.id - a.id)
                .map(pedido => ({ ...pedido }));
            return { rows };
        }

        // Um pedido meu.
        if (consulta.includes('FROM orders') &&
            consulta.includes('WHERE id = $1 AND customer_id = $2')) {
            const [id, customer_id] = params;
            const pedido = this.pedidos.find(item =>
                mesmoId(item.id, id) && mesmoId(item.customer_id, customer_id)
            );
            return { rows: pedido ? [{ ...pedido }] : [] };
        }

        if (consulta.startsWith('UPDATE orders')) {
            // Cancelamento pelo cliente.
            if (consulta.includes("status = 'cancelado'")) {
                const [id, customer_id] = params;
                const pedido = this.pedidos.find(item =>
                    mesmoId(item.id, id) &&
                    mesmoId(item.customer_id, customer_id) &&
                    item.status === 'aguardando_confirmacao'
                );

                if (!pedido) {
                    return { rows: [] };
                }

                pedido.status = 'cancelado';
                pedido.updated_at = new Date();
                return { rows: [{ ...pedido }] };
            }

            // Mudança de status pela equipe, com a flag de estoque.
            const [id, novoStatus, estoqueBaixado, statusAtual] = params;
            const pedido = this.pedidos.find(item =>
                mesmoId(item.id, id) && item.status === statusAtual
            );

            if (!pedido) {
                return { rows: [] };
            }

            pedido.status = novoStatus;
            pedido.estoque_baixado = estoqueBaixado;
            pedido.updated_at = new Date();
            return { rows: [{ ...pedido }] };
        }

        // Produtos de um pedido (preço/disponibilidade/estoque do banco).
        if (consulta.includes('FROM products') &&
            consulta.includes('ANY')) {
            const [ids] = params;
            const rows = this.produtos
                .filter(produto => ids.some(id => mesmoId(id, produto.id)))
                .map(produto => ({ ...produto }));
            return { rows };
        }

        // Produto travado para baixar o estoque.
        if (consulta.includes('FROM products') &&
            consulta.includes('FOR UPDATE')) {
            const [id] = params;
            const produto = this.produtos.find(item => mesmoId(item.id, id));
            return { rows: produto ? [{ ...produto }] : [] };
        }

        // Baixa e devolução de estoque.
        if (consulta.startsWith('UPDATE products') &&
            consulta.includes('estoque = estoque -')) {
            const [id, quantidade] = params;
            const produto = this.produtos.find(item =>
                mesmoId(item.id, id) && item.estoque >= quantidade
            );

            if (!produto) {
                return { rows: [] };
            }

            produto.estoque -= quantidade;
            produto.updated_at = new Date();
            return { rows: [{ ...produto }] };
        }

        if (consulta.startsWith('UPDATE products') &&
            consulta.includes('estoque = estoque +')) {
            const [id, quantidade] = params;
            const produto = this.produtos.find(item => mesmoId(item.id, id));

            if (!produto) {
                return { rows: [] };
            }

            produto.estoque += quantidade;
            produto.updated_at = new Date();
            return { rows: [{ ...produto }] };
        }

        // ---------- entregas e configurações da loja ----------
        if (consulta.includes('FROM delivery_zones') &&
            consulta.includes('LIKE')) {
            const [cep] = params;
            const area = this.areasEntrega
                .filter(item => item.ativo && cep.startsWith(item.prefixo_cep))
                .sort((a, b) =>
                    b.prefixo_cep.length - a.prefixo_cep.length ||
                    a.id - b.id)[0];
            return { rows: area ? [{ ...area }] : [] };
        }

        if (consulta.startsWith('INSERT INTO delivery_zones')) {
            const [nome, prefixo_cep, frete_centavos, prazo_min, ativo] =
                params;

            if (ativo && this.areasEntrega.some(area =>
                area.ativo && area.prefixo_cep === prefixo_cep
            )) {
                throw this.erroDuplicado(
                    'delivery_zones_prefixo_ativo_unique'
                );
            }

            const area = {
                id: this.novoId('areasEntrega'),
                nome,
                prefixo_cep,
                frete_centavos,
                prazo_min,
                ativo,
                created_at: new Date(),
                updated_at: new Date()
            };
            this.areasEntrega.push(area);

            return { rows: [{ ...area }] };
        }

        if (consulta.startsWith('UPDATE delivery_zones')) {
            const [id] = params;
            const area = this.areasEntrega.find(item => mesmoId(item.id, id));

            if (!area) {
                return { rows: [] };
            }

            const copia = { ...area };
            this.aplicarUpdate(copia, consulta, params, 2);

            if (copia.ativo && this.areasEntrega.some(outra =>
                !mesmoId(outra.id, id) &&
                outra.ativo &&
                outra.prefixo_cep === copia.prefixo_cep
            )) {
                throw this.erroDuplicado(
                    'delivery_zones_prefixo_ativo_unique'
                );
            }

            Object.assign(area, copia);
            return { rows: [{ ...area }] };
        }

        if (consulta.startsWith('DELETE FROM delivery_zones')) {
            const [id] = params;
            const indice = this.areasEntrega.findIndex(
                area => mesmoId(area.id, id)
            );

            if (indice === -1) {
                return { rows: [] };
            }

            this.areasEntrega.splice(indice, 1);
            return { rows: [{ id }] };
        }

        if (consulta.includes('FROM delivery_zones')) {
            const rows = [...this.areasEntrega]
                .sort((a, b) =>
                    b.prefixo_cep.length - a.prefixo_cep.length ||
                    a.nome.localeCompare(b.nome))
                .map(area => ({ ...area }));
            return { rows };
        }

        if (consulta.includes('FROM store_settings')) {
            if (this.semColunasFrete &&
                consulta.includes('frete_base_centavos')) {
                const erro = new Error(
                    'column "frete_base_centavos" does not exist'
                );
                erro.code = '42703';
                throw erro;
            }

            return {
                rows: this.configuracaoLoja
                    ? [{ ...this.configuracaoLoja }]
                    : []
            };
        }

        if (consulta.startsWith('INSERT INTO store_settings')) {
            const [retirada_ativa, retirada_orientacao, whatsapp_loja,
                frete_base_centavos, frete_por_km_centavos,
                loja_latitude, loja_longitude] = params;
            this.configuracaoLoja = {
                ...(this.configuracaoLoja || {}),
                retirada_ativa,
                retirada_orientacao,
                whatsapp_loja,
                frete_base_centavos,
                frete_por_km_centavos,
                loja_latitude,
                loja_longitude
            };
            return { rows: [] };
        }

        // Cliente do pedido (depois de mudar o status).
        if (consulta.startsWith('SELECT id, full_name, whatsapp, email')) {
            const [id] = params;
            const cliente = this.clientes.find(item => mesmoId(item.id, id));
            return {
                rows: cliente
                    ? [{
                        id: cliente.id,
                        full_name: cliente.full_name,
                        whatsapp: cliente.whatsapp,
                        email: cliente.email
                    }]
                    : []
            };
        }

        // ---------- veterinários ----------
        // A consulta real seleciona só os campos do contrato; o falso
        // projeta os mesmos, sem created_at/updated_at. Ids voltam
        // como string, como no pg de verdade.
        if (consulta.includes('FROM veterinarians') ||
            consulta.startsWith('INSERT INTO veterinarians') ||
            consulta.startsWith('UPDATE veterinarians')) {
            // horarios é JSONB: a rota grava texto JSON e o pg
            // devolve objeto; o falso faz o mesmo.
            const grade = valor => {
                if (!valor) return {};
                return typeof valor === 'string'
                    ? JSON.parse(valor)
                    : valor;
            };
            const projetar = veterinario =>
                this.projetarVeterinario(veterinario);
            const ordenados = lista => [...lista]
                .sort((a, b) =>
                    (a.ordem ?? 0) - (b.ordem ?? 0) ||
                    a.nome.localeCompare(b.nome))
                .map(projetar);

            if (consulta.startsWith('INSERT INTO veterinarians')) {
                const [nome, especialidade, valor_consulta_centavos,
                    ativo, ordem, modalidade, horarios, whatsapp,
                    crmv, link_teleconsulta_padrao] = params;

                const veterinario = {
                    id: this.novoId('veterinarios'),
                    nome,
                    especialidade,
                    valor_consulta_centavos,
                    ativo,
                    ordem,
                    modalidade: modalidade ?? 'presencial',
                    horarios: grade(horarios),
                    whatsapp: whatsapp ?? null,
                    crmv: crmv ?? null,
                    link_teleconsulta_padrao:
                        link_teleconsulta_padrao ?? null,
                    created_at: new Date(),
                    updated_at: new Date()
                };
                this.veterinarios.push(veterinario);

                return { rows: [projetar(veterinario)] };
            }

            // Editar e desativar (DELETE vira ativo = FALSE).
            if (consulta.startsWith('UPDATE veterinarians')) {
                const [id] = params;
                const veterinario = this.veterinarios.find(
                    item => mesmoId(item.id, id)
                );

                if (!veterinario) {
                    return { rows: [] };
                }

                this.aplicarUpdate(veterinario, consulta, params, 2);
                return { rows: [projetar(veterinario)] };
            }

            // Um veterinário pelo id (escolha na consulta).
            if (consulta.includes('WHERE id = $1')) {
                const [id] = params;
                const veterinario = this.veterinarios.find(
                    item => mesmoId(item.id, id)
                );
                return {
                    rows: veterinario ? [projetar(veterinario)] : []
                };
            }

            // Existe veterinário ativo? (consulta sem escolha)
            if (consulta.includes('LIMIT 1')) {
                const ativo = this.veterinarios.find(
                    item => item.ativo !== false
                );
                return { rows: ativo ? [{ id: ativo.id }] : [] };
            }

            // Agendamento: serviço ativo pelo nome exato.
            if (consulta.includes('WHERE nome = $1')) {
                const [nomeBuscado] = params;
                return {
                    rows: this.servicos
                        .filter(servico =>
                            servico.nome === nomeBuscado &&
                            servico.ativo !== false)
                        .map(servico => ({ nome: servico.nome }))
                };
            }

            // Vitrine pública: só ativos.
            if (consulta.includes('WHERE ativo = TRUE')) {
                return {
                    rows: ordenados(
                        this.veterinarios.filter(
                            item => item.ativo !== false
                        )
                    )
                };
            }

            // Equipe: todos, na mesma ordem.
            return { rows: ordenados(this.veterinarios) };
        }

        // ---------- serviços com preços por porte ----------
        // A consulta real seleciona só os campos do contrato; o falso
        // projeta os mesmos, sem created_at/updated_at.
        if (consulta.includes('FROM services') ||
            consulta.startsWith('INSERT INTO services') ||
            consulta.startsWith('UPDATE services')) {
            const contarFuturos = servico => this.agendamentos.filter(
                item =>
                    ['aguardando_confirmacao', 'confirmado']
                        .includes(item.status) &&
                    new Date(item.data_hora) > new Date() &&
                    (mesmoId(item.servico_id, servico.id) ||
                        ((item.servico_id ?? null) === null &&
                            item.servico === servico.nome))
            ).length;
            const projetar = servico => ({
                id: servico.id,
                nome: servico.nome,
                descricao: servico.descricao ?? null,
                especie: servico.especie ?? 'caes_e_gatos',
                cobrado_por: servico.cobrado_por ?? 'atendimento',
                preco_pequeno_centavos:
                    servico.preco_pequeno_centavos ?? null,
                preco_medio_centavos:
                    servico.preco_medio_centavos ?? null,
                preco_grande_centavos:
                    servico.preco_grande_centavos ?? null,
                preco_fixo_centavos: servico.preco_fixo_centavos ?? null,
                a_partir_de: servico.a_partir_de === true,
                duracao_min: servico.duracao_min ?? null,
                ativo: servico.ativo !== false,
                ordem: servico.ordem ?? 0,
                imagem_url: servico.imagem_url ?? null,
                ...(consulta.includes('ativo, excluido_em FROM services')
                    ? { excluido_em: servico.excluido_em ?? null }
                    : {}),
                ...(consulta.includes('AS agendamentos_futuros')
                    ? {
                        agendamentos_futuros:
                            contarFuturos(servico)
                    }
                    : {})
            });
            const ordenados = lista => [...lista]
                .sort((a, b) =>
                    ((a.ordem ?? 0) === 0) - ((b.ordem ?? 0) === 0) ||
                    (a.ordem ?? 0) - (b.ordem ?? 0) || a.id - b.id)
                .map(projetar);

            if (consulta.startsWith('INSERT INTO services')) {
                const [nome, descricao, especie, cobrado_por,
                    preco_pequeno_centavos, preco_medio_centavos,
                    preco_grande_centavos, preco_fixo_centavos,
                    a_partir_de, duracao_min, ativo, ordem,
                    imagem_url] = params;

                if (this.servicos.some(item =>
                    item.nome === nome && !item.excluido_em)) {
                    throw this.erroDuplicado(
                        'services_nome_nao_excluido_unique'
                    );
                }

                const servico = {
                    id: this.novoId('servicos'),
                    nome,
                    descricao,
                    especie,
                    cobrado_por,
                    preco_pequeno_centavos,
                    preco_medio_centavos,
                    preco_grande_centavos,
                    preco_fixo_centavos,
                    a_partir_de,
                    duracao_min,
                    ativo,
                    ordem: ordem ?? (this.servicos
                        .filter(item => !item.excluido_em)
                        .reduce(
                            (maior, item) =>
                                Math.max(maior, item.ordem ?? 0),
                            0) + 1),
                    imagem_url: imagem_url ?? null,
                    created_at: new Date(),
                    updated_at: new Date()
                };
                this.servicos.push(servico);

                return { rows: [projetar(servico)] };
            }

            if (consulta.startsWith('UPDATE services')) {
                const [id] = params;
                const servico = this.servicos.find(item => mesmoId(item.id, id));

                if (!servico ||
                    (consulta.includes('excluido_em IS NULL') &&
                        servico.excluido_em)) {
                    return { rows: [] };
                }

                const copia = { ...servico };
                this.aplicarUpdate(copia, consulta, params, 2);
                if (consulta.includes('excluido_em = NOW()')) {
                    copia.excluido_em = new Date();
                    copia.ativo = false;
                }

                if (this.servicos.some(outro =>
                    !mesmoId(outro.id, id) &&
                    outro.nome === copia.nome &&
                    !outro.excluido_em && !copia.excluido_em
                )) {
                    throw this.erroDuplicado(
                        'services_nome_nao_excluido_unique'
                    );
                }

                Object.assign(servico, copia);
                return { rows: [projetar(servico)] };
            }

            // Um serviço pelo id (status/exclusão, com futuros).
            if (consulta.includes('WHERE id = $1')) {
                const [id] = params;
                const servico = this.servicos.find(
                    item => mesmoId(item.id, id) &&
                        !item.excluido_em
                );
                return {
                    rows: servico ? [projetar(servico)] : []
                };
            }

            // Agendamento: serviço pelo nome exato (ativo, para
            // resolver o nome; ou só os preços, para a foto do
            // valor — essa consulta não filtra ativo).
            if (consulta.includes('WHERE nome = $1')) {
                const [nomeBuscado] = params;
                const soVigente = consulta.includes(
                    'WHERE nome = $1 AND excluido_em IS NULL'
                );
                return {
                    rows: this.servicos
                        .filter(servico =>
                            servico.nome === nomeBuscado &&
                            (!soVigente || !servico.excluido_em))
                        .map(projetar)
                };
            }

            // Vitrine pública: só ativos não excluídos.
            if (consulta.includes('WHERE ativo = TRUE')) {
                return {
                    rows: ordenados(
                        this.servicos.filter(
                            servico => servico.ativo !== false &&
                                !servico.excluido_em
                        )
                    )
                };
            }

            // Equipe: todos os não excluídos, na mesma ordem.
            return {
                rows: ordenados(
                    this.servicos.filter(
                        servico => !servico.excluido_em
                    )
                )
            };
        }

        // ---------- administração ----------
        if (consulta.includes("WHERE role = 'funcionario'") &&
            consulta.startsWith('SELECT')) {
            const [inicio, fim] = params;
            const filtrados = this.clientes.filter(cliente =>
                cliente.role === 'funcionario' &&
                this.noPeriodo(
                    cliente.created_at || new Date(), inicio, fim));

            if (consulta.includes('COUNT')) {
                return { rows: [{ total: filtrados.length }] };
            }

            const rows = this.aplicarLimite(
                [...filtrados].sort((a, b) =>
                    a.full_name.localeCompare(b.full_name)),
                consulta, params
            )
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
            const cliente = this.clientes.find(item => mesmoId(item.id, id));
            return {
                rows: cliente
                    ? [{ id: cliente.id, role: cliente.role || 'cliente' }]
                    : []
            };
        }

        if (consulta.startsWith('UPDATE customers')) {
            const [id, ativo] = params;
            const cliente = this.clientes.find(item =>
                mesmoId(item.id, id) && item.role === 'funcionario'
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

        // Total de clientes do dono (paginação).
        if (consulta.startsWith('SELECT COUNT') &&
            consulta.includes('FROM customers') &&
            consulta.includes("role = 'cliente'") &&
            consulta.includes('anonimizado_em IS NULL')) {
            const [inicio, fim, plano, situacao] = params;
            const total = this.clientes.filter(cliente =>
                (cliente.role || 'cliente') === 'cliente' &&
                !cliente.anonimizado_em &&
                (!plano || plano === 'gratuito') &&
                (!situacao ||
                    (situacao === 'ativo') ===
                        (cliente.ativo !== false)) &&
                this.noPeriodo(
                    cliente.created_at || new Date(), inicio, fim)
            ).length;
            return { rows: [{ total }] };
        }

        if (consulta.includes('total_pets')) {
            const [inicio, fim, plano, situacao] = params;
            const rows = this.aplicarLimite(
                this.clientes
                    .filter(cliente =>
                        (cliente.role || 'cliente') === 'cliente' &&
                        !cliente.anonimizado_em &&
                        (!plano || plano === 'gratuito') &&
                        (!situacao ||
                            (situacao === 'ativo') ===
                                (cliente.ativo !== false)) &&
                        this.noPeriodo(
                            cliente.created_at || new Date(),
                            inicio, fim))
                    .sort((a, b) =>
                        a.full_name.localeCompare(b.full_name)),
                consulta, params
            )
                .map(cliente => ({
                    id: cliente.id,
                    full_name: cliente.full_name,
                    email: cliente.email,
                    whatsapp: cliente.whatsapp,
                    cpf_ultimos_digitos:
                        cliente.cpf_ultimos_digitos || null,
                    ativo: cliente.ativo !== false,
                    email_verificado_em:
                        cliente.email_verificado_em ?? null,
                    created_at: cliente.created_at || new Date(),
                    total_pets: this.pets.filter(pet =>
                        mesmoId(pet.customer_id, cliente.id) && pet.ativo
                    ).length,
                    pontos_creditados: this.pontosMovimentos
                        .filter(movimento =>
                            mesmoId(
                                movimento.customer_id, cliente.id
                            ))
                        .reduce(
                            (soma, movimento) =>
                                soma + Number(movimento.pontos || 0),
                            0
                        )
                }));
            return { rows };
        }

        // ---------- resumo do dono ----------
        if (consulta.includes('FROM orders') &&
            consulta.includes('GROUP BY status')) {
            const contagem = {};

            for (const pedido of this.pedidos) {
                contagem[pedido.status] =
                    (contagem[pedido.status] || 0) + 1;
            }

            return {
                rows: Object.entries(contagem).map(([status, total]) => ({
                    status,
                    total
                }))
            };
        }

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
