// Conferência da configuração antes de subir em produção
// ("fail-closed"): variável essencial faltando ou insegura impede a
// subida, com mensagem clara no log (só nomes de variáveis, nunca
// valores), em vez de a loja subir degradada em silêncio — cookie sem
// "secure", CPF em texto, banco sem SSL.
//
// O que recusa a subida em produção (NODE_ENV=production):
// - DATABASE_URL ausente (em produção não vale o conjunto DB_*
//   local, que conecta sem SSL) ou com sslmode=disable;
// - CPF_HMAC_KEY ausente ou curta (menos de 32 caracteres): sem ela
//   o cadastro voltaria a gravar CPF em texto;
// - APP_URL ausente ou fora de https: os links de e-mail (senha,
//   verificação, newsletter) sairiam quebrados ou inseguros.
//
// O que só avisa alto no log, sem derrubar a loja:
// - RESEND_API_KEY/EMAIL_FROM ausentes: a loja vende e agenda; só os
//   e-mails (recuperação, verificação, newsletter) ficam pendentes
//   até o domínio ser verificado no Resend. Derrubar a loja por isso
//   puniria a cliente por uma pendência administrativa.
//
// Fora de produção nada disto bloqueia: desenvolvimento e testes
// sobem como sempre.

function urlHttps(valor) {
    if (typeof valor !== 'string' || !valor.trim()) {
        return false;
    }
    try {
        return new URL(valor.trim()).protocol === 'https:';
    } catch {
        return false;
    }
}

function validarConfiguracaoProducao(env = process.env) {
    const erros = [];
    const avisos = [];

    if (env.NODE_ENV !== 'production') {
        return { emProducao: false, erros, avisos };
    }

    const databaseUrl = env.DATABASE_URL;
    if (!databaseUrl) {
        erros.push(
            'DATABASE_URL não definida: em produção o banco é o ' +
            'Neon, com SSL; o conjunto DB_* local não é aceito.'
        );
    } else if (/sslmode=disable/i.test(databaseUrl)) {
        erros.push(
            'DATABASE_URL com sslmode=disable: a conexão com o ' +
            'banco em produção precisa de SSL.'
        );
    }

    const chaveCpf = env.CPF_HMAC_KEY;
    if (!chaveCpf || chaveCpf.trim().length < 32) {
        erros.push(
            'CPF_HMAC_KEY ausente ou curta (mínimo de 32 ' +
            'caracteres): sem ela o CPF voltaria a ser gravado em ' +
            'texto. Gere uma chave longa e nunca a troque depois ' +
            'de usada.'
        );
    }

    if (!urlHttps(env.APP_URL)) {
        erros.push(
            'APP_URL ausente ou fora de https: os links enviados ' +
            'por e-mail precisam apontar para o site oficial em ' +
            'https.'
        );
    }

    const emailFaltantes = ['RESEND_API_KEY', 'EMAIL_FROM']
        .filter(nome => !env[nome]);
    if (emailFaltantes.length > 0) {
        avisos.push(
            'ATENÇÃO: e-mails desativados em produção; faltam as ' +
            `variáveis ${emailFaltantes.join(', ')}. Recuperação ` +
            'de senha, verificação de e-mail e confirmação da ' +
            'newsletter ficam pendentes até configurar o Resend ' +
            'com domínio verificado.'
        );
    }

    return { emProducao: true, erros, avisos };
}

module.exports = {
    validarConfiguracaoProducao
};
