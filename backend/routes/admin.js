// Rotas administrativas das áreas do dono e do funcionário.
//
// - Agenda (dono e funcionário): listar agendamentos com pet e contato do
//   tutor, e mudar o status seguindo as transições válidas. Concluir
//   qualquer serviço (consulta ou outro) credita os pontos do Clube
//   na mesma transação (utils/pontos.js, migração 014); antes de
//   concluir, os pontos ficam só pendentes.
// - Equipe/funcionários (só a dona, migração 017): cadastro
//   completo (foto, CPF mascarado, endereço, emergência,
//   observações internas), ativar/desativar (reversível) e
//   excluir (anonimiza, revoga sessões, libera e-mail/CPF).
// - Clientes e pets (só a dona): lista real com plano (Gratuito;
//   não existe assinatura Premium no banco), situação, pontos
//   creditados/pendentes, pets e cliente desde; correção do
//   nome do cliente pela dona.
// - Resumo (só dono): os números do negócio para a tela inicial do dono.
//
// Ninguém vira funcionário pelo cadastro público: conta de funcionário só
// nasce aqui, criada pelo dono, com senha inicial definida por ele.

const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { rateLimit } = require('express-rate-limit');
const { verificarOrigem } = require('../middleware/origem');
const { exigirPapel, PAPEIS_EQUIPE } = require('../middleware/papel');
const {
    emailValido,
    cpfValido,
    normalizarWhatsappBr,
    UFS_VALIDAS,
    dataOpcionalValida,
    validarNomePessoa,
    textoObrigatorio,
    textoOpcional,
    idValido,
    corpoValido
} = require('../utils/validacao');
const { validarDataUrlImagem } = require('../utils/imagem');
const {
    STATUS_COMPRA_PONTOS_PENDENTES,
    STATUS_AGENDAMENTO_PONTOS_PENDENTES,
    calcularPontosCompra,
    calcularPontosValor,
    valorAgendamentoCentavos
} = require('../utils/pontos');
const {
    montarRespostaNome,
    temCampoSensivel
} = require('./perfil');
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
    // EQUIPE / FUNCIONÁRIOS (só a dona; migração 017)
    //
    // Cadastro completo do funcionário: foto, nome, e-mail/login,
    // WhatsApp, CPF (protegido, exibição só mascarada), nascimento,
    // cargo, data de início, endereço completo, contato de
    // emergência e observações internas da dona. Só a dona vê e
    // edita — funcionário não vê colegas (403), veterinário e
    // cliente também não. Funcionário antigo, sem os campos
    // novos, aparece com eles vazios (null).
    //
    // Endereços: /api/admin/equipe é o contrato atual e
    // /api/admin/funcionarios continua valendo (mesmos
    // tratadores), para o front antigo não quebrar.
    // - GET    /equipe            lista (sem excluídos)
    // - POST   /equipe            cria (senha inicial da dona)
    // - PATCH  /equipe/:id        edita (parcial; senha opcional
    //                             troca a senha e encerra sessões;
    //                             ativo no corpo ativa/desativa)
    // - PATCH  /equipe/:id/status { ativo } ativa/desativa
    // - DELETE /equipe/:id        exclui (anonimiza, ver abaixo)
    //
    // Desativar é reversível e mantém o cadastro. Excluir é
    // definitivo: some da lista, login bloqueado, sessões e
    // tokens revogados na hora, dados pessoais apagados/
    // anonimizados (foto, endereço, CPF, nascimento, emergência,
    // observações, WhatsApp, nome e e-mail) — o e-mail e o CPF
    // ficam livres para um cadastro novo, com id novo. Auditoria
    // e referências históricas (pedidos/agendamentos) ficam, sem
    // dado pessoal. Não exclui a si mesma nem conta de outro
    // papel (dona/veterinário/cliente) por esta rota.
    // ==========================================================

    const COLUNAS_EQUIPE = `
        id, full_name, email, whatsapp, role, ativo, created_at,
        cpf, cpf_ultimos_digitos, foto_url, cargo,
        CAST(data_nascimento AS text) AS data_nascimento,
        CAST(data_inicio AS text) AS data_inicio,
        endereco_cep, endereco_rua, endereco_numero,
        endereco_complemento, endereco_bairro, endereco_cidade,
        endereco_uf, contato_emergencia_nome,
        contato_emergencia_telefone, observacoes_internas
    `;

    // Projeção da resposta: CPF completo nunca sai (só o
    // mascarado, dos 4 últimos dígitos ou do legado em texto,
    // sem devolver o texto), senha nunca sai.
    function projetarFuncionario(linha) {
        const ultimos = linha.cpf_ultimos_digitos ||
            (typeof linha.cpf === 'string' && linha.cpf.length === 11
                ? linha.cpf.slice(-4)
                : null);
        const dataTexto = valor => {
            if (!valor) return null;
            return valor instanceof Date
                ? valor.toISOString().slice(0, 10)
                : String(valor).slice(0, 10);
        };

        return {
            id: linha.id,
            nome: linha.full_name,
            full_name: linha.full_name,
            email: linha.email,
            whatsapp: linha.whatsapp,
            cpf_mascarado: cpfMascarado(ultimos),
            foto_url: linha.foto_url ?? null,
            cargo: linha.cargo ?? null,
            data_nascimento: dataTexto(linha.data_nascimento),
            data_inicio: dataTexto(linha.data_inicio),
            endereco: {
                cep: linha.endereco_cep ?? null,
                rua: linha.endereco_rua ?? null,
                numero: linha.endereco_numero ?? null,
                complemento: linha.endereco_complemento ?? null,
                bairro: linha.endereco_bairro ?? null,
                cidade: linha.endereco_cidade ?? null,
                uf: linha.endereco_uf ?? null
            },
            endereco_cep: linha.endereco_cep ?? null,
            endereco_rua: linha.endereco_rua ?? null,
            endereco_numero: linha.endereco_numero ?? null,
            endereco_complemento:
                linha.endereco_complemento ?? null,
            endereco_bairro: linha.endereco_bairro ?? null,
            endereco_cidade: linha.endereco_cidade ?? null,
            endereco_uf: linha.endereco_uf ?? null,
            contato_emergencia: {
                nome: linha.contato_emergencia_nome ?? null,
                telefone:
                    linha.contato_emergencia_telefone ?? null
            },
            contato_emergencia_nome:
                linha.contato_emergencia_nome ?? null,
            contato_emergencia_telefone:
                linha.contato_emergencia_telefone ?? null,
            observacoes_internas:
                linha.observacoes_internas ?? null,
            role: linha.role,
            ativo: linha.ativo !== false,
            situacao: linha.ativo !== false ? 'ativo' : 'inativo',
            created_at: linha.created_at,
            criado_em: linha.created_at
        };
    }

    // Aceita endereço/emergência aninhados ou planos.
    function achatarEquipe(corpo) {
        const plano = { ...corpo };
        const endereco = corpo.endereco;
        if (endereco && typeof endereco === 'object' &&
            !Array.isArray(endereco)) {
            for (const campo of [
                'cep', 'rua', 'numero', 'complemento', 'bairro',
                'cidade', 'uf'
            ]) {
                if (plano[`endereco_${campo}`] === undefined &&
                    endereco[campo] !== undefined) {
                    plano[`endereco_${campo}`] = endereco[campo];
                }
            }
        }
        const emergencia = corpo.contato_emergencia;
        if (emergencia && typeof emergencia === 'object' &&
            !Array.isArray(emergencia)) {
            if (plano.contato_emergencia_nome === undefined) {
                plano.contato_emergencia_nome = emergencia.nome;
            }
            if (plano.contato_emergencia_telefone === undefined) {
                plano.contato_emergencia_telefone =
                    emergencia.telefone ?? emergencia.whatsapp;
            }
        }
        return plano;
    }

    // Valida os dados do funcionário. Só entra em "dados" o que
    // veio no corpo (PATCH parcial não apaga o ausente; null ou
    // texto vazio limpa o campo opcional). cpf: ausente mantém,
    // null/vazio remove, texto valida e protege na gravação.
    function validarDadosEquipe(corpoBruto, { criacao = false } = {}) {
        const corpo = achatarEquipe(corpoBruto);
        const dados = {};
        const erro = mensagem => ({ erro: mensagem });

        if (criacao || corpo.nome !== undefined ||
            corpo.full_name !== undefined) {
            const nome = textoObrigatorio(
                corpo.nome ?? corpo.full_name, 100
            );
            if (!nome) return erro('Informe o nome do funcionário.');
            dados.full_name = nome;
        }

        if (criacao || corpo.email !== undefined) {
            const email = typeof corpo.email === 'string'
                ? corpo.email.trim().toLowerCase()
                : '';
            if (!emailValido(email)) {
                return erro('Informe um e-mail válido para o login.');
            }
            dados.email = email;
        }

        if (criacao || corpo.whatsapp !== undefined) {
            const whatsapp = normalizarWhatsappBr(corpo.whatsapp);
            if (!whatsapp) {
                return erro(
                    'Informe um WhatsApp brasileiro válido, com DDD.'
                );
            }
            dados.whatsapp = whatsapp;
        }

        if (corpo.cpf !== undefined) {
            if (corpo.cpf === null || corpo.cpf === '') {
                dados.cpf = null;
            } else if (typeof corpo.cpf === 'string' &&
                cpfValido(corpo.cpf)) {
                dados.cpf = corpo.cpf.replace(/\D/g, '');
            } else {
                return erro('Confira o CPF informado.');
            }
        }

        if (corpo.foto_url !== undefined) {
            if (corpo.foto_url === null || corpo.foto_url === '') {
                dados.foto_url = null;
            } else if (typeof corpo.foto_url === 'string' &&
                corpo.foto_url.length <= 400 * 1024 &&
                corpo.foto_url.startsWith('data:') &&
                validarDataUrlImagem(corpo.foto_url).ok) {
                dados.foto_url = corpo.foto_url;
            } else {
                return erro(
                    'A foto deve ser uma imagem JPEG, PNG ou WebP ' +
                    'de até cerca de 300 KB. Tente outra foto.'
                );
            }
        }

        const textos = [
            ['cargo', 80],
            ['endereco_rua', 160],
            ['endereco_numero', 20],
            ['endereco_complemento', 80],
            ['endereco_bairro', 80],
            ['endereco_cidade', 80],
            ['contato_emergencia_nome', 100],
            ['observacoes_internas', 1000]
        ];
        for (const [campo, maximo] of textos) {
            if (corpo[campo] !== undefined) {
                const texto = textoOpcional(corpo[campo], maximo);
                if (!texto.ok) {
                    return erro(`Confira o campo ${campo}.`);
                }
                dados[campo] = texto.valor;
            }
        }

        if (corpo.endereco_cep !== undefined) {
            if (corpo.endereco_cep === null ||
                corpo.endereco_cep === '') {
                dados.endereco_cep = null;
            } else {
                const digitos = String(corpo.endereco_cep)
                    .replace(/\D/g, '');
                if (!/^\d{8}$/.test(digitos)) {
                    return erro('Informe um CEP válido (8 dígitos).');
                }
                dados.endereco_cep = digitos;
            }
        }

        if (corpo.endereco_uf !== undefined) {
            if (corpo.endereco_uf === null ||
                corpo.endereco_uf === '') {
                dados.endereco_uf = null;
            } else {
                const uf = typeof corpo.endereco_uf === 'string'
                    ? corpo.endereco_uf.trim().toUpperCase()
                    : '';
                if (!UFS_VALIDAS.includes(uf)) {
                    return erro('Informe uma UF válida (ex.: BA).');
                }
                dados.endereco_uf = uf;
            }
        }

        if (corpo.contato_emergencia_telefone !== undefined) {
            if (corpo.contato_emergencia_telefone === null ||
                corpo.contato_emergencia_telefone === '') {
                dados.contato_emergencia_telefone = null;
            } else {
                const telefone = normalizarWhatsappBr(
                    corpo.contato_emergencia_telefone
                );
                if (!telefone) {
                    return erro(
                        'Informe um telefone de emergência ' +
                        'brasileiro válido, com DDD.'
                    );
                }
                dados.contato_emergencia_telefone = telefone;
            }
        }

        for (const campo of ['data_nascimento', 'data_inicio']) {
            if (corpo[campo] !== undefined) {
                const data = dataOpcionalValida(corpo[campo], {
                    naoFutura: true
                });
                if (!data.ok) {
                    return erro(
                        `Informe uma data válida e não futura em ` +
                        `${campo} (AAAA-MM-DD).`
                    );
                }
                dados[campo] = data.valor;
            }
        }

        if (corpo.ativo !== undefined) {
            if (typeof corpo.ativo !== 'boolean') {
                return erro(
                    'Informe se o funcionário fica ativo (true/false).'
                );
            }
            dados.ativo = corpo.ativo;
        }

        if (criacao || corpo.senha !== undefined) {
            const senha = corpo.senha;
            if (typeof senha !== 'string' || senha.length < 8 ||
                senha.length > 72) {
                return erro(
                    'Informe a senha inicial com pelo menos ' +
                    '8 caracteres.'
                );
            }
            dados.senha = senha;
        }

        return { dados };
    }

    // Colunas graváveis a partir dos dados validados, com o CPF
    // já na forma protegida (HMAC + últimos dígitos) quando a
    // chave está configurada — padrão existente. Sem a chave,
    // mantém o comportamento antigo (texto), como no cadastro
    // de cliente.
    function colunasEquipe(dados) {
        const colunas = { ...dados };
        delete colunas.senha;

        if (dados.cpf !== undefined) {
            delete colunas.cpf;
            if (dados.cpf === null) {
                colunas.cpf = null;
                colunas.cpf_hash = null;
                colunas.cpf_ultimos_digitos = null;
            } else {
                const protegido = protegerCpf(dados.cpf);
                if (protegido) {
                    colunas.cpf = null;
                    colunas.cpf_hash = protegido.cpfHash;
                    colunas.cpf_ultimos_digitos =
                        protegido.cpfUltimosDigitos;
                } else {
                    colunas.cpf = dados.cpf;
                    colunas.cpf_hash = null;
                    colunas.cpf_ultimos_digitos =
                        dados.cpf.slice(-4);
                }
            }
        }

        return colunas;
    }

    // Duplicidade sem vazar se foi e-mail ou CPF.
    function responderDuplicidadeEquipe(res, erroBanco, acao) {
        if (erroBanco.code === '23505') {
            return res.status(409).json({
                mensagem: 'E-mail ou CPF já cadastrado em outra ' +
                    'conta. Confira os dados.'
            });
        }
        console.error(
            `Erro ao ${acao} funcionário:`, erroBanco.message
        );
        return res.status(500).json({
            mensagem: `Não foi possível ${acao} o funcionário.`
        });
    }

    async function listarEquipe(req, res) {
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
                   AND anonimizado_em IS NULL
                   AND ($1::timestamptz IS NULL OR
                        created_at >= $1)
                   AND ($2::timestamptz IS NULL OR
                        created_at < $2)`,
                [periodo.inicio, periodo.fim]
            );

            const resultado = await pool.query(
                `SELECT ${COLUNAS_EQUIPE}
                 FROM customers
                 WHERE role = 'funcionario'
                   AND anonimizado_em IS NULL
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

            const funcionarios =
                resultado.rows.map(projetarFuncionario);

            return res.status(200).json({
                funcionarios,
                equipe: funcionarios,
                paginacao: montarPaginacao(
                    paginacao, totalResultado.rows[0].total
                )
            });

        } catch (erro) {
            console.error('Erro ao listar equipe:', erro.message);
            return res.status(500).json({
                mensagem: 'Não foi possível listar a equipe.'
            });
        }
    }

    async function criarFuncionario(req, res) {
        if (!corpoValido(req.body)) {
            return res.status(400).json({
                mensagem: 'Os dados enviados são inválidos.'
            });
        }

        const { dados, erro } = validarDadosEquipe(
            req.body, { criacao: true }
        );
        if (erro) {
            return res.status(400).json({ mensagem: erro });
        }

        try {
            const colunas = colunasEquipe(dados);
            colunas.password_hash =
                await bcrypt.hash(dados.senha, 12);
            if (colunas.ativo === undefined) colunas.ativo = true;

            const nomes = Object.keys(colunas);
            const resultado = await pool.query(
                `INSERT INTO customers
                    (${nomes.join(', ')}, role, email_verificado_em)
                 VALUES (${nomes.map((_, i) => `$${i + 1}`).join(', ')},
                         'funcionario', NOW())
                 RETURNING ${COLUNAS_EQUIPE}`,
                nomes.map(nome => colunas[nome])
            );

            await registrarAuditoria(pool, {
                ator: req.cliente,
                acao: 'funcionario_criado',
                entidade: 'funcionario',
                entidadeId: resultado.rows[0].id,
                detalhes: {}
            });

            const funcionario =
                projetarFuncionario(resultado.rows[0]);
            return res.status(201).json({
                mensagem: 'Funcionário criado com sucesso!',
                funcionario,
                membro: funcionario
            });

        } catch (erroBanco) {
            return responderDuplicidadeEquipe(
                res, erroBanco, 'criar'
            );
        }
    }

    // Busca o alvo e barra conta de outro papel / já excluída.
    async function buscarAlvoEquipe(id) {
        const resultado = await pool.query(
            `SELECT id, role, anonimizado_em FROM customers
             WHERE id = $1`,
            [id]
        );
        return resultado.rows[0] || null;
    }

    function responderAlvoInvalido(res, alvo) {
        if (!alvo || alvo.anonimizado_em) {
            return res.status(404).json({
                mensagem: 'Funcionário não encontrado.'
            });
        }
        if (alvo.role !== 'funcionario') {
            return res.status(403).json({
                mensagem: 'Esta rota só altera contas de ' +
                    'funcionário.'
            });
        }
        return null;
    }

    async function editarFuncionario(req, res) {
        const id = idValido(req.params.id);
        if (!id) {
            return res.status(404).json({
                mensagem: 'Funcionário não encontrado.'
            });
        }
        if (!corpoValido(req.body)) {
            return res.status(400).json({
                mensagem: 'Os dados enviados são inválidos.'
            });
        }

        const { dados, erro } = validarDadosEquipe(req.body);
        if (erro) {
            return res.status(400).json({ mensagem: erro });
        }
        if (Object.keys(dados).length === 0) {
            return res.status(400).json({
                mensagem: 'Nenhum campo para atualizar.'
            });
        }
        if (dados.ativo === false &&
            String(id) === String(req.cliente.id)) {
            return res.status(403).json({
                mensagem: 'Você não pode desativar a própria ' +
                    'conta por aqui.'
            });
        }

        let client;
        let transacaoIniciada = false;

        try {
            const alvo = await buscarAlvoEquipe(id);
            const invalido = responderAlvoInvalido(res, alvo);
            if (invalido) return invalido;

            const colunas = colunasEquipe(dados);
            if (dados.senha !== undefined) {
                colunas.password_hash =
                    await bcrypt.hash(dados.senha, 12);
            }

            const nomes = Object.keys(colunas);
            client = await pool.connect();
            await client.query('BEGIN');
            transacaoIniciada = true;

            const resultado = await client.query(
                `UPDATE customers
                 SET ${nomes.map(
                     (nome, i) => `${nome} = $${i + 2}`
                 ).join(', ')}
                 WHERE id = $1 AND role = 'funcionario'
                   AND anonimizado_em IS NULL
                 RETURNING ${COLUNAS_EQUIPE}`,
                [id, ...nomes.map(nome => colunas[nome])]
            );

            if (resultado.rows.length === 0) {
                await client.query('ROLLBACK');
                transacaoIniciada = false;
                return res.status(404).json({
                    mensagem: 'Funcionário não encontrado.'
                });
            }

            // Desativar ou trocar a senha encerra as sessões na
            // hora, na mesma transação.
            if (dados.ativo === false ||
                dados.senha !== undefined) {
                await client.query(
                    `DELETE FROM customer_sessions
                     WHERE customer_id = $1`,
                    [id]
                );
            }

            const soStatus = Object.keys(dados).length === 1 &&
                dados.ativo !== undefined;
            await registrarAuditoriaNaTransacao(client, {
                ator: req.cliente,
                acao: soStatus
                    ? (dados.ativo
                        ? 'funcionario_ativado'
                        : 'funcionario_desativado')
                    : 'funcionario_editado',
                entidade: 'funcionario',
                entidadeId: id,
                // Só os nomes dos campos: sem CPF, endereço,
                // foto ou qualquer dado pessoal na trilha.
                detalhes: { campos: Object.keys(dados) }
            });

            await client.query('COMMIT');
            transacaoIniciada = false;

            const funcionario =
                projetarFuncionario(resultado.rows[0]);
            return res.status(200).json({
                mensagem: 'Funcionário atualizado.',
                funcionario,
                membro: funcionario
            });

        } catch (erroBanco) {
            if (client && transacaoIniciada) {
                try {
                    await client.query('ROLLBACK');
                } catch (erroRollback) {
                    console.error(
                        'Erro ao desfazer edição de funcionário:',
                        erroRollback.message
                    );
                }
            }
            return responderDuplicidadeEquipe(
                res, erroBanco, 'atualizar'
            );

        } finally {
            if (client) client.release();
        }
    }

    async function statusFuncionario(req, res) {
        if (!corpoValido(req.body) ||
            typeof req.body.ativo !== 'boolean') {
            return res.status(400).json({
                mensagem: 'Informe se o funcionário fica ativo ' +
                    '(true/false).'
            });
        }
        req.body = { ativo: req.body.ativo };
        return editarFuncionario(req, res);
    }

    // EXCLUIR FUNCIONÁRIO (só a dona): anonimização definitiva,
    // no mesmo espírito da exclusão LGPD do cliente. A linha
    // fica (auditoria e histórico operacional apontam para ela,
    // sem dado pessoal), mas nome/e-mail viram placeholders,
    // foto/endereço/CPF/nascimento/emergência/observações/
    // WhatsApp/cargo/datas são apagados, a senha vira aleatória,
    // sessões e tokens caem e o login morre. E-mail e CPF
    // liberados: recadastrar cria uma conta nova, com id novo.
    async function excluirFuncionario(req, res) {
        const id = idValido(req.params.id);
        if (!id) {
            return res.status(404).json({
                mensagem: 'Funcionário não encontrado.'
            });
        }
        if (String(id) === String(req.cliente.id)) {
            return res.status(403).json({
                mensagem: 'Você não pode excluir a própria conta ' +
                    'por aqui.'
            });
        }

        let client;
        let transacaoIniciada = false;

        try {
            const alvo = await buscarAlvoEquipe(id);
            const invalido = responderAlvoInvalido(res, alvo);
            if (invalido) return invalido;

            client = await pool.connect();
            await client.query('BEGIN');
            transacaoIniciada = true;

            await client.query(
                `DELETE FROM customer_sessions
                 WHERE customer_id = $1`,
                [id]
            );
            await client.query(
                `DELETE FROM password_reset_tokens
                 WHERE customer_id = $1`,
                [id]
            );
            await client.query(
                `DELETE FROM email_verification_tokens
                 WHERE customer_id = $1`,
                [id]
            );

            const senhaAleatoria = await bcrypt.hash(
                crypto.randomBytes(32).toString('hex'), 12
            );

            const resultado = await client.query(
                `UPDATE customers
                 SET full_name = 'Funcionário excluído',
                     email = $2,
                     whatsapp = '',
                     cpf = NULL,
                     cpf_hash = NULL,
                     cpf_ultimos_digitos = NULL,
                     password_hash = $3,
                     foto_url = NULL,
                     cargo = NULL,
                     data_nascimento = NULL,
                     data_inicio = NULL,
                     endereco_cep = NULL,
                     endereco_rua = NULL,
                     endereco_numero = NULL,
                     endereco_complemento = NULL,
                     endereco_bairro = NULL,
                     endereco_cidade = NULL,
                     endereco_uf = NULL,
                     contato_emergencia_nome = NULL,
                     contato_emergencia_telefone = NULL,
                     observacoes_internas = NULL,
                     ativo = FALSE,
                     ofertas_email = FALSE,
                     ofertas_whatsapp = FALSE,
                     email_verificado_em = NULL,
                     anonimizado_em = NOW()
                 WHERE id = $1 AND role = 'funcionario'
                   AND anonimizado_em IS NULL
                 RETURNING id`,
                [
                    id,
                    `excluido+${id}@anonimizado.invalid`,
                    senhaAleatoria
                ]
            );

            if (resultado.rows.length === 0) {
                await client.query('ROLLBACK');
                transacaoIniciada = false;
                return res.status(404).json({
                    mensagem: 'Funcionário não encontrado.'
                });
            }

            await registrarAuditoriaNaTransacao(client, {
                ator: req.cliente,
                acao: 'funcionario_excluido',
                entidade: 'funcionario',
                entidadeId: id,
                detalhes: {}
            });

            await client.query('COMMIT');
            transacaoIniciada = false;

            return res.status(200).json({
                mensagem: 'Funcionário excluído. Os dados ' +
                    'pessoais foram apagados e o acesso, ' +
                    'encerrado.',
                excluido: true,
                id: resultado.rows[0].id
            });

        } catch (erro) {
            if (client && transacaoIniciada) {
                try {
                    await client.query('ROLLBACK');
                } catch (erroRollback) {
                    console.error(
                        'Erro ao desfazer exclusão de funcionário:',
                        erroRollback.message
                    );
                }
            }
            console.error(
                'Erro ao excluir funcionário:', erro.message
            );
            return res.status(500).json({
                mensagem: 'Não foi possível excluir o funcionário.'
            });

        } finally {
            if (client) client.release();
        }
    }

    for (const base of ['/equipe', '/funcionarios']) {
        router.get(base, somenteDono, listarEquipe);
        router.post(
            base, verificarOrigem, somenteDono, limitarCriacao,
            criarFuncionario
        );
        router.patch(
            `${base}/:id/status`, verificarOrigem, somenteDono,
            statusFuncionario
        );
        router.patch(
            `${base}/:id`, verificarOrigem, somenteDono,
            editarFuncionario
        );
        router.delete(
            `${base}/:id`, verificarOrigem, somenteDono,
            excluirFuncionario
        );
    }

    // ==========================================================
    // VISÃO DO DONO: CLIENTES, PETS E RESUMO
    // ==========================================================

    // LISTAR CLIENTES (só a dona), com os dados reais do Clube:
    // plano, situação, pontos creditados e pendentes, pets e
    // cliente desde. Não existe assinatura Premium no banco —
    // todo cliente é do plano Gratuito, e a API diz isso em vez
    // de inventar Premium. Filtros opcionais plano
    // (gratuito|premium) e situacao (ativo|inativo) já vêm
    // aplicados do servidor, com paginação e contadores
    // coerentes; premium devolve lista vazia enquanto não
    // houver assinatura de verdade. Conta anonimizada
    // (exclusão LGPD) não aparece. CPF só mascarado.
    router.get('/clientes', somenteDono, async (req, res) => {
        const paginacao = analisarPaginacao(req.query, {
            padrao: 50, maximo: 100
        });
        const periodo = analisarPeriodo(req.query);
        const plano = req.query.plano || null;
        const situacao = req.query.situacao || null;

        if (paginacao.erro || periodo.erro ||
            (plano && !['gratuito', 'premium'].includes(plano)) ||
            (situacao &&
                !['ativo', 'inativo'].includes(situacao))) {
            return res.status(400).json({
                mensagem: paginacao.erro || periodo.erro ||
                    'Filtro inválido: plano é gratuito ou premium; ' +
                    'situacao é ativo ou inativo.'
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
                        created_at < $2)
                   AND ($3::text IS NULL OR $3 = 'gratuito')
                   AND ($4::text IS NULL OR
                        ativo = ($4 = 'ativo'))`,
                [periodo.inicio, periodo.fim, plano, situacao]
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
                        AS total_pets,
                    (SELECT COALESCE(SUM(pontos), 0)::int
                     FROM pontos_movimentos
                     WHERE customer_id = customers.id)
                        AS pontos_creditados
                 FROM customers
                 LEFT JOIN pets ON pets.customer_id = customers.id
                 WHERE customers.role = 'cliente'
                   AND customers.anonimizado_em IS NULL
                   AND ($1::timestamptz IS NULL OR
                        customers.created_at >= $1)
                   AND ($2::timestamptz IS NULL OR
                        customers.created_at < $2)
                   AND ($3::text IS NULL OR $3 = 'gratuito')
                   AND ($4::text IS NULL OR
                        customers.ativo = ($4 = 'ativo'))
                 GROUP BY customers.id
                 ORDER BY customers.full_name ASC
                 LIMIT $5 OFFSET $6`,
                [
                    periodo.inicio,
                    periodo.fim,
                    plano,
                    situacao,
                    paginacao.limite,
                    paginacao.deslocamento
                ]
            );

            const ids = resultado.rows.map(linha => linha.id);

            // Pontos pendentes da página: mesma regra do Clube
            // (compra/serviço confirmado ou em andamento fica
            // pendente; concluído credita 1 ponto por R$ 1).
            const pendentesPorCliente = new Map();
            const somarPendente = (customerId, pontos) => {
                const chave = String(customerId);
                pendentesPorCliente.set(
                    chave,
                    (pendentesPorCliente.get(chave) || 0) + pontos
                );
            };

            if (ids.length > 0) {
                const compras = await pool.query(
                    `SELECT customer_id, total_centavos FROM orders
                     WHERE customer_id = ANY($1)
                       AND status = ANY($2::text[])`,
                    [ids, STATUS_COMPRA_PONTOS_PENDENTES]
                );
                for (const pedido of compras.rows) {
                    somarPendente(
                        pedido.customer_id,
                        calcularPontosCompra(pedido.total_centavos)
                    );
                }

                const servicos = await pool.query(
                    `SELECT appointments.customer_id,
                            appointments.servico,
                            appointments.valor_consulta_centavos,
                            appointments.valor_servico_centavos,
                            pets.peso_kg,
                            services.preco_pequeno_centavos,
                            services.preco_medio_centavos,
                            services.preco_grande_centavos,
                            services.preco_fixo_centavos
                     FROM appointments
                     INNER JOIN pets
                        ON pets.id = appointments.pet_id
                     LEFT JOIN services
                        ON services.nome = appointments.servico
                       AND services.excluido_em IS NULL
                     WHERE appointments.customer_id = ANY($1)
                       AND appointments.status = ANY($2::text[])`,
                    [ids, STATUS_AGENDAMENTO_PONTOS_PENDENTES]
                );
                for (const agendamento of servicos.rows) {
                    somarPendente(
                        agendamento.customer_id,
                        calcularPontosValor(
                            valorAgendamentoCentavos(agendamento)
                        )
                    );
                }
            }

            const petsPorCliente = new Map();
            if (ids.length > 0) {
                const petsResultado = await pool.query(
                    `SELECT customer_id, nome FROM pets
                     WHERE customer_id = ANY($1)
                       AND ativo = TRUE
                     ORDER BY nome ASC`,
                    [ids]
                );
                for (const pet of petsResultado.rows) {
                    const chave = String(pet.customer_id);
                    if (!petsPorCliente.has(chave)) {
                        petsPorCliente.set(chave, []);
                    }
                    petsPorCliente.get(chave).push(pet.nome);
                }
            }

            const resumoResultado = await pool.query(
                `SELECT
                    COUNT(*)::int AS total,
                    COUNT(*) FILTER (WHERE ativo = TRUE)::int
                        AS total_ativos,
                    COUNT(*) FILTER (WHERE ativo = FALSE)::int
                        AS total_inativos
                 FROM customers
                 WHERE role = 'cliente'
                   AND anonimizado_em IS NULL`
            );
            const resumoLinha = resumoResultado.rows[0] || {};

            // O CPF completo nunca sai da API: a dona vê só a
            // forma mascarada, dos 4 últimos dígitos guardados.
            const clientes = resultado.rows.map(linha => {
                const {
                    cpf_ultimos_digitos,
                    email_verificado_em,
                    total_pets,
                    pontos_creditados,
                    ...cliente
                } = linha;
                const petsNomes =
                    petsPorCliente.get(String(linha.id)) || [];
                return {
                    ...cliente,
                    nome: linha.full_name,
                    cpf_mascarado: cpfMascarado(cpf_ultimos_digitos),
                    email_verificado: Boolean(email_verificado_em),
                    situacao: linha.ativo !== false
                        ? 'ativo'
                        : 'inativo',
                    plano: 'gratuito',
                    plano_nome: 'Gratuito',
                    pontos_creditados:
                        Number(pontos_creditados) || 0,
                    pontos_pendentes:
                        pendentesPorCliente.get(String(linha.id)) || 0,
                    total_pets: Number(total_pets) || 0,
                    pets_total: Number(total_pets) || 0,
                    pets_nomes: petsNomes,
                    pets: {
                        total: Number(total_pets) || 0,
                        nomes: petsNomes
                    },
                    cliente_desde: linha.created_at
                };
            });

            return res.status(200).json({
                clientes,
                paginacao: montarPaginacao(
                    paginacao, totalResultado.rows[0].total
                ),
                resumo: {
                    total: Number(resumoLinha.total) || 0,
                    ativos: Number(resumoLinha.total_ativos) || 0,
                    inativos:
                        Number(resumoLinha.total_inativos) || 0,
                    gratuitos: Number(resumoLinha.total) || 0,
                    premium: 0
                }
            });

        } catch (erro) {
            console.error('Erro ao listar clientes:', erro.message);

            return res.status(500).json({
                mensagem: 'Não foi possível listar os clientes.'
            });
        }
    });

    // CORRIGIR O NOME DE UM CLIENTE (só a dona): { nome,
    // sobrenome } ou { nome_completo }. Não mexe em e-mail, CPF
    // nem papel; conta de outro papel responde 404 (esta rota é
    // só de cliente). Funcionário, veterinário e cliente: 403.
    router.patch(
        '/clientes/:id/nome',
        verificarOrigem,
        somenteDono,
        async (req, res) => {
            const id = idValido(req.params.id);
            if (!id) {
                return res.status(404).json({
                    mensagem: 'Cliente não encontrado.'
                });
            }
            if (!corpoValido(req.body)) {
                return res.status(400).json({
                    mensagem: 'Os dados enviados são inválidos.'
                });
            }
            if (temCampoSensivel(req.body)) {
                return res.status(400).json({
                    mensagem: 'Esta rota altera só o nome. ' +
                        'E-mail, CPF e papel não mudam por aqui.'
                });
            }

            const nome = validarNomePessoa(req.body);
            if (!nome.ok) {
                return res.status(400).json({
                    mensagem: 'Informe nome e sobrenome válidos, ' +
                        'só com letras.'
                });
            }

            try {
                const resultado = await pool.query(
                    `UPDATE customers
                     SET full_name = $2
                     WHERE id = $1 AND role = 'cliente'
                       AND anonimizado_em IS NULL
                     RETURNING id, full_name, role`,
                    [id, nome.nomeCompleto]
                );

                if (resultado.rows.length === 0) {
                    return res.status(404).json({
                        mensagem: 'Cliente não encontrado.'
                    });
                }

                await registrarAuditoria(pool, {
                    ator: req.cliente,
                    acao: 'cliente_nome_corrigido',
                    entidade: 'cliente',
                    entidadeId: id,
                    detalhes: {}
                });

                return res.status(200).json({
                    mensagem: 'Nome do cliente corrigido.',
                    cliente: montarRespostaNome(resultado.rows[0])
                });

            } catch (erro) {
                console.error(
                    'Erro ao corrigir nome do cliente:', erro.message
                );
                return res.status(500).json({
                    mensagem: 'Não foi possível corrigir o nome.'
                });
            }
        }
    );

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
