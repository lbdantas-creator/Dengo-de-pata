// CEP: utilitário único da loja.
//
// Regras (correção aprovada pela Ellen em 2026-12-19):
// - Formato: 8 dígitos, com ou sem hífen. No banco e na API o
//   CEP é guardado/devolvido só com dígitos ("40210000"); a
//   forma "40210-000" é só exibição (formatarCep). Leitura
//   aceita as duas formas em qualquer campo CEP.
// - Existência, cidade e UF vêm de consulta real (BrasilAPI
//   CEP v2), com timeout e cache — nunca só da faixa/prefixo:
//   a faixa 40000-001 a 42599-999 é a faixa da cidade de
//   Salvador, mas não garante que o CEP exista (40000-001,
//   por exemplo, é genérico/sem endereço específico).
// - Entrega local por km só atende se o endereço retornado
//   for Salvador/BA. Envio nacional (Frenet/Correios) aceita
//   CEP válido de todo o Brasil.
// - Erros específicos, com código estável para o front:
//   cep_formato, cep_nao_encontrado, cep_fora_salvador,
//   cep_consulta_indisponivel, cep_rota_indisponivel.

const TIMEOUT_MS = 6000;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX_ENTRADAS = 500;

const MENSAGENS_CEP = {
    cep_formato: 'Informe um CEP completo, com 8 dígitos ' +
        '(ex.: 40210-000).',
    cep_nao_encontrado: 'Não encontramos esse CEP. Confira os ' +
        'números e tente de novo.',
    cep_fora_salvador: 'Esse CEP não é de Salvador, então a ' +
        'entrega local por quilômetro não atende. Você pode ' +
        'usar o envio nacional pelos Correios (PAC/SEDEX), ' +
        'retirar na loja ou falar com a gente pelo WhatsApp.',
    cep_consulta_indisponivel: 'Não foi possível consultar ' +
        'esse CEP agora. Tente de novo em instantes ou fale ' +
        'com a loja pelo WhatsApp.',
    cep_rota_indisponivel: 'Encontramos o CEP, mas não foi ' +
        'possível calcular a rota de entrega local agora. ' +
        'Tente o envio nacional pelos Correios ou fale com a ' +
        'loja pelo WhatsApp.'
};

// Limpa um CEP para os 8 dígitos, ou null se o formato não
// fecha. Aceita "40210-000", "40210000" e espaços nas pontas;
// letra ou dígito a menos/a mais é formato inválido.
function limparCep(valor) {
    if (typeof valor !== 'string' && typeof valor !== 'number') {
        return null;
    }
    const texto = String(valor).trim();
    if (!/^\d{5}-?\d{3}$/.test(texto)) {
        return null;
    }
    return texto.replace(/\D/g, '');
}

function formatarCep(cep) {
    const digitos = limparCep(cep);
    return digitos
        ? `${digitos.slice(0, 5)}-${digitos.slice(5)}`
        : null;
}

function normalizarTexto(valor) {
    return String(valor || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
        .toLowerCase();
}

function ehSalvadorBa(endereco) {
    return Boolean(endereco) &&
        normalizarTexto(endereco.cidade) === 'salvador' &&
        String(endereco.uf || '').toUpperCase() === 'BA';
}

async function buscarJsonPadrao(url) {
    const controle = new AbortController();
    const temporizador = setTimeout(
        () => controle.abort(), TIMEOUT_MS
    );
    try {
        const resposta = await fetch(url, {
            signal: controle.signal,
            headers: { Accept: 'application/json' }
        });
        if (!resposta.ok) {
            const erro = new Error(
                `consulta de CEP respondeu ${resposta.status}`
            );
            erro.status = resposta.status;
            throw erro;
        }
        return await resposta.json();
    } finally {
        clearTimeout(temporizador);
    }
}

// Cache de consultas por CEP (só sucesso e não-encontrado;
// falha de rede não fica guardada), por fonte de consulta:
// em produção é sempre a mesma; nos testes, cada mock tem o
// seu cache e um cenário não vaza para o outro.
const cachesPorFonte = new WeakMap();
const cachePadrao = new Map();

function cacheDaFonte(buscar) {
    if (!buscar) return cachePadrao;
    if (!cachesPorFonte.has(buscar)) {
        cachesPorFonte.set(buscar, new Map());
    }
    return cachesPorFonte.get(buscar);
}

function lerCache(cache, cep) {
    const entrada = cache.get(cep);
    if (!entrada) return null;
    if (entrada.expiraEm <= Date.now()) {
        cache.delete(cep);
        return null;
    }
    cache.delete(cep);
    cache.set(cep, entrada);
    return entrada.resultado;
}

function gravarCache(cache, cep, resultado) {
    cache.delete(cep);
    cache.set(cep, {
        resultado,
        expiraEm: Date.now() + CACHE_TTL_MS
    });
    while (cache.size > CACHE_MAX_ENTRADAS) {
        cache.delete(cache.keys().next().value);
    }
}

function erroCep(codigo) {
    return { ok: false, codigo, erro: MENSAGENS_CEP[codigo] };
}

// Consulta um CEP na BrasilAPI (v2). Devolve:
// - { ok: true, endereco: { cep, cep_formatado, rua, bairro,
//     cidade, uf, latitude, longitude } } (rua/bairro e
//     coordenadas podem vir null);
// - { ok: false, codigo: 'cep_formato' |
//     'cep_nao_encontrado' | 'cep_consulta_indisponivel', erro }.
// CEP que a fonte devolve sem cidade/UF, ou só com a cidade
// genérica sem logradouro e sem coordenadas (ex.: 40000-001),
// é tratado como não encontrado: não é endereço entregável.
async function consultarCep(cepBruto, { buscarJson } = {}) {
    const cep = limparCep(cepBruto);
    if (!cep) {
        return erroCep('cep_formato');
    }

    const cache = cacheDaFonte(buscarJson);
    const emCache = lerCache(cache, cep);
    if (emCache) {
        return emCache;
    }

    const buscar = buscarJson || buscarJsonPadrao;
    let dados;
    try {
        dados = await buscar(
            `https://brasilapi.com.br/api/cep/v2/${cep}`
        );
    } catch (erro) {
        const naoEncontrado = erro.status === 404 ||
            /404|not found|nao encontrado|não encontrado/i
                .test(erro.message || '');
        if (naoEncontrado) {
            const resultado = erroCep('cep_nao_encontrado');
            gravarCache(cache, cep, resultado);
            return resultado;
        }
        return erroCep('cep_consulta_indisponivel');
    }

    const cidade = dados && (dados.city || dados.cidade);
    const uf = dados && (dados.state || dados.uf);
    const rua = dados && (dados.street || dados.rua) || null;
    const bairro = dados &&
        (dados.neighborhood || dados.bairro) || null;
    const coordenadas = dados && dados.location &&
        dados.location.coordinates;
    const latitude = coordenadas
        ? Number(coordenadas.latitude)
        : NaN;
    const longitude = coordenadas
        ? Number(coordenadas.longitude)
        : NaN;
    const temCoordenadas =
        Number.isFinite(latitude) && latitude !== 0 &&
        Math.abs(latitude) <= 90 &&
        Number.isFinite(longitude) && longitude !== 0 &&
        Math.abs(longitude) <= 180;

    if (!cidade || !uf || (!rua && !bairro && !temCoordenadas)) {
        const resultado = erroCep('cep_nao_encontrado');
        gravarCache(cache, cep, resultado);
        return resultado;
    }

    const resultado = {
        ok: true,
        endereco: {
            cep,
            cep_formatado: formatarCep(cep),
            rua: rua || null,
            bairro: bairro || null,
            cidade,
            uf: String(uf).toUpperCase(),
            latitude: temCoordenadas ? latitude : null,
            longitude: temCoordenadas ? longitude : null
        }
    };
    gravarCache(cache, cep, resultado);
    return resultado;
}

module.exports = {
    MENSAGENS_CEP,
    limparCep,
    formatarCep,
    ehSalvadorBa,
    consultarCep,
};
