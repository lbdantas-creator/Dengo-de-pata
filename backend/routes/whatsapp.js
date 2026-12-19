// Rotas públicas do WhatsApp oficial (migração 016):
//
// - GET /api/whatsapp/webhook: verificação da Meta
//   (hub.mode/hub.verify_token/hub.challenge);
// - POST /api/whatsapp/webhook: eventos da Meta sobre o corpo
//   BRUTO, com assinatura X-Hub-Signature-256 conferida pelo
//   WHATSAPP_APP_SECRET. Sem o segredo configurado, o POST é
//   recusado (403): nunca aceitamos confirmação forjada. Esta
//   rota é montada antes do parser JSON (app.js) justamente para
//   ter o corpo bruto da assinatura;
// - POST /api/whatsapp/processar: cron externo (header
//   x-dengo-cron-secret = WHATSAPP_CRON_SEGREDO) acorda o Render
//   e processa a fila na hora;
// - POST /api/confirmacao-presenca { token }: link "Confirmar
//   pelo site" do lembrete de 24h; token assinado e expirável,
//   confirmação idempotente, sem expor dado no token;
// - GET /api/teleconsulta/:token: botão "Entrar na teleconsulta"
//   do lembrete de 1h; redireciona (302) para o link efetivo
//   mais recente da consulta, ou responde JSON honesto quando o
//   link ainda não existe ou o token expirou.

const express = require('express');
const crypto = require('crypto');
const { rateLimit } = require('express-rate-limit');
const { corpoValido } = require('../utils/validacao');
const { linkTeleconsultaEfetivo } = require('../utils/clinico');
const {
    valorEnv,
    verificarToken,
    buscarConsulta,
    confirmarPresenca,
    processarWhatsapp,
    verificarAssinaturaWebhook,
    processarEventoWebhook,
    partesDataHora
} = require('../utils/whatsapp');

function segredoConfere(recebido, esperado) {
    if (!esperado || typeof recebido !== 'string' || !recebido) {
        return false;
    }
    const a = Buffer.from(recebido);
    const b = Buffer.from(esperado);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function criarRotasWhatsappWebhook({
    pool,
    whatsappEnv = process.env
}) {
    const router = express.Router();

    router.get('/', (req, res) => {
        const modo = req.query['hub.mode'];
        const token = req.query['hub.verify_token'];
        const desafio = req.query['hub.challenge'];
        const esperado = valorEnv(
            whatsappEnv, 'WHATSAPP_WEBHOOK_VERIFY_TOKEN'
        );

        if (modo === 'subscribe' && esperado &&
            segredoConfere(token, esperado) &&
            typeof desafio === 'string') {
            res.set('Content-Type', 'text/plain');
            return res.status(200).send(desafio);
        }

        return res.status(403).json({
            mensagem: 'Verificação do webhook recusada.'
        });
    });

    router.post('/', async (req, res) => {
        const segredo = valorEnv(
            whatsappEnv, 'WHATSAPP_APP_SECRET'
        );

        // Sem WHATSAPP_APP_SECRET não há como distinguir a Meta
        // de um forjador: recusa sem processar nada.
        if (!segredo) {
            console.error(
                'Webhook do WhatsApp recusado: ' +
                'WHATSAPP_APP_SECRET não configurado.'
            );
            return res.status(403).json({
                mensagem: 'Webhook não configurado.'
            });
        }

        const corpoBruto = Buffer.isBuffer(req.body)
            ? req.body
            : Buffer.from('');
        const assinatura = req.get('X-Hub-Signature-256');

        if (!verificarAssinaturaWebhook(
            corpoBruto, assinatura, segredo
        )) {
            return res.status(403).json({
                mensagem: 'Assinatura do webhook inválida.'
            });
        }

        let payload;
        try {
            payload = JSON.parse(corpoBruto.toString('utf8'));
        } catch {
            return res.status(400).json({
                mensagem: 'O corpo do webhook é inválido.'
            });
        }

        try {
            await processarEventoWebhook(pool, payload, {
                env: whatsappEnv
            });
        } catch (erro) {
            // Responder 500 faz a Meta reenviar; a deduplicação
            // por evento impede efeito duplicado no reenvio.
            console.error(
                'Erro ao processar webhook do WhatsApp:',
                erro.message
            );
            return res.status(500).json({
                mensagem: 'Não foi possível processar o evento.'
            });
        }

        return res.status(200).json({ recebido: true });
    });

    return router;
}

function criarRotasWhatsappPublico({
    pool,
    whatsappEnv = process.env,
    whatsappFetch = globalThis.fetch
}) {
    const router = express.Router();

    const limitarConfirmacao = rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 30,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: {
            mensagem: 'Muitas tentativas. Aguarde alguns minutos.'
        }
    });

    const limitarCron = rateLimit({
        windowMs: 60 * 1000,
        limit: 30,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: {
            mensagem: 'Muitas chamadas em pouco tempo.'
        }
    });

    // Cron externo: processa lembretes e fila agora. Sem o
    // segredo configurado, a rota fica fechada (503).
    router.post(
        '/whatsapp/processar',
        limitarCron,
        async (req, res) => {
            const esperado = valorEnv(
                whatsappEnv, 'WHATSAPP_CRON_SEGREDO'
            );
            if (!esperado) {
                return res.status(503).json({
                    mensagem: 'Processamento por cron não ' +
                        'configurado (WHATSAPP_CRON_SEGREDO).'
                });
            }
            if (!segredoConfere(
                req.get('x-dengo-cron-secret'), esperado
            )) {
                return res.status(403).json({
                    mensagem: 'Segredo do cron inválido.'
                });
            }

            try {
                const resumo = await processarWhatsapp(pool, {
                    env: whatsappEnv,
                    fetchImpl: whatsappFetch
                });
                return res.status(200).json({
                    mensagem: 'Fila do WhatsApp processada.',
                    resumo
                });
            } catch (erro) {
                console.error(
                    'Erro ao processar fila do WhatsApp:',
                    erro.message
                );
                return res.status(500).json({
                    mensagem: 'Não foi possível processar a fila.'
                });
            }
        }
    );

    // Confirmação pelo link do site (botão URL do lembrete 24h).
    router.post(
        '/confirmacao-presenca',
        limitarConfirmacao,
        async (req, res) => {
            res.set('Cache-Control', 'no-store');
            const tokenBruto = corpoValido(req.body) &&
                typeof req.body.token === 'string'
                ? req.body.token.trim()
                : null;

            const token = tokenBruto
                ? verificarToken(
                    tokenBruto,
                    valorEnv(
                        whatsappEnv,
                        'WHATSAPP_CONFIRMACAO_SEGREDO'
                    )
                )
                : null;

            if (!token || token.tipo !== 'c') {
                return res.status(400).json({
                    mensagem: 'Este link de confirmação é ' +
                        'inválido. Confirme pelo Clube Dengo ou ' +
                        'fale com a loja.'
                });
            }

            if (token.expirado) {
                return res.status(410).json({
                    mensagem: 'Este link de confirmação expirou. ' +
                        'Confirme pelo Clube Dengo ou fale com a ' +
                        'loja.'
                });
            }

            try {
                const resultado = await confirmarPresenca(pool, {
                    appointmentId: token.appointmentId,
                    via: 'link_confirmacao',
                    env: whatsappEnv
                });

                if (resultado.estado === 'nao_encontrado') {
                    return res.status(404).json({
                        mensagem: 'Consulta não encontrada.'
                    });
                }
                if (resultado.estado === 'status_invalido') {
                    return res.status(409).json({
                        mensagem: 'Esta consulta não está mais ' +
                            'ativa, então não dá para confirmar ' +
                            'presença.'
                    });
                }

                const consulta = resultado.consulta;
                const { data, hora } = partesDataHora(
                    consulta.data_hora
                );
                return res.status(200).json({
                    mensagem: resultado.estado === 'ja_confirmada'
                        ? 'Sua presença já estava confirmada. ' +
                            'Até lá!'
                        : 'Presença confirmada. Até lá!',
                    confirmada: true,
                    ja_confirmada:
                        resultado.estado === 'ja_confirmada',
                    consulta: {
                        pet_nome: consulta.pet_nome,
                        veterinario_nome:
                            consulta.veterinario_nome,
                        data,
                        hora,
                        modalidade_consulta:
                            consulta.modalidade_consulta
                    }
                });
            } catch (erro) {
                console.error(
                    'Erro ao confirmar presença pelo link:',
                    erro.message
                );
                return res.status(500).json({
                    mensagem: 'Não foi possível confirmar a ' +
                        'presença agora. Tente de novo.'
                });
            }
        }
    );

    // Botão "Entrar na teleconsulta": redireciona para o link
    // efetivo MAIS RECENTE (o da consulta ou o padrão atual do
    // veterinário), mesmo se ele mudou depois do lembrete.
    router.get(
        '/teleconsulta/:token',
        limitarConfirmacao,
        async (req, res) => {
            res.set('Cache-Control', 'no-store');
            const token = verificarToken(
                req.params.token,
                valorEnv(
                    whatsappEnv, 'WHATSAPP_CONFIRMACAO_SEGREDO'
                )
            );

            if (!token || token.tipo !== 't') {
                return res.status(400).json({
                    mensagem: 'Este link de teleconsulta é ' +
                        'inválido. Entre pelo Clube Dengo ou ' +
                        'fale com a loja.'
                });
            }

            if (token.expirado) {
                return res.status(410).json({
                    mensagem: 'Este link de teleconsulta expirou. ' +
                        'Entre pelo Clube Dengo ou fale com a ' +
                        'loja para remarcar.'
                });
            }

            try {
                const consulta = await buscarConsulta(
                    pool, token.appointmentId
                );
                if (!consulta) {
                    return res.status(404).json({
                        mensagem: 'Consulta não encontrada.'
                    });
                }

                if (!['aguardando_confirmacao', 'confirmado']
                    .includes(consulta.status)) {
                    return res.status(409).json({
                        mensagem: 'Esta consulta não está mais ' +
                            'ativa. Fale com a Dengo de Pata.'
                    });
                }

                const link = linkTeleconsultaEfetivo(
                    consulta, consulta.veterinario_link_padrao
                );
                if (!link) {
                    return res.status(200).json({
                        mensagem: 'O link da teleconsulta ainda ' +
                            'não foi cadastrado. A Dengo de Pata ' +
                            'foi avisada; tente de novo em alguns ' +
                            'minutos ou fale com a loja pelo ' +
                            'WhatsApp.',
                        link_disponivel: false
                    });
                }

                return res.redirect(302, link);
            } catch (erro) {
                console.error(
                    'Erro ao abrir link da teleconsulta:',
                    erro.message
                );
                return res.status(500).json({
                    mensagem: 'Não foi possível abrir a ' +
                        'teleconsulta agora. Tente de novo.'
                });
            }
        }
    );

    return router;
}

module.exports = {
    criarRotasWhatsappWebhook,
    criarRotasWhatsappPublico
};
