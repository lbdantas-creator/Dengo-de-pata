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
// A dona também define, por veterinário, a modalidade
// ('presencial', 'teleconsulta' ou 'ambos') e a grade de horários
// da consulta (horarios: {"1":[8,9,10]} com 1 = segunda e
// 6 = sábado; {} é a grade padrão de segunda a sábado, das 08:00
// às 17:00). A disponibilidade e o agendamento respeitam a grade
// do veterinário escolhido (utils/veterinarios.js).

const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { verificarOrigem } = require('../middleware/origem');
const { exigirPapel, PAPEIS_EQUIPE } = require('../middleware/papel');
const {
    textoObrigatorio,
    idValido,
    corpoValido
} = require('../utils/validacao');
const {
    MODALIDADES_VETERINARIO,
    validarHorariosVeterinario
} = require('../utils/veterinarios');
const { registrarAuditoria } = require('../utils/auditoria');

// Campos do contrato com o front, nesta ordem. created_at/updated_at
// ficam no banco, fora da resposta.
const COLUNAS_VETERINARIO = `
    id, nome, especialidade, valor_consulta_centavos, ativo, ordem,
    modalidade, horarios
`;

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
                veterinarios: resultado.rows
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

    // LISTAR TODOS (equipe): inclusive os inativos, mesma ordem da
    // vitrine.
    router.get(
        '/',
        exigirAutenticacao,
        somenteEquipe,
        async (req, res) => {
            try {
                const resultado = await pool.query(
                    `SELECT ${COLUNAS_VETERINARIO}
                     FROM veterinarians
                     ORDER BY ordem ASC, nome ASC`
                );

                return res.status(200).json({
                    veterinarios: resultado.rows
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
                         ativo, ordem, modalidade, horarios)
                     VALUES ($1, $2, $3, $4, $5, $6, $7)
                     RETURNING ${COLUNAS_VETERINARIO}`,
                    [
                        dados.nome,
                        dados.especialidade,
                        dados.valor_consulta_centavos,
                        dados.ativo ?? true,
                        dados.ordem ?? 0,
                        dados.modalidade ?? 'presencial',
                        dados.horarios ?? '{}'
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
                    veterinario: resultado.rows[0]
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
                    veterinario: resultado.rows[0]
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
                    veterinario: resultado.rows[0]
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

    return router;
}

module.exports = {
    criarRotasVeterinarios,
    criarRotasAdminVeterinarios
};
