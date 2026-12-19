// Frete por quilômetro da Dengo de Pata.
//
// Regra aprovada pela dona: sai o frete fixo por zona de CEP e entra
//   frete = valor base + valor por km x distância de carro
// com padrão R$ 8,00 de base + R$ 1,50/km, a partir do Shopping Barra
// (Av. Centenário, 2992, Salvador). Base, valor por km e coordenadas
// da loja ficam em store_settings e só o dono altera (frete é preço).
//
// Como a distância é obtida:
// 1. O CEP é consultado de verdade (utils/cep.js, BrasilAPI):
//    formato, existência, cidade e UF. A entrega local só
//    atende se o endereço retornado for Salvador/BA — a faixa
//    de CEP da cidade não decide sozinha, e CEP genérico sem
//    endereço (ex.: 40000-001) é "não encontrado".
// 2. Coordenadas do CEP: as da BrasilAPI quando houver; sem
//    elas, geocodifica logradouro/bairro/cidade/UF no Photon
//    (OpenStreetMap, mesmo padrão do mapa da loja).
// 3. Rota de carro loja -> CEP: OSRM público
//    (https://router.project-osrm.org/route/v1/driving/{lng},{lat};{lng},{lat}),
//    routes[0].distance em metros e routes[0].duration em segundos.
//
// Erros são específicos, com código estável para o front
// (cep_formato, cep_nao_encontrado, cep_fora_salvador,
// cep_consulta_indisponivel, cep_rota_indisponivel) — nunca
// inventamos um frete nem uma distância. Distância de rota
// acima de 80 km é rota absurda para dentro de Salvador:
// vira cep_rota_indisponivel, oferecendo Correios/WhatsApp.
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

const {
    limparCep,
    consultarCep,
    ehSalvadorBa,
    MENSAGENS_CEP
} = require('./cep');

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

    // Coordenadas do endereço: as da consulta do CEP ou, sem
    // elas, geocodificação do logradouro/bairro no Photon.
    // Devolve { latitude, longitude } ou null.
    async function geocodificar(endereco) {
        const busca = [
            endereco.rua, endereco.bairro,
            endereco.cidade, endereco.uf, 'Brasil'
        ].filter(Boolean).join(', ');

        const dados = await buscarJson(
            'https://photon.komoot.io/api/?limit=1&q=' +
            encodeURIComponent(busca)
        );
        const feature = dados && Array.isArray(dados.features) &&
            dados.features[0];
        const coordenadas = feature && feature.geometry &&
            feature.geometry.coordinates;
        const longitude = coordenadas ? Number(coordenadas[0]) : NaN;
        const latitude = coordenadas ? Number(coordenadas[1]) : NaN;

        if (!Number.isFinite(latitude) || latitude === 0 ||
            Math.abs(latitude) > 90 ||
            !Number.isFinite(longitude) || longitude === 0 ||
            Math.abs(longitude) > 180) {
            return null;
        }

        return { latitude, longitude };
    }

    // Rota loja -> endereço já consultado e confirmado em
    // Salvador. Lança erro com codigo cep_rota_indisponivel em
    // qualquer falha de geocodificação/rota.
    async function buscarRota(endereco, config) {
        const chave =
            `${endereco.cep}|${config.loja_latitude}|` +
            config.loja_longitude;
        const emCache = lerCache(chave);

        if (emCache) {
            return emCache;
        }

        let coordenadas = endereco.latitude !== null
            ? {
                latitude: endereco.latitude,
                longitude: endereco.longitude
            }
            : null;

        if (!coordenadas) {
            try {
                coordenadas = await geocodificar(endereco);
            } catch {
                coordenadas = null;
            }
        }

        if (!coordenadas) {
            const erro = new Error('CEP sem coordenadas');
            erro.codigo = 'cep_rota_indisponivel';
            throw erro;
        }

        let dadosRota;
        try {
            dadosRota = await buscarJson(
                'https://router.project-osrm.org/route/v1/driving/' +
                `${config.loja_longitude},${config.loja_latitude};` +
                `${coordenadas.longitude},${coordenadas.latitude}` +
                '?overview=false'
            );
        } catch {
            const erro = new Error('Rota indisponível no OSRM');
            erro.codigo = 'cep_rota_indisponivel';
            throw erro;
        }

        const rota = dadosRota &&
            Array.isArray(dadosRota.routes) &&
            dadosRota.routes[0];
        const distanciaMetros = rota ? Number(rota.distance) : NaN;
        const duracaoSegundos = rota ? Number(rota.duration) : NaN;

        if ((dadosRota && dadosRota.code &&
                dadosRota.code !== 'Ok') ||
            !Number.isFinite(distanciaMetros) || distanciaMetros < 0 ||
            !Number.isFinite(duracaoSegundos) || duracaoSegundos < 0) {
            const erro = new Error('Rota inválida no OSRM');
            erro.codigo = 'cep_rota_indisponivel';
            throw erro;
        }

        const resultado = { distanciaMetros, duracaoSegundos };
        gravarCache(chave, resultado);
        return resultado;
    }

    // Cota o frete local para um CEP (com ou sem hífen).
    // Devolve um de:
    // - { atende: true, frete_centavos, prazo_min, distancia_km,
    //     endereco, frete: {...}, origem }
    // - { atende: false, codigo, erro, mensagem } com codigo em
    //   cep_formato | cep_nao_encontrado | cep_fora_salvador |
    //   cep_consulta_indisponivel | cep_rota_indisponivel
    async function cotarFreteKm(cepBruto, freteConfig) {
        const cep = limparCep(cepBruto);
        if (!cep) {
            return {
                atende: false,
                codigo: 'cep_formato',
                erro: MENSAGENS_CEP.cep_formato,
                mensagem: MENSAGENS_CEP.cep_formato
            };
        }

        const consulta = await consultarCep(cep, { buscarJson });
        if (!consulta.ok) {
            return {
                atende: false,
                codigo: consulta.codigo,
                erro: consulta.erro,
                mensagem: consulta.erro
            };
        }

        if (!ehSalvadorBa(consulta.endereco)) {
            return {
                atende: false,
                codigo: 'cep_fora_salvador',
                erro: MENSAGENS_CEP.cep_fora_salvador,
                mensagem: MENSAGENS_CEP.cep_fora_salvador,
                endereco: consulta.endereco
            };
        }

        const config = normalizarConfigFrete(freteConfig);

        let rota;
        try {
            rota = await buscarRota(consulta.endereco, config);
        } catch (erro) {
            const codigo = erro.codigo || 'cep_rota_indisponivel';
            return {
                atende: false,
                codigo,
                erro: MENSAGENS_CEP[codigo],
                mensagem: MENSAGENS_CEP[codigo],
                endereco: consulta.endereco
            };
        }

        const distanciaKmExata = rota.distanciaMetros / 1000;

        if (distanciaKmExata > DISTANCIA_MAXIMA_KM) {
            return {
                atende: false,
                codigo: 'cep_rota_indisponivel',
                erro: MENSAGENS_CEP.cep_rota_indisponivel,
                mensagem: MENSAGENS_CEP.cep_rota_indisponivel,
                endereco: consulta.endereco
            };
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
            endereco: consulta.endereco,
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
    FRETE_BASE_PADRAO_CENTAVOS,
    FRETE_POR_KM_PADRAO_CENTAVOS,
    LOJA_LATITUDE_PADRAO,
    LOJA_LONGITUDE_PADRAO,
    ORIGEM_ENTREGA,
    DISTANCIA_MAXIMA_KM
};
