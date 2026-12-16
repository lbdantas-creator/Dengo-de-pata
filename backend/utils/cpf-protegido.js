// Proteção do CPF guardado (LGPD).
//
// O CPF completo não precisa ficar em texto no banco: para detectar
// cadastro duplicado basta um HMAC-SHA256 dele (só os dígitos), com a
// chave secreta CPF_HMAC_KEY do ambiente, e para a equipe reconhecer a
// conta bastam os 4 últimos dígitos. Sem a chave, o hash não pode ser
// calculado nem conferido, então as rotas mantêm o comportamento antigo
// (CPF em texto) até a chave ser configurada no Render — assim o deploy
// não derruba o cadastro antes da configuração. A chave nunca pode ser
// trocada depois de usada: hashes calculados com outra chave não batem
// e a duplicidade deixaria de ser detectada.

const crypto = require('crypto');

// A chave é lida a cada chamada (e não na subida do módulo) para os
// testes poderem ligar/desligar a proteção pelo ambiente.
function chaveCpf() {
    const chave = process.env.CPF_HMAC_KEY;
    return typeof chave === 'string' && chave.trim() ? chave : null;
}

function protecaoCpfAtiva() {
    return chaveCpf() !== null;
}

// Calcula a forma protegida de um CPF já limpo (só dígitos).
// Devolve null quando a chave não está configurada.
function protegerCpf(cpfLimpo) {
    const chave = chaveCpf();

    if (!chave || typeof cpfLimpo !== 'string' || !/^\d{11}$/.test(cpfLimpo)) {
        return null;
    }

    return {
        cpfHash: crypto
            .createHmac('sha256', chave)
            .update(cpfLimpo)
            .digest('hex'),
        cpfUltimosDigitos: cpfLimpo.slice(-4)
    };
}

// Forma mascarada para exibição à equipe, a partir dos 4 últimos
// dígitos: "***.***.472-5". Sem os dígitos, devolve null.
function cpfMascarado(cpfUltimosDigitos) {
    if (typeof cpfUltimosDigitos !== 'string' ||
        !/^\d{4}$/.test(cpfUltimosDigitos)) {
        return null;
    }

    return `***.***.${cpfUltimosDigitos.slice(0, 3)}-` +
        cpfUltimosDigitos.slice(3);
}

module.exports = {
    protecaoCpfAtiva,
    protegerCpf,
    cpfMascarado
};
