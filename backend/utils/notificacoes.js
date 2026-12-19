// Notificações do cliente (a área do coração no site).
//
// Quando o cliente agenda um serviço ou faz uma compra — e quando a
// loja confirma, cancela ou avança o pedido — nasce uma linha na
// tabela notifications, com título e mensagem prontos em português,
// para o cliente ler em GET /api/notificacoes. A mensagem é uma foto
// do momento do evento (serviço, data/hora, total): se o cadastro
// mudar depois, o texto já entregue não muda.
//
// Regra de ouro: notificação NUNCA quebra o evento principal. Se a
// gravação falhar (por exemplo, backend novo no ar antes da migração
// 012), o agendamento/pedido continua valendo e o erro só vai para o
// log. Por isso as funções de gravação daqui não lançam exceção:
// - fora de transação, o INSERT roda depois da gravação principal,
//   em try/catch próprio (notificarCliente);
// - dentro de transação (criar pedido, mudar status do pedido na
//   Central), o INSERT roda entre SAVEPOINT/RELEASE: se falhar, o
//   ROLLBACK TO SAVEPOINT desfaz só a notificação e a transação
//   principal segue até o COMMIT (notificarClienteNaTransacao).
//   Sem o savepoint, um erro no INSERT abortaria a transação
//   inteira no PostgreSQL, mesmo com try/catch no JavaScript.
//
// Duplicidade: quem chama só notifica depois de uma transição que
// realmente aconteceu (UPDATE condicional que devolveu linha, ou
// transação com a linha travada). Repetir a mesma transição responde
// 409 antes de chegar aqui, então não gera notificação repetida.

const { FUSO_HORARIO } = require('./agendamento');

// Tipos gravados em notifications.tipo (o mesmo CHECK da migração
// 012 e do schema.sql). O front pode usar o tipo para escolher o
// ícone; título e mensagem já vêm prontos para exibir.
const TIPOS_NOTIFICACAO = [
    'agendamento_criado',
    'agendamento_confirmado',
    'agendamento_cancelado',
    'agendamento_concluido',
    'pedido_criado',
    'pedido_confirmado',
    'pedido_recusado',
    'pedido_preparando',
    'pedido_pronto_retirada',
    'pedido_saiu_entrega',
    'pedido_concluido',
    'pedido_cancelado',
    // Área clínica (migração 016): prontuário, receita e arquivo
    // novo na ficha do pet. A mensagem não traz conteúdo clínico.
    'prontuario_disponivel',
    'receita_disponivel',
    'arquivo_clinico_disponivel'
];

// Data/hora do agendamento do jeito que o cliente lê: dia da semana,
// data e hora no fuso de Salvador (America/Bahia), nunca no fuso do
// servidor. Ex.: "segunda-feira, 21/12/2026, às 10:00".
function formatarDataHora(dataHora) {
    const data = new Date(dataHora);
    const partes = new Intl.DateTimeFormat('pt-BR', {
        timeZone: FUSO_HORARIO,
        weekday: 'long',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23'
    }).formatToParts(data);

    const valor = {};
    for (const parte of partes) {
        valor[parte.type] = parte.value;
    }

    return `${valor.weekday}, ${valor.day}/${valor.month}/${valor.year}, ` +
        `às ${valor.hour}:${valor.minute}`;
}

// Valor em centavos como o cliente lê: 6990 -> "R$ 69,90".
function formatarReais(centavos) {
    const texto = new Intl.NumberFormat('pt-BR', {
        style: 'currency',
        currency: 'BRL'
    }).format((Number(centavos) || 0) / 100);

    // O Intl separa "R$" do valor com espaço não separável; o texto
    // gravado usa espaço comum, igual ao resto das mensagens da API.
    return texto.replace(/\u00a0/g, ' ');
}

// Nome de pessoa capitalizado quando o cadastro veio todo em
// minúsculas ou maiúsculas ("ana souza" -> "Ana Souza"), sem mexer
// em nome já capitalizado ("Dra. Ana", "McDonald" ficam como estão).
function capitalizarNome(nome) {
    if (typeof nome !== 'string') {
        return null;
    }

    const texto = nome.trim();
    if (!texto) {
        return null;
    }

    if (texto !== texto.toLowerCase() && texto !== texto.toUpperCase()) {
        return texto;
    }

    const minusculas = ['de', 'da', 'do', 'das', 'dos', 'e'];
    return texto.toLowerCase().split(/\s+/).map((palavra, indice) =>
        indice > 0 && minusculas.includes(palavra)
            ? palavra
            : palavra.charAt(0).toUpperCase() + palavra.slice(1)
    ).join(' ');
}

// Trecho " com Nome do Veterinário (presencial)" da consulta, ou
// texto vazio nos outros serviços / sem veterinário escolhido.
function trechoVeterinario(veterinarioNome, modalidadeConsulta) {
    const nome = capitalizarNome(veterinarioNome);
    const modalidade = modalidadeConsulta === 'teleconsulta'
        ? 'teleconsulta'
        : modalidadeConsulta === 'presencial'
            ? 'presencial'
            : null;

    if (nome && modalidade) {
        return ` com ${nome} (${modalidade})`;
    }
    if (nome) {
        return ` com ${nome}`;
    }
    if (modalidade) {
        return ` (${modalidade})`;
    }
    return '';
}

// "uma consulta veterinária" na frase do pedido da dona; os demais
// serviços pelo nome ("Banho", "Tosa higiênica"...).
function nomeServicoNaFrase(servico) {
    return servico === 'Consulta veterinária'
        ? 'uma consulta veterinária'
        : servico;
}

// Agendamento criado pelo cliente: confirma o que ele acabou de
// pedir, mesmo nascendo aguardando a confirmação da loja.
function notificacaoAgendamentoCriado({
    servico, dataHora, veterinarioNome, modalidadeConsulta
}) {
    return {
        tipo: 'agendamento_criado',
        titulo: 'Agendamento solicitado',
        mensagem: `Você agendou ${nomeServicoNaFrase(servico)} para ` +
            `${formatarDataHora(dataHora)}` +
            `${trechoVeterinario(veterinarioNome, modalidadeConsulta)}. ` +
            'Aguarde a confirmação da Dengo de Pata.'
    };
}

// Mudança de status do agendamento. `pelaLoja` distingue o
// cancelamento feito pela equipe do cancelamento feito pelo próprio
// cliente (os dois geram registro, com texto claro de quem cancelou).
// Status sem notificação (aguardando_confirmacao, que é o nascimento)
// devolve null.
function notificacaoAgendamentoStatus({
    status, servico, dataHora, veterinarioNome, modalidadeConsulta,
    pelaLoja = true
}) {
    const quando = formatarDataHora(dataHora);
    const comQuem = trechoVeterinario(veterinarioNome, modalidadeConsulta);

    if (status === 'confirmado') {
        return {
            tipo: 'agendamento_confirmado',
            titulo: 'Agendamento confirmado',
            mensagem: `Seu agendamento de ${servico} para ${quando}` +
                `${comQuem} foi confirmado pela Dengo de Pata. ` +
                'Até lá!'
        };
    }

    if (status === 'cancelado') {
        return {
            tipo: 'agendamento_cancelado',
            titulo: 'Agendamento cancelado',
            mensagem: pelaLoja
                ? `A Dengo de Pata cancelou seu agendamento de ` +
                    `${servico} para ${quando}${comQuem}. Fale com a ` +
                    'loja pelo WhatsApp para remarcar.'
                : `Você cancelou seu agendamento de ${servico} ` +
                    `para ${quando}${comQuem}.`
        };
    }

    if (status === 'concluido') {
        return {
            tipo: 'agendamento_concluido',
            titulo: 'Atendimento concluído',
            mensagem: `Seu atendimento de ${servico} de ${quando}` +
                `${comQuem} foi concluído. Obrigado pela confiança ` +
                'na Dengo de Pata!'
        };
    }

    return null;
}

function trechoRecebimento(recebimento) {
    return recebimento === 'entrega'
        ? 'para entrega'
        : 'para retirada na loja';
}

// Pedido criado pelo cliente: confirma a compra com número, total e
// forma de recebimento.
function notificacaoPedidoCriado({ pedidoId, totalCentavos, recebimento }) {
    return {
        tipo: 'pedido_criado',
        titulo: 'Compra registrada',
        mensagem: `Você fez uma compra na Dengo de Pata: pedido ` +
            `nº ${pedidoId}, total de ${formatarReais(totalCentavos)}, ` +
            `${trechoRecebimento(recebimento)}. Aguarde a confirmação ` +
            'da loja.'
    };
}

// Mudança de status do pedido pela loja (e o cancelamento pelo
// próprio cliente, com pelaLoja = false). Status sem notificação
// devolve null.
function notificacaoPedidoStatus({
    status, pedidoId, totalCentavos, recebimento, pelaLoja = true
}) {
    const numero = `pedido nº ${pedidoId}`;
    const total = formatarReais(totalCentavos);

    const textos = {
        confirmado: {
            tipo: 'pedido_confirmado',
            titulo: 'Pedido confirmado',
            mensagem: `A Dengo de Pata confirmou seu ${numero}, ` +
                `total de ${total}, ${trechoRecebimento(recebimento)}.`
        },
        recusado: {
            tipo: 'pedido_recusado',
            titulo: 'Pedido recusado',
            mensagem: `A Dengo de Pata não conseguiu atender seu ` +
                `${numero}, total de ${total}. Fale com a loja pelo ` +
                'WhatsApp para a gente resolver.'
        },
        preparando: {
            tipo: 'pedido_preparando',
            titulo: 'Pedido em preparação',
            mensagem: `Seu ${numero} está sendo preparado pela ` +
                'Dengo de Pata.'
        },
        pronto_retirada: {
            tipo: 'pedido_pronto_retirada',
            titulo: 'Pedido pronto para retirada',
            mensagem: `Seu ${numero}, total de ${total}, está ` +
                'pronto para retirada na loja.'
        },
        saiu_entrega: {
            tipo: 'pedido_saiu_entrega',
            titulo: 'Pedido saiu para entrega',
            mensagem: `Seu ${numero}, total de ${total}, saiu ` +
                'para entrega.'
        },
        concluido: {
            tipo: 'pedido_concluido',
            titulo: 'Pedido concluído',
            mensagem: recebimento === 'entrega'
                ? `Seu ${numero}, total de ${total}, foi entregue. ` +
                    'Obrigado pela compra!'
                : `Seu ${numero}, total de ${total}, foi retirado. ` +
                    'Obrigado pela compra!'
        },
        cancelado: {
            tipo: 'pedido_cancelado',
            titulo: 'Pedido cancelado',
            mensagem: pelaLoja
                ? `A Dengo de Pata cancelou seu ${numero}, total ` +
                    `de ${total}. Fale com a loja pelo WhatsApp ` +
                    'para mais informações.'
                : `Você cancelou seu ${numero}, total de ${total}.`
        }
    };

    return textos[status] || null;
}

// Nome do veterinário para o texto da notificação, quando a rota só
// tem o id (cancelamento/status). Falha ou veterinário apagado vira
// null: a notificação sai sem o nome, nunca quebra o evento.
async function nomeDoVeterinario(executor, veterinarioId) {
    if (!veterinarioId) {
        return null;
    }

    try {
        const resultado = await executor.query(
            'SELECT nome FROM veterinarians WHERE id = $1',
            [veterinarioId]
        );
        return resultado.rows.length ? resultado.rows[0].nome : null;
    } catch (erro) {
        console.error(
            'Não foi possível buscar o veterinário da notificação:',
            erro.message
        );
        return null;
    }
}

async function inserirNotificacao(executor, customerId, notificacao) {
    await executor.query(
        `INSERT INTO notifications
            (customer_id, tipo, titulo, mensagem)
         VALUES ($1, $2, $3, $4)`,
        [
            customerId,
            notificacao.tipo,
            notificacao.titulo,
            notificacao.mensagem
        ]
    );
}

// Grava a notificação sem nunca lançar: falha vira log e o evento
// principal (já gravado) continua valendo. `executor` é o pool ou um
// client fora de transação. Notificação null (status sem aviso) é
// ignorada.
async function notificarCliente(executor, customerId, notificacao) {
    if (!notificacao || !customerId) {
        return;
    }

    try {
        await inserirNotificacao(executor, customerId, notificacao);
    } catch (erro) {
        console.error(
            'Não foi possível gravar a notificação do cliente:',
            erro.message
        );
    }
}

// Mesma garantia dentro de uma transação aberta no `client`: o
// savepoint isola a falha da notificação do restante da transação.
async function notificarClienteNaTransacao(
    client, customerId, notificacao
) {
    if (!notificacao || !customerId) {
        return;
    }

    try {
        await client.query('SAVEPOINT notificacao_cliente');
        try {
            await inserirNotificacao(client, customerId, notificacao);
            await client.query('RELEASE SAVEPOINT notificacao_cliente');
        } catch (erro) {
            await client.query(
                'ROLLBACK TO SAVEPOINT notificacao_cliente'
            );
            await client.query('RELEASE SAVEPOINT notificacao_cliente');
            throw erro;
        }
    } catch (erro) {
        console.error(
            'Não foi possível gravar a notificação do cliente:',
            erro.message
        );
    }
}

// Documento clínico novo na ficha do pet (prontuário, receita ou
// arquivo). Só avisa que está disponível no Clube; nenhum dado
// clínico vai no texto da notificação.
function notificacaoClinicoDisponivel({ tipo, petNome }) {
    const textos = {
        prontuario_disponivel: {
            titulo: 'Prontuário disponível',
            mensagem: `O prontuário da consulta de ${petNome} ` +
                'já está disponível na aba Consultas do Clube.'
        },
        receita_disponivel: {
            titulo: 'Receita disponível',
            mensagem: `Uma receita nova de ${petNome} já está ` +
                'disponível na aba Consultas do Clube.'
        },
        arquivo_clinico_disponivel: {
            titulo: 'Arquivo clínico disponível',
            mensagem: `Um arquivo novo da consulta de ${petNome} ` +
                'já está disponível na aba Consultas do Clube.'
        }
    };
    const texto = textos[tipo];
    return texto ? { tipo, ...texto } : null;
}

module.exports = {
    TIPOS_NOTIFICACAO,
    notificacaoClinicoDisponivel,
    formatarDataHora,
    formatarReais,
    capitalizarNome,
    notificacaoAgendamentoCriado,
    notificacaoAgendamentoStatus,
    notificacaoPedidoCriado,
    notificacaoPedidoStatus,
    nomeDoVeterinario,
    notificarCliente,
    notificarClienteNaTransacao
};
