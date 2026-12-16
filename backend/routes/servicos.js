// Rotas de serviços com preços por porte.
//
// Regras definidas pela dona do negócio:
// - a vitrine pública (GET /api/servicos) mostra só os serviços
//   ativos, na ordem de exibição (ordem, depois id);
// - a equipe (dono e funcionário) vê todos, inclusive os inativos,
//   em GET /api/admin/servicos;
// - serviço é do dono: só ele cria e altera (POST/PATCH
//   /api/admin/servicos). Funcionário recebe 403 e quem não está
//   logado, 401 — esconder o botão no front não protege nada.
//
// Cada serviço precifica de um jeito só: por porte
// (preco_pequeno/medio/grande_centavos, com null = porte não
// atendido), fixo (preco_fixo_centavos) ou "a partir de"
// (preco_fixo_centavos com a_partir_de = true, como a vacinação).
// cobrado_por diz a que o preço se refere ('atendimento', 'diaria' ou
// 'sessao') e especie, para quem o serviço é ('caes', 'gatos' ou
// 'caes_e_gatos').

const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { verificarOrigem } = require('../middleware/origem');
const { exigirPapel, PAPEIS_EQUIPE } = require('../middleware/papel');
const {
    textoObrigatorio,
    textoOpcional,
    idValido,
    corpoValido
} = require('../utils/validacao');

// Campos do contrato com o front, nesta ordem. created_at/updated_at
// ficam no banco, fora da resposta.
const COLUNAS_SERVICO = `
    id, nome, descricao, especie, cobrado_por,
    preco_pequeno_centavos, preco_medio_centavos,
    preco_grande_centavos, preco_fixo_centavos, a_partir_de,
    duracao_min, ativo, ordem
`;

const ESPECIES_SERVICO = ['caes', 'gatos', 'caes_e_gatos'];
const COBRADO_POR_SERVICO = ['atendimento', 'diaria', 'sessao'];

const CAMPOS_PRECO = [
    'preco_pequeno_centavos',
    'preco_medio_centavos',
    'preco_grande_centavos',
    'preco_fixo_centavos'
];

// Valida os campos de um serviço. Só entra em "dados" o que veio no
// corpo: PATCH parcial não apaga o que não foi enviado, e campo
// desconhecido é ignorado. Na criação, o nome é obrigatório.
function validarServico(corpo, { criacao = false } = {}) {
    const dados = {};

    if (criacao || corpo.nome !== undefined) {
        const nome = textoObrigatorio(corpo.nome, 80);

        if (!nome) {
            return { erro: 'Informe o nome do serviço.' };
        }

        dados.nome = nome;
    }

    if (corpo.descricao !== undefined) {
        const descricao = textoOpcional(corpo.descricao, 1000);

        if (!descricao.ok) {
            return { erro: 'A descrição do serviço é inválida.' };
        }

        dados.descricao = descricao.valor;
    }

    if (corpo.especie !== undefined) {
        if (!ESPECIES_SERVICO.includes(corpo.especie)) {
            return {
                erro: 'Informe para quem é o serviço: ' +
                    ESPECIES_SERVICO.join(', ') + '.'
            };
        }

        dados.especie = corpo.especie;
    }

    if (corpo.cobrado_por !== undefined) {
        if (!COBRADO_POR_SERVICO.includes(corpo.cobrado_por)) {
            return {
                erro: 'Informe como o serviço é cobrado: ' +
                    COBRADO_POR_SERVICO.join(', ') + '.'
            };
        }

        dados.cobrado_por = corpo.cobrado_por;
    }

    for (const campo of CAMPOS_PRECO) {
        if (corpo[campo] !== undefined) {
            const preco = corpo[campo];

            if (preco !== null &&
                (!Number.isInteger(preco) ||
                    preco < 0 || preco > 100000000)) {
                return {
                    erro: 'Informe os preços em centavos, como número ' +
                        'inteiro (ex.: 4500 para R$ 45,00) ou null ' +
                        'para porte não atendido.'
                };
            }

            dados[campo] = preco;
        }
    }

    if (corpo.a_partir_de !== undefined) {
        if (typeof corpo.a_partir_de !== 'boolean') {
            return {
                erro: 'Informe se o preço é "a partir de" (true/false).'
            };
        }

        dados.a_partir_de = corpo.a_partir_de;
    }

    if (corpo.duracao_min !== undefined) {
        const duracao = corpo.duracao_min;

        if (duracao !== null &&
            (!Number.isInteger(duracao) || duracao <= 0)) {
            return {
                erro: 'Informe a duração em minutos, como número ' +
                    'inteiro positivo, ou null.'
            };
        }

        dados.duracao_min = duracao;
    }

    if (corpo.ativo !== undefined) {
        if (typeof corpo.ativo !== 'boolean') {
            return {
                erro: 'Informe se o serviço está ativo (true/false).'
            };
        }

        dados.ativo = corpo.ativo;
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

function criarRotasServicos({ pool }) {
    const router = express.Router();

    // VITRINE PÚBLICA: só serviços ativos, na ordem de exibição.
    router.get('/', async (req, res) => {
        try {
            const resultado = await pool.query(
                `SELECT ${COLUNAS_SERVICO}
                 FROM services
                 WHERE ativo = TRUE
                 ORDER BY (ordem = 0) ASC, ordem ASC, id ASC`
            );

            return res.status(200).json({ servicos: resultado.rows });

        } catch (erro) {
            console.error('Erro ao listar serviços:', erro.message);

            return res.status(500).json({
                mensagem: 'Não foi possível listar os serviços.'
            });
        }
    });

    return router;
}

function criarRotasAdminServicos({ pool, exigirAutenticacao }) {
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

    // Nome repetido é conflito (409), não erro do servidor: o nome é
    // único porque identifica o serviço no seed e no agendamento.
    function responderErroBanco(res, erroBanco, acao) {
        if (erroBanco.code === '23505' &&
            erroBanco.constraint === 'services_nome_unique') {
            return res.status(409).json({
                mensagem: 'Já existe um serviço com esse nome.'
            });
        }

        console.error(`Erro ao ${acao} serviço:`, erroBanco.message);

        return res.status(500).json({
            mensagem: `Não foi possível ${acao} o serviço.`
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
                    `SELECT ${COLUNAS_SERVICO}
                     FROM services
                     ORDER BY (ordem = 0) ASC, ordem ASC, id ASC`
                );

                return res.status(200).json({
                    servicos: resultado.rows
                });

            } catch (erro) {
                console.error(
                    'Erro ao listar serviços da equipe:', erro.message
                );

                return res.status(500).json({
                    mensagem: 'Não foi possível listar os serviços.'
                });
            }
        }
    );

    // CADASTRAR SERVIÇO (só o dono). Sem especie/cobrado_por, vale o
    // padrão do banco: 'caes_e_gatos' e 'atendimento'. Preço de porte
    // ausente/null significa porte não atendido. Sem ordem informada,
    // o serviço novo nasce no FIM da vitrine (maior ordem + 1): ele
    // aparece por último na página principal, abaixo dos serviços
    // que já existiam, e nunca pula para o início.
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

            const { dados, erro } = validarServico(
                req.body, { criacao: true }
            );

            if (erro) {
                return res.status(400).json({ mensagem: erro });
            }

            try {
                const resultado = await pool.query(
                    `INSERT INTO services
                        (nome, descricao, especie, cobrado_por,
                         preco_pequeno_centavos, preco_medio_centavos,
                         preco_grande_centavos, preco_fixo_centavos,
                         a_partir_de, duracao_min, ativo, ordem)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
                             $11,
                             COALESCE($12,
                                 (SELECT COALESCE(MAX(ordem), 0) + 1
                                  FROM services)))
                     RETURNING ${COLUNAS_SERVICO}`,
                    [
                        dados.nome,
                        dados.descricao ?? null,
                        dados.especie ?? 'caes_e_gatos',
                        dados.cobrado_por ?? 'atendimento',
                        dados.preco_pequeno_centavos ?? null,
                        dados.preco_medio_centavos ?? null,
                        dados.preco_grande_centavos ?? null,
                        dados.preco_fixo_centavos ?? null,
                        dados.a_partir_de ?? false,
                        dados.duracao_min ?? null,
                        dados.ativo ?? true,
                        dados.ordem ?? null
                    ]
                );

                return res.status(201).json({
                    servico: resultado.rows[0]
                });

            } catch (erroBanco) {
                return responderErroBanco(res, erroBanco, 'cadastrar');
            }
        }
    );

    // EDITAR SERVIÇO (só o dono: nome, espécie, cobrança, preços,
    // descrição, duração, ordem e se está ativo).
    router.patch(
        '/:id',
        verificarOrigem,
        exigirAutenticacao,
        somenteDono,
        async (req, res) => {
            const id = idValido(req.params.id);

            if (!id) {
                return res.status(404).json({
                    mensagem: 'Serviço não encontrado.'
                });
            }

            if (!corpoValido(req.body)) {
                return res.status(400).json({
                    mensagem: 'Os dados enviados são inválidos.'
                });
            }

            const { dados, erro } = validarServico(req.body);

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
                    `UPDATE services
                     SET ${atribuicoes}, updated_at = NOW()
                     WHERE id = $1
                     RETURNING ${COLUNAS_SERVICO}`,
                    [id, ...campos.map(campo => dados[campo])]
                );

                if (resultado.rows.length === 0) {
                    return res.status(404).json({
                        mensagem: 'Serviço não encontrado.'
                    });
                }

                return res.status(200).json({
                    servico: resultado.rows[0]
                });

            } catch (erroBanco) {
                return responderErroBanco(res, erroBanco, 'atualizar');
            }
        }
    );

    return router;
}

module.exports = {
    criarRotasServicos,
    criarRotasAdminServicos,
    ESPECIES_SERVICO,
    COBRADO_POR_SERVICO
};
