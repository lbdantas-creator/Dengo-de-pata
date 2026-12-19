// Alertas internos (migração 016): avisos para a equipe, para a
// dona e para o veterinário dentro do próprio site (presença
// confirmada, teleconsulta sem link, WhatsApp que não pôde sair).
//
// Destinatários:
// - 'equipe': dono e funcionário veem em GET /api/admin/alertas;
// - 'dono': só a dona vê (o funcionário não);
// - 'veterinario': só o veterinário do alerta, em
//   GET /api/veterinario/alertas.
//
// Cada alerta nasce com chave_idempotencia única: repetir o evento
// (confirmar presença duas vezes, scheduler rodando de novo) não
// duplica o aviso. Gravar é melhor esforço, como notificação e
// auditoria: falha aqui nunca derruba o evento principal.

const { idTexto } = require('./clinico');

async function criarAlertaInterno(executor, {
    tipo,
    titulo,
    mensagem,
    destinatarioTipo,
    veterinarioId = null,
    appointmentId = null,
    petId = null,
    chaveIdempotencia
}) {
    try {
        const resultado = await executor.query(
            `INSERT INTO alertas_internos
                (tipo, titulo, mensagem, destinatario_tipo,
                 veterinario_id, appointment_id, pet_id,
                 chave_idempotencia)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             ON CONFLICT (chave_idempotencia) DO NOTHING
             RETURNING id`,
            [
                tipo,
                titulo,
                mensagem,
                destinatarioTipo,
                veterinarioId,
                appointmentId,
                petId,
                chaveIdempotencia
            ]
        );
        return resultado.rows.length > 0;
    } catch (erro) {
        console.error(
            'Não foi possível gravar o alerta interno:', erro.message
        );
        return false;
    }
}

function serializarAlerta(linha) {
    return {
        id: idTexto(linha.id),
        tipo: linha.tipo,
        titulo: linha.titulo,
        mensagem: linha.mensagem,
        destinatario_tipo: linha.destinatario_tipo,
        veterinario_id: idTexto(linha.veterinario_id),
        appointment_id: idTexto(linha.appointment_id),
        pet_id: idTexto(linha.pet_id),
        lida: linha.lida === true,
        lida_em: linha.lida_em ?? null,
        created_at: linha.created_at
    };
}

// Lista os alertas visíveis para o papel. `papeis` são os
// destinatario_tipo que quem pede pode ver; veterinário filtra
// também pelo próprio id.
async function listarAlertas(pool, {
    destinatarios,
    veterinarioId = null,
    somenteNaoLidas = false
}) {
    const resultado = await pool.query(
        `SELECT id, tipo, titulo, mensagem, destinatario_tipo,
                veterinario_id, appointment_id, pet_id, lida,
                lida_em, created_at
         FROM alertas_internos
         WHERE destinatario_tipo = ANY($1)
           AND ($2::bigint IS NULL OR veterinario_id = $2)
           AND ($3::boolean = FALSE OR lida = FALSE)
         ORDER BY created_at DESC, id DESC
         LIMIT 100`,
        [destinatarios, veterinarioId, somenteNaoLidas]
    );
    return resultado.rows.map(serializarAlerta);
}

// Marca como lida só se o alerta é visível para quem pede;
// devolve o alerta ou null (404 na rota, sem vazar existência).
async function marcarAlertaLida(pool, {
    id,
    destinatarios,
    veterinarioId = null,
    lidaPor
}) {
    const resultado = await pool.query(
        `UPDATE alertas_internos
         SET lida = TRUE, lida_por = $4, lida_em = NOW()
         WHERE id = $1
           AND destinatario_tipo = ANY($2)
           AND ($3::bigint IS NULL OR veterinario_id = $3)
         RETURNING id, tipo, titulo, mensagem, destinatario_tipo,
                   veterinario_id, appointment_id, pet_id, lida,
                   lida_em, created_at`,
        [id, destinatarios, veterinarioId, lidaPor]
    );
    return resultado.rows.length
        ? serializarAlerta(resultado.rows[0])
        : null;
}

module.exports = {
    criarAlertaInterno,
    listarAlertas,
    marcarAlertaLida,
    serializarAlerta
};
