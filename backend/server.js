// Ponto de entrada do backend: sobe o servidor HTTP.
//
// A montagem das rotas fica no app.js; aqui só escutamos a porta e cuidamos
// do encerramento gracioso quando a hospedagem (Render) reinicia o serviço.

const { criarApp } = require('./app');
const { porta } = require('./config');
const pool = require('./database');
const { migrarCpfsAntigos } = require('./utils/migrar-cpfs');
const { configuracaoEmail } = require('./utils/email');
const {
    validarConfiguracaoProducao
} = require('./utils/configuracao-producao');
const {
    iniciarAgendadorWhatsapp,
    configuracaoWhatsapp
} = require('./utils/whatsapp');

// Conferência de configuração (só nomes de variáveis, nunca
// valores). Em produção é "fail-closed": DATABASE_URL com SSL,
// CPF_HMAC_KEY longa e APP_URL em https são essenciais — sem elas
// o servidor RECUSA subir, com o motivo no log, em vez de a loja
// funcionar degradada (CPF em texto, link de e-mail inseguro).
// E-mail (Resend) faltando não derruba a loja: avisa alto no log e
// os fluxos de e-mail ficam pendentes até configurar. Fora de
// produção, nada bloqueia.
const conferencia = validarConfiguracaoProducao();

for (const aviso of conferencia.avisos) {
    console.warn(aviso);
}

if (conferencia.erros.length > 0) {
    for (const erro of conferencia.erros) {
        console.error(`Configuração de produção inválida: ${erro}`);
    }
    console.error(
        'Servidor não iniciado. Corrija as variáveis acima no ' +
        'Render e faça um novo deploy (veja o README).'
    );
    process.exit(1);
}

if (!conferencia.emProducao) {
    const emailFaltantes = configuracaoEmail().faltantes;
    if (emailFaltantes.length > 0) {
        console.warn(
            'Aviso: e-mails desativados; faltam as variáveis ' +
            `${emailFaltantes.join(', ')} (veja o README).`
        );
    }
}

const app = criarApp({ pool });

// WhatsApp oficial: sem credenciais a loja sobe do mesmo jeito e
// a outbox registra nao_enviado_configuracao (visível na
// Central) — nunca fingimos envio. O aviso lista só os nomes
// das variáveis que faltam.
const whatsapp = configuracaoWhatsapp();
if (!whatsapp.configurado) {
    console.warn(
        'Aviso: WhatsApp oficial não configurado; faltam as ' +
        `variáveis ${whatsapp.essenciaisFaltando.join(', ')} ` +
        '(veja docs/whatsapp-oficial.md). Lembretes e avisos ' +
        'ficam registrados como não enviados na Central.'
    );
}

// Scheduler dos lembretes: catch-up na subida e a cada 60s.
// No Render gratuito o serviço dorme sem tráfego e o scheduler
// atrasa junto; o cron externo em POST /api/whatsapp/processar
// acorda e processa (docs/whatsapp-oficial.md).
const agendadorWhatsapp = iniciarAgendadorWhatsapp({ pool });

// Migra os CPFs antigos em texto para a forma protegida, se a chave
// estiver configurada. Roda em segundo plano, sem segurar a subida nem
// derrubar o servidor em caso de falha (a função registra o erro e a
// próxima subida tenta de novo). Sem a chave, só avisa no log.
migrarCpfsAntigos(pool).catch(() => {});

// Inicia o servidor e permite que ele receba solicitações
const servidor = app.listen(porta, () => {
    console.log(`Servidor rodando na porta ${porta}`);
});

// Encerramento gracioso: para de aceitar novas solicitações, espera as que
// estão em andamento terminarem e fecha as conexões com o banco, em vez de
// cortar tudo no meio de uma requisição.
let encerrando = false;

function encerrar(sinal) {
    if (encerrando) {
        return;
    }
    encerrando = true;

    console.log(`Recebido ${sinal}, encerrando o servidor...`);

    // Se algo travar, encerra mesmo assim depois de 10 segundos.
    const limite = setTimeout(() => {
        console.error('Encerramento demorou demais, forçando a saída.');
        process.exit(1);
    }, 10000);
    limite.unref();

    clearInterval(agendadorWhatsapp);
    servidor.close(async () => {
        try {
            await pool.end();
            console.log('Servidor encerrado.');
            process.exit(0);
        } catch (erro) {
            console.error('Erro ao fechar o banco de dados:', erro.message);
            process.exit(1);
        }
    });
}

process.on('SIGTERM', () => encerrar('SIGTERM'));
process.on('SIGINT', () => encerrar('SIGINT'));
