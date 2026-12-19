// Rotas de pedidos da loja.
//
// Fluxo (protótipo "Central do lojista"):
// - o cliente monta o pedido a partir de produtos publicados; o servidor
//   ignora qualquer preço enviado pelo navegador e calcula subtotal,
//   frete e total a partir do banco;
// - o pedido nasce "aguardando_confirmacao", SEM reservar estoque;
// - quando a equipe confirma, o estoque de cada item é baixado uma
//   única vez, em transação. Se faltar estoque de qualquer item, nada
//   é baixado e o pedido continua aguardando;
// - recusar não mexe no estoque. Cancelar um pedido já confirmado (ou
//   além) devolve o estoque, também uma única vez;
// - pontos do Clube: só a compra CONCLUÍDA soma no saldo
//   (1 ponto por R$ 1 do total, creditado na mesma transação da
//   conclusão — utils/pontos.js, migrações 013/014). Antes
//   disso (aguardando, confirmado, preparando, pronto, saiu
//   para entrega) os pontos ficam pendentes visíveis, sem
//   somar; recusar/cancelar antes de concluir não gera
//   movimento;
// - pagamento nesta fase é combinado: Pix após a loja confirmar ou
//   pagar na retirada. Não há cobrança online nem Pix automático;
// - envio nacional Correios PAC/SEDEX (migração 017, provedor
//   Frenet principal): o pedido aceita metodo_envio
//   correios_pac/correios_sedex com endereco_envio completo; o
//   servidor recalcula a cotação no fechamento (preço do
//   navegador é ignorado) e grava o snapshot do envio
//   (provedor, transportadora, serviço, frete, prazo/data,
//   CEPs, peso/dimensões). Sem integração conectada, o pedido
//   nacional não nasce com preço inventado. A equipe informa
//   o código de rastreio em PATCH /api/admin/pedidos/:id/rastreio
//   e o cliente lê no próprio pedido.
//
// Regra do "tem/não tem": o campo disponivel do produto é a escolha
// manual da equipe e NÃO é alterado pela baixa/devolução de estoque.
// Comprar exige disponivel = true E estoque suficiente; um produto com
// estoque zerado pela baixa continua disponivel = true no cadastro, mas
// não pode ser pedido até repor — assim a escolha manual nunca é
// apagada pelo sistema.

const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { verificarOrigem } = require('../middleware/origem');
const { exigirPapel, PAPEIS_EQUIPE } = require('../middleware/papel');
const {
    STATUS_COMPRA_PONTOS_PENDENTES,
    calcularPontosCompra,
    creditarPontosCompra,
    estornarPontosCompra
} = require('../utils/pontos');
const {
    textoObrigatorio,
    textoOpcional,
    UFS_VALIDAS,
    idValido,
    corpoValido
} = require('../utils/validacao');
const { cotarFreteNacional } = require('../utils/correios');
const { consultarCep } = require('../utils/cep');
const {
    cepValido,
    obterConfiguracaoLoja
} = require('../utils/entrega');
const { criarCotadorFrete } = require('../utils/frete-km');
const {
    notificacaoPedidoCriado,
    notificacaoPedidoStatus,
    notificarCliente,
    notificarClienteNaTransacao
} = require('../utils/notificacoes');
const {
    analisarPaginacao,
    analisarPeriodo,
    montarPaginacao
} = require('../utils/paginacao');
const {
    registrarAuditoriaNaTransacao
} = require('../utils/auditoria');

// Teto anti-abuso: pedidos aguardando confirmação por conta.
const MAX_PEDIDOS_PENDENTES = 5;

const STATUS_PEDIDO = [
    'aguardando_confirmacao',
    'confirmado',
    'preparando',
    'pronto_retirada',
    'saiu_entrega',
    'concluido',
    'recusado',
    'cancelado'
];

// Transições que a equipe pode fazer. Recusado, cancelado e concluído
// são finais. Pronto para retirada só faz sentido em pedido de retirada
// e saiu para entrega só em pedido de entrega (conferido na rota).
const TRANSICOES_PEDIDO = {
    aguardando_confirmacao: ['confirmado', 'recusado', 'cancelado'],
    confirmado: ['preparando', 'cancelado'],
    preparando: ['pronto_retirada', 'saiu_entrega', 'cancelado'],
    pronto_retirada: ['concluido', 'cancelado'],
    saiu_entrega: ['concluido', 'cancelado'],
    concluido: [],
    recusado: [],
    cancelado: []
};

const METODOS_ENVIO = [
    'retirada', 'entrega_local', 'correios_pac', 'correios_sedex'
];
const STATUS_ENVIO = [
    'aguardando_postagem', 'postado', 'em_transito',
    'saiu_para_entrega', 'entregue', 'devolvido', 'extraviado'
];
const PAGAMENTOS = ['pix_apos_confirmacao', 'pagar_na_retirada'];

const COLUNAS_PEDIDO = `
    id, customer_id, status, recebimento, pagamento,
    subtotal_centavos, frete_centavos, distancia_entrega_km,
    total_centavos,
    endereco_cep, endereco_rua, endereco_numero, endereco_complemento,
    endereco_bairro, endereco_cidade, observacoes, estoque_baixado,
    chave_idempotencia, metodo_envio, provedor_envio,
    transportadora, servico_envio, frete_prazo_dias_uteis,
    CAST(frete_data_prevista AS text) AS frete_data_prevista,
    cep_origem_envio, peso_envio_g, altura_envio_cm,
    largura_envio_cm, comprimento_envio_cm, codigo_rastreio,
    status_envio, endereco_destinatario, endereco_uf,
    endereco_referencia, created_at, updated_at
`;

const COLUNAS_ITEM = `
    id, order_id, product_id, nome, marca, tamanho_volume,
    preco_unitario_centavos, quantidade
`;

function estadoPontosPedido(linha) {
    if (calcularPontosCompra(linha.total_centavos) <= 0) {
        return 'sem_pontos';
    }
    if (linha.status === 'concluido') {
        return 'creditado';
    }
    if (STATUS_COMPRA_PONTOS_PENDENTES.includes(linha.status)) {
        return 'pendente';
    }
    return 'sem_pontos';
}

// Monta o pedido no formato da API, a partir da linha do banco e dos
// itens (snapshot do momento da compra).
function montarPedido(linha, itens) {
    return {
        id: linha.id,
        status: linha.status,
        recebimento: linha.recebimento,
        pagamento: linha.pagamento,
        subtotal_centavos: linha.subtotal_centavos,
        frete_centavos: linha.frete_centavos,
        // O pg devolve NUMERIC como string; a API expõe número (ou
        // null em retirada/pedido antigo).
        distancia_entrega_km:
            linha.distancia_entrega_km === null ||
            linha.distancia_entrega_km === undefined
                ? null
                : Number(linha.distancia_entrega_km),
        total_centavos: linha.total_centavos,
        // Pontos do Clube desta compra (1 por R$ 1 do total,
        // arredondando para baixo). pontos_estado diz onde eles
        // estão: "pendente" enquanto o pedido não conclui
        // (visível, sem somar no saldo), "creditado" com o
        // pedido concluído e "sem_pontos" em recusado/cancelado
        // ou total que não gera ponto. O saldo real vem de
        // GET /api/pontos.
        pontos_previstos: calcularPontosCompra(linha.total_centavos),
        pontos_estado: estadoPontosPedido(linha),
        metodo_envio: linha.metodo_envio ||
            (linha.recebimento === 'retirada'
                ? 'retirada'
                : 'entrega_local'),
        endereco: linha.recebimento === 'entrega'
            ? {
                destinatario: linha.endereco_destinatario ?? null,
                cep: linha.endereco_cep,
                rua: linha.endereco_rua,
                numero: linha.endereco_numero,
                complemento: linha.endereco_complemento,
                bairro: linha.endereco_bairro,
                cidade: linha.endereco_cidade,
                uf: linha.endereco_uf ?? null,
                referencia: linha.endereco_referencia ?? null
            }
            : null,
        // Snapshot do envio nacional (null fora dos Correios):
        // o que foi cotado no fechamento, sem recalcular depois.
        envio: linha.transportadora
            ? {
                provedor: linha.provedor_envio ?? null,
                transportadora: linha.transportadora,
                servico: linha.servico_envio,
                frete_centavos: linha.frete_centavos,
                prazo_dias_uteis: linha.frete_prazo_dias_uteis,
                data_prevista: linha.frete_data_prevista
                    ? String(linha.frete_data_prevista).slice(0, 10)
                    : null,
                cep_origem: linha.cep_origem_envio,
                cep_destino: linha.endereco_cep,
                peso_g: linha.peso_envio_g,
                dimensoes_cm: {
                    altura: linha.altura_envio_cm,
                    largura: linha.largura_envio_cm,
                    comprimento: linha.comprimento_envio_cm
                },
                codigo_rastreio: linha.codigo_rastreio ?? null,
                status_envio: linha.status_envio ?? null
            }
            : null,
        codigo_rastreio: linha.codigo_rastreio ?? null,
        status_envio: linha.status_envio ?? null,
        observacoes: linha.observacoes,
        chave_idempotencia: linha.chave_idempotencia ?? null,
        itens: itens.map(item => ({
            id: item.id,
            produto_id: item.product_id,
            nome: item.nome,
            marca: item.marca,
            tamanho_volume: item.tamanho_volume,
            preco_unitario_centavos: item.preco_unitario_centavos,
            quantidade: item.quantidade
        })),
        created_at: linha.created_at,
        updated_at: linha.updated_at
    };
}

// Busca os itens de vários pedidos de uma vez e agrupa por pedido.
async function buscarItens(pool, pedidosIds) {
    // O pg devolve bigint como string e idValido devolve número:
    // as chaves do Map são sempre String para os dois lados casarem.
    const porPedido = new Map(pedidosIds.map(id => [String(id), []]));

    if (pedidosIds.length === 0) {
        return porPedido;
    }

    const resultado = await pool.query(
        `SELECT ${COLUNAS_ITEM}
         FROM order_items
         WHERE order_id = ANY($1::bigint[])
         ORDER BY id ASC`,
        [pedidosIds]
    );

    for (const item of resultado.rows) {
        if (porPedido.has(String(item.order_id))) {
            porPedido.get(String(item.order_id)).push(item);
        }
    }

    return porPedido;
}

// Valida os itens do pedido e junta repetições do mesmo produto.
// Devolve { itens: [{produto_id, quantidade}] } ou { erro }.
function validarItens(itensBrutos) {
    if (!Array.isArray(itensBrutos) ||
        itensBrutos.length === 0 ||
        itensBrutos.length > 50) {
        return { erro: 'Informe de 1 a 50 itens no pedido.' };
    }

    const porProduto = new Map();

    for (const item of itensBrutos) {
        if (!corpoValido(item)) {
            return { erro: 'Um dos itens do pedido é inválido.' };
        }

        const produtoId = idValido(item.produto_id);
        const quantidade = item.quantidade;

        if (!produtoId ||
            !Number.isInteger(quantidade) ||
            quantidade < 1 || quantidade > 99) {
            return {
                erro: 'Cada item precisa de produto_id e quantidade ' +
                    'de 1 a 99.'
            };
        }

        const somada = (porProduto.get(produtoId) || 0) + quantidade;

        if (somada > 99) {
            return {
                erro: 'A quantidade de um mesmo produto não pode ' +
                    'passar de 99.'
            };
        }

        porProduto.set(produtoId, somada);
    }

    return {
        itens: [...porProduto.entries()].map(([produto_id, quantidade]) => ({
            produto_id,
            quantidade
        }))
    };
}

// Valida o endereço de entrega. Devolve { endereco } ou { erro }.
function validarEndereco(enderecoBruto) {
    if (!corpoValido(enderecoBruto)) {
        return { erro: 'Informe o endereço de entrega.' };
    }

    const cep = cepValido(enderecoBruto.cep);
    const rua = textoObrigatorio(enderecoBruto.rua, 120);
    const numeroBruto = typeof enderecoBruto.numero === 'number'
        ? String(enderecoBruto.numero)
        : enderecoBruto.numero;
    const numero = textoObrigatorio(numeroBruto, 20);
    const complemento = textoOpcional(enderecoBruto.complemento, 80);
    const bairro = textoObrigatorio(enderecoBruto.bairro, 80);
    const cidade = textoObrigatorio(enderecoBruto.cidade, 80);

    if (!cep || !rua || !numero || !complemento.ok || !bairro || !cidade) {
        return {
            erro: 'Confira o endereço: CEP com 8 dígitos, rua, número, ' +
                'bairro e cidade são obrigatórios.'
        };
    }

    return {
        endereco: {
            cep,
            rua,
            numero,
            complemento: complemento.valor,
            bairro,
            cidade
        }
    };
}

// Endereço de envio nacional: o de entrega mais destinatário,
// UF e referência (opcional). Devolve { endereco } ou { erro }.
function validarEnderecoEnvio(enderecoBruto) {
    const base = validarEndereco(enderecoBruto);
    if (base.erro) {
        return {
            erro: 'Confira o endereço de envio: destinatário, ' +
                'CEP com 8 dígitos, rua, número, bairro, cidade ' +
                'e UF são obrigatórios.'
        };
    }

    const destinatario = textoObrigatorio(
        enderecoBruto.destinatario, 100
    );
    const uf = typeof enderecoBruto.uf === 'string'
        ? enderecoBruto.uf.trim().toUpperCase()
        : '';
    const referencia = textoOpcional(enderecoBruto.referencia, 120);

    if (!destinatario || !UFS_VALIDAS.includes(uf) ||
        !referencia.ok) {
        return {
            erro: 'Confira o endereço de envio: destinatário, ' +
                'CEP com 8 dígitos, rua, número, bairro, cidade ' +
                'e UF são obrigatórios.'
        };
    }

    return {
        endereco: {
            ...base.endereco,
            destinatario,
            uf,
            referencia: referencia.valor
        }
    };
}

// Chave de idempotência do pedido: o front gera uma por tentativa
// de compra (UUID) e manda no cabeçalho Idempotency-Key ou no
// campo chave_idempotencia. Repetir o envio com a mesma chave
// (clique duplo, rede caiu e tentou de novo) devolve o pedido já
// criado em vez de criar outro. Sem chave, o comportamento é o de
// sempre. Devolve { chave } (null sem chave) ou { erro }.
function analisarChaveIdempotencia(req) {
    const cabecalho = req.get('Idempotency-Key');
    const corpo = req.body ? req.body.chave_idempotencia : undefined;
    const bruta = cabecalho !== undefined && cabecalho !== ''
        ? cabecalho
        : corpo;

    if (bruta === undefined || bruta === null || bruta === '') {
        return { chave: null };
    }

    if (typeof bruta !== 'string' ||
        !/^[A-Za-z0-9][A-Za-z0-9_-]{7,119}$/.test(bruta.trim())) {
        return {
            erro: 'A chave de idempotência deve ter de 8 a 120 ' +
                'caracteres (letras, números, hífen e sublinhado).'
        };
    }

    return { chave: bruta.trim() };
}

async function buscarPedidoPorChave(executor, clienteId, chave) {
    const resultado = await executor.query(
        `SELECT ${COLUNAS_PEDIDO}
         FROM orders
         WHERE customer_id = $1 AND chave_idempotencia = $2`,
        [clienteId, chave]
    );
    return resultado.rows[0] || null;
}

async function responderPedidoIdempotente(res, pool, pedido) {
    const itensPorPedido = await buscarItens(pool, [pedido.id]);
    return res.status(200).json({
        mensagem: 'Este pedido já tinha sido registrado.',
        idempotente: true,
        pedido: montarPedido(
            pedido, itensPorPedido.get(String(pedido.id))
        )
    });
}

// buscarJson é injetável para os testes mockarem BrasilAPI/OSRM;
// cotarFrete permite ao app compartilhar um único cotador (e o cache
// dele) com a cotação pública.
function criarRotasPedidos({
    pool, exigirAutenticacao, buscarJson, cotarFrete,
    correiosEnv = process.env,
    correiosFetch = globalThis.fetch
}) {
    const cotar = cotarFrete || criarCotadorFrete({ buscarJson });
    const router = express.Router();

    router.use(exigirAutenticacao);
    const somenteCliente = exigirPapel('cliente');

    const limitarCriacao = rateLimit({
        windowMs: 60 * 60 * 1000,
        limit: 20,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: {
            mensagem: 'Muitos pedidos em pouco tempo. Aguarde um pouco ' +
                'ou fale com a loja pelo WhatsApp.'
        }
    });

    // CRIAR PEDIDO (cliente)
    router.post(
        '/',
        verificarOrigem,
        somenteCliente,
        limitarCriacao,
        async (req, res) => {
            if (!corpoValido(req.body)) {
                return res.status(400).json({
                    mensagem: 'Os dados enviados são inválidos.'
                });
            }

            const { pagamento } = req.body;

            // Método de envio: retirada, entrega_local (por km,
            // só Salvador) ou correios_pac/correios_sedex (todo
            // o Brasil). Aceita metodo_envio/metodo e, por
            // compatibilidade, recebimento retirada/entrega ou
            // o próprio método dos Correios.
            const metodoBruto = req.body.metodo_envio ??
                req.body.metodo ?? req.body.recebimento;
            const metodoEnvio = metodoBruto === 'entrega'
                ? 'entrega_local'
                : metodoBruto;

            if (!METODOS_ENVIO.includes(metodoEnvio)) {
                return res.status(400).json({
                    mensagem: 'Informe o método de envio: ' +
                        'retirada, entrega_local, correios_pac ' +
                        'ou correios_sedex.'
                });
            }

            const recebimento = metodoEnvio === 'retirada'
                ? 'retirada'
                : 'entrega';
            const ehCorreios = metodoEnvio === 'correios_pac' ||
                metodoEnvio === 'correios_sedex';

            if (!PAGAMENTOS.includes(pagamento)) {
                return res.status(400).json({
                    mensagem: 'Informe o pagamento: ' +
                        'pix_apos_confirmacao ou pagar_na_retirada.'
                });
            }

            if (pagamento === 'pagar_na_retirada' &&
                recebimento !== 'retirada') {
                return res.status(400).json({
                    mensagem: 'Pagar na retirada só vale para pedido ' +
                        'de retirada. Para entrega, o pagamento é Pix ' +
                        'após a loja confirmar.'
                });
            }

            const observacoes = textoOpcional(req.body.observacoes, 500);

            if (!observacoes.ok) {
                return res.status(400).json({
                    mensagem: 'As observações são inválidas.'
                });
            }

            const validacaoItens = validarItens(req.body.itens);

            if (validacaoItens.erro) {
                return res.status(400).json({
                    mensagem: validacaoItens.erro
                });
            }

            const idempotencia = analisarChaveIdempotencia(req);

            if (idempotencia.erro) {
                return res.status(400).json({
                    mensagem: idempotencia.erro
                });
            }

            let endereco = null;

            if (ehCorreios) {
                const validacaoEndereco = validarEnderecoEnvio(
                    req.body.endereco_envio ?? req.body.endereco
                );

                if (validacaoEndereco.erro) {
                    return res.status(400).json({
                        mensagem: validacaoEndereco.erro,
                        erro: validacaoEndereco.erro,
                        codigo: 'endereco_envio_invalido'
                    });
                }

                endereco = validacaoEndereco.endereco;
            } else if (recebimento === 'entrega') {
                const validacaoEndereco = validarEndereco(req.body.endereco);

                if (validacaoEndereco.erro) {
                    return res.status(400).json({
                        mensagem: validacaoEndereco.erro
                    });
                }

                endereco = validacaoEndereco.endereco;
            }

            let client;
            let transacaoIniciada = false;

            try {
                // Idempotência: mesma chave, mesmo pedido. Vem
                // antes do teto e do frete para a repetição
                // responder o pedido original mesmo se o produto
                // tiver esgotado depois.
                if (idempotencia.chave) {
                    const existente = await buscarPedidoPorChave(
                        pool, req.cliente.id, idempotencia.chave
                    );
                    if (existente) {
                        return responderPedidoIdempotente(
                            res, pool, existente
                        );
                    }
                }

                // Teto de pedidos aguardando confirmação.
                const pendentes = await pool.query(
                    `SELECT COUNT(*)::int AS total FROM orders
                     WHERE customer_id = $1
                       AND status = 'aguardando_confirmacao'`,
                    [req.cliente.id]
                );

                if (Number(pendentes.rows[0].total) >=
                    MAX_PEDIDOS_PENDENTES) {
                    return res.status(409).json({
                        mensagem: `Você já tem ` +
                            `${MAX_PEDIDOS_PENDENTES} pedidos ` +
                            'aguardando confirmação, que é o ' +
                            'limite por conta. Aguarde a loja ' +
                            'confirmar ou cancele um deles.'
                    });
                }

                // Frete, sempre recalculado no servidor (preço
                // do navegador é ignorado): retirada grátis se
                // ativa; entrega local por km só em Salvador/BA
                // confirmado pelo CEP real; Correios PAC/SEDEX
                // recotado no provedor (Frenet) com snapshot.
                let freteCentavos = 0;
                let distanciaEntregaKm = null;
                let snapshotEnvio = null;
                const configuracao = await obterConfiguracaoLoja(pool);

                if (metodoEnvio === 'retirada') {
                    if (!configuracao.retirada.ativa) {
                        return res.status(409).json({
                            mensagem: 'A retirada na loja está ' +
                                'indisponível no momento. Escolha ' +
                                'entrega ou fale com a loja.'
                        });
                    }
                } else if (metodoEnvio === 'entrega_local') {
                    const cotacao = await cotar(
                        endereco.cep, configuracao.frete
                    );

                    if (!cotacao.atende) {
                        const status =
                            cotacao.codigo ===
                                'cep_nao_encontrado' ||
                            cotacao.codigo === 'cep_fora_salvador'
                                ? 422
                                : 503;
                        return res.status(status).json({
                            mensagem: cotacao.mensagem,
                            erro: cotacao.mensagem,
                            codigo: cotacao.codigo
                        });
                    }

                    freteCentavos = cotacao.frete_centavos;
                    distanciaEntregaKm = cotacao.distancia_km;
                } else {
                    // CEP de destino precisa existir (todo o
                    // Brasil). Consulta fora do ar não trava o
                    // pedido nacional: quem cota é o provedor,
                    // pelo CEP; CEP inexistente barra aqui.
                    const consultaCep = await consultarCep(
                        endereco.cep, { buscarJson }
                    );
                    if (!consultaCep.ok &&
                        consultaCep.codigo ===
                            'cep_nao_encontrado') {
                        return res.status(422).json({
                            mensagem: consultaCep.erro,
                            erro: consultaCep.erro,
                            codigo: consultaCep.codigo
                        });
                    }
                    if (consultaCep.ok &&
                        consultaCep.endereco.uf !== endereco.uf) {
                        return res.status(422).json({
                            mensagem: 'A UF do endereço não ' +
                                'confere com o CEP informado ' +
                                `(${consultaCep.endereco.cidade}/` +
                                `${consultaCep.endereco.uf}). ` +
                                'Confira o endereço de envio.',
                            erro: 'A UF do endereço não confere ' +
                                'com o CEP informado.',
                            codigo: 'cep_endereco_divergente'
                        });
                    }

                    const cotacao = await cotarFreteNacional({
                        pool,
                        env: correiosEnv,
                        fetchImpl: correiosFetch,
                        cepDestinoBruto: endereco.cep,
                        itens: validacaoItens.itens
                    });

                    if (!cotacao.ok) {
                        return res.status(cotacao.statusHttp).json({
                            mensagem: cotacao.motivo,
                            erro: cotacao.motivo,
                            codigo: cotacao.erro,
                            integracao_configurada:
                                cotacao.integracao_configurada,
                            status_integracao:
                                cotacao.status_integracao || null
                        });
                    }

                    const opcao = cotacao.opcoes.find(
                        item => item.metodo === metodoEnvio
                    );
                    if (!opcao) {
                        return res.status(503).json({
                            mensagem: 'Esse serviço dos Correios ' +
                                'não está disponível para este ' +
                                'CEP agora. Tente a outra opção ' +
                                'ou fale com a loja.',
                            erro: 'Esse serviço dos Correios não ' +
                                'está disponível para este CEP.',
                            codigo: 'cotacao_indisponivel',
                            integracao_configurada: true
                        });
                    }

                    freteCentavos = opcao.preco_centavos;
                    snapshotEnvio = {
                        provedor_envio: opcao.provedor,
                        transportadora: opcao.transportadora,
                        servico_envio: opcao.servico,
                        frete_prazo_dias_uteis:
                            opcao.prazo_dias_uteis,
                        frete_data_prevista: opcao.data_prevista,
                        cep_origem_envio: cotacao.cep_origem,
                        peso_envio_g: cotacao.pacote.peso_g,
                        altura_envio_cm:
                            cotacao.pacote.altura_cm,
                        largura_envio_cm:
                            cotacao.pacote.largura_cm,
                        comprimento_envio_cm:
                            cotacao.pacote.comprimento_cm
                    };
                }

                // Preços e disponibilidade vêm do banco, nunca do
                // navegador. O estoque é conferido agora, mas só é
                // baixado quando a equipe confirmar o pedido.
                const produtosResultado = await pool.query(
                    `SELECT id, nome, marca, tamanho_volume,
                            preco_centavos, disponivel, estoque, publicado
                     FROM products
                     WHERE id = ANY($1::bigint[])`,
                    [validacaoItens.itens.map(item => item.produto_id)]
                );
                // produto.id vem string do pg (bigint) e
                // item.produto_id é número: chave sempre String.
                const produtosPorId = new Map(
                    produtosResultado.rows.map(produto => [
                        String(produto.id), produto
                    ])
                );

                let subtotalCentavos = 0;
                const itensSnapshot = [];

                for (const item of validacaoItens.itens) {
                    const produto = produtosPorId.get(String(item.produto_id));

                    if (!produto) {
                        return res.status(400).json({
                            mensagem: 'Um dos produtos do pedido não ' +
                                'existe mais. Atualize a sacola e ' +
                                'tente de novo.'
                        });
                    }

                    if (!produto.publicado ||
                        produto.preco_centavos === null ||
                        !produto.disponivel ||
                        produto.estoque < item.quantidade) {
                        return res.status(409).json({
                            mensagem: `"${produto.nome}" não está ` +
                                'disponível nessa quantidade no momento.'
                        });
                    }

                    subtotalCentavos +=
                        produto.preco_centavos * item.quantidade;
                    itensSnapshot.push({
                        produto_id: produto.id,
                        nome: produto.nome,
                        marca: produto.marca,
                        tamanho_volume: produto.tamanho_volume,
                        preco_unitario_centavos: produto.preco_centavos,
                        quantidade: item.quantidade
                    });
                }

                const totalCentavos = subtotalCentavos + freteCentavos;

                client = await pool.connect();
                await client.query('BEGIN');
                transacaoIniciada = true;

                const snapshot = snapshotEnvio || {};
                const pedidoResultado = await client.query(
                    `INSERT INTO orders
                        (customer_id, status, recebimento, pagamento,
                         subtotal_centavos, frete_centavos, total_centavos,
                         endereco_cep, endereco_rua, endereco_numero,
                         endereco_complemento, endereco_bairro,
                         endereco_cidade, observacoes,
                         distancia_entrega_km, chave_idempotencia,
                         metodo_envio, provedor_envio, transportadora,
                         servico_envio, frete_prazo_dias_uteis,
                         frete_data_prevista, cep_origem_envio,
                         peso_envio_g, altura_envio_cm,
                         largura_envio_cm, comprimento_envio_cm,
                         status_envio, endereco_destinatario,
                         endereco_uf, endereco_referencia)
                     VALUES ($1, 'aguardando_confirmacao', $2, $3, $4, $5,
                             $6, $7, $8, $9, $10, $11, $12, $13, $14,
                             $15, $16, $17, $18, $19, $20, $21, $22,
                             $23, $24, $25, $26, $27, $28, $29, $30)
                     RETURNING ${COLUNAS_PEDIDO}`,
                    [
                        req.cliente.id,
                        recebimento,
                        pagamento,
                        subtotalCentavos,
                        freteCentavos,
                        totalCentavos,
                        endereco ? endereco.cep : null,
                        endereco ? endereco.rua : null,
                        endereco ? endereco.numero : null,
                        endereco ? endereco.complemento : null,
                        endereco ? endereco.bairro : null,
                        endereco ? endereco.cidade : null,
                        observacoes.valor,
                        distanciaEntregaKm,
                        idempotencia.chave,
                        metodoEnvio,
                        snapshot.provedor_envio ?? null,
                        snapshot.transportadora ?? null,
                        snapshot.servico_envio ?? null,
                        snapshot.frete_prazo_dias_uteis ?? null,
                        snapshot.frete_data_prevista ?? null,
                        snapshot.cep_origem_envio ?? null,
                        snapshot.peso_envio_g ?? null,
                        snapshot.altura_envio_cm ?? null,
                        snapshot.largura_envio_cm ?? null,
                        snapshot.comprimento_envio_cm ?? null,
                        snapshotEnvio ? 'aguardando_postagem' : null,
                        endereco ? endereco.destinatario ?? null : null,
                        endereco ? endereco.uf ?? null : null,
                        endereco ? endereco.referencia ?? null : null
                    ]
                );
                const pedido = pedidoResultado.rows[0];

                const itensInseridos = [];

                for (const item of itensSnapshot) {
                    const itemResultado = await client.query(
                        `INSERT INTO order_items
                            (order_id, product_id, nome, marca,
                             tamanho_volume, preco_unitario_centavos,
                             quantidade)
                         VALUES ($1, $2, $3, $4, $5, $6, $7)
                         RETURNING ${COLUNAS_ITEM}`,
                        [
                            pedido.id,
                            item.produto_id,
                            item.nome,
                            item.marca,
                            item.tamanho_volume,
                            item.preco_unitario_centavos,
                            item.quantidade
                        ]
                    );
                    itensInseridos.push(itemResultado.rows[0]);
                }

                // Notificação do coração: confirma a compra para o
                // cliente. Dentro da transação, mas isolada por
                // savepoint: se falhar, o pedido continua valendo.
                await notificarClienteNaTransacao(
                    client,
                    req.cliente.id,
                    notificacaoPedidoCriado({
                        pedidoId: pedido.id,
                        totalCentavos: pedido.total_centavos,
                        recebimento: pedido.recebimento
                    })
                );

                await client.query('COMMIT');
                transacaoIniciada = false;

                return res.status(201).json({
                    mensagem: 'Pedido enviado! A loja vai confirmar ' +
                        'a disponibilidade.',
                    pedido: montarPedido(pedido, itensInseridos)
                });

            } catch (erro) {
                if (client && transacaoIniciada) {
                    try {
                        await client.query('ROLLBACK');
                    } catch (erroRollback) {
                        console.error(
                            'Erro ao desfazer pedido:', erroRollback.message
                        );
                    }
                }

                // Corrida de idempotência: duas repetições ao
                // mesmo tempo, o índice único barra a segunda e
                // ela recebe o pedido que a primeira criou.
                if (erro.code === '23505' &&
                    erro.constraint ===
                        'orders_idempotencia_unique' &&
                    idempotencia.chave) {
                    const existente = await buscarPedidoPorChave(
                        pool, req.cliente.id, idempotencia.chave
                    );
                    if (existente) {
                        return responderPedidoIdempotente(
                            res, pool, existente
                        );
                    }
                }

                console.error('Erro ao criar pedido:', erro.message);

                return res.status(500).json({
                    mensagem: 'Não foi possível enviar o pedido. ' +
                        'Tente novamente.'
                });

            } finally {
                if (client) {
                    client.release();
                }
            }
        }
    );

    // MEUS PEDIDOS (mais recentes primeiro)
    router.get('/', somenteCliente, async (req, res) => {
        try {
            const resultado = await pool.query(
                `SELECT ${COLUNAS_PEDIDO}
                 FROM orders
                 WHERE customer_id = $1
                 ORDER BY created_at DESC, id DESC`,
                [req.cliente.id]
            );

            const itensPorPedido = await buscarItens(
                pool, resultado.rows.map(pedido => pedido.id)
            );

            return res.status(200).json({
                pedidos: resultado.rows.map(pedido =>
                    montarPedido(pedido, itensPorPedido.get(String(pedido.id)))
                )
            });

        } catch (erro) {
            console.error('Erro ao listar pedidos:', erro.message);

            return res.status(500).json({
                mensagem: 'Não foi possível listar seus pedidos.'
            });
        }
    });

    // UM PEDIDO MEU (de outra pessoa responde 404)
    router.get('/:id', somenteCliente, async (req, res) => {
        const id = idValido(req.params.id);

        if (!id) {
            return res.status(404).json({
                mensagem: 'Pedido não encontrado.'
            });
        }

        try {
            const resultado = await pool.query(
                `SELECT ${COLUNAS_PEDIDO}
                 FROM orders
                 WHERE id = $1 AND customer_id = $2`,
                [id, req.cliente.id]
            );

            if (resultado.rows.length === 0) {
                return res.status(404).json({
                    mensagem: 'Pedido não encontrado.'
                });
            }

            const itensPorPedido = await buscarItens(pool, [id]);

            return res.status(200).json({
                pedido: montarPedido(
                    resultado.rows[0], itensPorPedido.get(String(id))
                )
            });

        } catch (erro) {
            console.error('Erro ao consultar pedido:', erro.message);

            return res.status(500).json({
                mensagem: 'Não foi possível consultar o pedido.'
            });
        }
    });

    // CANCELAR MEU PEDIDO (só antes de a loja confirmar; o estoque
    // ainda não foi baixado nessa fase, então nada volta)
    router.patch(
        '/:id/cancelar',
        verificarOrigem,
        somenteCliente,
        async (req, res) => {
            const id = idValido(req.params.id);

            if (!id) {
                return res.status(404).json({
                    mensagem: 'Pedido não encontrado.'
                });
            }

            try {
                const atual = await pool.query(
                    `SELECT ${COLUNAS_PEDIDO}
                     FROM orders
                     WHERE id = $1 AND customer_id = $2`,
                    [id, req.cliente.id]
                );

                if (atual.rows.length === 0) {
                    return res.status(404).json({
                        mensagem: 'Pedido não encontrado.'
                    });
                }

                if (atual.rows[0].status !== 'aguardando_confirmacao') {
                    return res.status(409).json({
                        mensagem: 'Este pedido já foi confirmado pela ' +
                            'loja. Para cancelar, fale com a gente ' +
                            'pelo WhatsApp.'
                    });
                }

                const resultado = await pool.query(
                    `UPDATE orders
                     SET status = 'cancelado', updated_at = NOW()
                     WHERE id = $1 AND customer_id = $2
                       AND status = 'aguardando_confirmacao'
                     RETURNING ${COLUNAS_PEDIDO}`,
                    [id, req.cliente.id]
                );

                if (resultado.rows.length === 0) {
                    return res.status(409).json({
                        mensagem: 'Este pedido já foi confirmado pela ' +
                            'loja. Para cancelar, fale com a gente ' +
                            'pelo WhatsApp.'
                    });
                }

                // Registro no coração de quem cancelou: o próprio
                // cliente. Repetir responde 409 acima, sem duplicar.
                await notificarCliente(
                    pool,
                    req.cliente.id,
                    notificacaoPedidoStatus({
                        status: 'cancelado',
                        pedidoId: resultado.rows[0].id,
                        totalCentavos: resultado.rows[0].total_centavos,
                        recebimento: resultado.rows[0].recebimento,
                        pelaLoja: false
                    })
                );

                const itensPorPedido = await buscarItens(pool, [id]);

                return res.status(200).json({
                    mensagem: 'Pedido cancelado.',
                    pedido: montarPedido(
                        resultado.rows[0], itensPorPedido.get(String(id))
                    )
                });

            } catch (erro) {
                console.error('Erro ao cancelar pedido:', erro.message);

                return res.status(500).json({
                    mensagem: 'Não foi possível cancelar o pedido.'
                });
            }
        }
    );

    return router;
}

// Rotas de pedidos da equipe, montadas em /api/admin/pedidos.
function criarRotasAdminPedidos({ pool, exigirAutenticacao }) {
    const router = express.Router();

    router.use(exigirAutenticacao);
    const somenteEquipe = exigirPapel(...PAPEIS_EQUIPE);

    // LISTAR PEDIDOS DA LOJA (filtros: status, período de/ate
    // sobre a data do pedido e paginação pagina/por_pagina;
    // padrão 50 por página, teto 100)
    router.get('/', somenteEquipe, async (req, res) => {
        const { status } = req.query;

        if (status !== undefined && !STATUS_PEDIDO.includes(status)) {
            return res.status(400).json({
                mensagem: 'Status de pedido inválido.'
            });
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
                 FROM orders
                 WHERE ($1::text IS NULL OR orders.status = $1)
                   AND ($2::timestamptz IS NULL OR
                        orders.created_at >= $2)
                   AND ($3::timestamptz IS NULL OR
                        orders.created_at < $3)`,
                [status || null, periodo.inicio, periodo.fim]
            );

            const resultado = await pool.query(
                `SELECT
                    orders.id, orders.customer_id, orders.status,
                    orders.recebimento, orders.pagamento,
                    orders.subtotal_centavos, orders.frete_centavos,
                    orders.distancia_entrega_km,
                    orders.total_centavos, orders.endereco_cep,
                    orders.endereco_rua, orders.endereco_numero,
                    orders.endereco_complemento, orders.endereco_bairro,
                    orders.endereco_cidade, orders.observacoes,
                    orders.estoque_baixado, orders.chave_idempotencia,
                    orders.metodo_envio, orders.provedor_envio,
                    orders.transportadora, orders.servico_envio,
                    orders.frete_prazo_dias_uteis,
                    CAST(orders.frete_data_prevista AS text)
                        AS frete_data_prevista,
                    orders.cep_origem_envio, orders.peso_envio_g,
                    orders.altura_envio_cm, orders.largura_envio_cm,
                    orders.comprimento_envio_cm,
                    orders.codigo_rastreio, orders.status_envio,
                    orders.endereco_destinatario, orders.endereco_uf,
                    orders.endereco_referencia,
                    orders.created_at, orders.updated_at,
                    customers.id AS cliente_id,
                    customers.full_name AS cliente_nome,
                    customers.whatsapp AS cliente_whatsapp,
                    customers.email AS cliente_email
                 FROM orders
                 INNER JOIN customers
                    ON customers.id = orders.customer_id
                 WHERE ($1::text IS NULL OR orders.status = $1)
                   AND ($2::timestamptz IS NULL OR
                        orders.created_at >= $2)
                   AND ($3::timestamptz IS NULL OR
                        orders.created_at < $3)
                 ORDER BY orders.created_at DESC, orders.id DESC
                 LIMIT $4 OFFSET $5`,
                [
                    status || null,
                    periodo.inicio,
                    periodo.fim,
                    paginacao.limite,
                    paginacao.deslocamento
                ]
            );

            const itensPorPedido = await buscarItens(
                pool, resultado.rows.map(pedido => pedido.id)
            );

            const pedidos = resultado.rows.map(linha => ({
                ...montarPedido(linha, itensPorPedido.get(String(linha.id))),
                cliente: {
                    id: linha.cliente_id,
                    full_name: linha.cliente_nome,
                    whatsapp: linha.cliente_whatsapp,
                    email: linha.cliente_email
                }
            }));

            return res.status(200).json({
                pedidos,
                paginacao: montarPaginacao(
                    paginacao, totalResultado.rows[0].total
                )
            });

        } catch (erro) {
            console.error('Erro ao listar pedidos da loja:', erro.message);

            return res.status(500).json({
                mensagem: 'Não foi possível listar os pedidos.'
            });
        }
    });

    // MUDAR O STATUS DE UM PEDIDO, com baixa/devolução de estoque.
    //
    // Tudo numa transação, travando a linha do pedido (FOR UPDATE):
    // duas pessoas da equipe confirmando ao mesmo tempo não baixam o
    // estoque duas vezes — a segunda espera, relê o status já mudado e
    // recebe 409. A flag estoque_baixado é a segunda trava: a baixa só
    // acontece na confirmação e a devolução só se houve baixa.
    router.patch(
        '/:id/status',
        verificarOrigem,
        somenteEquipe,
        async (req, res) => {
            const id = idValido(req.params.id);

            if (!id) {
                return res.status(404).json({
                    mensagem: 'Pedido não encontrado.'
                });
            }

            const novoStatus = corpoValido(req.body) ? req.body.status : null;

            if (!STATUS_PEDIDO.includes(novoStatus)) {
                return res.status(400).json({
                    mensagem: 'Informe um status válido: ' +
                        STATUS_PEDIDO.join(', ') + '.'
                });
            }

            let client;
            let transacaoIniciada = false;

            async function desfazer() {
                if (client && transacaoIniciada) {
                    await client.query('ROLLBACK');
                    transacaoIniciada = false;
                }
            }

            try {
                client = await pool.connect();
                await client.query('BEGIN');
                transacaoIniciada = true;

                const atual = await client.query(
                    `SELECT ${COLUNAS_PEDIDO}
                     FROM orders
                     WHERE id = $1
                     FOR UPDATE`,
                    [id]
                );

                if (atual.rows.length === 0) {
                    await desfazer();
                    return res.status(404).json({
                        mensagem: 'Pedido não encontrado.'
                    });
                }

                const pedido = atual.rows[0];
                const statusAtual = pedido.status;

                if (statusAtual === novoStatus) {
                    await desfazer();
                    return res.status(409).json({
                        mensagem: 'O pedido já está neste status.'
                    });
                }

                if (!TRANSICOES_PEDIDO[statusAtual].includes(novoStatus)) {
                    await desfazer();
                    return res.status(409).json({
                        mensagem: 'Não é possível mudar um pedido ' +
                            `"${statusAtual}" para "${novoStatus}".`
                    });
                }

                if (novoStatus === 'pronto_retirada' &&
                    pedido.recebimento !== 'retirada') {
                    await desfazer();
                    return res.status(409).json({
                        mensagem: 'Pedido de entrega não fica pronto ' +
                            'para retirada; use saiu_entrega.'
                    });
                }

                if (novoStatus === 'saiu_entrega' &&
                    pedido.recebimento !== 'entrega') {
                    await desfazer();
                    return res.status(409).json({
                        mensagem: 'Pedido de retirada não sai para ' +
                            'entrega; use pronto_retirada.'
                    });
                }

                let estoqueBaixado = pedido.estoque_baixado;

                const precisaBaixar = novoStatus === 'confirmado' &&
                    !estoqueBaixado;
                const precisaDevolver = novoStatus === 'cancelado' &&
                    estoqueBaixado;

                if (precisaBaixar || precisaDevolver) {
                    const itensResultado = await client.query(
                        `SELECT ${COLUNAS_ITEM}
                         FROM order_items
                         WHERE order_id = $1
                         ORDER BY product_id ASC NULLS LAST, id ASC`,
                        [id]
                    );
                    const itens = itensResultado.rows;

                    if (precisaBaixar) {
                        // Trava os produtos em ordem de id (evita
                        // deadlock entre pedidos) e confere TODOS antes
                        // de baixar qualquer um: sem baixa parcial.
                        const produtosTravados = [];

                        for (const item of itens) {
                            if (!item.product_id) {
                                await desfazer();
                                return res.status(409).json({
                                    mensagem: `"${item.nome}" não ` +
                                        'existe mais no catálogo. ' +
                                        'Recuse o pedido e fale com ' +
                                        'o cliente.'
                                });
                            }

                            const produtoResultado = await client.query(
                                `SELECT id, nome, estoque, disponivel
                                 FROM products
                                 WHERE id = $1
                                 FOR UPDATE`,
                                [item.product_id]
                            );

                            if (produtoResultado.rows.length === 0 ||
                                produtoResultado.rows[0].estoque <
                                    item.quantidade) {
                                await desfazer();
                                return res.status(409).json({
                                    mensagem: `Estoque insuficiente ` +
                                        `de "${item.nome}". O pedido ` +
                                        'continua aguardando ' +
                                        'confirmação e nada foi baixado.'
                                });
                            }

                            produtosTravados.push({
                                item,
                                produto: produtoResultado.rows[0]
                            });
                        }

                        for (const { item } of produtosTravados) {
                            await client.query(
                                `UPDATE products
                                 SET estoque = estoque - $2,
                                     updated_at = NOW()
                                 WHERE id = $1 AND estoque >= $2`,
                                [item.product_id, item.quantidade]
                            );
                        }

                        estoqueBaixado = true;
                    }

                    if (precisaDevolver) {
                        for (const item of itens) {
                            if (!item.product_id) {
                                continue;
                            }

                            await client.query(
                                `UPDATE products
                                 SET estoque = estoque + $2,
                                     updated_at = NOW()
                                 WHERE id = $1`,
                                [item.product_id, item.quantidade]
                            );
                        }

                        estoqueBaixado = false;
                    }
                }

                const resultado = await client.query(
                    `UPDATE orders
                     SET status = $2, estoque_baixado = $3,
                         updated_at = NOW()
                     WHERE id = $1 AND status = $4
                     RETURNING ${COLUNAS_PEDIDO}`,
                    [id, novoStatus, estoqueBaixado, statusAtual]
                );

                if (resultado.rows.length === 0) {
                    await desfazer();
                    return res.status(409).json({
                        mensagem: 'O status mudou agora há pouco. ' +
                            'Atualize os pedidos e tente de novo.'
                    });
                }

                // Pontos do Clube, na mesma transação: só a
                // conclusão credita, uma única vez (índice único
                // por pedido). Confirmar e avançar o pedido só
                // mantêm os pontos pendentes. Cancelar antes de
                // concluir não tem o que estornar (o estorno só
                // espelha um crédito existente, ex.: legado da
                // regra antiga); recusar não mexe em pontos.
                if (novoStatus === 'concluido') {
                    await creditarPontosCompra(client, pedido);
                } else if (novoStatus === 'cancelado') {
                    await estornarPontosCompra(client, pedido);
                }

                const itensPorPedido = await buscarItens(client, [id]);

                const clienteResultado = await client.query(
                    `SELECT id, full_name, whatsapp, email
                     FROM customers
                     WHERE id = $1`,
                    [pedido.customer_id]
                );

                // Notificação do coração do cliente a cada avanço
                // do pedido pela loja. Dentro da transação, isolada
                // por savepoint; repetir o mesmo status responde
                // 409 acima, sem duplicar.
                await notificarClienteNaTransacao(
                    client,
                    pedido.customer_id,
                    notificacaoPedidoStatus({
                        status: novoStatus,
                        pedidoId: resultado.rows[0].id,
                        totalCentavos: resultado.rows[0].total_centavos,
                        recebimento: resultado.rows[0].recebimento,
                        pelaLoja: true
                    })
                );

                // Trilha de auditoria: quem da equipe mudou o
                // status, de qual para qual.
                await registrarAuditoriaNaTransacao(client, {
                    ator: req.cliente,
                    acao: 'pedido_status',
                    entidade: 'pedido',
                    entidadeId: id,
                    detalhes: { de: statusAtual, para: novoStatus }
                });

                await client.query('COMMIT');
                transacaoIniciada = false;

                return res.status(200).json({
                    mensagem: 'Status do pedido atualizado.',
                    pedido: {
                        ...montarPedido(
                            resultado.rows[0], itensPorPedido.get(String(id))
                        ),
                        cliente: clienteResultado.rows[0] || null
                    }
                });

            } catch (erro) {
                try {
                    await desfazer();
                } catch (erroRollback) {
                    console.error(
                        'Erro ao desfazer mudança de pedido:',
                        erroRollback.message
                    );
                }

                console.error(
                    'Erro ao mudar status do pedido:', erro.message
                );

                return res.status(500).json({
                    mensagem: 'Não foi possível atualizar o pedido.'
                });

            } finally {
                if (client) {
                    client.release();
                }
            }
        }
    );


    // INFORMAR RASTREIO do envio nacional (equipe opera):
    // { codigo_rastreio, status_envio? }. Código null limpa.
    // Só pedido dos Correios tem rastreio; o cliente lê o
    // código no próprio pedido (montarPedido).
    router.patch(
        '/:id/rastreio',
        verificarOrigem,
        somenteEquipe,
        async (req, res) => {
            const id = idValido(req.params.id);
            if (!id) {
                return res.status(404).json({
                    mensagem: 'Pedido não encontrado.'
                });
            }
            if (!corpoValido(req.body) ||
                (req.body.codigo_rastreio === undefined &&
                    req.body.status_envio === undefined)) {
                return res.status(400).json({
                    mensagem: 'Informe o código de rastreio ' +
                        'e/ou o status do envio.'
                });
            }

            let codigo;
            if (req.body.codigo_rastreio !== undefined) {
                if (req.body.codigo_rastreio === null ||
                    req.body.codigo_rastreio === '') {
                    codigo = null;
                } else if (typeof req.body.codigo_rastreio ===
                        'string' &&
                    /^[A-Za-z0-9-]{8,30}$/.test(
                        req.body.codigo_rastreio.trim()
                    )) {
                    codigo = req.body.codigo_rastreio
                        .trim().toUpperCase();
                } else {
                    return res.status(400).json({
                        mensagem: 'Informe um código de ' +
                            'rastreio válido (ex.: AA123456789BR).'
                    });
                }
            }

            let statusEnvio;
            if (req.body.status_envio !== undefined) {
                if (!STATUS_ENVIO.includes(req.body.status_envio)) {
                    return res.status(400).json({
                        mensagem: 'Informe um status de envio ' +
                            'válido: ' + STATUS_ENVIO.join(', ') +
                            '.'
                    });
                }
                statusEnvio = req.body.status_envio;
            }

            try {
                const atual = await pool.query(
                    `SELECT id, metodo_envio, transportadora,
                            codigo_rastreio, status_envio
                     FROM orders WHERE id = $1`,
                    [id]
                );
                if (atual.rows.length === 0) {
                    return res.status(404).json({
                        mensagem: 'Pedido não encontrado.'
                    });
                }
                if (!atual.rows[0].transportadora) {
                    return res.status(409).json({
                        mensagem: 'Este pedido não é de envio ' +
                            'nacional, então não tem rastreio ' +
                            'dos Correios.'
                    });
                }

                const resultado = await pool.query(
                    `UPDATE orders
                     SET codigo_rastreio = $2,
                         status_envio = $3,
                         updated_at = NOW()
                     WHERE id = $1
                     RETURNING ${COLUNAS_PEDIDO}`,
                    [
                        id,
                        codigo !== undefined
                            ? codigo
                            : atual.rows[0].codigo_rastreio,
                        statusEnvio !== undefined
                            ? statusEnvio
                            : atual.rows[0].status_envio
                    ]
                );

                const itensPorPedido = await buscarItens(pool, [id]);

                return res.status(200).json({
                    mensagem: 'Rastreio atualizado.',
                    pedido: montarPedido(
                        resultado.rows[0],
                        itensPorPedido.get(String(id))
                    )
                });

            } catch (erro) {
                console.error(
                    'Erro ao atualizar rastreio:', erro.message
                );
                return res.status(500).json({
                    mensagem: 'Não foi possível atualizar o ' +
                        'rastreio.'
                });
            }
        }
    );

    return router;
}

module.exports = {
    criarRotasPedidos,
    criarRotasAdminPedidos,
    STATUS_PEDIDO,
    STATUS_ENVIO,
    METODOS_ENVIO,
    TRANSICOES_PEDIDO,
    MAX_PEDIDOS_PENDENTES
};
