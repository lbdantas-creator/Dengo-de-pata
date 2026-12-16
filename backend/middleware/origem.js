// Middleware que verifica a origem das requisições que alteram dados.
//
// O CORS sozinho só impede que outro site *leia* a resposta no navegador;
// ele não impede o envio. Conferir o cabeçalho Origin aqui ajuda a bloquear
// envios forjados a partir de sites não autorizados (CSRF), já que o
// navegador sempre informa a origem verdadeira da página.

const { origensPermitidas } = require('../config');

function verificarOrigem(req, res, next) {
    // Identifica de onde veio a requisição.
    const origem = req.get('Origin');

    // Bloqueia qualquer origem que não esteja na lista.
    if (!origensPermitidas.includes(origem)) {
        return res.status(403).json({
            mensagem: 'Origem da requisição não autorizada.'
        });
    }

    // Permite que a requisição continue.
    next();
}

module.exports = {
    verificarOrigem
};
