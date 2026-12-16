// Cadastra os três veterinários que aparecem no site (Dra. Marina
// Alves, Dr. Rafael Martins e Dra. Camila Rocha), de forma
// idempotente: rodar de novo atualiza quem já existe pelo nome,
// sem duplicar.
//
// ATENÇÃO: especialidade e valor da consulta NÃO estão neste
// script, de propósito — quem define é a dona, e o script se
// recusa a rodar sem eles (valor_consulta_centavos é maior que
// zero e especialidade é obrigatória no banco; inventar qualquer
// um dos dois colocaria preço/especialidade errados no site).
// Veja o passo a passo em scripts/README-cadastrar-veterinarios.md.
//
// Uso (a partir da pasta backend, com o .env configurado e a
// migração 009 já aplicada):
//
//   MARINA_ESPECIALIDADE="..." MARINA_VALOR_CENTAVOS=15000 \
//   RAFAEL_ESPECIALIDADE="..." RAFAEL_VALOR_CENTAVOS=15000 \
//   CAMILA_ESPECIALIDADE="..." CAMILA_VALOR_CENTAVOS=15000 \
//   node scripts/cadastrar-veterinarios-site.js
//
// Opcionais por veterinário: <PREFIXO>_MODALIDADE (presencial,
// teleconsulta ou ambos; padrão presencial), <PREFIXO>_HORARIOS
// (JSON da grade, ex.: '{"1":[8,9,10]}'; padrão {} = grade padrão
// de segunda a sábado, 08:00-17:00), <PREFIXO>_ATIVO (true/false;
// padrão true) e <PREFIXO>_ORDEM (inteiro; padrão 1, 2 e 3, na
// ordem do site). Para cadastrar alguém ainda sem aparecer na
// escolha do cliente, use <PREFIXO>_ATIVO=false — mas mesmo
// inativo precisa de especialidade e valor válidos, porque o
// banco exige os dois.
//
// Nenhum segredo é impresso; a saída mostra só nome, modalidade,
// valor e se ficou ativo.

const {
    MODALIDADES_VETERINARIO,
    validarHorariosVeterinario
} = require('../utils/veterinarios');

// Os três nomes são os do site; o resto vem das variáveis.
const VETERINARIOS_DO_SITE = [
    { nome: 'Dra. Marina Alves', prefixo: 'MARINA', ordemPadrao: 1 },
    { nome: 'Dr. Rafael Martins', prefixo: 'RAFAEL', ordemPadrao: 2 },
    { nome: 'Dra. Camila Rocha', prefixo: 'CAMILA', ordemPadrao: 3 }
];

// Lê e valida os dados dos três a partir das variáveis de
// ambiente. Devolve { veterinarios } pronto para gravar ou
// { erros } com tudo o que falta/está inválido — sem gravar nada
// pela metade.
function montarVeterinarios(ambiente = process.env) {
    const erros = [];
    const veterinarios = [];

    for (const { nome, prefixo, ordemPadrao } of VETERINARIOS_DO_SITE) {
        const especialidade =
            (ambiente[`${prefixo}_ESPECIALIDADE`] || '').trim();
        const valorTexto =
            (ambiente[`${prefixo}_VALOR_CENTAVOS`] || '').trim();
        const valor = Number(valorTexto);
        const modalidade =
            (ambiente[`${prefixo}_MODALIDADE`] || 'presencial').trim();
        const horariosTexto =
            (ambiente[`${prefixo}_HORARIOS`] || '').trim();
        const ativoTexto =
            (ambiente[`${prefixo}_ATIVO`] || 'true').trim().toLowerCase();
        const ordemTexto =
            (ambiente[`${prefixo}_ORDEM`] || '').trim();
        const ordem = ordemTexto === '' ? ordemPadrao : Number(ordemTexto);

        if (!especialidade) {
            erros.push(
                `${prefixo}_ESPECIALIDADE: informe a especialidade ` +
                `de ${nome} (a dona define; o script não inventa).`
            );
        }

        if (!valorTexto || !Number.isInteger(valor) || valor <= 0) {
            erros.push(
                `${prefixo}_VALOR_CENTAVOS: informe o valor da ` +
                `consulta de ${nome} em centavos, inteiro maior ` +
                'que zero (ex.: 15000 para R$ 150,00).'
            );
        }

        if (!MODALIDADES_VETERINARIO.includes(modalidade)) {
            erros.push(
                `${prefixo}_MODALIDADE: use presencial, ` +
                'teleconsulta ou ambos.'
            );
        }

        let horarios = {};

        if (horariosTexto) {
            try {
                const grade = validarHorariosVeterinario(
                    JSON.parse(horariosTexto)
                );

                if (grade.erro) {
                    erros.push(`${prefixo}_HORARIOS: ${grade.erro}`);
                } else {
                    horarios = grade.valor;
                }

            } catch {
                erros.push(
                    `${prefixo}_HORARIOS: JSON inválido. Exemplo: ` +
                    '\'{"1":[8,9,10],"6":[9,10]}\' (1 = segunda, ' +
                    '6 = sábado).'
                );
            }
        }

        if (!['true', 'false'].includes(ativoTexto)) {
            erros.push(`${prefixo}_ATIVO: use true ou false.`);
        }

        if (!Number.isInteger(ordem) || ordem < 0) {
            erros.push(
                `${prefixo}_ORDEM: use um inteiro (0 ou maior).`
            );
        }

        veterinarios.push({
            nome,
            especialidade,
            valor_consulta_centavos: valor,
            modalidade,
            horarios,
            ativo: ativoTexto !== 'false',
            ordem
        });
    }

    return erros.length ? { erros } : { veterinarios };
}

// Insere ou atualiza pelo nome (idempotente). Atualizar preserva
// o id, então consultas já agendadas continuam apontando para a
// mesma pessoa. Roda numa transação: ou entram os três, ou
// nenhum.
async function cadastrarVeterinarios(pool, veterinarios) {
    const cliente = await pool.connect();

    try {
        await cliente.query('BEGIN');
        const gravados = [];

        for (const veterinario of veterinarios) {
            const existente = await cliente.query(
                `SELECT id FROM veterinarians
                 WHERE LOWER(nome) = LOWER($1)
                 ORDER BY id ASC
                 LIMIT 1`,
                [veterinario.nome]
            );

            const parametros = [
                veterinario.nome,
                veterinario.especialidade,
                veterinario.valor_consulta_centavos,
                veterinario.ativo,
                veterinario.ordem,
                veterinario.modalidade,
                JSON.stringify(veterinario.horarios)
            ];

            const resultado = existente.rows.length
                ? await cliente.query(
                    `UPDATE veterinarians
                     SET nome = $1, especialidade = $2,
                         valor_consulta_centavos = $3, ativo = $4,
                         ordem = $5, modalidade = $6, horarios = $7,
                         updated_at = NOW()
                     WHERE id = $8
                     RETURNING id, nome, modalidade,
                               valor_consulta_centavos, ativo`,
                    [...parametros, existente.rows[0].id]
                )
                : await cliente.query(
                    `INSERT INTO veterinarians
                        (nome, especialidade, valor_consulta_centavos,
                         ativo, ordem, modalidade, horarios)
                     VALUES ($1, $2, $3, $4, $5, $6, $7)
                     RETURNING id, nome, modalidade,
                               valor_consulta_centavos, ativo`,
                    parametros
                );

            gravados.push(resultado.rows[0]);
        }

        await cliente.query('COMMIT');
        return gravados;

    } catch (erro) {
        await cliente.query('ROLLBACK');
        throw erro;

    } finally {
        cliente.release();
    }
}

async function principal() {
    const { veterinarios, erros } = montarVeterinarios();

    if (erros) {
        console.error(
            'Nada foi cadastrado. Preencha o que falta ' +
            '(veja scripts/README-cadastrar-veterinarios.md):'
        );

        for (const erro of erros) {
            console.error(`- ${erro}`);
        }

        process.exitCode = 1;
        return;
    }

    // Só carrega o banco depois de validar: sem especialidade e
    // valor dos três, o script nem conecta.
    const pool = require('../database');

    try {
        const gravados = await cadastrarVeterinarios(pool, veterinarios);

        for (const veterinario of gravados) {
            const valor = (
                veterinario.valor_consulta_centavos / 100
            ).toLocaleString('pt-BR', {
                style: 'currency', currency: 'BRL'
            });

            console.log(
                `${veterinario.nome} (id ${veterinario.id}): ` +
                `${veterinario.modalidade}, ${valor}, ` +
                (veterinario.ativo ? 'ativo' : 'inativo') + '.'
            );
        }

        console.log(
            'Confira em GET /api/veterinarios (só os ativos ' +
            'aparecem para o cliente escolher).'
        );

    } catch (erro) {
        console.error(
            'Erro ao cadastrar os veterinários:', erro.message
        );
        console.error(
            'Confira se a migração 009 já foi aplicada no banco.'
        );
        process.exitCode = 1;

    } finally {
        await pool.end();
    }
}

if (require.main === module) {
    principal();
}

module.exports = {
    VETERINARIOS_DO_SITE,
    montarVeterinarios,
    cadastrarVeterinarios
};
