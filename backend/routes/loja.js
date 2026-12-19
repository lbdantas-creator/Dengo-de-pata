// Identidade da loja (migração 017): nome, WhatsApp e foto/logo
// que a dona edita nas Configurações da Central e o site mostra.
//
// - GET /api/loja/identidade (público): { nome, whatsapp,
//   logo_url }. whatsapp sai só com dígitos e DDI
//   (ex.: 5574981119595), o mesmo formato de
//   store_settings.whatsapp_loja e dos links wa.me. logo_url é
//   data URL de imagem (ou https) ou null (sem logo, o site usa
//   o desenho padrão).
// - PUT /api/admin/loja/identidade (só a dona): aceita parcial —
//   campo ausente mantém, logo_url null remove a logo. Grava na
//   linha única de store_settings, então o WhatsApp novo vale
//   na hora para pedidos e agendamento (é o número que recebe
//   os pedidos). Não confundir com o remetente oficial dos
//   lembretes por WhatsApp, que é configuração de ambiente
//   (utils/whatsapp.js) e não muda aqui.
// - Funcionário, veterinário e cliente recebem 403 na escrita.
// - Auditoria registra só os campos alterados, nunca a imagem.

const express = require('express');
const { verificarOrigem } = require('../middleware/origem');
const { exigirPapel } = require('../middleware/papel');
const {
    textoObrigatorio,
    normalizarWhatsappBr,
    corpoValido
} = require('../utils/validacao');
const { validarDataUrlImagem } = require('../utils/imagem');
const { registrarAuditoria } = require('../utils/auditoria');
const { WHATSAPP_LOJA_PADRAO } = require('../utils/entrega');

const NOME_LOJA_PADRAO = 'Dengo de Pata';

// Mesmo teto da foto do serviço/pet (cerca de 300 KB de imagem).
const LOGO_MAX_CARACTERES = 400 * 1024;

function validarLogo(valor) {
    if (valor === null || valor === '') return { valor: null };

    const invalida = {
        erro: 'A foto/logo deve ser uma imagem JPEG, PNG ou ' +
            'WebP de até cerca de 300 KB, ou uma URL https:// ' +
            'válida. Tente outra imagem.'
    };

    if (typeof valor !== 'string' ||
        valor.length > LOGO_MAX_CARACTERES || /\s/.test(valor)) {
        return invalida;
    }

    if (valor.startsWith('data:')) {
        return validarDataUrlImagem(valor).ok
            ? { valor }
            : invalida;
    }

    let url;
    try {
        url = new URL(valor);
    } catch {
        return invalida;
    }

    if (url.protocol !== 'https:' || !url.hostname ||
        url.username || url.password) {
        return invalida;
    }

    return { valor };
}

async function obterIdentidade(pool) {
    const resultado = await pool.query(
        `SELECT nome_loja, whatsapp_loja, logo_url
         FROM store_settings
         WHERE id = 1`
    );
    const linha = resultado.rows[0] || {};

    return {
        nome: linha.nome_loja || NOME_LOJA_PADRAO,
        whatsapp: linha.whatsapp_loja || WHATSAPP_LOJA_PADRAO,
        logo_url: linha.logo_url ?? null
    };
}

function responderIdentidade(res, identidade) {
    return res.status(200).json({
        ...identidade,
        // Alias no nome que a configuração de entregas já usa.
        whatsapp_loja: identidade.whatsapp
    });
}

function criarRotasLoja({ pool }) {
    const router = express.Router();

    // IDENTIDADE PÚBLICA: o site lê nome, WhatsApp e logo daqui.
    router.get('/identidade', async (req, res) => {
        try {
            return responderIdentidade(
                res, await obterIdentidade(pool)
            );
        } catch (erro) {
            console.error(
                'Erro ao ler identidade da loja:', erro.message
            );
            return res.status(500).json({
                mensagem: 'Não foi possível carregar a loja.'
            });
        }
    });

    return router;
}

function criarRotasAdminLoja({ pool, exigirAutenticacao }) {
    const router = express.Router();
    const somenteDono = exigirPapel('dono');

    // SALVAR IDENTIDADE (só a dona). Parcial: { nome, whatsapp,
    // logo_url } — ausente mantém, logo_url null remove.
    // whatsapp aceita com/sem DDI e formatado; grava só dígitos
    // com DDI em store_settings.whatsapp_loja.
    router.put(
        '/identidade',
        verificarOrigem,
        exigirAutenticacao,
        somenteDono,
        async (req, res) => {
            if (!corpoValido(req.body)) {
                return res.status(400).json({
                    mensagem: 'Os dados enviados são inválidos.'
                });
            }

            const campos = [];
            const dados = {};

            if (req.body.nome !== undefined) {
                const nome = textoObrigatorio(req.body.nome, 80);
                if (!nome) {
                    return res.status(400).json({
                        mensagem: 'Informe o nome da loja.'
                    });
                }
                dados.nome_loja = nome;
                campos.push('nome');
            }

            const whatsappBruto = req.body.whatsapp ??
                req.body.whatsapp_loja;
            if (whatsappBruto !== undefined) {
                const whatsapp = normalizarWhatsappBr(whatsappBruto);
                if (!whatsapp) {
                    return res.status(400).json({
                        mensagem: 'Informe um WhatsApp brasileiro ' +
                            'válido, com DDD (ex.: 74 98111-9595).'
                    });
                }
                dados.whatsapp_loja = whatsapp;
                campos.push('whatsapp');
            }

            if (req.body.logo_url !== undefined) {
                const logo = validarLogo(req.body.logo_url);
                if (logo.erro) {
                    return res.status(400).json({
                        mensagem: logo.erro
                    });
                }
                dados.logo_url = logo.valor;
                campos.push('logo_url');
            }

            if (campos.length === 0) {
                return res.status(400).json({
                    mensagem: 'Nenhum campo para atualizar.'
                });
            }

            try {
                const atual = await obterIdentidade(pool);
                const nova = {
                    nome_loja: dados.nome_loja ?? atual.nome,
                    whatsapp_loja:
                        dados.whatsapp_loja ?? atual.whatsapp,
                    logo_url: dados.logo_url !== undefined
                        ? dados.logo_url
                        : atual.logo_url
                };

                await pool.query(
                    `INSERT INTO store_settings
                        (id, nome_loja, whatsapp_loja, logo_url)
                     VALUES (1, $1, $2, $3)
                     ON CONFLICT (id) DO UPDATE SET
                        nome_loja = EXCLUDED.nome_loja,
                        whatsapp_loja = EXCLUDED.whatsapp_loja,
                        logo_url = EXCLUDED.logo_url,
                        updated_at = NOW()`,
                    [nova.nome_loja, nova.whatsapp_loja, nova.logo_url]
                );

                await registrarAuditoria(pool, {
                    ator: req.cliente,
                    acao: 'identidade_loja_alterada',
                    entidade: 'configuracao_loja',
                    entidadeId: 1,
                    detalhes: { campos }
                });

                return responderIdentidade(res, {
                    nome: nova.nome_loja,
                    whatsapp: nova.whatsapp_loja,
                    logo_url: nova.logo_url
                });

            } catch (erro) {
                console.error(
                    'Erro ao salvar identidade da loja:', erro.message
                );
                return res.status(500).json({
                    mensagem: 'Não foi possível salvar a identidade ' +
                        'da loja.'
                });
            }
        }
    );

    return router;
}

module.exports = {
    criarRotasLoja,
    criarRotasAdminLoja,
    obterIdentidade,
    NOME_LOJA_PADRAO
};
