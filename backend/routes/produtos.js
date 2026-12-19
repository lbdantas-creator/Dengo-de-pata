// Rotas de produtos da loja.
//
// Regras definidas pela dona do negócio:
// - funcionário cadastra/edita produto e marca se tem ou não tem
//   (disponivel/estoque), mas NÃO altera preço nem publica: produto dele
//   nasce sem preço, aguardando o dono. Se um funcionário enviar
//   preco_centavos ou publicado, a resposta é 403 — nunca ignoramos em
//   silêncio, para ele saber que aquilo não foi aplicado;
// - preço só o dono altera, e publicar exige preço definido;
// - o visitante/cliente só vê produtos publicados com preço (inclusive os
//   indisponíveis, para a vitrine mostrar "esgotado"); a equipe logada vê
//   todos, inclusive os aguardando preço.
//
// Nesta fase a foto é um caminho/URL (imagem_url). O upload de arquivo
// entra depois, quando as imagens dos produtos forem enviadas.
//
// Peso e dimensões de envio (peso_g, altura_cm, largura_cm,
// comprimento_cm, migração 017) são opcionais no cadastro e
// necessários para cotar o frete nacional PAC/SEDEX: produto
// sem esses dados não cota (erro claro, sem chute). Funcionário
// edita esses dados como os demais dados do produto; preço e
// publicação continuam só da dona.
//
// Modelo da "Central do lojista" (protótipo da dona): cada linha de
// produto pode representar uma variação — por exemplo, a mesma ração em
// 1kg e em 3kg são duas linhas, cada uma com seu tamanho_volume e seu
// estoque. Agrupar variações sob um produto pai fica para uma fase
// futura; por ora marca + nome + tamanho_volume identificam a variação.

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
const { registrarAuditoria } = require('../utils/auditoria');

const COLUNAS_PRODUTO = `
    id, nome, marca, categoria, para, tamanho_volume, descricao,
    preco_centavos, imagem_url, disponivel, estoque, publicado,
    peso_g, altura_cm, largura_cm, comprimento_cm,
    created_at, updated_at
`;

// Para quem o produto é, como nas abas/filtros da Central do lojista.
const PUBLICOS_PRODUTO = ['caes', 'gatos', 'caes_e_gatos'];

// A imagem pode ser uma URL https:// válida (sem credenciais
// embutidas) ou um caminho do próprio site (ex.: "img/racao.jpg"
// ou "/img/racao.jpg", servido pelo mesmo https do site).
// http:// é recusado: imagem insegura numa página https é
// bloqueada pelo navegador e pode ser trocada no caminho.
// Qualquer outra coisa (javascript:, data:, //outro-site, etc.)
// também é rejeitada. Produto antigo com imagem http:// já
// gravada continua exibido; só não dá para gravar uma nova assim.
function imagemUrlValida(valor) {
    if (valor === null) {
        return true;
    }

    if (/^https:\/\//i.test(valor)) {
        try {
            const url = new URL(valor);
            return url.protocol === 'https:' && Boolean(url.hostname) &&
                !url.username && !url.password && !/\s/.test(valor);
        } catch {
            return false;
        }
    }

    return /^\/?[\w\-./]+$/.test(valor) &&
        !valor.includes('..') && !valor.startsWith('//');
}

// Valida os campos de um produto. "podePreco" indica se quem está chamando
// é o dono; para funcionário, a presença de preco_centavos/publicado já
// foi barrada antes com 403.
function validarProduto(corpo, { parcial = false } = {}) {
    const dados = {};

    if (!parcial || corpo.nome !== undefined) {
        const nome = textoObrigatorio(corpo.nome, 120);

        if (!nome) {
            return { erro: 'Informe o nome do produto.' };
        }

        dados.nome = nome;
    }

    if (!parcial || corpo.categoria !== undefined) {
        const categoria = textoObrigatorio(corpo.categoria, 60);

        if (!categoria) {
            return { erro: 'Informe a categoria do produto.' };
        }

        dados.categoria = categoria;
    }

    if (corpo.marca !== undefined) {
        const marca = textoOpcional(corpo.marca, 80);

        if (!marca.ok) {
            return { erro: 'A marca do produto é inválida.' };
        }

        dados.marca = marca.valor;
    }

    if (corpo.para !== undefined) {
        if (corpo.para !== null && corpo.para !== '' &&
            !PUBLICOS_PRODUTO.includes(corpo.para)) {
            return {
                erro: 'Informe para quem é o produto: ' +
                    PUBLICOS_PRODUTO.join(', ') + '.'
            };
        }

        dados.para = corpo.para || null;
    }

    if (corpo.tamanho_volume !== undefined) {
        const tamanho = textoOpcional(corpo.tamanho_volume, 40);

        if (!tamanho.ok) {
            return {
                erro: 'Informe o tamanho/volume como texto (ex.: 1kg, 500ml).'
            };
        }

        dados.tamanho_volume = tamanho.valor;
    }

    if (corpo.descricao !== undefined) {
        const descricao = textoOpcional(corpo.descricao, 1000);

        if (!descricao.ok) {
            return { erro: 'A descrição do produto é inválida.' };
        }

        dados.descricao = descricao.valor;
    }

    if (corpo.imagem_url !== undefined) {
        const imagem = textoOpcional(corpo.imagem_url, 500);

        if (!imagem.ok || !imagemUrlValida(imagem.valor)) {
            return {
                erro: 'Informe um caminho do site ou uma URL ' +
                    'https:// de imagem válida.'
            };
        }

        dados.imagem_url = imagem.valor;
    }

    if (corpo.estoque !== undefined) {
        if (!Number.isInteger(corpo.estoque) ||
            corpo.estoque < 0 || corpo.estoque > 100000) {
            return { erro: 'Informe um estoque válido (número inteiro).' };
        }

        dados.estoque = corpo.estoque;
    }

    if (corpo.disponivel !== undefined) {
        if (typeof corpo.disponivel !== 'boolean') {
            return { erro: 'Informe se o produto está disponível (true/false).' };
        }

        dados.disponivel = corpo.disponivel;
    }

    if (corpo.preco_centavos !== undefined) {
        const preco = corpo.preco_centavos;

        if (preco !== null &&
            (!Number.isInteger(preco) || preco < 0 || preco > 100000000)) {
            return {
                erro: 'Informe o preço em centavos (ex.: 8990 para R$ 89,90).'
            };
        }

        dados.preco_centavos = preco;
    }

    // Peso/dimensões de envio: opcionais, positivos e dentro
    // dos limites do pacote PAC/SEDEX. null limpa o dado.
    const medidas = [
        ['peso_g', 30000, 'gramas'],
        ['altura_cm', 105, 'centímetros'],
        ['largura_cm', 105, 'centímetros'],
        ['comprimento_cm', 105, 'centímetros']
    ];
    for (const [campo, maximo, unidade] of medidas) {
        if (corpo[campo] !== undefined) {
            const valor = corpo[campo];
            if (valor !== null &&
                (!Number.isInteger(valor) || valor <= 0 ||
                    valor > maximo)) {
                return {
                    erro: `Informe ${campo} como número inteiro ` +
                        `positivo em ${unidade} (até ${maximo}), ` +
                        'ou null.'
                };
            }
            dados[campo] = valor;
        }
    }

    if (corpo.publicado !== undefined) {
        if (typeof corpo.publicado !== 'boolean') {
            return { erro: 'Informe se o produto está publicado (true/false).' };
        }

        dados.publicado = corpo.publicado;
    }

    return { dados };
}

function criarRotasProdutos({ pool, exigirAutenticacao, autenticacaoOpcional }) {
    const router = express.Router();

    const limitarCriacao = rateLimit({
        windowMs: 60 * 60 * 1000,
        limit: 60,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: {
            mensagem: 'Muitos cadastros em pouco tempo. Aguarde um pouco.'
        }
    });

    // Funcionário não mexe em preço nem publicação. A checagem é pela
    // presença do campo, mesmo que venha nulo: ele precisa saber que
    // aquilo não é dele para alterar.
    function barrarPrecoDeFuncionario(req, res) {
        if (req.cliente.role !== 'funcionario') {
            return false;
        }

        const tentouPreco = Object.prototype.hasOwnProperty.call(
            req.body, 'preco_centavos'
        );
        const tentouPublicar = Object.prototype.hasOwnProperty.call(
            req.body, 'publicado'
        );

        if (tentouPreco || tentouPublicar) {
            res.status(403).json({
                mensagem: 'Preço e publicação são definidos pelo dono. ' +
                    'O produto fica aguardando a precificação.'
            });
            return true;
        }

        return false;
    }

    // LISTAR PRODUTOS
    // Visitante/cliente: só publicados com preço (inclui indisponível,
    // para mostrar esgotado). Equipe logada: todos.
    router.get('/', autenticacaoOpcional, async (req, res) => {
        const ehEquipe = req.cliente &&
            PAPEIS_EQUIPE.includes(req.cliente.role);

        try {
            const resultado = ehEquipe
                ? await pool.query(
                    `SELECT ${COLUNAS_PRODUTO}
                     FROM products
                     ORDER BY created_at DESC`
                )
                : await pool.query(
                    `SELECT ${COLUNAS_PRODUTO}
                     FROM products
                     WHERE publicado = TRUE
                       AND preco_centavos IS NOT NULL
                     ORDER BY nome ASC`
                );

            return res.status(200).json({ produtos: resultado.rows });

        } catch (erro) {
            console.error('Erro ao listar produtos:', erro.message);

            return res.status(500).json({
                mensagem: 'Não foi possível listar os produtos.'
            });
        }
    });

    // CADASTRAR PRODUTO (equipe)
    router.post(
        '/',
        verificarOrigem,
        exigirAutenticacao,
        exigirPapel(...PAPEIS_EQUIPE),
        limitarCriacao,
        async (req, res) => {
            if (!corpoValido(req.body)) {
                return res.status(400).json({
                    mensagem: 'Os dados enviados são inválidos.'
                });
            }

            if (barrarPrecoDeFuncionario(req, res)) {
                return;
            }

            const { dados, erro } = validarProduto(req.body);

            if (erro) {
                return res.status(400).json({ mensagem: erro });
            }

            const preco = dados.preco_centavos ?? null;
            const publicado = dados.publicado ?? false;

            if (publicado && preco === null) {
                return res.status(400).json({
                    mensagem: 'Defina o preço antes de publicar o produto.'
                });
            }

            const estoque = dados.estoque ?? 0;
            // Sem informação explícita, "tem" quando há estoque.
            const disponivel = dados.disponivel ?? estoque > 0;

            try {
                const resultado = await pool.query(
                    `INSERT INTO products
                        (nome, marca, categoria, para, tamanho_volume,
                         descricao, preco_centavos, imagem_url, disponivel,
                         estoque, publicado, peso_g, altura_cm,
                         largura_cm, comprimento_cm)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
                             $11, $12, $13, $14, $15)
                     RETURNING ${COLUNAS_PRODUTO}`,
                    [
                        dados.nome,
                        dados.marca ?? null,
                        dados.categoria,
                        dados.para ?? null,
                        dados.tamanho_volume ?? null,
                        dados.descricao ?? null,
                        preco,
                        dados.imagem_url ?? null,
                        disponivel,
                        estoque,
                        publicado,
                        dados.peso_g ?? null,
                        dados.altura_cm ?? null,
                        dados.largura_cm ?? null,
                        dados.comprimento_cm ?? null
                    ]
                );

                await registrarAuditoria(pool, {
                    ator: req.cliente,
                    acao: 'produto_criado',
                    entidade: 'produto',
                    entidadeId: resultado.rows[0].id,
                    detalhes: {
                        preco_centavos: preco,
                        publicado
                    }
                });

                return res.status(201).json({
                    mensagem: preco === null
                        ? 'Produto cadastrado, aguardando o dono definir ' +
                            'o preço.'
                        : 'Produto cadastrado com sucesso!',
                    produto: resultado.rows[0]
                });

            } catch (erroBanco) {
                console.error('Erro ao cadastrar produto:', erroBanco.message);

                return res.status(500).json({
                    mensagem: 'Não foi possível cadastrar o produto.'
                });
            }
        }
    );

    // EDITAR PRODUTO (equipe; preço/publicação só o dono)
    router.patch(
        '/:id',
        verificarOrigem,
        exigirAutenticacao,
        exigirPapel(...PAPEIS_EQUIPE),
        async (req, res) => {
            const id = idValido(req.params.id);

            if (!id) {
                return res.status(404).json({
                    mensagem: 'Produto não encontrado.'
                });
            }

            if (!corpoValido(req.body)) {
                return res.status(400).json({
                    mensagem: 'Os dados enviados são inválidos.'
                });
            }

            if (barrarPrecoDeFuncionario(req, res)) {
                return;
            }

            const { dados, erro } = validarProduto(
                req.body, { parcial: true }
            );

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
                const atual = await pool.query(
                    `SELECT ${COLUNAS_PRODUTO} FROM products WHERE id = $1`,
                    [id]
                );

                if (atual.rows.length === 0) {
                    return res.status(404).json({
                        mensagem: 'Produto não encontrado.'
                    });
                }

                // Publicar exige preço: vale o preço novo, se veio, ou o
                // que já estava cadastrado.
                const precoFinal = dados.preco_centavos !== undefined
                    ? dados.preco_centavos
                    : atual.rows[0].preco_centavos;
                const publicadoFinal = dados.publicado !== undefined
                    ? dados.publicado
                    : atual.rows[0].publicado;

                if (publicadoFinal && precoFinal === null) {
                    return res.status(400).json({
                        mensagem: 'Defina o preço antes de publicar ' +
                            'o produto.'
                    });
                }

                const atribuicoes = campos
                    .map((campo, indice) => `${campo} = $${indice + 2}`)
                    .join(', ');

                const resultado = await pool.query(
                    `UPDATE products
                     SET ${atribuicoes}, updated_at = NOW()
                     WHERE id = $1
                     RETURNING ${COLUNAS_PRODUTO}`,
                    [id, ...campos.map(campo => dados[campo])]
                );

                await registrarAuditoria(pool, {
                    ator: req.cliente,
                    acao: 'produto_editado',
                    entidade: 'produto',
                    entidadeId: id,
                    detalhes: {
                        campos,
                        ...(dados.preco_centavos !== undefined
                            ? {
                                preco_centavos_de:
                                    atual.rows[0].preco_centavos,
                                preco_centavos_para:
                                    dados.preco_centavos
                            }
                            : {}),
                        ...(dados.publicado !== undefined
                            ? { publicado: dados.publicado }
                            : {})
                    }
                });

                return res.status(200).json({
                    mensagem: 'Produto atualizado com sucesso!',
                    produto: resultado.rows[0]
                });

            } catch (erroBanco) {
                console.error('Erro ao editar produto:', erroBanco.message);

                return res.status(500).json({
                    mensagem: 'Não foi possível atualizar o produto.'
                });
            }
        }
    );

    return router;
}

module.exports = {
    criarRotasProdutos,
    PUBLICOS_PRODUTO
};
