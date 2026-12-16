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
//
// Foto do serviço (imagem_url, mesmo nome da foto do produto): o dono
// coloca ao criar/editar na Central e ela aparece na lateral do cartão
// na página principal. Aceita URL https:// válida ou data URL de
// imagem (JPEG/PNG/WebP em base64, como a foto do pet, com o mesmo
// teto de tamanho). Semântica do PATCH, igual à foto do pet: campo
// ausente mantém a foto atual; null (ou texto vazio) explícito remove
// a foto. Serviço sem foto devolve imagem_url null — o seed dos 9
// serviços não ganha foto fictícia.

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
const { validarDataUrlImagem } = require('../utils/imagem');
const { registrarAuditoria } = require('../utils/auditoria');

// Campos do contrato com o front, nesta ordem. created_at/updated_at
// ficam no banco, fora da resposta.
const COLUNAS_SERVICO = `
    id, nome, descricao, especie, cobrado_por,
    preco_pequeno_centavos, preco_medio_centavos,
    preco_grande_centavos, preco_fixo_centavos, a_partir_de,
    duracao_min, ativo, ordem, imagem_url
`;

const ESPECIES_SERVICO = ['caes', 'gatos', 'caes_e_gatos'];
const COBRADO_POR_SERVICO = ['atendimento', 'diaria', 'sessao'];

// Teto do texto da foto: o mesmo da foto do pet (routes/pets.js).
// Em base64, 400 mil caracteres são cerca de 300 KB de imagem.
const IMAGEM_SERVICO_MAX_CARACTERES = 400 * 1024;

// Valida a foto do serviço. null/texto vazio remove a foto (valor
// null). Fora isso, só URL https:// válida (sem credenciais embutidas
// nem espaços) ou data URL de imagem dentro do teto. http://,
// javascript:, data:text e afins são recusados: a foto vai para a
// página principal, então nada de esquema arbitrário no cartão.
function validarImagemServico(valor) {
    if (valor === null || valor === '') return { valor: null };

    const invalida = {
        erro: 'A foto do serviço deve ser uma URL https:// válida ' +
            'ou uma imagem JPEG, PNG ou WebP de até cerca de ' +
            '300 KB. Tente outra foto.'
    };

    if (typeof valor !== 'string' ||
        valor.length > IMAGEM_SERVICO_MAX_CARACTERES ||
        /\s/.test(valor)) {
        return invalida;
    }

    // Data URL: conteúdo conferido de verdade (magic bytes e
    // dimensões), como a foto do pet.
    if (valor.startsWith('data:')) {
        return validarDataUrlImagem(valor).ok
            ? { valor }
            : invalida;
    }

    let url;
    try {
        url = new URL(valor);
    } catch {
        return invalida;
    }

    if (url.protocol !== 'https:' || !url.hostname ||
        url.username || url.password) {
        return invalida;
    }

    return { valor };
}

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

    if (corpo.imagem_url !== undefined) {
        const imagem = validarImagemServico(corpo.imagem_url);

        if (imagem.erro) {
            return { erro: imagem.erro };
        }

        dados.imagem_url = imagem.valor;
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
                         a_partir_de, duracao_min, ativo, ordem,
                         imagem_url)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
                             $11,
                             COALESCE($12,
                                 (SELECT COALESCE(MAX(ordem), 0) + 1
                                  FROM services)),
                             $13)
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
                        dados.ordem ?? null,
                        dados.imagem_url ?? null
                    ]
                );

                await registrarAuditoria(pool, {
                    ator: req.cliente,
                    acao: 'servico_criado',
                    entidade: 'servico',
                    entidadeId: resultado.rows[0].id,
                    detalhes: {
                        preco_pequeno_centavos:
                            resultado.rows[0].preco_pequeno_centavos,
                        preco_medio_centavos:
                            resultado.rows[0].preco_medio_centavos,
                        preco_grande_centavos:
                            resultado.rows[0].preco_grande_centavos,
                        preco_fixo_centavos:
                            resultado.rows[0].preco_fixo_centavos
                    }
                });

                return res.status(201).json({
                    servico: resultado.rows[0]
                });

            } catch (erroBanco) {
                return responderErroBanco(res, erroBanco, 'cadastrar');
            }
        }
    );

    // EDITAR SERVIÇO (só o dono: nome, espécie, cobrança, preços,
    // descrição, duração, ordem, se está ativo e a foto — imagem_url
    // ausente mantém a foto, null explícito remove).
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

                const precosAlterados = {};
                for (const campo of CAMPOS_PRECO) {
                    if (dados[campo] !== undefined) {
                        precosAlterados[campo] = dados[campo];
                    }
                }

                await registrarAuditoria(pool, {
                    ator: req.cliente,
                    acao: dados.ativo === false
                        ? 'servico_desativado'
                        : 'servico_editado',
                    entidade: 'servico',
                    entidadeId: id,
                    detalhes: { campos, ...precosAlterados }
                });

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
