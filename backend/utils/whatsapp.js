// WhatsApp oficial (Cloud API da Meta) — migração 016.
//
// O que mora aqui:
// - configuração só por variáveis de ambiente (nomes em
//   ENV_WHATSAPP; valores nunca saem em resposta nem em log);
// - outbox idempotente (whatsapp_mensagens): toda mensagem nasce
//   gravada antes de qualquer envio, com status honesto. Sem
//   credenciais, o status é nao_enviado_configuracao — nunca
//   fingimos envio. Configurando depois, o scheduler retoma as
//   linhas nesse status enquanto ainda fizer sentido enviar;
// - scheduler de lembretes: janela de 24h (de T-24h até T-2h,
//   com botão Confirmar presença) e de 1h (de T-1h até T-5min,
//   só informação, sem cancelamento), em America/Bahia para os
//   textos; catch-up na subida do servidor + a cada 60s e pelo
//   endpoint de cron (routes/whatsapp.js). Render dormindo atrasa
//   o scheduler: o cron externo acorda e processa (docs);
// - tokens assinados (HMAC) de confirmação de presença e de
//   teleconsulta: o token não expõe dado nenhum, só o id da
//   consulta e o prazo, e confirmar é idempotente;
// - confirmação de presença com efeitos uma única vez: alertas
//   internos (equipe, dona e veterinário) e WhatsApp para o
//   veterinário e para a proprietária;
// - webhook: verificação, assinatura X-Hub-Signature-256,
//   deduplicação por evento e atualização de status da outbox.
//
// Templates e parâmetros exatos: docs/whatsapp-oficial.md.

const crypto = require('crypto');
const { FUSO_HORARIO } = require('./agendamento');
const { criarAlertaInterno } = require('./alertas-internos');
const { registrarAuditoria } = require('./auditoria');
const { linkTeleconsultaEfetivo } = require('./clinico');

// Versão determinística da Graph API. Atualizar este padrão é
// uma mudança deliberada de código; WHATSAPP_API_VERSAO pode
// sobrescrevê-lo no ambiente sem depender da data atual.
const VERSAO_PADRAO_WHATSAPP_API = 'v27.0';

const ENV_WHATSAPP = [
    'WHATSAPP_API_TOKEN',
    'WHATSAPP_PHONE_NUMBER_ID',
    'WHATSAPP_BUSINESS_ACCOUNT_ID',
    'WHATSAPP_APP_SECRET',
    'WHATSAPP_WEBHOOK_VERIFY_TOKEN',
    'WHATSAPP_API_VERSAO',
    'WHATSAPP_IDIOMA_TEMPLATE',
    'WHATSAPP_TEMPLATE_LEMBRETE_24H',
    'WHATSAPP_TEMPLATE_LEMBRETE_1H_PRESENCIAL',
    'WHATSAPP_TEMPLATE_LEMBRETE_1H_TELECONSULTA',
    'WHATSAPP_TEMPLATE_LEMBRETE_1H_TELECONSULTA_SEM_LINK',
    'WHATSAPP_TEMPLATE_PRESENCA_CONFIRMADA_VETERINARIO',
    'WHATSAPP_TEMPLATE_PRESENCA_CONFIRMADA_PROPRIETARIO',
    'WHATSAPP_PROPRIETARIO_NUMERO',
    'WHATSAPP_NUMERO_REMETENTE',
    'WHATSAPP_CONFIRMACAO_SEGREDO',
    'WHATSAPP_CRON_SEGREDO'
];

// Sem estas não há envio de verdade. WHATSAPP_API_VERSAO e
// WHATSAPP_IDIOMA_TEMPLATE têm padrão
// (VERSAO_PADRAO_WHATSAPP_API / pt_BR) e por isso
// não entram em "faltando"; WHATSAPP_PROPRIETARIO_NUMERO tem
// alternativa (store_settings.whatsapp_loja), mas continua
// listado como faltando para a dona enxergar a pendência.
const ENV_ESSENCIAIS_ENVIO = [
    'WHATSAPP_API_TOKEN',
    'WHATSAPP_PHONE_NUMBER_ID',
    'WHATSAPP_CONFIRMACAO_SEGREDO',
    'WHATSAPP_TEMPLATE_LEMBRETE_24H',
    'WHATSAPP_TEMPLATE_LEMBRETE_1H_PRESENCIAL',
    'WHATSAPP_TEMPLATE_LEMBRETE_1H_TELECONSULTA',
    'WHATSAPP_TEMPLATE_LEMBRETE_1H_TELECONSULTA_SEM_LINK',
    'WHATSAPP_TEMPLATE_PRESENCA_CONFIRMADA_VETERINARIO',
    'WHATSAPP_TEMPLATE_PRESENCA_CONFIRMADA_PROPRIETARIO'
];

const ENV_SEM_PADRAO = ENV_WHATSAPP.filter(nome =>
    nome !== 'WHATSAPP_API_VERSAO' &&
    nome !== 'WHATSAPP_IDIOMA_TEMPLATE'
);

const TEMPLATE_POR_TIPO = {
    lembrete_24h: 'WHATSAPP_TEMPLATE_LEMBRETE_24H',
    presenca_confirmada_veterinario:
        'WHATSAPP_TEMPLATE_PRESENCA_CONFIRMADA_VETERINARIO',
    presenca_confirmada_proprietario:
        'WHATSAPP_TEMPLATE_PRESENCA_CONFIRMADA_PROPRIETARIO'
};

const TEMPLATE_1H_POR_VARIANTE = {
    presencial: 'WHATSAPP_TEMPLATE_LEMBRETE_1H_PRESENCIAL',
    teleconsulta_com_link:
        'WHATSAPP_TEMPLATE_LEMBRETE_1H_TELECONSULTA',
    teleconsulta_sem_link:
        'WHATSAPP_TEMPLATE_LEMBRETE_1H_TELECONSULTA_SEM_LINK'
};

const MAX_TENTATIVAS = 5;
const ESPERA_ENTRE_TENTATIVAS_MIN = [1, 5, 15, 60];

function valorEnv(env, nome) {
    const valor = env ? env[nome] : undefined;
    return typeof valor === 'string' && valor.trim()
        ? valor.trim()
        : null;
}

function configuracaoWhatsapp(env = process.env) {
    const faltando = ENV_SEM_PADRAO.filter(
        nome => !valorEnv(env, nome)
    );
    const essenciaisFaltando = ENV_ESSENCIAIS_ENVIO.filter(
        nome => !valorEnv(env, nome)
    );
    return {
        configurado: essenciaisFaltando.length === 0,
        faltando,
        essenciaisFaltando,
        versao: valorEnv(env, 'WHATSAPP_API_VERSAO') ||
            VERSAO_PADRAO_WHATSAPP_API,
        idioma: valorEnv(env, 'WHATSAPP_IDIOMA_TEMPLATE') || 'pt_BR'
    };
}

// Número para a Cloud API: só dígitos com DDI 55. Aceita o
// cadastro como a pessoa digitou ("(71) 99999-9999",
// "+55 71 99999-9999"). Devolve null se não der para confiar.
function normalizarNumeroWhatsapp(valor) {
    if (typeof valor !== 'string' && typeof valor !== 'number') {
        return null;
    }
    const digitos = String(valor).replace(/\D/g, '');
    if (digitos.length === 10 || digitos.length === 11) {
        return `55${digitos}`;
    }
    if ((digitos.length === 12 || digitos.length === 13) &&
        digitos.startsWith('55')) {
        return digitos;
    }
    return null;
}

// Número mascarado para a Central: DDI + últimos 4 dígitos.
function mascararNumero(numero) {
    const digitos = normalizarNumeroWhatsapp(numero) ||
        (typeof numero === 'string'
            ? numero.replace(/\D/g, '')
            : '');
    if (digitos.length < 4) {
        return null;
    }
    return `+55 *****${digitos.slice(-4)}`;
}

function partesDataHora(dataHora) {
    const partes = new Intl.DateTimeFormat('pt-BR', {
        timeZone: FUSO_HORARIO,
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23'
    }).formatToParts(new Date(dataHora));
    const valor = {};
    for (const parte of partes) {
        valor[parte.type] = parte.value;
    }
    return {
        data: `${valor.day}/${valor.month}/${valor.year}`,
        hora: `${valor.hour}:${valor.minute}`
    };
}

function textoModalidade(modalidadeConsulta) {
    return modalidadeConsulta === 'teleconsulta'
        ? 'por teleconsulta (online)'
        : 'presencial no Shopping Barra, Salvador';
}

// ---------- tokens assinados ----------

function base64Url(texto) {
    return Buffer.from(texto, 'utf8').toString('base64url');
}

// Token compacto: payload base64url + HMAC-SHA256 base64url.
// O payload só tem tipo ('c' confirmar, 't' teleconsulta), id da
// consulta e expiração — nenhum dado pessoal.
function assinarToken({ tipo, appointmentId, expiraEm }, segredo) {
    if (!segredo) {
        return null;
    }
    const payload = base64Url(JSON.stringify({
        v: 1,
        t: tipo,
        a: String(appointmentId),
        e: Math.floor(new Date(expiraEm).getTime() / 1000)
    }));
    const assinatura = crypto
        .createHmac('sha256', segredo)
        .update(payload)
        .digest('base64url');
    return `${payload}.${assinatura}`;
}

function verificarToken(token, segredo, agora = new Date()) {
    if (!segredo || typeof token !== 'string' ||
        token.length > 512) {
        return null;
    }
    const [payload, assinatura, ...resto] = token.split('.');
    if (!payload || !assinatura || resto.length > 0) {
        return null;
    }

    const esperada = crypto
        .createHmac('sha256', segredo)
        .update(payload)
        .digest('base64url');
    const recebidaBuffer = Buffer.from(assinatura);
    const esperadaBuffer = Buffer.from(esperada);
    if (recebidaBuffer.length !== esperadaBuffer.length ||
        !crypto.timingSafeEqual(recebidaBuffer, esperadaBuffer)) {
        return null;
    }

    let dados;
    try {
        dados = JSON.parse(
            Buffer.from(payload, 'base64url').toString('utf8')
        );
    } catch {
        return null;
    }

    if (!dados || dados.v !== 1 ||
        !['c', 't'].includes(dados.t) ||
        !/^\d+$/.test(String(dados.a)) ||
        !Number.isInteger(dados.e)) {
        return null;
    }

    if (dados.e * 1000 <= new Date(agora).getTime()) {
        return { expirado: true, tipo: dados.t, appointmentId: dados.a };
    }

    return {
        expirado: false,
        tipo: dados.t,
        appointmentId: String(dados.a)
    };
}

// ---------- consulta completa (joins) ----------

const COLUNAS_CONSULTA_WHATSAPP = `
    a.id AS agendamento_id,
    a.customer_id, a.pet_id, a.servico, a.data_hora, a.status,
    a.observacoes, a.veterinario_id, a.valor_consulta_centavos,
    a.modalidade_consulta, a.link_teleconsulta,
    a.presenca_confirmada_em, a.presenca_confirmada_via,
    a.lembretes_whatsapp_consentidos,
    p.nome AS pet_nome,
    c.full_name AS cliente_nome,
    c.whatsapp AS cliente_whatsapp,
    c.email AS cliente_email,
    v.nome AS veterinario_nome,
    v.whatsapp AS veterinario_whatsapp,
    v.link_teleconsulta_padrao AS veterinario_link_padrao
`;

const FROM_CONSULTA_WHATSAPP = `
    FROM appointments a
    INNER JOIN pets p ON p.id = a.pet_id
    INNER JOIN customers c ON c.id = a.customer_id
    LEFT JOIN veterinarians v ON v.id = a.veterinario_id
`;

async function buscarConsulta(pool, appointmentId) {
    const resultado = await pool.query(
        `SELECT ${COLUNAS_CONSULTA_WHATSAPP}
         ${FROM_CONSULTA_WHATSAPP}
         WHERE a.id = $1`,
        [appointmentId]
    );
    return resultado.rows[0] || null;
}

// ---------- outbox ----------

async function enfileirarMensagem(pool, {
    chaveIdempotencia,
    tipo,
    variante = null,
    appointmentId = null,
    destinatarioTipo,
    numeroDestino = null,
    templateNome = null,
    idioma = 'pt_BR',
    parametros = [],
    botoes = [],
    status = 'pendente',
    erro = null
}) {
    const resultado = await pool.query(
        `INSERT INTO whatsapp_mensagens
            (chave_idempotencia, tipo, variante, appointment_id,
             destinatario_tipo, numero_destino, template_nome,
             idioma, parametros, botoes, status, erro)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb,
                 $10::jsonb, $11, $12)
         ON CONFLICT (chave_idempotencia) DO NOTHING
         RETURNING id`,
        [
            chaveIdempotencia,
            tipo,
            variante,
            appointmentId,
            destinatarioTipo,
            numeroDestino,
            templateNome,
            idioma,
            JSON.stringify(parametros),
            JSON.stringify(botoes),
            status,
            erro
        ]
    );
    return resultado.rows.length > 0;
}

// Consulta cancelada/concluída não recebe lembrete: o que ainda
// estava na fila vira 'cancelado' (visível na Central).
async function cancelarLembretesPendentes(pool, appointmentId) {
    try {
        await pool.query(
            `UPDATE whatsapp_mensagens
             SET status = 'cancelado', updated_at = NOW()
             WHERE appointment_id = $1
               AND tipo IN ('lembrete_24h', 'lembrete_1h')
               AND status IN ('pendente',
                              'nao_enviado_configuracao')`,
            [appointmentId]
        );
    } catch (erro) {
        console.error(
            'Não foi possível cancelar lembretes pendentes:',
            erro.message
        );
    }
}

function janelaLembrete(tipo, dataHora) {
    const inicioConsulta = new Date(dataHora).getTime();
    if (tipo === 'lembrete_24h') {
        return {
            abre: inicioConsulta - 24 * 60 * 60 * 1000,
            fecha: inicioConsulta - 2 * 60 * 60 * 1000
        };
    }
    return {
        abre: inicioConsulta - 60 * 60 * 1000,
        fecha: inicioConsulta - 5 * 60 * 1000
    };
}

// Parâmetros e botões do lembrete a partir da consulta ATUAL:
// se o link da teleconsulta mudou depois de enfileirar, o envio
// usa o link (e o template) mais recente.
function montarLembrete(consulta, tipo, env) {
    const { data, hora } = partesDataHora(consulta.data_hora);
    const segredo = valorEnv(env, 'WHATSAPP_CONFIRMACAO_SEGREDO');
    const inicio = new Date(consulta.data_hora).getTime();

    if (tipo === 'lembrete_24h') {
        const token = assinarToken({
            tipo: 'c',
            appointmentId: consulta.agendamento_id,
            expiraEm: new Date(inicio + 30 * 60 * 1000)
        }, segredo);
        return {
            variante: null,
            templateEnv: TEMPLATE_POR_TIPO.lembrete_24h,
            parametros: [
                consulta.cliente_nome,
                consulta.pet_nome,
                consulta.veterinario_nome || 'veterinário',
                data,
                hora,
                textoModalidade(consulta.modalidade_consulta)
            ],
            botoes: token
                ? [
                    {
                        sub_type: 'quick_reply',
                        index: '0',
                        payload: token
                    },
                    {
                        sub_type: 'url',
                        index: '1',
                        texto: token
                    }
                ]
                : []
        };
    }

    const parametros = [
        consulta.cliente_nome,
        consulta.pet_nome,
        consulta.veterinario_nome || 'veterinário',
        data,
        hora
    ];

    if (consulta.modalidade_consulta !== 'teleconsulta') {
        return {
            variante: 'presencial',
            templateEnv: TEMPLATE_1H_POR_VARIANTE.presencial,
            parametros,
            botoes: []
        };
    }

    const linkEfetivo = linkTeleconsultaEfetivo(
        consulta, consulta.veterinario_link_padrao
    );

    if (!linkEfetivo) {
        return {
            variante: 'teleconsulta_sem_link',
            templateEnv:
                TEMPLATE_1H_POR_VARIANTE.teleconsulta_sem_link,
            parametros,
            botoes: []
        };
    }

    const token = assinarToken({
        tipo: 't',
        appointmentId: consulta.agendamento_id,
        expiraEm: new Date(inicio + 2 * 60 * 60 * 1000)
    }, segredo);

    return {
        variante: 'teleconsulta_com_link',
        templateEnv: TEMPLATE_1H_POR_VARIANTE.teleconsulta_com_link,
        parametros,
        botoes: token
            ? [{ sub_type: 'url', index: '0', texto: token }]
            : []
    };
}

async function alertarTeleconsultaSemLink(pool, consulta) {
    const { data, hora } = partesDataHora(consulta.data_hora);
    const mensagem =
        `A teleconsulta de ${consulta.pet_nome} com ` +
        `${consulta.veterinario_nome || 'o veterinário'} em ` +
        `${data} às ${hora} ainda não tem link. O tutor recebeu ` +
        'o lembrete sem botão; cadastre o link da consulta ou o ' +
        'link padrão do veterinário.';
    const base = {
        tipo: 'teleconsulta_sem_link',
        titulo: 'Teleconsulta sem link',
        mensagem,
        appointmentId: consulta.agendamento_id,
        petId: consulta.pet_id
    };
    await criarAlertaInterno(pool, {
        ...base,
        destinatarioTipo: 'equipe',
        chaveIdempotencia:
            `teleconsulta-sem-link:${consulta.agendamento_id}:equipe`
    });
    await criarAlertaInterno(pool, {
        ...base,
        destinatarioTipo: 'dono',
        chaveIdempotencia:
            `teleconsulta-sem-link:${consulta.agendamento_id}:dono`
    });
    if (consulta.veterinario_id) {
        await criarAlertaInterno(pool, {
            ...base,
            destinatarioTipo: 'veterinario',
            veterinarioId: consulta.veterinario_id,
            chaveIdempotencia:
                `teleconsulta-sem-link:${consulta.agendamento_id}` +
                ':veterinario'
        });
    }
}

// Varre as consultas na janela e enfileira (ou registra o motivo
// de não enviar, uma vez só, pela chave de idempotência).
async function enfileirarLembretes(pool, { env, agora }) {
    const agoraMs = new Date(agora).getTime();
    const resultado = await pool.query(
        `SELECT ${COLUNAS_CONSULTA_WHATSAPP}
         ${FROM_CONSULTA_WHATSAPP}
         WHERE a.servico = 'Consulta veterinária'
           AND a.veterinario_id IS NOT NULL
           AND a.status IN ('aguardando_confirmacao', 'confirmado')
           AND a.data_hora >= $1
           AND a.data_hora <= $2
         ORDER BY a.data_hora ASC`,
        [
            new Date(agoraMs - 24 * 60 * 60 * 1000),
            new Date(agoraMs + 24 * 60 * 60 * 1000 + 60 * 1000)
        ]
    );

    let enfileiradas = 0;
    const idioma = configuracaoWhatsapp(env).idioma;

    for (const consulta of resultado.rows) {
        for (const tipo of ['lembrete_24h', 'lembrete_1h']) {
            const janela = janelaLembrete(tipo, consulta.data_hora);
            if (agoraMs < janela.abre) {
                continue;
            }

            const numero = normalizarNumeroWhatsapp(
                consulta.cliente_whatsapp
            );
            const montado = montarLembrete(consulta, tipo, env);

            let status = 'pendente';
            let erro = null;
            if (!consulta.lembretes_whatsapp_consentidos) {
                status = 'nao_enviado_sem_consentimento';
                erro = 'O tutor não autorizou lembretes por ' +
                    'WhatsApp neste agendamento.';
            } else if (!numero) {
                status = 'nao_enviado_sem_numero';
                erro = 'O tutor não tem um WhatsApp válido no ' +
                    'cadastro.';
            } else if (agoraMs > janela.fecha) {
                status = 'nao_enviado_atrasado';
                erro = 'A janela de envio deste lembrete já ' +
                    'passou quando o servidor processou a fila ' +
                    '(servidor dormindo ou fora do ar).';
            }

            const criou = await enfileirarMensagem(pool, {
                chaveIdempotencia:
                    `${tipo}:${consulta.agendamento_id}`,
                tipo,
                variante: montado.variante,
                appointmentId: consulta.agendamento_id,
                destinatarioTipo: 'cliente',
                numeroDestino: numero,
                templateNome: valorEnv(env, montado.templateEnv),
                idioma,
                parametros: montado.parametros,
                botoes: montado.botoes,
                status,
                erro
            });

            if (criou) {
                enfileiradas += 1;
                if (tipo === 'lembrete_1h' &&
                    montado.variante === 'teleconsulta_sem_link' &&
                    status === 'pendente') {
                    await alertarTeleconsultaSemLink(pool, consulta);
                }
            }
        }
    }

    return {
        candidatos: resultado.rows.length,
        enfileiradas
    };
}

// ---------- envio ----------

function faltandoParaMensagem(env, mensagem, montado) {
    const faltando = [];
    if (!valorEnv(env, 'WHATSAPP_API_TOKEN')) {
        faltando.push('WHATSAPP_API_TOKEN');
    }
    if (!valorEnv(env, 'WHATSAPP_PHONE_NUMBER_ID')) {
        faltando.push('WHATSAPP_PHONE_NUMBER_ID');
    }
    const templateEnv = montado
        ? montado.templateEnv
        : mensagem.tipo === 'lembrete_1h'
            ? TEMPLATE_1H_POR_VARIANTE[mensagem.variante] ||
                TEMPLATE_1H_POR_VARIANTE.presencial
            : TEMPLATE_POR_TIPO[mensagem.tipo];
    if (templateEnv && !valorEnv(env, templateEnv)) {
        faltando.push(templateEnv);
    }
    const precisaSegredo =
        mensagem.tipo === 'lembrete_24h' ||
        (montado &&
            montado.variante === 'teleconsulta_com_link');
    if (precisaSegredo &&
        !valorEnv(env, 'WHATSAPP_CONFIRMACAO_SEGREDO')) {
        faltando.push('WHATSAPP_CONFIRMACAO_SEGREDO');
    }
    return { faltando, templateEnv };
}

async function atualizarMensagem(pool, id, {
    status,
    erro = null,
    proximaTentativaEm = null,
    providerMessageId = null,
    templateNome = null,
    parametros = null,
    botoes = null,
    variante = null,
    enviadoEm = null
}) {
    await pool.query(
        `UPDATE whatsapp_mensagens
         SET status = $2,
             erro = $3,
             proxima_tentativa_em = $4,
             provider_message_id =
                 COALESCE($5, provider_message_id),
             template_nome = COALESCE($6, template_nome),
             parametros = COALESCE($7::jsonb, parametros),
             botoes = COALESCE($8::jsonb, botoes),
             variante = COALESCE($9, variante),
             enviado_em = COALESCE($10, enviado_em),
             updated_at = NOW()
         WHERE id = $1`,
        [
            id,
            status,
            erro,
            proximaTentativaEm,
            providerMessageId,
            templateNome,
            parametros === null
                ? null
                : JSON.stringify(parametros),
            botoes === null ? null : JSON.stringify(botoes),
            variante,
            enviadoEm
        ]
    );
}

async function enviarMensagem(pool, mensagem, {
    env,
    fetchImpl,
    agora
}) {
    const agoraData = new Date(agora);
    let montado = null;
    let numeroDestino = mensagem.numero_destino;

    // Lembrete é remontado na hora do envio: link da teleconsulta,
    // número e textos valem os mais recentes, e janela vencida ou
    // consulta cancelada/concluída não envia.
    if (mensagem.tipo === 'lembrete_24h' ||
        mensagem.tipo === 'lembrete_1h') {
        const consulta = await buscarConsulta(
            pool, mensagem.appointment_id
        );
        if (!consulta ||
            !['aguardando_confirmacao', 'confirmado']
                .includes(consulta.status)) {
            await atualizarMensagem(pool, mensagem.id, {
                status: 'cancelado',
                erro: 'A consulta não está mais ativa.'
            });
            return 'cancelado';
        }
        const janela = janelaLembrete(
            mensagem.tipo, consulta.data_hora
        );
        if (agoraData.getTime() > janela.fecha) {
            await atualizarMensagem(pool, mensagem.id, {
                status: 'nao_enviado_atrasado',
                erro: 'A janela de envio deste lembrete já ' +
                    'passou quando o servidor processou a fila.'
            });
            return 'nao_enviado_atrasado';
        }
        if (!consulta.lembretes_whatsapp_consentidos) {
            await atualizarMensagem(pool, mensagem.id, {
                status: 'nao_enviado_sem_consentimento',
                erro: 'O tutor não autorizou lembretes por ' +
                    'WhatsApp neste agendamento.'
            });
            return 'nao_enviado_sem_consentimento';
        }
        numeroDestino = normalizarNumeroWhatsapp(
            consulta.cliente_whatsapp
        );
        if (!numeroDestino) {
            await atualizarMensagem(pool, mensagem.id, {
                status: 'nao_enviado_sem_numero',
                erro: 'O tutor não tem um WhatsApp válido no ' +
                    'cadastro.'
            });
            return 'nao_enviado_sem_numero';
        }
        montado = montarLembrete(consulta, mensagem.tipo, env);
        if (mensagem.tipo === 'lembrete_1h' &&
            montado.variante === 'teleconsulta_sem_link') {
            await alertarTeleconsultaSemLink(pool, consulta);
        }
    }

    const { faltando, templateEnv } = faltandoParaMensagem(
        env, mensagem, montado
    );
    const parametros = montado
        ? montado.parametros
        : (typeof mensagem.parametros === 'string'
            ? JSON.parse(mensagem.parametros)
            : mensagem.parametros || []);
    const botoes = montado
        ? montado.botoes
        : (typeof mensagem.botoes === 'string'
            ? JSON.parse(mensagem.botoes)
            : mensagem.botoes || []);
    const variante = montado ? montado.variante : mensagem.variante;

    if (faltando.length > 0) {
        await atualizarMensagem(pool, mensagem.id, {
            status: 'nao_enviado_configuracao',
            erro: 'WhatsApp oficial ainda não configurado: ' +
                `faltam ${faltando.join(', ')}.`,
            parametros,
            botoes,
            variante
        });
        return 'nao_enviado_configuracao';
    }

    if (!numeroDestino) {
        await atualizarMensagem(pool, mensagem.id, {
            status: 'nao_enviado_sem_numero',
            erro: 'Destinatário sem número de WhatsApp válido.'
        });
        return 'nao_enviado_sem_numero';
    }

    // Reserva a linha antes de chamar a Meta: scheduler e cron
    // rodando juntos não enviam a mesma mensagem duas vezes.
    const reserva = await pool.query(
        `UPDATE whatsapp_mensagens
         SET status = 'enviando', tentativas = tentativas + 1,
             updated_at = NOW()
         WHERE id = $1
           AND status IN ('pendente',
                          'nao_enviado_configuracao', 'falha')
         RETURNING id, tentativas`,
        [mensagem.id]
    );
    if (reserva.rows.length === 0) {
        return 'ja_reservada';
    }
    const tentativas = Number(reserva.rows[0].tentativas) || 1;

    const configuracao = configuracaoWhatsapp(env);
    const templateNome = valorEnv(env, templateEnv);
    const componentes = [{
        type: 'body',
        parameters: parametros.map(texto => ({
            type: 'text',
            // A Meta recusa parâmetro com quebra de linha, tab
            // ou vazio; nome cadastrado pode trazer isso.
            text: String(texto).replace(/\s+/g, ' ').trim() || '-'
        }))
    }];
    for (const botao of botoes) {
        componentes.push({
            type: 'button',
            sub_type: botao.sub_type,
            index: botao.index,
            parameters: [botao.sub_type === 'quick_reply'
                ? { type: 'payload', payload: botao.payload }
                : { type: 'text', text: botao.texto }]
        });
    }

    const corpo = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: numeroDestino,
        type: 'template',
        template: {
            name: templateNome,
            language: { code: configuracao.idioma },
            components: componentes
        }
    };

    let resposta;
    let dadosResposta = null;
    try {
        resposta = await fetchImpl(
            `https://graph.facebook.com/${configuracao.versao}/` +
            `${valorEnv(env, 'WHATSAPP_PHONE_NUMBER_ID')}/messages`,
            {
                method: 'POST',
                headers: {
                    Authorization:
                        `Bearer ${valorEnv(env, 'WHATSAPP_API_TOKEN')}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(corpo),
                signal: typeof AbortSignal !== 'undefined' &&
                    AbortSignal.timeout
                    ? AbortSignal.timeout(10000)
                    : undefined
            }
        );
        try {
            dadosResposta = await resposta.json();
        } catch {
            dadosResposta = null;
        }
    } catch (erroRede) {
        const repetir = tentativas < MAX_TENTATIVAS;
        await atualizarMensagem(pool, mensagem.id, {
            status: 'falha',
            erro: 'Falha de rede ao falar com a Meta: ' +
                `${erroRede.message}`,
            proximaTentativaEm: repetir
                ? new Date(
                    agoraData.getTime() +
                    ESPERA_ENTRE_TENTATIVAS_MIN[
                        Math.min(
                            tentativas - 1,
                            ESPERA_ENTRE_TENTATIVAS_MIN.length - 1
                        )
                    ] * 60 * 1000
                )
                : null,
            templateNome,
            parametros,
            botoes,
            variante
        });
        return 'falha';
    }

    const providerId = dadosResposta &&
        Array.isArray(dadosResposta.messages) &&
        dadosResposta.messages[0]
        ? dadosResposta.messages[0].id
        : null;

    if (resposta.ok && providerId) {
        await atualizarMensagem(pool, mensagem.id, {
            status: 'enviado',
            erro: null,
            providerMessageId: providerId,
            templateNome,
            parametros,
            botoes,
            variante,
            enviadoEm: agoraData
        });
        return 'enviado';
    }

    const erroMeta = dadosResposta && dadosResposta.error
        ? dadosResposta.error
        : null;
    const repetir = tentativas < MAX_TENTATIVAS &&
        (resposta.status === 429 || resposta.status >= 500);
    await atualizarMensagem(pool, mensagem.id, {
        status: 'falha',
        erro: erroMeta
            ? `Meta recusou o envio (código ${erroMeta.code}): ` +
                `${erroMeta.message || 'erro sem descrição'}`
            : `Meta recusou o envio (HTTP ${resposta.status}).`,
        proximaTentativaEm: repetir
            ? new Date(
                agoraData.getTime() +
                ESPERA_ENTRE_TENTATIVAS_MIN[
                    Math.min(
                        tentativas - 1,
                        ESPERA_ENTRE_TENTATIVAS_MIN.length - 1
                    )
                ] * 60 * 1000
            )
            : null,
        templateNome,
        parametros,
        botoes,
        variante
    });
    return 'falha';
}

// Um ciclo completo: enfileira lembretes das janelas abertas (e
// registra atrasados/sem consentimento/sem número uma vez) e
// envia o que está pendente e vencido para tentativa.
async function processarWhatsapp(pool, {
    env = process.env,
    fetchImpl = globalThis.fetch,
    agora = new Date()
} = {}) {
    const agoraData = new Date(agora);

    // Linha presa em 'enviando' (servidor caiu no meio do envio)
    // volta para a fila depois de 10 minutos.
    await pool.query(
        `UPDATE whatsapp_mensagens
         SET status = 'pendente', updated_at = NOW()
         WHERE status = 'enviando' AND updated_at < $1`,
        [new Date(agoraData.getTime() - 10 * 60 * 1000)]
    );

    const enfileiramento = await enfileirarLembretes(pool, {
        env,
        agora: agoraData
    });

    const pendentes = await pool.query(
        `SELECT id, chave_idempotencia, tipo, variante,
                appointment_id, destinatario_tipo, numero_destino,
                template_nome, idioma, parametros, botoes, status,
                tentativas, proxima_tentativa_em, created_at
         FROM whatsapp_mensagens
         WHERE status IN ('pendente',
                          'nao_enviado_configuracao', 'falha')
           AND (proxima_tentativa_em IS NULL
                OR proxima_tentativa_em <= $1)
         ORDER BY created_at ASC, id ASC
         LIMIT 100`,
        [agoraData]
    );

    const resumo = {
        candidatos: enfileiramento.candidatos,
        enfileiradas: enfileiramento.enfileiradas,
        enviadas: 0,
        falhas: 0,
        nao_enviadas: 0,
        canceladas: 0
    };

    for (const mensagem of pendentes.rows) {
        // Falha definitiva (sem próxima tentativa) não volta.
        if (mensagem.status === 'falha' &&
            (!mensagem.proxima_tentativa_em ||
                Number(mensagem.tentativas) >= MAX_TENTATIVAS)) {
            continue;
        }
        const resultado = await enviarMensagem(pool, mensagem, {
            env,
            fetchImpl,
            agora: agoraData
        });
        if (resultado === 'enviado') {
            resumo.enviadas += 1;
        } else if (resultado === 'falha') {
            resumo.falhas += 1;
        } else if (resultado === 'cancelado') {
            resumo.canceladas += 1;
        } else if (resultado.startsWith('nao_enviado')) {
            resumo.nao_enviadas += 1;
        }
    }

    return resumo;
}

// Scheduler do servidor: catch-up imediato na subida e depois a
// cada 60s. Sem sobreposição: se um ciclo demorar, o próximo
// espera. O timer não segura o processo aberto (unref).
function iniciarAgendadorWhatsapp({
    pool,
    env = process.env,
    fetchImpl = globalThis.fetch,
    intervaloMs = 60 * 1000
}) {
    let rodando = false;
    let avisouSemTabela = false;
    const ciclo = async () => {
        if (rodando) {
            return;
        }
        rodando = true;
        try {
            await processarWhatsapp(pool, { env, fetchImpl });
            avisouSemTabela = false;
        } catch (erro) {
            // Código publicado antes da migração 016: avisa uma
            // vez, sem encher o log a cada minuto.
            if (erro.code === '42P01') {
                if (!avisouSemTabela) {
                    avisouSemTabela = true;
                    console.error(
                        'Scheduler do WhatsApp aguardando a ' +
                        'migração 016 (tabela ainda não existe).'
                    );
                }
            } else {
                console.error(
                    'Erro no scheduler do WhatsApp:', erro.message
                );
            }
        } finally {
            rodando = false;
        }
    };

    ciclo();
    const timer = setInterval(ciclo, intervaloMs);
    if (timer.unref) {
        timer.unref();
    }
    return timer;
}

// ---------- confirmação de presença ----------

async function numeroProprietario(pool, env) {
    const doEnv = normalizarNumeroWhatsapp(
        valorEnv(env, 'WHATSAPP_PROPRIETARIO_NUMERO')
    );
    if (doEnv) {
        return doEnv;
    }
    try {
        const resultado = await pool.query(
            'SELECT whatsapp_loja FROM store_settings WHERE id = 1'
        );
        if (resultado.rows.length) {
            return normalizarNumeroWhatsapp(
                resultado.rows[0].whatsapp_loja
            );
        }
    } catch (erro) {
        console.error(
            'Não foi possível ler o WhatsApp da loja:', erro.message
        );
    }
    return null;
}

// Confirma a presença uma única vez. Repetir (botão do WhatsApp,
// link do site, botão do Clube) devolve ja_confirmada sem duplicar
// alerta nem mensagem.
async function confirmarPresenca(pool, {
    appointmentId,
    via,
    env = process.env,
    agora = new Date(),
    ator = null
}) {
    const consulta = await buscarConsulta(pool, appointmentId);
    if (!consulta) {
        return { estado: 'nao_encontrado' };
    }

    if (consulta.presenca_confirmada_em) {
        return { estado: 'ja_confirmada', consulta };
    }

    if (!['aguardando_confirmacao', 'confirmado']
        .includes(consulta.status) ||
        consulta.servico !== 'Consulta veterinária') {
        return { estado: 'status_invalido', consulta };
    }

    const atualizado = await pool.query(
        `UPDATE appointments
         SET presenca_confirmada_em = $2,
             presenca_confirmada_via = $3,
             updated_at = NOW()
         WHERE id = $1 AND presenca_confirmada_em IS NULL
         RETURNING id, presenca_confirmada_em,
                   presenca_confirmada_via`,
        [appointmentId, new Date(agora), via]
    );

    if (atualizado.rows.length === 0) {
        // Outra confirmação chegou primeiro (corrida).
        const deNovo = await buscarConsulta(pool, appointmentId);
        return { estado: 'ja_confirmada', consulta: deNovo };
    }

    consulta.presenca_confirmada_em =
        atualizado.rows[0].presenca_confirmada_em;
    consulta.presenca_confirmada_via =
        atualizado.rows[0].presenca_confirmada_via;

    const { data, hora } = partesDataHora(consulta.data_hora);
    const modalidade = textoModalidade(consulta.modalidade_consulta);
    const mensagemAlerta =
        `${consulta.cliente_nome} confirmou presença na consulta ` +
        `de ${consulta.pet_nome} com ` +
        `${consulta.veterinario_nome || 'o veterinário'} em ` +
        `${data} às ${hora} (${modalidade}).`;
    const baseAlerta = {
        tipo: 'presenca_confirmada',
        titulo: 'Presença confirmada',
        mensagem: mensagemAlerta,
        appointmentId: consulta.agendamento_id,
        petId: consulta.pet_id
    };

    await criarAlertaInterno(pool, {
        ...baseAlerta,
        destinatarioTipo: 'equipe',
        chaveIdempotencia:
            `presenca-confirmada:${consulta.agendamento_id}:equipe`
    });
    await criarAlertaInterno(pool, {
        ...baseAlerta,
        destinatarioTipo: 'dono',
        chaveIdempotencia:
            `presenca-confirmada:${consulta.agendamento_id}:dono`
    });
    if (consulta.veterinario_id) {
        await criarAlertaInterno(pool, {
            ...baseAlerta,
            destinatarioTipo: 'veterinario',
            veterinarioId: consulta.veterinario_id,
            chaveIdempotencia:
                `presenca-confirmada:${consulta.agendamento_id}` +
                ':veterinario'
        });
    }

    const idioma = configuracaoWhatsapp(env).idioma;

    // Aviso ao veterinário.
    if (consulta.veterinario_id) {
        const numeroVet = normalizarNumeroWhatsapp(
            consulta.veterinario_whatsapp
        );
        await enfileirarMensagem(pool, {
            chaveIdempotencia:
                `presenca-confirmada-veterinario:` +
                `${consulta.agendamento_id}`,
            tipo: 'presenca_confirmada_veterinario',
            appointmentId: consulta.agendamento_id,
            destinatarioTipo: 'veterinario',
            numeroDestino: numeroVet,
            templateNome: valorEnv(
                env,
                TEMPLATE_POR_TIPO.presenca_confirmada_veterinario
            ),
            idioma,
            parametros: [
                consulta.veterinario_nome || 'veterinário',
                consulta.cliente_nome,
                consulta.pet_nome,
                data,
                hora,
                modalidade
            ],
            status: numeroVet
                ? 'pendente'
                : 'nao_enviado_sem_numero',
            erro: numeroVet
                ? null
                : 'O veterinário não tem WhatsApp cadastrado ' +
                    'para receber o aviso.'
        });
        if (!numeroVet) {
            await criarAlertaInterno(pool, {
                tipo: 'whatsapp_veterinario_sem_numero',
                titulo: 'Veterinário sem WhatsApp',
                mensagem:
                    `${consulta.veterinario_nome || 'O veterinário'} ` +
                    'não tem WhatsApp cadastrado, então o aviso de ' +
                    'presença confirmada não pôde ser enviado.',
                destinatarioTipo: 'dono',
                appointmentId: consulta.agendamento_id,
                petId: consulta.pet_id,
                chaveIdempotencia:
                    `presenca-sem-whatsapp-vet:` +
                    `${consulta.agendamento_id}`
            });
        }
    }

    // Aviso à proprietária (número dela ou o da loja; nunca para
    // o próprio número remetente da API).
    const numeroDona = await numeroProprietario(pool, env);
    const numeroRemetente = normalizarNumeroWhatsapp(
        valorEnv(env, 'WHATSAPP_NUMERO_REMETENTE')
    );
    let statusDona = 'pendente';
    let erroDona = null;
    if (!numeroDona) {
        statusDona = 'nao_enviado_sem_numero';
        erroDona = 'Não há número da proprietária configurado ' +
            '(WHATSAPP_PROPRIETARIO_NUMERO ou WhatsApp da loja).';
    } else if (numeroRemetente && numeroDona === numeroRemetente) {
        statusDona = 'nao_enviado_mesmo_numero';
        erroDona = 'O número da proprietária é o mesmo número ' +
            'remetente da API oficial; a Meta não entrega ' +
            'mensagem para o próprio número. Configure ' +
            'WHATSAPP_PROPRIETARIO_NUMERO com um número pessoal.';
    }

    await enfileirarMensagem(pool, {
        chaveIdempotencia:
            `presenca-confirmada-proprietario:` +
            `${consulta.agendamento_id}`,
        tipo: 'presenca_confirmada_proprietario',
        appointmentId: consulta.agendamento_id,
        destinatarioTipo: 'proprietario',
        numeroDestino: numeroDona,
        templateNome: valorEnv(
            env,
            TEMPLATE_POR_TIPO.presenca_confirmada_proprietario
        ),
        idioma,
        parametros: [
            consulta.cliente_nome,
            consulta.pet_nome,
            consulta.veterinario_nome || 'veterinário',
            data,
            hora,
            modalidade
        ],
        status: statusDona,
        erro: erroDona
    });

    if (statusDona === 'nao_enviado_mesmo_numero') {
        await criarAlertaInterno(pool, {
            tipo: 'whatsapp_proprietario_mesmo_numero',
            titulo: 'Aviso à proprietária não enviado',
            mensagem:
                'O aviso de presença confirmada não foi enviado ' +
                'porque o número da proprietária é o mesmo ' +
                'remetente da API oficial. Configure ' +
                'WHATSAPP_PROPRIETARIO_NUMERO com um número ' +
                'pessoal.',
            destinatarioTipo: 'dono',
            appointmentId: consulta.agendamento_id,
            petId: consulta.pet_id,
            chaveIdempotencia:
                `presenca-mesmo-numero:${consulta.agendamento_id}`
        });
    }

    await registrarAuditoria(pool, {
        ator: ator || { id: null, role: 'sistema' },
        acao: 'presenca_confirmada',
        entidade: 'agendamento',
        entidadeId: consulta.agendamento_id,
        detalhes: { via }
    });

    return { estado: 'confirmada', consulta };
}

// ---------- webhook ----------

function verificarAssinaturaWebhook(corpoBruto, assinatura, segredo) {
    if (!segredo || !assinatura ||
        typeof assinatura !== 'string' ||
        !assinatura.startsWith('sha256=')) {
        return false;
    }
    const esperada = 'sha256=' + crypto
        .createHmac('sha256', segredo)
        .update(corpoBruto)
        .digest('hex');
    const recebida = Buffer.from(assinatura);
    const esperadaBuffer = Buffer.from(esperada);
    return recebida.length === esperadaBuffer.length &&
        crypto.timingSafeEqual(recebida, esperadaBuffer);
}

async function registrarEventoWebhook(pool, eventoId, tipo, resumo) {
    const resultado = await pool.query(
        `INSERT INTO whatsapp_eventos (evento_id, tipo, resumo)
         VALUES ($1, $2, $3::jsonb)
         ON CONFLICT (evento_id) DO NOTHING
         RETURNING id`,
        [eventoId, tipo, JSON.stringify(resumo || {})]
    );
    return resultado.rows.length > 0;
}

const ORDEM_STATUS_PROVIDER = {
    enviado: 1,
    entregue: 2,
    lido: 3
};

async function atualizarStatusProvider(pool, statusEvento, agora) {
    const mapa = {
        sent: 'enviado',
        delivered: 'entregue',
        read: 'lido',
        failed: 'falha'
    };
    const novoStatus = mapa[statusEvento.status];
    if (!novoStatus || !statusEvento.id) {
        return false;
    }

    const atual = await pool.query(
        `SELECT id, status FROM whatsapp_mensagens
         WHERE provider_message_id = $1`,
        [statusEvento.id]
    );
    if (atual.rows.length === 0) {
        return false;
    }

    const linha = atual.rows[0];
    // Não regride: lido não volta para entregue, e falha tardia
    // não apaga uma entrega já registrada.
    if (ORDEM_STATUS_PROVIDER[linha.status] &&
        (novoStatus === 'falha' ||
            ORDEM_STATUS_PROVIDER[novoStatus] <
                ORDEM_STATUS_PROVIDER[linha.status])) {
        return false;
    }

    const erro = novoStatus === 'falha' &&
        Array.isArray(statusEvento.errors) &&
        statusEvento.errors[0]
        ? `Meta informou falha (código ` +
            `${statusEvento.errors[0].code}): ` +
            `${statusEvento.errors[0].title || 'sem descrição'}`
        : null;

    await pool.query(
        `UPDATE whatsapp_mensagens
         SET status = $2,
             provider_status = $3,
             erro = COALESCE($4, erro),
             entregue_em = COALESCE($5, entregue_em),
             lido_em = COALESCE($6, lido_em),
             updated_at = NOW()
         WHERE id = $1`,
        [
            linha.id,
            novoStatus,
            statusEvento.status,
            erro,
            novoStatus === 'entregue' ? new Date(agora) : null,
            novoStatus === 'lido' ? new Date(agora) : null
        ]
    );
    return true;
}

// Processa o payload do webhook já com assinatura conferida.
// Dedupe por wamid/evento: a Meta reenvia até receber 200, e
// repetir não confirma de novo nem regride status.
async function processarEventoWebhook(pool, payload, {
    env = process.env,
    agora = new Date()
} = {}) {
    const resumo = {
        mensagens: 0,
        status_atualizados: 0,
        confirmacoes: 0,
        duplicados: 0,
        ignorados: 0
    };

    const entradas = payload && Array.isArray(payload.entry)
        ? payload.entry
        : [];

    for (const entrada of entradas) {
        const mudancas = Array.isArray(entrada.changes)
            ? entrada.changes
            : [];
        for (const mudanca of mudancas) {
            const valor = mudanca.value || {};

            const mensagens = Array.isArray(valor.messages)
                ? valor.messages
                : [];
            for (const mensagem of mensagens) {
                resumo.mensagens += 1;
                const eventoId = `mensagem:${mensagem.id}`;
                const novo = await registrarEventoWebhook(
                    pool,
                    eventoId,
                    'mensagem',
                    {
                        tipo: mensagem.type || null,
                        numero_mascarado:
                            mascararNumero(mensagem.from)
                    }
                );
                if (!novo) {
                    resumo.duplicados += 1;
                    continue;
                }

                const payloadBotao =
                    (mensagem.button &&
                        mensagem.button.payload) ||
                    (mensagem.interactive &&
                        mensagem.interactive.button_reply &&
                        mensagem.interactive.button_reply.id) ||
                    null;

                if (!payloadBotao) {
                    resumo.ignorados += 1;
                    continue;
                }

                const token = verificarToken(
                    payloadBotao,
                    valorEnv(env, 'WHATSAPP_CONFIRMACAO_SEGREDO'),
                    agora
                );
                if (!token || token.expirado || token.tipo !== 'c') {
                    resumo.ignorados += 1;
                    continue;
                }

                const resultado = await confirmarPresenca(pool, {
                    appointmentId: token.appointmentId,
                    via: 'whatsapp_botao',
                    env,
                    agora
                });
                if (resultado.estado === 'confirmada' ||
                    resultado.estado === 'ja_confirmada') {
                    resumo.confirmacoes += 1;
                } else {
                    resumo.ignorados += 1;
                }
            }

            const statusEventos = Array.isArray(valor.statuses)
                ? valor.statuses
                : [];
            for (const statusEvento of statusEventos) {
                const eventoId =
                    `status:${statusEvento.id}:${statusEvento.status}`;
                const novo = await registrarEventoWebhook(
                    pool,
                    eventoId,
                    'status',
                    {
                        status: statusEvento.status || null,
                        numero_mascarado:
                            mascararNumero(statusEvento.recipient_id)
                    }
                );
                if (!novo) {
                    resumo.duplicados += 1;
                    continue;
                }
                const atualizou = await atualizarStatusProvider(
                    pool, statusEvento, agora
                );
                if (atualizou) {
                    resumo.status_atualizados += 1;
                } else {
                    resumo.ignorados += 1;
                }
            }
        }
    }

    return resumo;
}

// ---------- status para a Central ----------

function serializarMensagemWhatsapp(linha) {
    return {
        id: String(linha.id),
        tipo: linha.tipo,
        variante: linha.variante ?? null,
        appointment_id: linha.appointment_id
            ? String(linha.appointment_id)
            : null,
        destinatario_tipo: linha.destinatario_tipo,
        numero_mascarado: mascararNumero(linha.numero_destino),
        template_nome: linha.template_nome ?? null,
        status: linha.status,
        erro: linha.erro ?? null,
        tentativas: Number(linha.tentativas) || 0,
        proxima_tentativa_em: linha.proxima_tentativa_em ?? null,
        provider_message_id: linha.provider_message_id ?? null,
        enviado_em: linha.enviado_em ?? null,
        entregue_em: linha.entregue_em ?? null,
        lido_em: linha.lido_em ?? null,
        created_at: linha.created_at,
        updated_at: linha.updated_at
    };
}

async function statusWhatsapp(pool, env = process.env) {
    const configuracao = configuracaoWhatsapp(env);
    const contagem = await pool.query(
        `SELECT status, COUNT(*)::int AS total
         FROM whatsapp_mensagens
         GROUP BY status`
    );
    const porStatus = {};
    for (const linha of contagem.rows) {
        porStatus[linha.status] = Number(linha.total) || 0;
    }

    const naoEnviados = Object.entries(porStatus)
        .filter(([status]) => status.startsWith('nao_enviado'))
        .reduce((soma, [, total]) => soma + total, 0);

    const ultimas = await pool.query(
        `SELECT id, tipo, variante, appointment_id,
                destinatario_tipo, numero_destino, template_nome,
                status, erro, tentativas, proxima_tentativa_em,
                provider_message_id, enviado_em, entregue_em,
                lido_em, created_at, updated_at
         FROM whatsapp_mensagens
         ORDER BY created_at DESC, id DESC
         LIMIT $1`,
        [20]
    );

    return {
        configurado: configuracao.configurado,
        faltando: configuracao.faltando,
        fila: {
            pendentes: (porStatus.pendente || 0) +
                (porStatus.enviando || 0),
            falhas: porStatus.falha || 0,
            nao_enviados: naoEnviados,
            por_status: porStatus
        },
        ultimas_mensagens: ultimas.rows.map(
            serializarMensagemWhatsapp
        )
    };
}

async function listarMensagensWhatsapp(pool, limite = 100) {
    const resultado = await pool.query(
        `SELECT id, tipo, variante, appointment_id,
                destinatario_tipo, numero_destino, template_nome,
                status, erro, tentativas, proxima_tentativa_em,
                provider_message_id, enviado_em, entregue_em,
                lido_em, created_at, updated_at
         FROM whatsapp_mensagens
         ORDER BY created_at DESC, id DESC
         LIMIT $1`,
        [limite]
    );
    return resultado.rows.map(serializarMensagemWhatsapp);
}

module.exports = {
    VERSAO_PADRAO_WHATSAPP_API,
    ENV_WHATSAPP,
    configuracaoWhatsapp,
    valorEnv,
    normalizarNumeroWhatsapp,
    mascararNumero,
    partesDataHora,
    textoModalidade,
    assinarToken,
    verificarToken,
    buscarConsulta,
    enfileirarMensagem,
    cancelarLembretesPendentes,
    janelaLembrete,
    montarLembrete,
    processarWhatsapp,
    iniciarAgendadorWhatsapp,
    confirmarPresenca,
    verificarAssinaturaWebhook,
    processarEventoWebhook,
    statusWhatsapp,
    listarMensagensWhatsapp,
    serializarMensagemWhatsapp
};
