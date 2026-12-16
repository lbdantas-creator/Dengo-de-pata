// Envio de e-mail pela API do Resend (https://api.resend.com/emails).
//
// Hoje só a recuperação de senha usa e-mail. A configuração vem do
// ambiente: RESEND_API_KEY (chave da API), EMAIL_FROM (remetente, ex.:
// "Dengo de Pata <contato@seudominio.com.br>") e APP_URL (endereço do
// site, usado para montar o link). Sem essas variáveis, nada quebra: o
// envio é pulado com um aviso no log (só os nomes das variáveis, nunca
// valores nem o e-mail da pessoa) e a rota responde do mesmo jeito.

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

// Monta o link que a pessoa recebe. O frontend lê o parâmetro
// "redefinir-senha" da página inicial e mostra o formulário de nova
// senha, enviando o token para POST /api/auth/redefinir-senha.
// Devolve null quando APP_URL não está configurada.
function linkRedefinicaoSenha(token) {
    const { appUrl } = configuracaoEmail();

    if (!appUrl) {
        return null;
    }

    return `${appUrl}/?redefinir-senha=${token}`;
}

// Envia o e-mail com o link de redefinição. Nunca lança erro: devolve
// true quando o Resend aceitou e false quando o envio foi pulado ou
// falhou, para a rota poder responder sempre do mesmo jeito genérico.
async function enviarEmailRecuperacaoSenha({ para, link }) {
    const { apiKey, remetente, faltantes } = configuracaoEmail();

    if (faltantes.length > 0 || !link) {
        console.warn(
            'Recuperação de senha: e-mail não enviado porque faltam ' +
            'variáveis de ambiente: ' +
            (faltantes.length > 0 ? faltantes.join(', ') : 'APP_URL') +
            '.'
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
                subject: 'Redefinição de senha da Dengo de Pata',
                text: texto,
                html
            }),
            signal: AbortSignal.timeout(10000)
        });

        if (!resposta.ok) {
            // Só o status no log: o corpo da resposta pode trazer
            // detalhes da conta e não ajuda a pessoa que pediu.
            console.warn(
                'Recuperação de senha: o Resend recusou o envio ' +
                `(status ${resposta.status}).`
            );
            return false;
        }

        return true;
    } catch (erro) {
        console.warn(
            'Recuperação de senha: falha ao enviar o e-mail ' +
            `(${erro.name || 'erro de rede'}).`
        );
        return false;
    }
}

module.exports = {
    configuracaoEmail,
    linkRedefinicaoSenha,
    enviarEmailRecuperacaoSenha
};
