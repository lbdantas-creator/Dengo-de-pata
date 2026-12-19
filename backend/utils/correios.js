// Frete nacional PAC/SEDEX (migração 017), com provedor
// configurável pela dona na Central:
//
// - 'correios_direto': API oficial dos Correios (Preço + Prazo)
//   com o contrato da própria loja. Exige contrato a faturar,
//   cartão de postagem e credenciais do CWS no ambiente — a
//   Ellen ainda não tem contrato, então este provedor nasce
//   aguardando contrato/credenciais, sem preço inventado.
// - 'frenet' (principal, decisão da Ellen): intermediador
//   Frenet, sem mensalidade, usando o contrato dele com os
//   Correios e pagando por etiqueta. Cotação pela API oficial
//   Frenet (POST https://api.frenet.com.br/shipping/quote,
//   header token, conforme docs.frenet.com.br), filtrando só
//   Correios PAC e Correios SEDEX — outras transportadoras e
//   serviços da Frenet não aparecem no checkout. Token só no
//   ambiente (FRENET_TOKEN); nenhuma conta é criada por
//   código e nenhum termo é aceito por código.
// - sem token/CEP de origem: "aguardando conexão", sem preço
//   inventado. O padrão de provedor é 'frenet'.
//
// Em nenhum estado sem integração de verdade a cotação inventa
// preço/prazo: responde indisponível, com o motivo. Nada de
// scraping do site dos Correios.
//
// Credenciais (só nomes; valores só no ambiente do servidor,
// nunca no chat, no banco ou em log):
//   CORREIOS_USUARIO          usuário do CWS (CNPJ/usuário API)
//   CORREIOS_CODIGO_ACESSO    código de acesso/senha da API
//   CORREIOS_CARTAO_POSTAGEM  cartão de postagem do contrato
//   CORREIOS_CONTRATO         número do contrato
//   CORREIOS_DR               diretoria regional (DR)
//   CORREIOS_CODIGO_PAC       código do serviço PAC no contrato
//                             (padrão documentado: 38202)
//   CORREIOS_CODIGO_SEDEX     código do serviço SEDEX no
//                             contrato (padrão: 38210)
//   CORREIOS_API_BASE_URL     padrão https://api.correios.com.br
//   FRENET_TOKEN              token do intermediador (futuro)
//
// Pacote (conservador, documentado em docs/correios.md): peso
// é a soma dos itens; dimensões empilham — maior comprimento,
// maior largura e a soma das alturas — com os mínimos de caixa
// dos Correios. Produto sem peso/dimensões não cota: erro
// claro pedindo o cadastro dos dados de envio.

const { cepValido } = require('./entrega');

const PROVEDORES_FRETE_NACIONAL = ['frenet', 'correios_direto'];

const SERVICOS_CORREIOS = [
    { servico: 'PAC', metodo: 'correios_pac', envCodigo: 'CORREIOS_CODIGO_PAC', codigoPadrao: '38202' },
    { servico: 'SEDEX', metodo: 'correios_sedex', envCodigo: 'CORREIOS_CODIGO_SEDEX', codigoPadrao: '38210' }
];

// Limites conservadores do pacote (PAC/SEDEX de contrato):
// até 30 kg, soma das dimensões até 200 cm, cada lado até
// 105 cm. Mínimos de caixa: 16 x 11 x 2 cm.
const PACOTE_LIMITES = {
    pesoMaximoG: 30000,
    somaDimensoesMaximaCm: 200,
    ladoMaximoCm: 105,
    comprimentoMinimoCm: 16,
    larguraMinimaCm: 11,
    alturaMinimaCm: 2
};

const TIMEOUT_MS = 8000;

function lerEnv(env, nome) {
    const valor = env ? env[nome] : undefined;
    return typeof valor === 'string' && valor.trim()
        ? valor.trim()
        : null;
}

function credenciaisCorreios(env = process.env) {
    return {
        usuario: lerEnv(env, 'CORREIOS_USUARIO'),
        codigoAcesso: lerEnv(env, 'CORREIOS_CODIGO_ACESSO'),
        cartaoPostagem: lerEnv(env, 'CORREIOS_CARTAO_POSTAGEM'),
        contrato: lerEnv(env, 'CORREIOS_CONTRATO'),
        dr: lerEnv(env, 'CORREIOS_DR'),
        baseUrl: (lerEnv(env, 'CORREIOS_API_BASE_URL') ||
            'https://api.correios.com.br').replace(/\/+$/, '')
    };
}

function temCredenciaisCorreios(env = process.env) {
    const c = credenciaisCorreios(env);
    return Boolean(
        c.usuario && c.codigoAcesso && c.cartaoPostagem &&
        c.contrato && c.dr
    );
}

// Estado da integração, sem expor segredo nenhum: só o estado
// e o motivo em português para a Central e para a cotação.
function statusIntegracaoFrete(config, env = process.env) {
    // Padrão: Frenet, o provedor principal escolhido. O valor
    // antigo 'intermediador' é tratado como Frenet.
    let provedor = config.provedor_frete_nacional || 'frenet';
    if (provedor === 'intermediador') provedor = 'frenet';

    if (provedor === 'frenet') {
        if (!lerEnv(env, 'FRENET_TOKEN')) {
            return {
                provedor_frete_nacional: provedor,
                integracao_configurada: false,
                status_integracao: 'aguardando_conexao_frenet',
                motivo: 'A Frenet ainda não está conectada: ' +
                    'falta o token da conta Frenet no servidor ' +
                    '(variável FRENET_TOKEN). Nenhum preço é ' +
                    'calculado sem a conexão.'
            };
        }
        if (!config.cep_origem) {
            return {
                provedor_frete_nacional: provedor,
                integracao_configurada: false,
                status_integracao: 'aguardando_cep_origem',
                motivo: 'Falta o CEP de origem das postagens ' +
                    'nas configurações de entrega da Central.'
            };
        }
        return {
            provedor_frete_nacional: provedor,
            integracao_configurada: true,
            status_integracao: 'configurado',
            motivo: null
        };
    }

    if (!temCredenciaisCorreios(env)) {
        return {
            provedor_frete_nacional: provedor,
            integracao_configurada: false,
            status_integracao: 'aguardando_contrato_credenciais',
            motivo: 'Os Correios direto ainda não estão ' +
                'conectados: falta o contrato com os Correios ' +
                'e as credenciais da API oficial no servidor. ' +
                'Nenhum preço é calculado sem isso.'
        };
    }

    if (!config.cep_origem) {
        return {
            provedor_frete_nacional: provedor,
            integracao_configurada: false,
            status_integracao: 'aguardando_cep_origem',
            motivo: 'Falta o CEP de origem das postagens nas ' +
                'configurações de entrega da Central.'
        };
    }

    return {
        provedor_frete_nacional: provedor,
        integracao_configurada: true,
        status_integracao: 'configurado',
        motivo: null
    };
}

// Configuração do frete nacional na linha única de
// store_settings. Sem a linha (banco antigo), vale o padrão
// honesto: desativado, sem CEP de origem, sem provedor.
async function obterConfigCorreios(pool) {
    const resultado = await pool.query(
        `SELECT correios_ativo, correios_cep_origem,
                correios_dias_preparo,
                correios_taxa_embalagem_centavos,
                provedor_frete_nacional
         FROM store_settings
         WHERE id = 1`
    );
    const linha = resultado.rows[0] || {};

    return {
        ativo: linha.correios_ativo === true,
        cep_origem: linha.correios_cep_origem || null,
        dias_preparo: Number.isInteger(linha.correios_dias_preparo)
            ? linha.correios_dias_preparo
            : 1,
        taxa_embalagem_centavos:
            Number.isInteger(linha.correios_taxa_embalagem_centavos)
                ? linha.correios_taxa_embalagem_centavos
                : 0,
        provedor_frete_nacional:
            linha.provedor_frete_nacional === 'intermediador'
                ? 'frenet'
                : linha.provedor_frete_nacional || 'frenet'
    };
}

async function salvarConfigCorreios(pool, config) {
    await pool.query(
        `INSERT INTO store_settings
            (id, correios_ativo, correios_cep_origem,
             correios_dias_preparo,
             correios_taxa_embalagem_centavos,
             provedor_frete_nacional)
         VALUES (1, $1, $2, $3, $4, $5)
         ON CONFLICT (id) DO UPDATE SET
            correios_ativo = EXCLUDED.correios_ativo,
            correios_cep_origem = EXCLUDED.correios_cep_origem,
            correios_dias_preparo = EXCLUDED.correios_dias_preparo,
            correios_taxa_embalagem_centavos =
                EXCLUDED.correios_taxa_embalagem_centavos,
            provedor_frete_nacional =
                EXCLUDED.provedor_frete_nacional,
            updated_at = NOW()`,
        [
            config.ativo,
            config.cep_origem,
            config.dias_preparo,
            config.taxa_embalagem_centavos,
            config.provedor_frete_nacional
        ]
    );
}

// Monta o pacote a partir dos itens com o produto do banco.
// Devolve { pacote } ou { erro, motivo } sem inventar dado.
function montarPacote(itensComProduto) {
    let pesoG = 0;
    let comprimento = 0;
    let largura = 0;
    let altura = 0;

    for (const { produto, quantidade } of itensComProduto) {
        const peso = Number(produto.peso_g);
        const dims = [
            Number(produto.comprimento_cm),
            Number(produto.largura_cm),
            Number(produto.altura_cm)
        ];

        if (!Number.isFinite(peso) || peso <= 0 ||
            dims.some(dim => !Number.isFinite(dim) || dim <= 0)) {
            return {
                erro: 'dados_envio_faltando',
                motivo: `O produto "${produto.nome}" ainda não ` +
                    'tem peso e dimensões de envio cadastrados, ' +
                    'então não dá para cotar os Correios. Fale ' +
                    'com a loja pelo WhatsApp.'
            };
        }

        // Empilhamento conservador: lados ordenados do maior
        // para o menor; comprimento/largura são os maiores da
        // pilha e a altura soma item a item.
        const [maior, meio, menor] = [...dims]
            .map(dim => Math.ceil(dim))
            .sort((a, b) => b - a);

        pesoG += Math.ceil(peso) * quantidade;
        comprimento = Math.max(comprimento, maior);
        largura = Math.max(largura, meio);
        altura += menor * quantidade;
    }

    const pacote = {
        peso_g: pesoG,
        comprimento_cm: Math.max(
            comprimento, PACOTE_LIMITES.comprimentoMinimoCm
        ),
        largura_cm: Math.max(
            largura, PACOTE_LIMITES.larguraMinimaCm
        ),
        altura_cm: Math.max(altura, PACOTE_LIMITES.alturaMinimaCm)
    };

    const soma = pacote.comprimento_cm + pacote.largura_cm +
        pacote.altura_cm;

    if (pacote.peso_g > PACOTE_LIMITES.pesoMaximoG ||
        soma > PACOTE_LIMITES.somaDimensoesMaximaCm ||
        pacote.comprimento_cm > PACOTE_LIMITES.ladoMaximoCm ||
        pacote.largura_cm > PACOTE_LIMITES.ladoMaximoCm ||
        pacote.altura_cm > PACOTE_LIMITES.ladoMaximoCm) {
        return {
            erro: 'pacote_fora_dos_limites',
            motivo: 'Este pedido passa dos limites de peso ou ' +
                'tamanho do PAC/SEDEX num pacote só. Fale com a ' +
                'loja pelo WhatsApp para combinarmos o envio.'
        };
    }

    return { pacote };
}

// Soma dias úteis (seg-sex) a partir de hoje em America/Bahia.
function dataPrevista(diasUteis, agora = new Date()) {
    const hojeTexto = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Bahia',
        year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(agora);
    const [ano, mes, dia] = hojeTexto.split('-').map(Number);
    const data = new Date(Date.UTC(ano, mes - 1, dia));

    let restantes = diasUteis;
    while (restantes > 0) {
        data.setUTCDate(data.getUTCDate() + 1);
        const diaSemana = data.getUTCDay();
        if (diaSemana !== 0 && diaSemana !== 6) {
            restantes -= 1;
        }
    }

    return data.toISOString().slice(0, 10);
}

// Preço da API oficial: pcFinal vem como texto "12,34" (ou
// número). Devolve centavos inteiros ou null.
function precoParaCentavos(valor) {
    if (typeof valor === 'number' && Number.isFinite(valor)) {
        return Math.round(valor * 100);
    }
    if (typeof valor !== 'string') return null;

    const texto = valor.trim().replace(/\./g, '').replace(',', '.');
    const numero = Number(texto);
    return Number.isFinite(numero) && numero >= 0
        ? Math.round(numero * 100)
        : null;
}

// Cache do token oficial por usuário+cartão, até perto de
// expirar. Nunca loga token nem credencial.
const cacheToken = new Map();
const tokenEmVoo = new Map();

async function buscarComTimeout(fetchImpl, url, opcoes) {
    const controlador = new AbortController();
    const relogio = setTimeout(
        () => controlador.abort(), TIMEOUT_MS
    );
    try {
        return await fetchImpl(url, {
            ...opcoes,
            signal: controlador.signal
        });
    } finally {
        clearTimeout(relogio);
    }
}

async function obterTokenCorreios(credenciais, fetchImpl, forcar = false) {
    const chave = `${credenciais.usuario}:${credenciais.cartaoPostagem}`;
    const guardado = cacheToken.get(chave);

    if (!forcar && guardado &&
        guardado.expiraEm > Date.now() + 60 * 1000) {
        return guardado.token;
    }

    // Preço e prazo pedem o token ao mesmo tempo: uma chamada
    // só, compartilhada, em vez de duas autenticações.
    if (!forcar && tokenEmVoo.has(chave)) {
        return tokenEmVoo.get(chave);
    }

    const promessa = buscarTokenCorreios(
        credenciais, fetchImpl, chave
    );
    if (!forcar) {
        tokenEmVoo.set(chave, promessa);
        promessa.catch(() => {}).finally(() => {
            if (tokenEmVoo.get(chave) === promessa) {
                tokenEmVoo.delete(chave);
            }
        });
    }
    return promessa;
}

async function buscarTokenCorreios(credenciais, fetchImpl, chave) {

    const basica = Buffer.from(
        `${credenciais.usuario}:${credenciais.codigoAcesso}`
    ).toString('base64');

    const resposta = await buscarComTimeout(
        fetchImpl,
        `${credenciais.baseUrl}/token/v1/autentica/cartaopostagem`,
        {
            method: 'POST',
            headers: {
                Authorization: `Basic ${basica}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                numero: credenciais.cartaoPostagem
            })
        }
    );

    if (!resposta.ok) {
        throw new Error(
            `autenticação Correios respondeu ${resposta.status}`
        );
    }

    const dados = await resposta.json();
    const token = dados && dados.token;
    if (!token) {
        throw new Error('autenticação Correios sem token');
    }

    const expiraEm = dados.expiraEm
        ? new Date(dados.expiraEm).getTime()
        : Date.now() + 60 * 60 * 1000;

    cacheToken.set(chave, {
        token,
        expiraEm: Number.isFinite(expiraEm)
            ? expiraEm
            : Date.now() + 60 * 60 * 1000
    });

    return token;
}

// Chamada idempotente de cotação (preço/prazo): uma repetição
// segura em falha de rede/5xx e uma com token novo em 401.
async function chamarCorreios(credenciais, fetchImpl, caminho, corpo) {
    let ultimoErro;

    for (let tentativa = 0; tentativa < 3; tentativa += 1) {
        try {
            const token = await obterTokenCorreios(
                credenciais, fetchImpl, tentativa === 2
            );
            const resposta = await buscarComTimeout(
                fetchImpl,
                `${credenciais.baseUrl}${caminho}`,
                {
                    method: 'POST',
                    headers: {
                        Authorization: `Bearer ${token}`,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify(corpo)
                }
            );

            if (resposta.status === 401 && tentativa < 2) {
                const chave =
                    `${credenciais.usuario}:` +
                    credenciais.cartaoPostagem;
                cacheToken.delete(chave);
                continue;
            }

            if (!resposta.ok) {
                const erro = new Error(
                    `Correios ${caminho} respondeu ` +
                    resposta.status
                );
                erro.status = resposta.status;
                throw erro;
            }

            return await resposta.json();

        } catch (erro) {
            ultimoErro = erro;
            const repetivel = !erro.status || erro.status >= 500;
            if (!repetivel || tentativa === 2) {
                throw erro;
            }
        }
    }

    throw ultimoErro;
}

function listaDaResposta(dados) {
    if (Array.isArray(dados)) return dados;
    if (dados && Array.isArray(dados.parametrosProduto)) {
        return dados.parametrosProduto;
    }
    if (dados && Array.isArray(dados.parametrosPrazo)) {
        return dados.parametrosPrazo;
    }
    return [];
}


// Preço da Frenet: ShippingPrice vem como texto ("25.90" ou
// "25,90"). Devolve centavos inteiros ou null.
function precoFrenetParaCentavos(valor) {
    if (typeof valor === 'number' && Number.isFinite(valor)) {
        return Math.round(valor * 100);
    }
    if (typeof valor !== 'string') return null;
    const texto = valor.trim();
    const normalizado = texto.includes(',')
        ? texto.replace(/\./g, '').replace(',', '.')
        : texto;
    const numero = Number(normalizado);
    return Number.isFinite(numero) && numero >= 0
        ? Math.round(numero * 100)
        : null;
}

// Só Correios PAC e Correios SEDEX entram no checkout; outras
// transportadoras/serviços da Frenet ficam de fora.
function servicoCorreiosDaFrenet(linha) {
    if (!linha || linha.Error) return null;
    const transportadora = String(linha.Carrier || '')
        .toLowerCase();
    const descricao = String(linha.ServiceDescription || '')
        .toUpperCase();
    if (!transportadora.includes('correio') &&
        !descricao.includes('CORREIO')) {
        return null;
    }
    if (/\bSEDEX\b/.test(descricao)) {
        return { servico: 'SEDEX', metodo: 'correios_sedex' };
    }
    if (/\bPAC\b/.test(descricao)) {
        return { servico: 'PAC', metodo: 'correios_pac' };
    }
    return null;
}

// Cotação na API oficial da Frenet (docs.frenet.com.br,
// Frenet API - Shipping): POST /shipping/quote com o header
// token (só do ambiente), SellerCEP/RecipientCEP/
// ShipmentInvoiceValue e o pacote como um item. A resposta
// traz ShippingSevicesArray (grafia da própria Frenet).
// Timeout e uma repetição segura em falha de rede/5xx (a
// cotação é idempotente); log sem token e sem dado pessoal.
async function cotarFrenet({
    env, fetchImpl, config, cepDestino, pacote, valorPedidoCentavos
}) {
    const token = lerEnv(env, 'FRENET_TOKEN');
    const baseUrl = (lerEnv(env, 'FRENET_API_BASE_URL') ||
        'https://api.frenet.com.br').replace(/\/+$/, '');

    const corpo = {
        SellerCEP: config.cep_origem,
        RecipientCEP: cepDestino,
        ShipmentInvoiceValue: valorPedidoCentavos / 100,
        RecipientCountry: 'BR',
        ShippingItemArray: [{
            Weight: pacote.peso_g / 1000,
            Length: pacote.comprimento_cm,
            Height: pacote.altura_cm,
            Width: pacote.largura_cm,
            Quantity: 1
        }]
    };

    let ultimoErro;
    for (let tentativa = 0; tentativa < 2; tentativa += 1) {
        try {
            const resposta = await buscarComTimeout(
                fetchImpl,
                `${baseUrl}/shipping/quote`,
                {
                    method: 'POST',
                    headers: {
                        token,
                        'Content-Type': 'application/json',
                        Accept: 'application/json'
                    },
                    body: JSON.stringify(corpo)
                }
            );

            if (!resposta.ok) {
                const erro = new Error(
                    `Frenet respondeu ${resposta.status}`
                );
                erro.status = resposta.status;
                throw erro;
            }

            const dados = await resposta.json();
            const lista = dados && Array.isArray(
                dados.ShippingSevicesArray
            )
                ? dados.ShippingSevicesArray
                : null;

            if (!lista) {
                // A Frenet responde 200 com Message quando algo
                // falta (ex.: token recusado): sem lista, sem
                // preço — nunca inventar.
                throw new Error('Frenet sem lista de serviços');
            }

            const opcoes = [];
            for (const linha of lista) {
                const servico = servicoCorreiosDaFrenet(linha);
                if (!servico) continue;
                if (opcoes.some(opcao =>
                    opcao.servico === servico.servico)) {
                    continue;
                }

                const precoCentavos = precoFrenetParaCentavos(
                    linha.ShippingPrice
                );
                const prazoDias = Number(linha.DeliveryTime);

                if (precoCentavos === null ||
                    !Number.isFinite(prazoDias) || prazoDias < 0) {
                    continue;
                }

                const prazoTotal = Math.ceil(prazoDias) +
                    config.dias_preparo;

                opcoes.push({
                    servico: servico.servico,
                    metodo: servico.metodo,
                    transportadora: 'Correios',
                    provedor: 'frenet',
                    preco_centavos: precoCentavos +
                        config.taxa_embalagem_centavos,
                    frete_centavos: precoCentavos +
                        config.taxa_embalagem_centavos,
                    taxa_embalagem_centavos:
                        config.taxa_embalagem_centavos,
                    prazo_dias_uteis: prazoTotal,
                    data_prevista: dataPrevista(prazoTotal)
                });
            }

            // PAC antes de SEDEX, como no contrato do front.
            opcoes.sort((a, b) =>
                (a.servico === 'PAC' ? 0 : 1) -
                (b.servico === 'PAC' ? 0 : 1));

            return opcoes;

        } catch (erro) {
            ultimoErro = erro;
            const repetivel = !erro.status || erro.status >= 500;
            if (!repetivel || tentativa === 1) {
                throw erro;
            }
        }
    }

    throw ultimoErro;
}

// Cotação nacional completa. itens: [{ produto_id, quantidade }]
// já validados; produtos vêm do banco (nunca do navegador).
// Devolve { ok: true, opcoes, pacote, cep_origem, cep_destino,
// config } ou { ok: false, statusHttp, erro, motivo,
// integracao_configurada, status_integracao }.
async function cotarFreteNacional({
    pool,
    env = process.env,
    fetchImpl = globalThis.fetch,
    cepDestinoBruto,
    itens
}) {
    const cepDestino = cepValido(cepDestinoBruto);
    if (!cepDestino) {
        return {
            ok: false,
            statusHttp: 400,
            erro: 'cep_invalido',
            motivo: 'Informe um CEP de destino válido, com ' +
                '8 dígitos.',
            integracao_configurada: false
        };
    }

    const config = await obterConfigCorreios(pool);
    const status = statusIntegracaoFrete(config, env);

    if (!config.ativo) {
        return {
            ok: false,
            statusHttp: 503,
            erro: 'envio_nacional_desativado',
            motivo: 'O envio nacional está desativado no ' +
                'momento. Você pode retirar na loja ou falar ' +
                'com a gente pelo WhatsApp.',
            integracao_configurada: status.integracao_configurada,
            status_integracao: status.status_integracao,
            provedor_frete_nacional:
                status.provedor_frete_nacional
        };
    }

    if (!status.integracao_configurada) {
        return {
            ok: false,
            statusHttp: 503,
            erro: status.status_integracao,
            motivo: status.motivo,
            integracao_configurada: false,
            status_integracao: status.status_integracao,
            provedor_frete_nacional:
                status.provedor_frete_nacional
        };
    }

    const produtosResultado = await pool.query(
        `SELECT id, nome, preco_centavos, peso_g, altura_cm,
                largura_cm, comprimento_cm
         FROM products
         WHERE id = ANY($1::bigint[])`,
        [itens.map(item => item.produto_id)]
    );
    const porId = new Map(
        produtosResultado.rows.map(produto => [
            String(produto.id), produto
        ])
    );

    const itensComProduto = [];
    for (const item of itens) {
        const produto = porId.get(String(item.produto_id));
        if (!produto) {
            return {
                ok: false,
                statusHttp: 400,
                erro: 'produto_inexistente',
                motivo: 'Um dos produtos não existe mais. ' +
                    'Atualize a sacola e tente de novo.',
                integracao_configurada: true
            };
        }
        itensComProduto.push({
            produto,
            quantidade: item.quantidade
        });
    }

    const { pacote, erro, motivo } = montarPacote(itensComProduto);
    if (erro) {
        return {
            ok: false,
            statusHttp: 422,
            erro,
            motivo,
            integracao_configurada: true
        };
    }

    if (status.provedor_frete_nacional === 'frenet') {
        const valorPedidoCentavos = itensComProduto.reduce(
            (soma, { produto, quantidade }) =>
                soma + (Number(produto.preco_centavos) || 0) *
                    quantidade,
            0
        );

        try {
            const opcoes = await cotarFrenet({
                env,
                fetchImpl,
                config,
                cepDestino,
                pacote,
                valorPedidoCentavos
            });

            if (opcoes.length === 0) {
                return {
                    ok: false,
                    statusHttp: 503,
                    erro: 'cotacao_indisponivel',
                    motivo: 'A Frenet não devolveu Correios PAC ' +
                        'nem SEDEX para este CEP agora. Tente de ' +
                        'novo em instantes ou fale com a loja.',
                    integracao_configurada: true
                };
            }

            return {
                ok: true,
                opcoes,
                pacote,
                cep_origem: config.cep_origem,
                cep_destino: cepDestino,
                config
            };

        } catch (erroChamada) {
            console.error(
                'Erro na cotação da Frenet:', erroChamada.message
            );
            return {
                ok: false,
                statusHttp: 503,
                erro: 'cotacao_indisponivel',
                motivo: 'Não foi possível cotar o envio ' +
                    'nacional agora. Tente de novo em instantes ' +
                    'ou fale com a loja pelo WhatsApp.',
                integracao_configurada: true
            };
        }
    }

    // Provedor alternativo futuro: Correios direto, com o
    // contrato da própria loja.
    const credenciais = credenciaisCorreios(env);
    const servicos = SERVICOS_CORREIOS.map(servico => ({
        ...servico,
        codigo: lerEnv(env, servico.envCodigo) ||
            servico.codigoPadrao
    }));

    try {
        const [precos, prazos] = await Promise.all([
            chamarCorreios(credenciais, fetchImpl, '/preco/v1/nacional', {
                idLote: '1',
                parametrosProduto: servicos.map(servico => ({
                    coProduto: servico.codigo,
                    nuContrato: credenciais.contrato,
                    nuDR: credenciais.dr,
                    cepOrigem: config.cep_origem,
                    cepDestino,
                    psObjeto: String(pacote.peso_g),
                    tpObjeto: '2',
                    comprimento: String(pacote.comprimento_cm),
                    largura: String(pacote.largura_cm),
                    altura: String(pacote.altura_cm)
                }))
            }),
            chamarCorreios(credenciais, fetchImpl, '/prazo/v1/nacional', {
                idLote: '1',
                parametrosPrazo: servicos.map(servico => ({
                    coProduto: servico.codigo,
                    nuContrato: credenciais.contrato,
                    nuDR: credenciais.dr,
                    cepOrigem: config.cep_origem,
                    cepDestino
                }))
            })
        ]);

        const precoPorCodigo = new Map(
            listaDaResposta(precos).map(linha => [
                String(linha.coProduto), linha
            ])
        );
        const prazoPorCodigo = new Map(
            listaDaResposta(prazos).map(linha => [
                String(linha.coProduto), linha
            ])
        );

        const opcoes = [];
        for (const servico of servicos) {
            const linhaPreco = precoPorCodigo.get(servico.codigo);
            const linhaPrazo = prazoPorCodigo.get(servico.codigo);
            const precoCentavos = linhaPreco
                ? precoParaCentavos(
                    linhaPreco.pcFinal ?? linhaPreco.pcProduto
                )
                : null;
            const prazoDias = linhaPrazo
                ? Number(
                    linhaPrazo.prazoEntrega ?? linhaPrazo.prazo
                )
                : NaN;

            if (precoCentavos === null ||
                !Number.isFinite(prazoDias) || prazoDias < 0) {
                continue;
            }

            const prazoTotal = Math.ceil(prazoDias) +
                config.dias_preparo;

            opcoes.push({
                servico: servico.servico,
                metodo: servico.metodo,
                transportadora: 'Correios',
                provedor: 'correios_direto',
                preco_centavos: precoCentavos +
                    config.taxa_embalagem_centavos,
                frete_centavos: precoCentavos +
                    config.taxa_embalagem_centavos,
                taxa_embalagem_centavos:
                    config.taxa_embalagem_centavos,
                prazo_dias_uteis: prazoTotal,
                data_prevista: dataPrevista(prazoTotal)
            });
        }

        if (opcoes.length === 0) {
            return {
                ok: false,
                statusHttp: 503,
                erro: 'cotacao_indisponivel',
                motivo: 'Os Correios não devolveram preço e ' +
                    'prazo para este CEP agora. Tente de novo ' +
                    'em instantes ou fale com a loja.',
                integracao_configurada: true
            };
        }

        return {
            ok: true,
            opcoes,
            pacote,
            cep_origem: config.cep_origem,
            cep_destino: cepDestino,
            config
        };

    } catch (erroChamada) {
        // Log sem segredo e sem dado pessoal: só o tipo da falha.
        console.error(
            'Erro na cotação dos Correios:', erroChamada.message
        );
        return {
            ok: false,
            statusHttp: 503,
            erro: 'cotacao_indisponivel',
            motivo: 'Não foi possível cotar os Correios agora. ' +
                'Tente de novo em instantes ou fale com a loja ' +
                'pelo WhatsApp.',
            integracao_configurada: true
        };
    }
}

module.exports = {
    PROVEDORES_FRETE_NACIONAL,
    SERVICOS_CORREIOS,
    PACOTE_LIMITES,
    credenciaisCorreios,
    temCredenciaisCorreios,
    statusIntegracaoFrete,
    obterConfigCorreios,
    salvarConfigCorreios,
    montarPacote,
    dataPrevista,
    precoParaCentavos,
    precoFrenetParaCentavos,
    servicoCorreiosDaFrenet,
    cotarFreteNacional,
    // Para os testes conferirem cache/expiração do token.
    _cacheToken: cacheToken
};
