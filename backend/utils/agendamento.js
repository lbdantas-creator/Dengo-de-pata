// Regras de agendamento da Dengo de Pata.
//
// Padrões definidos pela dona do negócio:
// - atendimento de segunda a sábado, com inícios de hora em hora
//   das 08:00 às 17:00 (o atendimento termina até as 18:00);
// - um agendamento ativo por serviço em cada horário;
// - o cliente pode cancelar até 2 horas antes;
// - Táxi Pet e Hospedagem ficam para uma entrega futura, porque precisam
//   de endereços e período, não só de data e hora.
//
// Todos os horários são avaliados no fuso de Salvador (America/Bahia),
// nunca pelo relógio do servidor, que pode estar em outro fuso (o Render,
// por exemplo, roda em UTC).

const FUSO_HORARIO = 'America/Bahia';

// Serviços canônicos de agendamento (os da tabela aprovada). Serviço
// novo cadastrado pela dona na Central também é agendável: a rota
// confere o nome na tabela services (ativo) além desta lista.
const SERVICOS_AGENDAMENTO = [
    'Banho',
    'Tosa',
    'Banho e tosa',
    'Tosa higiênica',
    'Hidratação e estética',
    'Consulta veterinária',
    'Vacinação',
    'Creche/Day Care',
    'Adestramento'
];

// O site já chamou a consulta de "Atendimento veterinário"; aceitamos o
// nome antigo e guardamos sempre o nome canônico.
const ALIASES_SERVICO = {
    'Atendimento veterinário': 'Consulta veterinária'
};

const STATUS_AGENDAMENTO = [
    'aguardando_confirmacao',
    'confirmado',
    'concluido',
    'cancelado'
];

// Transições permitidas pela equipe. "concluido" e "cancelado" são finais:
// um agendamento encerrado não volta a andar, cria-se outro.
const TRANSICOES_STATUS = {
    aguardando_confirmacao: ['confirmado', 'cancelado'],
    confirmado: ['concluido', 'cancelado'],
    concluido: [],
    cancelado: []
};

// Primeiro e último horário de início, na hora local de Salvador.
const HORA_INICIO = 8;
const HORA_ULTIMO_INICIO = 17;

// Prazo mínimo para o cliente cancelar, em milissegundos (2 horas).
const PRAZO_CANCELAMENTO_MS = 2 * 60 * 60 * 1000;

// Normaliza o nome do serviço ou devolve null se ele não for agendável.
function normalizarServico(servico) {
    if (typeof servico !== 'string') {
        return null;
    }

    const nome = servico.trim();

    if (SERVICOS_AGENDAMENTO.includes(nome)) {
        return nome;
    }

    return ALIASES_SERVICO[nome] || null;
}

// Descobre a diferença entre o fuso de Salvador e o UTC num dado instante,
// em milissegundos. Salvador não tem horário de verão desde 2019, mas
// calcular pela Intl evita deixar um "-03:00" fixo escondido no código.
function deslocamentoFuso(instante) {
    const partes = new Intl.DateTimeFormat('en-US', {
        timeZone: FUSO_HORARIO,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23'
    }).formatToParts(instante);

    const valor = {};
    for (const parte of partes) {
        valor[parte.type] = Number(parte.value);
    }

    const comoSeFosseUtc = Date.UTC(
        valor.year,
        valor.month - 1,
        valor.day,
        valor.hour,
        valor.minute,
        valor.second
    );

    // O instante é truncado aos segundos porque a formatação não traz
    // milissegundos; sem isso a diferença sairia "quebrada".
    const instanteSemMs = Math.floor(instante.getTime() / 1000) * 1000;

    return comoSeFosseUtc - instanteSemMs;
}

// Converte um horário de parede de Salvador ("2026-12-21 10:00" lá) no
// instante correspondente.
function instanteEmSalvador(ano, mes, dia, hora, minuto) {
    const chuteUtc = Date.UTC(ano, mes - 1, dia, hora, minuto);
    const deslocamento = deslocamentoFuso(new Date(chuteUtc));

    return new Date(chuteUtc - deslocamento);
}

// Lê a data/hora enviada pelo cliente.
//
// Aceita ISO com fuso ("2026-12-21T13:00:00.000Z" ou com "-03:00") e
// também sem fuso ("2026-12-21T10:00:00"), que é interpretado como horário
// de Salvador — é assim que um <input type="datetime-local"> se comporta
// para quem está na Bahia.
//
// Devolve { data, partes } ou null se o texto não for uma data válida.
// "partes" traz dia da semana (0 = domingo) e hora/minuto em Salvador.
function interpretarDataHora(valor) {
    if (typeof valor !== 'string') {
        return null;
    }

    const texto = valor.trim();
    const casamento = texto.match(
        /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/
    );

    if (!casamento) {
        return null;
    }

    const [, ano, mes, dia, hora, minuto, segundo, fuso] = casamento;
    const numeros = [ano, mes, dia, hora, minuto].map(Number);
    const segundos = segundo === undefined ? 0 : Number(segundo);

    if (segundos !== 0) {
        return null;
    }

    let data;

    if (fuso) {
        data = new Date(texto.replace(' ', 'T'));

        if (Number.isNaN(data.getTime())) {
            return null;
        }
    } else {
        data = instanteEmSalvador(...numeros);

        // Confere se a data existe mesmo (ex.: 31 de fevereiro viraria
        // 3 de março na conversão e precisa ser rejeitado).
        const volta = partesEmSalvador(data);

        if (
            volta.ano !== numeros[0] ||
            volta.mes !== numeros[1] ||
            volta.dia !== numeros[2] ||
            volta.hora !== numeros[3] ||
            volta.minuto !== numeros[4]
        ) {
            return null;
        }
    }

    return { data, partes: partesEmSalvador(data) };
}

// Extrai ano/mês/dia/hora/minuto e dia da semana de um instante, vistos
// de Salvador.
function partesEmSalvador(data) {
    const partes = new Intl.DateTimeFormat('en-US', {
        timeZone: FUSO_HORARIO,
        weekday: 'short',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23'
    }).formatToParts(data);

    const valor = {};
    for (const parte of partes) {
        valor[parte.type] = parte.value;
    }

    const diasSemana = {
        Sun: 0,
        Mon: 1,
        Tue: 2,
        Wed: 3,
        Thu: 4,
        Fri: 5,
        Sat: 6
    };

    return {
        ano: Number(valor.year),
        mes: Number(valor.month),
        dia: Number(valor.day),
        hora: Number(valor.hour),
        minuto: Number(valor.minute),
        diaSemana: diasSemana[valor.weekday]
    };
}

// Valida um horário de agendamento. Devolve { data } quando está tudo
// certo ou { erro } com a mensagem para o cliente.
function validarHorarioAgendamento(valor, agora = new Date()) {
    const interpretado = interpretarDataHora(valor);

    if (!interpretado) {
        return {
            erro: 'Informe uma data e um horário válidos, em ponto ' +
                '(ex.: 2026-12-21T10:00:00).'
        };
    }

    const { data, partes } = interpretado;

    if (data.getTime() <= agora.getTime()) {
        return { erro: 'Escolha um horário no futuro.' };
    }

    if (partes.diaSemana === 0) {
        return {
            erro: 'Não atendemos aos domingos. Escolha de segunda a sábado.'
        };
    }

    if (
        partes.minuto !== 0 ||
        partes.hora < HORA_INICIO ||
        partes.hora > HORA_ULTIMO_INICIO
    ) {
        return {
            erro: 'Os horários de início são de hora em hora, ' +
                'das 08:00 às 17:00.'
        };
    }

    return { data };
}

// Limites [início, fim) de um dia em Salvador, para filtrar a agenda da
// equipe por data ("2026-12-21"). Devolve null se a data for inválida.
function limitesDoDia(dataTexto) {
    if (typeof dataTexto !== 'string') {
        return null;
    }

    const casamento = dataTexto.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);

    if (!casamento) {
        return null;
    }

    const [ano, mes, dia] = casamento.slice(1).map(Number);
    const inicio = instanteEmSalvador(ano, mes, dia, 0, 0);
    const partes = partesEmSalvador(inicio);

    if (partes.ano !== ano || partes.mes !== mes || partes.dia !== dia) {
        return null;
    }

    return {
        inicio,
        fim: new Date(inicio.getTime() + 24 * 60 * 60 * 1000)
    };
}

// Horários de início de um dia ("2026-12-21") em Salvador, para a
// consulta pública de disponibilidade. Devolve null se a data for
// inválida e lista vazia no domingo (loja fechada). Cada item traz o
// rótulo "HH:00" e o instante correspondente.
function horariosDoDia(dataTexto) {
    const limites = limitesDoDia(dataTexto);

    if (!limites) {
        return null;
    }

    const [ano, mes, dia] = dataTexto.trim().split('-').map(Number);
    const meioDia = instanteEmSalvador(ano, mes, dia, 12, 0);

    if (partesEmSalvador(meioDia).diaSemana === 0) {
        return [];
    }

    const horarios = [];

    for (let hora = HORA_INICIO; hora <= HORA_ULTIMO_INICIO; hora++) {
        horarios.push({
            horario: `${String(hora).padStart(2, '0')}:00`,
            instante: instanteEmSalvador(ano, mes, dia, hora, 0)
        });
    }

    return horarios;
}

// Data de hoje em Salvador, no formato AAAA-MM-DD (para o resumo do dono
// e para não aceitar pet nascido "amanhã" por diferença de fuso).
function hojeEmSalvador(agora = new Date()) {
    const { ano, mes, dia } = partesEmSalvador(agora);
    const dois = numero => String(numero).padStart(2, '0');

    return `${ano}-${dois(mes)}-${dois(dia)}`;
}

module.exports = {
    FUSO_HORARIO,
    SERVICOS_AGENDAMENTO,
    STATUS_AGENDAMENTO,
    TRANSICOES_STATUS,
    PRAZO_CANCELAMENTO_MS,
    normalizarServico,
    validarHorarioAgendamento,
    limitesDoDia,
    horariosDoDia,
    hojeEmSalvador
};
