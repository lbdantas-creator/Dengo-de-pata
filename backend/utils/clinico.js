// Utilidades da área clínica (migração 016): validação de link de
// teleconsulta e de arquivo clínico, e a forma como prontuário,
// receita e arquivo saem na API para veterinário, tutor e dona.
//
// Regras que moram aqui:
// - link de teleconsulta só https (nunca http, javascript: etc.),
//   sem credenciais embutidas na URL;
// - arquivo clínico só JPEG/PNG/WebP/PDF, conferido pelos magic
//   bytes do conteúdo (não pelo nome nem pelo mime declarado),
//   no máximo 5 MiB binários;
// - observação interna do prontuário NUNCA sai para o tutor: o
//   serializador só a inclui quando quem pede é o veterinário
//   autor ou a dona (incluirObservacaoInterna);
// - ids bigint voltam do pg como string; aqui eles são sempre
//   normalizados para string, para o front comparar sem surpresa.

const { textoObrigatorio, textoOpcional } = require('./validacao');

const ARQUIVO_CLINICO_MAX_BYTES = 5 * 1024 * 1024;

function idTexto(valor) {
    return valor === null || valor === undefined
        ? null
        : String(valor);
}

// Link de teleconsulta: https válido ou null (campo limpo).
// Devolve { ok, valor } como textoOpcional.
function validarLinkTeleconsulta(valor) {
    if (valor === undefined || valor === null ||
        (typeof valor === 'string' && !valor.trim())) {
        return { ok: true, valor: null };
    }

    if (typeof valor !== 'string' || valor.trim().length > 500) {
        return { ok: false, valor: null };
    }

    const texto = valor.trim();
    let url;
    try {
        url = new URL(texto);
    } catch {
        return { ok: false, valor: null };
    }

    if (url.protocol !== 'https:' || !url.hostname ||
        url.username || url.password) {
        return { ok: false, valor: null };
    }

    return { ok: true, valor: texto };
}

// Link efetivo da consulta: o da própria consulta; sem ele, o
// padrão do veterinário. Fora de teleconsulta não há link.
function linkTeleconsultaEfetivo(agendamento, linkPadrao) {
    if (!agendamento ||
        agendamento.modalidade_consulta !== 'teleconsulta') {
        return null;
    }
    return agendamento.link_teleconsulta || linkPadrao || null;
}

const ASSINATURAS_ARQUIVO = {
    'image/jpeg': buffer =>
        buffer.length >= 3 &&
        buffer[0] === 0xff && buffer[1] === 0xd8 &&
        buffer[2] === 0xff,
    'image/png': buffer =>
        buffer.length >= 8 &&
        buffer[0] === 0x89 && buffer[1] === 0x50 &&
        buffer[2] === 0x4e && buffer[3] === 0x47 &&
        buffer[4] === 0x0d && buffer[5] === 0x0a &&
        buffer[6] === 0x1a && buffer[7] === 0x0a,
    'image/webp': buffer =>
        buffer.length >= 12 &&
        buffer.toString('ascii', 0, 4) === 'RIFF' &&
        buffer.toString('ascii', 8, 12) === 'WEBP',
    'application/pdf': buffer =>
        buffer.length >= 5 &&
        buffer.toString('ascii', 0, 5) === '%PDF-'
};

const MIMES_ARQUIVO_CLINICO = Object.keys(ASSINATURAS_ARQUIVO);

// Valida o arquivo clínico enviado em base64. Aceita o base64 puro
// (contrato) e também data URL, por tolerância com o front.
// Devolve { erro } ou { buffer, mimeType, tamanhoBytes }.
function validarArquivoClinico({ mimeType, conteudoBase64 }) {
    if (!MIMES_ARQUIVO_CLINICO.includes(mimeType)) {
        return {
            erro: 'Envie um arquivo JPEG, PNG, WebP ou PDF.'
        };
    }

    if (typeof conteudoBase64 !== 'string' || !conteudoBase64) {
        return { erro: 'Envie o conteúdo do arquivo.' };
    }

    let base64 = conteudoBase64.trim();
    const casamentoDataUrl = base64.match(
        /^data:([^;,]+);base64,(.*)$/s
    );
    if (casamentoDataUrl) {
        if (casamentoDataUrl[1] !== mimeType) {
            return {
                erro: 'O tipo do arquivo não confere com o conteúdo.'
            };
        }
        base64 = casamentoDataUrl[2].trim();
    }

    // Base64 estrito: sem espaços internos nem caracteres estranhos,
    // para o Buffer.from não "engolir" lixo silenciosamente.
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64) ||
        base64.length % 4 !== 0) {
        return { erro: 'O conteúdo do arquivo é inválido.' };
    }

    // Teto antes de decodificar: 5 MiB binários viram ~6,7 MiB em
    // base64; acima disso nem decodifica.
    if (base64.length > Math.ceil(ARQUIVO_CLINICO_MAX_BYTES / 3) * 4) {
        return {
            erro: 'O arquivo passa de 5 MB. Envie um arquivo menor.'
        };
    }

    const buffer = Buffer.from(base64, 'base64');

    if (buffer.length === 0 ||
        buffer.length > ARQUIVO_CLINICO_MAX_BYTES) {
        return {
            erro: 'O arquivo passa de 5 MB. Envie um arquivo menor.'
        };
    }

    if (!ASSINATURAS_ARQUIVO[mimeType](buffer)) {
        return {
            erro: 'O conteúdo do arquivo não confere com o tipo ' +
                'informado (JPEG, PNG, WebP ou PDF).'
        };
    }

    return { buffer, mimeType, tamanhoBytes: buffer.length };
}

// Nome de arquivo seguro para o Content-Disposition do download:
// sem caminho, sem aspas/quebras de linha, com teto de tamanho.
function nomeArquivoSeguro(nomeOriginal, mimeType) {
    const extensoes = {
        'image/jpeg': '.jpg',
        'image/png': '.png',
        'image/webp': '.webp',
        'application/pdf': '.pdf'
    };
    const base = typeof nomeOriginal === 'string'
        ? nomeOriginal.split(/[\\/]/).pop().trim()
        : '';
    const limpo = base
        .replace(/["\r\n]/g, '')
        // Header HTTP só aceita latin1: emoji e afins saem.
        .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
        .slice(0, 120)
        .trim();

    if (limpo) {
        return limpo;
    }
    return `arquivo-clinico${extensoes[mimeType] || ''}`;
}

const CAMPOS_PRONTUARIO = [
    'motivo',
    'observacoes_exame',
    'diagnostico',
    'conduta',
    'retorno_recomendado',
    'observacao_interna'
];

// Valida os campos de texto do prontuário. Na criação, motivo é
// obrigatório; no PATCH, só entra o que veio. Campo enviado como
// null/vazio limpa o campo (exceto motivo, que não pode esvaziar).
function validarCamposProntuario(corpo, { criacao = false } = {}) {
    const dados = {};

    for (const campo of CAMPOS_PRONTUARIO) {
        if (criacao && campo === 'motivo') {
            const motivo = textoObrigatorio(corpo.motivo, 5000);
            if (!motivo) {
                return { erro: 'Informe o motivo da consulta.' };
            }
            dados.motivo = motivo;
            continue;
        }

        if (corpo[campo] === undefined) {
            if (criacao) {
                dados[campo] = null;
            }
            continue;
        }

        if (campo === 'motivo') {
            const motivo = textoObrigatorio(corpo.motivo, 5000);
            if (!motivo) {
                return { erro: 'O motivo não pode ficar vazio.' };
            }
            dados.motivo = motivo;
            continue;
        }

        const texto = textoOpcional(corpo[campo], 5000);
        if (!texto.ok) {
            return { erro: `O campo ${campo} é inválido.` };
        }
        dados[campo] = texto.valor;
    }

    return { dados };
}

// Itens da receita: 1 a 30, medicamento obrigatório em cada um,
// dose/frequência/duração/orientações opcionais com teto.
function validarItensReceita(itens) {
    if (!Array.isArray(itens) || itens.length < 1 ||
        itens.length > 30) {
        return {
            erro: 'Informe de 1 a 30 itens na receita.'
        };
    }

    const limpos = [];
    for (const item of itens) {
        if (!item || typeof item !== 'object' ||
            Array.isArray(item)) {
            return { erro: 'Cada item da receita é inválido.' };
        }

        const medicamento = textoObrigatorio(item.medicamento, 200);
        if (!medicamento) {
            return {
                erro: 'Informe o medicamento de cada item da receita.'
            };
        }

        const limpo = { medicamento };
        for (const campo of [
            'dose', 'frequencia', 'duracao', 'orientacoes'
        ]) {
            const texto = textoOpcional(item[campo], 300);
            if (!texto.ok) {
                return {
                    erro: `O campo ${campo} do item é inválido.`
                };
            }
            limpo[campo] = texto.valor;
        }
        limpos.push(limpo);
    }

    return { itens: limpos };
}

function serializarProntuario(linha, {
    incluirObservacaoInterna = false
} = {}) {
    const prontuario = {
        id: idTexto(linha.id),
        pet_id: idTexto(linha.pet_id),
        appointment_id: idTexto(linha.appointment_id),
        veterinario_id: idTexto(linha.veterinario_id),
        veterinario_nome: linha.veterinario_nome ?? null,
        motivo: linha.motivo,
        observacoes_exame: linha.observacoes_exame ?? null,
        diagnostico: linha.diagnostico ?? null,
        conduta: linha.conduta ?? null,
        retorno_recomendado: linha.retorno_recomendado ?? null,
        versao: Number(linha.versao) || 1,
        criado_por: idTexto(linha.criado_por),
        atualizado_por: idTexto(linha.atualizado_por),
        created_at: linha.created_at,
        updated_at: linha.updated_at
    };

    if (incluirObservacaoInterna) {
        prontuario.observacao_interna =
            linha.observacao_interna ?? null;
    }

    return prontuario;
}

function serializarReceita(linha) {
    const itens = typeof linha.itens === 'string'
        ? JSON.parse(linha.itens)
        : linha.itens;
    return {
        id: idTexto(linha.id),
        pet_id: idTexto(linha.pet_id),
        appointment_id: idTexto(linha.appointment_id),
        agendamento_id: idTexto(linha.appointment_id),
        atendimento_id: idTexto(
            linha.atendimento_id ?? linha.prontuario_id
        ),
        veterinario_id: idTexto(linha.veterinario_id),
        veterinario_nome: linha.veterinario_nome ?? null,
        veterinario_especialidade:
            linha.veterinario_especialidade ?? null,
        crmv: linha.crmv ?? null,
        // Assinatura só chega aqui em rota autorizada (receita do
        // próprio pet para o tutor, documentos do próprio
        // veterinário, ficha da dona); nunca na vitrine pública.
        assinatura_url: linha.assinatura_url ?? null,
        assinatura_disponivel: Boolean(linha.assinatura_url),
        orientacoes_gerais: linha.orientacoes_gerais ?? null,
        itens: Array.isArray(itens) ? itens : [],
        versao: Number(linha.versao) || 1,
        criado_por: idTexto(linha.criado_por),
        atualizado_por: idTexto(linha.atualizado_por),
        created_at: linha.created_at,
        updated_at: linha.updated_at
    };
}

// Metadados do arquivo (nunca o conteúdo): o binário só sai pela
// rota de download, com a permissão conferida lá.
function serializarArquivo(linha, downloadUrl) {
    return {
        id: idTexto(linha.id),
        pet_id: idTexto(linha.pet_id),
        appointment_id: idTexto(linha.appointment_id),
        agendamento_id: idTexto(linha.appointment_id),
        prontuario_id: idTexto(linha.prontuario_id),
        atendimento_id: idTexto(linha.prontuario_id),
        veterinario_id: idTexto(linha.veterinario_id),
        veterinario_nome: linha.veterinario_nome ?? null,
        titulo: linha.titulo,
        nome_original: linha.nome_original,
        mime_type: linha.mime_type,
        tamanho_bytes: Number(linha.tamanho_bytes) || 0,
        categoria: linha.categoria || 'arquivo',
        receita_id: idTexto(linha.receita_id),
        data_documento: linha.data_documento ?? null,
        data: linha.data_documento ?? linha.created_at,
        created_at: linha.created_at,
        download_url: downloadUrl || null
    };
}


// ---------- arquivo de receita / categorias (migração 018) ----------
// arquivos_clinicos ganha categoria ('arquivo' padrão dos antigos,
// 'exame', 'foto' ou 'receita'), receita_id opcional e
// data_documento opcional (a data da receita/exame, que pode ser
// anterior ao envio; a linha do tempo ordena por ela quando existe).

const CATEGORIAS_ARQUIVO_CLINICO = [
    'arquivo', 'exame', 'foto', 'receita'
];

function categoriaArquivoClinico(valor) {
    return CATEGORIAS_ARQUIVO_CLINICO.includes(valor)
        ? valor
        : 'arquivo';
}

// Data do documento: opcional; aceita AAAA-MM-DD ou data/hora ISO.
// Devolve { ok, valor } com valor ISO ou null.
function validarDataDocumento(valor) {
    if (valor === undefined || valor === null ||
        (typeof valor === 'string' && !valor.trim())) {
        return { ok: true, valor: null };
    }
    if (typeof valor !== 'string') {
        return { ok: false, valor: null };
    }
    const texto = valor.trim();
    const casamento = texto.match(
        /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d{1,3})?(Z|[+-]\d{2}:?\d{2})?)?$/
    );
    if (!casamento) {
        return { ok: false, valor: null };
    }
    const [, ano, mes, dia, hora, minuto, segundo, fuso] = casamento;
    // Sem fuso, a data vale como está (meio-dia UTC evita virar o
    // dia anterior/posterior ao exibir em Salvador).
    const iso = hora === undefined
        ? `${ano}-${mes}-${dia}T12:00:00.000Z`
        : `${ano}-${mes}-${dia}T${hora}:${minuto}:` +
            `${segundo || '00'}${fuso || 'Z'}`;
    const data = new Date(iso);
    if (Number.isNaN(data.getTime()) ||
        data.getUTCFullYear() < 2000 ||
        data.getUTCFullYear() > 2100) {
        return { ok: false, valor: null };
    }
    // Rejeita 2026-02-31 e afins (o Date "corrige" em silêncio).
    if (hora === undefined &&
        (data.getUTCMonth() + 1 !== Number(mes) ||
            data.getUTCDate() !== Number(dia))) {
        return { ok: false, valor: null };
    }
    return { ok: true, valor: data.toISOString() };
}

function dataIso(valor) {
    if (!valor) {
        return null;
    }
    const data = valor instanceof Date ? valor : new Date(valor);
    return Number.isNaN(data.getTime())
        ? null
        : data.toISOString();
}

const ROTULOS_STATUS_LINHA_TEMPO = {
    aguardando_confirmacao: 'Aguardando confirmação',
    confirmado: 'Confirmado',
    concluido: 'Concluído',
    cancelado: 'Cancelado',
    recusado: 'Recusado'
};

function resumoCurto(texto) {
    if (typeof texto !== 'string' || !texto.trim()) {
        return null;
    }
    const limpo = texto.trim();
    return limpo.length > 300
        ? limpo.slice(0, 297).trimEnd() + '...'
        : limpo;
}

// Linha do tempo única do prontuário (veterinário e Clube):
// agendamentos, atendimentos (prontuários), receitas, arquivos de
// receita, fotos/arquivos/exames e revisões numa lista só,
// ordenada da data mais recente para a mais antiga, pronta para o
// front agrupar por dia/mês. A observação interna só entra com
// incluirObservacaoInterna (rota do veterinário); na rota do tutor
// o campo nem existe no item. Revisão é documento interno
// (liberado_tutor false) e quem chama decide incluí-la.
function montarLinhaTempo({
    agendamentos = [],
    prontuarios = [],
    receitas = [],
    arquivos = [],
    revisoes = [],
    incluirObservacaoInterna = false,
    downloadBase = null,
    // { paciente, tutor, loja } para os dados de impressão da
    // receita estruturada (quem chama já conferiu a permissão).
    impressao = null
} = {}) {
    const itens = [];

    const base = item => ({
        veterinario_nome: null,
        agendamento_id: null,
        atendimento_id: null,
        receita_id: null,
        arquivo_id: null,
        retorno_recomendado: null,
        liberado_tutor: true,
        detalhes: {},
        ...item
    });

    for (const linha of agendamentos) {
        const status = linha.status || null;
        itens.push(base({
            id: `agendamento:${linha.id}`,
            tipo: 'agendamento',
            data: dataIso(linha.data_hora),
            titulo: linha.servico || 'Agendamento',
            resumo: resumoCurto(
                ROTULOS_STATUS_LINHA_TEMPO[status] || status
            ),
            veterinario_nome: linha.veterinario_nome ?? null,
            agendamento_id: idTexto(linha.id),
            detalhes: {
                status,
                modalidade_consulta:
                    linha.modalidade_consulta ?? null,
                veterinario_id: idTexto(linha.veterinario_id)
            }
        }));
    }

    for (const linha of prontuarios) {
        const item = base({
            id: `atendimento:${linha.id}`,
            tipo: 'atendimento',
            data: dataIso(linha.created_at),
            titulo: resumoCurto(linha.motivo) || 'Atendimento',
            resumo: resumoCurto(
                linha.diagnostico || linha.conduta ||
                linha.observacoes_exame || linha.motivo
            ),
            veterinario_nome: linha.veterinario_nome ?? null,
            agendamento_id: idTexto(linha.appointment_id),
            atendimento_id: idTexto(linha.id),
            retorno_recomendado:
                linha.retorno_recomendado ?? null,
            detalhes: {
                motivo: linha.motivo ?? null,
                observacoes_exame:
                    linha.observacoes_exame ?? null,
                diagnostico: linha.diagnostico ?? null,
                conduta: linha.conduta ?? null,
                versao: Number(linha.versao) || 1
            }
        });
        if (incluirObservacaoInterna) {
            item.observacao_interna =
                linha.observacao_interna ?? null;
        }
        itens.push(item);
    }

    for (const linha of receitas) {
        const receita = serializarReceita(linha);
        const medicamentos = receita.itens
            .map(item => item.medicamento)
            .filter(Boolean);
        itens.push(base({
            id: `receita:${linha.id}`,
            tipo: 'receita',
            data: dataIso(linha.created_at),
            titulo: 'Receita',
            resumo: resumoCurto(
                medicamentos.join(', ') ||
                receita.orientacoes_gerais
            ),
            veterinario_nome: linha.veterinario_nome ?? null,
            agendamento_id: idTexto(linha.appointment_id),
            receita_id: idTexto(linha.id),
            detalhes: {
                orientacoes_gerais: receita.orientacoes_gerais,
                itens: receita.itens,
                versao: receita.versao,
                // Dados prontos para imprimir a receita: paciente,
                // tutor, veterinário (nome/especialidade/CRMV
                // quando cadastrado, assinatura quando enviada),
                // loja, data, medicamentos e orientações.
                impressao: {
                    paciente: impressao
                        ? impressao.paciente ?? null
                        : null,
                    tutor: impressao
                        ? impressao.tutor ?? null
                        : null,
                    veterinario: {
                        id: receita.veterinario_id,
                        nome: receita.veterinario_nome,
                        especialidade:
                            receita.veterinario_especialidade,
                        crmv: receita.crmv,
                        assinatura_url: receita.assinatura_url,
                        assinatura_disponivel:
                            receita.assinatura_disponivel
                    },
                    loja: impressao ? impressao.loja ?? null : null,
                    data: dataIso(linha.created_at),
                    medicamentos: receita.itens,
                    orientacoes_gerais:
                        receita.orientacoes_gerais
                }
            }
        }));
    }

    for (const linha of arquivos) {
        const categoria = categoriaArquivoClinico(linha.categoria);
        const tipo = categoria === 'receita'
            ? 'receita_arquivo'
            : categoria === 'foto' ||
                (typeof linha.mime_type === 'string' &&
                    linha.mime_type.startsWith('image/'))
                ? 'foto'
                : 'arquivo';
        const titulos = {
            receita_arquivo: 'Receita em arquivo',
            foto: 'Foto',
            arquivo: categoria === 'exame' ? 'Exame' : 'Arquivo'
        };
        itens.push(base({
            id: `arquivo:${linha.id}`,
            tipo,
            data: dataIso(linha.data_documento || linha.created_at),
            titulo: linha.titulo || titulos[tipo],
            resumo: resumoCurto(
                `${titulos[tipo]}: ${linha.nome_original || ''}`
                    .trim()
            ),
            veterinario_nome: linha.veterinario_nome ?? null,
            agendamento_id: idTexto(linha.appointment_id),
            atendimento_id: idTexto(linha.prontuario_id),
            receita_id: idTexto(linha.receita_id),
            arquivo_id: idTexto(linha.id),
            detalhes: {
                categoria,
                nome_original: linha.nome_original ?? null,
                mime_type: linha.mime_type ?? null,
                tamanho_bytes: Number(linha.tamanho_bytes) || 0,
                data_documento: dataIso(linha.data_documento),
                enviado_em: dataIso(linha.created_at),
                download_url: downloadBase
                    ? `${downloadBase}/${linha.id}/download`
                    : null
            }
        }));
    }

    for (const linha of revisoes) {
        const documento = linha.documento === 'receita'
            ? 'receita'
            : 'prontuario';
        const item = base({
            id: `revisao:${documento}:${linha.id}`,
            tipo: 'revisao',
            data: dataIso(linha.created_at),
            titulo: documento === 'receita'
                ? 'Receita revisada'
                : 'Prontuário revisado',
            resumo: resumoCurto(
                `Versão anterior ${linha.versao ?? ''} guardada`
                    .trim()
            ),
            veterinario_nome: linha.veterinario_nome ?? null,
            agendamento_id: idTexto(linha.appointment_id),
            atendimento_id: documento === 'prontuario'
                ? idTexto(linha.prontuario_id)
                : null,
            receita_id: documento === 'receita'
                ? idTexto(linha.receita_id)
                : null,
            liberado_tutor: false,
            detalhes: {
                documento,
                versao: Number(linha.versao) || null
            }
        });
        if (incluirObservacaoInterna) {
            const snapshot = typeof linha.snapshot === 'string'
                ? JSON.parse(linha.snapshot)
                : linha.snapshot;
            item.observacao_interna = snapshot &&
                typeof snapshot === 'object'
                ? snapshot.observacao_interna ?? null
                : null;
        }
        itens.push(item);
    }

    // Vínculo real pelo agendamento: receita/arquivo/agendamento da
    // mesma consulta apontam para o prontuário (atendimento) dela,
    // quando ele existe. Item avulso (sem agendamento) fica sem
    // vínculo inventado.
    const atendimentoPorAgendamento = new Map();
    for (const item of itens) {
        if (item.tipo === 'atendimento' && item.agendamento_id) {
            atendimentoPorAgendamento.set(
                item.agendamento_id, item.atendimento_id
            );
        }
    }
    for (const item of itens) {
        if (!item.atendimento_id && item.agendamento_id &&
            atendimentoPorAgendamento.has(item.agendamento_id)) {
            item.atendimento_id =
                atendimentoPorAgendamento.get(item.agendamento_id);
        }
    }

    return itens.sort((a, b) => {
        const instanteA = a.data ? new Date(a.data).getTime() : 0;
        const instanteB = b.data ? new Date(b.data).getTime() : 0;
        if (instanteB !== instanteA) {
            return instanteB - instanteA;
        }
        return String(b.id).localeCompare(String(a.id));
    });
}


// Agrupamento pronto da linha do tempo: cada consulta/atendimento
// é um bloco único reunindo prontuário, receita estruturada,
// arquivo de receita e exames/fotos/arquivos vinculados pelo
// agendamento (appointment_id) ou pelo prontuário
// (atendimento_id). Item sem vínculo aparece avulso, na sua data —
// nenhum vínculo é inventado para item antigo/avulso.
function agruparLinhaTempo(itens) {
    const grupos = [];
    const porAgendamento = new Map();

    const novoGrupoAtendimento = item => {
        const grupo = {
            id: `atendimento:${item.agendamento_id}`,
            tipo: 'atendimento',
            atendimento_id: item.atendimento_id ?? null,
            agendamento_id: item.agendamento_id,
            data: item.data,
            titulo: item.tipo === 'agendamento'
                ? item.titulo
                : 'Atendimento',
            veterinario_nome: item.veterinario_nome ?? null,
            modalidade: item.detalhes
                ? item.detalhes.modalidade_consulta ?? null
                : null,
            status: item.detalhes
                ? item.detalhes.status ?? null
                : null,
            retorno_recomendado: null,
            liberado_tutor: true,
            agendamento: item.tipo === 'agendamento' ? item : null,
            itens: []
        };
        porAgendamento.set(item.agendamento_id, grupo);
        grupos.push(grupo);
        return grupo;
    };

    // Primeiro os blocos das consultas (cabeçalho do bloco).
    for (const item of itens) {
        if (item.tipo === 'agendamento' && item.agendamento_id) {
            novoGrupoAtendimento(item);
        }
    }

    for (const item of itens) {
        if (item.tipo === 'agendamento') {
            continue;
        }
        if (item.agendamento_id) {
            const grupo = porAgendamento.get(item.agendamento_id) ||
                novoGrupoAtendimento(item);
            if (!grupo.atendimento_id && item.atendimento_id) {
                grupo.atendimento_id = item.atendimento_id;
            }
            if (!grupo.veterinario_nome && item.veterinario_nome) {
                grupo.veterinario_nome = item.veterinario_nome;
            }
            if (item.retorno_recomendado) {
                grupo.retorno_recomendado = item.retorno_recomendado;
            }
            grupo.itens.push(item);
        } else {
            grupos.push({
                id: `avulso:${item.id}`,
                tipo: 'avulso',
                atendimento_id: item.atendimento_id ?? null,
                agendamento_id: null,
                data: item.data,
                titulo: item.titulo,
                veterinario_nome: item.veterinario_nome ?? null,
                modalidade: null,
                status: null,
                retorno_recomendado:
                    item.retorno_recomendado ?? null,
                liberado_tutor: item.liberado_tutor !== false,
                agendamento: null,
                itens: [item]
            });
        }
    }

    const ordemTipo = {
        atendimento: 0,
        receita: 1,
        receita_arquivo: 2,
        arquivo: 3,
        foto: 3,
        revisao: 4
    };
    for (const grupo of grupos) {
        grupo.itens.sort((a, b) => {
            const instanteA = a.data
                ? new Date(a.data).getTime() : 0;
            const instanteB = b.data
                ? new Date(b.data).getTime() : 0;
            return instanteA - instanteB ||
                (ordemTipo[a.tipo] ?? 9) - (ordemTipo[b.tipo] ?? 9);
        });
    }

    return grupos.sort((a, b) => {
        const instanteA = a.data ? new Date(a.data).getTime() : 0;
        const instanteB = b.data ? new Date(b.data).getTime() : 0;
        return instanteB - instanteA ||
            String(b.id).localeCompare(String(a.id));
    });
}

module.exports = {
    ARQUIVO_CLINICO_MAX_BYTES,
    MIMES_ARQUIVO_CLINICO,
    CAMPOS_PRONTUARIO,
    idTexto,
    validarLinkTeleconsulta,
    linkTeleconsultaEfetivo,
    validarArquivoClinico,
    nomeArquivoSeguro,
    validarCamposProntuario,
    validarItensReceita,
    serializarProntuario,
    serializarReceita,
    serializarArquivo,
    CATEGORIAS_ARQUIVO_CLINICO,
    categoriaArquivoClinico,
    validarDataDocumento,
    montarLinhaTempo,
    agruparLinhaTempo
};
