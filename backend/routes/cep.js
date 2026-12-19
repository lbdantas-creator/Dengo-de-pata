// Consulta pública de CEP: GET /api/cep/:cep
//
// Devolve { cep, cep_formatado, rua, bairro, cidade, uf } do
// endereço real do CEP (BrasilAPI, com cache), ou erro
// específico com código estável para o front:
// - 400 cep_formato (incompleto/ inválido)
// - 404 cep_nao_encontrado (não existe ou é genérico, como
//   40000-001)
// - 503 cep_consulta_indisponivel (fonte fora do ar)
// Sem dado pessoal: CEP é endereço público de logradouro.

const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { consultarCep } = require('../utils/cep');

function criarRotasCep({ buscarJson } = {}) {
    const router = express.Router();

    const limitarConsulta = rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 120,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: {
            erro: 'Muitas consultas de CEP em pouco tempo. ' +
                'Aguarde um pouco.',
            codigo: 'cep_consulta_indisponivel'
        }
    });

    router.get('/:cep', limitarConsulta, async (req, res) => {
        const resultado = await consultarCep(req.params.cep, {
            buscarJson
        });

        if (!resultado.ok) {
            const status = resultado.codigo === 'cep_formato'
                ? 400
                : resultado.codigo === 'cep_nao_encontrado'
                    ? 404
                    : 503;
            return res.status(status).json({
                erro: resultado.erro,
                mensagem: resultado.erro,
                codigo: resultado.codigo
            });
        }

        const { endereco } = resultado;
        return res.status(200).json({
            cep: endereco.cep,
            cep_formatado: endereco.cep_formatado,
            rua: endereco.rua,
            bairro: endereco.bairro,
            cidade: endereco.cidade,
            uf: endereco.uf
        });
    });

    return router;
}

module.exports = { criarRotasCep };
