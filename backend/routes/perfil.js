// Perfil da própria conta: corrigir o próprio nome.
//
// PATCH /api/perfil/nome { nome, sobrenome } ou
// { nome_completo }: qualquer conta logada (cliente,
// funcionário, veterinário ou dona) altera SÓ o próprio nome —
// não há id no endereço, então não existe caminho para mexer
// no nome de outra pessoa por aqui. E-mail, CPF e papel não
// mudam por esta rota: campo sensível no corpo é recusado
// (400), não ignorado em silêncio. A resposta traz o nome
// atualizado para a saudação e as iniciais do cabeçalho.
//
// Ninguém altera o nome de outra pessoa: proprietária e
// funcionário recebem 403 em PATCH /api/admin/clientes/:id/nome
// (routes/admin.js). Só o próprio cliente muda o nome dele.

const express = require('express');
const { verificarOrigem } = require('../middleware/origem');
const {
    validarNomePessoa,
    corpoValido
} = require('../utils/validacao');
const { registrarAuditoria } = require('../utils/auditoria');

const CAMPOS_SENSIVEIS = [
    'email', 'cpf', 'role', 'papel', 'id', 'customer_id',
    'cliente_id', 'whatsapp', 'senha', 'password', 'ativo'
];

function temCampoSensivel(corpo) {
    return CAMPOS_SENSIVEIS.some(campo => corpo[campo] !== undefined);
}

function montarRespostaNome(conta) {
    const partes = conta.full_name.trim().split(/\s+/);
    const nome = partes[0] || '';
    const sobrenome = partes.slice(1).join(' ');
    const iniciais = (
        (nome[0] || '') +
        (partes.length > 1 ? partes[partes.length - 1][0] : '')
    ).toUpperCase();

    return {
        id: conta.id,
        nome,
        sobrenome,
        nome_completo: conta.full_name,
        full_name: conta.full_name,
        iniciais,
        role: conta.role
    };
}

function criarRotasPerfil({ pool, exigirAutenticacao }) {
    const router = express.Router();

    router.patch(
        '/nome',
        verificarOrigem,
        exigirAutenticacao,
        async (req, res) => {
            if (!corpoValido(req.body)) {
                return res.status(400).json({
                    mensagem: 'Os dados enviados são inválidos.'
                });
            }

            if (temCampoSensivel(req.body)) {
                return res.status(400).json({
                    mensagem: 'Esta rota altera só o nome. ' +
                        'E-mail, CPF e papel não mudam por aqui.'
                });
            }

            const nome = validarNomePessoa(req.body);
            if (!nome.ok) {
                return res.status(400).json({
                    mensagem: 'Informe nome e sobrenome válidos, ' +
                        'só com letras.'
                });
            }

            try {
                const resultado = await pool.query(
                    `UPDATE customers
                     SET full_name = $2
                     WHERE id = $1 AND anonimizado_em IS NULL
                     RETURNING id, full_name, role`,
                    [req.cliente.id, nome.nomeCompleto]
                );

                if (resultado.rows.length === 0) {
                    return res.status(404).json({
                        mensagem: 'Conta não encontrada.'
                    });
                }

                await registrarAuditoria(pool, {
                    ator: req.cliente,
                    acao: 'nome_atualizado',
                    entidade: 'perfil',
                    entidadeId: req.cliente.id,
                    detalhes: {}
                });

                return res.status(200).json({
                    mensagem: 'Nome atualizado.',
                    cliente: montarRespostaNome(resultado.rows[0])
                });

            } catch (erro) {
                console.error(
                    'Erro ao atualizar nome:', erro.message
                );
                return res.status(500).json({
                    mensagem: 'Não foi possível atualizar o nome.'
                });
            }
        }
    );

    return router;
}

module.exports = {
    criarRotasPerfil,
    montarRespostaNome,
    temCampoSensivel
};
