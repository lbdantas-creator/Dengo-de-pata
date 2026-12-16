// Rotas da newsletter: cadastro com confirmação (double opt-in) e
// descadastro por link.
//
// Fluxo:
// - POST / recebe o formulário e grava a inscrição como "pendente",
//   com token de confirmação (hash no banco, 48 horas) e token de
//   descadastro (hash no banco, sem prazo). Só depois de confirmar
//   pelo link do e-mail a inscrição vale ("confirmado") — ninguém
//   inscreve o e-mail de outra pessoa.
// - A resposta do POST é genérica e igual para e-mail novo, já
//   pendente, já confirmado ou já descadastrado (anti-enumeração).
//   "envio_disponivel" diz, sem fingir, se o Resend está
//   configurado: sem configuração (ou com o domínio ainda não
//   verificado), a inscrição fica pendente e nenhum e-mail sai.
// - POST /confirmar { token } confirma; POST /descadastrar
//   { token } descadastra. Os links do e-mail apontam para o site
//   (?newsletter-confirmar=... / ?newsletter-descadastrar=...),
//   que chama estas rotas. Token inválido/usado responde genérico.
// - Quem já descadastrou pode assinar de novo: a linha volta a
//   "pendente" e precisa confirmar outra vez.

const express = require('express');
const crypto = require('crypto');
const { rateLimit } = require('express-rate-limit');
const { verificarOrigem } = require('../middleware/origem');
const { emailValido, whatsappValido } = require('../utils/validacao');
const {
    emailConfigurado,
    linkConfirmacaoNewsletter,
    linkDescadastroNewsletter,
    enviarEmailNewsletterConfirmacao,
    enviarEmailNewsletterJaInscrito
} = require('../utils/email');

// Preferências oferecidas no formulário do site. Qualquer outro valor é
// rejeitado, para não guardar texto livre vindo de fora.
const PREFERENCIAS_PERMITIDAS = [
    'bem-estar-e-cuidados',
    'novidades-da-marca',
    'conteudos'
];

// Validade do link de confirmação: 48 horas.
const DURACAO_TOKEN_CONFIRMACAO = 48 * 60 * 60 * 1000;

const MENSAGEM_PEDIDO_RECEBIDO =
    'Pedido recebido! Para concluir a inscrição, confirme pelo ' +
    'link que enviamos ao e-mail informado. Sem a confirmação, ' +
    'nenhum e-mail da newsletter é enviado.';

const MENSAGEM_PEDIDO_SEM_ENVIO =
    'Pedido recebido e guardado como aguardando confirmação. O ' +
    'envio de e-mails está indisponível no momento, então o link ' +
    'de confirmação ainda não pôde ser enviado; tente assinar ' +
    'novamente mais tarde para receber o link.';

function gerarToken() {
    return crypto.randomBytes(32).toString('hex');
}

function gerarHashToken(token) {
    return crypto.createHash('sha256').update(token).digest('hex');
}

// Cria as rotas da newsletter usando o conjunto de conexões informado.
// Receber o pool por parâmetro permite testar as rotas com um banco
// falso; o envio do e-mail de confirmação também pode ser injetado.
function criarRotasNewsletter({
    pool,
    enviarEmail = enviarEmailNewsletterConfirmacao,
    enviarEmailJaInscrito = enviarEmailNewsletterJaInscrito
}) {
    const router = express.Router();

    const limitarNewsletter = rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 5,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: {
            mensagem: 'Muitas tentativas de cadastro. Aguarde 15 minutos e tente novamente.'
        }
    });

    const limitarToken = rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 10,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: {
            mensagem: 'Muitas tentativas. Aguarde 15 minutos e ' +
                'tente novamente.'
        }
    });

    async function enviarConfirmacao(email, tokenConfirmacao,
        tokenDescadastro) {
        try {
            return await enviarEmail({
                para: email,
                linkConfirmacao:
                    linkConfirmacaoNewsletter(tokenConfirmacao),
                linkDescadastro:
                    linkDescadastroNewsletter(tokenDescadastro)
            }) === true;
        } catch (erro) {
            console.warn(
                'Newsletter: falha ao enviar a confirmação ' +
                `(${erro.name || 'erro'}).`
            );
            return false;
        }
    }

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

        let envioDisponivel = emailConfigurado();

        try {
            const existente = await pool.query(
                `SELECT id, status FROM newsletter
                 WHERE LOWER(email) = $1`,
                [emailLimpo]
            );
            const linha = existente.rows[0];

            if (linha && linha.status === 'confirmado') {
                // Já confirmado (inclusive inscrição antiga, de
                // antes do double opt-in): gera um token de
                // descadastro novo e manda o e-mail "já está
                // inscrito" com o link de saída. A resposta é a
                // mesma dos outros casos.
                if (envioDisponivel) {
                    const tokenDescadastro = gerarToken();
                    await pool.query(
                        `UPDATE newsletter
                         SET token_descadastro_hash = $2
                         WHERE id = $1`,
                        [
                            linha.id,
                            gerarHashToken(tokenDescadastro)
                        ]
                    );
                    let enviado = false;
                    try {
                        enviado = await enviarEmailJaInscrito({
                            para: emailLimpo,
                            linkDescadastro:
                                linkDescadastroNewsletter(
                                    tokenDescadastro
                                )
                        }) === true;
                    } catch (erro) {
                        console.warn(
                            'Newsletter: falha ao enviar o ' +
                            `e-mail (${erro.name || 'erro'}).`
                        );
                    }
                    if (!enviado) {
                        envioDisponivel = false;
                    }
                }
            } else {
                const tokenConfirmacao = gerarToken();
                const tokenDescadastro = gerarToken();
                const expiracao = new Date(
                    Date.now() + DURACAO_TOKEN_CONFIRMACAO
                );

                if (linha) {
                    // Pendente (reenvia com token novo) ou
                    // descadastrado (volta a pendente e precisa
                    // confirmar de novo).
                    await pool.query(
                        `UPDATE newsletter
                         SET nome = $2, whatsapp = $3,
                             preferencia = $4, status = 'pendente',
                             confirmado_em = NULL,
                             descadastrado_em = NULL,
                             token_confirmacao_hash = $5,
                             token_confirmacao_expira_em = $6,
                             token_descadastro_hash = $7
                         WHERE id = $1`,
                        [
                            linha.id,
                            nomeLimpo,
                            whatsappLimpo,
                            preferenciaLimpa,
                            gerarHashToken(tokenConfirmacao),
                            expiracao,
                            gerarHashToken(tokenDescadastro)
                        ]
                    );
                } else {
                    await pool.query(
                        `INSERT INTO newsletter
                            (nome, email, whatsapp, preferencia,
                             status, token_confirmacao_hash,
                             token_confirmacao_expira_em,
                             token_descadastro_hash)
                         VALUES ($1, $2, $3, $4, 'pendente', $5, $6, $7)`,
                        [
                            nomeLimpo,
                            emailLimpo,
                            whatsappLimpo,
                            preferenciaLimpa,
                            gerarHashToken(tokenConfirmacao),
                            expiracao,
                            gerarHashToken(tokenDescadastro)
                        ]
                    );
                }

                // Sem envio configurado, nem tenta: a inscrição
                // fica pendente e a resposta conta isso. Se o
                // envio for recusado (ex.: domínio ainda não
                // verificado no Resend), a resposta também conta,
                // em vez de fingir que o link foi.
                if (envioDisponivel) {
                    const enviado = await enviarConfirmacao(
                        emailLimpo, tokenConfirmacao, tokenDescadastro
                    );
                    if (!enviado) {
                        envioDisponivel = false;
                    }
                }
            }

            return res.status(202).json({
                mensagem: envioDisponivel
                    ? MENSAGEM_PEDIDO_RECEBIDO
                    : MENSAGEM_PEDIDO_SEM_ENVIO,
                status: 'aguardando_confirmacao',
                envio_disponivel: envioDisponivel
            });

        } catch (erro) {
            console.error('Erro ao salvar cadastro:', erro.message);

            return res.status(500).json({
                mensagem: 'Não foi possível realizar o cadastro. Tente novamente.'
            });
        }
    });

    function tokenDoCorpo(req) {
        const token = req.body && typeof req.body.token === 'string'
            ? req.body.token.trim()
            : '';
        return token && token.length <= 256 ? token : null;
    }

    // CONFIRMAR A INSCRIÇÃO com o token do e-mail (uso único).
    router.post(
        '/confirmar',
        verificarOrigem,
        limitarToken,
        async (req, res) => {
            const token = tokenDoCorpo(req);

            if (!token) {
                return res.status(400).json({
                    mensagem: 'Este link de confirmação é inválido ' +
                        'ou expirou. Assine novamente para receber ' +
                        'um novo link.'
                });
            }

            try {
                const resultado = await pool.query(
                    `UPDATE newsletter
                     SET status = 'confirmado',
                         confirmado_em = NOW(),
                         token_confirmacao_hash = NULL,
                         token_confirmacao_expira_em = NULL
                     WHERE token_confirmacao_hash = $1
                       AND status = 'pendente'
                       AND token_confirmacao_expira_em > NOW()
                     RETURNING id`,
                    [gerarHashToken(token)]
                );

                if (resultado.rows.length === 0) {
                    return res.status(400).json({
                        mensagem: 'Este link de confirmação é ' +
                            'inválido ou expirou. Assine novamente ' +
                            'para receber um novo link.'
                    });
                }

                return res.status(200).json({
                    mensagem: 'Inscrição confirmada! Você passa a ' +
                        'receber a newsletter da Dengo de Pata.',
                    status: 'confirmado'
                });

            } catch (erro) {
                console.error(
                    'Erro ao confirmar newsletter:', erro.message
                );

                return res.status(500).json({
                    mensagem: 'Não foi possível confirmar a ' +
                        'inscrição.'
                });
            }
        }
    );

    // DESCADASTRAR com o token do e-mail. Vale para pendente ou
    // confirmado; depois de descadastrar, o token morre (assinar
    // de novo gera tokens novos e exige confirmação outra vez).
    router.post(
        '/descadastrar',
        verificarOrigem,
        limitarToken,
        async (req, res) => {
            const token = tokenDoCorpo(req);

            if (!token) {
                return res.status(400).json({
                    mensagem: 'Este link de descadastro é inválido ' +
                        'ou já foi utilizado.'
                });
            }

            try {
                const resultado = await pool.query(
                    `UPDATE newsletter
                     SET status = 'descadastrado',
                         descadastrado_em = NOW(),
                         token_confirmacao_hash = NULL,
                         token_confirmacao_expira_em = NULL,
                         token_descadastro_hash = NULL
                     WHERE token_descadastro_hash = $1
                       AND status <> 'descadastrado'
                     RETURNING id`,
                    [gerarHashToken(token)]
                );

                if (resultado.rows.length === 0) {
                    return res.status(400).json({
                        mensagem: 'Este link de descadastro é ' +
                            'inválido ou já foi utilizado.'
                    });
                }

                return res.status(200).json({
                    mensagem: 'Descadastro concluído. Você não ' +
                        'receberá mais a newsletter da Dengo de ' +
                        'Pata.',
                    status: 'descadastrado'
                });

            } catch (erro) {
                console.error(
                    'Erro ao descadastrar newsletter:', erro.message
                );

                return res.status(500).json({
                    mensagem: 'Não foi possível concluir o ' +
                        'descadastro.'
                });
            }
        }
    );

    return router;
}

module.exports = {
    criarRotasNewsletter,
    PREFERENCIAS_PERMITIDAS
};
