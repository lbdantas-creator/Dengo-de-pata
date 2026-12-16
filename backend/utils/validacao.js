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

module.exports = {
    emailValido,
    cpfValido,
    whatsappValido
};
