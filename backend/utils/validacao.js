// Validações compartilhadas entre as rotas.
//
// Antes, a verificação de e-mail estava repetida na newsletter e no cadastro
// de clientes. Reunir tudo aqui garante que as regras sejam as mesmas em
// todos os formulários.

// Verifica se o endereço de e-mail possui um formato válido.
// É uma verificação de formato, não de existência da caixa postal.
function emailValido(email) {
    return typeof email === 'string' &&
        email.length <= 254 &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// Verifica se o CPF possui 11 números e dígitos verificadores válidos.
function cpfValido(cpf) {
    if (typeof cpf !== 'string') {
        return false;
    }

    // Remove qualquer caractere que não seja número.
    const numeros = cpf.replace(/\D/g, '');

    // Rejeita CPFs com tamanho incorreto ou todos os números iguais.
    if (!/^\d{11}$/.test(numeros) || /^(\d)\1{10}$/.test(numeros)) {
        return false;
    }

    // Calcula o primeiro dígito verificador.
    let soma = 0;

    for (let i = 0; i < 9; i++) {
        soma += Number(numeros[i]) * (10 - i);
    }

    let primeiroDigito = (soma * 10) % 11;

    if (primeiroDigito === 10) {
        primeiroDigito = 0;
    }

    if (primeiroDigito !== Number(numeros[9])) {
        return false;
    }

    // Calcula o segundo dígito verificador.
    soma = 0;

    for (let i = 0; i < 10; i++) {
        soma += Number(numeros[i]) * (11 - i);
    }

    let segundoDigito = (soma * 10) % 11;

    if (segundoDigito === 10) {
        segundoDigito = 0;
    }

    return segundoDigito === Number(numeros[10]);
}

// Verifica se o WhatsApp tem um formato razoável de telefone brasileiro:
// apenas dígitos e os símbolos usuais de formatação (+, parênteses, hífen e
// espaços), totalizando de 10 a 13 dígitos (DDD + número, com ou sem o
// código do país 55).
function whatsappValido(whatsapp) {
    if (typeof whatsapp !== 'string') {
        return false;
    }

    const texto = whatsapp.trim();

    if (!texto || texto.length > 30 || !/^[+(\d][\d\s()-]*$/.test(texto)) {
        return false;
    }

    const digitos = texto.replace(/\D/g, '');

    return digitos.length >= 10 && digitos.length <= 13;
}

// Limpa um campo de texto obrigatório: precisa ser texto, não pode ficar
// vazio depois de aparar os espaços e respeita o tamanho máximo.
// Devolve o texto limpo ou null quando é inválido.
function textoObrigatorio(valor, tamanhoMaximo) {
    if (typeof valor !== 'string') {
        return null;
    }

    const texto = valor.trim();

    if (!texto || texto.length > tamanhoMaximo) {
        return null;
    }

    return texto;
}

// Limpa um campo de texto opcional. Campo ausente/vazio vira null (que é
// como o banco guarda "não informado"). Devolve { ok, valor }: ok=false
// quando o campo veio com tipo ou tamanho inválido.
function textoOpcional(valor, tamanhoMaximo) {
    if (valor === undefined || valor === null) {
        return { ok: true, valor: null };
    }

    if (typeof valor !== 'string' || valor.trim().length > tamanhoMaximo) {
        return { ok: false, valor: null };
    }

    const texto = valor.trim();

    return { ok: true, valor: texto || null };
}

// Converte um identificador vindo da URL ou do corpo em inteiro positivo.
// Devolve null para qualquer coisa que não seja um id válido, para a rota
// responder 404 sem nem consultar o banco com lixo.
function idValido(valor) {
    const numero = typeof valor === 'string' && /^\d+$/.test(valor.trim())
        ? Number(valor.trim())
        : valor;

    return Number.isInteger(numero) && numero > 0 ? numero : null;
}

// Verifica se o corpo da requisição é um objeto JSON simples.
function corpoValido(corpo) {
    return Boolean(corpo) &&
        typeof corpo === 'object' &&
        !Array.isArray(corpo);
}

module.exports = {
    emailValido,
    cpfValido,
    whatsappValido,
    textoObrigatorio,
    textoOpcional,
    idValido,
    corpoValido
};
