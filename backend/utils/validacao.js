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

// DDDs brasileiros válidos (sem os códigos que não existem).
const DDDS_VALIDOS = new Set([
    11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 24, 27, 28,
    31, 32, 33, 34, 35, 37, 38, 41, 42, 43, 44, 45, 46, 47,
    48, 49, 51, 53, 54, 55, 61, 62, 63, 64, 65, 66, 67, 68,
    69, 71, 73, 74, 75, 77, 79, 81, 82, 83, 84, 85, 86, 87,
    88, 89, 91, 92, 93, 94, 95, 96, 97, 98, 99
]);

// Normaliza um WhatsApp brasileiro para só dígitos com DDI
// (55 + DDD + número), aceitando formatação e DDI opcional.
// Número de 9 dígitos precisa começar com 9 (celular); o de 8
// (fixo com WhatsApp Business) começa de 2 a 5. Devolve null
// quando inválido.
function normalizarWhatsappBr(valor) {
    if (typeof valor !== 'string' && typeof valor !== 'number') {
        return null;
    }

    const texto = String(valor).trim();
    if (!texto || texto.length > 30 ||
        !/^[+(\d][\d\s()-]*$/.test(texto)) {
        return null;
    }

    let digitos = texto.replace(/\D/g, '');
    if ((digitos.length === 12 || digitos.length === 13) &&
        digitos.startsWith('55')) {
        digitos = digitos.slice(2);
    }

    if (digitos.length !== 10 && digitos.length !== 11) {
        return null;
    }

    const ddd = Number(digitos.slice(0, 2));
    const numero = digitos.slice(2);

    if (!DDDS_VALIDOS.has(ddd)) {
        return null;
    }
    if (numero.length === 9 && !numero.startsWith('9')) {
        return null;
    }
    if (numero.length === 8 && !/^[2-5]/.test(numero)) {
        return null;
    }

    return `55${digitos}`;
}

const UFS_VALIDAS = [
    'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA',
    'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN',
    'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'
];

// Data opcional AAAA-MM-DD de verdade (sem 31 de fevereiro) e,
// quando pedido, não futura (comparada em America/Bahia, o fuso
// da loja). Campo ausente/vazio vira null. Devolve { ok, valor }.
function dataOpcionalValida(valor, { naoFutura = false } = {}) {
    if (valor === undefined || valor === null || valor === '') {
        return { ok: true, valor: null };
    }
    if (typeof valor !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(valor.trim())) {
        return { ok: false, valor: null };
    }

    const texto = valor.trim();
    const [ano, mes, dia] = texto.split('-').map(Number);
    const data = new Date(Date.UTC(ano, mes - 1, dia));

    if (ano < 1900 ||
        data.getUTCFullYear() !== ano ||
        data.getUTCMonth() !== mes - 1 ||
        data.getUTCDate() !== dia) {
        return { ok: false, valor: null };
    }

    if (naoFutura) {
        const hoje = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'America/Bahia',
            year: 'numeric', month: '2-digit', day: '2-digit'
        }).format(new Date());
        if (texto > hoje) {
            return { ok: false, valor: null };
        }
    }

    return { ok: true, valor: texto };
}

// Nome de pessoa: { nome, sobrenome } ou { nome_completo } (ou
// full_name, o nome antigo do campo). Sem caracteres de
// controle, sem dígitos nem símbolos de marcação; total até
// 100, como a coluna full_name. Devolve { ok, nomeCompleto,
// nome, sobrenome } ou { ok: false }.
function validarNomePessoa(corpo) {
    let nome = typeof corpo.nome === 'string'
        ? corpo.nome.trim().replace(/\s+/g, ' ')
        : '';
    let sobrenome = typeof corpo.sobrenome === 'string'
        ? corpo.sobrenome.trim().replace(/\s+/g, ' ')
        : '';

    const completoBruto = corpo.nome_completo ?? corpo.full_name;
    if (!nome && typeof completoBruto === 'string') {
        const completo = completoBruto.trim().replace(/\s+/g, ' ');
        const partes = completo.split(' ');
        nome = partes[0] || '';
        sobrenome = partes.slice(1).join(' ');
    }

    const parteValida = texto =>
        texto.length > 0 && texto.length <= 60 &&
        /^[\p{L}][\p{L}\s.'-]*$/u.test(texto);

    if (!parteValida(nome) ||
        (sobrenome && !parteValida(sobrenome))) {
        return { ok: false };
    }

    const nomeCompleto = sobrenome ? `${nome} ${sobrenome}` : nome;
    if (nomeCompleto.length > 100) {
        return { ok: false };
    }

    return { ok: true, nomeCompleto, nome, sobrenome };
}

module.exports = {
    emailValido,
    cpfValido,
    whatsappValido,
    normalizarWhatsappBr,
    UFS_VALIDAS,
    dataOpcionalValida,
    validarNomePessoa,
    textoObrigatorio,
    textoOpcional,
    idValido,
    corpoValido
};
