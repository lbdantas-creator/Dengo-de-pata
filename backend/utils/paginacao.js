// Paginação e filtro de período das listas da equipe.
//
// Contrato (query string):
// - pagina: 1 em diante (padrão 1);
// - por_pagina: itens por página (padrão e teto variam por lista;
//   pedir acima do teto é ajustado para o teto, não é erro);
// - de / ate: datas AAAA-MM-DD no fuso de Salvador, inclusivas nos
//   dois extremos ("ate" cobre o dia inteiro). Período máximo de
//   366 dias, para a lista não virar despejo da tabela.
//
// Sem nenhum parâmetro, a resposta é a primeira página com o padrão
// da lista — o front atual, que não pagina, continua recebendo os
// itens recentes e ganha o objeto "paginacao" para evoluir.

const { limitesDoDia } = require('./agendamento');

const PERIODO_MAX_DIAS = 366;

function inteiroPositivo(valor) {
    if (typeof valor !== 'string' || !/^\d+$/.test(valor.trim())) {
        return null;
    }
    const numero = Number(valor.trim());
    return Number.isSafeInteger(numero) && numero > 0 ? numero : null;
}

// Devolve { pagina, porPagina, limite, deslocamento } ou { erro }.
function analisarPaginacao(query, { padrao = 50, maximo = 100 } = {}) {
    const bruto = query || {};

    let pagina = 1;
    if (bruto.pagina !== undefined) {
        pagina = inteiroPositivo(bruto.pagina);
        if (!pagina) {
            return { erro: 'Informe a página como número inteiro ' +
                'a partir de 1.' };
        }
    }

    let porPagina = padrao;
    if (bruto.por_pagina !== undefined) {
        porPagina = inteiroPositivo(bruto.por_pagina);
        if (!porPagina) {
            return { erro: 'Informe por_pagina como número inteiro ' +
                'a partir de 1.' };
        }
        porPagina = Math.min(porPagina, maximo);
    }

    return {
        pagina,
        porPagina,
        limite: porPagina,
        deslocamento: (pagina - 1) * porPagina
    };
}

// Devolve { inicio, fim } (fim exclusivo) ou { erro }. Sem de/ate,
// inicio/fim são null (sem filtro).
function analisarPeriodo(query) {
    const bruto = query || {};
    const { de, ate } = bruto;

    if (de === undefined && ate === undefined) {
        return { inicio: null, fim: null };
    }

    const limitesDe = de === undefined ? null : limitesDoDia(de);
    const limitesAte = ate === undefined ? null : limitesDoDia(ate);

    if ((de !== undefined && !limitesDe) ||
        (ate !== undefined && !limitesAte)) {
        return { erro: 'Informe o período como de/ate no formato ' +
            'AAAA-MM-DD.' };
    }

    if (limitesDe && limitesAte && limitesDe.inicio > limitesAte.inicio) {
        return { erro: 'O início do período (de) não pode ser ' +
            'depois do fim (ate).' };
    }

    const inicio = limitesDe ? limitesDe.inicio : null;
    const fim = limitesAte ? limitesAte.fim : null;

    if (inicio && fim &&
        (fim - inicio) / (24 * 60 * 60 * 1000) > PERIODO_MAX_DIAS) {
        return { erro: `O período pode ter no máximo ` +
            `${PERIODO_MAX_DIAS} dias.` };
    }

    return { inicio, fim };
}

// Objeto "paginacao" devolvido junto das listas.
function montarPaginacao({ pagina, porPagina }, total) {
    const totalNumero = Number(total) || 0;
    return {
        pagina,
        por_pagina: porPagina,
        total: totalNumero,
        total_paginas: Math.max(1, Math.ceil(totalNumero / porPagina))
    };
}

module.exports = {
    PERIODO_MAX_DIAS,
    analisarPaginacao,
    analisarPeriodo,
    montarPaginacao
};
