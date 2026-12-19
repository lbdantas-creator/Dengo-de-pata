// Rotas administrativas das áreas do dono e do funcionário.
//
// - Agenda (dono e funcionário): listar agendamentos com pet e contato do
//   tutor, e mudar o status seguindo as transições válidas. Concluir
//   qualquer serviço (consulta ou outro) credita os pontos do Clube
//   na mesma transação (utils/pontos.js, migração 014); antes de
//   concluir, os pontos ficam só pendentes.
// - Funcionários (só dono): listar, criar e ativar/desativar. Desativar
//   apaga as sessões da pessoa e impede novo login enquanto inativa.
// - Clientes e pets (só dono): visão geral da base.
// - Resumo (só dono): os números do negócio para a tela inicial do dono.
//
// Ninguém vira funcionário pelo cadastro público: conta de funcionário só
// nasce aqui, criada pelo dono, com senha inicial definida por ele.

const express = require('express');
const bcrypt = require('bcryptjs');
const { rateLimit } = require('express-rate-limit');
const { verificarOrigem } = require('../middleware/origem');
const { exigirPapel, PAPEIS_EQUIPE } = require('../middleware/papel');
const {
    emailValido,
    cpfValido,
    whatsappValido,
    textoObrigatorio,
    idValido,
    corpoValido
} = require('../utils/validacao');
const { protegerCpf, cpfMascarado } = require('../utils/cpf-protegido');
const {
    STATUS_AGENDAMENTO,
    limitesDoDia,
    hojeEmSalvador
} = require('../utils/agendamento');
const {
    analisarPaginacao,
    analisarPeriodo,
    montarPaginacao
} = require('../utils/paginacao');
const {
    registrarAuditoria,
    registrarAuditoriaNaTransacao
} = require('../utils/auditoria');
const {
    mudarStatusAgendamento
} = require('../utils/agendamento-status');
const {
    validarLinkTeleconsulta,
    linkTeleconsultaEfetivo,
    idTexto
} = require('../utils/clinico');

function criarRotasAdmin({ pool, exigirAutenticacao }) {
    const router = express.Router();

    router.use(exigirAutenticacao);

    const somenteEquipe = exigirPapel(...PAPEIS_EQUIPE);
    const somenteDono = exigirPapel('dono');

    const limitarCriacao = rateLimit({
        windowMs: 60 * 60 * 1000,
        limit: 30,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: {
            mensagem: 'Muitas criações em pouco tempo. Aguarde um pouco.'
        }
    });

    // ==========================================================
    // AGENDA DA EQUIPE
    // ==========================================================

    // LISTAR AGENDAMENTOS (filtros: status; data AAAA-MM-DD de um
    // dia OU período de/ate, no fuso de Salvador; paginação
    // pagina/por_pagina, padrão 100 por página, teto 200 — a
    // agenda do dia cabe numa página)
    router.get('/agendamentos', somenteEquipe, async (req, res) => {
        const { status, data } = req.query;

        if (status !== undefined && !STATUS_AGENDAMENTO.includes(status)) {
            return res.status(400).json({
                mensagem: 'Status de agendamento inválido.'
            });
        }

        if (data !== undefined &&
            (req.query.de !== undefined ||
                req.query.ate !== undefined)) {
            return res.status(400).json({
                mensagem: 'Use data (um dia) ou de/ate (período), ' +
                    'não os dois.'
            });
        }

        const paginacao = analisarPaginacao(req.query, {
            padrao: 100, maximo: 200
        });
        const periodo = analisarPeriodo(req.query);

        if (paginacao.erro || periodo.erro) {
            return res.status(400).json({
                mensagem: paginacao.erro || periodo.erro
            });
        }

        let limites = null;

        if (data !== undefined) {
            limites = limitesDoDia(data);

            if (!limites) {
                return res.status(400).json({
                    mensagem: 'Informe a data como AAAA-MM-DD.'
                });
            }
        } else if (periodo.inicio || periodo.fim) {
            limites = { inicio: periodo.inicio, fim: periodo.fim };
        }

        try {
            const totalResultado = await pool.query(
                `SELECT COUNT(*)::int AS total
                 FROM appointments
                 WHERE ($1::text IS NULL OR appointments.status = $1)
                   AND ($2::timestamptz IS NULL OR
                        appointments.data_hora >= $2)
                   AND ($3::timestamptz IS NULL OR
                        appointments.data_hora < $3)`,
                [
                    status || null,
                    limites ? limites.inicio : null,
                    limites ? limites.fim : null
                ]
            );

            const resultado = await pool.query(
                `SELECT
                    appointments.id,
                    appointments.servico,
                    appointments.data_hora,
                    appointments.status,
                    appointments.observacoes,
                    appointments.veterinario_id,
                    appointments.valor_consulta_centavos,
                    appointments.valor_servico_centavos,
                    appointments.modalidade_consulta,
                    appointments.link_teleconsulta,
                    appointments.presenca_confirmada_em,
                    appointments.presenca_confirmada_via,
                    appointments.lembretes_whatsapp_consentidos,
                    veterinarians.nome AS veterinario_nome,
                    veterinarians.link_teleconsulta_padrao
                        AS veterinario_link_padrao,
                    pets.id AS pet_id,
                    pets.nome AS pet_nome,
                    pets.especie AS pet_especie,
                    pets.raca AS pet_raca,
                    pets.foto_url AS pet_foto_url,
                    pets.avatar_modelo AS pet_avatar_modelo,
                    customers.id AS cliente_id,
                    customers.full_name AS cliente_nome,
                    customers.whatsapp AS cliente_whatsapp,
                    customers.email AS cliente_email
                 FROM appointments
                 INNER JOIN pets ON pets.id = appointments.pet_id
                 INNER JOIN customers
                    ON customers.id = appointments.customer_id
                 LEFT JOIN veterinarians
                    ON veterinarians.id = appointments.veterinario_id
                 WHERE ($1::text IS NULL OR appointments.status = $1)
                   AND ($2::timestamptz IS NULL OR
                        appointments.data_hora >= $2)
                   AND ($3::timestamptz IS NULL OR
                        appointments.data_hora < $3)
                 ORDER BY appointments.data_hora ASC, appointments.id ASC
                 LIMIT $4 OFFSET $5`,
                [
                    status || null,
                    limites ? limites.inicio : null,
                    limites ? limites.fim : null,
                    paginacao.limite,
                    paginacao.deslocamento
                ]
            );

            const agendamentos = resultado.rows.map(linha => ({
                id: linha.id,
                servico: linha.servico,
                data_hora: linha.data_hora,
                status: linha.status,
                observacoes: linha.observacoes,
                veterinario_id: linha.veterinario_id ?? null,
                veterinario_nome: linha.veterinario_nome ?? null,
                valor_consulta_centavos:
                    linha.valor_consulta_centavos ?? null,
                valor_servico_centavos:
                    linha.valor_servico_centavos ?? null,
                modalidade_consulta: linha.modalidade_consulta ?? null,
                link_teleconsulta: linha.link_teleconsulta ?? null,
                link_teleconsulta_efetivo:
                    linkTeleconsultaEfetivo(
                        linha, linha.veterinario_link_padrao
                    ),
                presenca_confirmada_em:
                    linha.presenca_confirmada_em ?? null,
                presenca_confirmada_via:
                    linha.presenca_confirmada_via ?? null,
                lembretes_whatsapp_consentidos:
                    linha.lembretes_whatsapp_consentidos === true,
                pet: {
                    id: linha.pet_id,
                    nome: linha.pet_nome,
                    especie: linha.pet_especie,
                    raca: linha.pet_raca,
                    foto_url: linha.pet_foto_url,
                    avatar_modelo: linha.pet_avatar_modelo
                },
                cliente: {
                    id: linha.cliente_id,
                    full_name: linha.cliente_nome,
                    whatsapp: linha.cliente_whatsapp,
                    email: linha.cliente_email
                }
            }));

            return res.status(200).json({
                agendamentos,
                paginacao: montarPaginacao(
                    paginacao, totalResultado.rows[0].total
                )
            });

        } catch (erro) {
            console.error('Erro ao listar agenda:', erro.message);

            return res.status(500).json({
                mensagem: 'Não foi possível listar os agendamentos.'
            });
        }
    });

    // MUDAR O STATUS DE UM AGENDAMENTO (confirmar/concluir/
    // cancelar). Transições, pontos, notificação, auditoria e
    // cancelamento dos lembretes de WhatsApp moram em
    // utils/agendamento-status.js, compartilhado com a área do
    // veterinário.
    router.patch(
        '/agendamentos/:id/status',
        verificarOrigem,
        somenteEquipe,
        async (req, res) => {
            const id = idValido(req.params.id);

            if (!id) {
                return res.status(404).json({
                    mensagem: 'Agendamento não encontrado.'
                });
            }

            const novoStatus = corpoValido(req.body)
                ? req.body.status
                : null;

            if (!STATUS_AGENDAMENTO.includes(novoStatus)) {
                return res.status(400).json({
                    mensagem: 'Informe um status válido: ' +
                        STATUS_AGENDAMENTO.join(', ') + '.'
                });
            }

            try {
                const resultado = await mudarStatusAgendamento(
                    pool,
                    { id, novoStatus, ator: req.cliente }
                );

                if (resultado.estado === 'nao_encontrado') {
                    return res.status(404).json({
                        mensagem: 'Agendamento não encontrado.'
                    });
                }
                if (resultado.estado === 'mesmo_status') {
                    return res.status(409).json({
                        mensagem: 'O agendamento já está neste ' +
                            'status.'
                    });
                }
                if (resultado.estado === 'transicao_invalida') {
                    return res.status(409).json({
                        mensagem: 'Não é possível mudar um ' +
                            'agendamento ' +
                            `"${resultado.statusAtual}" para ` +
                            `"${novoStatus}".`
                    });
                }
                if (resultado.estado === 'conflito') {
                    return res.status(409).json({
                        mensagem: 'O status mudou agora há pouco. ' +
                            'Atualize a agenda e tente de novo.'
                    });
                }

                return res.status(200).json({
                    mensagem: 'Status do agendamento atualizado.',
                    agendamento: resultado.agendamento
                });
            } catch (erro) {
                console.error('Erro ao mudar status:', erro.message);
                return res.status(500).json({
                    mensagem: 'Não foi possível atualizar o ' +
                        'agendamento.'
                });
            }
        }
    );

    // LINK DA TELECONSULTA de uma consulta específica (só a
    // dona; o veterinário edita o das consultas dele na área
    // dele). null limpa e volta a valer o link padrão.
    router.patch(
        '/agendamentos/:id/link-teleconsulta',
        verificarOrigem,
        somenteDono,
        async (req, res) => {
            const id = idValido(req.params.id);
            if (!id || !corpoValido(req.body) ||
                !('link_teleconsulta' in req.body)) {
                return res.status(404).json({
                    mensagem: 'Agendamento não encontrado.'
                });
            }

            const link = validarLinkTeleconsulta(
                req.body.link_teleconsulta
            );
            if (!link.ok) {
                return res.status(400).json({
                    mensagem: 'Informe um link de teleconsulta ' +
                        'em https, ou null para limpar.'
                });
            }

            try {
                const atual = await pool.query(
                    `SELECT id AS consulta_vinculo_id, customer_id,
                            pet_id, veterinario_id, status,
                            data_hora, servico,
                            modalidade_consulta, link_teleconsulta
                     FROM appointments
                     WHERE id = $1`,
                    [id]
                );
                if (atual.rows.length === 0) {
                    return res.status(404).json({
                        mensagem: 'Agendamento não encontrado.'
                    });
                }
                if (atual.rows[0].modalidade_consulta !==
                    'teleconsulta') {
                    return res.status(400).json({
                        mensagem: 'Este agendamento não é uma ' +
                            'teleconsulta e não tem link.'
                    });
                }

                const resultado = await pool.query(
                    `UPDATE appointments
                     SET link_teleconsulta = $2, updated_at = NOW()
                     WHERE id = $1
                     RETURNING id, modalidade_consulta,
                               link_teleconsulta`,
                    [id, link.valor]
                );
                const linha = resultado.rows[0];

                // Sem link próprio, vale o padrão atual do
                // veterinário da consulta.
                let linkPadrao = null;
                if (!linha.link_teleconsulta &&
                    atual.rows[0].veterinario_id) {
                    const veterinario = await pool.query(
                        `SELECT id, nome, especialidade,
                                valor_consulta_centavos, ativo,
                                ordem, modalidade, horarios,
                                whatsapp, crmv,
                                link_teleconsulta_padrao
                         FROM veterinarians
                         WHERE id = $1`,
                        [atual.rows[0].veterinario_id]
                    );
                    if (veterinario.rows.length) {
                        linkPadrao = veterinario.rows[0]
                            .link_teleconsulta_padrao ?? null;
                    }
                }

                await registrarAuditoria(pool, {
                    ator: req.cliente,
                    acao: 'link_teleconsulta_editado',
                    entidade: 'agendamento',
                    entidadeId: id,
                    detalhes: { definido: Boolean(link.valor) }
                });

                return res.status(200).json({
                    mensagem: 'Link da teleconsulta atualizado.',
                    agendamento: {
                        id: idTexto(linha.id),
                        modalidade_consulta:
                            linha.modalidade_consulta,
                        link_teleconsulta:
                            linha.link_teleconsulta ?? null,
                        link_teleconsulta_efetivo:
                            linkTeleconsultaEfetivo(
                                linha, linkPadrao
                            )
                    }
                });
            } catch (erro) {
                console.error(
                    'Erro ao atualizar link da teleconsulta:',
                    erro.message
                );
                return res.status(500).json({
                    mensagem: 'Não foi possível atualizar o link.'
                });
            }
        }
    );

    // ==========================================================
    // FUNCIONÁRIOS (só dono)
    // ==========================================================

    // LISTAR FUNCIONÁRIOS (ativos e inativos; paginação
    // pagina/por_pagina, padrão 50, teto 100, e período de/ate
    // sobre o cadastro)
    router.get('/funcionarios', somenteDono, async (req, res) => {
        const paginacao = analisarPaginacao(req.query, {
            padrao: 50, maximo: 100
        });
        const periodo = analisarPeriodo(req.query);

        if (paginacao.erro || periodo.erro) {
            return res.status(400).json({
                mensagem: paginacao.erro || periodo.erro
            });
        }

        try {
            const totalResultado = await pool.query(
                `SELECT COUNT(*)::int AS total
                 FROM customers
                 WHERE role = 'funcionario'
                   AND ($1::timestamptz IS NULL OR
                        created_at >= $1)
                   AND ($2::timestamptz IS NULL OR
                        created_at < $2)`,
                [periodo.inicio, periodo.fim]
            );

            const resultado = await pool.query(
                `SELECT id, full_name, email, whatsapp, role, ativo,
                        created_at
                 FROM customers
                 WHERE role = 'funcionario'
                   AND ($1::timestamptz IS NULL OR
                        created_at >= $1)
                   AND ($2::timestamptz IS NULL OR
                        created_at < $2)
                 ORDER BY full_name ASC
                 LIMIT $3 OFFSET $4`,
                [
                    periodo.inicio,
                    periodo.fim,
                    paginacao.limite,
                    paginacao.deslocamento
                ]
            );

            return res.status(200).json({
                funcionarios: resultado.rows,
                paginacao: montarPaginacao(
                    paginacao, totalResultado.rows[0].total
                )
            });

        } catch (erro) {
            console.error('Erro ao listar funcionários:', erro.message);

            return res.status(500).json({
                mensagem: 'Não foi possível listar os funcionários.'
            });
        }
    });

    // CRIAR FUNCIONÁRIO, com senha inicial definida pelo dono.
    // O CPF é opcional aqui (nem todo funcionário precisa informá-lo para
    // trabalhar); se vier, é validado como no cadastro de cliente.
    router.post(
        '/funcionarios',
        verificarOrigem,
        somenteDono,
        limitarCriacao,
        async (req, res) => {
            if (!corpoValido(req.body)) {
                return res.status(400).json({
                    mensagem: 'Os dados enviados são inválidos.'
                });
            }

            const nome = textoObrigatorio(
                req.body.nome ?? req.body.full_name, 100
            );
            const email = typeof req.body.email === 'string'
                ? req.body.email.trim().toLowerCase()
                : '';
            const whatsapp = typeof req.body.whatsapp === 'string'
                ? req.body.whatsapp.trim()
                : '';
            const senha = req.body.senha;
            const cpfInformado = req.body.cpf !== undefined &&
                req.body.cpf !== null && req.body.cpf !== '';
            const cpf = cpfInformado && typeof req.body.cpf === 'string'
                ? req.body.cpf.replace(/\D/g, '')
                : null;

            if (
                !nome ||
                !emailValido(email) ||
                !whatsappValido(whatsapp) ||
                typeof senha !== 'string' ||
                senha.length < 8 ||
                senha.length > 72 ||
                (cpfInformado && !cpfValido(cpf || ''))
            ) {
                return res.status(400).json({
                    mensagem: 'Confira nome, e-mail, WhatsApp, CPF ' +
                        '(se informado) e a senha inicial (mínimo de ' +
                        '8 caracteres).'
                });
            }

            try {
                const senhaHash = await bcrypt.hash(senha, 12);

                // Como no cadastro de cliente: com CPF_HMAC_KEY
                // configurada, o CPF do funcionário também não fica em
                // texto no banco (só HMAC + 4 últimos dígitos). Sem a
                // chave, mantém o comportamento antigo.
                const cpfProtegido = cpf ? protegerCpf(cpf) : null;

                const resultado = cpfProtegido
                    ? await pool.query(
                        `INSERT INTO customers
                            (full_name, cpf, cpf_hash, cpf_ultimos_digitos,
                             email, password_hash, whatsapp, role, ativo,
                             email_verificado_em)
                         VALUES ($1, NULL, $2, $3, $4, $5, $6,
                                 'funcionario', TRUE, NOW())
                         RETURNING id, full_name, email, whatsapp, role,
                                   ativo, created_at`,
                        [
                            nome,
                            cpfProtegido.cpfHash,
                            cpfProtegido.cpfUltimosDigitos,
                            email,
                            senhaHash,
                            whatsapp
                        ]
                    )
                    : await pool.query(
                        `INSERT INTO customers
                            (full_name, cpf, email, password_hash, whatsapp,
                             role, ativo, email_verificado_em)
                         VALUES ($1, $2, $3, $4, $5, 'funcionario',
                                 TRUE, NOW())
                         RETURNING id, full_name, email, whatsapp, role,
                                   ativo, created_at`,
                        [nome, cpf, email, senhaHash, whatsapp]
                    );

                await registrarAuditoria(pool, {
                    ator: req.cliente,
                    acao: 'funcionario_criado',
                    entidade: 'funcionario',
                    entidadeId: resultado.rows[0].id,
                    detalhes: {}
                });

                return res.status(201).json({
                    mensagem: 'Funcionário criado com sucesso!',
                    funcionario: resultado.rows[0]
                });

            } catch (erro) {
                if (erro.code === '23505') {
                    return res.status(409).json({
                        mensagem: erro.constraint === 'customers_cpf_unique' ||
                            erro.constraint === 'customers_cpf_hash_unique'
                            ? 'Este CPF já possui uma conta.'
                            : 'Este e-mail já possui uma conta.'
                    });
                }

                console.error('Erro ao criar funcionário:', erro.message);

                return res.status(500).json({
                    mensagem: 'Não foi possível criar o funcionário.'
                });
            }
        }
    );

    // ATIVAR/DESATIVAR FUNCIONÁRIO. Desativar apaga as sessões dele na
    // mesma transação, para o acesso cair imediatamente.
    router.patch(
        '/funcionarios/:id',
        verificarOrigem,
        somenteDono,
        async (req, res) => {
            const id = idValido(req.params.id);

            if (!id) {
                return res.status(404).json({
                    mensagem: 'Funcionário não encontrado.'
                });
            }

            if (!corpoValido(req.body) ||
                typeof req.body.ativo !== 'boolean') {
                return res.status(400).json({
                    mensagem: 'Informe se o funcionário fica ativo ' +
                        '(true/false).'
                });
            }

            if (String(id) === String(req.cliente.id)) {
                return res.status(403).json({
                    mensagem: 'Você não pode desativar a própria conta ' +
                        'por aqui.'
                });
            }

            let client;
            let transacaoIniciada = false;

            try {
                const alvo = await pool.query(
                    `SELECT id, role FROM customers WHERE id = $1`,
                    [id]
                );

                if (alvo.rows.length === 0) {
                    return res.status(404).json({
                        mensagem: 'Funcionário não encontrado.'
                    });
                }

                if (alvo.rows[0].role !== 'funcionario') {
                    return res.status(403).json({
                        mensagem: 'Esta rota só altera contas de ' +
                            'funcionário.'
                    });
                }

                client = await pool.connect();
                await client.query('BEGIN');
                transacaoIniciada = true;

                const resultado = await client.query(
                    `UPDATE customers
                     SET ativo = $2
                     WHERE id = $1 AND role = 'funcionario'
                     RETURNING id, full_name, email, whatsapp, role, ativo,
                               created_at`,
                    [id, req.body.ativo]
                );

                if (req.body.ativo === false) {
                    await client.query(
                        `DELETE FROM customer_sessions
                         WHERE customer_id = $1`,
                        [id]
                    );
                }

                await registrarAuditoriaNaTransacao(client, {
                    ator: req.cliente,
                    acao: req.body.ativo
                        ? 'funcionario_ativado'
                        : 'funcionario_desativado',
                    entidade: 'funcionario',
                    entidadeId: id,
                    detalhes: { ativo: req.body.ativo }
                });

                await client.query('COMMIT');
                transacaoIniciada = false;

                return res.status(200).json({
                    mensagem: req.body.ativo
                        ? 'Funcionário ativado.'
                        : 'Funcionário desativado e sessões encerradas.',
                    funcionario: resultado.rows[0]
                });

            } catch (erro) {
                if (client && transacaoIniciada) {
                    try {
                        await client.query('ROLLBACK');
                    } catch (erroRollback) {
                        console.error(
                            'Erro ao desfazer alteração de funcionário:',
                            erroRollback.message
                        );
                    }
                }

                console.error(
                    'Erro ao alterar funcionário:', erro.message
                );

                return res.status(500).json({
                    mensagem: 'Não foi possível alterar o funcionário.'
                });

            } finally {
                if (client) {
                    client.release();
                }
            }
        }
    );

    // ==========================================================
    // VISÃO DO DONO: CLIENTES, PETS E RESUMO
    // ==========================================================

    // LISTAR CLIENTES, com a quantidade de pets ativos de cada um
    // (paginação pagina/por_pagina, padrão 50, teto 100; período
    // de/ate sobre o cadastro). Conta anonimizada (exclusão LGPD)
    // não aparece: ela não é mais uma cliente identificável.
    router.get('/clientes', somenteDono, async (req, res) => {
        const paginacao = analisarPaginacao(req.query, {
            padrao: 50, maximo: 100
        });
        const periodo = analisarPeriodo(req.query);

        if (paginacao.erro || periodo.erro) {
            return res.status(400).json({
                mensagem: paginacao.erro || periodo.erro
            });
        }

        try {
            const totalResultado = await pool.query(
                `SELECT COUNT(*)::int AS total
                 FROM customers
                 WHERE role = 'cliente'
                   AND anonimizado_em IS NULL
                   AND ($1::timestamptz IS NULL OR
                        created_at >= $1)
                   AND ($2::timestamptz IS NULL OR
                        created_at < $2)`,
                [periodo.inicio, periodo.fim]
            );

            const resultado = await pool.query(
                `SELECT
                    customers.id,
                    customers.full_name,
                    customers.email,
                    customers.whatsapp,
                    customers.cpf_ultimos_digitos,
                    customers.ativo,
                    customers.email_verificado_em,
                    customers.created_at,
                    COUNT(pets.id) FILTER (WHERE pets.ativo = TRUE)::int
                        AS total_pets
                 FROM customers
                 LEFT JOIN pets ON pets.customer_id = customers.id
                 WHERE customers.role = 'cliente'
                   AND customers.anonimizado_em IS NULL
                   AND ($1::timestamptz IS NULL OR
                        customers.created_at >= $1)
                   AND ($2::timestamptz IS NULL OR
                        customers.created_at < $2)
                 GROUP BY customers.id
                 ORDER BY customers.full_name ASC
                 LIMIT $3 OFFSET $4`,
                [
                    periodo.inicio,
                    periodo.fim,
                    paginacao.limite,
                    paginacao.deslocamento
                ]
            );

            // O CPF completo nunca sai da API: o dono vê só a forma
            // mascarada, montada dos 4 últimos dígitos guardados.
            const clientes = resultado.rows.map(linha => {
                const {
                    cpf_ultimos_digitos,
                    email_verificado_em,
                    ...cliente
                } = linha;
                return {
                    ...cliente,
                    cpf_mascarado: cpfMascarado(cpf_ultimos_digitos),
                    email_verificado: Boolean(email_verificado_em)
                };
            });

            return res.status(200).json({
                clientes,
                paginacao: montarPaginacao(
                    paginacao, totalResultado.rows[0].total
                )
            });

        } catch (erro) {
            console.error('Erro ao listar clientes:', erro.message);

            return res.status(500).json({
                mensagem: 'Não foi possível listar os clientes.'
            });
        }
    });

    // LISTAR PETS, com o tutor de cada um (paginação
    // pagina/por_pagina, padrão 50, teto 100; período de/ate
    // sobre o cadastro do pet)
    router.get('/pets', somenteDono, async (req, res) => {
        const paginacao = analisarPaginacao(req.query, {
            padrao: 50, maximo: 100
        });
        const periodo = analisarPeriodo(req.query);

        if (paginacao.erro || periodo.erro) {
            return res.status(400).json({
                mensagem: paginacao.erro || periodo.erro
            });
        }

        try {
            const totalResultado = await pool.query(
                `SELECT COUNT(*)::int AS total
                 FROM pets
                 WHERE ($1::timestamptz IS NULL OR
                        pets.created_at >= $1)
                   AND ($2::timestamptz IS NULL OR
                        pets.created_at < $2)`,
                [periodo.inicio, periodo.fim]
            );

            const resultado = await pool.query(
                `SELECT
                    pets.id,
                    pets.nome,
                    pets.especie,
                    pets.raca,
                    pets.sexo,
                    TO_CHAR(pets.data_nascimento, 'YYYY-MM-DD')
                        AS data_nascimento,
                    pets.peso_kg,
                    pets.informacoes_saude,
                    pets.foto_url,
                    pets.avatar_modelo,
                    pets.ativo,
                    customers.id AS cliente_id,
                    customers.full_name AS cliente_nome,
                    customers.whatsapp AS cliente_whatsapp
                 FROM pets
                 INNER JOIN customers ON customers.id = pets.customer_id
                 WHERE ($1::timestamptz IS NULL OR
                        pets.created_at >= $1)
                   AND ($2::timestamptz IS NULL OR
                        pets.created_at < $2)
                 ORDER BY pets.nome ASC, pets.id ASC
                 LIMIT $3 OFFSET $4`,
                [
                    periodo.inicio,
                    periodo.fim,
                    paginacao.limite,
                    paginacao.deslocamento
                ]
            );

            const pets = resultado.rows.map(linha => ({
                id: linha.id,
                nome: linha.nome,
                especie: linha.especie,
                raca: linha.raca,
                sexo: linha.sexo,
                data_nascimento: linha.data_nascimento,
                peso_kg: linha.peso_kg === null
                    ? null
                    : Number(linha.peso_kg),
                informacoes_saude: linha.informacoes_saude,
                foto_url: linha.foto_url,
                avatar_modelo: linha.avatar_modelo,
                ativo: linha.ativo,
                cliente: {
                    id: linha.cliente_id,
                    full_name: linha.cliente_nome,
                    whatsapp: linha.cliente_whatsapp
                }
            }));

            return res.status(200).json({
                pets,
                paginacao: montarPaginacao(
                    paginacao, totalResultado.rows[0].total
                )
            });

        } catch (erro) {
            console.error('Erro ao listar pets:', erro.message);

            return res.status(500).json({
                mensagem: 'Não foi possível listar os pets.'
            });
        }
    });

    // TRILHA DE AUDITORIA (só dono): quem da equipe fez o quê.
    // Filtros: acao, entidade, período de/ate e paginação
    // pagina/por_pagina (padrão 50, teto 100). Mais recentes
    // primeiro. Detalhes não levam dado pessoal (utils/auditoria).
    router.get('/auditoria', somenteDono, async (req, res) => {
        const { acao, entidade } = req.query;

        for (const valor of [acao, entidade]) {
            if (valor !== undefined &&
                (typeof valor !== 'string' || valor.length > 80)) {
                return res.status(400).json({
                    mensagem: 'Filtro de auditoria inválido.'
                });
            }
        }

        const paginacao = analisarPaginacao(req.query, {
            padrao: 50, maximo: 100
        });
        const periodo = analisarPeriodo(req.query);

        if (paginacao.erro || periodo.erro) {
            return res.status(400).json({
                mensagem: paginacao.erro || periodo.erro
            });
        }

        try {
            const totalResultado = await pool.query(
                `SELECT COUNT(*)::int AS total
                 FROM audit_log
                 WHERE ($1::text IS NULL OR acao = $1)
                   AND ($2::text IS NULL OR entidade = $2)
                   AND ($3::timestamptz IS NULL OR
                        created_at >= $3)
                   AND ($4::timestamptz IS NULL OR
                        created_at < $4)`,
                [
                    acao || null,
                    entidade || null,
                    periodo.inicio,
                    periodo.fim
                ]
            );

            const resultado = await pool.query(
                `SELECT
                    audit_log.id,
                    audit_log.actor_customer_id AS ator_id,
                    customers.full_name AS ator_nome,
                    audit_log.actor_role AS ator_papel,
                    audit_log.acao,
                    audit_log.entidade,
                    audit_log.entidade_id,
                    audit_log.detalhes,
                    audit_log.created_at
                 FROM audit_log
                 LEFT JOIN customers
                    ON customers.id = audit_log.actor_customer_id
                 WHERE ($1::text IS NULL OR audit_log.acao = $1)
                   AND ($2::text IS NULL OR audit_log.entidade = $2)
                   AND ($3::timestamptz IS NULL OR
                        audit_log.created_at >= $3)
                   AND ($4::timestamptz IS NULL OR
                        audit_log.created_at < $4)
                 ORDER BY audit_log.created_at DESC, audit_log.id DESC
                 LIMIT $5 OFFSET $6`,
                [
                    acao || null,
                    entidade || null,
                    periodo.inicio,
                    periodo.fim,
                    paginacao.limite,
                    paginacao.deslocamento
                ]
            );

            return res.status(200).json({
                registros: resultado.rows,
                paginacao: montarPaginacao(
                    paginacao, totalResultado.rows[0].total
                )
            });

        } catch (erro) {
            console.error('Erro ao listar auditoria:', erro.message);

            return res.status(500).json({
                mensagem: 'Não foi possível listar a auditoria.'
            });
        }
    });

    // RESUMO DO NEGÓCIO (só dono)
    router.get('/resumo', somenteDono, async (req, res) => {
        const limitesHoje = limitesDoDia(hojeEmSalvador());

        try {
            const porStatus = await pool.query(
                `SELECT status, COUNT(*)::int AS total
                 FROM appointments
                 GROUP BY status`
            );

            const hoje = await pool.query(
                `SELECT COUNT(*)::int AS total
                 FROM appointments
                 WHERE data_hora >= $1 AND data_hora < $2
                   AND status <> 'cancelado'`,
                [limitesHoje.inicio, limitesHoje.fim]
            );

            const clientes = await pool.query(
                `SELECT COUNT(*)::int AS total
                 FROM customers
                 WHERE role = 'cliente' AND ativo = TRUE`
            );

            const pets = await pool.query(
                `SELECT COUNT(*)::int AS total
                 FROM pets
                 WHERE ativo = TRUE`
            );

            // Indisponível é o "não tem" da vitrine: desligado pela
            // equipe (disponivel = FALSE) ou com o estoque zerado.
            const produtos = await pool.query(
                `SELECT
                    COUNT(*) FILTER (WHERE publicado = TRUE)::int
                        AS publicados,
                    COUNT(*) FILTER (
                        WHERE publicado = TRUE
                          AND (disponivel = FALSE OR estoque = 0)
                    )::int AS indisponiveis,
                    COUNT(*) FILTER (WHERE preco_centavos IS NULL)::int
                        AS aguardando_preco
                 FROM products`
            );

            const pedidosPorStatusResultado = await pool.query(
                `SELECT status, COUNT(*)::int AS total
                 FROM orders
                 GROUP BY status`
            );

            const agendamentosPorStatus = {
                aguardando_confirmacao: 0,
                confirmado: 0,
                concluido: 0,
                cancelado: 0
            };

            for (const linha of porStatus.rows) {
                if (linha.status in agendamentosPorStatus) {
                    agendamentosPorStatus[linha.status] = linha.total;
                }
            }

            const pedidosPorStatus = {
                aguardando_confirmacao: 0,
                confirmado: 0,
                preparando: 0,
                pronto_retirada: 0,
                saiu_entrega: 0,
                concluido: 0,
                recusado: 0,
                cancelado: 0
            };
            let pedidosTotal = 0;

            for (const linha of pedidosPorStatusResultado.rows) {
                if (linha.status in pedidosPorStatus) {
                    pedidosPorStatus[linha.status] = linha.total;
                }

                pedidosTotal += linha.total;
            }

            return res.status(200).json({
                resumo: {
                    agendamentos_por_status: agendamentosPorStatus,
                    agendamentos_hoje: hoje.rows[0].total,
                    total_clientes: clientes.rows[0].total,
                    pets_ativos: pets.rows[0].total,
                    produtos: {
                        publicados: produtos.rows[0].publicados,
                        indisponiveis: produtos.rows[0].indisponiveis,
                        aguardando_preco:
                            produtos.rows[0].aguardando_preco
                    },
                    pedidos: {
                        pendentes:
                            pedidosPorStatus.aguardando_confirmacao,
                        total: pedidosTotal,
                        por_status: pedidosPorStatus
                    }
                }
            });

        } catch (erro) {
            console.error('Erro ao montar resumo:', erro.message);

            return res.status(500).json({
                mensagem: 'Não foi possível montar o resumo.'
            });
        }
    });

    return router;
}

module.exports = {
    criarRotasAdmin
};
