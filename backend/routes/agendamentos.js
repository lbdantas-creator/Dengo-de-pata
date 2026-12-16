// Rotas de agendamento do cliente (Clube Dengo).
//
// O cliente agenda para um pet dele, num serviço e horário das regras em
// utils/agendamento.js. O agendamento nasce "aguardando_confirmacao" e a
// equipe confirma/conclui pela área dela (routes/admin.js).
//
// Um agendamento ativo por serviço/horário é garantido em duas camadas: a
// consulta de conflito aqui (resposta 409 amigável) e um índice único
// parcial no banco (para duas pessoas clicando no mesmo instante).
//
// Consulta veterinária tem veterinário: havendo veterinários ativos
// cadastrados pela dona, o cliente precisa escolher um
// (veterinario_id) e o valor da consulta dele é copiado para o
// agendamento (valor_consulta_centavos, uma foto do preço na hora de
// agendar). Sem nenhum veterinário ativo, a consulta agenda sem
// veterinário, como antes — a loja não trava esperando cadastro.
// Nos outros serviços, veterinario_id enviado é ignorado (gravado
// como null): só a consulta tem veterinário.
//
// Serviço novo cadastrado pela dona na Central também é agendável:
// além da lista canônica de utils/agendamento.js, qualquer serviço
// ATIVO da tabela services é aceito pelo nome exato. Serviço
// desativado ou inexistente continua recusado.

const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { verificarOrigem } = require('../middleware/origem');
const { exigirPapel } = require('../middleware/papel');
const {
    textoOpcional,
    idValido,
    corpoValido
} = require('../utils/validacao');
const {
    STATUS_AGENDAMENTO,
    PRAZO_CANCELAMENTO_MS,
    normalizarServico,
    validarHorarioAgendamento,
    limitesDoDia,
    horariosDoDia
} = require('../utils/agendamento');

const COLUNAS_AGENDAMENTO = `
    appointments.id,
    appointments.pet_id,
    appointments.servico,
    appointments.data_hora,
    appointments.status,
    appointments.observacoes,
    appointments.veterinario_id,
    appointments.valor_consulta_centavos,
    appointments.created_at,
    appointments.updated_at
`;

// Nome do serviço que tem veterinário (o mesmo nome canônico de
// utils/agendamento.js, depois de normalizar o alias antigo).
const SERVICO_CONSULTA = 'Consulta veterinária';

// Resolve o nome enviado para o nome gravado no agendamento: lista
// canônica (com alias) ou serviço ativo cadastrado pela dona.
// Devolve null para nome inválido, inexistente ou desativado.
async function resolverServico(pool, nomeBruto) {
    const canonico = normalizarServico(nomeBruto);
    if (canonico) return canonico;
    if (typeof nomeBruto !== 'string') return null;
    const nome = nomeBruto.trim();
    if (!nome || nome.length > 80) return null;
    const resultado = await pool.query(
        `SELECT nome FROM services
         WHERE nome = $1 AND ativo = TRUE`,
        [nome]
    );
    return resultado.rows.length ? resultado.rows[0].nome : null;
}

function criarRotasAgendamentos({ pool, exigirAutenticacao }) {
    const router = express.Router();

    const limitarDisponibilidade = rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 120,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: {
            mensagem: 'Muitas consultas de horários. Aguarde um pouco.'
        }
    });

    // DISPONIBILIDADE DO DIA (público, sem dados de clientes/pets)
    //
    // Mostra os inícios de hora em hora de segunda a sábado, marcando
    // como ocupado o horário que já tem agendamento ativo do mesmo
    // serviço — assim o cliente vê o horário ocupado antes de tentar,
    // e não só recebe o erro ao confirmar. Horário que já passou
    // também vem ocupado. Domingo devolve lista vazia com aviso.
    router.get('/disponibilidade', limitarDisponibilidade,
        async (req, res) => {
            let servico;
            try {
                servico = await resolverServico(pool, req.query.servico);
            } catch (erro) {
                console.error(
                    'Erro ao consultar disponibilidade:', erro.message
                );
                return res.status(500).json({
                    mensagem: 'Não foi possível consultar os horários.'
                });
            }
            const data = typeof req.query.data === 'string'
                ? req.query.data.trim()
                : '';
            const limites = limitesDoDia(data);
            const horarios = horariosDoDia(data);

            if (!servico) {
                return res.status(400).json({
                    mensagem: 'Escolha um serviço válido.'
                });
            }

            if (!limites || !horarios) {
                return res.status(400).json({
                    mensagem: 'Informe uma data válida (AAAA-MM-DD).'
                });
            }

            if (horarios.length === 0) {
                return res.status(200).json({
                    servico,
                    data,
                    horarios: [],
                    aviso: 'Não atendemos aos domingos. ' +
                        'Escolha de segunda a sábado.'
                });
            }

            try {
                const resultado = await pool.query(
                    `SELECT data_hora FROM appointments
                     WHERE servico = $1
                       AND data_hora >= $2
                       AND data_hora < $3
                       AND status <> 'cancelado'`,
                    [servico, limites.inicio, limites.fim]
                );

                const ocupados = new Set(resultado.rows.map(linha =>
                    new Date(linha.data_hora).getTime()
                ));
                const agora = Date.now();

                return res.status(200).json({
                    servico,
                    data,
                    horarios: horarios.map(item => ({
                        horario: item.horario,
                        ocupado: ocupados.has(item.instante.getTime()) ||
                            item.instante.getTime() <= agora
                    }))
                });

            } catch (erro) {
                console.error(
                    'Erro ao consultar disponibilidade:', erro.message
                );

                return res.status(500).json({
                    mensagem: 'Não foi possível consultar os horários.'
                });
            }
        });

    // Só clientes agendam por aqui. A equipe gerencia pela área dela.
    router.use(exigirAutenticacao, exigirPapel('cliente'));

    const limitarCriacao = rateLimit({
        windowMs: 60 * 60 * 1000,
        limit: 30,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: {
            mensagem: 'Muitos agendamentos em pouco tempo. Aguarde um pouco.'
        }
    });

    // CRIAR AGENDAMENTO
    router.post('/', verificarOrigem, limitarCriacao, async (req, res) => {
        if (!corpoValido(req.body)) {
            return res.status(400).json({
                mensagem: 'Os dados enviados são inválidos.'
            });
        }

        const petId = idValido(req.body.pet_id);
        const observacoes = textoOpcional(req.body.observacoes, 500);

        if (!petId) {
            return res.status(400).json({
                mensagem: 'Escolha qual pet será atendido.'
            });
        }

        if (!observacoes.ok) {
            return res.status(400).json({
                mensagem: 'As observações são inválidas.'
            });
        }

        const horario = validarHorarioAgendamento(req.body.data_hora);

        if (horario.erro) {
            return res.status(400).json({ mensagem: horario.erro });
        }

        try {
            const servico = await resolverServico(pool, req.body.servico);

            if (!servico) {
                return res.status(400).json({
                    mensagem: 'Escolha um serviço válido.'
                });
            }

            // O pet precisa ser do cliente e estar ativo. Pet de outra
            // pessoa responde igual a pet inexistente.
            const pet = await pool.query(
                `SELECT id FROM pets
                 WHERE id = $1 AND customer_id = $2 AND ativo = TRUE`,
                [petId, req.cliente.id]
            );

            if (pet.rows.length === 0) {
                return res.status(404).json({
                    mensagem: 'Pet não encontrado.'
                });
            }

            // Veterinário da consulta (só nesse serviço; nos outros,
            // veterinario_id enviado é ignorado e gravado como null).
            let veterinario = null;

            if (servico === SERVICO_CONSULTA) {
                const veterinarioIdBruto = req.body.veterinario_id;
                const informouVeterinario =
                    veterinarioIdBruto !== undefined &&
                    veterinarioIdBruto !== null &&
                    veterinarioIdBruto !== '';

                if (informouVeterinario) {
                    const veterinarioId = idValido(veterinarioIdBruto);

                    if (!veterinarioId) {
                        return res.status(400).json({
                            mensagem: 'Escolha um veterinário válido ' +
                                'para a consulta.'
                        });
                    }

                    const encontrado = await pool.query(
                        `SELECT id, nome, valor_consulta_centavos, ativo
                         FROM veterinarians
                         WHERE id = $1`,
                        [veterinarioId]
                    );

                    if (encontrado.rows.length === 0) {
                        return res.status(404).json({
                            mensagem: 'Veterinário não encontrado. ' +
                                'Escolha um veterinário da lista.'
                        });
                    }

                    if (!encontrado.rows[0].ativo) {
                        return res.status(409).json({
                            mensagem: 'Este veterinário não está mais ' +
                                'disponível para novas consultas. ' +
                                'Escolha outro veterinário.'
                        });
                    }

                    veterinario = encontrado.rows[0];
                } else {
                    // Sem escolha: havendo veterinário ativo, a
                    // escolha é obrigatória; sem nenhum ativo, a
                    // consulta agenda sem veterinário (não trava a
                    // loja esperando o cadastro da dona).
                    const ativos = await pool.query(
                        `SELECT id FROM veterinarians
                         WHERE ativo = TRUE
                         LIMIT 1`
                    );

                    if (ativos.rows.length > 0) {
                        return res.status(400).json({
                            mensagem: 'Escolha o veterinário que vai ' +
                                'atender a consulta.'
                        });
                    }
                }
            }

            // Conflito: já existe agendamento ativo deste serviço neste
            // horário (de qualquer cliente).
            const conflito = await pool.query(
                `SELECT id FROM appointments
                 WHERE servico = $1
                   AND data_hora = $2
                   AND status <> 'cancelado'`,
                [servico, horario.data]
            );

            if (conflito.rows.length > 0) {
                return res.status(409).json({
                    mensagem: 'Este horário já está ocupado para este ' +
                        'serviço. Escolha outro horário.'
                });
            }

            const resultado = await pool.query(
                `INSERT INTO appointments
                    (customer_id, pet_id, servico, data_hora, status,
                     observacoes, veterinario_id,
                     valor_consulta_centavos)
                 VALUES ($1, $2, $3, $4, 'aguardando_confirmacao', $5,
                         $6, $7)
                 RETURNING id, pet_id, servico, data_hora, status,
                           observacoes, veterinario_id,
                           valor_consulta_centavos,
                           created_at, updated_at`,
                [
                    req.cliente.id,
                    petId,
                    servico,
                    horario.data,
                    observacoes.valor,
                    // Foto do veterinário e do valor dele na hora de
                    // agendar: mudar o valor no cadastro depois não
                    // altera esta consulta.
                    veterinario ? veterinario.id : null,
                    veterinario
                        ? veterinario.valor_consulta_centavos
                        : null
                ]
            );

            return res.status(201).json({
                mensagem: 'Agendamento solicitado! Aguarde a confirmação ' +
                    'da Dengo de Pata.',
                agendamento: {
                    ...resultado.rows[0],
                    veterinario_nome: veterinario
                        ? veterinario.nome
                        : null
                }
            });

        } catch (erro) {
            // Corrida entre duas solicitações simultâneas: o índice único
            // parcial do banco barra a segunda.
            if (erro.code === '23505') {
                return res.status(409).json({
                    mensagem: 'Este horário já está ocupado para este ' +
                        'serviço. Escolha outro horário.'
                });
            }

            console.error('Erro ao criar agendamento:', erro.message);

            return res.status(500).json({
                mensagem: 'Não foi possível criar o agendamento.'
            });
        }
    });

    // LISTAR OS MEUS AGENDAMENTOS (filtro opcional por status)
    router.get('/', async (req, res) => {
        const status = req.query.status;

        if (status !== undefined && !STATUS_AGENDAMENTO.includes(status)) {
            return res.status(400).json({
                mensagem: 'Status de agendamento inválido.'
            });
        }

        try {
            const resultado = await pool.query(
                `SELECT ${COLUNAS_AGENDAMENTO},
                        pets.nome AS pet_nome,
                        pets.especie AS pet_especie,
                        pets.foto_url AS pet_foto_url,
                        pets.avatar_modelo AS pet_avatar_modelo,
                        veterinarians.nome AS veterinario_nome
                 FROM appointments
                 INNER JOIN pets ON pets.id = appointments.pet_id
                 LEFT JOIN veterinarians
                    ON veterinarians.id = appointments.veterinario_id
                 WHERE appointments.customer_id = $1
                   AND ($2::text IS NULL OR appointments.status = $2)
                 ORDER BY appointments.data_hora DESC`,
                [req.cliente.id, status || null]
            );

            const agendamentos = resultado.rows.map(linha => ({
                id: linha.id,
                pet_id: linha.pet_id,
                pet: {
                    id: linha.pet_id,
                    nome: linha.pet_nome,
                    especie: linha.pet_especie,
                    foto_url: linha.pet_foto_url,
                    avatar_modelo: linha.pet_avatar_modelo
                },
                servico: linha.servico,
                data_hora: linha.data_hora,
                status: linha.status,
                observacoes: linha.observacoes,
                veterinario_id: linha.veterinario_id ?? null,
                veterinario_nome: linha.veterinario_nome ?? null,
                valor_consulta_centavos:
                    linha.valor_consulta_centavos ?? null,
                created_at: linha.created_at,
                updated_at: linha.updated_at
            }));

            return res.status(200).json({ agendamentos });

        } catch (erro) {
            console.error('Erro ao listar agendamentos:', erro.message);

            return res.status(500).json({
                mensagem: 'Não foi possível listar seus agendamentos.'
            });
        }
    });

    // CANCELAR UM AGENDAMENTO MEU (até 2 horas antes)
    router.patch('/:id/cancelar', verificarOrigem, async (req, res) => {
        const id = idValido(req.params.id);

        if (!id) {
            return res.status(404).json({
                mensagem: 'Agendamento não encontrado.'
            });
        }

        try {
            const resultado = await pool.query(
                `SELECT id, data_hora, status
                 FROM appointments
                 WHERE id = $1 AND customer_id = $2`,
                [id, req.cliente.id]
            );

            if (resultado.rows.length === 0) {
                return res.status(404).json({
                    mensagem: 'Agendamento não encontrado.'
                });
            }

            const agendamento = resultado.rows[0];

            if (agendamento.status === 'cancelado') {
                return res.status(409).json({
                    mensagem: 'Este agendamento já está cancelado.'
                });
            }

            if (agendamento.status === 'concluido') {
                return res.status(409).json({
                    mensagem: 'Um atendimento concluído não pode ser cancelado.'
                });
            }

            const inicio = new Date(agendamento.data_hora).getTime();

            if (inicio - Date.now() < PRAZO_CANCELAMENTO_MS) {
                return res.status(409).json({
                    mensagem: 'O cancelamento pelo site é permitido até ' +
                        '2 horas antes do horário. Fale com a Dengo de ' +
                        'Pata pelo WhatsApp.'
                });
            }

            const atualizado = await pool.query(
                `UPDATE appointments
                 SET status = 'cancelado', updated_at = NOW()
                 WHERE id = $1 AND customer_id = $2
                   AND status IN ('aguardando_confirmacao', 'confirmado')
                 RETURNING id, pet_id, servico, data_hora, status,
                           observacoes, veterinario_id,
                           valor_consulta_centavos,
                           created_at, updated_at`,
                [id, req.cliente.id]
            );

            if (atualizado.rows.length === 0) {
                return res.status(409).json({
                    mensagem: 'Este agendamento não pode mais ser cancelado.'
                });
            }

            return res.status(200).json({
                mensagem: 'Agendamento cancelado.',
                agendamento: atualizado.rows[0]
            });

        } catch (erro) {
            console.error('Erro ao cancelar agendamento:', erro.message);

            return res.status(500).json({
                mensagem: 'Não foi possível cancelar o agendamento.'
            });
        }
    });

    return router;
}

module.exports = {
    criarRotasAgendamentos
};
