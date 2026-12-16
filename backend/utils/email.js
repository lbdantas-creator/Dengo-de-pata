// Envio de e-mail pela API do Resend (https://api.resend.com/emails).
//
// Usos: recuperação de senha, verificação de e-mail do cadastro e
// confirmação/descadastro da newsletter (double opt-in). A
// configuração vem do ambiente: RESEND_API_KEY (chave da API),
// EMAIL_FROM (remetente, ex.: "Dengo de Pata
// <contato@seudominio.com.br>") e APP_URL (endereço do site, usado
// para montar os links).
//
// Sem essas variáveis, nada quebra e nada é fingido: o envio é
// pulado com um aviso no log (só os nomes das variáveis, nunca
// valores nem o e-mail da pessoa), a função devolve false e quem
// chamou decide como contar isso — a conta funciona com o e-mail
// "não verificado" visível e botão de reenviar, e a newsletter fica
// "aguardando confirmação". Enquanto o domínio não for verificado
// no Resend, o remetente temporário só entrega para o endereço da
// própria conta Resend; para as clientes, o envio falha e devolve
// false do mesmo jeito honesto.

function configuracaoEmail() {
    const apiKey = process.env.RESEND_API_KEY;
    const remetente = process.env.EMAIL_FROM;
    const appUrl = process.env.APP_URL;

    const faltantes = [];
    if (!apiKey) faltantes.push('RESEND_API_KEY');
    if (!remetente) faltantes.push('EMAIL_FROM');
    if (!appUrl) faltantes.push('APP_URL');

    return {
        apiKey,
        remetente,
        // Sem barra no fim, para o link sair como APP_URL + '/?...'.
        appUrl: appUrl ? appUrl.replace(/\/+$/, '') : null,
        faltantes
    };
}

// O envio está configurado? (Não garante entrega: domínio não
// verificado no Resend ainda pode recusar destinatários.)
function emailConfigurado() {
    return configuracaoEmail().faltantes.length === 0;
}

// Monta um link para a página inicial com um parâmetro que o
// frontend lê e troca pela chamada POST correspondente. Devolve
// null quando APP_URL não está configurada.
function linkDoSite(parametro, token) {
    const { appUrl } = configuracaoEmail();

    if (!appUrl) {
        return null;
    }

    return `${appUrl}/?${parametro}=${token}`;
}

const linkRedefinicaoSenha = token =>
    linkDoSite('redefinir-senha', token);
const linkVerificacaoEmail = token =>
    linkDoSite('verificar-email', token);
const linkConfirmacaoNewsletter = token =>
    linkDoSite('newsletter-confirmar', token);
const linkDescadastroNewsletter = token =>
    linkDoSite('newsletter-descadastrar', token);

// Envia um e-mail pela API do Resend. Nunca lança erro: devolve
// true quando o Resend aceitou e false quando o envio foi pulado
// (sem configuração) ou falhou. "rotulo" identifica o uso no log,
// sem dado pessoal.
async function enviarEmail({ para, assunto, texto, html, rotulo }) {
    const { apiKey, remetente, faltantes } = configuracaoEmail();

    if (faltantes.length > 0) {
        console.warn(
            `${rotulo}: e-mail não enviado porque faltam ` +
            'variáveis de ambiente: ' +
            faltantes.join(', ') +
            '.'
        );
        return false;
    }

    try {
        const resposta = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${apiKey}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                from: remetente,
                to: [para],
                subject: assunto,
                text: texto,
                html
            }),
            signal: AbortSignal.timeout(10000)
        });

        if (!resposta.ok) {
            // Só o status no log: o corpo da resposta pode trazer
            // detalhes da conta e não ajuda a pessoa que pediu.
            console.warn(
                `${rotulo}: o Resend recusou o envio ` +
                `(status ${resposta.status}).`
            );
            return false;
        }

        return true;
    } catch (erro) {
        console.warn(
            `${rotulo}: falha ao enviar o e-mail ` +
            `(${erro.name || 'erro de rede'}).`
        );
        return false;
    }
}

async function enviarEmailRecuperacaoSenha({ para, link }) {
    if (!link) {
        console.warn(
            'Recuperação de senha: e-mail não enviado porque ' +
            'falta a variável APP_URL.'
        );
        return false;
    }

    const texto = [
        'Olá!',
        '',
        'Recebemos um pedido para redefinir a senha da sua conta na ' +
            'Dengo de Pata.',
        '',
        'Para escolher uma nova senha, abra este link (ele vale por ' +
            '1 hora e só pode ser usado uma vez):',
        link,
        '',
        'Se você não pediu a redefinição, ignore este e-mail: sua ' +
            'senha continua a mesma.',
        '',
        'Equipe Dengo de Pata'
    ].join('\n');

    const html = '<p>Olá!</p>' +
        '<p>Recebemos um pedido para redefinir a senha da sua conta ' +
        'na Dengo de Pata.</p>' +
        '<p>Para escolher uma nova senha, abra o link abaixo (ele ' +
        'vale por 1 hora e só pode ser usado uma vez):</p>' +
        `<p><a href="${link}">Redefinir minha senha</a></p>` +
        '<p>Se você não pediu a redefinição, ignore este e-mail: ' +
        'sua senha continua a mesma.</p>' +
        '<p>Equipe Dengo de Pata</p>';

    return enviarEmail({
        para,
        assunto: 'Redefinição de senha da Dengo de Pata',
        texto,
        html,
        rotulo: 'Recuperação de senha'
    });
}

async function enviarEmailVerificacao({ para, link }) {
    if (!link) {
        console.warn(
            'Verificação de e-mail: e-mail não enviado porque ' +
            'falta a variável APP_URL.'
        );
        return false;
    }

    const texto = [
        'Olá!',
        '',
        'Falta só confirmar que este e-mail é seu para concluir o ' +
            'cadastro na Dengo de Pata.',
        '',
        'Abra este link (ele vale por 24 horas e só pode ser ' +
            'usado uma vez):',
        link,
        '',
        'Sua conta já funciona; a confirmação só marca o e-mail ' +
            'como verificado. Se você não se cadastrou, ignore ' +
            'este e-mail.',
        '',
        'Equipe Dengo de Pata'
    ].join('\n');

    const html = '<p>Olá!</p>' +
        '<p>Falta só confirmar que este e-mail é seu para ' +
        'concluir o cadastro na Dengo de Pata.</p>' +
        '<p>Abra o link abaixo (ele vale por 24 horas e só pode ' +
        'ser usado uma vez):</p>' +
        `<p><a href="${link}">Confirmar meu e-mail</a></p>` +
        '<p>Sua conta já funciona; a confirmação só marca o ' +
        'e-mail como verificado. Se você não se cadastrou, ' +
        'ignore este e-mail.</p>' +
        '<p>Equipe Dengo de Pata</p>';

    return enviarEmail({
        para,
        assunto: 'Confirme seu e-mail na Dengo de Pata',
        texto,
        html,
        rotulo: 'Verificação de e-mail'
    });
}

// Confirmação da newsletter (double opt-in): o e-mail leva o link
// de confirmar e também o de descadastrar, para quem recebeu sem
// ter pedido poder sair na hora.
async function enviarEmailNewsletterConfirmacao({
    para, linkConfirmacao, linkDescadastro
}) {
    if (!linkConfirmacao) {
        console.warn(
            'Newsletter: e-mail não enviado porque falta a ' +
            'variável APP_URL.'
        );
        return false;
    }

    const linhas = [
        'Olá!',
        '',
        'Recebemos um pedido para assinar a newsletter da Dengo ' +
            'de Pata com este e-mail.',
        '',
        'Para confirmar a inscrição, abra este link (ele vale ' +
            'por 48 horas):',
        linkConfirmacao,
        '',
        'Sem essa confirmação, nenhum e-mail da newsletter é ' +
            'enviado. Se você não pediu, ignore esta mensagem.'
    ];

    if (linkDescadastro) {
        linhas.push(
            '',
            'Para descadastrar este e-mail e não receber mais ' +
                'nada, abra:',
            linkDescadastro
        );
    }

    linhas.push('', 'Equipe Dengo de Pata');

    const html = '<p>Olá!</p>' +
        '<p>Recebemos um pedido para assinar a newsletter da ' +
        'Dengo de Pata com este e-mail.</p>' +
        '<p>Para confirmar a inscrição, abra o link abaixo ' +
        '(ele vale por 48 horas):</p>' +
        `<p><a href="${linkConfirmacao}">` +
        'Confirmar minha inscrição</a></p>' +
        '<p>Sem essa confirmação, nenhum e-mail da newsletter ' +
        'é enviado. Se você não pediu, ignore esta mensagem.</p>' +
        (linkDescadastro
            ? '<p>Para descadastrar este e-mail, ' +
              `<a href="${linkDescadastro}">clique aqui</a>.</p>`
            : '') +
        '<p>Equipe Dengo de Pata</p>';

    return enviarEmail({
        para,
        assunto: 'Confirme sua inscrição na newsletter da ' +
            'Dengo de Pata',
        texto: linhas.join('\n'),
        html,
        rotulo: 'Newsletter'
    });
}

// Quem já está confirmado e assina de novo (inclusive inscrição
// antiga, de antes do double opt-in, que nunca recebeu token):
// o e-mail confirma que já está inscrito e leva um link de
// descadastro novo, para sempre existir caminho de saída.
async function enviarEmailNewsletterJaInscrito({
    para, linkDescadastro
}) {
    if (!linkDescadastro) {
        console.warn(
            'Newsletter: e-mail não enviado porque falta a ' +
            'variável APP_URL.'
        );
        return false;
    }

    const texto = [
        'Olá!',
        '',
        'Este e-mail já está inscrito na newsletter da Dengo de ' +
            'Pata; não é preciso fazer nada.',
        '',
        'Se você não quer mais receber, descadastre por este link:',
        linkDescadastro,
        '',
        'Equipe Dengo de Pata'
    ].join('\n');

    const html = '<p>Olá!</p>' +
        '<p>Este e-mail já está inscrito na newsletter da Dengo ' +
        'de Pata; não é preciso fazer nada.</p>' +
        '<p>Se você não quer mais receber, ' +
        `<a href="${linkDescadastro}">descadastre aqui</a>.</p>` +
        '<p>Equipe Dengo de Pata</p>';

    return enviarEmail({
        para,
        assunto: 'Você já está inscrito na newsletter da ' +
            'Dengo de Pata',
        texto,
        html,
        rotulo: 'Newsletter'
    });
}

module.exports = {
    configuracaoEmail,
    emailConfigurado,
    linkRedefinicaoSenha,
    linkVerificacaoEmail,
    linkConfirmacaoNewsletter,
    linkDescadastroNewsletter,
    enviarEmailRecuperacaoSenha,
    enviarEmailVerificacao,
    enviarEmailNewsletterConfirmacao,
    enviarEmailNewsletterJaInscrito
};
