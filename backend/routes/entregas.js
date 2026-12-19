// Rotas de entregas e retirada da loja.
//
// - Públicas: simular o frete por quilômetro (base + valor por km a
//   partir do Shopping Barra, só CEPs de Salvador), ler a
//   configuração da loja (retirada, WhatsApp e a regra do frete) e
//   cotar o envio nacional Correios PAC/SEDEX (POST
//   /correios/cotacao, provedor Frenet principal ou Correios
//   direto futuro; sem integração conectada, indisponível
//   honesto, sem preço inventado — utils/correios.js).
// - Equipe: consultar a configuração completa, as áreas legadas e
//   a configuração do frete nacional (sem segredo).
// - Só a dona: alterar base/valor por km/coordenadas, retirada,
//   WhatsApp, a configuração do frete nacional (ativar, CEP de
//   origem, dias de preparo, taxa de embalagem, provedor) e
//   cadastrar/editar/apagar áreas legadas. Frete é preço, e preço
//   só a dona altera — funcionário tentando editar recebe 403.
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
const {
    PROVEDORES_FRETE_NACIONAL,
    obterConfigCorreios,
    salvarConfigCorreios,
    statusIntegracaoFrete,
    cotarFreteNacional
} = require('../utils/correios');

const { MENSAGENS_CEP, consultarCep } = require('../utils/cep');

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
function criarRotasEntregas({
    pool, buscarJson, cotarFrete,
    correiosEnv = process.env,
    correiosFetch = globalThis.fetch
}) {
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

    // SIMULAR FRETE LOCAL POR CEP (público): entrega por km só
    // em Salvador/BA, confirmado pelo endereço real do CEP —
    // fora de Salvador, o erro específico oferece o envio
    // nacional pelos Correios. Erros: { erro, codigo } com
    // cep_formato (400), cep_nao_encontrado (404),
    // cep_fora_salvador (200, atende: false),
    // cep_consulta_indisponivel/cep_rota_indisponivel (503).
    router.post(
        '/cotar',
        verificarOrigem,
        limitarCotacao,
        async (req, res) => {
            const cepBruto = corpoValido(req.body)
                ? req.body.cep
                : null;

            try {
                const configuracao = await obterConfiguracaoLoja(pool);
                const cotacao = await cotar(
                    cepBruto, configuracao.frete
                );

                if (!cotacao.atende) {
                    const status =
                        cotacao.codigo === 'cep_formato'
                            ? 400
                            : cotacao.codigo ===
                                'cep_nao_encontrado'
                                ? 404
                                : cotacao.codigo ===
                                    'cep_fora_salvador'
                                    ? 200
                                    : 503;
                    return res.status(status).json({
                        atende: false,
                        erro: cotacao.mensagem,
                        mensagem: cotacao.mensagem,
                        codigo: cotacao.codigo,
                        endereco: cotacao.endereco || null
                    });
                }

                return res.status(200).json({
                    atende: true,
                    frete_centavos: cotacao.frete_centavos,
                    prazo_min: cotacao.prazo_min,
                    distancia_km: cotacao.distancia_km,
                    frete: cotacao.frete,
                    origem: cotacao.origem,
                    endereco: cotacao.endereco
                });

            } catch (erro) {
                console.error('Erro ao cotar entrega:', erro.message);

                return res.status(503).json({
                    atende: false,
                    erro: MENSAGENS_CEP.cep_consulta_indisponivel,
                    mensagem:
                        MENSAGENS_CEP.cep_consulta_indisponivel,
                    codigo: 'cep_consulta_indisponivel'
                });
            }
        }
    );

    // COTAR ENVIO NACIONAL Correios PAC/SEDEX (público, para a
    // sacola): { cep_destino, itens: [{ produto_id, quantidade }] }.
    // O preço vem do provedor configurado (Frenet principal),
    // calculado no servidor a partir do peso/dimensões do
    // banco — preço do navegador é ignorado. Sem integração
    // conectada, 503 honesto com o motivo, sem preço inventado.
    router.post(
        '/correios/cotacao',
        verificarOrigem,
        limitarCotacao,
        async (req, res) => {
            if (!corpoValido(req.body) ||
                !Array.isArray(req.body.itens) ||
                req.body.itens.length === 0 ||
                req.body.itens.length > 50) {
                return res.status(400).json({
                    erro: 'Informe o CEP de destino e os itens ' +
                        'da sacola para cotar.',
                    mensagem: 'Informe o CEP de destino e os ' +
                        'itens da sacola para cotar.',
                    integracao_configurada: false
                });
            }

            const itens = [];
            for (const item of req.body.itens) {
                const produtoId = corpoValido(item)
                    ? idValido(item.produto_id)
                    : null;
                const quantidade = corpoValido(item)
                    ? item.quantidade
                    : null;
                if (!produtoId ||
                    !Number.isInteger(quantidade) ||
                    quantidade < 1 || quantidade > 99) {
                    return res.status(400).json({
                        erro: 'Cada item precisa de produto_id ' +
                            'e quantidade de 1 a 99.',
                        mensagem: 'Cada item precisa de ' +
                            'produto_id e quantidade de 1 a 99.',
                        integracao_configurada: false
                    });
                }
                itens.push({
                    produto_id: produtoId,
                    quantidade
                });
            }

            try {
                const resultado = await cotarFreteNacional({
                    pool,
                    env: correiosEnv,
                    fetchImpl: correiosFetch,
                    cepDestinoBruto: req.body.cep_destino ??
                        req.body.cep,
                    itens
                });

                if (!resultado.ok) {
                    return res.status(resultado.statusHttp).json({
                        erro: resultado.motivo,
                        mensagem: resultado.motivo,
                        motivo: resultado.motivo,
                        codigo: resultado.erro,
                        integracao_configurada:
                            resultado.integracao_configurada,
                        status_integracao:
                            resultado.status_integracao || null,
                        provedor_frete_nacional:
                            resultado.provedor_frete_nacional ||
                            null
                    });
                }

                return res.status(200).json({
                    integracao_configurada: true,
                    provedor_frete_nacional:
                        resultado.opcoes[0].provedor,
                    cep_origem: resultado.cep_origem,
                    cep_destino: resultado.cep_destino,
                    pacote: resultado.pacote,
                    opcoes: resultado.opcoes
                });

            } catch (erro) {
                console.error(
                    'Erro ao cotar envio nacional:', erro.message
                );
                return res.status(500).json({
                    erro: 'Não foi possível cotar o envio ' +
                        'nacional agora.',
                    mensagem: 'Não foi possível cotar o envio ' +
                        'nacional agora.',
                    integracao_configurada: false
                });
            }
        }
    );

    return router;
}

// Rotas da equipe, montadas em /api/admin/entregas.
function criarRotasAdminEntregas({
    pool, exigirAutenticacao, buscarJson,
    correiosEnv = process.env
}) {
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


    // CONFIGURAÇÃO DO FRETE NACIONAL (equipe lê, só a dona
    // altera): ativar/desativar, CEP de origem, dias de
    // preparo, taxa de embalagem e provedor (frenet principal;
    // correios_direto é a alternativa futura com contrato
    // próprio). A resposta traz o estado da integração sem
    // expor segredo nenhum (token/credenciais vivem só no
    // ambiente do servidor).
    function responderConfigCorreios(res, config) {
        const status = statusIntegracaoFrete(config, correiosEnv);
        return res.status(200).json({
            ativo: config.ativo,
            cep_origem: config.cep_origem,
            dias_preparo: config.dias_preparo,
            taxa_embalagem_centavos:
                config.taxa_embalagem_centavos,
            provedor_frete_nacional:
                status.provedor_frete_nacional,
            integracao_configurada: status.integracao_configurada,
            status_integracao: status.status_integracao,
            motivo: status.motivo
        });
    }

    router.get('/correios', somenteEquipe, async (req, res) => {
        try {
            return responderConfigCorreios(
                res, await obterConfigCorreios(pool)
            );
        } catch (erro) {
            console.error(
                'Erro ao ler configuração do frete nacional:',
                erro.message
            );
            return res.status(500).json({
                mensagem: 'Não foi possível ler a configuração ' +
                    'do envio nacional.'
            });
        }
    });

    router.put(
        '/correios',
        verificarOrigem,
        somenteDono,
        async (req, res) => {
            if (!corpoValido(req.body)) {
                return res.status(400).json({
                    mensagem: 'Os dados enviados são inválidos.'
                });
            }

            try {
                const atual = await obterConfigCorreios(pool);
                const nova = { ...atual };
                const campos = [];

                if (req.body.ativo !== undefined) {
                    if (typeof req.body.ativo !== 'boolean') {
                        return res.status(400).json({
                            mensagem: 'Informe se o envio ' +
                                'nacional fica ativo (true/false).'
                        });
                    }
                    nova.ativo = req.body.ativo;
                    campos.push('ativo');
                }

                if (req.body.cep_origem !== undefined) {
                    if (req.body.cep_origem === null ||
                        req.body.cep_origem === '') {
                        nova.cep_origem = null;
                    } else {
                        const cep = cepValido(req.body.cep_origem);
                        if (!cep) {
                            return res.status(400).json({
                                mensagem: 'Informe um CEP de ' +
                                    'origem completo, com 8 ' +
                                    'dígitos, ou null para limpar.',
                                erro: MENSAGENS_CEP.cep_formato,
                                codigo: 'cep_formato'
                            });
                        }
                        // Existência conferida na fonte real;
                        // consulta fora do ar não trava a
                        // configuração da dona.
                        const consulta = await consultarCep(cep, {
                            buscarJson
                        });
                        if (!consulta.ok &&
                            consulta.codigo ===
                                'cep_nao_encontrado') {
                            return res.status(422).json({
                                mensagem: consulta.erro,
                                erro: consulta.erro,
                                codigo: consulta.codigo
                            });
                        }
                        nova.cep_origem = cep;
                    }
                    campos.push('cep_origem');
                }

                if (req.body.dias_preparo !== undefined) {
                    const dias = req.body.dias_preparo;
                    if (!Number.isInteger(dias) || dias < 0 ||
                        dias > 30) {
                        return res.status(400).json({
                            mensagem: 'Informe os dias de preparo ' +
                                'como inteiro de 0 a 30.'
                        });
                    }
                    nova.dias_preparo = dias;
                    campos.push('dias_preparo');
                }

                if (req.body.taxa_embalagem_centavos !== undefined) {
                    const taxa = req.body.taxa_embalagem_centavos;
                    if (!Number.isInteger(taxa) || taxa < 0 ||
                        taxa > 100000) {
                        return res.status(400).json({
                            mensagem: 'Informe a taxa de ' +
                                'embalagem em centavos, inteiro ' +
                                'de 0 a 100000.'
                        });
                    }
                    nova.taxa_embalagem_centavos = taxa;
                    campos.push('taxa_embalagem_centavos');
                }

                const provedorBruto =
                    req.body.provedor_frete_nacional;
                if (provedorBruto !== undefined) {
                    const provedor = provedorBruto ===
                        'intermediador'
                        ? 'frenet'
                        : provedorBruto;
                    if (!PROVEDORES_FRETE_NACIONAL
                        .includes(provedor)) {
                        return res.status(400).json({
                            mensagem: 'Informe o provedor do ' +
                                'frete nacional: frenet ou ' +
                                'correios_direto.'
                        });
                    }
                    nova.provedor_frete_nacional = provedor;
                    campos.push('provedor_frete_nacional');
                }

                if (campos.length === 0) {
                    return res.status(400).json({
                        mensagem: 'Nenhum campo para atualizar.'
                    });
                }

                await salvarConfigCorreios(pool, nova);

                await registrarAuditoria(pool, {
                    ator: req.cliente,
                    acao: 'frete_nacional_config_alterada',
                    entidade: 'configuracao_loja',
                    entidadeId: 1,
                    detalhes: { campos }
                });

                return responderConfigCorreios(res, nova);

            } catch (erro) {
                console.error(
                    'Erro ao salvar configuração do frete ' +
                    'nacional:', erro.message
                );
                return res.status(500).json({
                    mensagem: 'Não foi possível salvar a ' +
                        'configuração do envio nacional.'
                });
            }
        }
    );

    return router;
}

module.exports = {
    criarRotasEntregas,
    criarRotasAdminEntregas,
};
