// Frete por quilômetro da Dengo de Pata.
//
// Regra aprovada pela dona: sai o frete fixo por zona de CEP e entra
//   frete = valor base + valor por km x distância de carro
// com padrão R$ 8,00 de base + R$ 1,50/km, a partir do Shopping Barra
// (Av. Centenário, 2992, Salvador). Base, valor por km e coordenadas
// da loja ficam em store_settings e só o dono altera (frete é preço).
//
// Como a distância é obtida:
// 1. Limite de atendimento: só Salvador — prefixo de 3 dígitos do CEP
//    entre 400 e 425 inclusive. Fora disso, nem chamamos API externa.
// 2. Coordenadas do CEP: BrasilAPI
//    (https://brasilapi.com.br/api/cep/v2/{cep}), em
//    location.coordinates (latitude/longitude como strings).
// 3. Rota de carro loja -> CEP: OSRM público
//    (https://router.project-osrm.org/route/v1/driving/{lng},{lat};{lng},{lat}),
//    routes[0].distance em metros e routes[0].duration em segundos.
// As duas APIs foram verificadas funcionando em 2026-12-16.
//
// Se qualquer etapa externa falhar (rede, CEP sem coordenadas, rota
// inválida), a cotação devolve o erro tipado
// { atende: false, erro: 'cotacao_indisponivel' } — nunca inventamos
// um frete. Distância de rota acima de 80 km é tratada como fora da
// área: dentro de Salvador (400–425) isso só acontece com coordenada
// errada da base de CEPs ou rota absurda, e cobrar por ela seria pior
// do que pedir para a cliente falar com a loja.
//
// Conta e arredondamento:
// - distancia_km (exibição e gravação no pedido): km da rota
//   arredondado a 2 casas;
// - valor_distancia_centavos = Math.round(por_km_centavos x km exato
//   da rota) — o km exato, não o arredondado, para o preço não pular
//   de centavo por causa da exibição;
// - frete_centavos = base_centavos + valor_distancia_centavos.
// Prazo estimado: duração da rota + 30 min de preparo, arredondado
// para cima em múltiplos de 15 min, com mínimo de 60 min.
//
// buscarJson(url) -> json é injetável para os testes mockarem as APIs
// externas (nenhum teste chama rede de verdade). O padrão usa o fetch
// global com timeout de ~6 s por chamada.
//
// Cache: distância/duração por CEP + coordenadas da loja, em memória,
// TTL de 24 h e teto de 500 entradas (sai a mais antiga). O preço é
// recalculado a cada cotação, então editar base/por km vale na hora,
// sem esperar o cache vencer; trocar as coordenadas da loja muda a
// chave e força rota nova.

const FRETE_BASE_PADRAO_CENTAVOS = 800;
const FRETE_POR_KM_PADRAO_CENTAVOS = 150;
// Coordenadas aproximadas do Shopping Barra (Av. Centenário, 2992,
// Salvador/BA), ponto de retirada e origem das entregas.
const LOJA_LATITUDE_PADRAO = -13.0068;
const LOJA_LONGITUDE_PADRAO = -38.5247;
const ORIGEM_ENTREGA = 'Shopping Barra, Salvador';

const PREFIXO_CEP_SALVADOR_MIN = 400;
const PREFIXO_CEP_SALVADOR_MAX = 425;
const DISTANCIA_MAXIMA_KM = 80;
const PREPARO_MIN = 30;
const PRAZO_MINIMO_MIN = 60;
const TIMEOUT_MS = 6000;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX_ENTRADAS = 500;

function inteiroNaoNegativo(valor, padrao) {
    const numero = Number(valor);
    return Number.isInteger(numero) && numero >= 0 ? numero : padrao;
}

function coordenadaValida(valor, min, max, padrao) {
    const numero = Number(valor);
    return Number.isFinite(numero) && numero >= min && numero <= max
        ? numero
        : padrao;
}

// Normaliza a configuração de frete vinda do banco (ou ausente, em
// banco pré-migração 006) para valores sempre utilizáveis.
function normalizarConfigFrete(frete) {
    const dados = frete || {};

    return {
        base_centavos: inteiroNaoNegativo(
            dados.base_centavos, FRETE_BASE_PADRAO_CENTAVOS
        ),
        por_km_centavos: inteiroNaoNegativo(
            dados.por_km_centavos, FRETE_POR_KM_PADRAO_CENTAVOS
        ),
        loja_latitude: coordenadaValida(
            dados.loja_latitude, -90, 90, LOJA_LATITUDE_PADRAO
        ),
        loja_longitude: coordenadaValida(
            dados.loja_longitude, -180, 180, LOJA_LONGITUDE_PADRAO
        )
    };
}

// Só Salvador: prefixo de 3 dígitos entre 400 e 425 inclusive.
function cepDeSalvador(cep) {
    if (typeof cep !== 'string' || !/^[0-9]{8}$/.test(cep)) {
        return false;
    }

    const prefixo = Number(cep.slice(0, 3));
    return prefixo >= PREFIXO_CEP_SALVADOR_MIN &&
        prefixo <= PREFIXO_CEP_SALVADOR_MAX;
}

async function buscarJsonPadrao(url) {
    const controle = new AbortController();
    const temporizador = setTimeout(() => controle.abort(), TIMEOUT_MS);

    try {
        const resposta = await fetch(url, { signal: controle.signal });

        if (!resposta.ok) {
            throw new Error(`API externa respondeu ${resposta.status}`);
        }

        return await resposta.json();
    } finally {
        clearTimeout(temporizador);
    }
}

// Cria um cotador com cache próprio. O app cria um só e compartilha
// entre a cotação pública e a criação de pedido, para o pedido
// reaproveitar a distância já cotada para o mesmo CEP.
function criarCotadorFrete({ buscarJson = buscarJsonPadrao } = {}) {
    const cache = new Map();

    function lerCache(chave) {
        const entrada = cache.get(chave);

        if (!entrada) {
            return null;
        }

        if (entrada.expiraEm <= Date.now()) {
            cache.delete(chave);
            return null;
        }

        // Renova a posição: quem é usado fica, o teto corta o resto.
        cache.delete(chave);
        cache.set(chave, entrada);
        return entrada;
    }

    function gravarCache(chave, rota) {
        cache.delete(chave);
        cache.set(chave, {
            ...rota,
            expiraEm: Date.now() + CACHE_TTL_MS
        });

        while (cache.size > CACHE_MAX_ENTRADAS) {
            cache.delete(cache.keys().next().value);
        }
    }

    // Distância (metros) e duração (segundos) da rota loja -> CEP,
    // do cache ou das APIs externas. Lança em qualquer falha externa;
    // quem chama traduz para cotacao_indisponivel.
    async function buscarRota(cep, config) {
        const chave =
            `${cep}|${config.loja_latitude}|${config.loja_longitude}`;
        const emCache = lerCache(chave);

        if (emCache) {
            return emCache;
        }

        const dadosCep = await buscarJson(
            `https://brasilapi.com.br/api/cep/v2/${cep}`
        );
        const coordenadas = dadosCep &&
            dadosCep.location &&
            dadosCep.location.coordinates;
        const latitude = coordenadas
            ? Number(coordenadas.latitude)
            : NaN;
        const longitude = coordenadas
            ? Number(coordenadas.longitude)
            : NaN;

        if (!Number.isFinite(latitude) || latitude < -90 ||
            latitude > 90 || latitude === 0 ||
            !Number.isFinite(longitude) || longitude < -180 ||
            longitude > 180 || longitude === 0) {
            throw new Error('CEP sem coordenadas na BrasilAPI');
        }

        const dadosRota = await buscarJson(
            'https://router.project-osrm.org/route/v1/driving/' +
            `${config.loja_longitude},${config.loja_latitude};` +
            `${longitude},${latitude}?overview=false`
        );
        const rota = dadosRota &&
            Array.isArray(dadosRota.routes) &&
            dadosRota.routes[0];
        const distanciaMetros = rota ? Number(rota.distance) : NaN;
        const duracaoSegundos = rota ? Number(rota.duration) : NaN;

        if ((dadosRota && dadosRota.code &&
                dadosRota.code !== 'Ok') ||
            !Number.isFinite(distanciaMetros) || distanciaMetros < 0 ||
            !Number.isFinite(duracaoSegundos) || duracaoSegundos < 0) {
            throw new Error('Rota inválida no OSRM');
        }

        const resultado = { distanciaMetros, duracaoSegundos };
        gravarCache(chave, resultado);
        return resultado;
    }

    // Cota o frete para um CEP de 8 dígitos já validado.
    // Devolve um de:
    // - { atende: true, frete_centavos, prazo_min, distancia_km,
    //     frete: { base_centavos, por_km_centavos, distancia_km,
    //              valor_distancia_centavos }, origem }
    // - { atende: false, motivo: 'fora_da_area' }
    // - { atende: false, erro: 'cotacao_indisponivel' }
    async function cotarFreteKm(cep, freteConfig) {
        if (!cepDeSalvador(cep)) {
            return { atende: false, motivo: 'fora_da_area' };
        }

        const config = normalizarConfigFrete(freteConfig);

        let rota;

        try {
            rota = await buscarRota(cep, config);
        } catch (erro) {
            return { atende: false, erro: 'cotacao_indisponivel' };
        }

        const distanciaKmExata = rota.distanciaMetros / 1000;

        if (distanciaKmExata > DISTANCIA_MAXIMA_KM) {
            return { atende: false, motivo: 'fora_da_area' };
        }

        const distanciaKm = Math.round(distanciaKmExata * 100) / 100;
        const valorDistanciaCentavos = Math.round(
            config.por_km_centavos * distanciaKmExata
        );
        const prazoMin = Math.max(
            PRAZO_MINIMO_MIN,
            Math.ceil((rota.duracaoSegundos / 60 + PREPARO_MIN) / 15) * 15
        );

        return {
            atende: true,
            frete_centavos: config.base_centavos + valorDistanciaCentavos,
            prazo_min: prazoMin,
            distancia_km: distanciaKm,
            frete: {
                base_centavos: config.base_centavos,
                por_km_centavos: config.por_km_centavos,
                distancia_km: distanciaKm,
                valor_distancia_centavos: valorDistanciaCentavos
            },
            origem: ORIGEM_ENTREGA
        };
    }

    return cotarFreteKm;
}

module.exports = {
    criarCotadorFrete,
    normalizarConfigFrete,
    cepDeSalvador,
    FRETE_BASE_PADRAO_CENTAVOS,
    FRETE_POR_KM_PADRAO_CENTAVOS,
    LOJA_LATITUDE_PADRAO,
    LOJA_LONGITUDE_PADRAO,
    ORIGEM_ENTREGA,
    DISTANCIA_MAXIMA_KM
};
