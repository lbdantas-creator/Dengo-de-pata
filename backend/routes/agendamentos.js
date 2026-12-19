// Rotas de agendamento do cliente (Clube Dengo).
//
// O cliente agenda para um pet dele, num serviço e horário das regras em
// utils/agendamento.js. O agendamento nasce "aguardando_confirmacao" e a
// equipe confirma/conclui pela área dela (routes/admin.js).
//
// Um agendamento ativo por horário é garantido em duas camadas: a
// consulta de conflito aqui (resposta 409 amigável) e índices únicos
// parciais no banco (para duas pessoas clicando no mesmo instante):
// consulta com veterinário é única por veterinário+horário (dois
// veterinários podem atender no mesmo horário, o mesmo não pode ter
// duas consultas); os demais agendamentos, únicos por
// serviço+horário, como sempre.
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
// Cada veterinário tem modalidade (presencial, teleconsulta ou
// ambos) e grade própria de horários, definidos pela dona: a
// disponibilidade com veterinario_id mostra só a grade dele
// naquele dia, e agendar fora da grade ou em modalidade que ele
// não atende é recusado. Quem atende nos dois formatos, o cliente
// escolhe em modalidade_consulta, que fica gravada no agendamento.
//
// Serviço novo cadastrado pela dona na Central também é agendável:
// além da lista canônica de utils/agendamento.js, qualquer serviço
// ATIVO da tabela services é aceito pelo nome exato. Serviço
// inativado ou excluído (migração 017) é recusado — inclusive os
// iniciais do seed (Banho, Tosa...): a tabela services manda, a
// lista canônica só resolve o nome/alias. O agendamento guarda o
// nome, o valor e o vínculo servico_id, para o histórico não
// depender do cadastro atual do serviço.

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
const {
    notificacaoAgendamentoCriado,
    notificacaoAgendamentoStatus,
    nomeDoVeterinario,
    notificarCliente
} = require('../utils/notificacoes');
const {
    MODALIDADES_CONSULTA,
    horasDoVeterinarioNoDia,
    diaSemanaDaData,
    diaSemanaEHoraEmSalvador,
    validarModalidadeConsulta
} = require('../utils/veterinarios');
const { valorAgendamentoCentavos } = require('../utils/pontos');
const {
    linkTeleconsultaEfetivo
} = require('../utils/clinico');
const {
    confirmarPresenca,
    cancelarLembretesPendentes
} = require('../utils/whatsapp');

// Teto anti-abuso: agendamentos futuros ativos por conta
// (aguardando confirmação ou confirmados, ainda por acontecer).
const MAX_AGENDAMENTOS_FUTUROS = 10;

const COLUNAS_AGENDAMENTO = `
    appointments.id,
    appointments.pet_id,
    appointments.servico,
    appointments.servico_id,
    appointments.data_hora,
    appointments.status,
    appointments.observacoes,
    appointments.veterinario_id,
    appointments.valor_consulta_centavos,
    appointments.valor_servico_centavos,
    appointments.modalidade_consulta,
    appointments.link_teleconsulta,
    appointments.presenca_confirmada_em,
    appointments.presenca_confirmada_via,
    appointments.lembretes_whatsapp_consentidos,
    appointments.created_at,
    appointments.updated_at
`;

// Nome do serviço que tem veterinário (o mesmo nome canônico de
// utils/agendamento.js, depois de normalizar o alias antigo).
const SERVICO_CONSULTA = 'Consulta veterinária';

// Resolve o nome enviado para o serviço agendável: lista
// canônica (com alias) ou serviço cadastrado pela dona, sempre
// conferindo a tabela services. Devolve { nome, servicoId } ou
// null para nome inválido, inexistente, inativado ou excluído.
// Serviço canônico sem linha na tabela (banco sem seed) agenda
// com servicoId null, como antes da migração 017; com linha
// inativa/excluída, recusa — é assim que inativar/excluir um
// serviço inicial (Banho, Tosa...) fecha o agendamento.
async function resolverServico(pool, nomeBruto) {
    const canonico = normalizarServico(nomeBruto);
    const nome = canonico ||
        (typeof nomeBruto === 'string' ? nomeBruto.trim() : '');

    if (!nome || nome.length > 80) return null;

    const resultado = await pool.query(
        `SELECT id, nome, ativo, excluido_em FROM services
         WHERE nome = $1
         ORDER BY (excluido_em IS NULL) DESC, id DESC`,
        [nome]
    );

    const vigente = resultado.rows.find(
        linha => !linha.excluido_em
    );

    if (vigente) {
        return vigente.ativo
            ? { nome: vigente.nome, servicoId: vigente.id }
            : null;
    }

    // Só existe excluído (ou nada): excluído nunca agenda, nem
    // pelo nome canônico. Sem linha nenhuma, só o canônico.
    if (resultado.rows.length > 0 || !canonico) return null;

    return { nome: canonico, servicoId: null };
}

// Preços da tabela para a foto do valor do agendamento
// (valor_servico_centavos, migração 015). Serviço fora da tabela
// devolve null e o agendamento nasce sem foto (pontos caem na
// conta antiga, pela tabela da hora de concluir).
async function buscarPrecosServico(pool, nome) {
    try {
        const resultado = await pool.query(
            `SELECT preco_pequeno_centavos, preco_medio_centavos,
                    preco_grande_centavos, preco_fixo_centavos
             FROM services
             WHERE nome = $1 AND excluido_em IS NULL`,
            [nome]
        );
        return resultado.rows[0] || null;
    } catch (erro) {
        console.error(
            'Erro ao buscar preço do serviço:', erro.message
        );
        return null;
    }
}

function criarRotasAgendamentos({
    pool,
    exigirAutenticacao,
    whatsappEnv = process.env
}) {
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
    //
    // Consulta com veterinario_id: mostra só os horários da grade
    // daquele veterinário naquele dia da semana (grade vazia é a
    // padrão de segunda a sábado, 08:00-17:00), ocupado só se ELE
    // já tiver consulta ativa no horário — outro veterinário livre
    // no mesmo horário continua livre. Dia fora da grade dele
    // devolve lista vazia com aviso. Sem veterinario_id, vale o
    // comportamento de sempre, por serviço.
    router.get('/disponibilidade', limitarDisponibilidade,
        async (req, res) => {
            let servico;
            try {
                const resolvido = await resolverServico(
                    pool, req.query.servico
                );
                servico = resolvido ? resolvido.nome : null;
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

            // Veterinário escolhido (só na consulta; nos outros
            // serviços, veterinario_id é ignorado, como no POST).
            let veterinario = null;

            if (servico === SERVICO_CONSULTA &&
                req.query.veterinario_id !== undefined &&
                req.query.veterinario_id !== '') {
                const veterinarioId = idValido(req.query.veterinario_id);

                if (!veterinarioId) {
                    return res.status(400).json({
                        mensagem: 'Escolha um veterinário válido ' +
                            'para a consulta.'
                    });
                }

                try {
                    const encontrado = await pool.query(
                        `SELECT id, nome, ativo, modalidade, horarios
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

                } catch (erro) {
                    console.error(
                        'Erro ao consultar disponibilidade:',
                        erro.message
                    );
                    return res.status(500).json({
                        mensagem: 'Não foi possível consultar os horários.'
                    });
                }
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

            // Horários do dia: os da grade do veterinário, quando
            // ele foi escolhido; senão, os da loja (08:00-17:00).
            let horariosDoDiaEscolhido = horarios;

            if (veterinario) {
                const horasDaGrade = horasDoVeterinarioNoDia(
                    veterinario.horarios, diaSemanaDaData(data)
                );

                if (horasDaGrade.length === 0) {
                    return res.status(200).json({
                        servico,
                        data,
                        veterinario_id: veterinario.id,
                        horarios: [],
                        aviso: 'Este veterinário não atende neste ' +
                            'dia. Escolha outro dia ou outro ' +
                            'veterinário.'
                    });
                }

                horariosDoDiaEscolhido = horarios.filter(item =>
                    horasDaGrade.includes(
                        Number(item.horario.slice(0, 2))
                    )
                );
            }

            try {
                // Ocupado: consulta ativa DESTE veterinário, quando
                // ele foi escolhido; senão, agendamento ativo do
                // serviço, como sempre.
                const resultado = veterinario
                    ? await pool.query(
                        `SELECT data_hora FROM appointments
                         WHERE veterinario_id = $1
                           AND data_hora >= $2
                           AND data_hora < $3
                           AND status <> 'cancelado'`,
                        [veterinario.id, limites.inicio, limites.fim]
                    )
                    : await pool.query(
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
                    ...(veterinario
                        ? { veterinario_id: veterinario.id }
                        : {}),
                    horarios: horariosDoDiaEscolhido.map(item => ({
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

        if (req.body.lembretes_whatsapp !== undefined &&
            typeof req.body.lembretes_whatsapp !== 'boolean') {
            return res.status(400).json({
                mensagem: 'Informe se autoriza os lembretes por ' +
                    'WhatsApp (true/false).'
            });
        }

        const horario = validarHorarioAgendamento(req.body.data_hora);

        if (horario.erro) {
            return res.status(400).json({ mensagem: horario.erro });
        }

        try {
            const resolvido = await resolverServico(
                pool, req.body.servico
            );
            const servico = resolvido ? resolvido.nome : null;

            if (!servico) {
                return res.status(400).json({
                    mensagem: 'Escolha um serviço válido.'
                });
            }

            // O pet precisa ser do cliente e estar ativo. Pet de outra
            // pessoa responde igual a pet inexistente.
            const pet = await pool.query(
                `SELECT id, peso_kg FROM pets
                 WHERE id = $1 AND customer_id = $2 AND ativo = TRUE`,
                [petId, req.cliente.id]
            );

            if (pet.rows.length === 0) {
                return res.status(404).json({
                    mensagem: 'Pet não encontrado.'
                });
            }

            // Veterinário da consulta (só nesse serviço; nos outros,
            // veterinario_id e modalidade_consulta enviados são
            // ignorados e gravados como null).
            let veterinario = null;
            let modalidadeConsulta = null;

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
                        `SELECT id, nome, valor_consulta_centavos, ativo,
                                modalidade, horarios,
                                link_teleconsulta_padrao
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

                    // Modalidade: 'ambos' exige a escolha do
                    // cliente; modalidade fixa pode vir omitida
                    // (grava a do veterinário) e incompatível é
                    // recusada.
                    const modalidade = validarModalidadeConsulta(
                        veterinario.modalidade,
                        req.body.modalidade_consulta
                    );

                    if (modalidade.erro) {
                        return res.status(400).json({
                            mensagem: modalidade.erro
                        });
                    }

                    modalidadeConsulta = modalidade.valor;

                    // Grade do veterinário: o horário precisa ser
                    // um dos dias/horas em que ele atende (grade
                    // vazia é a padrão de segunda a sábado,
                    // 08:00-17:00).
                    const { diaSemana, hora } =
                        diaSemanaEHoraEmSalvador(horario.data);
                    const horasDaGrade = horasDoVeterinarioNoDia(
                        veterinario.horarios, diaSemana
                    );

                    if (!horasDaGrade.includes(hora)) {
                        return res.status(400).json({
                            mensagem: 'Este veterinário não atende ' +
                                'neste dia e horário. Escolha um ' +
                                'horário da grade dele.'
                        });
                    }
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

                    // Consulta sem veterinário (nenhum ativo): a
                    // modalidade, se enviada, precisa ser válida e
                    // fica gravada; omitida fica null, como antes.
                    const escolhida = req.body.modalidade_consulta;

                    if (escolhida !== undefined &&
                        escolhida !== null && escolhida !== '') {
                        if (!MODALIDADES_CONSULTA.includes(escolhida)) {
                            return res.status(400).json({
                                mensagem: 'Escolha a modalidade da ' +
                                    'consulta: presencial ou ' +
                                    'teleconsulta.'
                            });
                        }

                        modalidadeConsulta = escolhida;
                    }
                }
            }

            // Conflito: consulta com veterinário só conflita com
            // outra consulta ativa DO MESMO veterinário no horário
            // (outro veterinário pode atender ao mesmo tempo); os
            // demais agendamentos conflitam por serviço+horário,
            // como sempre (de qualquer cliente).
            const conflito = veterinario
                ? await pool.query(
                    `SELECT id FROM appointments
                     WHERE veterinario_id = $1
                       AND data_hora = $2
                       AND status <> 'cancelado'`,
                    [veterinario.id, horario.data]
                )
                : await pool.query(
                    `SELECT id FROM appointments
                     WHERE servico = $1
                       AND veterinario_id IS NULL
                       AND data_hora = $2
                       AND status <> 'cancelado'`,
                    [servico, horario.data]
                );

            if (conflito.rows.length > 0) {
                return res.status(409).json({
                    mensagem: veterinario
                        ? 'Este veterinário já tem uma consulta ' +
                            'neste horário. Escolha outro horário.'
                        : 'Este horário já está ocupado para este ' +
                            'serviço. Escolha outro horário.'
                });
            }

            // Teto de agendamentos futuros ativos por conta.
            const futuros = await pool.query(
                `SELECT COUNT(*)::int AS total FROM appointments
                 WHERE customer_id = $1
                   AND status IN ('aguardando_confirmacao',
                       'confirmado')
                   AND data_hora > NOW()`,
                [req.cliente.id]
            );

            if (Number(futuros.rows[0].total) >=
                MAX_AGENDAMENTOS_FUTUROS) {
                return res.status(409).json({
                    mensagem: `Você já tem ` +
                        `${MAX_AGENDAMENTOS_FUTUROS} agendamentos ` +
                        'futuros, que é o limite por conta. ' +
                        'Cancele um deles ou fale com a Dengo ' +
                        'de Pata.'
                });
            }

            // Foto do preço do serviço na hora de agendar
            // (migração 015), para TODOS os serviços: consulta
            // pelo valor do veterinário (ou pelo tabelado, sem
            // veterinário), fixo/"a partir de" pelo tabelado e
            // por porte pelo peso atual do pet. É essa foto que
            // os pontos do Clube usam; editar a tabela depois
            // não muda agendamento já feito. Sem valor
            // calculável (ex.: pet sem peso em serviço por
            // porte), grava null e os pontos usam a tabela da
            // hora de concluir, como antes.
            const precos = veterinario
                ? null
                : await buscarPrecosServico(pool, servico);
            const valorServicoCentavos = veterinario
                ? veterinario.valor_consulta_centavos
                : valorAgendamentoCentavos({
                    servico,
                    valor_consulta_centavos: null,
                    valor_servico_centavos: null,
                    peso_kg: pet.rows[0].peso_kg ?? null,
                    ...(precos || {})
                });

            // Consentimento dos lembretes por WhatsApp: só a
            // consulta grava (padrão false); nos outros serviços o
            // campo é ignorado. O carimbo registra quando o tutor
            // autorizou (LGPD).
            const lembretesConsentidos =
                servico === SERVICO_CONSULTA &&
                req.body.lembretes_whatsapp === true;

            const resultado = await pool.query(
                `INSERT INTO appointments
                    (customer_id, pet_id, servico, data_hora, status,
                     observacoes, veterinario_id,
                     valor_consulta_centavos, modalidade_consulta,
                     valor_servico_centavos,
                     lembretes_whatsapp_consentidos,
                     lembretes_whatsapp_consentimento_em, servico_id)
                 VALUES ($1, $2, $3, $4, 'aguardando_confirmacao', $5,
                         $6, $7, $8, $9, $10, $11, $12)
                 RETURNING id, pet_id, servico, servico_id, data_hora,
                           status,
                           observacoes, veterinario_id,
                           valor_consulta_centavos,
                           valor_servico_centavos,
                           modalidade_consulta,
                           link_teleconsulta,
                           presenca_confirmada_em,
                           presenca_confirmada_via,
                           lembretes_whatsapp_consentidos,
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
                        : null,
                    modalidadeConsulta,
                    valorServicoCentavos,
                    lembretesConsentidos,
                    lembretesConsentidos ? new Date() : null,
                    resolvido.servicoId
                ]
            );

            // Notificação do coração: confirma para o cliente o que
            // ele acabou de agendar. Best effort (utils/notificacoes):
            // se falhar, o agendamento continua valendo.
            await notificarCliente(
                pool,
                req.cliente.id,
                notificacaoAgendamentoCriado({
                    servico,
                    dataHora: resultado.rows[0].data_hora,
                    veterinarioNome: veterinario
                        ? veterinario.nome
                        : null,
                    modalidadeConsulta
                })
            );

            return res.status(201).json({
                mensagem: 'Agendamento solicitado! Aguarde a confirmação ' +
                    'da Dengo de Pata.',
                agendamento: {
                    ...resultado.rows[0],
                    veterinario_nome: veterinario
                        ? veterinario.nome
                        : null,
                    link_teleconsulta_efetivo:
                        linkTeleconsultaEfetivo(
                            resultado.rows[0],
                            veterinario
                                ? veterinario
                                    .link_teleconsulta_padrao
                                : null
                        )
                }
            });

        } catch (erro) {
            // Corrida entre duas solicitações simultâneas: o índice
            // único parcial do banco barra a segunda (por
            // veterinário+horário na consulta com veterinário, por
            // serviço+horário nos demais).
            if (erro.code === '23505') {
                return res.status(409).json({
                    mensagem: 'Este horário já está ocupado. ' +
                        'Escolha outro horário.'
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
                        veterinarians.nome AS veterinario_nome,
                        veterinarians.link_teleconsulta_padrao
                            AS veterinario_link_padrao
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
                valor_servico_centavos:
                    linha.valor_servico_centavos ?? null,
                modalidade_consulta: linha.modalidade_consulta ?? null,
                link_teleconsulta: linha.link_teleconsulta ?? null,
                link_teleconsulta_efetivo:
                    linkTeleconsultaEfetivo(
                        linha, linha.veterinario_link_padrao
                    ),
                presenca_confirmada_em:
                    linha.presenca_confirmada_em ?? null,
                presenca_confirmada_via:
                    linha.presenca_confirmada_via ?? null,
                lembretes_whatsapp_consentidos:
                    linha.lembretes_whatsapp_consentidos === true,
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
                           valor_servico_centavos,
                           modalidade_consulta,
                           link_teleconsulta,
                           presenca_confirmada_em,
                           presenca_confirmada_via,
                           lembretes_whatsapp_consentidos,
                           created_at, updated_at`,
                [id, req.cliente.id]
            );

            if (atualizado.rows.length === 0) {
                return res.status(409).json({
                    mensagem: 'Este agendamento não pode mais ser cancelado.'
                });
            }

            await cancelarLembretesPendentes(pool, id);

            // Registro no coração de quem cancelou: o próprio
            // cliente. Repetir o cancelamento responde 409 acima,
            // então não duplica a notificação.
            const cancelado = atualizado.rows[0];
            await notificarCliente(
                pool,
                req.cliente.id,
                notificacaoAgendamentoStatus({
                    status: 'cancelado',
                    servico: cancelado.servico,
                    dataHora: cancelado.data_hora,
                    veterinarioNome: await nomeDoVeterinario(
                        pool, cancelado.veterinario_id
                    ),
                    modalidadeConsulta: cancelado.modalidade_consulta,
                    pelaLoja: false
                })
            );

            return res.status(200).json({
                mensagem: 'Agendamento cancelado.',
                agendamento: {
                    ...atualizado.rows[0],
                    link_teleconsulta_efetivo: null
                }
            });

        } catch (erro) {
            console.error('Erro ao cancelar agendamento:', erro.message);

            return res.status(500).json({
                mensagem: 'Não foi possível cancelar o agendamento.'
            });
        }
    });

    // CONFIRMAR PRESENÇA na consulta (botão do Clube). Idempotente:
    // repetir não duplica alerta nem aviso. Só o tutor dono do
    // agendamento; de outra pessoa responde 404.
    router.post(
        '/:id/confirmar-presenca',
        verificarOrigem,
        async (req, res) => {
            const id = idValido(req.params.id);
            if (!id) {
                return res.status(404).json({
                    mensagem: 'Agendamento não encontrado.'
                });
            }

            try {
                const meu = await pool.query(
                    `SELECT id, data_hora, status
                     FROM appointments
                     WHERE id = $1 AND customer_id = $2`,
                    [id, req.cliente.id]
                );
                if (meu.rows.length === 0) {
                    return res.status(404).json({
                        mensagem: 'Agendamento não encontrado.'
                    });
                }

                const resultado = await confirmarPresenca(pool, {
                    appointmentId: id,
                    via: 'clube',
                    env: whatsappEnv,
                    ator: req.cliente
                });

                if (resultado.estado === 'nao_encontrado') {
                    return res.status(404).json({
                        mensagem: 'Agendamento não encontrado.'
                    });
                }
                if (resultado.estado === 'status_invalido') {
                    return res.status(409).json({
                        mensagem: 'Este agendamento não está ' +
                            'mais ativo, então não dá para ' +
                            'confirmar presença.'
                    });
                }

                const consulta = resultado.consulta;
                return res.status(200).json({
                    mensagem: resultado.estado === 'ja_confirmada'
                        ? 'Sua presença já estava confirmada.'
                        : 'Presença confirmada. Até lá!',
                    confirmada: true,
                    ja_confirmada:
                        resultado.estado === 'ja_confirmada',
                    agendamento: {
                        id: String(consulta.agendamento_id),
                        presenca_confirmada_em:
                            consulta.presenca_confirmada_em,
                        presenca_confirmada_via:
                            consulta.presenca_confirmada_via
                    }
                });
            } catch (erro) {
                console.error(
                    'Erro ao confirmar presença:', erro.message
                );
                return res.status(500).json({
                    mensagem: 'Não foi possível confirmar a ' +
                        'presença agora. Tente de novo.'
                });
            }
        }
    );

    return router;
}

module.exports = {
    criarRotasAgendamentos,
    MAX_AGENDAMENTOS_FUTUROS
};
