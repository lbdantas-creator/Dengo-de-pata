// Rotas das preferências de comunicação do cliente (Clube Dengo).
//
// São os interruptores "receber ofertas por e-mail" e "receber
// ofertas por WhatsApp" da tela de notificações. Padrão LGPD
// (opt-in): as duas nascem DESLIGADAS (FALSE no banco, migração
// 011) e só ligam quando o próprio cliente salva a preferência.
// Ninguém recebe oferta por ter se cadastrado; o consentimento é
// explícito, por canal, e pode ser desligado a qualquer momento
// pela mesma rota.
//
// Só o papel cliente usa estas rotas (como pets e agendamentos);
// dono e funcionário recebem 403. A conta alterada é SEMPRE a da
// sessão (req.cliente.id): qualquer id/customer_id no corpo é
// recusado, para ninguém mexer na preferência de outra pessoa.

const express = require('express');
const { verificarOrigem } = require('../middleware/origem');
const { exigirPapel } = require('../middleware/papel');
const { corpoValido } = require('../utils/validacao');

// Campos aceitos no PATCH e as colunas correspondentes em
// customers. Qualquer outro campo no corpo é recusado.
const CAMPOS = ['ofertas_email', 'ofertas_whatsapp'];

const COLUNAS = `
    ofertas_email, ofertas_whatsapp,
    preferencias_comunicacao_atualizadas_em
`;

function formatarPreferencias(linha) {
    return {
        ofertas_email: linha.ofertas_email === true,
        ofertas_whatsapp: linha.ofertas_whatsapp === true,
        atualizado_em:
            linha.preferencias_comunicacao_atualizadas_em ?? null
    };
}

function criarRotasPreferenciasComunicacao({ pool, exigirAutenticacao }) {
    const router = express.Router();

    // Só clientes: é preferência de quem recebe as ofertas.
    router.use(exigirAutenticacao, exigirPapel('cliente'));

    // LER AS MINHAS PREFERÊNCIAS
    router.get('/', async (req, res) => {
        try {
            const resultado = await pool.query(
                `SELECT ${COLUNAS}
                 FROM customers
                 WHERE id = $1`,
                [req.cliente.id]
            );

            if (resultado.rows.length === 0) {
                return res.status(404).json({
                    mensagem: 'Conta não encontrada.'
                });
            }

            return res.status(200).json({
                preferencias: formatarPreferencias(resultado.rows[0])
            });

        } catch (erro) {
            console.error(
                'Erro ao ler preferências de comunicação:', erro.message
            );

            return res.status(500).json({
                mensagem: 'Não foi possível carregar suas preferências.'
            });
        }
    });

    // SALVAR AS MINHAS PREFERÊNCIAS
    // PATCH parcial: cada campo é opcional, mas pelo menos um dos
    // dois precisa vir, e o valor precisa ser booleano de verdade
    // (true/false) — texto "true", 1, null etc. são recusados.
    router.patch('/', verificarOrigem, async (req, res) => {
        if (!corpoValido(req.body)) {
            return res.status(400).json({
                mensagem: 'Os dados enviados são inválidos.'
            });
        }

        const chaves = Object.keys(req.body);
        const desconhecidas = chaves.filter(
            chave => !CAMPOS.includes(chave)
        );

        if (desconhecidas.length > 0) {
            return res.status(400).json({
                mensagem: 'Envie somente ofertas_email e/ou ' +
                    'ofertas_whatsapp. A conta alterada é sempre a ' +
                    'de quem está logado.'
            });
        }

        const presentes = CAMPOS.filter(
            campo => req.body[campo] !== undefined
        );

        if (presentes.length === 0) {
            return res.status(400).json({
                mensagem: 'Informe ofertas_email e/ou ' +
                    'ofertas_whatsapp (true ou false).'
            });
        }

        for (const campo of presentes) {
            if (typeof req.body[campo] !== 'boolean') {
                return res.status(400).json({
                    mensagem: `O campo ${campo} deve ser true ou false.`
                });
            }
        }

        // UPDATE só das colunas enviadas, sempre na conta da sessão,
        // gravando também quando o cliente mexeu (registro do
        // consentimento/revogação para fins de LGPD).
        const atribuicoes = presentes.map(
            (campo, indice) => `${campo} = $${indice + 2}`
        );
        const valores = presentes.map(campo => req.body[campo]);

        try {
            const resultado = await pool.query(
                `UPDATE customers
                 SET ${atribuicoes.join(', ')},
                     preferencias_comunicacao_atualizadas_em = NOW()
                 WHERE id = $1
                 RETURNING ${COLUNAS}`,
                [req.cliente.id, ...valores]
            );

            if (resultado.rows.length === 0) {
                return res.status(404).json({
                    mensagem: 'Conta não encontrada.'
                });
            }

            return res.status(200).json({
                mensagem: 'Preferências de comunicação salvas.',
                preferencias: formatarPreferencias(resultado.rows[0])
            });

        } catch (erro) {
            console.error(
                'Erro ao salvar preferências de comunicação:',
                erro.message
            );

            return res.status(500).json({
                mensagem: 'Não foi possível salvar suas preferências.'
            });
        }
    });

    return router;
}

module.exports = {
    criarRotasPreferenciasComunicacao
};
