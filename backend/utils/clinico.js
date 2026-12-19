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
        veterinario_id: idTexto(linha.veterinario_id),
        veterinario_nome: linha.veterinario_nome ?? null,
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
        prontuario_id: idTexto(linha.prontuario_id),
        veterinario_id: idTexto(linha.veterinario_id),
        veterinario_nome: linha.veterinario_nome ?? null,
        titulo: linha.titulo,
        nome_original: linha.nome_original,
        mime_type: linha.mime_type,
        tamanho_bytes: Number(linha.tamanho_bytes) || 0,
        created_at: linha.created_at,
        download_url: downloadUrl || null
    };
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
    serializarArquivo
};
