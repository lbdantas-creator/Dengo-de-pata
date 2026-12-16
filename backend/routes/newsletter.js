// Rotas da newsletter: cadastro a partir do formulário do site.

const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { verificarOrigem } = require('../middleware/origem');
const { emailValido, whatsappValido } = require('../utils/validacao');

// Preferências oferecidas no formulário do site. Qualquer outro valor é
// rejeitado, para não guardar texto livre vindo de fora.
const PREFERENCIAS_PERMITIDAS = [
    'bem-estar-e-cuidados',
    'novidades-da-marca',
    'conteudos'
];

// Cria as rotas da newsletter usando o conjunto de conexões informado.
// Receber o pool por parâmetro permite testar as rotas com um banco falso.
function criarRotasNewsletter({ pool }) {
    const router = express.Router();

    // Cria um limitador para evitar excesso de tentativas de cadastro
    const limitarNewsletter = rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 5,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: {
            mensagem: 'Muitas tentativas de cadastro. Aguarde 15 minutos e tente novamente.'
        }
    });

    // Recebe os dados preenchidos no formulário da newsletter
    router.post('/', verificarOrigem, limitarNewsletter, async (req, res) => {

        // Verifica se os dados recebidos são um objeto válido
        if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
            return res.status(400).json({
                mensagem: 'Os dados enviados são inválidos.'
            });
        }

        // Separa os dados enviados pelo formulário
        const { nome, email, whatsapp, preferencia } = req.body;

        // Verifica se o nome e o e-mail foram preenchidos como textos
        if (typeof nome !== 'string' || typeof email !== 'string') {
            return res.status(400).json({
                mensagem: 'Nome e e-mail são obrigatórios e devem ser textos.'
            });
        }

        // Remove espaços desnecessários no início e no final dos dados
        const nomeLimpo = nome.trim();
        const emailLimpo = email.trim().toLowerCase();

        // Verifica se o nome e o e-mail não estão vazios
        if (!nomeLimpo || !emailLimpo) {
            return res.status(400).json({
                mensagem: 'Nome e e-mail são obrigatórios.'
            });
        }

        // Verifica o tamanho máximo permitido para o nome
        if (nomeLimpo.length > 100) {
            return res.status(400).json({
                mensagem: 'O nome ou o e-mail ultrapassou o tamanho permitido.'
            });
        }

        // Verifica se o endereço de e-mail possui um formato válido
        if (!emailValido(emailLimpo)) {
            return res.status(400).json({
                mensagem: 'Informe um endereço de e-mail válido.'
            });
        }

        // O WhatsApp é opcional, mas, se enviado, precisa ter formato válido
        const whatsappLimpo = typeof whatsapp === 'string' && whatsapp.trim()
            ? whatsapp.trim()
            : null;

        if (whatsapp !== undefined && whatsapp !== null && whatsappLimpo !== null &&
            !whatsappValido(whatsappLimpo)) {
            return res.status(400).json({
                mensagem: 'O WhatsApp informado é inválido.'
            });
        }

        if (whatsapp !== undefined && whatsapp !== null && typeof whatsapp !== 'string') {
            return res.status(400).json({
                mensagem: 'O WhatsApp informado é inválido.'
            });
        }

        // A preferência é opcional, mas só aceita os valores do formulário
        const preferenciaLimpa = typeof preferencia === 'string' && preferencia.trim()
            ? preferencia.trim()
            : null;

        if (preferencia !== undefined && preferencia !== null &&
            (typeof preferencia !== 'string' ||
                (preferenciaLimpa !== null &&
                    !PREFERENCIAS_PERMITIDAS.includes(preferenciaLimpa)))) {
            return res.status(400).json({
                mensagem: 'A preferência informada é inválida.'
            });
        }

        try {
            // Envia os dados validados para a tabela newsletter no PostgreSQL
            await pool.query(
                `INSERT INTO newsletter (nome, email, whatsapp, preferencia)
                 VALUES ($1, $2, $3, $4)`,
                [nomeLimpo, emailLimpo, whatsappLimpo, preferenciaLimpa]
            );

            // Informa ao site que o cadastro foi salvo com sucesso
            return res.status(201).json({
                mensagem: 'Cadastro realizado com sucesso!'
            });

        } catch (erro) {

            // Verifica se o erro aconteceu porque o e-mail já está cadastrado
            if (erro.code === '23505') {
                return res.status(409).json({
                    mensagem: 'Este e-mail já está cadastrado na newsletter.'
                });
            }

            // Mostra o motivo do erro no terminal do servidor
            console.error('Erro ao salvar cadastro:', erro.message);

            // Informa ao site que ocorreu um erro no servidor
            return res.status(500).json({
                mensagem: 'Não foi possível realizar o cadastro. Tente novamente.'
            });
        }
    });

    return router;
}

module.exports = {
    criarRotasNewsletter,
    PREFERENCIAS_PERMITIDAS
};
