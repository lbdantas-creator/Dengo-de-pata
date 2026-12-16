// Middleware de papel (permissão) das contas.
//
// A Dengo de Pata tem três papéis:
// - cliente: usa o Clube Dengo (pets e agendamentos próprios);
// - funcionario: cuida da agenda e dos produtos (sem mexer em preço);
// - dono: tudo do funcionário, mais equipe, preços e resumo do negócio.
//
// Esconder um botão no front não protege nada: quem decide é o servidor.
// Este middleware roda depois do exigirAutenticacao (que preenche
// req.cliente) e responde 403 quando o papel não está na lista permitida.

const PAPEIS = ['cliente', 'funcionario', 'dono'];

// Papéis da equipe (quem trabalha na Dengo de Pata).
const PAPEIS_EQUIPE = ['funcionario', 'dono'];

function exigirPapel(...papeisPermitidos) {
    return function verificarPapel(req, res, next) {
        if (!req.cliente) {
            return res.status(401).json({
                mensagem: 'Faça login para continuar.'
            });
        }

        if (!papeisPermitidos.includes(req.cliente.role)) {
            return res.status(403).json({
                mensagem: 'Você não tem permissão para acessar esta área.'
            });
        }

        return next();
    };
}

module.exports = {
    PAPEIS,
    PAPEIS_EQUIPE,
    exigirPapel
};
