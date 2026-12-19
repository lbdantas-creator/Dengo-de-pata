// Rotas de veterinários (cadastro da dona, escolha do cliente).
//
// Regras definidas pela dona do negócio:
// - a vitrine pública (GET /api/veterinarios) mostra só os
//   veterinários ativos, na ordem de exibição (ordem, depois nome);
//   é essa lista que o cliente usa para escolher quem vai atender a
//   consulta e ver o valor de cada um;
// - a equipe (dono e funcionário) vê todos, inclusive os inativos,
//   em GET /api/admin/veterinarios;
// - veterinário é do dono: só ele cadastra, edita e desativa
//   (POST/PATCH/DELETE /api/admin/veterinarios). Funcionário recebe
//   403 e quem não está logado, 401 — esconder o botão no front não
//   protege nada;
// - DELETE desativa (ativo = false), não apaga: consultas já
//   agendadas guardam veterinario_id e o valor cobrado na época, e
//   o histórico precisa continuar apontando para o veterinário.
//   Para voltar, o dono reativa com PATCH { ativo: true }.
//
// O valor da consulta é por veterinário (valor_consulta_centavos,
// inteiro maior que zero) e pode ser diferente do preço "a partir
// de" do serviço Consulta veterinária: ao agendar, o valor do
// veterinário escolhido é copiado para o agendamento (snapshot em
// routes/agendamentos.js), então mudar o valor depois não altera
// consulta já marcada.
//
// Migração 016: o cadastro ganha whatsapp (opcional no cadastro,
// obrigatório para criar o acesso e para os avisos), crmv
// opcional e link_teleconsulta_padrao (https). A vitrine pública
// NÃO expõe whatsapp nem link padrão (pode expor o crmv); na
// Central, a dona vê tudo e o acesso, o funcionário vê só o
// cadastro operacional. O acesso (conta role 'veterinario'
// vinculada) é criado/desativado/redefinido só pela dona.
//
// A dona também define, por veterinário, a modalidade
// ('presencial', 'teleconsulta' ou 'ambos') e a grade de horários
// da consulta (horarios: {"1":[8,9,10]} com 1 = segunda e
// 6 = sábado; {} é a grade padrão de segunda a sábado, das 08:00
// às 17:00). A disponibilidade e o agendamento respeitam a grade
// do veterinário escolhido (utils/veterinarios.js).

const express = require('express');
const bcrypt = require('bcryptjs');
const { rateLimit } = require('express-rate-limit');
const { verificarOrigem } = require('../middleware/origem');
const { exigirPapel, PAPEIS_EQUIPE } = require('../middleware/papel');
const {
    emailValido,
    whatsappValido,
    textoObrigatorio,
    textoOpcional,
    idValido,
    corpoValido
} = require('../utils/validacao');
const {
    idTexto,
    validarLinkTeleconsulta
} = require('../utils/clinico');
const {
    MODALIDADES_VETERINARIO,
    validarHorariosVeterinario
} = require('../utils/veterinarios');
const { registrarAuditoria } = require('../utils/auditoria');

// Campos do contrato com o front, nesta ordem. created_at/updated_at
// ficam no banco, fora da resposta.
const COLUNAS_VETERINARIO = `
    id, nome, especialidade, valor_consulta_centavos, ativo, ordem,
    modalidade, horarios, whatsapp, crmv, link_teleconsulta_padrao
`;

function horariosObjeto(valor) {
    if (!valor) {
        return {};
    }
    return typeof valor === 'string' ? JSON.parse(valor) : valor;
}

// Vitrine pública e visão do funcionário: sem whatsapp, sem link
// padrão, sem acesso. O crmv pode aparecer.
function serializarVeterinarioOperacional(linha) {
    return {
        id: idTexto(linha.id),
        nome: linha.nome,
        especialidade: linha.especialidade,
        valor_consulta_centavos: linha.valor_consulta_centavos,
        ativo: linha.ativo !== false,
        ordem: linha.ordem ?? 0,
        modalidade: linha.modalidade,
        horarios: horariosObjeto(linha.horarios),
        crmv: linha.crmv ?? null
    };
}

// Visão da dona: cadastro completo + acesso vinculado (ou null).
function serializarVeterinarioDono(linha) {
    return {
        ...serializarVeterinarioOperacional(linha),
        whatsapp: linha.whatsapp ?? null,
        link_teleconsulta_padrao:
            linha.link_teleconsulta_padrao ?? null,
        acesso: linha.acesso_customer_id
            ? {
                customer_id: idTexto(linha.acesso_customer_id),
                email: linha.acesso_email,
                ativo: linha.acesso_ativo !== false
            }
            : null
    };
}

// Valida os campos de um veterinário. Só entra em "dados" o que veio
// no corpo: PATCH parcial não apaga o que não foi enviado, e campo
// desconhecido é ignorado. Na criação, nome, especialidade e valor
// da consulta são obrigatórios.
function validarVeterinario(corpo, { criacao = false } = {}) {
    const dados = {};

    if (criacao || corpo.nome !== undefined) {
        const nome = textoObrigatorio(corpo.nome, 120);

        if (!nome) {
            return { erro: 'Informe o nome do veterinário.' };
        }

        dados.nome = nome;
    }

    if (criacao || corpo.especialidade !== undefined) {
        const especialidade = textoObrigatorio(corpo.especialidade, 120);

        if (!especialidade) {
            return { erro: 'Informe a especialidade do veterinário.' };
        }

        dados.especialidade = especialidade;
    }

    if (criacao || corpo.valor_consulta_centavos !== undefined) {
        const valor = corpo.valor_consulta_centavos;

        if (!Number.isInteger(valor) || valor <= 0 ||
            valor > 100000000) {
            return {
                erro: 'Informe o valor da consulta em centavos, como ' +
                    'número inteiro maior que zero ' +
                    '(ex.: 15000 para R$ 150,00).'
            };
        }

        dados.valor_consulta_centavos = valor;
    }

    if (corpo.ativo !== undefined) {
        if (typeof corpo.ativo !== 'boolean') {
            return {
                erro: 'Informe se o veterinário está ativo (true/false).'
            };
        }

        dados.ativo = corpo.ativo;
    }

    if (corpo.modalidade !== undefined) {
        if (!MODALIDADES_VETERINARIO.includes(corpo.modalidade)) {
            return {
                erro: 'Informe a modalidade do veterinário: ' +
                    'presencial, teleconsulta ou ambos.'
            };
        }

        dados.modalidade = corpo.modalidade;
    }

    if (corpo.horarios !== undefined) {
        const grade = validarHorariosVeterinario(corpo.horarios);

        if (grade.erro) {
            return { erro: grade.erro };
        }

        // JSONB: grava o texto JSON normalizado (dias 1-6, horas
        // sem repetir e em ordem); a leitura devolve o objeto.
        dados.horarios = JSON.stringify(grade.valor);
    }

    if (corpo.whatsapp !== undefined) {
        if (corpo.whatsapp === null ||
            (typeof corpo.whatsapp === 'string' &&
                !corpo.whatsapp.trim())) {
            dados.whatsapp = null;
        } else if (typeof corpo.whatsapp !== 'string' ||
            !whatsappValido(corpo.whatsapp.trim())) {
            return {
                erro: 'Informe um WhatsApp válido com DDD, ou ' +
                    'deixe vazio.'
            };
        } else {
            dados.whatsapp = corpo.whatsapp.trim();
        }
    }

    if (corpo.crmv !== undefined) {
        const crmv = textoOpcional(corpo.crmv, 40);
        if (!crmv.ok) {
            return { erro: 'O CRMV informado é inválido.' };
        }
        dados.crmv = crmv.valor;
    }

    if (corpo.link_teleconsulta_padrao !== undefined) {
        const link = validarLinkTeleconsulta(
            corpo.link_teleconsulta_padrao
        );
        if (!link.ok) {
            return {
                erro: 'Informe o link padrão de teleconsulta ' +
                    'em https, ou deixe vazio.'
            };
        }
        dados.link_teleconsulta_padrao = link.valor;
    }

    if (corpo.ordem !== undefined) {
        if (!Number.isInteger(corpo.ordem) || corpo.ordem < 0) {
            return {
                erro: 'Informe a ordem de exibição como número ' +
                    'inteiro (0 ou maior).'
            };
        }

        dados.ordem = corpo.ordem;
    }

    return { dados };
}

function criarRotasVeterinarios({ pool }) {
    const router = express.Router();

    // VITRINE PÚBLICA: só veterinários ativos, na ordem de exibição.
    router.get('/', async (req, res) => {
        try {
            const resultado = await pool.query(
                `SELECT ${COLUNAS_VETERINARIO}
                 FROM veterinarians
                 WHERE ativo = TRUE
                 ORDER BY ordem ASC, nome ASC`
            );

            return res.status(200).json({
                veterinarios: resultado.rows.map(
                    serializarVeterinarioOperacional
                )
            });

        } catch (erro) {
            console.error('Erro ao listar veterinários:', erro.message);

            return res.status(500).json({
                mensagem: 'Não foi possível listar os veterinários.'
            });
        }
    });

    return router;
}

function criarRotasAdminVeterinarios({ pool, exigirAutenticacao }) {
    const router = express.Router();

    const somenteEquipe = exigirPapel(...PAPEIS_EQUIPE);
    const somenteDono = exigirPapel('dono');

    const limitarCriacao = rateLimit({
        windowMs: 60 * 60 * 1000,
        limit: 60,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: {
            mensagem: 'Muitos cadastros em pouco tempo. Aguarde um pouco.'
        }
    });

    async function buscarAcesso(veterinarioId) {
        const resultado = await pool.query(
            `SELECT id AS acesso_customer_id, email AS acesso_email,
                    ativo AS acesso_ativo
             FROM customers
             WHERE veterinarian_id = $1`,
            [veterinarioId]
        );
        return resultado.rows[0] || null;
    }

    async function comAcesso(linha) {
        const acesso = await buscarAcesso(linha.id);
        return serializarVeterinarioDono({
            ...linha,
            ...(acesso || {})
        });
    }

    // LISTAR TODOS (equipe): inclusive os inativos, mesma ordem da
    // vitrine.
    router.get(
        '/',
        exigirAutenticacao,
        somenteEquipe,
        async (req, res) => {
            try {
                const resultado = await pool.query(
                    `SELECT veterinarians.id, veterinarians.nome,
                            veterinarians.especialidade,
                            veterinarians.valor_consulta_centavos,
                            veterinarians.ativo,
                            veterinarians.ordem,
                            veterinarians.modalidade,
                            veterinarians.horarios,
                            veterinarians.whatsapp,
                            veterinarians.crmv,
                            veterinarians.link_teleconsulta_padrao,
                            customers.id AS acesso_customer_id,
                            customers.email AS acesso_email,
                            customers.ativo AS acesso_ativo
                     FROM veterinarians
                     LEFT JOIN customers
                        ON customers.veterinarian_id =
                            veterinarians.id
                     ORDER BY veterinarians.ordem ASC,
                              veterinarians.nome ASC`
                );

                const serializar = req.cliente.role === 'dono'
                    ? serializarVeterinarioDono
                    : serializarVeterinarioOperacional;
                return res.status(200).json({
                    veterinarios: resultado.rows.map(serializar)
                });

            } catch (erro) {
                console.error(
                    'Erro ao listar veterinários da equipe:', erro.message
                );

                return res.status(500).json({
                    mensagem: 'Não foi possível listar os veterinários.'
                });
            }
        }
    );

    // CADASTRAR VETERINÁRIO (só o dono). Sem ativo/ordem/modalidade/
    // horarios, vale o padrão: ativo, ordem 0, presencial e grade
    // padrão de segunda a sábado, das 08:00 às 17:00 ({}).
    router.post(
        '/',
        verificarOrigem,
        exigirAutenticacao,
        somenteDono,
        limitarCriacao,
        async (req, res) => {
            if (!corpoValido(req.body)) {
                return res.status(400).json({
                    mensagem: 'Os dados enviados são inválidos.'
                });
            }

            const { dados, erro } = validarVeterinario(
                req.body, { criacao: true }
            );

            if (erro) {
                return res.status(400).json({ mensagem: erro });
            }

            try {
                const resultado = await pool.query(
                    `INSERT INTO veterinarians
                        (nome, especialidade, valor_consulta_centavos,
                         ativo, ordem, modalidade, horarios,
                         whatsapp, crmv, link_teleconsulta_padrao)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9,
                             $10)
                     RETURNING ${COLUNAS_VETERINARIO}`,
                    [
                        dados.nome,
                        dados.especialidade,
                        dados.valor_consulta_centavos,
                        dados.ativo ?? true,
                        dados.ordem ?? 0,
                        dados.modalidade ?? 'presencial',
                        dados.horarios ?? '{}',
                        dados.whatsapp ?? null,
                        dados.crmv ?? null,
                        dados.link_teleconsulta_padrao ?? null
                    ]
                );

                await registrarAuditoria(pool, {
                    ator: req.cliente,
                    acao: 'veterinario_criado',
                    entidade: 'veterinario',
                    entidadeId: resultado.rows[0].id,
                    detalhes: {
                        valor_consulta_centavos:
                            resultado.rows[0]
                                .valor_consulta_centavos
                    }
                });

                return res.status(201).json({
                    veterinario: serializarVeterinarioDono(
                        resultado.rows[0]
                    )
                });

            } catch (erroBanco) {
                console.error(
                    'Erro ao cadastrar veterinário:', erroBanco.message
                );

                return res.status(500).json({
                    mensagem: 'Não foi possível cadastrar o veterinário.'
                });
            }
        }
    );

    // EDITAR VETERINÁRIO (só o dono: nome, especialidade, valor da
    // consulta, modalidade, grade de horários, ordem e se está
    // ativo — inclusive reativar quem foi desativado pelo DELETE).
    router.patch(
        '/:id',
        verificarOrigem,
        exigirAutenticacao,
        somenteDono,
        async (req, res) => {
            const id = idValido(req.params.id);

            if (!id) {
                return res.status(404).json({
                    mensagem: 'Veterinário não encontrado.'
                });
            }

            if (!corpoValido(req.body)) {
                return res.status(400).json({
                    mensagem: 'Os dados enviados são inválidos.'
                });
            }

            const { dados, erro } = validarVeterinario(req.body);

            if (erro) {
                return res.status(400).json({ mensagem: erro });
            }

            const campos = Object.keys(dados);

            if (campos.length === 0) {
                return res.status(400).json({
                    mensagem: 'Nenhum campo para atualizar.'
                });
            }

            try {
                const atribuicoes = campos
                    .map((campo, indice) => `${campo} = $${indice + 2}`)
                    .join(', ');

                const resultado = await pool.query(
                    `UPDATE veterinarians
                     SET ${atribuicoes}, updated_at = NOW()
                     WHERE id = $1
                     RETURNING ${COLUNAS_VETERINARIO}`,
                    [id, ...campos.map(campo => dados[campo])]
                );

                if (resultado.rows.length === 0) {
                    return res.status(404).json({
                        mensagem: 'Veterinário não encontrado.'
                    });
                }

                await registrarAuditoria(pool, {
                    ator: req.cliente,
                    acao: dados.ativo === false
                        ? 'veterinario_desativado'
                        : 'veterinario_editado',
                    entidade: 'veterinario',
                    entidadeId: id,
                    detalhes: {
                        campos,
                        ...(dados.valor_consulta_centavos !==
                            undefined
                            ? {
                                valor_consulta_centavos:
                                    dados.valor_consulta_centavos
                            }
                            : {})
                    }
                });

                return res.status(200).json({
                    veterinario: await comAcesso(resultado.rows[0])
                });

            } catch (erroBanco) {
                console.error(
                    'Erro ao atualizar veterinário:', erroBanco.message
                );

                return res.status(500).json({
                    mensagem: 'Não foi possível atualizar o veterinário.'
                });
            }
        }
    );

    // DESATIVAR VETERINÁRIO (só o dono). Não apaga a linha: some da
    // vitrine e não pode mais ser escolhido em consulta nova, mas o
    // histórico de agendamentos continua apontando para ele. Repetir
    // o DELETE em quem já está inativo responde 200 do mesmo jeito.
    router.delete(
        '/:id',
        verificarOrigem,
        exigirAutenticacao,
        somenteDono,
        async (req, res) => {
            const id = idValido(req.params.id);

            if (!id) {
                return res.status(404).json({
                    mensagem: 'Veterinário não encontrado.'
                });
            }

            try {
                const resultado = await pool.query(
                    `UPDATE veterinarians
                     SET ativo = FALSE, updated_at = NOW()
                     WHERE id = $1
                     RETURNING ${COLUNAS_VETERINARIO}`,
                    [id]
                );

                if (resultado.rows.length === 0) {
                    return res.status(404).json({
                        mensagem: 'Veterinário não encontrado.'
                    });
                }

                await registrarAuditoria(pool, {
                    ator: req.cliente,
                    acao: 'veterinario_desativado',
                    entidade: 'veterinario',
                    entidadeId: id,
                    detalhes: {}
                });

                return res.status(200).json({
                    mensagem: 'Veterinário desativado. Ele sai da ' +
                        'lista de escolha, mas o histórico de ' +
                        'consultas continua guardado.',
                    veterinario: await comAcesso(resultado.rows[0])
                });

            } catch (erroBanco) {
                console.error(
                    'Erro ao desativar veterinário:', erroBanco.message
                );

                return res.status(500).json({
                    mensagem: 'Não foi possível desativar o veterinário.'
                });
            }
        }
    );

    // ==========================================================
    // ACESSO DO VETERINÁRIO (só a dona, migração 016)
    // ==========================================================

    async function buscarVeterinario(id) {
        const resultado = await pool.query(
            `SELECT ${COLUNAS_VETERINARIO}
             FROM veterinarians
             WHERE id = $1`,
            [id]
        );
        return resultado.rows[0] || null;
    }

    function senhaValida(senha) {
        return typeof senha === 'string' &&
            senha.length >= 8 && senha.length <= 72;
    }

    // CRIAR ACESSO: conta role 'veterinario' vinculada, com o
    // nome do cadastro, e-mail já verificado (criado pela dona) e
    // WhatsApp obrigatório (do corpo ou do cadastro; se veio no
    // corpo e o cadastro não tinha, grava no cadastro também).
    router.post(
        '/:id/acesso',
        verificarOrigem,
        exigirAutenticacao,
        somenteDono,
        limitarCriacao,
        async (req, res) => {
            const id = idValido(req.params.id);
            if (!id) {
                return res.status(404).json({
                    mensagem: 'Veterinário não encontrado.'
                });
            }
            if (!corpoValido(req.body)) {
                return res.status(400).json({
                    mensagem: 'Os dados enviados são inválidos.'
                });
            }

            const email = typeof req.body.email === 'string'
                ? req.body.email.trim().toLowerCase()
                : '';
            if (!emailValido(email)) {
                return res.status(400).json({
                    mensagem: 'Informe um e-mail válido para o ' +
                        'acesso do veterinário.'
                });
            }
            if (!senhaValida(req.body.senha)) {
                return res.status(400).json({
                    mensagem: 'Informe uma senha inicial com pelo ' +
                        'menos 8 caracteres.'
                });
            }
            if (req.body.whatsapp !== undefined &&
                req.body.whatsapp !== null &&
                (typeof req.body.whatsapp !== 'string' ||
                    !whatsappValido(req.body.whatsapp.trim()))) {
                return res.status(400).json({
                    mensagem: 'Informe um WhatsApp válido com DDD.'
                });
            }

            try {
                const veterinario = await buscarVeterinario(id);
                if (!veterinario) {
                    return res.status(404).json({
                        mensagem: 'Veterinário não encontrado.'
                    });
                }

                const whatsapp = (typeof req.body.whatsapp ===
                    'string' && req.body.whatsapp.trim()) ||
                    veterinario.whatsapp || null;
                if (!whatsapp || !whatsappValido(whatsapp)) {
                    return res.status(400).json({
                        mensagem: 'Cadastre o WhatsApp do ' +
                            'veterinário antes de criar o acesso: ' +
                            'ele recebe os avisos de presença.'
                    });
                }

                const acessoExistente = await buscarAcesso(id);
                if (acessoExistente) {
                    return res.status(409).json({
                        mensagem: 'Este veterinário já tem um ' +
                            'acesso. Desative ou redefina a senha ' +
                            'do acesso existente.'
                    });
                }

                const senhaHash = await bcrypt.hash(
                    req.body.senha, 12
                );
                const resultado = await pool.query(
                    `INSERT INTO customers
                        (full_name, email, password_hash, whatsapp,
                         role, ativo, veterinarian_id,
                         email_verificado_em)
                     VALUES ($1, $2, $3, $4, 'veterinario', TRUE,
                             $5, NOW())
                     RETURNING id, full_name, email, whatsapp, role,
                               ativo, veterinarian_id, created_at`,
                    [
                        veterinario.nome,
                        email,
                        senhaHash,
                        whatsapp,
                        id
                    ]
                );
                const conta = resultado.rows[0];

                if (!veterinario.whatsapp) {
                    await pool.query(
                        `UPDATE veterinarians
                         SET whatsapp = $2, updated_at = NOW()
                         WHERE id = $1`,
                        [id, whatsapp]
                    );
                }

                await registrarAuditoria(pool, {
                    ator: req.cliente,
                    acao: 'veterinario_acesso_criado',
                    entidade: 'veterinario',
                    entidadeId: id,
                    detalhes: {}
                });

                return res.status(201).json({
                    mensagem: 'Acesso do veterinário criado.',
                    acesso: {
                        customer_id: idTexto(conta.id),
                        email: conta.email,
                        ativo: true
                    },
                    veterinario: await comAcesso({
                        ...veterinario,
                        whatsapp
                    })
                });
            } catch (erroBanco) {
                if (erroBanco.code === '23505') {
                    return res.status(409).json({
                        mensagem: 'Este e-mail já possui uma ' +
                            'conta, ou este veterinário já tem ' +
                            'um acesso.'
                    });
                }
                console.error(
                    'Erro ao criar acesso do veterinário:',
                    erroBanco.message
                );
                return res.status(500).json({
                    mensagem: 'Não foi possível criar o acesso.'
                });
            }
        }
    );

    // ATIVAR/DESATIVAR ACESSO. Desativar apaga as sessões na
    // hora, como com funcionário.
    router.patch(
        '/:id/acesso',
        verificarOrigem,
        exigirAutenticacao,
        somenteDono,
        async (req, res) => {
            const id = idValido(req.params.id);
            if (!id) {
                return res.status(404).json({
                    mensagem: 'Veterinário não encontrado.'
                });
            }
            if (!corpoValido(req.body) ||
                typeof req.body.ativo !== 'boolean') {
                return res.status(400).json({
                    mensagem: 'Informe se o acesso fica ativo ' +
                        '(true/false).'
                });
            }

            let client;
            let transacaoIniciada = false;
            try {
                const veterinario = await buscarVeterinario(id);
                if (!veterinario) {
                    return res.status(404).json({
                        mensagem: 'Veterinário não encontrado.'
                    });
                }
                const acesso = await buscarAcesso(id);
                if (!acesso) {
                    return res.status(404).json({
                        mensagem: 'Este veterinário ainda não ' +
                            'tem acesso.'
                    });
                }

                client = await pool.connect();
                await client.query('BEGIN');
                transacaoIniciada = true;

                const resultado = await client.query(
                    `UPDATE customers
                     SET ativo = $3
                     WHERE id = $1 AND veterinarian_id = $2
                     RETURNING id, email, ativo`,
                    [
                        acesso.acesso_customer_id,
                        id,
                        req.body.ativo
                    ]
                );

                if (!req.body.ativo) {
                    await client.query(
                        `DELETE FROM customer_sessions
                         WHERE customer_id = $1`,
                        [acesso.acesso_customer_id]
                    );
                }

                await client.query('COMMIT');
                transacaoIniciada = false;

                await registrarAuditoria(pool, {
                    ator: req.cliente,
                    acao: req.body.ativo
                        ? 'veterinario_acesso_reativado'
                        : 'veterinario_acesso_desativado',
                    entidade: 'veterinario',
                    entidadeId: id,
                    detalhes: {}
                });

                const conta = resultado.rows[0];
                return res.status(200).json({
                    mensagem: req.body.ativo
                        ? 'Acesso do veterinário reativado.'
                        : 'Acesso do veterinário desativado e ' +
                            'sessões encerradas.',
                    acesso: {
                        customer_id: idTexto(conta.id),
                        email: conta.email,
                        ativo: conta.ativo !== false
                    }
                });
            } catch (erroBanco) {
                if (client && transacaoIniciada) {
                    try {
                        await client.query('ROLLBACK');
                    } catch {
                        // O erro principal já vai para o log.
                    }
                }
                console.error(
                    'Erro ao atualizar acesso do veterinário:',
                    erroBanco.message
                );
                return res.status(500).json({
                    mensagem: 'Não foi possível atualizar o acesso.'
                });
            } finally {
                if (client) {
                    client.release();
                }
            }
        }
    );

    // REDEFINIR A SENHA DO ACESSO (só a dona). Apaga as sessões:
    // quem estava logado com a senha antiga cai na hora.
    router.post(
        '/:id/acesso/redefinir-senha',
        verificarOrigem,
        exigirAutenticacao,
        somenteDono,
        limitarCriacao,
        async (req, res) => {
            const id = idValido(req.params.id);
            if (!id) {
                return res.status(404).json({
                    mensagem: 'Veterinário não encontrado.'
                });
            }
            if (!corpoValido(req.body) ||
                !senhaValida(req.body.senha)) {
                return res.status(400).json({
                    mensagem: 'Informe uma nova senha com pelo ' +
                        'menos 8 caracteres.'
                });
            }

            let client;
            let transacaoIniciada = false;
            try {
                const veterinario = await buscarVeterinario(id);
                if (!veterinario) {
                    return res.status(404).json({
                        mensagem: 'Veterinário não encontrado.'
                    });
                }
                const acesso = await buscarAcesso(id);
                if (!acesso) {
                    return res.status(404).json({
                        mensagem: 'Este veterinário ainda não ' +
                            'tem acesso.'
                    });
                }

                const senhaHash = await bcrypt.hash(
                    req.body.senha, 12
                );

                client = await pool.connect();
                await client.query('BEGIN');
                transacaoIniciada = true;

                await client.query(
                    `UPDATE customers
                     SET password_hash = $2
                     WHERE id = $1`,
                    [acesso.acesso_customer_id, senhaHash]
                );
                await client.query(
                    `DELETE FROM customer_sessions
                     WHERE customer_id = $1`,
                    [acesso.acesso_customer_id]
                );

                await client.query('COMMIT');
                transacaoIniciada = false;

                await registrarAuditoria(pool, {
                    ator: req.cliente,
                    acao: 'veterinario_acesso_senha_redefinida',
                    entidade: 'veterinario',
                    entidadeId: id,
                    detalhes: {}
                });

                return res.status(200).json({
                    mensagem: 'Senha do acesso redefinida e ' +
                        'sessões encerradas.'
                });
            } catch (erroBanco) {
                if (client && transacaoIniciada) {
                    try {
                        await client.query('ROLLBACK');
                    } catch {
                        // O erro principal já vai para o log.
                    }
                }
                console.error(
                    'Erro ao redefinir senha do veterinário:',
                    erroBanco.message
                );
                return res.status(500).json({
                    mensagem: 'Não foi possível redefinir a senha.'
                });
            } finally {
                if (client) {
                    client.release();
                }
            }
        }
    );

    return router;
}

module.exports = {
    criarRotasVeterinarios,
    criarRotasAdminVeterinarios
};
