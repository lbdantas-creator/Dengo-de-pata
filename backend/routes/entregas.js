// Rotas de entregas e retirada da loja.
//
// - Públicas: simular o frete por CEP e ler a configuração da loja
//   (retirada ativa/orientação e WhatsApp da loja).
// - Equipe: consultar as áreas de entrega e simular.
// - Só o dono: cadastrar/editar/apagar áreas, mudar frete/prazo e
//   alterar a retirada/WhatsApp. Frete é preço, e preço só o dono
//   altera — funcionário tentando editar recebe 403.
//
// O WhatsApp da loja é o número que recebe os pedidos. Nesta fase o
// envio é um link wa.me aberto pelo cliente depois de enviar o pedido,
// com o resumo da compra: não há API oficial do WhatsApp nem envio
// automático pelo servidor.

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
const {
    cepValido,
    prefixoCepValido,
    buscarAreaEntrega,
    obterConfiguracaoLoja,
    whatsappLojaValido
} = require('../utils/entrega');

const COLUNAS_AREA = `
    id, nome, prefixo_cep, frete_centavos, prazo_min, ativo,
    created_at, updated_at
`;

// Valida os campos de uma área de entrega. Com parcial=true (edição),
// só valida o que veio.
function validarArea(corpo, { parcial = false } = {}) {
    const dados = {};

    if (!parcial || corpo.nome !== undefined) {
        const nome = textoObrigatorio(corpo.nome, 80);

        if (!nome) {
            return { erro: 'Informe o nome da área de entrega.' };
        }

        dados.nome = nome;
    }

    if (!parcial || corpo.prefixo_cep !== undefined) {
        const prefixo = prefixoCepValido(corpo.prefixo_cep);

        if (!prefixo) {
            return {
                erro: 'Informe o prefixo do CEP com 1 a 8 dígitos ' +
                    '(ex.: 40210 ou 40).'
            };
        }

        dados.prefixo_cep = prefixo;
    }

    if (!parcial || corpo.frete_centavos !== undefined) {
        const frete = corpo.frete_centavos;

        if (!Number.isInteger(frete) || frete < 0 || frete > 1000000) {
            return {
                erro: 'Informe o frete em centavos (0 para entrega ' +
                    'grátis; ex.: 1200 para R$ 12,00).'
            };
        }

        dados.frete_centavos = frete;
    }

    if (!parcial || corpo.prazo_min !== undefined) {
        const prazo = corpo.prazo_min;

        if (!Number.isInteger(prazo) || prazo < 1 || prazo > 10080) {
            return {
                erro: 'Informe o prazo estimado em minutos ' +
                    '(de 1 a 10080).'
            };
        }

        dados.prazo_min = prazo;
    }

    if (corpo.ativo !== undefined) {
        if (typeof corpo.ativo !== 'boolean') {
            return { erro: 'Informe se a área está ativa (true/false).' };
        }

        dados.ativo = corpo.ativo;
    }

    return { dados };
}

// Rotas públicas, montadas em /api/entregas.
function criarRotasEntregas({ pool }) {
    const router = express.Router();

    const limitarCotacao = rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 60,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: {
            mensagem: 'Muitas simulações em pouco tempo. ' +
                'Aguarde um pouco.'
        }
    });

    // CONFIGURAÇÃO DA LOJA: retirada e WhatsApp, para o site mostrar
    // as opções de recebimento e montar o link wa.me do pedido.
    router.get('/config', async (req, res) => {
        try {
            const configuracao = await obterConfiguracaoLoja(pool);

            return res.status(200).json({
                retirada: configuracao.retirada,
                whatsapp_loja: configuracao.whatsapp_loja
            });

        } catch (erro) {
            console.error('Erro ao ler configuração da loja:', erro.message);

            return res.status(500).json({
                mensagem: 'Não foi possível ler a configuração da loja.'
            });
        }
    });

    // SIMULAR FRETE POR CEP (público)
    router.post(
        '/cotar',
        verificarOrigem,
        limitarCotacao,
        async (req, res) => {
            const cep = corpoValido(req.body) ? cepValido(req.body.cep) : null;

            if (!cep) {
                return res.status(400).json({
                    mensagem: 'Informe um CEP válido, com 8 dígitos.'
                });
            }

            try {
                const area = await buscarAreaEntrega(pool, cep);

                if (!area) {
                    return res.status(200).json({
                        atende: false,
                        mensagem: 'Ainda não entregamos neste CEP. ' +
                            'Você pode retirar na loja ou falar com a ' +
                            'gente pelo WhatsApp.'
                    });
                }

                return res.status(200).json({
                    atende: true,
                    area: {
                        id: area.id,
                        nome: area.nome
                    },
                    frete_centavos: area.frete_centavos,
                    prazo_min: area.prazo_min
                });

            } catch (erro) {
                console.error('Erro ao cotar entrega:', erro.message);

                return res.status(500).json({
                    mensagem: 'Não foi possível simular a entrega.'
                });
            }
        }
    );

    return router;
}

// Rotas da equipe, montadas em /api/admin/entregas.
function criarRotasAdminEntregas({ pool, exigirAutenticacao }) {
    const router = express.Router();

    router.use(exigirAutenticacao);
    const somenteEquipe = exigirPapel(...PAPEIS_EQUIPE);
    const somenteDono = exigirPapel('dono');

    // LISTAR ÁREAS (equipe consulta; só o dono edita)
    router.get('/areas', somenteEquipe, async (req, res) => {
        try {
            const resultado = await pool.query(
                `SELECT ${COLUNAS_AREA}
                 FROM delivery_zones
                 ORDER BY LENGTH(prefixo_cep) DESC, nome ASC`
            );

            return res.status(200).json({ areas: resultado.rows });

        } catch (erro) {
            console.error('Erro ao listar áreas:', erro.message);

            return res.status(500).json({
                mensagem: 'Não foi possível listar as áreas de entrega.'
            });
        }
    });

    // CADASTRAR ÁREA (só dono)
    router.post(
        '/areas',
        verificarOrigem,
        somenteDono,
        async (req, res) => {
            if (!corpoValido(req.body)) {
                return res.status(400).json({
                    mensagem: 'Os dados enviados são inválidos.'
                });
            }

            const { dados, erro } = validarArea(req.body);

            if (erro) {
                return res.status(400).json({ mensagem: erro });
            }

            try {
                const resultado = await pool.query(
                    `INSERT INTO delivery_zones
                        (nome, prefixo_cep, frete_centavos, prazo_min, ativo)
                     VALUES ($1, $2, $3, $4, $5)
                     RETURNING ${COLUNAS_AREA}`,
                    [
                        dados.nome,
                        dados.prefixo_cep,
                        dados.frete_centavos,
                        dados.prazo_min,
                        dados.ativo ?? true
                    ]
                );

                return res.status(201).json({
                    mensagem: 'Área de entrega cadastrada!',
                    area: resultado.rows[0]
                });

            } catch (erroBanco) {
                if (erroBanco.code === '23505') {
                    return res.status(409).json({
                        mensagem: 'Já existe uma área ativa com este ' +
                            'prefixo de CEP. Edite a área existente ou ' +
                            'desative-a antes.'
                    });
                }

                console.error('Erro ao cadastrar área:', erroBanco.message);

                return res.status(500).json({
                    mensagem: 'Não foi possível cadastrar a área.'
                });
            }
        }
    );

    // EDITAR ÁREA (só dono)
    router.patch(
        '/areas/:id',
        verificarOrigem,
        somenteDono,
        async (req, res) => {
            const id = idValido(req.params.id);

            if (!id) {
                return res.status(404).json({
                    mensagem: 'Área de entrega não encontrada.'
                });
            }

            if (!corpoValido(req.body)) {
                return res.status(400).json({
                    mensagem: 'Os dados enviados são inválidos.'
                });
            }

            const { dados, erro } = validarArea(req.body, { parcial: true });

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
                    `UPDATE delivery_zones
                     SET ${atribuicoes}, updated_at = NOW()
                     WHERE id = $1
                     RETURNING ${COLUNAS_AREA}`,
                    [id, ...campos.map(campo => dados[campo])]
                );

                if (resultado.rows.length === 0) {
                    return res.status(404).json({
                        mensagem: 'Área de entrega não encontrada.'
                    });
                }

                return res.status(200).json({
                    mensagem: 'Área de entrega atualizada!',
                    area: resultado.rows[0]
                });

            } catch (erroBanco) {
                if (erroBanco.code === '23505') {
                    return res.status(409).json({
                        mensagem: 'Já existe uma área ativa com este ' +
                            'prefixo de CEP.'
                    });
                }

                console.error('Erro ao editar área:', erroBanco.message);

                return res.status(500).json({
                    mensagem: 'Não foi possível atualizar a área.'
                });
            }
        }
    );

    // APAGAR ÁREA (só dono). Pedidos antigos guardam o frete cobrado,
    // então apagar a área não altera o histórico.
    router.delete(
        '/areas/:id',
        verificarOrigem,
        somenteDono,
        async (req, res) => {
            const id = idValido(req.params.id);

            if (!id) {
                return res.status(404).json({
                    mensagem: 'Área de entrega não encontrada.'
                });
            }

            try {
                const resultado = await pool.query(
                    `DELETE FROM delivery_zones
                     WHERE id = $1
                     RETURNING id`,
                    [id]
                );

                if (resultado.rows.length === 0) {
                    return res.status(404).json({
                        mensagem: 'Área de entrega não encontrada.'
                    });
                }

                return res.status(200).json({
                    mensagem: 'Área de entrega apagada.'
                });

            } catch (erro) {
                console.error('Erro ao apagar área:', erro.message);

                return res.status(500).json({
                    mensagem: 'Não foi possível apagar a área.'
                });
            }
        }
    );

    // CONFIGURAÇÃO DA LOJA: retirada e WhatsApp (só dono).
    // Aceita { ativa, orientacao, whatsapp_loja }, todos opcionais,
    // mas pelo menos um precisa vir.
    router.patch(
        '/retirada',
        verificarOrigem,
        somenteDono,
        async (req, res) => {
            if (!corpoValido(req.body)) {
                return res.status(400).json({
                    mensagem: 'Os dados enviados são inválidos.'
                });
            }

            const atual = await obterConfiguracaoLoja(pool).catch(() => null);

            if (!atual) {
                return res.status(500).json({
                    mensagem: 'Não foi possível ler a configuração ' +
                        'da loja.'
                });
            }

            let ativa = atual.retirada.ativa;
            let orientacao = atual.retirada.orientacao;
            let whatsappLoja = atual.whatsapp_loja;
            let alterou = false;

            if (req.body.ativa !== undefined) {
                if (typeof req.body.ativa !== 'boolean') {
                    return res.status(400).json({
                        mensagem: 'Informe se a retirada está ativa ' +
                            '(true/false).'
                    });
                }

                ativa = req.body.ativa;
                alterou = true;
            }

            if (req.body.orientacao !== undefined) {
                const texto = textoOpcional(req.body.orientacao, 500);

                if (!texto.ok) {
                    return res.status(400).json({
                        mensagem: 'A orientação de retirada é inválida.'
                    });
                }

                orientacao = texto.valor;
                alterou = true;
            }

            if (req.body.whatsapp_loja !== undefined) {
                const whatsapp = whatsappLojaValido(req.body.whatsapp_loja);

                if (!whatsapp) {
                    return res.status(400).json({
                        mensagem: 'Informe o WhatsApp da loja com DDI, ' +
                            'só dígitos (ex.: 5574981119595).'
                    });
                }

                whatsappLoja = whatsapp;
                alterou = true;
            }

            if (!alterou) {
                return res.status(400).json({
                    mensagem: 'Nenhum campo para atualizar.'
                });
            }

            try {
                await pool.query(
                    `INSERT INTO store_settings
                        (id, retirada_ativa, retirada_orientacao,
                         whatsapp_loja)
                     VALUES (1, $1, $2, $3)
                     ON CONFLICT (id) DO UPDATE SET
                        retirada_ativa = EXCLUDED.retirada_ativa,
                        retirada_orientacao = EXCLUDED.retirada_orientacao,
                        whatsapp_loja = EXCLUDED.whatsapp_loja,
                        updated_at = NOW()`,
                    [ativa, orientacao, whatsappLoja]
                );

                return res.status(200).json({
                    mensagem: 'Configuração da loja atualizada!',
                    retirada: { ativa, orientacao },
                    whatsapp_loja: whatsappLoja
                });

            } catch (erro) {
                console.error(
                    'Erro ao salvar configuração da loja:', erro.message
                );

                return res.status(500).json({
                    mensagem: 'Não foi possível salvar a configuração.'
                });
            }
        }
    );

    return router;
}

module.exports = {
    criarRotasEntregas,
    criarRotasAdminEntregas
};
