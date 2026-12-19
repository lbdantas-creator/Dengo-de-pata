// Trilha de auditoria das ações da equipe (migração 015).
//
// Quem confirmou/cancelou um pedido ou agendamento, quem alterou
// preço, produto, serviço, funcionário, veterinário, área e
// configuração da loja: cada ação grava uma linha em audit_log com o
// ator (conta + papel), a ação, a entidade e detalhes mínimos —
// status de/para, campos alterados e valores em centavos. Detalhes
// nunca levam dado pessoal (nome, e-mail, WhatsApp, CPF, endereço):
// a trilha é para responder "quem fez o quê", não para virar uma
// segunda cópia da base de clientes.
//
// Gravar é "melhor esforço": se a tabela ainda não existir (código
// publicado antes da migração 015) ou a gravação falhar, a ação
// principal continua valendo e o erro vai para o log. Dentro de uma
// transação aberta, o savepoint isola a falha para não envenenar a
// transação inteira (mesmo padrão das notificações).

async function inserirAuditoria(executor, registro) {
    const ator = registro.ator || {};
    await executor.query(
        `INSERT INTO audit_log
            (actor_customer_id, actor_role, acao, entidade,
             entidade_id, detalhes)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
        [
            ator.id ?? null,
            ator.role ?? null,
            registro.acao,
            registro.entidade,
            registro.entidadeId ?? null,
            JSON.stringify(registro.detalhes || {})
        ]
    );
}

// Fora de transação (executor é o pool ou um client ocioso).
async function registrarAuditoria(executor, registro) {
    try {
        await inserirAuditoria(executor, registro);
    } catch (erro) {
        console.error(
            'Não foi possível gravar a trilha de auditoria:',
            erro.message
        );
    }
}

// Dentro de uma transação aberta no client.
async function registrarAuditoriaNaTransacao(client, registro) {
    try {
        await client.query('SAVEPOINT trilha_auditoria');
        try {
            await inserirAuditoria(client, registro);
            await client.query('RELEASE SAVEPOINT trilha_auditoria');
        } catch (erro) {
            await client.query(
                'ROLLBACK TO SAVEPOINT trilha_auditoria'
            );
            await client.query('RELEASE SAVEPOINT trilha_auditoria');
            throw erro;
        }
    } catch (erro) {
        console.error(
            'Não foi possível gravar a trilha de auditoria:',
            erro.message
        );
    }
}

// ---------- descrição humana (Central) ----------
// A lista de auditoria devolve também descricao_humana e
// detalhe_humano: texto pronto para a tela, sem JSON cru e sem
// dado pessoal. Só chaves conhecidas de `detalhes` viram texto
// (campos alterados, status de/para, valores em centavos, tipo/
// tamanho de arquivo); qualquer outra chave é ignorada aqui, para
// um detalhe novo nunca vazar valor cru na tela. Os campos antigos
// (acao/entidade/detalhes) continuam na resposta.

const DESCRICOES_AUDITORIA = {
    funcionario_criado: 'Funcionário cadastrado',
    funcionario_editado: 'Funcionário atualizado',
    funcionario_ativado: 'Funcionário ativado',
    funcionario_desativado: 'Funcionário desativado',
    funcionario_excluido: 'Funcionário excluído',
    veterinario_criado: 'Veterinário cadastrado',
    veterinario_editado: 'Veterinário atualizado',
    veterinario_desativado: 'Veterinário desativado',
    veterinario_perfil_editado: 'Perfil do veterinário atualizado',
    veterinario_acesso_criado: 'Acesso do veterinário criado',
    veterinario_acesso_reativado: 'Acesso do veterinário reativado',
    veterinario_acesso_desativado: 'Acesso do veterinário desativado',
    veterinario_acesso_senha_redefinida:
        'Senha do veterinário redefinida',
    servico_criado: 'Serviço cadastrado',
    servico_editado: 'Serviço atualizado',
    servico_desativado: 'Serviço desativado',
    servico_reativado: 'Serviço reativado',
    servico_excluido: 'Serviço excluído',
    produto_criado: 'Produto cadastrado',
    produto_editado: 'Produto atualizado',
    agendamento_status: 'Status do agendamento alterado',
    pedido_status: 'Status do pedido alterado',
    link_teleconsulta_editado: 'Link da teleconsulta atualizado',
    nome_atualizado: 'Nome atualizado pelo próprio cliente',
    cliente_nome_corrigido: 'Nome do cliente corrigido',
    conta_anonimizada: 'Conta anonimizada',
    configuracao_loja_alterada: 'Configuração da loja alterada',
    identidade_loja_alterada: 'Identidade da loja alterada',
    frete_nacional_config_alterada:
        'Configuração do frete nacional alterada',
    area_entrega_criada: 'Área de entrega criada',
    area_entrega_editada: 'Área de entrega atualizada',
    area_entrega_apagada: 'Área de entrega apagada',
    prontuario_criado: 'Prontuário criado',
    prontuario_editado: 'Prontuário atualizado',
    receita_criada: 'Receita criada',
    receita_editada: 'Receita atualizada',
    receita_arquivo_criado: 'Receita em arquivo enviada',
    arquivo_clinico_criado: 'Arquivo clínico enviado'
};

const ROTULOS_CAMPO_AUDITORIA = {
    nome: 'nome',
    sobrenome: 'sobrenome',
    email: 'e-mail',
    whatsapp: 'WhatsApp',
    cpf: 'CPF',
    senha: 'senha',
    password: 'senha',
    ativo: 'situação de acesso',
    cargo: 'cargo',
    foto_url: 'foto',
    imagem_url: 'foto',
    data_nascimento: 'data de nascimento',
    data_inicio: 'data de início',
    endereco: 'endereço',
    cep: 'CEP',
    rua: 'rua',
    numero: 'número',
    complemento: 'complemento',
    bairro: 'bairro',
    cidade: 'cidade',
    uf: 'UF',
    contato_emergencia_nome: 'contato de emergência',
    contato_emergencia_whatsapp: 'WhatsApp de emergência',
    observacoes_internas: 'observações internas',
    especialidade: 'especialidade',
    valor_consulta_centavos: 'valor da consulta',
    modalidade: 'modalidade',
    horarios: 'horários',
    crmv: 'CRMV',
    link_teleconsulta_padrao: 'link de teleconsulta',
    assinatura_url: 'assinatura',
    ordem: 'ordem de exibição',
    descricao: 'descrição',
    preco_centavos: 'preço',
    preco_pequeno_centavos: 'preço (porte pequeno)',
    preco_medio_centavos: 'preço (porte médio)',
    preco_grande_centavos: 'preço (porte grande)',
    duracao_minutos: 'duração',
    cobranca: 'forma de cobrança',
    estoque: 'estoque',
    disponivel: 'disponibilidade',
    publicado: 'publicação',
    peso_kg: 'peso',
    motivo: 'motivo',
    observacoes_exame: 'observações do exame',
    diagnostico: 'diagnóstico',
    conduta: 'conduta',
    retorno_recomendado: 'retorno recomendado',
    observacao_interna: 'observação interna',
    orientacoes_gerais: 'orientações gerais',
    itens: 'itens',
    nome_loja: 'nome da loja',
    logo_url: 'logo',
    whatsapp_loja: 'WhatsApp da loja'
};

const ROTULOS_STATUS_AUDITORIA = {
    aguardando_confirmacao: 'aguardando confirmação',
    confirmado: 'confirmado',
    concluido: 'concluído',
    cancelado: 'cancelado',
    recusado: 'recusado',
    em_preparo: 'em preparo',
    pronto_retirada: 'pronto para retirada',
    saiu_entrega: 'saiu para entrega',
    entregue: 'entregue'
};

function rotuloCampoAuditoria(campo) {
    return ROTULOS_CAMPO_AUDITORIA[campo] ||
        String(campo).replace(/_/g, ' ');
}

function formatarCentavosAuditoria(valor) {
    if (!Number.isFinite(Number(valor))) {
        return null;
    }
    return (Number(valor) / 100).toLocaleString('pt-BR', {
        style: 'currency',
        currency: 'BRL'
    });
}

function descricaoHumanaAuditoria(registro) {
    const acao = registro && registro.acao;
    if (DESCRICOES_AUDITORIA[acao]) {
        return DESCRICOES_AUDITORIA[acao];
    }
    if (typeof acao !== 'string' || !acao) {
        return 'Ação registrada';
    }
    const texto = acao.replace(/_/g, ' ');
    return texto.charAt(0).toUpperCase() + texto.slice(1);
}

// Texto do detalhe, só a partir de chaves conhecidas e seguras.
function detalheHumanoAuditoria(registro) {
    const detalhes = registro && registro.detalhes &&
        typeof registro.detalhes === 'object' &&
        !Array.isArray(registro.detalhes)
        ? registro.detalhes
        : {};
    const acao = registro ? registro.acao : null;
    const entidade = registro ? registro.entidade : null;
    const partes = [];

    // Ativar/desativar: a ação e/ou ativo true/false.
    const desativado = detalhes.ativo === false ||
        (typeof acao === 'string' && acao.endsWith('_desativado'));
    const ativado = detalhes.ativo === true ||
        (typeof acao === 'string' &&
            (acao.endsWith('_ativado') ||
                acao.endsWith('_reativado')));
    if (desativado || ativado) {
        const alvo = entidade === 'servico'
            ? 'Serviço'
            : 'Acesso';
        partes.push(
            `${alvo} ${desativado ? 'desativado' : 'ativado'}`
        );
    }

    if (detalhes.de !== undefined || detalhes.para !== undefined) {
        const de = ROTULOS_STATUS_AUDITORIA[detalhes.de] ||
            (typeof detalhes.de === 'string'
                ? detalhes.de.replace(/_/g, ' ')
                : null);
        const para = ROTULOS_STATUS_AUDITORIA[detalhes.para] ||
            (typeof detalhes.para === 'string'
                ? detalhes.para.replace(/_/g, ' ')
                : null);
        if (de && para) {
            partes.push(`De ${de} para ${para}`);
        } else if (para) {
            partes.push(`Novo status: ${para}`);
        }
    }

    if (Array.isArray(detalhes.campos) &&
        detalhes.campos.length > 0) {
        const campos = detalhes.campos
            .filter(campo => typeof campo === 'string')
            // "ativo" já virou "Acesso desativado/ativado" acima.
            .filter(campo => !(campo === 'ativo' &&
                (desativado || ativado)))
            .map(rotuloCampoAuditoria);
        if (campos.length > 0) {
            partes.push(`Campos alterados: ${campos.join(', ')}`);
        }
    }

    for (const campo of [
        'valor_consulta_centavos',
        'preco_centavos',
        'preco_pequeno_centavos',
        'preco_medio_centavos',
        'preco_grande_centavos',
        'frete_base_centavos',
        'frete_por_km_centavos'
    ]) {
        if (detalhes[campo] !== undefined) {
            const valor = formatarCentavosAuditoria(detalhes[campo]);
            if (valor) {
                partes.push(
                    `${rotuloCampoAuditoria(campo)}: ${valor}`
                );
            }
        }
    }

    if (typeof detalhes.definido === 'boolean') {
        partes.push(detalhes.definido
            ? 'Link definido'
            : 'Link removido');
    }

    if (Number.isInteger(detalhes.itens)) {
        partes.push(detalhes.itens === 1
            ? '1 item na receita'
            : `${detalhes.itens} itens na receita`);
    }

    if (typeof detalhes.mime_type === 'string') {
        const tipos = {
            'application/pdf': 'PDF',
            'image/jpeg': 'imagem JPEG',
            'image/png': 'imagem PNG',
            'image/webp': 'imagem WebP'
        };
        let texto = tipos[detalhes.mime_type] || 'arquivo';
        if (Number.isFinite(Number(detalhes.tamanho_bytes)) &&
            Number(detalhes.tamanho_bytes) > 0) {
            const kb = Math.max(
                1, Math.round(Number(detalhes.tamanho_bytes) / 1024)
            );
            texto += ` de ${kb} KB`;
        }
        if (detalhes.categoria === 'receita') {
            texto = `Receita em ${texto}`;
        }
        partes.push(texto);
    }

    if (Number.isInteger(detalhes.agendamentos_futuros) &&
        detalhes.agendamentos_futuros > 0) {
        partes.push(
            `${detalhes.agendamentos_futuros} agendamento(s) ` +
            'futuro(s) mantido(s)'
        );
    }

    if (Number.isInteger(detalhes.versao)) {
        partes.push(`Versão ${detalhes.versao}`);
    }

    return partes.length > 0
        ? partes.join('. ') + '.'
        : descricaoHumanaAuditoria(registro) + '.';
}

function descreverAuditoria(registro) {
    return {
        descricao_humana: descricaoHumanaAuditoria(registro),
        detalhe_humano: detalheHumanoAuditoria(registro)
    };
}

module.exports = {
    registrarAuditoria,
    registrarAuditoriaNaTransacao,
    descreverAuditoria,
    descricaoHumanaAuditoria,
    detalheHumanoAuditoria
};
