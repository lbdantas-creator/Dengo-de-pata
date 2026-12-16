// Modalidade e grade de horários de cada veterinário.
//
// Regras definidas pela dona:
// - cada veterinário atende presencial, por teleconsulta ou nos
//   dois formatos (modalidade: 'presencial', 'teleconsulta' ou
//   'ambos'); quem atende nos dois, o cliente escolhe o formato ao
//   agendar (modalidade_consulta: 'presencial' ou 'teleconsulta');
// - cada veterinário tem a própria grade de horários da consulta,
//   guardada em horarios (JSONB) como objeto dia -> lista de horas
//   cheias de início: {"1":[8,9,10],"2":[...]} com 1 = segunda e
//   6 = sábado (domingo não tem atendimento);
// - grade vazia ({}) significa a grade padrão da loja, de segunda
//   a sábado das 08:00 às 17:00 — é o caso da veterinária que já
//   estava cadastrada antes desta entrega, que continua atendendo
//   como sempre, sem a dona precisar preencher nada;
// - grade preenchida vale só para os dias/horas listados: dia que
//   não aparece (ou aparece com lista vazia) é dia sem atendimento
//   daquele veterinário.
//
// As horas são sempre horas cheias de início entre 8 e 17, no fuso
// de Salvador (America/Bahia), como o resto do agendamento.

const MODALIDADES_VETERINARIO = ['presencial', 'teleconsulta', 'ambos'];
const MODALIDADES_CONSULTA = ['presencial', 'teleconsulta'];

// Grade padrão (horarios = {}): segunda a sábado, 08:00 às 17:00.
const HORAS_GRADE_PADRAO = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17];

const HORA_MINIMA = 8;
const HORA_MAXIMA = 17;

// Valida e normaliza a grade enviada pela dona. Devolve { valor }
// com o objeto pronto para gravar (dias "1" a "6", horas inteiras
// de 8 a 17, sem repetir e em ordem crescente) ou { erro } com a
// mensagem para a tela. Lista vazia num dia é aceita e mantida:
// é o jeito explícito de dizer "neste dia ele não atende".
function validarHorariosVeterinario(horarios) {
    if (!horarios || typeof horarios !== 'object' ||
        Array.isArray(horarios)) {
        return {
            erro: 'Informe os horários do veterinário como objeto ' +
                'dia -> lista de horas (ex.: {"1":[8,9,10]}, com ' +
                '1 = segunda e 6 = sábado), ou {} para a grade ' +
                'padrão de segunda a sábado, das 08:00 às 17:00.'
        };
    }

    const valor = {};

    for (const [dia, horas] of Object.entries(horarios)) {
        if (!/^[1-6]$/.test(dia)) {
            return {
                erro: 'Os dias dos horários vão de 1 (segunda) a ' +
                    '6 (sábado); domingo não tem atendimento.'
            };
        }

        if (!Array.isArray(horas) ||
            horas.some(hora => !Number.isInteger(hora) ||
                hora < HORA_MINIMA || hora > HORA_MAXIMA)) {
            return {
                erro: 'As horas de atendimento são horas cheias ' +
                    'de início, inteiras de 8 a 17 (ex.: [8, 9, 10] ' +
                    'para 08:00, 09:00 e 10:00).'
            };
        }

        valor[dia] = [...new Set(horas)].sort((a, b) => a - b);
    }

    return { valor };
}

// Horas de início em que o veterinário atende num dia da semana
// (0 = domingo ... 6 = sábado). Grade vazia/ausente é a grade
// padrão de segunda a sábado; grade preenchida vale só para os
// dias listados. Domingo nunca tem atendimento.
function horasDoVeterinarioNoDia(horarios, diaSemana) {
    if (diaSemana === 0) {
        return [];
    }

    const grade = horarios && typeof horarios === 'object' &&
        !Array.isArray(horarios)
        ? horarios
        : {};

    if (Object.keys(grade).length === 0) {
        return [...HORAS_GRADE_PADRAO];
    }

    const horas = grade[String(diaSemana)];

    if (!Array.isArray(horas)) {
        return [];
    }

    return horas
        .filter(hora => Number.isInteger(hora) &&
            hora >= HORA_MINIMA && hora <= HORA_MAXIMA)
        .sort((a, b) => a - b);
}

// Dia da semana (0 = domingo) de uma data "AAAA-MM-DD", sem
// depender do fuso do servidor: a data do calendário tem o mesmo
// dia da semana em qualquer fuso.
function diaSemanaDaData(dataTexto) {
    const [ano, mes, dia] = dataTexto.trim().split('-').map(Number);
    return new Date(Date.UTC(ano, mes - 1, dia)).getUTCDay();
}

// Dia da semana e hora de um instante, vistos de Salvador — é
// assim que a grade do veterinário é conferida ao agendar.
function diaSemanaEHoraEmSalvador(data) {
    const partes = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/Bahia',
        weekday: 'short',
        hour: '2-digit',
        hourCycle: 'h23'
    }).formatToParts(data);

    const valor = {};
    for (const parte of partes) {
        valor[parte.type] = parte.value;
    }

    const diasSemana = {
        Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6
    };

    return {
        diaSemana: diasSemana[valor.weekday],
        hora: Number(valor.hour)
    };
}

// Confere a modalidade escolhida pelo cliente contra a do
// veterinário. Devolve { valor } com a modalidade_consulta para
// gravar ou { erro }:
// - veterinário 'ambos': o cliente precisa escolher 'presencial'
//   ou 'teleconsulta';
// - veterinário de modalidade fixa: a escolha pode vir omitida
//   (grava a dele) ou igual à dele; diferente é recusada.
function validarModalidadeConsulta(modalidadeVeterinario, escolhida) {
    const informou = escolhida !== undefined && escolhida !== null &&
        escolhida !== '';

    if (informou && !MODALIDADES_CONSULTA.includes(escolhida)) {
        return {
            erro: 'Escolha a modalidade da consulta: presencial ' +
                'ou teleconsulta.'
        };
    }

    if (modalidadeVeterinario === 'ambos') {
        if (!informou) {
            return {
                erro: 'Este veterinário atende presencial e por ' +
                    'teleconsulta. Escolha a modalidade da consulta.'
            };
        }

        return { valor: escolhida };
    }

    const fixa = MODALIDADES_CONSULTA.includes(modalidadeVeterinario)
        ? modalidadeVeterinario
        : 'presencial';

    if (informou && escolhida !== fixa) {
        return {
            erro: fixa === 'presencial'
                ? 'Este veterinário atende só presencial. ' +
                    'Escolha outro veterinário para teleconsulta.'
                : 'Este veterinário atende só por teleconsulta. ' +
                    'Escolha outro veterinário para atendimento ' +
                    'presencial.'
        };
    }

    return { valor: fixa };
}

module.exports = {
    MODALIDADES_VETERINARIO,
    MODALIDADES_CONSULTA,
    HORAS_GRADE_PADRAO,
    validarHorariosVeterinario,
    horasDoVeterinarioNoDia,
    diaSemanaDaData,
    diaSemanaEHoraEmSalvador,
    validarModalidadeConsulta
};
