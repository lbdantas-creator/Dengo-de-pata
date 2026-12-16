// Rotas de entregas e retirada da loja.
//
// - Públicas: simular o frete por quilômetro (base + valor por km a
//   partir do Shopping Barra, só CEPs de Salvador) e ler a
//   configuração da loja (retirada, WhatsApp e a regra do frete).
// - Equipe: consultar a configuração completa e as áreas legadas.
// - Só o dono: alterar base/valor por km/coordenadas, retirada e
//   WhatsApp, e cadastrar/editar/apagar áreas legadas. Frete é preço,
//   e preço só o dono altera — funcionário tentando editar recebe 403.
//
// As áreas de entrega por prefixo de CEP (delivery_zones) são legado:
// continuam consultáveis, mas a cotação e o pedido não as usam mais.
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
    obterConfiguracaoLoja,
    salvarConfiguracaoLoja,
    whatsappLojaValido
} = require('../utils/entrega');
const { criarCotadorFrete } = require('../utils/frete-km');
const { registrarAuditoria } = require('../utils/auditoria');

const MENSAGEM_FORA_DA_AREA =
    'Ainda não entregamos neste CEP. Entregamos em Salvador ' +
    '(CEPs de 40000 a 42599); você pode retirar na loja ou falar ' +
    'com a gente pelo WhatsApp.';
const MENSAGEM_COTACAO_INDISPONIVEL =
    'Não foi possível calcular o frete agora. Confira o CEP e ' +
    'tente de novo; se continuar, fale com a loja pelo WhatsApp ' +
    'para confirmar a entrega.';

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

// Rotas públicas, montadas em /api/entregas. buscarJson é injetável
// para os testes mockarem BrasilAPI/OSRM; cotarFrete permite ao app
// compartilhar um único cotador (e o cache dele) com os pedidos.
function criarRotasEntregas({ pool, buscarJson, cotarFrete }) {
    const router = express.Router();
    const cotar = cotarFrete || criarCotadorFrete({ buscarJson });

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

    // CONFIGURAÇÃO DA LOJA: retirada, WhatsApp e a regra do frete
    // (base e valor por km), para o site mostrar as opções de
    // recebimento, a regra de entrega e montar o link wa.me.
    router.get('/config', async (req, res) => {
        try {
            const configuracao = await obterConfiguracaoLoja(pool);

            return res.status(200).json({
                retirada: configuracao.retirada,
                whatsapp_loja: configuracao.whatsapp_loja,
                frete: {
                    base_centavos: configuracao.frete.base_centavos,
                    por_km_centavos: configuracao.frete.por_km_centavos
                }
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
                const configuracao = await obterConfiguracaoLoja(pool);
                const cotacao = await cotar(cep, configuracao.frete);

                if (!cotacao.atende && cotacao.erro) {
                    // BrasilAPI/OSRM fora do ar ou CEP sem coordenadas:
                    // nunca inventamos um frete.
                    return res.status(503).json({
                        atende: false,
                        mensagem: MENSAGEM_COTACAO_INDISPONIVEL
                    });
                }

                if (!cotacao.atende) {
                    return res.status(200).json({
                        atende: false,
                        mensagem: MENSAGEM_FORA_DA_AREA
                    });
                }

                return res.status(200).json({
                    atende: true,
                    frete_centavos: cotacao.frete_centavos,
                    prazo_min: cotacao.prazo_min,
                    distancia_km: cotacao.distancia_km,
                    frete: cotacao.frete,
                    origem: cotacao.origem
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

    // LISTAR ÁREAS LEGADAS (equipe consulta; só o dono edita).
    // Não entram mais na cotação nem no pedido (frete por km).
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

    // CADASTRAR ÁREA LEGADA (só dono)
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

                await registrarAuditoria(pool, {
                    ator: req.cliente,
                    acao: 'area_entrega_criada',
                    entidade: 'area_entrega',
                    entidadeId: resultado.rows[0].id,
                    detalhes: {
                        frete_centavos:
                            resultado.rows[0].frete_centavos
                    }
                });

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

    // EDITAR ÁREA LEGADA (só dono)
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

                await registrarAuditoria(pool, {
                    ator: req.cliente,
                    acao: 'area_entrega_editada',
                    entidade: 'area_entrega',
                    entidadeId: id,
                    detalhes: {
                        campos,
                        ...(dados.frete_centavos !== undefined
                            ? {
                                frete_centavos:
                                    dados.frete_centavos
                            }
                            : {})
                    }
                });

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

    // APAGAR ÁREA LEGADA (só dono). Pedidos antigos guardam o frete
    // cobrado, então apagar a área não altera o histórico.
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

                await registrarAuditoria(pool, {
                    ator: req.cliente,
                    acao: 'area_entrega_apagada',
                    entidade: 'area_entrega',
                    entidadeId: id,
                    detalhes: {}
                });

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

    // CONFIGURAÇÃO COMPLETA DA LOJA (equipe consulta): retirada,
    // WhatsApp e frete por quilômetro com as coordenadas da loja.
    router.get('/config', somenteEquipe, async (req, res) => {
        try {
            const configuracao = await obterConfiguracaoLoja(pool);

            return res.status(200).json({
                retirada: configuracao.retirada,
                whatsapp_loja: configuracao.whatsapp_loja,
                frete: configuracao.frete
            });

        } catch (erro) {
            console.error(
                'Erro ao ler configuração da loja:', erro.message
            );

            return res.status(500).json({
                mensagem: 'Não foi possível ler a configuração da loja.'
            });
        }
    });

    // ALTERAR A CONFIGURAÇÃO DA LOJA (só dono; frete é preço).
    // Aceita parcial, pelo menos um campo:
    // { ativa, orientacao, whatsapp_loja, frete_base_centavos,
    //   frete_por_km_centavos, loja_latitude, loja_longitude }.
    // PATCH /retirada é o endereço antigo e delega para cá.
    async function alterarConfiguracao(req, res) {
        if (!corpoValido(req.body)) {
            return res.status(400).json({
                mensagem: 'Os dados enviados são inválidos.'
            });
        }

        const atual = await obterConfiguracaoLoja(pool).catch(() => null);

        if (!atual) {
            return res.status(500).json({
                mensagem: 'Não foi possível ler a configuração da loja.'
            });
        }

        const nova = {
            retirada: { ...atual.retirada },
            whatsapp_loja: atual.whatsapp_loja,
            frete: { ...atual.frete }
        };
        let alterou = false;

        if (req.body.ativa !== undefined) {
            if (typeof req.body.ativa !== 'boolean') {
                return res.status(400).json({
                    mensagem: 'Informe se a retirada está ativa ' +
                        '(true/false).'
                });
            }

            nova.retirada.ativa = req.body.ativa;
            alterou = true;
        }

        if (req.body.orientacao !== undefined) {
            const texto = textoOpcional(req.body.orientacao, 500);

            if (!texto.ok) {
                return res.status(400).json({
                    mensagem: 'A orientação de retirada é inválida.'
                });
            }

            nova.retirada.orientacao = texto.valor;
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

            nova.whatsapp_loja = whatsapp;
            alterou = true;
        }

        for (const [campo, destino] of [
            ['frete_base_centavos', 'base_centavos'],
            ['frete_por_km_centavos', 'por_km_centavos']
        ]) {
            if (req.body[campo] !== undefined) {
                const valor = req.body[campo];

                if (!Number.isInteger(valor) ||
                    valor < 0 || valor > 100000) {
                    return res.status(400).json({
                        mensagem: `Informe ${campo} em centavos, ` +
                            'inteiro de 0 a 100000 (ex.: 800 para ' +
                            'R$ 8,00).'
                    });
                }

                nova.frete[destino] = valor;
                alterou = true;
            }
        }

        for (const [campo, min, max] of [
            ['loja_latitude', -90, 90],
            ['loja_longitude', -180, 180]
        ]) {
            if (req.body[campo] !== undefined) {
                const valor = req.body[campo];

                if (typeof valor !== 'number' ||
                    !Number.isFinite(valor) ||
                    valor < min || valor > max) {
                    return res.status(400).json({
                        mensagem: `Informe ${campo} como número ` +
                            `entre ${min} e ${max}.`
                    });
                }

                nova.frete[campo] = valor;
                alterou = true;
            }
        }

        if (!alterou) {
            return res.status(400).json({
                mensagem: 'Nenhum campo para atualizar.'
            });
        }

        try {
            await salvarConfiguracaoLoja(pool, nova);

            // Frete é preço: a mudança fica na trilha, com os
            // valores de antes e depois (sem dado pessoal).
            await registrarAuditoria(pool, {
                ator: req.cliente,
                acao: 'configuracao_loja_alterada',
                entidade: 'configuracao_loja',
                entidadeId: 1,
                detalhes: {
                    frete_base_centavos_de:
                        atual.frete.base_centavos,
                    frete_base_centavos_para:
                        nova.frete.base_centavos,
                    frete_por_km_centavos_de:
                        atual.frete.por_km_centavos,
                    frete_por_km_centavos_para:
                        nova.frete.por_km_centavos,
                    retirada_ativa: nova.retirada.ativa
                }
            });

            return res.status(200).json({
                mensagem: 'Configuração da loja atualizada!',
                retirada: nova.retirada,
                whatsapp_loja: nova.whatsapp_loja,
                frete: nova.frete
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

    router.patch(
        '/config',
        verificarOrigem,
        somenteDono,
        alterarConfiguracao
    );

    // Endereço antigo da configuração (retirada/WhatsApp), mantido
    // para o front atual; delega para o mesmo tratador de /config.
    router.patch(
        '/retirada',
        verificarOrigem,
        somenteDono,
        alterarConfiguracao
    );

    return router;
}

module.exports = {
    criarRotasEntregas,
    criarRotasAdminEntregas,
    MENSAGEM_FORA_DA_AREA,
    MENSAGEM_COTACAO_INDISPONIVEL
};
