// ==========================================================
// DENGO DE PATA — CENTRAL DO LOJISTA (DONO E FUNCIONÁRIO)
//
// Mesmo desenho para os dois papéis, conforme o protótipo
// aprovado pela Ellen, com a identidade visual do index.
// A página informa o papel esperado em <body data-area="...">
// e o menu mostra só o que esse papel pode usar. Seções sem
// backend ainda (planos do Clube e configurações) são
// apenas visuais, com
// estado vazio honesto: nenhum dado fictício é exibido.
//
// IMPORTANTE: esconder tela não é segurança. Quem protege
// de verdade é o backend, validando o papel em cada rota.
// Aqui só evitamos mostrar uma área para o papel errado.
//
// Contratos esperados da fase 2 do backend:
//   GET    /api/auth/me
//   POST   /api/auth/logout
//   GET    /api/admin/agendamentos?status=&data=
//   PATCH  /api/admin/agendamentos/:id/status
//   GET    /api/produtos
//   POST   /api/produtos            (funcionário sem preço)
//   PATCH  /api/produtos/:id        (preço/publicado: dono)
//   Produto: { id, nome, marca, categoria, para,
//     tamanho_volume, descricao, preco_centavos, imagem_url,
//     disponivel, estoque, publicado }
//   GET    /api/admin/equipe        (dono; lista completa)
//   POST   /api/admin/equipe        (dono; cria funcionário)
//   PATCH  /api/admin/equipe/:id    (dono; edita cadastro)
//   PATCH  /api/admin/equipe/:id/status { ativo } (dono)
//   DELETE /api/admin/equipe/:id    (dono; exclui de vez)
//   GET    /api/loja/identidade     -> { nome, whatsapp,
//                                      logo_url }
//   PUT    /api/admin/loja/identidade { nome, whatsapp,
//                                      logo_url } (dono)
//   PATCH  /api/admin/servicos/:id/status { ativo } (dono)
//        -> serviço + agendamentos_futuros
//   DELETE /api/admin/servicos/:id  (dono; 409 com
//        { erro, agendamentos_futuros } se houver futuros)
//   Nome do cliente: só o próprio cliente altera, no
//   Perfil do Clube (PATCH /api/perfil/nome). Na Central,
//   Clientes e Clube é só visualização, sem edição de nome.
//   GET    /api/admin/resumo        (dono)
//   GET    /api/admin/pedidos?status=
//   PATCH  /api/admin/pedidos/:id/status { status }
//   POST   /api/entregas/cotar      { cep }
//     -> { atende, frete_centavos, prazo_min, distancia_km,
//          frete: { base_centavos, por_km_centavos,
//                   distancia_km, valor_distancia_centavos },
//          origem } ou { atende: false, mensagem }
//   GET    /api/admin/entregas/config (equipe)
//     -> { retirada, whatsapp_loja, frete: { base_centavos,
//          por_km_centavos, loja_latitude, loja_longitude } }
//   PATCH  /api/admin/entregas/config (só dono, parcial)
//     { ativa, orientacao, whatsapp_loja,
//       frete_base_centavos, frete_por_km_centavos,
//       loja_latitude, loja_longitude }
//   Frete por quilômetro: base + por km de rota a partir
//   do Shopping Barra, atendimento somente em Salvador.
//   GET    /api/admin/servicos      (dono + funcionário)
//   POST   /api/admin/servicos      (só dono; funcionário 403)
//   PATCH  /api/admin/servicos/:id  (só dono; funcionário 403)
//   Serviço: { id, nome, descricao, preco_pequeno_centavos,
//     preco_medio_centavos, preco_grande_centavos,
//     preco_fixo_centavos, a_partir_de, cobrado_por
//     ('atendimento'|'diaria'|'sessao'), especie
//     ('caes'|'gatos'|'caes_e_gatos'), duracao_min, ativo,
//     ordem, imagem_url }  (preço de porte null = não atende
//     o porte; imagem_url null, URL https ou data URL
//     jpeg/png/webp de até ~400 mil caracteres)
//   GET    /api/admin/veterinarios  (dono + funcionário)
//   POST   /api/admin/veterinarios  (só dono; funcionário 403)
//   PATCH  /api/admin/veterinarios/:id (só dono; funcionário 403)
//   DELETE /api/admin/veterinarios/:id (só dono; desativa)
//   Veterinário: { id, nome, especialidade,
//     valor_consulta_centavos, ativo, ordem,
//     modalidade ('presencial'|'teleconsulta'|'ambos'),
//     horarios ({ '1': [8, 9], ... } 1=segunda..6=sábado,
//     inícios 8–17; {} = padrão seg–sáb 08h–17h) }
//   Listas paginadas (pacote de segurança), contrato exato:
//   GET /api/admin/clientes|pedidos|agendamentos|pets|
//       funcionarios|auditoria
//       ?pagina=&por_pagina=&de=&ate= (+ filtros antigos
//       e busca em pedidos/clientes; na agenda, data OU
//       de/ate). Datas AAAA-MM-DD inclusivas em
//       America/Bahia, período de no máximo 366 dias.
//       -> { <chave antiga da lista>: [...],
//            paginacao: { pagina, por_pagina, total,
//            total_paginas } }
//   Sem "paginacao" na resposta (API antiga), o período e a
//   paginação são aplicados no navegador como fallback.
//   Auditoria é só do dono e a lista vem em registros[]:
//   { ator_nome, ator_papel, acao, entidade, entidade_id,
//     detalhes, created_at } e, quando a API fornecer,
//   descricao_humana/detalhe_humano. A tela mostra tudo
//   humanizado, nunca JSON cru nem dado pessoal.
//   Agendamento pode trazer veterinario_id, veterinario_nome,
//   valor_consulta_centavos e modalidade_consulta
//   ('presencial'|'teleconsulta').
// ==========================================================

(function () {
    'use strict';

    // Endereço da API, no mesmo padrão do restante do site.
    // Mesma origem em produção (proxy /api do vercel.json)
    // para o cookie de sessão não ser de terceiros; no
    // GitHub Pages, sem proxy, vai direto ao Render.
    const API_BASE_URL =
        window.location.hostname === 'localhost' ||
        window.location.hostname === '127.0.0.1'
            ? 'http://localhost:3000'
            : window.location.hostname.endsWith('.github.io')
                ? 'https://landing-pet.onrender.com'
                : '';

    const areaEsperada = document.body.dataset.area; // 'dono' ou 'funcionario'
    let usuario = null;
    let produtosCache = [];
    let clientesCache = [];
    let clientesPaginadosServidor = false;
    let totalClientesServidor = null;
    let produtosCarregados = false;

    const elementoMensagem = document.getElementById('mensagem');

    // ---------- Utilidades ----------

    /* Mensagem global da Central: temporária e vinculada à
       ação/aba. Some sozinha em poucos segundos, fecha no
       botão e é limpa ao trocar de aba (irParaSecao), para
       um "Funcionário atualizado." não seguir a proprietária
       pelas outras abas. Erros de validação de formulário
       ficam no retorno do próprio formulário (não aqui),
       então continuam visíveis enquanto ela corrige na
       mesma aba. Timer único e cancelável: mensagem nova
       cancela o anterior, sem vazar entre abas. */
    let temporizadorMensagem = null;

    function limparMensagem() {
        if (temporizadorMensagem !== null) {
            window.clearTimeout(temporizadorMensagem);
            temporizadorMensagem = null;
        }
        if (elementoMensagem) {
            elementoMensagem.hidden = true;
            elementoMensagem.replaceChildren();
        }
    }

    function mostrarMensagem(texto, tipo) {
        if (!elementoMensagem) return;
        if (temporizadorMensagem !== null) {
            window.clearTimeout(temporizadorMensagem);
            temporizadorMensagem = null;
        }
        if (!texto) {
            limparMensagem();
            return;
        }
        const rotulo = criarElemento('span', 'mensagem-texto', texto);
        const fechar = criarElemento('button', 'mensagem-fechar');
        fechar.type = 'button';
        fechar.setAttribute('aria-label', 'Fechar aviso');
        fechar.innerHTML = '<svg class="icone-svg" viewBox="0 0 24 24" ' +
            'fill="none" stroke="currentColor" stroke-width="2" ' +
            'stroke-linecap="round" aria-hidden="true" ' +
            'focusable="false"><path d="M6 6l12 12"/>' +
            '<path d="M18 6L6 18"/></svg>';
        fechar.addEventListener('click', limparMensagem);
        elementoMensagem.replaceChildren(rotulo, fechar);
        elementoMensagem.className =
            'mensagem' + (tipo ? ' ' + tipo : '');
        elementoMensagem.hidden = false;
        temporizadorMensagem = window.setTimeout(limparMensagem, 5500);
    }

    // Chama a API sempre com o cookie de sessão e devolve o JSON.
    // Em erro, lança Error com a mensagem vinda da API, se houver.
    async function chamarApi(caminho, opcoes) {
        const resposta = await fetch(API_BASE_URL + caminho, {
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            ...opcoes
        });

        let resultado = null;
        try {
            resultado = await resposta.json();
        } catch (erro) {
            resultado = null;
        }

        if (!resposta.ok) {
            const mensagem =
                (resultado &&
                    (resultado.mensagem || resultado.erro)) ||
                'Não foi possível concluir a operação. Tente novamente.';
            const falha = new Error(mensagem);
            falha.status = resposta.status;
            // Corpo completo do erro (ex.: 409 com
            // agendamentos_futuros) para a tela orientar.
            falha.dados = resultado || {};
            throw falha;
        }

        return resultado || {};
    }

    // Cria elemento já com texto seguro (sem innerHTML com dado da API).

    // Nome de pessoa para exibição: primeira letra maiúscula em
    // cada parte ("ellen dantas" -> "Ellen Dantas"), preposições
    // minúsculas no meio. Só exibição; o dado guardado não muda.
    function nomeExibicao(nome) {
        const minusculas = ['de', 'da', 'do', 'das', 'dos', 'e'];
        return String(nome || '').trim().split(/\s+/).filter(Boolean)
            .map((parte, indice) => {
                const baixa = parte.toLocaleLowerCase('pt-BR');
                if (indice > 0 && minusculas.includes(baixa)) return baixa;
                return baixa.charAt(0).toLocaleUpperCase('pt-BR') +
                    baixa.slice(1);
            }).join(' ');
    }

    function criarElemento(tag, classe, texto) {
        const elemento = document.createElement(tag);
        if (classe) elemento.className = classe;
        if (texto !== undefined && texto !== null) elemento.textContent = texto;
        return elemento;
    }


    /* ---------- Pessoas, máscaras e diálogo de confirmação ---------- */

    function somenteDigitosEquipe(valor) {
        return String(valor || '').replace(/\D/g, '');
    }

    // WhatsApp/telefone brasileiro para exibição.
    function formatarTelefoneEquipe(valor) {
        let digitos = somenteDigitosEquipe(valor);
        if (digitos.length >= 12 && digitos.startsWith('55')) {
            digitos = digitos.slice(2);
        }
        if (digitos.length === 11) {
            return '(' + digitos.slice(0, 2) + ') ' +
                digitos.slice(2, 7) + '-' + digitos.slice(7);
        }
        if (digitos.length === 10) {
            return '(' + digitos.slice(0, 2) + ') ' +
                digitos.slice(2, 6) + '-' + digitos.slice(6);
        }
        return valor ? String(valor) : '';
    }

    function mascaraTelefoneEquipe(valor) {
        const digitos = somenteDigitosEquipe(valor).slice(0, 11);
        if (digitos.length <= 2) return digitos;
        if (digitos.length <= 6) {
            return '(' + digitos.slice(0, 2) + ') ' + digitos.slice(2);
        }
        if (digitos.length <= 10) {
            return '(' + digitos.slice(0, 2) + ') ' +
                digitos.slice(2, 6) + '-' + digitos.slice(6);
        }
        return '(' + digitos.slice(0, 2) + ') ' +
            digitos.slice(2, 7) + '-' + digitos.slice(7);
    }

    function mascaraCpfEquipe(valor) {
        const digitos = somenteDigitosEquipe(valor).slice(0, 11);
        return digitos
            .replace(/(\d{3})(\d)/, '$1.$2')
            .replace(/(\d{3})(\d)/, '$1.$2')
            .replace(/(\d{3})(\d{1,2})$/, '$1-$2');
    }

    function mascaraCepEquipe(valor) {
        const digitos = somenteDigitosEquipe(valor).slice(0, 8);
        return digitos.length > 5
            ? digitos.slice(0, 5) + '-' + digitos.slice(5)
            : digitos;
    }

    // Dígitos verificadores do CPF (validação de digitação;
    // quem decide de verdade é o backend).
    function cpfValidoEquipe(valor) {
        const digitos = somenteDigitosEquipe(valor);
        if (digitos.length !== 11 || /^(\d)\1{10}$/.test(digitos)) {
            return false;
        }
        for (const tamanho of [9, 10]) {
            let soma = 0;
            for (let i = 0; i < tamanho; i++) {
                soma += Number(digitos[i]) * (tamanho + 1 - i);
            }
            const resto = (soma * 10) % 11;
            if ((resto === 10 ? 0 : resto) !==
                Number(digitos[tamanho])) return false;
        }
        return true;
    }

    function iniciaisPessoaEquipe(nome) {
        const partes = String(nome || '').trim().split(/\s+/)
            .filter(Boolean);
        if (!partes.length) return '?';
        const primeira = partes[0].charAt(0);
        const ultima = partes.length > 1
            ? partes[partes.length - 1].charAt(0) : '';
        return (primeira + ultima).toLocaleUpperCase('pt-BR');
    }

    // Foto válida (https ou data URL) ou iniciais desenhadas.
    function avatarPessoaEquipe(nome, fotoUrl) {
        const caixa = criarElemento('span', 'avatar-pessoa');
        const foto = imagemServicoValida(fotoUrl);
        if (foto) {
            const imagem = document.createElement('img');
            imagem.src = foto;
            imagem.alt = 'Foto de ' + (nomeExibicao(nome) || 'pessoa');
            imagem.loading = 'lazy';
            caixa.appendChild(imagem);
        } else {
            caixa.textContent = iniciaisPessoaEquipe(nome);
            caixa.setAttribute('aria-hidden', 'true');
        }
        return caixa;
    }

    /* Diálogo próprio de confirmação (nada de popup nativo
       nas ações novas): título, parágrafos em textContent e
       botão final claro. Resolve true só no clique final;
       Esc, clique fora ou Cancelar resolvem false. */
    function confirmarDialogoEquipe(opcoes) {
        return new Promise(resolve => {
            const dialogo = criarElemento(
                'dialog', 'dialogo-confirmacao');
            dialogo.setAttribute('aria-labelledby',
                'dialogo-confirmacao-titulo');
            const titulo = criarElemento('h3', null, opcoes.titulo);
            titulo.id = 'dialogo-confirmacao-titulo';
            dialogo.appendChild(titulo);
            (opcoes.paragrafos || []).forEach(texto => {
                dialogo.appendChild(criarElemento('p', null, texto));
            });
            const acoes = criarElemento('div', 'dialogo-acoes');
            const cancelar = criarElemento(
                'button', 'botao secundario', 'Cancelar');
            cancelar.type = 'button';
            const confirmar = criarElemento('button',
                'botao' + (opcoes.perigo ? ' perigo-solido' : ''),
                opcoes.rotuloConfirmar || 'Confirmar');
            confirmar.type = 'button';
            acoes.append(cancelar, confirmar);
            dialogo.appendChild(acoes);
            document.body.appendChild(dialogo);

            let resolvido = false;
            function fechar(valor) {
                if (resolvido) return;
                resolvido = true;
                if (dialogo.open) dialogo.close();
                dialogo.remove();
                resolve(valor);
            }
            cancelar.addEventListener('click', () => fechar(false));
            confirmar.addEventListener('click', () => fechar(true));
            dialogo.addEventListener('cancel', evento => {
                evento.preventDefault();
                fechar(false);
            });
            dialogo.addEventListener('click', evento => {
                if (evento.target === dialogo) fechar(false);
            });
            if (typeof dialogo.showModal === 'function') {
                dialogo.showModal();
            } else {
                dialogo.setAttribute('open', '');
            }
            cancelar.focus();
        });
    }

    function estadoVazio(container, texto) {
        container.replaceChildren(criarElemento('p', 'estado', texto));
    }

    /* ---------- Paginação e período (pacote de segurança) ----------
       Contrato exato: as listas aceitam
       ?pagina=1&por_pagina=20&de=AAAA-MM-DD&ate=AAAA-MM-DD
       (datas inclusivas em America/Bahia, no máximo 366
       dias; na agenda, data OU de/ate) e devolvem a chave
       antiga da lista mais
       paginacao { pagina, por_pagina, total, total_paginas }.
       Fallback compatível: se a API antiga devolver a lista
       inteira sem "paginacao", filtramos o período e
       paginamos aqui no navegador, sem inventar totais do
       servidor. Ver docs/seguranca-frontend-ci.md. */
    const POR_PAGINA_CENTRAL = 20;
    const paginacaoCentral = {
        agendamentos: { pagina: 1, total: null, totalPaginas: null },
        pedidos: { pagina: 1, total: null, totalPaginas: null },
        clientes: { pagina: 1, total: null, totalPaginas: null },
        auditoria: { pagina: 1, total: null, totalPaginas: null }
    };

    function periodoDosCampos(idInicio, idFim) {
        const inicio = document.getElementById(idInicio);
        const fim = document.getElementById(idFim);
        return {
            inicio: inicio && inicio.value ? inicio.value : '',
            fim: fim && fim.value ? fim.value : ''
        };
    }

    function periodoValido(periodo) {
        if (!periodo.inicio || !periodo.fim) return true;
        if (periodo.inicio > periodo.fim) return false;
        // Contrato: período de no máximo 366 dias.
        const dias = (Date.parse(periodo.fim + 'T00:00:00Z') -
            Date.parse(periodo.inicio + 'T00:00:00Z')) / 86400000;
        return dias <= 366;
    }

    const MENSAGEM_PERIODO_INVALIDO =
        'Período inválido: confira as datas (a inicial não ' +
        'pode ser depois da final e o período é de no ' +
        'máximo 366 dias).';

    function parametrosPaginados(chave, periodo) {
        const parametros = new URLSearchParams();
        parametros.set('pagina', String(paginacaoCentral[chave].pagina));
        parametros.set('por_pagina', String(POR_PAGINA_CENTRAL));
        if (periodo.inicio) parametros.set('de', periodo.inicio);
        if (periodo.fim) parametros.set('ate', periodo.fim);
        return parametros;
    }

    // Data (AAAA-MM-DD local) de um registro, para o filtro
    // de período do fallback sem paginação no servidor.
    function dataDoRegistro(valor) {
        if (!valor) return '';
        const texto = String(valor);
        if (/^\d{4}-\d{2}-\d{2}/.test(texto) &&
            !texto.includes('T')) {
            return texto.slice(0, 10);
        }
        const data = new Date(valor);
        if (Number.isNaN(data.getTime())) return texto.slice(0, 10);
        return data.getFullYear() + '-' +
            String(data.getMonth() + 1).padStart(2, '0') + '-' +
            String(data.getDate()).padStart(2, '0');
    }

    function dentroDoPeriodo(valor, periodo) {
        if (!periodo.inicio && !periodo.fim) return true;
        const dia = dataDoRegistro(valor);
        if (!dia) return false;
        if (periodo.inicio && dia < periodo.inicio) return false;
        if (periodo.fim && dia > periodo.fim) return false;
        return true;
    }

    /* Normaliza a resposta de uma lista paginada ou antiga.
       Devolve { itensDaPagina, total, totalPaginas } e já
       atualiza o estado; no fallback, "todos" é a lista
       completa já filtrada pelo período no navegador. */
    function normalizarListaPaginada(chave, resultado, nomeLista, todos) {
        const estado = paginacaoCentral[chave];
        const paginacao = resultado && resultado.paginacao;
        if (paginacao && typeof paginacao === 'object') {
            const total = Number(paginacao.total);
            const totalPaginas = Number(paginacao.total_paginas);
            estado.total = Number.isFinite(total) ? total : null;
            estado.totalPaginas = Number.isFinite(totalPaginas) &&
                totalPaginas > 0
                ? totalPaginas
                : (estado.total !== null
                    ? Math.max(1, Math.ceil(
                        estado.total / POR_PAGINA_CENTRAL))
                    : null);
            if (Number(paginacao.pagina) > 0) {
                estado.pagina = Number(paginacao.pagina);
            }
            return {
                itens: (resultado && resultado[nomeLista]) || [],
                servidor: true
            };
        }
        const lista = todos || (resultado && resultado[nomeLista]) || [];
        estado.total = lista.length;
        estado.totalPaginas = Math.max(
            1, Math.ceil(lista.length / POR_PAGINA_CENTRAL));
        if (estado.pagina > estado.totalPaginas) {
            estado.pagina = estado.totalPaginas;
        }
        const comeco = (estado.pagina - 1) * POR_PAGINA_CENTRAL;
        return {
            itens: lista.slice(comeco, comeco + POR_PAGINA_CENTRAL),
            servidor: false
        };
    }

    function renderizarPaginacao(idContainer, chave, aoMudarPagina) {
        const container = document.getElementById(idContainer);
        if (!container) return;
        const estado = paginacaoCentral[chave];
        container.replaceChildren();
        if (!estado.totalPaginas || estado.totalPaginas <= 1) {
            if (estado.total !== null && estado.total > 0) {
                container.appendChild(criarElemento(
                    'span', 'pagina-info',
                    estado.total === 1
                        ? '1 registro'
                        : estado.total + ' registros'));
            }
            return;
        }
        const anterior = criarElemento(
            'button', 'botao secundario', 'Anterior');
        anterior.type = 'button';
        anterior.disabled = estado.pagina <= 1;
        anterior.addEventListener('click', () => {
            if (estado.pagina > 1) {
                estado.pagina -= 1;
                aoMudarPagina();
            }
        });
        const proxima = criarElemento(
            'button', 'botao secundario', 'Próxima');
        proxima.type = 'button';
        proxima.disabled = estado.pagina >= estado.totalPaginas;
        proxima.addEventListener('click', () => {
            if (estado.pagina < estado.totalPaginas) {
                estado.pagina += 1;
                aoMudarPagina();
            }
        });
        container.append(
            anterior,
            criarElemento('span', 'pagina-info',
                'Página ' + estado.pagina + ' de ' +
                estado.totalPaginas +
                (estado.total !== null
                    ? ' · ' + estado.total + ' registros' : '')),
            proxima);
    }

    const ROTULOS_STATUS = {
        aguardando_confirmacao: 'Aguardando confirmação',
        confirmado: 'Confirmado',
        concluido: 'Concluído',
        cancelado: 'Cancelado'
    };

    function formatarDataHora(valor) {
        const data = new Date(valor);
        if (Number.isNaN(data.getTime())) return String(valor || '');
        return data.toLocaleString('pt-BR', {
            weekday: 'short', day: '2-digit', month: '2-digit',
            year: 'numeric', hour: '2-digit', minute: '2-digit'
        });
    }

    function formatarPreco(centavos) {
        if (centavos === null || centavos === undefined) return 'Aguardando preço do proprietário';
        return (centavos / 100).toLocaleString('pt-BR', {
            style: 'currency', currency: 'BRL'
        });
    }

    // Só aceita imagem http(s) ou caminho relativo simples do próprio site.
    function imagemSegura(url) {
        if (!url || typeof url !== 'string') return null;
        if (/^(img\/|\.\.\/img\/|\/)/.test(url)) return url;
        try {
            const analisada = new URL(url);
            return (analisada.protocol === 'https:' || analisada.protocol === 'http:')
                ? url
                : null;
        } catch (erro) {
            return null;
        }
    }

    function atualizarSaudacao(nome) {
        const elemento = document.getElementById('saudacao');
        if (!elemento) return;
        const hora = new Date().getHours();
        const periodo = hora < 12 ? 'Bom dia' : (hora < 18 ? 'Boa tarde' : 'Boa noite');
        const primeiroNome = nome ? String(nome).trim().split(/\s+/)[0] : '';
        elemento.textContent = periodo + ', ' + (primeiroNome || 'equipe Dengo') + '!';
    }

    // Rótulos de perfil exibidos na Central (selo bem visível).
    const ROTULOS_PERFIL = {
        dono: 'Proprietário',
        funcionario: 'Funcionário',
        veterinario: 'Veterinário',
        cliente: 'Cliente'
    };

    // ---------- Acesso ----------

    function paginaDaArea(papel) {
        if (papel === 'dono') return '../dono/dono.html';
        if (papel === 'funcionario') return '../funcionario/funcionario.html';
        if (papel === 'veterinario') return '../veterinario/veterinario.html';
        return '../clube-dengo/clube-dengo.html';
    }

    async function verificarAcesso() {
        let resultado;
        try {
            resultado = await chamarApi('/api/auth/me', { method: 'GET' });
        } catch (erro) {
            if (erro.status === 401) {
                // Volta para a página inicial avisando o motivo,
                // em vez de simplesmente 'cair' nela sem sessão.
                window.location.href =
                    '../index.html?sessao=nao-reconhecida';
                return false;
            }
            mostrarMensagem(
                'Não foi possível verificar sua conta agora. ' +
                'Se o backend da fase 2 ainda não estiver no ar, tente novamente depois.',
                'erro'
            );
            return false;
        }

        usuario = resultado.cliente || {};
        // Backend antigo, sem papel: trata como cliente, sem acesso aqui.
        const papel = usuario.role || 'cliente';

        // Nome e e-mail reais da sessão; sem nome na API, o
        // e-mail real identifica a conta (nada de nome fictício).
        const nomeReal = nomeExibicao(usuario.full_name || usuario.nome || '');
        document.getElementById('nome-usuario').textContent =
            nomeReal || usuario.email || '';
        const emailUsuario = document.getElementById('email-usuario');
        if (emailUsuario) {
            emailUsuario.textContent =
                nomeReal && usuario.email ? usuario.email : '';
        }
        atualizarSaudacao(nomeReal);

        // Selo de perfil: Proprietário x Funcionário, na sidebar
        // e no cabeçalho, a partir do papel real da sessão.
        const rotuloPerfil = ROTULOS_PERFIL[papel] || papel;
        ['papel-usuario', 'selo-perfil-topo'].forEach(id => {
            const elemento = document.getElementById(id);
            if (elemento) elemento.textContent = rotuloPerfil;
        });

        if (papel !== areaEsperada) {
            document.getElementById('acesso-negado').hidden = false;
            document.getElementById('acesso-negado-texto').textContent =
                'Sua conta é de ' + rotuloPerfil + ' e esta área é de ' +
                (ROTULOS_PERFIL[areaEsperada] || areaEsperada) + '.';
            document.getElementById('link-area-certa').href = paginaDaArea(papel);
            return false;
        }

        document.getElementById('conteudo').hidden = false;
        return true;
    }

    async function sair() {
        try {
            await chamarApi('/api/auth/logout', { method: 'POST' });
            window.location.href = '../index.html';
        } catch (erro) {
            mostrarMensagem(erro.message, 'erro');
        }
    }

    document.getElementById('botao-sair').addEventListener('click', sair);

    // Trocar de perfil não troca o papel da conta (quem manda é
    // o backend): encerra a sessão e volta para entrar de novo.
    const botaoTrocarPerfil = document.getElementById('botao-trocar-perfil');
    if (botaoTrocarPerfil) {
        botaoTrocarPerfil.addEventListener('click', async () => {
            if (window.confirm('Encerrar esta sessão para entrar com outra conta?')) {
                await sair();
            }
        });
    }

    // ---------- Navegação da sidebar ----------

    // Menu móvel (celular/tablet): o hambúrguer abre e fecha o
    // painel de seções; escolher uma seção ou apertar Esc fecha.
    // No desktop o botão nem aparece (CSS) e isto fica inerte.
    const barraLateral = document.querySelector('.sidebar');
    const botaoMenu = document.getElementById('botao-menu');

    function fecharMenuMovel(devolverFoco) {
        if (!barraLateral || !botaoMenu ||
            !barraLateral.classList.contains('menu-aberto')) return;
        barraLateral.classList.remove('menu-aberto');
        botaoMenu.setAttribute('aria-expanded', 'false');
        botaoMenu.setAttribute('aria-label',
            'Abrir menu da Central do lojista');
        if (devolverFoco) botaoMenu.focus();
    }

    if (barraLateral && botaoMenu) {
        botaoMenu.addEventListener('click', () => {
            const aberto = barraLateral.classList.toggle('menu-aberto');
            botaoMenu.setAttribute('aria-expanded', String(aberto));
            botaoMenu.setAttribute('aria-label', aberto
                ? 'Fechar menu da Central do lojista'
                : 'Abrir menu da Central do lojista');
        });

        document.addEventListener('keydown', evento => {
            if (evento.key === 'Escape') fecharMenuMovel(true);
        });

        // Voltou para o desktop: painel sempre visível, sem
        // estado "aberto" herdado do celular.
        const telaGrande = window.matchMedia('(min-width: 901px)');
        const aoMudarTela = evento => {
            if (evento.matches) fecharMenuMovel(false);
        };
        if (telaGrande.addEventListener) {
            telaGrande.addEventListener('change', aoMudarTela);
        } else if (telaGrande.addListener) {
            telaGrande.addListener(aoMudarTela);
        }
    }

    function irParaSecao(chave) {
        // Aviso de outra aba não acompanha a troca de aba.
        limparMensagem();
        fecharMenuMovel(false);
        document.querySelectorAll('[data-secao-alvo]').forEach(botao => {
            botao.setAttribute('aria-pressed',
                String(botao.dataset.secaoAlvo === chave));
        });
        document.querySelectorAll('[data-secao]').forEach(secao => {
            secao.hidden = secao.dataset.secao !== chave;
        });
        window.scrollTo({ top: 0 });
    }

    document.querySelectorAll('[data-secao-alvo]').forEach(botao => {
        botao.addEventListener('click', () => irParaSecao(botao.dataset.secaoAlvo));
    });

    // Atalhos dos cards da Visão geral (Ver pedidos, Gerenciar estoque).
    document.querySelectorAll('[data-ir-secao]').forEach(botao => {
        botao.addEventListener('click', () => irParaSecao(botao.dataset.irSecao));
    });


    // ---------- Avatar do pet (foto ou modelo por raça) ----------
    // Mesma lista de modelos do site: foto real tem prioridade;
    // sem foto, a ilustração do modelo; sem nenhum, a patinha.
    const MODELOS_PET_EQUIPE = {
        'cao-srd': ['SRD (viralata)', '#e8dcc3', '#b77d5b', 'caida'],
        'cao-poodle': ['Poodle', '#e3e8dd', '#f2ede2', 'longa'],
        'cao-shih-tzu': ['Shih Tzu', '#efe3d3', '#d9b98c', 'longa'],
        'cao-lhasa-apso': ['Lhasa Apso', '#e8dcc3', '#c8a165', 'longa'],
        'cao-yorkshire': ['Yorkshire', '#dfe6ea', '#8a6a4a', 'pontuda'],
        'cao-maltes': ['Maltês', '#eef0e6', '#faf7ef', 'longa'],
        'cao-spitz-alemao': ['Spitz Alemão', '#f3e2c7', '#e0a458', 'pontuda'],
        'cao-pinscher': ['Pinscher', '#e3d5c8', '#6b4a35', 'pontuda'],
        'cao-dachshund': ['Dachshund', '#e8dcc3', '#9a5b33', 'longa'],
        'cao-pug': ['Pug', '#efe6d8', '#d8bd93', 'curta'],
        'cao-bulldog-frances': ['Bulldog Francês', '#dfe6ea', '#a89a8c', 'pontuda'],
        'cao-golden-retriever': ['Golden Retriever', '#f3e2c7', '#dca95c', 'caida'],
        'cao-labrador': ['Labrador', '#e3e8dd', '#5d4a36', 'caida'],
        'cao-border-collie': ['Border Collie', '#dfe6ea', '#3c3a38', 'pontuda'],
        'cao-husky': ['Husky', '#dde7ee', '#7d8b96', 'pontuda'],
        'cao-pastor-alemao': ['Pastor Alemão', '#e8dcc3', '#8a5f38', 'pontuda'],
        'gato-srd': ['SRD', '#e8dcc3', '#c98d54', 'pontuda'],
        'gato-siames': ['Siamês', '#efe6d8', '#e6d7bd', 'pontuda'],
        'gato-persa': ['Persa', '#eef0e6', '#e8e2d4', 'curta'],
        'gato-maine-coon': ['Maine Coon', '#e3d5c8', '#8a6a4a', 'pontuda'],
        'gato-angora': ['Angorá', '#eef0e6', '#faf7ef', 'pontuda'],
        'gato-british-shorthair': ['British Shorthair', '#dde7ee', '#8d99a6', 'curta'],
        'gato-ragdoll': ['Ragdoll', '#efe3d3', '#d9c6a8', 'curta'],
        'gato-bengal': ['Bengal', '#f3e2c7', '#c98d54', 'pontuda']
    };

    function elementoSvgEquipe(tag, atributos) {
        const elemento = document.createElementNS(
            'http://www.w3.org/2000/svg', tag);
        Object.entries(atributos || {}).forEach(([nome, valor]) => {
            elemento.setAttribute(nome, valor);
        });
        return elemento;
    }

    function avatarDoPet(pet) {
        const caixa = criarElemento('span', 'avatar-pet');
        const foto = pet && pet.foto_url;
        if (typeof foto === 'string' &&
            /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/
                .test(foto)) {
            const imagem = document.createElement('img');
            imagem.src = foto;
            imagem.alt = 'Foto de ' + ((pet && pet.nome) || 'pet');
            caixa.appendChild(imagem);
            return caixa;
        }

        const modelo = pet && MODELOS_PET_EQUIPE[pet.avatar_modelo];
        const svg = elementoSvgEquipe('svg', {
            viewBox: '0 0 100 100', role: 'img',
            'aria-label': modelo
                ? 'Modelo ' + modelo[0] : 'Pet sem foto'
        });

        if (!modelo) {
            svg.appendChild(elementoSvgEquipe('rect', {
                width: 100, height: 100, fill: '#eeeade'
            }));
            const cor = '#465f4e';
            svg.append(
                elementoSvgEquipe('ellipse', {
                    cx: 50, cy: 64, rx: 17, ry: 13, fill: cor
                }),
                elementoSvgEquipe('circle', {
                    cx: 28, cy: 46, r: 7, fill: cor
                }),
                elementoSvgEquipe('circle', {
                    cx: 42, cy: 36, r: 7.5, fill: cor
                }),
                elementoSvgEquipe('circle', {
                    cx: 58, cy: 36, r: 7.5, fill: cor
                }),
                elementoSvgEquipe('circle', {
                    cx: 72, cy: 46, r: 7, fill: cor
                })
            );
            caixa.appendChild(svg);
            return caixa;
        }

        const [, fundo, pelo, orelha] = modelo;
        const gato = String(pet.avatar_modelo).startsWith('gato-');
        const escuro = '#493e35';
        svg.appendChild(elementoSvgEquipe('rect', {
            width: 100, height: 100, fill: fundo
        }));
        if (orelha === 'pontuda') {
            svg.append(
                elementoSvgEquipe('path', {
                    d: 'M28 38 L22 12 L46 26 Z', fill: pelo
                }),
                elementoSvgEquipe('path', {
                    d: 'M72 38 L78 12 L54 26 Z', fill: pelo
                })
            );
        } else if (orelha === 'longa' || orelha === 'caida') {
            const altura = orelha === 'longa' ? 52 : 40;
            svg.append(
                elementoSvgEquipe('ellipse', {
                    cx: 24, cy: 30 + altura / 2, rx: 11,
                    ry: altura / 2, fill: pelo
                }),
                elementoSvgEquipe('ellipse', {
                    cx: 76, cy: 30 + altura / 2, rx: 11,
                    ry: altura / 2, fill: pelo
                })
            );
        } else {
            svg.append(
                elementoSvgEquipe('circle', {
                    cx: 28, cy: 28, r: 10, fill: pelo
                }),
                elementoSvgEquipe('circle', {
                    cx: 72, cy: 28, r: 10, fill: pelo
                })
            );
        }
        svg.append(
            elementoSvgEquipe('circle', {
                cx: 50, cy: 54, r: 30, fill: pelo
            }),
            elementoSvgEquipe('ellipse', {
                cx: 50, cy: 68, rx: 15, ry: 11,
                fill: '#ffffff', opacity: 0.55
            }),
            elementoSvgEquipe('circle', {
                cx: 39, cy: 50, r: 3.4, fill: escuro
            }),
            elementoSvgEquipe('circle', {
                cx: 61, cy: 50, r: 3.4, fill: escuro
            }),
            elementoSvgEquipe('ellipse', {
                cx: 50, cy: 64, rx: 5, ry: 3.6,
                fill: gato ? '#c47f7f' : escuro
            }),
            elementoSvgEquipe('path', {
                d: 'M50 68 Q50 74 43 74 M50 68 Q50 74 57 74',
                fill: 'none', stroke: escuro, 'stroke-width': 2,
                'stroke-linecap': 'round'
            })
        );
        caixa.appendChild(svg);
        return caixa;
    }

    function linkHttpsEquipe(valor) {
        if (!valor || typeof valor !== 'string') return null;
        try {
            const url = new URL(valor.trim());
            return url.protocol === 'https:' ? url.href : null;
        } catch (erro) { return null; }
    }

    // ---------- Agenda ----------

    async function alterarStatusAgendamento(id, status) {
        const rotulo = ROTULOS_STATUS[status] || status;
        if (!window.confirm('Marcar este agendamento como "' + rotulo + '"?')) return;
        try {
            await chamarApi('/api/admin/agendamentos/' + encodeURIComponent(id) + '/status', {
                method: 'PATCH',
                body: JSON.stringify({ status })
            });
            mostrarMensagem('Agendamento atualizado para "' + rotulo + '".', 'sucesso');
            await carregarAgenda();
            if (areaEsperada === 'dono') carregarClientes();
        } catch (erro) {
            mostrarMensagem(erro.message, 'erro');
        }
    }

    function montarCartaoAgendamento(agendamento) {
        const cartao = criarElemento('article', 'item');
        const pet = agendamento.pet || {};
        const cliente = agendamento.cliente || {};

        const tituloCartao = criarElemento('div', 'titulo-com-avatar');
        tituloCartao.appendChild(avatarDoPet(pet));
        tituloCartao.appendChild(criarElemento('h3', null,
            (agendamento.servico || 'Serviço') + ' — ' + (pet.nome || 'Pet')));
        cartao.appendChild(tituloCartao);

        const linhaStatus = criarElemento('p');
        const selo = criarElemento('span',
            'status status-' + (agendamento.status || ''),
            ROTULOS_STATUS[agendamento.status] || agendamento.status || '');
        linhaStatus.append(selo, document.createTextNode(
            '  ' + formatarDataHora(agendamento.data_hora)));
        cartao.appendChild(linhaStatus);

        const detalhesPet = [pet.especie, pet.raca].filter(Boolean).join(' · ');
        if (detalhesPet) cartao.appendChild(criarElemento('p', null, 'Pet: ' + detalhesPet));

        const contato = [nomeExibicao(cliente.full_name), cliente.whatsapp, cliente.email]
            .filter(Boolean).join(' · ');
        if (contato) cartao.appendChild(criarElemento('p', null, 'Tutor: ' + contato));

        // Consulta com veterinário: quem atende e o valor gravado.
        const valorConsulta = Number(agendamento.valor_consulta_centavos);
        if (agendamento.veterinario_nome || valorConsulta > 0) {
            const partesVeterinario = [];
            if (agendamento.veterinario_nome) {
                partesVeterinario.push('Veterinário: ' +
                    nomeExibicao(agendamento.veterinario_nome));
            }
            if (agendamento.modalidade_consulta) {
                partesVeterinario.push('Modalidade: ' +
                    (agendamento.modalidade_consulta === 'teleconsulta'
                        ? 'Teleconsulta' : 'Presencial'));
            }
            if (valorConsulta > 0) {
                partesVeterinario.push('Valor da consulta: ' +
                    formatarCentavosEquipe(valorConsulta));
            }
            cartao.appendChild(criarElemento('p', 'veterinario-valor',
                partesVeterinario.join(' · ')));
        }

        /* valor_servico_centavos pode vir null: aí o valor
           do serviço ainda será confirmado pela loja. */
        if (agendamento.valor_servico_centavos !== undefined &&
            !(valorConsulta > 0)) {
            cartao.appendChild(criarElemento('p', null,
                agendamento.valor_servico_centavos === null
                    ? 'Valor do serviço: a confirmar pela loja'
                    : 'Valor do serviço: ' + formatarCentavosEquipe(
                        agendamento.valor_servico_centavos)));
        }

        if (agendamento.observacoes) {
            cartao.appendChild(criarElemento('p', null,
                'Observações: ' + agendamento.observacoes));
        }

        // Presença e consentimento de lembretes (consulta):
        // dono e funcionário veem; nada aqui é clínico.
        if (agendamento.presenca_confirmada_em) {
            cartao.appendChild(criarElemento('p', 'presenca-confirmada',
                'Presença confirmada pelo tutor em ' +
                formatarDataHora(agendamento.presenca_confirmada_em) +
                (agendamento.presenca_confirmada_via
                    ? ' (' + agendamento.presenca_confirmada_via + ')' : '') + '.'));
        } else if (agendamento.modalidade_consulta &&
            ['aguardando_confirmacao', 'confirmado'].includes(agendamento.status)) {
            cartao.appendChild(criarElemento('p', 'ajuda',
                'Presença ainda não confirmada pelo tutor.'));
        }
        if (agendamento.lembretes_whatsapp_consentidos !== undefined &&
            agendamento.modalidade_consulta) {
            cartao.appendChild(criarElemento('p', 'ajuda',
                agendamento.lembretes_whatsapp_consentidos
                    ? 'Tutor autorizou lembretes por WhatsApp desta consulta.'
                    : 'Tutor não autorizou lembretes por WhatsApp desta consulta.'));
        }
        // Link da teleconsulta na Central: só o proprietário
        // vê e altera; funcionário fica com presença e alertas.
        if (agendamento.modalidade_consulta === 'teleconsulta' &&
            areaEsperada === 'dono') {
            const linkEfetivo = linkHttpsEquipe(
                agendamento.link_teleconsulta_efetivo);
            if (linkEfetivo) {
                const linhaLink = criarElemento('p');
                const entrar = criarElemento('a', 'botao secundario',
                    'Entrar na teleconsulta');
                entrar.href = linkEfetivo;
                entrar.target = '_blank';
                entrar.rel = 'noopener noreferrer';
                linhaLink.appendChild(entrar);
                cartao.appendChild(linhaLink);
                cartao.appendChild(criarElemento('p', 'ajuda',
                    agendamento.link_teleconsulta
                        ? 'Link próprio desta consulta.'
                        : 'Usando o link padrão do veterinário.'));
            } else {
                cartao.appendChild(criarElemento('p', 'ajuda',
                    'Teleconsulta sem link ainda: o tutor não ' +
                    'consegue entrar até cadastrarem um link.'));
            }
            // Link da consulta: só o proprietário altera
            // (PATCH /api/admin/agendamentos/:id/link-teleconsulta).
            if (areaEsperada === 'dono') {
                const formLink = criarElemento('form', 'form-link-consulta');
                const rotuloLink = criarElemento('label', null,
                    'Link desta teleconsulta (https)');
                const campoLink = document.createElement('input');
                campoLink.type = 'url';
                campoLink.inputMode = 'url';
                campoLink.maxLength = 500;
                campoLink.placeholder = 'https://…';
                campoLink.value = agendamento.link_teleconsulta || '';
                campoLink.setAttribute('aria-label',
                    'Link desta teleconsulta');
                rotuloLink.appendChild(campoLink);
                const salvarLink = criarElemento(
                    'button', 'botao secundario', 'Salvar link');
                salvarLink.type = 'submit';
                const removerLink = criarElemento(
                    'button', 'botao secundario', 'Remover link');
                removerLink.type = 'button';
                removerLink.disabled = !agendamento.link_teleconsulta;
                formLink.append(rotuloLink, salvarLink, removerLink);
                const enviarLink = async valorLink => {
                    salvarLink.disabled = true;
                    removerLink.disabled = true;
                    try {
                        await chamarApi('/api/admin/agendamentos/' +
                            encodeURIComponent(agendamento.id) +
                            '/link-teleconsulta', {
                            method: 'PATCH',
                            body: JSON.stringify({
                                link_teleconsulta: valorLink
                            })
                        });
                        mostrarMensagem(valorLink
                            ? 'Link da teleconsulta salvo.'
                            : 'Link próprio removido; vale o link ' +
                              'padrão do veterinário, se houver.',
                            'sucesso');
                        await carregarAgenda();
                    } catch (erro) {
                        mostrarMensagem(erro.message, 'erro');
                        salvarLink.disabled = false;
                        removerLink.disabled =
                            !agendamento.link_teleconsulta;
                    }
                };
                formLink.addEventListener('submit', evento => {
                    evento.preventDefault();
                    const valorLink = campoLink.value.trim();
                    if (!linkHttpsEquipe(valorLink)) {
                        mostrarMensagem(
                            'Informe um link https válido, ou use ' +
                            'Remover link.', 'erro');
                        campoLink.focus();
                        return;
                    }
                    enviarLink(valorLink);
                });
                removerLink.addEventListener('click', () =>
                    enviarLink(null));
                cartao.appendChild(formLink);
            }
        }

        // Ações conforme a situação atual.
        const acoes = criarElemento('div', 'acoes');
        const botoesPorStatus = {
            aguardando_confirmacao: [
                ['confirmado', 'Confirmar', 'botao'],
                ['cancelado', 'Cancelar', 'botao perigo']
            ],
            confirmado: [
                ['concluido', 'Concluir', 'botao'],
                ['cancelado', 'Cancelar', 'botao perigo']
            ]
        };

        (botoesPorStatus[agendamento.status] || []).forEach(([status, texto, classe]) => {
            const botao = criarElemento('button', classe, texto);
            botao.type = 'button';
            botao.addEventListener('click', () =>
                alterarStatusAgendamento(agendamento.id, status));
            acoes.appendChild(botao);
        });

        if (acoes.children.length) cartao.appendChild(acoes);
        return cartao;
    }

    async function carregarAgenda() {
        const lista = document.getElementById('lista-agendamentos');
        if (!lista) return;
        const periodo = periodoDosCampos(
            'filtro-agenda-inicio', 'filtro-agenda-fim');
        if (!periodoValido(periodo)) {
            estadoVazio(lista, MENSAGEM_PERIODO_INVALIDO);
            return;
        }
        estadoVazio(lista, 'Carregando agendamentos…');

        const data = document.getElementById('filtro-data').value;
        const status = document.getElementById('filtro-status').value;
        /* Contrato da agenda: data OU de/ate, nunca os dois.
           Com uma data escolhida, o período não vai. */
        const parametros = parametrosPaginados(
            'agendamentos', data ? {} : periodo);
        if (data) parametros.set('data', data);
        if (status) parametros.set('status', status);

        try {
            const resultado = await chamarApi(
                '/api/admin/agendamentos?' + parametros.toString(),
                { method: 'GET' }
            );
            const todos = (resultado.agendamentos || []).filter(
                agendamento => resultado.paginacao ||
                    dentroDoPeriodo(agendamento.data_hora, periodo));
            const { itens } = normalizarListaPaginada(
                'agendamentos', resultado, 'agendamentos', todos);
            if (!itens.length) {
                estadoVazio(lista, 'Nenhum agendamento encontrado para este filtro.');
            } else {
                lista.replaceChildren(...itens.map(montarCartaoAgendamento));
            }
            renderizarPaginacao(
                'paginacao-agendamentos', 'agendamentos', carregarAgenda);
        } catch (erro) {
            estadoVazio(lista, 'Não foi possível carregar a agenda: ' + erro.message);
        }
    }

    const botaoFiltrar = document.getElementById('botao-filtrar-agenda');
    if (botaoFiltrar) botaoFiltrar.addEventListener('click', () => {
        paginacaoCentral.agendamentos.pagina = 1;
        carregarAgenda();
    });

    // Visão geral do funcionário é operacional: agenda do dia,
    // sem resumo do negócio (esse é só do proprietário).
    async function carregarAgendamentosHoje() {
        if (!document.getElementById('indicador-agendamentos-hoje')) return;
        const hoje = new Date();
        const dataLocal = hoje.getFullYear() + '-' +
            String(hoje.getMonth() + 1).padStart(2, '0') + '-' +
            String(hoje.getDate()).padStart(2, '0');
        try {
            const resultado = await chamarApi(
                '/api/admin/agendamentos?data=' +
                encodeURIComponent(dataLocal) + '&pagina=1&por_pagina=1',
                { method: 'GET' });
            const totalHoje = resultado.paginacao &&
                Number.isFinite(Number(resultado.paginacao.total))
                ? Number(resultado.paginacao.total)
                : (resultado.agendamentos || []).length;
            definirIndicador('indicador-agendamentos-hoje', totalHoje);
        } catch (erro) {
            definirIndicador('indicador-agendamentos-hoje', null);
        }
    }

    // ---------- Indicadores da Visão geral ----------

    function definirIndicador(id, valor) {
        const elemento = document.getElementById(id);
        if (elemento) elemento.textContent =
            valor === null || valor === undefined ? '—' : String(valor);
    }

    function produtoEsgotado(produto) {
        return produto.disponivel === false ||
            (produto.estoque !== undefined && produto.estoque !== null &&
                Number(produto.estoque) <= 0);
    }

    function atualizarIndicadoresProdutos() {
        if (!produtosCarregados) return;
        definirIndicador('indicador-produtos-vitrine',
            produtosCache.filter(produto => produto.publicado).length);
        definirIndicador('indicador-esgotados',
            produtosCache.filter(produtoEsgotado).length);

        const atencao = document.getElementById('estoque-atencao');
        if (!atencao) return;
        const problemas = produtosCache.filter(produto =>
            produtoEsgotado(produto) ||
            produto.preco_centavos === null || produto.preco_centavos === undefined);
        if (!problemas.length) {
            estadoVazio(atencao, produtosCache.length
                ? 'Nenhum produto esgotado ou aguardando preço.'
                : 'Nenhum produto cadastrado ainda.');
            return;
        }
        atencao.replaceChildren(...problemas.slice(0, 5).map(produto => {
            const linha = criarElemento('div', 'registro');
            const textos = criarElemento('div');
            textos.appendChild(criarElemento('strong', null, produto.nome || 'Produto'));
            textos.appendChild(criarElemento('p', null,
                produtoEsgotado(produto)
                    ? 'Esgotado ou marcado como não tem'
                    : 'Aguardando preço do proprietário'));
            linha.appendChild(textos);
            return linha;
        }));
    }

    // ---------- Produtos ----------

    // Para quem o produto é: o backend guarda o código
    // ('caes'|'gatos'|'caes_e_gatos') e a tela mostra o rótulo
    // ('Cães'|'Gatos'|'Cães e gatos'). O select usa o código como
    // value; esta normalização também aceita o rótulo, para um
    // HTML antigo em cache não voltar a enviar "Cães e gatos" e
    // o backend recusar com "Informe para quem é o produto…".
    function normalizarParaProduto(valor) {
        const codigos = {
            caes: 'caes',
            gatos: 'gatos',
            caes_e_gatos: 'caes_e_gatos',
            'cães': 'caes',
            'cães e gatos': 'caes_e_gatos'
        };
        return codigos[String(valor || '').trim().toLowerCase()] || '';
    }

    function montarCartaoProduto(produto) {
        const cartao = criarElemento('article', 'item');
        const cabecalho = criarElemento('div', 'produto-cabecalho');

        const urlImagem = imagemSegura(produto.imagem_url);
        if (urlImagem) {
            const imagem = document.createElement('img');
            imagem.src = urlImagem;
            imagem.alt = 'Foto de ' + (produto.nome || 'produto');
            imagem.loading = 'lazy';
            cabecalho.appendChild(imagem);
        } else {
            cabecalho.appendChild(criarElemento('div', 'sem-foto', 'Sem foto ainda'));
        }

        const textos = criarElemento('div');
        textos.appendChild(criarElemento('h4', null, produto.nome || 'Produto'));
        const rotulosPara = {
            caes: 'Cães', gatos: 'Gatos', caes_e_gatos: 'Cães e gatos'
        };
        textos.appendChild(criarElemento('p', null,
            [produto.marca, produto.categoria,
             rotulosPara[produto.para] || produto.para, produto.tamanho_volume]
                .filter(Boolean).join(' · ')));
        textos.appendChild(criarElemento('p', null,
            formatarPreco(produto.preco_centavos)));
        if (areaEsperada !== 'dono') {
            textos.appendChild(criarElemento('p', 'ajuda',
                'Preço em modo leitura. Somente o proprietário pode alterar.'));
        }

        const tem = !produtoEsgotado(produto);
        textos.appendChild(criarElemento('p', null,
            (tem ? 'Tem no estoque' : 'Não tem no estoque') +
            (produto.estoque !== undefined && produto.estoque !== null
                ? ' (' + produto.estoque + ' un.)' : '') +
            (produto.publicado ? ' · Publicado' : ' · Não publicado')));

        if (produto.descricao) {
            textos.appendChild(criarElemento('p', null, produto.descricao));
        }
        const temDadosEnvio = Number(produto.peso_g) > 0 &&
            Number(produto.altura_cm) > 0 &&
            Number(produto.largura_cm) > 0 &&
            Number(produto.comprimento_cm) > 0;
        textos.appendChild(criarElemento('p',
            temDadosEnvio ? null : 'ajuda',
            temDadosEnvio
                ? 'Embalagem para envio: ' + produto.peso_g + ' g · ' +
                  produto.altura_cm + ' × ' + produto.largura_cm +
                  ' × ' + produto.comprimento_cm + ' cm'
                : 'Sem peso/dimensões da embalagem: não entra na ' +
                  'cotação PAC/SEDEX. Edite para informar.'));
        cabecalho.appendChild(textos);
        cartao.appendChild(cabecalho);

        const acoes = criarElemento('div', 'acoes');
        const botaoEditar = criarElemento('button', 'botao secundario', 'Editar');
        botaoEditar.type = 'button';
        botaoEditar.addEventListener('click', () => preencherFormularioProduto(produto));
        acoes.appendChild(botaoEditar);

        // Atalho tem/não tem, sem abrir o formulário.
        const botaoAlternar = criarElemento('button', 'botao secundario',
            tem ? 'Marcar que não tem' : 'Marcar que tem');
        botaoAlternar.type = 'button';
        botaoAlternar.addEventListener('click', async () => {
            try {
                await chamarApi('/api/produtos/' + encodeURIComponent(produto.id), {
                    method: 'PATCH',
                    body: JSON.stringify({ disponivel: !tem })
                });
                mostrarMensagem('Disponibilidade atualizada.', 'sucesso');
                await carregarProdutos();
            } catch (erro) {
                mostrarMensagem(erro.message, 'erro');
            }
        });
        acoes.appendChild(botaoAlternar);
        cartao.appendChild(acoes);
        return cartao;
    }

    function renderizarProdutos() {
        const lista = document.getElementById('lista-produtos');
        if (!lista) return;
        const busca = (document.getElementById('busca-produto').value || '')
            .trim().toLowerCase();
        const situacao = document.getElementById('filtro-situacao-produto').value;

        const filtrados = produtosCache.filter(produto => {
            const texto = [produto.nome, produto.marca, produto.categoria]
                .filter(Boolean).join(' ').toLowerCase();
            if (busca && !texto.includes(busca)) return false;
            if (situacao === 'vitrine') return Boolean(produto.publicado);
            if (situacao === 'aguardando_preco') {
                return produto.preco_centavos === null ||
                    produto.preco_centavos === undefined;
            }
            if (situacao === 'esgotados') return produtoEsgotado(produto);
            if (situacao === 'nao_publicados') return !produto.publicado;
            return true;
        });

        if (!filtrados.length) {
            estadoVazio(lista, produtosCache.length
                ? 'Nenhum produto encontrado para esta busca/filtro.'
                : 'Nenhum produto cadastrado ainda.');
            return;
        }
        lista.replaceChildren(...filtrados.map(montarCartaoProduto));
    }

    async function carregarProdutos() {
        const lista = document.getElementById('lista-produtos');
        if (!lista) return;
        estadoVazio(lista, 'Carregando produtos…');
        try {
            const resultado = await chamarApi('/api/produtos', { method: 'GET' });
            produtosCache = resultado.produtos || [];
            produtosCarregados = true;
            renderizarProdutos();
            atualizarIndicadoresProdutos();
        } catch (erro) {
            estadoVazio(lista, 'Não foi possível carregar os produtos: ' + erro.message);
            const atencao = document.getElementById('estoque-atencao');
            if (atencao) estadoVazio(atencao, 'Não foi possível carregar o estoque.');
        }
    }

    ['busca-produto', 'filtro-situacao-produto'].forEach(id => {
        const campo = document.getElementById(id);
        if (campo) campo.addEventListener('input', renderizarProdutos);
    });

    function atualizarPreviewFoto() {
        const url = imagemSegura(document.getElementById('produto-imagem').value.trim());
        const preview = document.getElementById('produto-foto-preview');
        const semPreview = document.getElementById('produto-sem-preview');
        if (!preview) return;
        preview.hidden = !url;
        if (url) preview.src = url;
        if (semPreview) semPreview.hidden = Boolean(url);
    }

    function limparFormularioProduto() {
        const formulario = document.getElementById('formulario-produto');
        formulario.reset();
        // A categoria detalhada preservada na edição não vira
        // opção do cadastro de produto novo.
        document.getElementById('produto-categoria')
            .querySelectorAll('option[data-categoria-atual]')
            .forEach(opcao => opcao.remove());
        formulario.hidden = true;
        document.getElementById('produto-id').value = '';
        document.getElementById('titulo-formulario-produto').textContent = 'Novo produto';
        document.getElementById('botao-salvar-produto').textContent = 'Cadastrar produto';
        atualizarPreviewFoto();
    }

    function preencherFormularioProduto(produto) {
        const formulario = document.getElementById('formulario-produto');
        formulario.hidden = false;
        document.getElementById('titulo-formulario-produto').textContent = 'Editar produto';
        document.getElementById('produto-id').value = produto.id;
        document.getElementById('produto-nome').value = produto.nome || '';
        document.getElementById('produto-marca').value = produto.marca || '';
        // Produtos já cadastrados podem ter categoria detalhada
        // (ex.: "Ração para cães", "Brinquedo") fora das opções da
        // vitrine; sem uma opção igual, o select ficaria vazio e
        // editar só a foto obrigaria a trocar a categoria. A
        // categoria atual entra como opção para ser preservada.
        const campoCategoria = document.getElementById('produto-categoria');
        campoCategoria.querySelectorAll('option[data-categoria-atual]')
            .forEach(opcao => opcao.remove());
        if (produto.categoria &&
            ![...campoCategoria.options].some(
                opcao => opcao.value === produto.categoria)) {
            const opcaoAtual = document.createElement('option');
            opcaoAtual.value = produto.categoria;
            opcaoAtual.textContent = produto.categoria;
            opcaoAtual.dataset.categoriaAtual = 'true';
            campoCategoria.appendChild(opcaoAtual);
        }
        campoCategoria.value = produto.categoria || '';
        const campoPara = document.getElementById('produto-para');
        campoPara.value =
            normalizarParaProduto(produto.para) || 'caes_e_gatos';
        if (!campoPara.value) {
            // HTML antigo em cache, com o rótulo como value das
            // opções: pré-preenche pelo rótulo (o envio normaliza).
            const rotulosPara = {
                caes: 'Cães', gatos: 'Gatos', caes_e_gatos: 'Cães e gatos'
            };
            campoPara.value = rotulosPara[
                normalizarParaProduto(produto.para) || 'caes_e_gatos'];
        }
        document.getElementById('produto-tamanho').value = produto.tamanho_volume || '';
        document.getElementById('produto-imagem').value = produto.imagem_url || '';
        document.getElementById('produto-estoque').value =
            produto.estoque === undefined || produto.estoque === null ? 0 : produto.estoque;
        document.getElementById('produto-descricao').value = produto.descricao || '';
        [['produto-peso', produto.peso_g],
         ['produto-altura', produto.altura_cm],
         ['produto-largura', produto.largura_cm],
         ['produto-comprimento', produto.comprimento_cm]
        ].forEach(([id, valor]) => {
            const campo = document.getElementById(id);
            if (campo) {
                campo.value = valor === null || valor === undefined
                    ? '' : valor;
            }
        });
        document.getElementById('produto-disponivel').checked = produto.disponivel !== false;

        // Preço e publicação só existem na área do dono.
        const campoPreco = document.getElementById('produto-preco');
        if (campoPreco) {
            campoPreco.value = produto.preco_centavos === null ||
                produto.preco_centavos === undefined
                ? ''
                : (produto.preco_centavos / 100).toFixed(2);
        }
        const campoPublicado = document.getElementById('produto-publicado');
        if (campoPublicado) campoPublicado.checked = Boolean(produto.publicado);

        document.getElementById('botao-salvar-produto').textContent = 'Salvar alterações';
        atualizarPreviewFoto();
        formulario.scrollIntoView({ behavior: 'smooth', block: 'start' });
        document.getElementById('produto-nome').focus();
    }

    const formularioProduto = document.getElementById('formulario-produto');
    if (formularioProduto) {
        document.getElementById('botao-cancelar-produto')
            .addEventListener('click', limparFormularioProduto);
        document.getElementById('botao-novo-produto')
            .addEventListener('click', () => {
                limparFormularioProduto();
                formularioProduto.hidden = false;
                document.getElementById('produto-nome').focus();
            });
        document.getElementById('produto-imagem')
            .addEventListener('input', atualizarPreviewFoto);

        formularioProduto.addEventListener('submit', async evento => {
            evento.preventDefault();

            const id = document.getElementById('produto-id').value;
            const dados = {
                nome: document.getElementById('produto-nome').value.trim(),
                marca: document.getElementById('produto-marca').value.trim() || null,
                categoria: document.getElementById('produto-categoria').value,
                para: normalizarParaProduto(
                    document.getElementById('produto-para').value),
                tamanho_volume: document.getElementById('produto-tamanho').value.trim() || null,
                descricao: document.getElementById('produto-descricao').value.trim(),
                imagem_url: document.getElementById('produto-imagem').value.trim() || null,
                estoque: Number(document.getElementById('produto-estoque').value || 0),
                disponivel: document.getElementById('produto-disponivel').checked
            };

            if (!dados.nome || !dados.categoria) {
                mostrarMensagem('Informe nome e categoria do produto.', 'erro');
                return;
            }
            if (!dados.para) {
                mostrarMensagem(
                    'Informe para quem é o produto: cães, gatos ou cães e gatos.',
                    'erro');
                return;
            }
            if (!Number.isInteger(dados.estoque) || dados.estoque < 0) {
                mostrarMensagem('O estoque precisa ser um número inteiro a partir de zero.', 'erro');
                return;
            }
            if (dados.imagem_url && !imagemSegura(dados.imagem_url)) {
                mostrarMensagem('A URL da imagem precisa começar com http:// ou https://.', 'erro');
                return;
            }

            /* Peso/dimensões da embalagem para PAC/SEDEX:
               todos ou nenhum; funcionário também pode
               informar (não é preço). */
            const camposEnvio = [
                ['peso_g', 'produto-peso', 'peso em gramas'],
                ['altura_cm', 'produto-altura', 'altura em cm'],
                ['largura_cm', 'produto-largura', 'largura em cm'],
                ['comprimento_cm', 'produto-comprimento',
                 'comprimento em cm']
            ];
            const valoresEnvio = camposEnvio.map(([campo, id]) => {
                const elemento = document.getElementById(id);
                const texto = elemento ? elemento.value.trim() : '';
                return [campo, texto === ''
                    ? null : Number(texto.replace(',', '.'))];
            });
            if (valoresEnvio.some(([, valor]) => valor !== null &&
                (!Number.isFinite(valor) || valor <= 0))) {
                mostrarMensagem(
                    'Confira peso e dimensões da embalagem: ' +
                    'valores maiores que zero, ou deixe em branco.',
                    'erro');
                return;
            }
            const preenchidosEnvio = valoresEnvio.filter(
                ([, valor]) => valor !== null).length;
            if (preenchidosEnvio > 0 &&
                preenchidosEnvio < valoresEnvio.length) {
                mostrarMensagem(
                    'Para o envio pelos Correios, informe peso, ' +
                    'altura, largura e comprimento da embalagem, ' +
                    'ou deixe os quatro em branco.', 'erro');
                return;
            }
            valoresEnvio.forEach(([campo, valor]) => {
                dados[campo] = campo === 'peso_g' && valor !== null
                    ? Math.round(valor) : valor;
            });

            // Funcionário nunca envia preço; o backend também deve recusar.
            if (areaEsperada === 'dono') {
                const precoTexto = document.getElementById('produto-preco').value;
                const publicado = document.getElementById('produto-publicado').checked;
                if (precoTexto !== '') {
                    const preco = Number(precoTexto.replace(',', '.'));
                    if (!Number.isFinite(preco) || preco < 0) {
                        mostrarMensagem('Informe um preço válido.', 'erro');
                        return;
                    }
                    dados.preco_centavos = Math.round(preco * 100);
                } else if (!id) {
                    dados.preco_centavos = null;
                }
                if (publicado && dados.preco_centavos === null) {
                    mostrarMensagem('Para publicar, informe o preço do produto.', 'erro');
                    return;
                }
                dados.publicado = publicado;
            }

            try {
                await chamarApi(id ? '/api/produtos/' + encodeURIComponent(id) : '/api/produtos', {
                    method: id ? 'PATCH' : 'POST',
                    body: JSON.stringify(dados)
                });
                mostrarMensagem(id ? 'Produto atualizado.' : 'Produto cadastrado.', 'sucesso');
                limparFormularioProduto();
                await carregarProdutos();
            } catch (erro) {
                mostrarMensagem(erro.message, 'erro');
            }
        });
    }

    // ---------- Pedidos da lojinha ----------

    let pedidosCache = [];
    let pedidosPaginadosServidor = false;

    const ROTULOS_STATUS_PEDIDO = {
        aguardando_confirmacao: 'Aguardando confirmação',
        confirmado: 'Confirmado',
        preparando: 'Preparando',
        pronto_retirada: 'Pronto para retirada',
        saiu_entrega: 'Saiu para entrega',
        enviado: 'Enviado pelos Correios',
        concluido: 'Concluído',
        recusado: 'Recusado',
        cancelado: 'Cancelado'
    };

    const ROTULOS_PAGAMENTO_PEDIDO = {
        pix_apos_confirmacao: 'Pix após a loja confirmar',
        pagar_na_retirada: 'Pagar na retirada'
    };

    function formatarCentavosEquipe(centavos) {
        return (Number(centavos || 0) / 100).toLocaleString('pt-BR', {
            style: 'currency', currency: 'BRL'
        });
    }

    // Distância com vírgula decimal e 1 casa, ex.: "7,2 km".
    function formatarKmEquipe(km) {
        const numero = Number(km);
        if (km === null || km === undefined || !Number.isFinite(numero)) return null;
        return numero.toLocaleString('pt-BR', {
            minimumFractionDigits: 1, maximumFractionDigits: 1
        }) + ' km';
    }

    function enderecoPedidoTexto(endereco) {
        if (!endereco) return '';
        if (typeof endereco === 'string') return endereco;
        return [
            endereco.destinatario || null,
            [endereco.rua, endereco.numero].filter(Boolean).join(', '),
            endereco.complemento,
            endereco.bairro,
            [endereco.cidade, endereco.uf].filter(Boolean).join('/'),
            endereco.cep
                ? 'CEP ' + mascaraCepEquipe(endereco.cep) : null,
            endereco.referencia || null
        ].filter(Boolean).join(' · ');
    }

    // Transições oferecidas na tela; o backend valida de novo.
    function metodoCorreiosPedidoEquipe(pedido) {
        if (pedido.metodo === 'correios_pac' ||
            pedido.recebimento === 'correios_pac') {
            return 'Correios PAC';
        }
        if (pedido.metodo === 'correios_sedex' ||
            pedido.recebimento === 'correios_sedex') {
            return 'Correios SEDEX';
        }
        if (pedido.recebimento === 'correios') {
            return 'Envio pelos Correios';
        }
        return null;
    }

    function acoesDoPedido(pedido) {
        const entrega = pedido.recebimento === 'entrega';
        const correios = Boolean(metodoCorreiosPedidoEquipe(pedido));
        const mapa = {
            aguardando_confirmacao: [
                ['confirmado', 'Confirmar', 'botao'],
                ['recusado', 'Recusar', 'botao perigo'],
                ['cancelado', 'Cancelar', 'botao secundario']
            ],
            confirmado: [
                ['preparando', 'Preparando', 'botao'],
                ['cancelado', 'Cancelar', 'botao perigo']
            ],
            preparando: correios
                ? [['enviado', 'Marcar como enviado', 'botao'],
                   ['cancelado', 'Cancelar', 'botao perigo']]
                : entrega
                    ? [['saiu_entrega', 'Saiu para entrega', 'botao'],
                       ['cancelado', 'Cancelar', 'botao perigo']]
                    : [['pronto_retirada', 'Pronto para retirada',
                        'botao'],
                       ['cancelado', 'Cancelar', 'botao perigo']],
            pronto_retirada: [['concluido', 'Concluir', 'botao']],
            saiu_entrega: [['concluido', 'Concluir', 'botao']],
            enviado: [['concluido', 'Concluir', 'botao']]
        };
        return mapa[pedido.status] || [];
    }

    async function alterarStatusPedido(pedido, status) {
        const rotulo = ROTULOS_STATUS_PEDIDO[status] || status;
        const avisoEstoque = status === 'confirmado'
            ? ' Confirmar baixa o estoque monitorado uma única vez.'
            : (status === 'recusado' ? ' Recusar não altera o estoque.' : '');
        if (!window.confirm(
            'Marcar o pedido #' + pedido.id + ' como "' + rotulo + '"?' + avisoEstoque)) return;
        try {
            await chamarApi('/api/admin/pedidos/' + encodeURIComponent(pedido.id) + '/status', {
                method: 'PATCH',
                body: JSON.stringify({ status })
            });
            mostrarMensagem('Pedido #' + pedido.id + ' atualizado para "' + rotulo + '".', 'sucesso');
            await Promise.all([carregarPedidosAdmin(), carregarPedidosAguardando()]);
            carregarProdutos();
        } catch (erro) {
            mostrarMensagem(erro.message, 'erro');
        }
    }

    function montarCartaoPedido(pedido) {
        const cartao = criarElemento('article', 'item');
        const cliente = pedido.cliente || {};

        cartao.appendChild(criarElemento('h4', null,
            'Pedido #' + pedido.id + ' — ' +
            (nomeExibicao(cliente.full_name || cliente.nome) || cliente.email || 'Cliente')));

        const linhaStatus = criarElemento('p');
        linhaStatus.append(
            criarElemento('span', 'status status-' + (pedido.status || ''),
                ROTULOS_STATUS_PEDIDO[pedido.status] || pedido.status || ''),
            document.createTextNode('  ' + formatarDataHora(pedido.created_at || pedido.criado_em))
        );
        cartao.appendChild(linhaStatus);

        const contato = [cliente.whatsapp, cliente.email].filter(Boolean).join(' · ');
        if (contato) cartao.appendChild(criarElemento('p', null, 'Cliente: ' + contato));

        const listaItens = criarElemento('ul', 'itens-pedido-admin');
        (pedido.itens || []).forEach(item => {
            const nome = item.nome || (item.produto && item.produto.nome) || 'Produto';
            const detalhe = [item.marca, item.tamanho_volume].filter(Boolean).join(' · ');
            const subtotal = item.subtotal_centavos !== undefined
                ? item.subtotal_centavos
                : (item.preco_centavos !== undefined
                    ? item.preco_centavos * item.quantidade : null);
            listaItens.appendChild(criarElemento('li', null,
                item.quantidade + 'x ' + nome + (detalhe ? ' (' + detalhe + ')' : '') +
                (subtotal === null || subtotal === undefined
                    ? '' : ' — ' + formatarCentavosEquipe(subtotal))));
        });
        if (listaItens.children.length) cartao.appendChild(listaItens);

        const metodoCorreios = metodoCorreiosPedidoEquipe(pedido);
        cartao.appendChild(criarElemento('p', null,
            metodoCorreios
                ? metodoCorreios +
                  (enderecoPedidoTexto(
                      pedido.endereco_envio || pedido.endereco)
                      ? ' · ' + enderecoPedidoTexto(
                          pedido.endereco_envio || pedido.endereco)
                      : '')
                : pedido.recebimento === 'entrega'
                    ? 'Entrega em Salvador' +
                      (enderecoPedidoTexto(pedido.endereco)
                          ? ' · ' +
                            enderecoPedidoTexto(pedido.endereco)
                          : '')
                    : 'Retirada na loja'));
        const prazoCorreios = pedido.prazo_dias_uteis ||
            pedido.frete_prazo_dias_uteis;
        const dataPrevista = pedido.data_prevista ||
            pedido.frete_data_prevista;
        if (metodoCorreios && (prazoCorreios || dataPrevista)) {
            cartao.appendChild(criarElemento('p', null,
                'Prazo dos Correios: ' +
                (prazoCorreios
                    ? prazoCorreios +
                      (prazoCorreios === 1
                          ? ' dia útil' : ' dias úteis')
                    : '') +
                (dataPrevista
                    ? (prazoCorreios ? ' · ' : '') + 'previsão ' +
                      dataExibicaoEquipe(dataPrevista)
                    : '')));
        }
        if (metodoCorreios) {
            cartao.appendChild(montarRastreioPedido(pedido));
        }
        cartao.appendChild(criarElemento('p', null,
            'Pagamento: ' + (ROTULOS_PAGAMENTO_PEDIDO[pedido.pagamento] ||
                pedido.pagamento || 'A combinar')));
        if (pedido.observacoes) {
            cartao.appendChild(criarElemento('p', null, 'Observações: ' + pedido.observacoes));
        }

        const valores = [];
        if (pedido.subtotal_centavos !== undefined && pedido.subtotal_centavos !== null) {
            valores.push('Produtos ' + formatarCentavosEquipe(pedido.subtotal_centavos));
        }
        if (pedido.frete_centavos !== undefined && pedido.frete_centavos !== null) {
            const kmPedido = formatarKmEquipe(pedido.distancia_entrega_km);
            valores.push('Frete ' + (pedido.frete_centavos === 0
                ? 'grátis' : formatarCentavosEquipe(pedido.frete_centavos)) +
                (kmPedido ? ' (' + kmPedido + ')' : ''));
        }
        if (pedido.total_centavos !== undefined && pedido.total_centavos !== null) {
            valores.push('Total ' + formatarCentavosEquipe(pedido.total_centavos));
        }
        if (valores.length) {
            const linhaValores = criarElemento('p');
            linhaValores.appendChild(criarElemento('strong', null, valores.join(' · ')));
            cartao.appendChild(linhaValores);
        }

        const acoes = criarElemento('div', 'acoes');
        acoesDoPedido(pedido).forEach(([status, texto, classe]) => {
            const botao = criarElemento('button', classe, texto);
            botao.type = 'button';
            botao.addEventListener('click', () => alterarStatusPedido(pedido, status));
            acoes.appendChild(botao);
        });
        if (acoes.children.length) cartao.appendChild(acoes);
        return cartao;
    }

    function renderizarPedidosAdmin() {
        const lista = document.getElementById('lista-pedidos-admin');
        if (!lista) return;
        const busca = (document.getElementById('busca-pedido').value || '')
            .trim().toLowerCase();
        /* Com paginação no servidor, a busca já foi aplicada
           lá (parâmetro busca) e pedidosCache é só a página;
           sem ela, filtramos e paginamos a lista inteira aqui. */
        const filtrados = pedidosPaginadosServidor
            ? pedidosCache
            : pedidosCache.filter(pedido => {
                if (!busca) return true;
                const cliente = pedido.cliente || {};
                return [String(pedido.id), cliente.full_name, cliente.nome,
                    cliente.email, cliente.whatsapp]
                    .filter(Boolean).join(' ').toLowerCase().includes(busca);
            });
        let itens = filtrados;
        if (!pedidosPaginadosServidor) {
            const estado = paginacaoCentral.pedidos;
            estado.total = filtrados.length;
            estado.totalPaginas = Math.max(1,
                Math.ceil(filtrados.length / POR_PAGINA_CENTRAL));
            if (estado.pagina > estado.totalPaginas) {
                estado.pagina = estado.totalPaginas;
            }
            const comeco = (estado.pagina - 1) * POR_PAGINA_CENTRAL;
            itens = filtrados.slice(comeco, comeco + POR_PAGINA_CENTRAL);
        }
        if (!itens.length) {
            estadoVazio(lista, pedidosCache.length || busca
                ? 'Nenhum pedido encontrado para esta busca.'
                : 'Nenhum pedido neste filtro ainda.');
        } else {
            lista.replaceChildren(...itens.map(montarCartaoPedido));
        }
        renderizarPaginacao('paginacao-pedidos', 'pedidos', () => {
            if (pedidosPaginadosServidor) carregarPedidosAdmin();
            else renderizarPedidosAdmin();
        });
    }

    async function carregarPedidosAdmin() {
        const lista = document.getElementById('lista-pedidos-admin');
        if (!lista) return;
        const periodo = periodoDosCampos(
            'filtro-pedido-inicio', 'filtro-pedido-fim');
        if (!periodoValido(periodo)) {
            estadoVazio(lista, MENSAGEM_PERIODO_INVALIDO);
            return;
        }
        estadoVazio(lista, 'Carregando pedidos…');
        const status = document.getElementById('filtro-status-pedido').value;
        const busca = (document.getElementById('busca-pedido').value || '')
            .trim();
        const parametros = parametrosPaginados('pedidos', periodo);
        if (status) parametros.set('status', status);
        if (busca) parametros.set('busca', busca);
        try {
            const resultado = await chamarApi(
                '/api/admin/pedidos?' + parametros.toString(),
                { method: 'GET' });
            pedidosPaginadosServidor = Boolean(resultado.paginacao);
            if (pedidosPaginadosServidor) {
                const { itens } = normalizarListaPaginada(
                    'pedidos', resultado, 'pedidos');
                pedidosCache = itens;
            } else {
                pedidosCache = (resultado.pedidos || []).filter(pedido =>
                    dentroDoPeriodo(
                        pedido.created_at || pedido.criado_em, periodo));
            }
            renderizarPedidosAdmin();
        } catch (erro) {
            estadoVazio(lista, 'Não foi possível carregar os pedidos: ' + erro.message);
        }
    }

    // Indicador e bloco da Visão geral: só aguardando confirmação.
    async function carregarPedidosAguardando() {
        const caixa = document.getElementById('pedidos-aguardando');
        try {
            const resultado = await chamarApi(
                '/api/admin/pedidos?status=aguardando_confirmacao' +
                '&pagina=1&por_pagina=5', { method: 'GET' });
            const pedidos = resultado.pedidos || [];
            definirIndicador('indicador-pedidos',
                resultado.paginacao &&
                    Number.isFinite(Number(resultado.paginacao.total))
                    ? Number(resultado.paginacao.total)
                    : pedidos.length);
            if (!caixa) return;
            if (!pedidos.length) {
                estadoVazio(caixa, 'Nenhum pedido aguardando a loja.');
                return;
            }
            caixa.replaceChildren(...pedidos.slice(0, 5).map(pedido => {
                const cliente = pedido.cliente || {};
                const linha = criarElemento('div', 'registro');
                const textos = criarElemento('div');
                textos.appendChild(criarElemento('strong', null,
                    'Pedido #' + pedido.id + ' — ' +
                    (nomeExibicao(cliente.full_name || cliente.nome) || 'Cliente')));
                textos.appendChild(criarElemento('p', null,
                    (pedido.recebimento === 'entrega' ? 'Entrega' : 'Retirada') +
                    (pedido.total_centavos !== undefined && pedido.total_centavos !== null
                        ? ' · ' + formatarCentavosEquipe(pedido.total_centavos) : '')));
                linha.appendChild(textos);
                return linha;
            }));
        } catch (erro) {
            definirIndicador('indicador-pedidos', null);
            if (caixa) estadoVazio(caixa, 'Não foi possível carregar os pedidos.');
        }
    }

    const buscaPedido = document.getElementById('busca-pedido');
    let temporizadorBuscaPedido = null;
    if (buscaPedido) buscaPedido.addEventListener('input', () => {
        paginacaoCentral.pedidos.pagina = 1;
        if (!pedidosPaginadosServidor) {
            renderizarPedidosAdmin();
            return;
        }
        window.clearTimeout(temporizadorBuscaPedido);
        temporizadorBuscaPedido = window.setTimeout(
            carregarPedidosAdmin, 350);
    });
    const filtroStatusPedido = document.getElementById('filtro-status-pedido');
    if (filtroStatusPedido) filtroStatusPedido.addEventListener('change', () => {
        paginacaoCentral.pedidos.pagina = 1;
        carregarPedidosAdmin();
    });
    const botaoFiltrarPedidos = document.getElementById('botao-filtrar-pedidos');
    if (botaoFiltrarPedidos) botaoFiltrarPedidos.addEventListener('click', () => {
        paginacaoCentral.pedidos.pagina = 1;
        carregarPedidosAdmin();
    });

    // ---------- Entregas: retirada, frete por km e simulação ----------

    // Composição clara do frete, ex.: "Entrega: R$ 18,80 —
    // R$ 8,00 de base + 7,2 km × R$ 1,50, a partir do
    // Shopping Barra. Prazo estimado de 60 min."
    function textoComposicaoFreteEquipe(resultado) {
        const frete = resultado.frete || {};
        const distancia = resultado.distancia_km !== undefined &&
            resultado.distancia_km !== null
            ? resultado.distancia_km : frete.distancia_km;
        const km = formatarKmEquipe(distancia);
        const origem = !resultado.origem ||
            resultado.origem === 'Shopping Barra, Salvador'
            ? 'do Shopping Barra' : 'de ' + resultado.origem;
        let texto = 'Entrega: ' +
            formatarCentavosEquipe(resultado.frete_centavos);
        if (frete.base_centavos !== undefined && frete.base_centavos !== null &&
            frete.por_km_centavos !== undefined && frete.por_km_centavos !== null && km) {
            texto += ' — ' + formatarCentavosEquipe(frete.base_centavos) +
                ' de base + ' + km + ' × ' +
                formatarCentavosEquipe(frete.por_km_centavos) +
                ', a partir ' + origem;
        } else if (km) {
            texto += ' — calculado pela distância de ' + km +
                ' a partir ' + origem;
        }
        texto += '.';
        if (resultado.prazo_min) {
            texto += ' Prazo estimado de ' + resultado.prazo_min + ' min.';
        }
        return texto;
    }

    function centavosParaCampo(centavos) {
        return centavos === null || centavos === undefined
            ? '' : (Number(centavos) / 100).toFixed(2);
    }

    // Aceita "8", "8,00" e "8.00"; devolve centavos ou null.
    function campoParaCentavos(valor) {
        const texto = String(valor || '').trim().replace(',', '.');
        if (!texto) return null;
        const numero = Number(texto);
        if (!Number.isFinite(numero) || numero < 0) return null;
        return Math.round(numero * 100);
    }

    async function carregarConfigEntregas() {
        const consulta = document.getElementById('retirada-consulta');
        const estado = document.getElementById('config-entregas-estado');
        try {
            const resultado = await chamarApi(
                '/api/admin/entregas/config', { method: 'GET' });
            const retirada = resultado.retirada || {};
            const frete = resultado.frete || {};

            const campoAtiva = document.getElementById('retirada-ativa');
            const campoOrientacao = document.getElementById('retirada-orientacao');
            if (campoAtiva) campoAtiva.value = retirada.ativa === false ? 'false' : 'true';
            if (campoOrientacao) campoOrientacao.value = retirada.orientacao || '';
            if (consulta) {
                consulta.replaceChildren(
                    criarElemento('p', null,
                        retirada.ativa === false
                            ? 'Retirada desativada no momento.'
                            : 'Retirada ativa · grátis.'),
                    criarElemento('p', null,
                        retirada.orientacao || 'Aguardar a confirmação da loja para retirar.')
                );
            }

            const campos = {
                'frete-base': centavosParaCampo(frete.base_centavos),
                'frete-por-km': centavosParaCampo(frete.por_km_centavos),
                'whatsapp-loja-entregas': resultado.whatsapp_loja || '',
                'loja-latitude': frete.loja_latitude === null ||
                    frete.loja_latitude === undefined ? '' : frete.loja_latitude,
                'loja-longitude': frete.loja_longitude === null ||
                    frete.loja_longitude === undefined ? '' : frete.loja_longitude
            };
            Object.entries(campos).forEach(([id, valor]) => {
                const campo = document.getElementById(id);
                if (campo) campo.value = valor;
            });

            // Funcionário só consulta: campos desabilitados,
            // mesmo que o HTML da página mude um dia.
            if (areaEsperada !== 'dono') {
                Object.keys(campos).forEach(id => {
                    const campo = document.getElementById(id);
                    if (campo) campo.disabled = true;
                });
            }
            if (estado) estado.textContent = '';
        } catch (erro) {
            if (consulta) {
                estadoVazio(consulta, 'Não foi possível carregar a retirada: ' + erro.message);
            }
            if (estado) {
                estado.textContent =
                    'Não foi possível carregar a configuração de entregas: ' + erro.message;
            }
        }
    }

    const formularioRetirada = document.getElementById('formulario-retirada');
    if (formularioRetirada) {
        formularioRetirada.addEventListener('submit', async evento => {
            evento.preventDefault();
            try {
                await chamarApi('/api/admin/entregas/config', {
                    method: 'PATCH',
                    body: JSON.stringify({
                        ativa: document.getElementById('retirada-ativa').value === 'true',
                        orientacao: document.getElementById('retirada-orientacao').value.trim() || null
                    })
                });
                mostrarMensagem('Retirada atualizada.', 'sucesso');
                await carregarConfigEntregas();
            } catch (erro) {
                mostrarMensagem(erro.message, 'erro');
            }
        });
    }

    const formularioFreteKm = document.getElementById('formulario-frete-km');
    if (formularioFreteKm && areaEsperada === 'dono') {
        formularioFreteKm.addEventListener('submit', async evento => {
            evento.preventDefault();
            const baseCentavos = campoParaCentavos(
                document.getElementById('frete-base').value);
            const porKmCentavos = campoParaCentavos(
                document.getElementById('frete-por-km').value);
            if (baseCentavos === null || porKmCentavos === null) {
                mostrarMensagem(
                    'Informe o valor base e o valor por km do frete.', 'erro');
                return;
            }

            const dados = {
                frete_base_centavos: baseCentavos,
                frete_por_km_centavos: porKmCentavos
            };

            const whatsapp = document.getElementById('whatsapp-loja-entregas')
                .value.trim();
            if (whatsapp) {
                const digitos = whatsapp.replace(/\D/g, '');
                if (digitos.length < 10 || digitos.length > 15) {
                    mostrarMensagem(
                        'Informe o WhatsApp da loja com DDD, ou deixe em branco.', 'erro');
                    return;
                }
                dados.whatsapp_loja = digitos;
            }

            // Latitude/longitude: só vão no PATCH se preenchidas.
            const latitudeTexto = document.getElementById('loja-latitude')
                .value.trim().replace(',', '.');
            const longitudeTexto = document.getElementById('loja-longitude')
                .value.trim().replace(',', '.');
            if (latitudeTexto || longitudeTexto) {
                const latitude = Number(latitudeTexto);
                const longitude = Number(longitudeTexto);
                if (!latitudeTexto || !longitudeTexto ||
                    !Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
                    !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
                    mostrarMensagem(
                        'Informe latitude (-90 a 90) e longitude (-180 a 180) válidas, ou deixe as duas em branco.',
                        'erro');
                    return;
                }
                dados.loja_latitude = latitude;
                dados.loja_longitude = longitude;
            }

            const botao = document.getElementById('botao-salvar-frete-km');
            if (botao) botao.disabled = true;
            try {
                await chamarApi('/api/admin/entregas/config', {
                    method: 'PATCH',
                    body: JSON.stringify(dados)
                });
                mostrarMensagem('Frete por quilômetro atualizado.', 'sucesso');
                await carregarConfigEntregas();
            } catch (erro) {
                mostrarMensagem(erro.message, 'erro');
            } finally {
                if (botao) botao.disabled = false;
            }
        });
    }

    const formularioSimularCep = document.getElementById('formulario-simular-cep');
    if (formularioSimularCep) {
        const campoSimularCep = document.getElementById('simular-cep');
        if (window.DengoCep) {
            window.DengoCep.ligarCampo(campoSimularCep, {}, {
                contexto: 'local',
                aoErro: (codigo, mensagem) => {
                    document.getElementById('resultado-simulacao-cep')
                        .textContent = mensagem;
                }
            });
        }
        formularioSimularCep.addEventListener('submit', async evento => {
            evento.preventDefault();
            const cep = campoSimularCep.value.replace(/\D/g, '');
            const caixa = document.getElementById('resultado-simulacao-cep');
            if (cep.length !== 8) {
                caixa.textContent = window.DengoCep
                    ? window.DengoCep.mensagemErro('cep_incompleto')
                    : 'Confira o CEP: são 8 dígitos, no formato 00000-000.';
                campoSimularCep.focus();
                return;
            }
            caixa.textContent = 'Calculando frete…';
            try {
                const resultado = await chamarApi('/api/entregas/cotar', {
                    method: 'POST',
                    body: JSON.stringify({ cep })
                });
                caixa.textContent = resultado.atende
                    ? textoComposicaoFreteEquipe(resultado)
                    : ((window.DengoCep && window.DengoCep
                        .mensagemErro(
                            resultado.codigo || resultado.code,
                            'local')) ||
                       resultado.mensagem || resultado.erro ||
                       'A entrega local não atende este CEP. ' +
                       'Retirada no Shopping Barra ou envio ' +
                       'nacional pelos Correios PAC/SEDEX quando ' +
                       'ativado.');
            } catch (erro) {
                const codigo = erro.dados &&
                    (erro.dados.codigo || erro.dados.code);
                caixa.textContent =
                    (window.DengoCep && window.DengoCep
                        .mensagemErro(codigo, 'local')) ||
                    erro.message;
            }
        });
    }

    /* ---------- Envio nacional (Correios PAC/SEDEX) ----------
       GET/PUT /api/admin/entregas/correios { ativo, provedor,
       cep_origem, dias_preparo, taxa_embalagem_centavos,
       integracao_configurada, status_integracao }.
       A loja ainda não tem contrato próprio: o provedor pode
       ser um intermediador (ex.: Frenet, escolha pendente) ou
       Correios direto no futuro. Status honesto, sem segredo
       nesta tela e sem criar conta pela proprietária. */
    function textoStatusCorreios(config) {
        if (!config) {
            return 'Envio nacional aguardando conexão com a ' +
                'Frenet (sem token/configuração no servidor).';
        }
        const provedor = config.provedor === 'intermediador'
            ? 'Frenet (intermediador, sem mensalidade)'
            : config.provedor === 'correios_direto'
                ? 'Correios direto (contrato próprio)'
                : null;
        if (config.integracao_configurada) {
            return 'Conectado' +
                (provedor ? ' via ' + provedor : '') +
                (config.ativo
                    ? ': envio nacional ativado no checkout.'
                    : ': envio nacional desativado no checkout.');
        }
        return 'Aguardando conexão: ' +
            (provedor || 'Frenet (intermediador, sem mensalidade)') +
            ' ainda sem token/configuração no servidor. O ' +
            'checkout mostra o envio nacional indisponível até ' +
            'a conexão ficar pronta.';
    }

    async function carregarConfigCorreios() {
        const status = document.getElementById('correios-status');
        if (!status) return;
        try {
            const resultado = await chamarApi(
                '/api/admin/entregas/correios', { method: 'GET' });
            const config = resultado.correios || resultado || {};
            status.textContent = textoStatusCorreios(config);
            if (areaEsperada === 'dono') {
                document.getElementById('correios-ativo').value =
                    config.ativo ? 'true' : 'false';
                document.getElementById('correios-provedor').value =
                    config.provedor === 'correios_direto'
                        ? 'correios_direto' : 'intermediador';
                document.getElementById('correios-cep-origem').value =
                    config.cep_origem
                        ? mascaraCepEquipe(config.cep_origem) : '';
                document.getElementById('correios-dias-preparo')
                    .value = config.dias_preparo === null ||
                        config.dias_preparo === undefined
                        ? '' : config.dias_preparo;
                document.getElementById('correios-taxa-embalagem')
                    .value = config.taxa_embalagem_centavos
                        ? centavosParaCampo(
                            config.taxa_embalagem_centavos)
                        : '';
            }
        } catch (erro) {
            status.textContent =
                'Envio nacional aguardando conexão com a Frenet ' +
                '(sem token/configuração no servidor); o ' +
                'checkout mostra o envio nacional indisponível.';
        }
    }

    const formularioCorreios =
        document.getElementById('formulario-correios');
    if (formularioCorreios && areaEsperada === 'dono') {
        if (window.DengoCep) {
            window.DengoCep.ligarCampo(
                document.getElementById('correios-cep-origem'),
                {}, {
                    aoErro: (codigo, mensagem) => {
                        document.getElementById('correios-retorno')
                            .textContent = mensagem;
                    }
                });
        }
        formularioCorreios.addEventListener('submit', async evento => {
            evento.preventDefault();
            const retorno =
                document.getElementById('correios-retorno');
            retorno.textContent = '';
            const ativo = document.getElementById('correios-ativo')
                .value === 'true';
            const provedor =
                document.getElementById('correios-provedor').value;
            const cepOrigem = somenteDigitosEquipe(
                document.getElementById('correios-cep-origem').value);
            const diasTexto = document.getElementById(
                'correios-dias-preparo').value.trim();
            const diasPreparo = diasTexto === ''
                ? null : Number(diasTexto);
            const taxaTexto = document.getElementById(
                'correios-taxa-embalagem').value.trim();
            const taxaCentavos = taxaTexto === ''
                ? null : campoParaCentavos(taxaTexto);
            function recusar(mensagem, id) {
                retorno.textContent = mensagem;
                mostrarMensagem(mensagem, 'erro');
                if (id) document.getElementById(id).focus();
            }
            if (cepOrigem && cepOrigem.length !== 8) {
                recusar(window.DengoCep
                    ? window.DengoCep.mensagemErro('cep_incompleto')
                    : 'Confira o CEP de origem: são 8 dígitos, ' +
                      'ou deixe em branco.', 'correios-cep-origem');
                return;
            }
            if (cepOrigem && window.DengoCep) {
                try {
                    await window.DengoCep.buscar(cepOrigem);
                } catch (erroCep) {
                    if (erroCep.codigo === 'cep_nao_encontrado') {
                        recusar(window.DengoCep.mensagemErro(
                            'cep_nao_encontrado'),
                            'correios-cep-origem');
                        return;
                    }
                    /* Consulta indisponível não trava salvar:
                       a Frenet confere na conexão. */
                }
            }
            if (diasPreparo !== null &&
                (!Number.isInteger(diasPreparo) || diasPreparo < 0)) {
                recusar('Informe os dias de preparo como número ' +
                    'inteiro a partir de zero, ou deixe em branco.',
                    'correios-dias-preparo');
                return;
            }
            if (taxaTexto && taxaCentavos === null) {
                recusar('Informe a taxa de embalagem em reais ' +
                    '(ex.: 2,00), ou deixe em branco.',
                    'correios-taxa-embalagem');
                return;
            }
            const botao = document.getElementById(
                'botao-salvar-correios');
            botao.disabled = true;
            try {
                await chamarApi('/api/admin/entregas/correios', {
                    method: 'PUT',
                    body: JSON.stringify({
                        ativo,
                        provedor: provedor || 'intermediador',
                        cep_origem: cepOrigem || null,
                        dias_preparo: diasPreparo,
                        taxa_embalagem_centavos: taxaCentavos
                    })
                });
                mostrarMensagem(
                    'Envio nacional salvo. A ativação no checkout ' +
                    'depende da conexão do provedor ficar pronta.',
                    'sucesso');
                await carregarConfigCorreios();
            } catch (erro) {
                retorno.textContent =
                    'Não foi possível salvar: ' + erro.message;
                mostrarMensagem(erro.message, 'erro');
            } finally {
                botao.disabled = false;
            }
        });
    }

    /* Código de rastreio do pedido Correios: funcionário
       opera (informa/atualiza), link oficial só com código
       no formato válido. PATCH /api/admin/pedidos/:id/rastreio */
    function montarRastreioPedido(pedido) {
        const caixa = criarElemento('div', 'rastreio-pedido');
        const codigoAtual = String(
            pedido.codigo_rastreio || '').trim().toUpperCase();
        if (codigoAtual) {
            const linha = criarElemento('p', null,
                'Código de rastreio: ' + codigoAtual + ' ');
            if (/^[A-Z]{2}\d{9}[A-Z]{2}$/.test(codigoAtual)) {
                const ancora = criarElemento('a', null,
                    'Rastrear nos Correios');
                ancora.href =
                    'https://rastreamento.correios.com.br/app/' +
                    'index.php?objeto=' +
                    encodeURIComponent(codigoAtual);
                ancora.target = '_blank';
                ancora.rel = 'noopener noreferrer';
                linha.appendChild(ancora);
            }
            caixa.appendChild(linha);
        } else {
            caixa.appendChild(criarElemento('p', 'ajuda',
                'Sem código de rastreio ainda. Ao postar, ' +
                'informe o código para o cliente acompanhar.'));
        }
        const linhaForm = criarElemento('div', 'form-link-consulta');
        const rotulo = criarElemento('label', null,
            'Código de rastreio');
        const campo = document.createElement('input');
        campo.maxLength = 20;
        campo.placeholder = 'Ex.: AA123456789BR';
        campo.value = codigoAtual;
        campo.setAttribute('aria-label',
            'Código de rastreio do pedido #' + pedido.id);
        rotulo.appendChild(campo);
        const botao = criarElemento('button', 'botao secundario',
            codigoAtual ? 'Atualizar rastreio' : 'Salvar rastreio');
        botao.type = 'button';
        botao.addEventListener('click', async () => {
            const codigo = campo.value.trim().toUpperCase();
            if (!/^[A-Z]{2}\d{9}[A-Z]{2}$/.test(codigo)) {
                mostrarMensagem(
                    'Confira o código de rastreio: formato ' +
                    'AA123456789BR (2 letras, 9 números, 2 letras).',
                    'erro');
                campo.focus();
                return;
            }
            botao.disabled = true;
            try {
                await chamarApi(
                    '/api/admin/pedidos/' +
                        encodeURIComponent(pedido.id) + '/rastreio',
                    { method: 'PATCH',
                      body: JSON.stringify(
                          { codigo_rastreio: codigo }) });
                mostrarMensagem(
                    'Rastreio do pedido #' + pedido.id + ' salvo.',
                    'sucesso');
                await Promise.all([
                    carregarPedidosAdmin(),
                    carregarPedidosAguardando()
                ]);
            } catch (erro) {
                mostrarMensagem(
                    'Não foi possível salvar o rastreio: ' +
                    erro.message, 'erro');
                botao.disabled = false;
            }
        });
        linhaForm.append(rotulo, botao);
        caixa.appendChild(linhaForm);
        return caixa;
    }

    // ---------- Serviços e preços por porte ----------

    // Porte pelo peso: pequeno até 10 kg, médio até 25 kg,
    // grande acima de 25 kg (mesma regra do agendamento).
    // Preço de porte null = a loja não atende aquele porte.
    const PORTES_SERVICO = [
        ['preco_pequeno_centavos', 'Pequeno (até 10 kg)'],
        ['preco_medio_centavos', 'Médio (até 25 kg)'],
        ['preco_grande_centavos', 'Grande (acima de 25 kg)']
    ];

    const ROTULOS_ESPECIE_SERVICO = {
        caes: 'Cães', gatos: 'Gatos', caes_e_gatos: 'Cães e gatos'
    };

    const ROTULOS_COBRADO_POR = {
        atendimento: 'Atendimento', diaria: 'Diária', sessao: 'Sessão'
    };

    const SUFIXO_COBRADO_POR = { diaria: '/diária', sessao: '/sessão' };

    function formatarPrecoServico(centavos, servico) {
        // Zero ou negativo é "sem preço", não R$ 0,00: era isso
        // que fazia a consulta aparecer zerada quando o valor
        // gravado era 0 em vez de null.
        if (centavos === null || centavos === undefined ||
            !(Number(centavos) > 0)) return null;
        const valor = formatarCentavosEquipe(centavos) +
            (SUFIXO_COBRADO_POR[servico.cobrado_por] || '');
        return servico.a_partir_de ? 'a partir de ' + valor : valor;
    }

    // Linhas de preço: fixo e/ou portes atendidos (null omitido).
    function linhasPrecoServico(servico) {
        const linhas = [];
        const fixo = formatarPrecoServico(servico.preco_fixo_centavos, servico);
        if (fixo) linhas.push('Preço fixo: ' + fixo);
        PORTES_SERVICO.forEach(([campo, rotulo]) => {
            const preco = formatarPrecoServico(servico[campo], servico);
            if (preco) linhas.push(rotulo + ': ' + preco);
        });
        return linhas.length ? linhas : ['Sem preço cadastrado'];
    }

    function montarCartaoServico(servico) {
        const cartao = criarElemento('article',
            'item servico-item' +
            (servico.ativo === false ? ' servico-inativo' : ''));
        const cabecalho = criarElemento('div', 'titulo-linha');
        cabecalho.appendChild(criarElemento('h4', null, servico.nome || 'Serviço'));
        cabecalho.appendChild(criarElemento('span',
            'status ' + (servico.ativo === false ? 'status-cancelado' : 'status-confirmado'),
            servico.ativo === false ? 'Inativo' : 'Ativo'));
        cartao.appendChild(cabecalho);

        const meta = [
            ROTULOS_ESPECIE_SERVICO[servico.especie] || servico.especie,
            'Cobrado por ' +
                (ROTULOS_COBRADO_POR[servico.cobrado_por] || servico.cobrado_por || 'atendimento')
                    .toLowerCase(),
            servico.duracao_min ? servico.duracao_min + ' min' : null
        ].filter(Boolean).join(' · ');
        cartao.appendChild(criarElemento('p', null, meta));

        if (servico.descricao) {
            cartao.appendChild(criarElemento('p', null, servico.descricao));
        }

        const precos = criarElemento('ul', 'servico-precos');
        linhasPrecoServico(servico).forEach(linha => {
            precos.appendChild(criarElemento('li', null, linha));
        });
        cartao.appendChild(precos);

        const futuros = Number(servico.agendamentos_futuros) || 0;
        if (futuros > 0) {
            cartao.appendChild(criarElemento('p', 'ajuda',
                futuros === 1
                    ? '1 agendamento futuro marcado neste serviço.'
                    : futuros +
                      ' agendamentos futuros marcados neste serviço.'));
        }
        if (servico.ativo === false) {
            cartao.appendChild(criarElemento('p', 'ajuda',
                'Inativo: fora do site, do Universo de cuidados, ' +
                'do Clube e do agendamento. Os agendamentos já ' +
                'marcados continuam valendo.'));
        }

        // Funcionário só consulta: sem botões de alteração.
        // A API também recusa POST/PATCH/DELETE dele (403).
        if (areaEsperada !== 'dono') {
            cartao.appendChild(criarElemento('p', 'ajuda',
                'Somente o proprietário pode alterar'));
            return cartao;
        }
        const acoes = criarElemento('div', 'acoes');
        const botaoEditar = criarElemento(
            'button', 'botao secundario', 'Editar');
        botaoEditar.type = 'button';
        botaoEditar.addEventListener('click',
            () => preencherFormularioServico(servico));
        acoes.appendChild(botaoEditar);

        const botaoStatus = criarElemento('button',
            'botao secundario',
            servico.ativo === false ? 'Reativar' : 'Inativar');
        botaoStatus.type = 'button';
        botaoStatus.addEventListener('click',
            () => alterarStatusServico(servico, botaoStatus));
        acoes.appendChild(botaoStatus);

        const botaoExcluir = criarElemento(
            'button', 'botao perigo', 'Excluir');
        botaoExcluir.type = 'button';
        botaoExcluir.addEventListener('click',
            () => excluirServico(servico, botaoExcluir));
        acoes.appendChild(botaoExcluir);
        cartao.appendChild(acoes);
        return cartao;
    }

    async function carregarServicosAdmin() {
        const lista = document.getElementById('lista-servicos');
        if (!lista) return;
        estadoVazio(lista, 'Carregando serviços…');
        try {
            const resultado = await chamarApi('/api/admin/servicos', { method: 'GET' });
            const servicos = resultado.servicos || [];
            if (!servicos.length) {
                estadoVazio(lista, 'Nenhum serviço cadastrado ainda.');
                return;
            }
            lista.replaceChildren(...servicos.map(montarCartaoServico));
        } catch (erro) {
            estadoVazio(lista, 'Não foi possível carregar os serviços: ' + erro.message);
        }
    }

    async function alterarStatusServico(servico, botao) {
        const ativar = servico.ativo === false;
        const nome = servico.nome || 'este serviço';
        const futuros = Number(servico.agendamentos_futuros) || 0;
        const paragrafos = ativar
            ? ['"' + nome + '" volta a aparecer no site, no ' +
               'Universo de cuidados, no Clube e no agendamento.']
            : ['"' + nome + '" sai do site, do Universo de ' +
               'cuidados, do Clube e do agendamento. Você pode ' +
               'reativar quando quiser.'];
        if (!ativar && futuros > 0) {
            paragrafos.push(futuros === 1
                ? 'Atenção: 1 agendamento futuro continua marcado ' +
                  'neste serviço e não é cancelado ao inativar.'
                : 'Atenção: ' + futuros + ' agendamentos futuros ' +
                  'continuam marcados neste serviço e não são ' +
                  'cancelados ao inativar.');
        }
        const confirmado = await confirmarDialogoEquipe({
            titulo: (ativar ? 'Reativar ' : 'Inativar ') + nome + '?',
            paragrafos,
            rotuloConfirmar: ativar ? 'Reativar serviço'
                : 'Inativar serviço'
        });
        if (!confirmado) return;
        botao.disabled = true;
        try {
            const resultado = await chamarApi(
                '/api/admin/servicos/' +
                    encodeURIComponent(servico.id) + '/status',
                { method: 'PATCH',
                  body: JSON.stringify({ ativo: ativar }) });
            const futurosResposta = Number(
                (resultado.servico &&
                    resultado.servico.agendamentos_futuros) ??
                resultado.agendamentos_futuros) || 0;
            let aviso = ativar
                ? 'Serviço "' + nome + '" reativado.'
                : 'Serviço "' + nome + '" inativado.';
            if (!ativar && futurosResposta > 0) {
                aviso += futurosResposta === 1
                    ? ' 1 agendamento futuro continua marcado.'
                    : ' ' + futurosResposta +
                      ' agendamentos futuros continuam marcados.';
            }
            mostrarMensagem(aviso, 'sucesso');
            await carregarServicosAdmin();
        } catch (erro) {
            mostrarMensagem(
                'Não foi possível ' +
                (ativar ? 'reativar' : 'inativar') + ' "' + nome +
                '": ' + erro.message, 'erro');
            botao.disabled = false;
        }
    }

    async function excluirServico(servico, botao) {
        const nome = servico.nome || 'este serviço';
        const confirmado = await confirmarDialogoEquipe({
            titulo: 'Excluir ' + nome + '?',
            paragrafos: [
                'O serviço "' + nome + '" some da loja: sai do ' +
                'site, do Universo de cuidados, do Clube, do ' +
                'agendamento e desta lista, e não volta pela ' +
                'lista (para oferecer de novo, cadastre outra vez).',
                'O histórico é preservado: agendamentos e ' +
                'registros antigos continuam guardados.',
                'Se a ideia é só pausar, prefira Inativar, que ' +
                'pode ser desfeito com Reativar.'
            ],
            rotuloConfirmar: 'Excluir serviço',
            perigo: true
        });
        if (!confirmado) return;
        botao.disabled = true;
        try {
            await chamarApi(
                '/api/admin/servicos/' +
                    encodeURIComponent(servico.id),
                { method: 'DELETE' });
            mostrarMensagem(
                'Serviço "' + nome + '" excluído.', 'sucesso');
            if (document.getElementById('servico-id') &&
                document.getElementById('servico-id').value ===
                    String(servico.id)) {
                limparFormularioServico();
            }
            await carregarServicosAdmin();
        } catch (erro) {
            const futuros = Number(
                erro.dados && erro.dados.agendamentos_futuros) || 0;
            if (erro.status === 409 && futuros > 0) {
                mostrarMensagem(
                    'Não foi possível excluir "' + nome + '": ' +
                    (futuros === 1
                        ? 'há 1 agendamento futuro marcado nele. '
                        : 'há ' + futuros +
                          ' agendamentos futuros marcados nele. ') +
                    'Cancele ou remarque esses agendamentos, ou ' +
                    'inative o serviço por enquanto.', 'erro');
            } else {
                mostrarMensagem(
                    'Não foi possível excluir "' + nome + '": ' +
                    erro.message, 'erro');
            }
            botao.disabled = false;
        }
    }

    // ----- Formulário Novo/Editar serviço (só existe no dono) -----

    function reaisParaCentavos(texto) {
        const limpo = String(texto || '').trim();
        if (limpo === '') return null;
        // Aceita "60", "60,50", "60.50" e "1.234,56".
        const valor = /^\d+\.\d{1,2}$/.test(limpo)
            ? Number(limpo)
            : Number(limpo.replace(/\./g, '').replace(',', '.'));
        if (!Number.isFinite(valor) || valor < 0) return undefined;
        return Math.round(valor * 100);
    }

    function centavosParaInput(centavos) {
        return centavos === null || centavos === undefined
            ? ''
            : (centavos / 100).toFixed(2).replace('.', ',');
    }

    const CAMPOS_PRECO_SERVICO = [
        ['preco_pequeno_centavos', 'servico-preco-pequeno'],
        ['preco_medio_centavos', 'servico-preco-medio'],
        ['preco_grande_centavos', 'servico-preco-grande'],
        ['preco_fixo_centavos', 'servico-preco-fixo']
    ];

    // ----- Foto do serviço (só proprietário) -----
    // Foto carregada fica aqui como data URL comprimida; a
    // URL https digitada fica no campo. Ao salvar, vale a
    // URL se houver, senão a foto carregada, senão null
    // (sem foto / foto removida).
    let fotoServicoAtual = null;

    const PATA_SERVICO_EQUIPE_SVG = '<svg class="icone-svg" viewBox="0 0 24 24" ' +
        'fill="currentColor" aria-hidden="true" focusable="false">' +
        '<circle cx="5.5" cy="10" r="2.2"/><circle cx="9.5" cy="5.8" r="2.4"/>' +
        '<circle cx="14.5" cy="5.8" r="2.4"/><circle cx="18.5" cy="10" r="2.2"/>' +
        '<path d="M12 11.5c3.2 0 5.8 2.6 5.8 5.2 0 1.9-1.5 3.1-3.4 3.1' +
        '-.9 0-1.5-.3-2.4-.3s-1.5.3-2.4.3c-1.9 0-3.4-1.2-3.4-3.1' +
        '0-2.6 2.6-5.2 5.8-5.2z"/></svg>';

    // Só https ou data URL de imagem dentro do limite do
    // backend; qualquer outra coisa nunca vira src nem é
    // enviada (javascript:, data:text etc. ficam de fora).
    function imagemServicoValida(valor) {
        if (typeof valor !== 'string') return null;
        const limpo = valor.trim();
        if (!limpo || limpo.length > 400000) return null;
        if (/[\s<>"'`]/.test(limpo)) return null;
        if (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(limpo)) {
            return limpo;
        }
        try {
            const analisada = new URL(limpo);
            return analisada.protocol === 'https:' ? limpo : null;
        } catch (erro) {
            return null;
        }
    }

    function fotoServicoEscolhida() {
        const campoUrl = document.getElementById('servico-imagem-url');
        const url = campoUrl ? campoUrl.value.trim() : '';
        if (url) return imagemServicoValida(url);
        return imagemServicoValida(fotoServicoAtual);
    }

    function atualizarPreviaFotoServico() {
        const previa = document.getElementById('servico-foto-previa');
        if (!previa) return;
        const foto = fotoServicoEscolhida();
        previa.replaceChildren();
        if (foto) {
            const imagem = document.createElement('img');
            imagem.src = foto;
            const nome = document.getElementById('servico-nome');
            imagem.alt = 'Foto do serviço' +
                (nome && nome.value.trim() ? ' ' + nome.value.trim() : '');
            previa.appendChild(imagem);
        } else {
            previa.innerHTML = PATA_SERVICO_EQUIPE_SVG;
        }
        const carregar = document.getElementById('botao-carregar-foto-servico');
        if (carregar) {
            carregar.textContent = foto ? 'Trocar foto' : 'Carregar foto';
        }
        const remover = document.getElementById('botao-remover-foto-servico');
        const campoUrl = document.getElementById('servico-imagem-url');
        if (remover) {
            remover.hidden = !foto &&
                !(campoUrl && campoUrl.value.trim()) && !fotoServicoAtual;
        }
    }

    function mostrarErroFotoServico(mensagem) {
        const erro = document.getElementById('servico-foto-erro');
        if (erro) erro.textContent = mensagem || '';
    }

    // Igual à foto do pet: lado maior ~512px, JPEG, reduzindo
    // até caber no limite que o backend aceita.
    async function comprimirFotoServico(arquivo) {
        const bitmap = await createImageBitmap(arquivo);
        let lado = 512;
        let qualidade = 0.82;
        let dataUrl = '';
        try {
            for (let tentativa = 0; tentativa < 6; tentativa++) {
                const escala = Math.min(1, lado / Math.max(bitmap.width, bitmap.height));
                const canvas = document.createElement('canvas');
                canvas.width = Math.max(1, Math.round(bitmap.width * escala));
                canvas.height = Math.max(1, Math.round(bitmap.height * escala));
                canvas.getContext('2d').drawImage(
                    bitmap, 0, 0, canvas.width, canvas.height);
                dataUrl = canvas.toDataURL('image/jpeg', qualidade);
                if (dataUrl.length <= 380 * 1024) break;
                lado = Math.round(lado * 0.75);
                qualidade = Math.max(0.5, qualidade - 0.12);
            }
        } finally {
            if (bitmap.close) bitmap.close();
        }
        if (!imagemServicoValida(dataUrl)) {
            throw new Error('foto grande demais');
        }
        return dataUrl;
    }

    function limparFormularioServico() {
        const formulario = document.getElementById('formulario-servico');
        if (!formulario) return;
        formulario.reset();
        formulario.hidden = true;
        document.getElementById('servico-id').value = '';
        document.getElementById('titulo-formulario-servico').textContent = 'Novo serviço';
        document.getElementById('botao-salvar-servico').textContent = 'Salvar serviço';
        document.getElementById('servico-ativo').checked = true;
        document.getElementById('servico-retorno').textContent = '';
        fotoServicoAtual = null;
        mostrarErroFotoServico('');
        atualizarPreviaFotoServico();
    }

    function preencherFormularioServico(servico) {
        const formulario = document.getElementById('formulario-servico');
        if (!formulario) return;
        formulario.hidden = false;
        document.getElementById('titulo-formulario-servico').textContent = 'Editar serviço';
        document.getElementById('servico-id').value = servico.id;
        document.getElementById('servico-nome').value = servico.nome || '';
        document.getElementById('servico-cobrado-por').value =
            ROTULOS_COBRADO_POR[servico.cobrado_por] ? servico.cobrado_por : 'atendimento';
        document.getElementById('servico-especie').value =
            ROTULOS_ESPECIE_SERVICO[servico.especie] ? servico.especie : 'caes_e_gatos';
        document.getElementById('servico-duracao').value =
            servico.duracao_min === null || servico.duracao_min === undefined
                ? '' : servico.duracao_min;
        CAMPOS_PRECO_SERVICO.forEach(([campo, id]) => {
            document.getElementById(id).value = centavosParaInput(servico[campo]);
        });
        document.getElementById('servico-descricao').value = servico.descricao || '';
        document.getElementById('servico-a-partir-de').checked = Boolean(servico.a_partir_de);
        document.getElementById('servico-ativo').checked = servico.ativo !== false;
        document.getElementById('servico-retorno').textContent = '';
        document.getElementById('botao-salvar-servico').textContent = 'Salvar serviço';
        // Foto existente pré-preenche a prévia: data URL fica
        // guardada; URL https volta para o campo. Valor fora
        // do contrato é ignorado (não vira src nem reenvia).
        const fotoExistente = imagemServicoValida(servico.imagem_url);
        fotoServicoAtual = fotoExistente &&
            fotoExistente.startsWith('data:image/') ? fotoExistente : null;
        document.getElementById('servico-imagem-url').value =
            fotoExistente && !fotoServicoAtual ? fotoExistente : '';
        mostrarErroFotoServico('');
        atualizarPreviaFotoServico();
        formulario.scrollIntoView({ behavior: 'smooth', block: 'start' });
        document.getElementById('servico-nome').focus();
    }

    const formularioServico = document.getElementById('formulario-servico');
    if (formularioServico && areaEsperada === 'dono') {
        document.getElementById('botao-novo-servico').addEventListener('click', () => {
            limparFormularioServico();
            formularioServico.hidden = false;
            formularioServico.scrollIntoView({ behavior: 'smooth', block: 'start' });
            document.getElementById('servico-nome').focus();
        });
        document.getElementById('botao-cancelar-servico')
            .addEventListener('click', limparFormularioServico);

        const arquivoFotoServico =
            document.getElementById('servico-foto-arquivo');
        document.getElementById('botao-carregar-foto-servico')
            .addEventListener('click', () => arquivoFotoServico.click());
        arquivoFotoServico.addEventListener('change', async () => {
            const escolhido = arquivoFotoServico.files &&
                arquivoFotoServico.files[0];
            arquivoFotoServico.value = '';
            if (!escolhido) return;
            mostrarErroFotoServico('');
            try {
                fotoServicoAtual = await comprimirFotoServico(escolhido);
                document.getElementById('servico-imagem-url').value = '';
                atualizarPreviaFotoServico();
            } catch (erro) {
                // Mantém foto/URL anteriores e o restante digitado.
                mostrarErroFotoServico(
                    'Não foi possível usar esta foto. Tente outra ' +
                    'imagem JPEG, PNG ou WebP.');
                atualizarPreviaFotoServico();
            }
        });
        document.getElementById('botao-remover-foto-servico')
            .addEventListener('click', () => {
                fotoServicoAtual = null;
                document.getElementById('servico-imagem-url').value = '';
                mostrarErroFotoServico('');
                atualizarPreviaFotoServico();
            });
        document.getElementById('servico-imagem-url')
            .addEventListener('input', atualizarPreviaFotoServico);
        atualizarPreviaFotoServico();

        formularioServico.addEventListener('submit', async evento => {
            evento.preventDefault();
            const retorno = document.getElementById('servico-retorno');
            retorno.textContent = '';

            const nome = document.getElementById('servico-nome').value.trim();
            if (!nome) {
                retorno.textContent = 'Informe o nome do serviço.';
                document.getElementById('servico-nome').focus();
                return;
            }

            const dados = {
                nome,
                descricao: document.getElementById('servico-descricao').value.trim() || null,
                especie: document.getElementById('servico-especie').value,
                cobrado_por: document.getElementById('servico-cobrado-por').value,
                a_partir_de: document.getElementById('servico-a-partir-de').checked,
                ativo: document.getElementById('servico-ativo').checked
            };

            for (const [campo, id] of CAMPOS_PRECO_SERVICO) {
                const campoInput = document.getElementById(id);
                const centavos = reaisParaCentavos(campoInput.value);
                if (centavos === undefined) {
                    retorno.textContent =
                        'Informe preços válidos em reais (ex.: 60,00) ou deixe em branco.';
                    campoInput.focus();
                    return;
                }
                dados[campo] = centavos;
            }
            if (CAMPOS_PRECO_SERVICO.every(([campo]) => dados[campo] === null)) {
                retorno.textContent =
                    'Informe ao menos um preço: por porte ou o preço fixo.';
                return;
            }

            const duracaoTexto = document.getElementById('servico-duracao').value.trim();
            const duracao = duracaoTexto === '' ? null : Number(duracaoTexto);
            if (duracao !== null && (!Number.isInteger(duracao) || duracao <= 0)) {
                retorno.textContent =
                    'A duração precisa ser um número inteiro de minutos, ou ficar em branco.';
                document.getElementById('servico-duracao').focus();
                return;
            }
            dados.duracao_min = duracao;

            const urlFoto = document.getElementById('servico-imagem-url')
                .value.trim();
            if (urlFoto && !imagemServicoValida(urlFoto)) {
                retorno.textContent =
                    'A URL da foto precisa ser um endereço https válido, ' +
                    'ou deixe o campo em branco.';
                document.getElementById('servico-imagem-url').focus();
                return;
            }
            // null remove a foto; erro da API mantém tudo como está.
            dados.imagem_url = fotoServicoEscolhida();

            const id = document.getElementById('servico-id').value;
            const botaoSalvar = document.getElementById('botao-salvar-servico');
            botaoSalvar.disabled = true;
            botaoSalvar.textContent = 'Salvando…';
            try {
                await chamarApi(
                    id ? '/api/admin/servicos/' + encodeURIComponent(id)
                       : '/api/admin/servicos',
                    { method: id ? 'PATCH' : 'POST', body: JSON.stringify(dados) });
                mostrarMensagem(
                    id ? 'Serviço "' + nome + '" atualizado.'
                       : 'Serviço "' + nome + '" criado.',
                    'sucesso');
                limparFormularioServico();
                await carregarServicosAdmin();
            } catch (erro) {
                // Erro não apaga o digitado: formulário fica como está.
                retorno.textContent = 'Não foi possível salvar: ' + erro.message;
                mostrarMensagem(erro.message, 'erro');
            } finally {
                botaoSalvar.disabled = false;
                botaoSalvar.textContent = 'Salvar serviço';
            }
        });
    }

    // ---------- Veterinários da consulta ----------

    // Dentro da seção Equipe e acessos (07), junto dos
    // funcionários e dos acessos — saiu de Serviços, que
    // ficou só com os serviços e um aviso com atalho para
    // cá. Só a proprietária tem esta área: funcionário não
    // vê cadastro, WhatsApp, link, acesso nem dado clínico
    // de veterinário. A API também recusa alteração do
    // funcionário (403).
    let veterinariosCache = [];

    const DIAS_VETERINARIO_EQUIPE = {
        1: 'Segunda', 2: 'Terça', 3: 'Quarta',
        4: 'Quinta', 5: 'Sexta', 6: 'Sábado'
    };
    const DIAS_VETERINARIO_CURTO_EQUIPE = {
        1: 'Seg', 2: 'Ter', 3: 'Qua', 4: 'Qui', 5: 'Sex', 6: 'Sáb'
    };
    const HORAS_VETERINARIO_EQUIPE =
        [8, 9, 10, 11, 12, 13, 14, 15, 16, 17];

    function modalidadeVeterinarioEquipe(veterinario) {
        const modalidade = veterinario && veterinario.modalidade;
        return ['presencial', 'teleconsulta', 'ambos']
            .includes(modalidade) ? modalidade : 'presencial';
    }

    function rotuloModalidadeEquipe(veterinario) {
        const modalidade = modalidadeVeterinarioEquipe(veterinario);
        if (modalidade === 'teleconsulta') return 'Teleconsulta';
        if (modalidade === 'ambos') {
            return 'Presencial ou teleconsulta';
        }
        return 'Presencial';
    }

    function gradeHorariosEquipe(veterinario) {
        const horarios = (veterinario && veterinario.horarios) || {};
        const grade = {};
        Object.keys(DIAS_VETERINARIO_EQUIPE).forEach(dia => {
            const horas = Array.isArray(horarios[dia])
                ? [...new Set(horarios[dia].map(Number))]
                    .filter(hora => HORAS_VETERINARIO_EQUIPE
                        .includes(hora))
                    .sort((a, b) => a - b)
                : [];
            if (horas.length) grade[dia] = horas;
        });
        return grade;
    }

    /* Resumo da grade: {} vira o padrão seg–sáb 08h–17h. */
    function resumoHorariosEquipe(veterinario) {
        const grade = gradeHorariosEquipe(veterinario);
        const dias = Object.keys(grade);
        if (!dias.length) {
            return 'Segunda a sábado, inícios das 08h às 17h ' +
                '(horário padrão)';
        }
        const porHorario = new Map();
        dias.forEach(dia => {
            const chave = grade[dia].join(',');
            if (!porHorario.has(chave)) porHorario.set(chave, []);
            porHorario.get(chave).push(dia);
        });
        return [...porHorario.entries()]
            .map(([chave, diasDoGrupo]) => {
                const horas = chave.split(',').map(Number);
                const rotuloDias = diasDoGrupo.length === 6
                    ? 'Segunda a sábado'
                    : diasDoGrupo.map(dia =>
                        DIAS_VETERINARIO_CURTO_EQUIPE[dia]).join(', ');
                const seguidas = horas.every((hora, indice) =>
                    indice === 0 || hora === horas[indice - 1] + 1);
                const fmt = hora =>
                    String(hora).padStart(2, '0') + 'h';
                const rotuloHoras = seguidas && horas.length > 2
                    ? 'inícios das ' + fmt(horas[0]) + ' às ' +
                      fmt(horas[horas.length - 1])
                    : horas.map(fmt).join(', ');
                return rotuloDias + ': ' + rotuloHoras;
            }).join(' · ');
    }

    function montarCartaoVeterinario(veterinario) {
        const cartao = criarElemento('article', 'item veterinario-item');
        const cabecalho = criarElemento('div', 'titulo-linha');
        cabecalho.appendChild(criarElemento('h4', null,
            nomeExibicao(veterinario.nome) || 'Veterinário'));
        cabecalho.appendChild(criarElemento('span',
            'status ' + (veterinario.ativo === false
                ? 'status-cancelado' : 'status-confirmado'),
            veterinario.ativo === false ? 'Inativo' : 'Ativo'));
        cartao.appendChild(cabecalho);

        if (veterinario.especialidade) {
            cartao.appendChild(criarElemento('p', null,
                veterinario.especialidade));
        }

        const valor = Number(veterinario.valor_consulta_centavos);
        cartao.appendChild(criarElemento('p', 'veterinario-valor',
            valor > 0
                ? 'Valor da consulta: ' + formatarCentavosEquipe(valor)
                : 'Valor da consulta a confirmar pela loja'));
        cartao.appendChild(criarElemento('p', null,
            'Modalidade: ' + rotuloModalidadeEquipe(veterinario)));
        cartao.appendChild(criarElemento('p', null,
            'Horários: ' + resumoHorariosEquipe(veterinario)));
        if (veterinario.crmv) {
            cartao.appendChild(criarElemento('p', null,
                'CRMV: ' + veterinario.crmv));
        }
        if (areaEsperada === 'dono') {
            // WhatsApp, link padrão e acesso: só o proprietário
            // recebe esses campos da API e só ele os vê aqui.
            cartao.appendChild(criarElemento('p', null,
                'WhatsApp do veterinário: ' +
                (veterinario.whatsapp ||
                    'não cadastrado (necessário para criar o acesso)')));
            cartao.appendChild(criarElemento('p', null,
                'Link padrão da teleconsulta: ' +
                (veterinario.link_teleconsulta_padrao ||
                    'nenhum cadastrado')));
            cartao.appendChild(montarAcessoVeterinario(veterinario));
        }
        if (areaEsperada !== 'dono') {
            cartao.appendChild(criarElemento('p', 'ajuda',
                'Somente o proprietário pode alterar'));
        }

        if (areaEsperada === 'dono') {
            const acoes = criarElemento('div', 'acoes');
            const botaoEditar = criarElemento(
                'button', 'botao secundario', 'Editar');
            botaoEditar.type = 'button';
            botaoEditar.addEventListener('click', () =>
                preencherFormularioVeterinario(veterinario));
            acoes.appendChild(botaoEditar);

            if (veterinario.ativo === false) {
                const botaoReativar = criarElemento(
                    'button', 'botao secundario', 'Reativar');
                botaoReativar.type = 'button';
                botaoReativar.addEventListener('click', () =>
                    reativarVeterinario(veterinario));
                acoes.appendChild(botaoReativar);
            } else {
                const botaoDesativar = criarElemento(
                    'button', 'botao perigo', 'Desativar');
                botaoDesativar.type = 'button';
                botaoDesativar.addEventListener('click', () =>
                    desativarVeterinario(veterinario));
                acoes.appendChild(botaoDesativar);
            }
            cartao.appendChild(acoes);
        }
        return cartao;
    }

    async function carregarVeterinariosAdmin() {
        const lista = document.getElementById('lista-veterinarios');
        if (!lista || areaEsperada !== 'dono') return;
        estadoVazio(lista, 'Carregando veterinários…');
        try {
            const resultado = await chamarApi(
                '/api/admin/veterinarios', { method: 'GET' });
            veterinariosCache = resultado.veterinarios || [];
            if (!veterinariosCache.length) {
                estadoVazio(lista,
                    'Nenhum veterinário cadastrado ainda. Cadastre ' +
                    'os veterinários da loja para o cliente escolher ' +
                    'quem vai atender na consulta.');
                return;
            }
            lista.replaceChildren(
                ...veterinariosCache.map(montarCartaoVeterinario));
        } catch (erro) {
            estadoVazio(lista,
                'Não foi possível carregar os veterinários: ' +
                erro.message);
        }
    }

    async function desativarVeterinario(veterinario) {
        const nome = nomeExibicao(veterinario.nome) || 'este veterinário';
        if (!window.confirm(
            'Desativar ' + nome + '? Ele sai da escolha do cliente ' +
            'no agendamento, sem apagar as consultas já agendadas.')) {
            return;
        }
        try {
            await chamarApi(
                '/api/admin/veterinarios/' +
                    encodeURIComponent(veterinario.id),
                { method: 'DELETE' });
            mostrarMensagem(
                'Veterinário "' + nome + '" desativado.', 'sucesso');
            if (document.getElementById('veterinario-id') &&
                document.getElementById('veterinario-id').value ===
                    String(veterinario.id)) {
                limparFormularioVeterinario();
            }
            await carregarVeterinariosAdmin();
        } catch (erro) {
            mostrarMensagem(erro.message, 'erro');
        }
    }

    async function reativarVeterinario(veterinario) {
        const nome = nomeExibicao(veterinario.nome) || 'este veterinário';
        if (!window.confirm('Reativar ' + nome + '?')) return;
        try {
            await chamarApi(
                '/api/admin/veterinarios/' +
                    encodeURIComponent(veterinario.id),
                {
                    method: 'PATCH',
                    body: JSON.stringify({
                        nome: veterinario.nome,
                        especialidade: veterinario.especialidade || '',
                        valor_consulta_centavos:
                            veterinario.valor_consulta_centavos,
                        modalidade:
                            modalidadeVeterinarioEquipe(veterinario),
                        horarios: gradeHorariosEquipe(veterinario),
                        whatsapp: veterinario.whatsapp || null,
                        crmv: veterinario.crmv || null,
                        link_teleconsulta_padrao:
                            veterinario.link_teleconsulta_padrao || null,
                        ativo: true,
                        ordem: veterinario.ordem
                    })
                });
            mostrarMensagem(
                'Veterinário "' + nome + '" reativado.', 'sucesso');
            await carregarVeterinariosAdmin();
        } catch (erro) {
            mostrarMensagem(erro.message, 'erro');
        }
    }

    // ----- Grade de horários do formulário (só existe no dono) -----

    /* Monta seg–sáb com atalhos manhã/tarde/todos e caixas de
       hora 08h–17h. Tudo desmarcado = horário padrão. */
    function montarGradeHorariosVeterinario() {
        const caixa = document.getElementById('veterinario-horarios');
        if (!caixa || caixa.children.length) return;
        Object.keys(DIAS_VETERINARIO_EQUIPE).forEach(dia => {
            const linha = criarElemento('div', 'dia-horarios-veterinario');
            linha.appendChild(criarElemento('strong', null,
                DIAS_VETERINARIO_EQUIPE[dia]));
            const atalhos = criarElemento('span', 'atalhos-horarios');
            [['Manhã', [8, 9, 10, 11]],
             ['Tarde', [12, 13, 14, 15, 16, 17]],
             ['Todos', HORAS_VETERINARIO_EQUIPE],
             ['Limpar', []]].forEach(([rotulo, horas]) => {
                const botao = criarElemento(
                    'button', 'botao secundario atalho-horario', rotulo);
                botao.type = 'button';
                botao.addEventListener('click', () => {
                    linha.querySelectorAll('input[type="checkbox"]')
                        .forEach(caixaHora => {
                            caixaHora.checked =
                                horas.includes(Number(caixaHora.value));
                        });
                    atualizarResumoGradeVeterinario();
                });
                atalhos.appendChild(botao);
            });
            linha.appendChild(atalhos);
            const horasCaixa = criarElemento('span', 'horas-veterinario');
            HORAS_VETERINARIO_EQUIPE.forEach(hora => {
                const rotulo = criarElemento('label', 'hora-veterinario');
                const caixaHora = document.createElement('input');
                caixaHora.type = 'checkbox';
                caixaHora.value = String(hora);
                caixaHora.dataset.dia = dia;
                caixaHora.addEventListener('change',
                    atualizarResumoGradeVeterinario);
                rotulo.append(caixaHora, document.createTextNode(
                    String(hora).padStart(2, '0') + 'h'));
                horasCaixa.appendChild(rotulo);
            });
            linha.appendChild(horasCaixa);
            caixa.appendChild(linha);
        });
        const padrao = document.getElementById(
            'botao-horarios-padrao-veterinario');
        if (padrao) {
            padrao.addEventListener('click', () => {
                preencherGradeHorariosVeterinario({});
            });
        }
        atualizarResumoGradeVeterinario();
    }

    function preencherGradeHorariosVeterinario(horarios) {
        montarGradeHorariosVeterinario();
        const grade = gradeHorariosEquipe({ horarios });
        document.querySelectorAll(
            '#veterinario-horarios input[type="checkbox"]')
            .forEach(caixaHora => {
                caixaHora.checked = (grade[caixaHora.dataset.dia] || [])
                    .includes(Number(caixaHora.value));
            });
        atualizarResumoGradeVeterinario();
    }

    /* {} quando nada está marcado: o padrão seg–sáb 08h–17h. */
    function coletarGradeHorariosVeterinario() {
        const grade = {};
        document.querySelectorAll(
            '#veterinario-horarios input[type="checkbox"]:checked')
            .forEach(caixaHora => {
                const dia = caixaHora.dataset.dia;
                if (!grade[dia]) grade[dia] = [];
                grade[dia].push(Number(caixaHora.value));
            });
        Object.values(grade).forEach(horas =>
            horas.sort((a, b) => a - b));
        return grade;
    }

    function atualizarResumoGradeVeterinario() {
        const resumo = document.getElementById(
            'veterinario-horarios-resumo');
        if (!resumo) return;
        const grade = coletarGradeHorariosVeterinario();
        resumo.textContent = Object.keys(grade).length
            ? 'Horários escolhidos: ' +
              resumoHorariosEquipe({ horarios: grade }) +
              '. Dia sem horário marcado fica sem atendimento.'
            : 'Nenhum horário marcado: vale o padrão, segunda a ' +
              'sábado, inícios das 08h às 17h.';
    }

    // ----- Formulário Novo/Editar veterinário (só existe no dono) -----

    function definirModalidadeVeterinario(modalidade) {
        const valor = ['presencial', 'teleconsulta', 'ambos']
            .includes(modalidade) ? modalidade : 'presencial';
        document.querySelectorAll(
            'input[name="veterinario-modalidade"]')
            .forEach(opcao => { opcao.checked = opcao.value === valor; });
    }

    function lerModalidadeVeterinario() {
        const marcada = document.querySelector(
            'input[name="veterinario-modalidade"]:checked');
        return marcada ? marcada.value : 'presencial';
    }

    function limparFormularioVeterinario() {
        const formulario = document.getElementById('formulario-veterinario');
        if (!formulario) return;
        formulario.reset();
        formulario.hidden = true;
        const botaoNovo = document.getElementById('botao-novo-veterinario');
        if (botaoNovo) botaoNovo.setAttribute('aria-expanded', 'false');
        document.getElementById('veterinario-id').value = '';
        document.getElementById('titulo-formulario-veterinario')
            .textContent = 'Novo veterinário';
        document.getElementById('botao-salvar-veterinario')
            .textContent = 'Salvar veterinário';
        document.getElementById('veterinario-ativo').checked = true;
        definirModalidadeVeterinario('presencial');
        preencherGradeHorariosVeterinario({});
        document.getElementById('veterinario-retorno').textContent = '';
    }

    function preencherFormularioVeterinario(veterinario) {
        const formulario = document.getElementById('formulario-veterinario');
        if (!formulario) return;
        formulario.hidden = false;
        const botaoNovo = document.getElementById('botao-novo-veterinario');
        if (botaoNovo) botaoNovo.setAttribute('aria-expanded', 'true');
        document.getElementById('titulo-formulario-veterinario')
            .textContent = 'Editar veterinário';
        document.getElementById('veterinario-id').value = veterinario.id;
        document.getElementById('veterinario-nome').value =
            veterinario.nome || '';
        document.getElementById('veterinario-especialidade').value =
            veterinario.especialidade || '';
        document.getElementById('veterinario-valor').value =
            centavosParaInput(veterinario.valor_consulta_centavos);
        document.getElementById('veterinario-ativo').checked =
            veterinario.ativo !== false;
        document.getElementById('veterinario-whatsapp').value =
            veterinario.whatsapp || '';
        document.getElementById('veterinario-crmv').value =
            veterinario.crmv || '';
        document.getElementById('veterinario-link-padrao').value =
            veterinario.link_teleconsulta_padrao || '';
        definirModalidadeVeterinario(
            modalidadeVeterinarioEquipe(veterinario));
        preencherGradeHorariosVeterinario(veterinario.horarios || {});
        document.getElementById('veterinario-retorno').textContent = '';
        document.getElementById('botao-salvar-veterinario')
            .textContent = 'Salvar veterinário';
        formulario.scrollIntoView({ behavior: 'smooth', block: 'start' });
        document.getElementById('veterinario-nome').focus();
    }

    const formularioVeterinario =
        document.getElementById('formulario-veterinario');
    if (formularioVeterinario && areaEsperada === 'dono') {
        montarGradeHorariosVeterinario();
        const botaoNovoVeterinario =
            document.getElementById('botao-novo-veterinario');
        botaoNovoVeterinario.setAttribute('aria-expanded', 'false');
        botaoNovoVeterinario.setAttribute(
            'aria-controls', 'formulario-veterinario');
        botaoNovoVeterinario.addEventListener('click', () => {
                limparFormularioVeterinario();
                formularioVeterinario.hidden = false;
                botaoNovoVeterinario.setAttribute('aria-expanded', 'true');
                formularioVeterinario.scrollIntoView({
                    behavior: 'smooth', block: 'start'
                });
                document.getElementById('veterinario-nome').focus();
            });
        document.getElementById('botao-cancelar-veterinario')
            .addEventListener('click', limparFormularioVeterinario);

        formularioVeterinario.addEventListener('submit', async evento => {
            evento.preventDefault();
            const retorno = document.getElementById('veterinario-retorno');
            retorno.textContent = '';

            const nome = document.getElementById('veterinario-nome')
                .value.trim();
            if (!nome) {
                retorno.textContent = 'Informe o nome do veterinário.';
                document.getElementById('veterinario-nome').focus();
                return;
            }

            const campoValor = document.getElementById('veterinario-valor');
            const valorCentavos = reaisParaCentavos(campoValor.value);
            if (valorCentavos === null || valorCentavos === undefined ||
                valorCentavos <= 0) {
                retorno.textContent =
                    'Informe o valor da consulta em reais ' +
                    '(ex.: 150,00), maior que zero.';
                campoValor.focus();
                return;
            }

            const linkPadrao = document
                .getElementById('veterinario-link-padrao').value.trim();
            if (linkPadrao && !linkHttpsEquipe(linkPadrao)) {
                retorno.textContent =
                    'O link padrão da teleconsulta precisa ser ' +
                    'um endereço https válido.';
                document.getElementById('veterinario-link-padrao').focus();
                return;
            }
            const id = document.getElementById('veterinario-id').value;
            const existente = veterinariosCache.find(veterinario =>
                String(veterinario.id) === String(id));
            const dados = {
                nome,
                especialidade: document
                    .getElementById('veterinario-especialidade')
                    .value.trim(),
                valor_consulta_centavos: valorCentavos,
                modalidade: lerModalidadeVeterinario(),
                horarios: coletarGradeHorariosVeterinario(),
                whatsapp: document.getElementById('veterinario-whatsapp')
                    .value.trim() || null,
                crmv: document.getElementById('veterinario-crmv')
                    .value.trim() || null,
                link_teleconsulta_padrao: linkPadrao || null,
                ativo: document.getElementById('veterinario-ativo').checked
            };
            if (existente && existente.ordem !== null &&
                existente.ordem !== undefined) {
                dados.ordem = existente.ordem;
            }

            const botaoSalvar =
                document.getElementById('botao-salvar-veterinario');
            botaoSalvar.disabled = true;
            botaoSalvar.textContent = 'Salvando…';
            try {
                await chamarApi(
                    id ? '/api/admin/veterinarios/' + encodeURIComponent(id)
                       : '/api/admin/veterinarios',
                    { method: id ? 'PATCH' : 'POST',
                      body: JSON.stringify(dados) });
                mostrarMensagem(
                    id ? 'Veterinário "' + nome + '" atualizado.'
                       : 'Veterinário "' + nome + '" cadastrado.',
                    'sucesso');
                limparFormularioVeterinario();
                await carregarVeterinariosAdmin();
            } catch (erro) {
                // Erro não apaga o digitado: formulário fica como está.
                retorno.textContent = 'Não foi possível salvar: ' + erro.message;
                mostrarMensagem(erro.message, 'erro');
            } finally {
                botaoSalvar.disabled = false;
                botaoSalvar.textContent = 'Salvar veterinário';
            }
        });
    }

    // ---------- Acesso do veterinário (só dono) ----------
    // POST /api/admin/veterinarios/:id/acesso {email, senha, whatsapp?}
    // PATCH .../acesso {ativo} · POST .../acesso/redefinir-senha {senha}
    // A situação vem em veterinario.acesso (dono); aceitamos
    // também campos planos, sem inventar estado quando a API
    // não informa.
    function infoAcessoVeterinario(veterinario) {
        const acesso = veterinario.acesso;
        if (acesso && typeof acesso === 'object') {
            return {
                existe: true,
                ativo: acesso.ativo !== false,
                email: acesso.email || null
            };
        }
        if (typeof acesso === 'boolean') {
            return { existe: acesso, ativo: acesso, email: null };
        }
        if (veterinario.tem_acesso !== undefined ||
            veterinario.acesso_ativo !== undefined ||
            veterinario.acesso_email) {
            return {
                existe: Boolean(veterinario.tem_acesso ||
                    veterinario.acesso_ativo || veterinario.acesso_email),
                ativo: veterinario.acesso_ativo !== false,
                email: veterinario.acesso_email || null
            };
        }
        return null; // API não informou
    }

    function montarAcessoVeterinario(veterinario) {
        const caixa = criarElemento('div', 'acesso-veterinario');
        const info = infoAcessoVeterinario(veterinario);
        const nome = nomeExibicao(veterinario.nome) || 'veterinário';
        caixa.appendChild(criarElemento('p', null,
            'Acesso à Área do veterinário: ' +
            (info === null
                ? 'situação não informada pela API.'
                : !info.existe
                    ? 'ainda não criado.'
                    : (info.ativo ? 'ativo' : 'desativado') +
                      (info.email ? ' (' + info.email + ')' : '') + '.')));
        const retorno = criarElemento('p', 'servico-retorno');
        retorno.setAttribute('aria-live', 'polite');

        if (!info || !info.existe) {
            const form = criarElemento('form', 'grade-form caixa-form');
            form.appendChild(criarElemento('h4', 'inteiro',
                'Criar acesso de ' + nome));
            const rotuloEmail = criarElemento('label', null, 'E-mail de acesso *');
            const campoEmail = document.createElement('input');
            campoEmail.type = 'email'; campoEmail.required = true;
            campoEmail.maxLength = 254; campoEmail.autocomplete = 'off';
            campoEmail.placeholder = 'veterinario@exemplo.com';
            rotuloEmail.appendChild(campoEmail);
            const rotuloSenha = criarElemento('label', null, 'Senha inicial *');
            const campoSenha = document.createElement('input');
            campoSenha.type = 'password'; campoSenha.required = true;
            campoSenha.minLength = 8; campoSenha.maxLength = 72;
            campoSenha.autocomplete = 'new-password';
            rotuloSenha.appendChild(campoSenha);
            const rotuloWhats = criarElemento('label', null,
                'WhatsApp (se diferente do cadastro)');
            const campoWhats = document.createElement('input');
            campoWhats.type = 'tel'; campoWhats.inputMode = 'tel';
            campoWhats.maxLength = 24;
            campoWhats.placeholder = veterinario.whatsapp || 'DDD + número';
            rotuloWhats.appendChild(campoWhats);
            const ajuda = criarElemento('p', 'ajuda inteiro',
                'O acesso usa o nome do cadastro e já nasce com ' +
                'e-mail verificado. Entregue a senha inicial ' +
                'direto ao veterinário; ela não fica guardada aqui.');
            const acoes = criarElemento('div', 'inteiro acoes-form');
            const criarBotao = criarElemento('button', 'botao', 'Criar acesso');
            criarBotao.type = 'submit';
            acoes.appendChild(criarBotao);
            form.append(rotuloEmail, rotuloSenha, rotuloWhats, ajuda, acoes);
            form.addEventListener('submit', async evento => {
                evento.preventDefault();
                retorno.textContent = '';
                const email = campoEmail.value.trim();
                const senha = campoSenha.value;
                const whatsapp = campoWhats.value.trim() ||
                    veterinario.whatsapp || '';
                if (!email || senha.length < 8) {
                    retorno.textContent =
                        'Informe o e-mail e uma senha inicial com ' +
                        'pelo menos 8 caracteres.';
                    return;
                }
                if (!whatsapp) {
                    retorno.textContent =
                        'Cadastre o WhatsApp do veterinário (no ' +
                        'formulário acima ou neste campo) para ' +
                        'criar o acesso.';
                    campoWhats.focus();
                    return;
                }
                criarBotao.disabled = true;
                try {
                    await chamarApi('/api/admin/veterinarios/' +
                        encodeURIComponent(veterinario.id) + '/acesso', {
                        method: 'POST',
                        body: JSON.stringify({
                            email, senha,
                            ...(campoWhats.value.trim()
                                ? { whatsapp: campoWhats.value.trim() } : {})
                        })
                    });
                    mostrarMensagem('Acesso de ' + nome + ' criado.', 'sucesso');
                    await carregarVeterinariosAdmin();
                } catch (erro) {
                    retorno.textContent = 'Não foi possível criar: ' + erro.message;
                } finally { criarBotao.disabled = false; }
            });
            caixa.appendChild(form);
        } else {
            const acoes = criarElemento('div', 'acoes');
            const alternar = criarElemento('button',
                info.ativo ? 'botao perigo' : 'botao secundario',
                info.ativo ? 'Desativar acesso' : 'Reativar acesso');
            alternar.type = 'button';
            alternar.addEventListener('click', async () => {
                const acao = info.ativo ? 'Desativar' : 'Reativar';
                if (!window.confirm(acao + ' o acesso de ' + nome + '?' +
                    (info.ativo
                        ? ' As sessões abertas dele serão encerradas.'
                        : ''))) return;
                alternar.disabled = true;
                try {
                    await chamarApi('/api/admin/veterinarios/' +
                        encodeURIComponent(veterinario.id) + '/acesso', {
                        method: 'PATCH',
                        body: JSON.stringify({ ativo: !info.ativo })
                    });
                    mostrarMensagem('Acesso de ' + nome + ' ' +
                        (info.ativo ? 'desativado.' : 'reativado.'), 'sucesso');
                    await carregarVeterinariosAdmin();
                } catch (erro) {
                    retorno.textContent = 'Não foi possível: ' + erro.message;
                    alternar.disabled = false;
                }
            });
            acoes.appendChild(alternar);
            caixa.appendChild(acoes);

            const formSenha = criarElemento('form', 'grade-form caixa-form');
            formSenha.appendChild(criarElemento('h4', 'inteiro',
                'Redefinir senha de ' + nome));
            const rotuloNova = criarElemento('label', null, 'Nova senha *');
            const campoNova = document.createElement('input');
            campoNova.type = 'password'; campoNova.required = true;
            campoNova.minLength = 8; campoNova.maxLength = 72;
            campoNova.autocomplete = 'new-password';
            rotuloNova.appendChild(campoNova);
            const ajudaSenha = criarElemento('p', 'ajuda inteiro',
                'Redefinir encerra as sessões abertas do ' +
                'veterinário. Entregue a nova senha direto a ele.');
            const acoesSenha = criarElemento('div', 'inteiro acoes-form');
            const botaoSenha = criarElemento(
                'button', 'botao secundario', 'Redefinir senha');
            botaoSenha.type = 'submit';
            acoesSenha.appendChild(botaoSenha);
            formSenha.append(rotuloNova, ajudaSenha, acoesSenha);
            formSenha.addEventListener('submit', async evento => {
                evento.preventDefault();
                retorno.textContent = '';
                if (campoNova.value.length < 8) {
                    retorno.textContent =
                        'A nova senha precisa de pelo menos 8 caracteres.';
                    campoNova.focus();
                    return;
                }
                botaoSenha.disabled = true;
                try {
                    await chamarApi('/api/admin/veterinarios/' +
                        encodeURIComponent(veterinario.id) +
                        '/acesso/redefinir-senha', {
                        method: 'POST',
                        body: JSON.stringify({ senha: campoNova.value })
                    });
                    campoNova.value = '';
                    mostrarMensagem('Senha de ' + nome + ' redefinida.', 'sucesso');
                } catch (erro) {
                    retorno.textContent = 'Não foi possível redefinir: ' + erro.message;
                } finally { botaoSenha.disabled = false; }
            });
            caixa.appendChild(formSenha);
        }
        caixa.appendChild(retorno);
        return caixa;
    }

    // ---------- Alertas da equipe e WhatsApp oficial ----------
    // GET /api/admin/alertas · PATCH /api/admin/alertas/:id/lida
    // GET /api/admin/whatsapp/status — dono vê configuração e
    // fila completa (números mascarados); funcionário vê só o
    // resumo, sem nomes de variáveis nem últimas mensagens.
    async function carregarAlertasAdmin() {
        const lista = document.getElementById('lista-alertas-admin');
        if (!lista) return;
        estadoVazio(lista, 'Carregando alertas…');
        try {
            const resultado = await chamarApi('/api/admin/alertas',
                { method: 'GET' });
            const alertas = resultado.alertas || [];
            if (!alertas.length) {
                estadoVazio(lista,
                    'Nenhum alerta por aqui. Quando um tutor ' +
                    'confirmar presença, o aviso aparece nesta lista.');
                return;
            }
            lista.replaceChildren(...alertas.map(alerta => {
                const cartao = criarElemento('article',
                    'item' + (alerta.lida ? '' : ' nao-lida'));
                cartao.appendChild(criarElemento('h4', null,
                    alerta.titulo || 'Alerta'));
                if (alerta.mensagem) {
                    cartao.appendChild(criarElemento('p', null, alerta.mensagem));
                }
                cartao.appendChild(criarElemento('p', 'ajuda',
                    [alerta.created_at ? formatarDataHora(alerta.created_at) : '',
                     alerta.lida ? 'Lido' : 'Novo']
                        .filter(Boolean).join(' · ')));
                if (!alerta.lida) {
                    const acoes = criarElemento('div', 'acoes');
                    const marcar = criarElemento(
                        'button', 'botao secundario', 'Marcar como lido');
                    marcar.type = 'button';
                    marcar.addEventListener('click', async () => {
                        marcar.disabled = true;
                        try {
                            await chamarApi('/api/admin/alertas/' +
                                encodeURIComponent(alerta.id) + '/lida',
                                { method: 'PATCH' });
                            await carregarAlertasAdmin();
                        } catch (erro) {
                            mostrarMensagem(erro.message, 'erro');
                            marcar.disabled = false;
                        }
                    });
                    acoes.appendChild(marcar);
                    cartao.appendChild(acoes);
                }
                return cartao;
            }));
        } catch (erro) {
            estadoVazio(lista,
                'Não foi possível carregar os alertas: ' + erro.message);
        }
    }

    const ROTULOS_STATUS_WHATSAPP = {
        pendente: 'Pendente', enviado: 'Enviado', entregue: 'Entregue',
        lido: 'Lido', falha: 'Falha no envio',
        nao_enviado_configuracao: 'Não enviado — WhatsApp oficial ainda não configurado',
        nao_enviado_atrasado: 'Não enviado — passou da janela do lembrete',
        nao_enviado_mesmo_numero: 'Não enviado — número igual ao remetente',
        nao_enviado_sem_consentimento: 'Não enviado — tutor não autorizou',
        nao_enviado_sem_numero: 'Não enviado — sem número cadastrado'
    };

    async function carregarStatusWhatsappAdmin() {
        const caixa = document.getElementById('status-whatsapp-admin');
        if (!caixa) return;
        estadoVazio(caixa, areaEsperada === 'dono'
            ? 'Carregando situação do WhatsApp…'
            : 'Carregando resumo dos lembretes…');
        try {
            const status = await chamarApi('/api/admin/whatsapp/status',
                { method: 'GET' });
            caixa.replaceChildren();
            const fila = status.fila || {};
            caixa.appendChild(criarElemento('p', null,
                status.configurado
                    ? 'WhatsApp oficial configurado: os lembretes ' +
                      'autorizados são enviados pela fila abaixo.'
                    : 'WhatsApp oficial ainda não configurado: ' +
                      'nenhum lembrete é enviado por enquanto e a ' +
                      'fila registra o motivo, sem fingir envio.'));
            caixa.appendChild(criarElemento('p', null,
                'Fila de lembretes: ' +
                (fila.pendentes ?? 0) + ' pendente(s) · ' +
                (fila.falhas ?? 0) + ' falha(s) · ' +
                (fila.nao_enviados ?? 0) + ' não enviado(s).'));
            if (areaEsperada !== 'dono') {
                caixa.appendChild(criarElemento('p', 'ajuda',
                    'Resumo para a equipe. A configuração completa ' +
                    'fica só com o proprietário.'));
                return;
            }
            const faltando = Array.isArray(status.faltando)
                ? status.faltando : [];
            if (!status.configurado && faltando.length) {
                caixa.appendChild(criarElemento('p', null,
                    'Ainda falta configurar no servidor: ' +
                    faltando.join(', ') + '.'));
            }
            const ultimas = Array.isArray(status.ultimas_mensagens)
                ? status.ultimas_mensagens : [];
            if (ultimas.length) {
                caixa.appendChild(criarElemento('h4', null, 'Últimas mensagens'));
                const lista = criarElemento('div', 'lista');
                ultimas.forEach(mensagem => {
                    const cartao = criarElemento('article', 'item');
                    cartao.appendChild(criarElemento('p', null,
                        (ROTULOS_STATUS_WHATSAPP[mensagem.status] ||
                            mensagem.status || 'Mensagem') +
                        (mensagem.tipo ? ' · ' + mensagem.tipo : '') +
                        (mensagem.destinatario_mascarado ||
                            mensagem.numero_mascarado
                            ? ' · ' + (mensagem.destinatario_mascarado ||
                                mensagem.numero_mascarado) : '')));
                    const detalhes = [
                        mensagem.created_at
                            ? formatarDataHora(mensagem.created_at) : '',
                        mensagem.erro ? 'Motivo: ' + mensagem.erro : '',
                        mensagem.tentativas !== undefined
                            ? mensagem.tentativas + ' tentativa(s)' : ''
                    ].filter(Boolean).join(' · ');
                    if (detalhes) {
                        cartao.appendChild(criarElemento('p', 'ajuda', detalhes));
                    }
                    lista.appendChild(cartao);
                });
                caixa.appendChild(lista);
            } else {
                caixa.appendChild(criarElemento('p', 'ajuda',
                    'Nenhuma mensagem na fila ainda.'));
            }
        } catch (erro) {
            estadoVazio(caixa,
                'Não foi possível carregar a situação do WhatsApp: ' +
                erro.message);
        }
    }

    const botaoAtualizarAlertasWhatsapp = document.getElementById(
        'botao-atualizar-alertas-whatsapp');
    if (botaoAtualizarAlertasWhatsapp) {
        botaoAtualizarAlertasWhatsapp.addEventListener('click', () => {
            carregarAlertasAdmin();
            carregarStatusWhatsappAdmin();
        });
    }

    // ---------- Só dono: resumo, clientes e funcionários ----------

    const ROTULOS_RESUMO = {
        agendamentos_hoje: 'Agendamentos hoje',
        aguardando_confirmacao: 'Aguardando confirmação',
        confirmados: 'Confirmados',
        concluidos: 'Concluídos',
        cancelados: 'Cancelados',
        clientes: 'Clientes cadastrados',
        pets: 'Pets cadastrados',
        produtos: 'Produtos',
        produtos_sem_preco: 'Produtos aguardando preço',
        funcionarios: 'Funcionários ativos'
    };

    function achatarResumo(objeto, prefixo, saida) {
        Object.entries(objeto || {}).forEach(([chave, valor]) => {
            const rotulo = prefixo ? prefixo + ' · ' + chave : chave;
            if (valor && typeof valor === 'object' && !Array.isArray(valor)) {
                achatarResumo(valor, rotulo, saida);
            } else if (typeof valor === 'number' || typeof valor === 'string') {
                saida.push([ROTULOS_RESUMO[chave] || rotulo.replace(/_/g, ' '), valor]);
            }
        });
        return saida;
    }

    async function carregarResumo() {
        try {
            const resultado = await chamarApi('/api/admin/resumo', { method: 'GET' });
            const resumo = resultado.resumo || resultado || {};
            const linhas = achatarResumo(resumo, '', []);
            // Clientes ativos e Clube Grátis vêm da lista real de
            // clientes (carregarClientes), não do resumo: o resumo
            // conta o total cadastrado, sem separar ativos.
        } catch (erro) {
            // Sem resumo, os indicadores seguem com os dados de
            // produtos/agenda; nada de número fictício no lugar.
            console.error('Resumo indisponível:', erro.message);
        }
    }

    /* Plano real do cliente: campo da API (plano/plano_clube),
       sem inventar Premium. Sem o campo, o plano real atual
       é o Gratuito (assinatura Premium ainda não é vendida). */
    function planoCliente(cliente) {
        const bruto = String(
            cliente.plano || cliente.plano_clube || 'gratis')
            .toLowerCase();
        return bruto.includes('premium') ? 'premium' : 'gratis';
    }

    function pontosCliente(cliente, campo, alternativo) {
        const valor = cliente[campo] !== undefined &&
            cliente[campo] !== null
            ? cliente[campo] : cliente[alternativo];
        if (valor === undefined || valor === null) return null;
        const numero = Number(valor);
        return Number.isFinite(numero) ? numero : null;
    }

    function renderizarClientes() {
        const lista = document.getElementById('lista-clientes');
        if (!lista) return;
        const busca = (document.getElementById('busca-cliente').value || '')
            .trim().toLowerCase();
        const filtroPlano = document.getElementById('filtro-plano-cliente');
        const filtroSituacao = document.getElementById('filtro-situacao-cliente');
        const filtrados = clientesCache.filter(cliente => {
            const combinaBusca = [cliente.full_name, cliente.nome,
                cliente.email, cliente.whatsapp, cliente.cpf_mascarado]
                .filter(Boolean).join(' ').toLowerCase().includes(busca);
            const combinaPlano = !filtroPlano ||
                filtroPlano.value === 'todos' ||
                planoCliente(cliente) === filtroPlano.value;
            const combinaSituacao = !filtroSituacao ||
                filtroSituacao.value === 'todos' ||
                (filtroSituacao.value === 'ativo') ===
                    (cliente.ativo !== false);
            return combinaBusca && combinaPlano && combinaSituacao;
        });
        let itensClientes = filtrados;
        if (!clientesPaginadosServidor) {
            const estado = paginacaoCentral.clientes;
            estado.total = filtrados.length;
            estado.totalPaginas = Math.max(1,
                Math.ceil(filtrados.length / POR_PAGINA_CENTRAL));
            if (estado.pagina > estado.totalPaginas) {
                estado.pagina = estado.totalPaginas;
            }
            const comeco = (estado.pagina - 1) * POR_PAGINA_CENTRAL;
            itensClientes = filtrados.slice(
                comeco, comeco + POR_PAGINA_CENTRAL);
        }
        if (!itensClientes.length) {
            estadoVazio(lista, clientesCache.length
                ? 'Nenhum cliente encontrado para esta busca e filtros.'
                : 'Nenhum cliente cadastrado ainda.');
            renderizarPaginacao('paginacao-clientes', 'clientes', () => {
                if (clientesPaginadosServidor) carregarClientes();
                else renderizarClientes();
            });
            return;
        }
        lista.replaceChildren(...itensClientes.map(cliente => {
            const cartao = criarElemento('article', 'item');
            const cabecalho = criarElemento(
                'div', 'titulo-linha');
            cabecalho.appendChild(criarElemento('h4', null,
                nomeExibicao(cliente.full_name || cliente.nome) ||
                'Cliente'));
            cabecalho.appendChild(criarElemento('span',
                'status ' + (cliente.ativo === false
                    ? 'status-cancelado' : 'status-confirmado'),
                cliente.ativo === false ? 'Inativo' : 'Ativo'));
            cartao.appendChild(cabecalho);

            const contato = [
                cliente.whatsapp
                    ? 'WhatsApp ' +
                      formatarTelefoneEquipe(cliente.whatsapp)
                    : null,
                cliente.email || null
            ].filter(Boolean).join(' · ');
            cartao.appendChild(criarElemento('p', null,
                contato || 'Contato não informado'));

            const detalhes = [];
            if (cliente.cpf_mascarado) {
                detalhes.push('CPF ' + cliente.cpf_mascarado);
            }
            const totalPets = Number(
                cliente.total_pets ?? cliente.pets) || 0;
            detalhes.push(totalPets === 1
                ? '1 pet' : totalPets + ' pets');
            const cadastroBruto =
                cliente.created_at || cliente.criado_em;
            if (cadastroBruto) {
                const cadastro = new Date(cadastroBruto);
                if (!Number.isNaN(cadastro.getTime())) {
                    detalhes.push('Cliente desde ' +
                        cadastro.toLocaleDateString('pt-BR'));
                }
            }
            cartao.appendChild(criarElemento(
                'p', null, detalhes.join(' · ')));

            /* Pontos reais, separados: creditados (saldo) e
               pendentes (ainda não somam). Campo ausente na
               API vira "não informado", nunca zero fingido. */
            const creditados = pontosCliente(cliente,
                'pontos_creditados', 'pontos');
            const pendentes = pontosCliente(cliente,
                'pontos_pendentes', 'pontos_a_creditar');
            const linhaPontos = criarElemento('p', null,
                'Pontos creditados: ' +
                (creditados === null
                    ? 'não informado' : creditados) +
                ' · Pontos pendentes: ' +
                (pendentes === null
                    ? 'não informado' : pendentes));
            cartao.appendChild(linhaPontos);

            const chips = criarElemento('div', 'chips-linha');
            chips.appendChild(criarElemento('span', 'chip',
                'Plano: ' + (planoCliente(cliente) === 'premium'
                    ? 'Premium' : 'Gratuito')));
            if (cliente.email_verificado === false) {
                chips.appendChild(criarElemento(
                    'span', 'chip', 'E-mail não verificado'));
            }
            cartao.appendChild(chips);

            // Só visualização: quem altera nome e sobrenome é
            // o próprio cliente, no Perfil do Clube.
            cartao.appendChild(criarElemento('p', 'ajuda',
                'Nome e sobrenome são alterados pelo próprio ' +
                'cliente, no Perfil do Clube.'));
            return cartao;
        }));
        renderizarPaginacao('paginacao-clientes', 'clientes', () => {
            if (clientesPaginadosServidor) carregarClientes();
            else renderizarClientes();
        });
    }

    // Todos os clientes cadastrados vêm da rota do proprietário
    // (/api/admin/clientes), não dos agendamentos: quem acabou de se
    // cadastrar e ainda não agendou também precisa aparecer aqui.
    // Ordenação: cadastros mais recentes primeiro.
    // Indicadores da Visão geral a partir dos clientes reais:
    // ativos, no plano gratuito e Premium conforme a lista.
    // Com paginação no servidor sem a base inteira, o total
    // devolvido pela API vale para ativos/gratuito e Premium
    // só é contado quando a lista completa está no navegador.
    function atualizarIndicadoresClientes() {
        if (clientesPaginadosServidor &&
            totalClientesServidor !== null) {
            definirIndicador('indicador-clientes',
                totalClientesServidor);
            const premiumNaPagina = clientesCache.filter(
                cliente => planoCliente(cliente) === 'premium' &&
                    cliente.ativo !== false).length;
            definirIndicador('indicador-premium', premiumNaPagina);
            definirIndicador('indicador-clube-gratis',
                Math.max(0,
                    totalClientesServidor - premiumNaPagina));
            return;
        }
        const ativos = clientesCache.filter(
            cliente => cliente.ativo !== false);
        definirIndicador('indicador-clientes', ativos.length);
        definirIndicador('indicador-clube-gratis',
            ativos.filter(cliente =>
                planoCliente(cliente) === 'gratis').length);
        definirIndicador('indicador-premium',
            ativos.filter(cliente =>
                planoCliente(cliente) === 'premium').length);
    }

    async function carregarClientes() {
        const lista = document.getElementById('lista-clientes');
        if (!lista) return;
        const periodo = periodoDosCampos(
            'filtro-cliente-inicio', 'filtro-cliente-fim');
        if (!periodoValido(periodo)) {
            estadoVazio(lista, MENSAGEM_PERIODO_INVALIDO);
            return;
        }
        const busca = (document.getElementById('busca-cliente').value || '')
            .trim();
        const parametros = parametrosPaginados('clientes', periodo);
        if (busca) parametros.set('busca', busca);
        try {
            const resultado = await chamarApi(
                '/api/admin/clientes?' + parametros.toString(),
                { method: 'GET' });
            clientesPaginadosServidor = Boolean(resultado.paginacao);
            if (clientesPaginadosServidor) {
                const { itens } = normalizarListaPaginada(
                    'clientes', resultado, 'clientes');
                clientesCache = itens;
                if (!periodo.inicio && !periodo.fim && !busca) {
                    totalClientesServidor =
                        paginacaoCentral.clientes.total;
                }
            } else {
                clientesCache = (resultado.clientes || [])
                    .filter(cliente => dentroDoPeriodo(
                        cliente.created_at || cliente.criado_em, periodo))
                    .slice().sort((a, b) =>
                        String(b.created_at || '')
                            .localeCompare(String(a.created_at || '')));
            }
            atualizarIndicadoresClientes();
            renderizarClientes();
        } catch (erro) {
            estadoVazio(lista, 'Não foi possível carregar os clientes: ' + erro.message);
            ['indicador-clientes', 'indicador-clube-gratis',
             'indicador-premium'].forEach(id =>
                definirIndicador(id, '—'));
        }
    }

    const buscaCliente = document.getElementById('busca-cliente');
    let temporizadorBuscaCliente = null;
    if (buscaCliente) buscaCliente.addEventListener('input', () => {
        paginacaoCentral.clientes.pagina = 1;
        if (!clientesPaginadosServidor) {
            renderizarClientes();
            return;
        }
        window.clearTimeout(temporizadorBuscaCliente);
        temporizadorBuscaCliente = window.setTimeout(
            carregarClientes, 350);
    });
    ['filtro-plano-cliente', 'filtro-situacao-cliente'].forEach(id => {
        const filtro = document.getElementById(id);
        if (filtro) filtro.addEventListener('change', () => {
            paginacaoCentral.clientes.pagina = 1;
            renderizarClientes();
        });
    });
    const botaoFiltrarClientes =
        document.getElementById('botao-filtrar-clientes');
    if (botaoFiltrarClientes) {
        botaoFiltrarClientes.addEventListener('click', () => {
            paginacaoCentral.clientes.pagina = 1;
            carregarClientes();
        });
    }

    /* ---------- Auditoria (só proprietário) ----------
       GET /api/admin/auditoria?pagina=&por_pagina=&de=&ate=
       -> { registros: [{ ator_nome, ator_papel, acao,
       entidade, entidade_id, detalhes, created_at }],
       paginacao: {...} }
       Sem a rota (404/403), a área avisa e não inventa
       registros. Funcionário não tem esta seção no HTML.
       Títulos e detalhes são humanizados na tela (mapa
       local + descricao_humana/detalhe_humano da API),
       nunca JSON cru como {ativo:false}. */
    /* Auditoria em linguagem simples: título e detalhes
       humanos, nunca JSON cru (nada de {ativo:false} na
       tela) e sem dado pessoal. Se a API fornecer
       descricao_humana/detalhe_humano, eles têm prioridade;
       senão, o mapa local abaixo traduz as ações principais
       e os detalhes conhecidos. Valor de campo sensível
       (e-mail, WhatsApp, CPF, endereço, senha, token) nunca
       é exibido — no máximo o nome do campo alterado. */
    const TITULOS_AUDITORIA = {
        funcionario_criado: 'Funcionário cadastrado',
        funcionario_editado: 'Funcionário atualizado',
        funcionario_desativado: 'Funcionário desativado',
        funcionario_reativado: 'Funcionário reativado',
        funcionario_excluido: 'Funcionário excluído',
        veterinario_criado: 'Veterinário cadastrado',
        veterinario_editado: 'Veterinário atualizado',
        veterinario_desativado: 'Veterinário desativado',
        veterinario_reativado: 'Veterinário reativado',
        veterinario_acesso_criado: 'Acesso de veterinário criado',
        veterinario_acesso_desativado: 'Acesso de veterinário desativado',
        veterinario_acesso_reativado: 'Acesso de veterinário reativado',
        veterinario_acesso_senha_redefinida:
            'Senha de veterinário redefinida',
        veterinario_perfil_editado: 'Perfil do veterinário atualizado',
        link_teleconsulta_editado: 'Link da teleconsulta atualizado',
        servico_criado: 'Serviço criado',
        servico_editado: 'Serviço atualizado',
        servico_desativado: 'Serviço desativado',
        servico_reativado: 'Serviço reativado',
        servico_excluido: 'Serviço excluído',
        produto_criado: 'Produto cadastrado',
        produto_editado: 'Produto atualizado',
        pedido_status: 'Situação do pedido alterada',
        agendamento_status: 'Situação do agendamento alterada',
        presenca_confirmada: 'Presença confirmada pelo tutor',
        cliente_nome_corrigido: 'Nome do cliente corrigido',
        nome_atualizado: 'Nome atualizado pelo cliente',
        conta_anonimizada: 'Conta excluída e anonimizada',
        area_entrega_criada: 'Área de entrega criada',
        area_entrega_editada: 'Área de entrega atualizada',
        area_entrega_apagada: 'Área de entrega apagada',
        configuracao_loja_alterada: 'Configuração da loja alterada',
        frete_nacional_config_alterada:
            'Envio nacional (Correios) reconfigurado',
        identidade_loja_alterada: 'Identidade da loja alterada',
        prontuario_criado: 'Atendimento registrado no prontuário',
        prontuario_editado: 'Prontuário atualizado',
        receita_criada: 'Receita criada',
        receita_editada: 'Receita atualizada',
        receita_arquivo_criada: 'Arquivo de receita enviado',
        arquivo_clinico_criado: 'Arquivo clínico enviado'
    };
    const ENTIDADES_AUDITORIA = {
        funcionario: 'Funcionário', veterinario: 'Veterinário',
        servico: 'Serviço', produto: 'Produto', pedido: 'Pedido',
        agendamento: 'Agendamento', cliente: 'Cliente',
        conta: 'Conta', pet: 'Pet', prontuario: 'Prontuário',
        receita: 'Receita', arquivo_clinico: 'Arquivo clínico',
        area_entrega: 'Área de entrega', loja: 'Loja',
        configuracao: 'Configuração'
    };
    const PAPEIS_AUDITORIA = {
        dono: 'proprietária', funcionario: 'funcionário',
        veterinario: 'veterinário', cliente: 'cliente'
    };
    const CAMPOS_AUDITORIA = {
        nome: 'nome', sobrenome: 'sobrenome', email: 'e-mail',
        whatsapp: 'WhatsApp', cpf: 'CPF', foto_url: 'foto',
        cargo: 'cargo', data_nascimento: 'data de nascimento',
        data_inicio: 'data de início', endereco: 'endereço',
        contato_emergencia_nome: 'contato de emergência',
        contato_emergencia_telefone: 'telefone de emergência',
        observacoes_internas: 'observações internas',
        especialidade: 'especialidade', crmv: 'CRMV',
        modalidade: 'modalidade', horarios: 'horários',
        link_teleconsulta_padrao: 'link padrão da teleconsulta',
        valor_consulta_centavos: 'valor da consulta',
        preco_centavos: 'preço', publicado: 'publicação na vitrine',
        ativo: 'situação (ativo ou inativo)', ordem: 'ordem',
        descricao: 'descrição', duracao_min: 'duração',
        cobrado_por: 'cobrança', especie: 'espécie',
        imagem_url: 'foto', estoque: 'estoque',
        disponivel: 'disponibilidade', senha: 'senha',
        orientacoes_gerais: 'orientações gerais', itens: 'medicamentos',
        motivo: 'motivo', diagnostico: 'diagnóstico',
        conduta: 'conduta', retorno_recomendado: 'retorno recomendado'
    };
    const SITUACOES_AUDITORIA = {
        aguardando_confirmacao: 'aguardando confirmação',
        confirmado: 'confirmado', em_andamento: 'em andamento',
        concluido: 'concluído', cancelado: 'cancelado',
        recusado: 'recusado', preparando: 'preparando',
        pronto_retirada: 'pronto para retirada',
        saiu_entrega: 'saiu para entrega', enviado: 'enviado',
        ativo: 'ativo', inativo: 'inativo'
    };

    function humanizarPalavraAuditoria(texto) {
        const acentos = {
            funcionario: 'funcionário', veterinario: 'veterinário',
            servico: 'serviço', prontuario: 'prontuário',
            configuracao: 'configuração', presenca: 'presença',
            clinico: 'clínico', area: 'área', situacao: 'situação'
        };
        const frase = String(texto || '').replace(/_/g, ' ')
            .split(/\s+/).filter(Boolean)
            .map(palavra => acentos[palavra] || palavra).join(' ');
        return frase
            ? frase.charAt(0).toLocaleUpperCase('pt-BR') + frase.slice(1)
            : '';
    }

    function rotuloCampoAuditoria(campo) {
        return CAMPOS_AUDITORIA[campo] ||
            humanizarPalavraAuditoria(
                String(campo).replace(/_centavos$/, ''))
                .toLocaleLowerCase('pt-BR');
    }

    function formatarTamanhoAuditoria(bytes) {
        const numero = Number(bytes);
        if (!Number.isFinite(numero) || numero < 0) return null;
        if (numero < 1024) return numero + ' bytes';
        if (numero < 1024 * 1024) {
            return Math.round(numero / 1024) + ' KB';
        }
        return (numero / (1024 * 1024))
            .toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' MB';
    }

    /* Detalhes viram frases curtas. Só chaves seguras são
       mostradas; texto livre desconhecido é omitido para não
       vazar dado pessoal nem código interno. */
    function detalhesHumanosAuditoria(detalhesBrutos) {
        let detalhes = detalhesBrutos;
        if (typeof detalhes === 'string') {
            const texto = detalhes.trim();
            if (!texto) return [];
            if (texto.startsWith('{') || texto.startsWith('[')) {
                try { detalhes = JSON.parse(texto); }
                catch (erro) { return []; }
            } else {
                // Frase pronta da API: mostra se não parecer código.
                return /[{}[\]]|_/.test(texto) ? [] : [texto];
            }
        }
        if (!detalhes || typeof detalhes !== 'object' ||
            Array.isArray(detalhes)) {
            return [];
        }
        const frases = [];
        const chaves = Object.keys(detalhes);
        if (detalhes.de !== undefined && detalhes.para !== undefined) {
            frases.push('Situação: de ' +
                (SITUACOES_AUDITORIA[detalhes.de] ||
                    humanizarPalavraAuditoria(detalhes.de)
                        .toLocaleLowerCase('pt-BR')) +
                ' para ' +
                (SITUACOES_AUDITORIA[detalhes.para] ||
                    humanizarPalavraAuditoria(detalhes.para)
                        .toLocaleLowerCase('pt-BR')) + '.');
        }
        chaves.forEach(chave => {
            const valor = detalhes[chave];
            if (chave === 'de' || chave === 'para') return;
            if (chave === 'ativo' && typeof valor === 'boolean') {
                frases.push(valor ? 'Ficou ativo.' : 'Ficou inativo.');
            } else if (chave === 'definido' &&
                typeof valor === 'boolean') {
                frases.push(valor
                    ? 'Link definido.' : 'Link removido.');
            } else if (chave === 'publicado' &&
                typeof valor === 'boolean') {
                frases.push(valor
                    ? 'Publicado na vitrine.'
                    : 'Fora da vitrine.');
            } else if (chave === 'campos' && Array.isArray(valor)) {
                const campos = valor
                    .map(campo => rotuloCampoAuditoria(campo))
                    .filter(Boolean);
                if (campos.length) {
                    frases.push('Campos alterados: ' +
                        campos.join(', ') + '.');
                }
            } else if (/_centavos(_de|_para)?$/.test(chave) &&
                Number.isFinite(Number(valor))) {
                const base = chave.replace(/(_de|_para)$/, '');
                const sufixo = chave.endsWith('_de') ? ' (antes)'
                    : chave.endsWith('_para') ? ' (depois)' : '';
                frases.push(humanizarPalavraAuditoria(
                    base.replace(/_centavos$/, '')) + sufixo + ': ' +
                    formatarCentavosEquipe(Number(valor)) + '.');
            } else if (chave === 'agendamentos_futuros' &&
                Number.isFinite(Number(valor))) {
                frases.push(Number(valor) === 1
                    ? 'Havia 1 agendamento futuro.'
                    : 'Havia ' + Number(valor) +
                      ' agendamentos futuros.');
            } else if (chave === 'appointment_id' && valor) {
                frases.push('Consulta nº ' + valor + '.');
            } else if (chave === 'itens' &&
                Number.isFinite(Number(valor))) {
                frases.push(Number(valor) === 1
                    ? '1 medicamento na receita.'
                    : Number(valor) + ' medicamentos na receita.');
            } else if (chave === 'versao' && valor) {
                frases.push('Versão ' + valor + ' do registro.');
            } else if (chave === 'mime_type' && valor) {
                const tipos = {
                    'application/pdf': 'PDF', 'image/jpeg': 'foto JPEG',
                    'image/png': 'foto PNG', 'image/webp': 'foto WebP'
                };
                frases.push('Tipo de arquivo: ' +
                    (tipos[valor] || 'arquivo') + '.');
            } else if (chave === 'tamanho_bytes') {
                const tamanho = formatarTamanhoAuditoria(valor);
                if (tamanho) frases.push('Tamanho: ' + tamanho + '.');
            }
            // Demais chaves: omitidas de propósito (sem JSON
            // cru, sem dado pessoal, sem código interno).
        });
        return frases;
    }

    function montarRegistroAuditoria(registro) {
        const cartao = criarElemento('article', 'item registro-auditoria');
        const descricaoHumana =
            typeof registro.descricao_humana === 'string'
                ? registro.descricao_humana.trim() : '';
        const titulo = TITULOS_AUDITORIA[registro.acao] ||
            (descricaoHumana && !/[{}[\]]/.test(descricaoHumana)
                ? descricaoHumana
                : humanizarPalavraAuditoria(registro.acao) ||
                  'Ação registrada');
        cartao.appendChild(criarElemento('h4', null, titulo));
        const ator = nomeExibicao(registro.ator_nome || '');
        const papelAtor = PAPEIS_AUDITORIA[registro.ator_papel] ||
            (registro.ator_papel
                ? humanizarPalavraAuditoria(registro.ator_papel)
                    .toLocaleLowerCase('pt-BR') : '');
        const entidade = ENTIDADES_AUDITORIA[registro.entidade] ||
            (registro.entidade
                ? humanizarPalavraAuditoria(registro.entidade) : '');
        const alvo = entidade
            ? entidade + (registro.entidade_id !== undefined &&
                registro.entidade_id !== null && registro.entidade_id !== ''
                ? ' nº ' + registro.entidade_id : '')
            : '';
        const linhas = [
            registro.created_at
                ? formatarDataHora(registro.created_at) : '',
            ator ? 'Por: ' + ator +
                (papelAtor ? ' (' + papelAtor + ')' : '') : '',
            alvo ? 'Registro: ' + alvo : ''
        ].filter(Boolean);
        if (linhas.length) {
            cartao.appendChild(criarElemento('p', null, linhas.join(' · ')));
        }
        const detalheHumano =
            typeof registro.detalhe_humano === 'string'
                ? registro.detalhe_humano.trim() : '';
        const frases = [];
        if (descricaoHumana && descricaoHumana !== titulo &&
            !/[{}[\]]/.test(descricaoHumana)) {
            frases.push(descricaoHumana);
        }
        if (detalheHumano && !/[{}[\]]/.test(detalheHumano)) {
            frases.push(detalheHumano);
        }
        if (!frases.length) {
            frases.push(...detalhesHumanosAuditoria(registro.detalhes));
        }
        frases.forEach(frase => {
            cartao.appendChild(criarElemento('p', null, frase));
        });
        return cartao;
    }

    async function carregarAuditoria() {
        const lista = document.getElementById('lista-auditoria');
        if (!lista || areaEsperada !== 'dono') return;
        const periodo = periodoDosCampos(
            'filtro-auditoria-inicio', 'filtro-auditoria-fim');
        if (!periodoValido(periodo)) {
            estadoVazio(lista, MENSAGEM_PERIODO_INVALIDO);
            return;
        }
        estadoVazio(lista, 'Carregando auditoria…');
        const parametros = parametrosPaginados('auditoria', periodo);
        try {
            const resultado = await chamarApi(
                '/api/admin/auditoria?' + parametros.toString(),
                { method: 'GET' });
            const todos = (resultado.registros || []).filter(registro =>
                resultado.paginacao || dentroDoPeriodo(
                    registro.created_at, periodo));
            const { itens } = normalizarListaPaginada(
                'auditoria', resultado, 'registros', todos);
            if (!itens.length) {
                estadoVazio(lista,
                    'Nenhum registro de auditoria neste período.');
            } else {
                lista.replaceChildren(
                    ...itens.map(montarRegistroAuditoria));
            }
            renderizarPaginacao(
                'paginacao-auditoria', 'auditoria', carregarAuditoria);
        } catch (erro) {
            estadoVazio(lista,
                erro.status === 404 || erro.status === 403
                    ? 'A trilha de auditoria ainda não está ' +
                        'disponível nesta versão da API.'
                    : 'Não foi possível carregar a auditoria: ' +
                        erro.message);
            const nav = document.getElementById('paginacao-auditoria');
            if (nav) nav.replaceChildren();
        }
    }

    const botaoFiltrarAuditoria =
        document.getElementById('botao-filtrar-auditoria');
    if (botaoFiltrarAuditoria) {
        botaoFiltrarAuditoria.addEventListener('click', () => {
            paginacaoCentral.auditoria.pagina = 1;
            carregarAuditoria();
        });
    }

    /* ---------- Identidade da loja (só proprietário) ----------
       GET /api/loja/identidade -> { nome, whatsapp, logo_url }
       PUT /api/admin/loja/identidade { nome, whatsapp, logo_url }
       Ao salvar, window.DengoIdentidade (loja/identidade.js)
       reaplica nome/logo/WhatsApp na própria Central; site e
       Clube leem a mesma rota ao abrir. Funcionário não tem
       a seção Configurações. */
    let logoIdentidadeAtual = null;

    function atualizarPreviaLogoIdentidade() {
        const previa = document.getElementById('identidade-logo-previa');
        if (!previa) return;
        previa.replaceChildren();
        const logo = imagemServicoValida(logoIdentidadeAtual);
        if (logo) {
            const imagem = document.createElement('img');
            imagem.src = logo;
            imagem.alt = 'Foto ou logo atual da loja';
            previa.appendChild(imagem);
        } else {
            const imagem = document.createElement('img');
            imagem.src = '../img/logo.png';
            imagem.alt = 'Logo atual da loja';
            previa.appendChild(imagem);
        }
        const carregar = document.getElementById('botao-carregar-logo');
        if (carregar) {
            carregar.textContent = logo
                ? 'Trocar foto ou logo' : 'Carregar foto ou logo';
        }
        const remover = document.getElementById('botao-remover-logo');
        if (remover) remover.hidden = !logo;
    }

    async function carregarIdentidadeAdmin() {
        const formulario = document.getElementById('formulario-identidade');
        if (!formulario || areaEsperada !== 'dono') return;
        const retorno = document.getElementById('identidade-retorno');
        try {
            const resultado = await chamarApi(
                '/api/loja/identidade', { method: 'GET' });
            const dados = resultado.identidade || resultado.loja ||
                resultado || {};
            document.getElementById('identidade-nome').value =
                dados.nome || '';
            document.getElementById('identidade-whatsapp').value =
                dados.whatsapp
                    ? formatarTelefoneEquipe(dados.whatsapp) : '';
            logoIdentidadeAtual = imagemServicoValida(dados.logo_url);
            atualizarPreviaLogoIdentidade();
            if (retorno) retorno.textContent = '';
        } catch (erro) {
            /* Sem a rota ainda, o formulário mostra o padrão
               atual (o mesmo do site) e avisa; nada é fingido
               como salvo. */
            const padrao = window.DengoIdentidade || {};
            document.getElementById('identidade-nome').value =
                padrao.nome || 'Dengo de Pata';
            document.getElementById('identidade-whatsapp').value =
                formatarTelefoneEquipe(padrao.whatsapp || '5574981119595');
            logoIdentidadeAtual = null;
            atualizarPreviaLogoIdentidade();
            if (retorno) {
                retorno.textContent =
                    'Não foi possível carregar a identidade salva: ' +
                    erro.message +
                    ' Os campos mostram o padrão atual da loja.';
            }
        }
    }

    const formularioIdentidade =
        document.getElementById('formulario-identidade');
    if (formularioIdentidade && areaEsperada === 'dono') {
        const arquivoLogo =
            document.getElementById('identidade-logo-arquivo');
        document.getElementById('botao-carregar-logo')
            .addEventListener('click', () => arquivoLogo.click());
        arquivoLogo.addEventListener('change', async () => {
            const escolhido = arquivoLogo.files && arquivoLogo.files[0];
            arquivoLogo.value = '';
            if (!escolhido) return;
            const erroLogo =
                document.getElementById('identidade-logo-erro');
            if (!/^image\/(jpeg|png|webp)$/.test(escolhido.type) ||
                escolhido.size > 8 * 1024 * 1024) {
                erroLogo.textContent =
                    'Escolha uma imagem JPEG, PNG ou WebP de até 8 MB.';
                return;
            }
            erroLogo.textContent = '';
            try {
                logoIdentidadeAtual =
                    await comprimirFotoServico(escolhido);
                atualizarPreviaLogoIdentidade();
            } catch (erro) {
                erroLogo.textContent =
                    'Não foi possível usar esta imagem. Tente outra ' +
                    'foto ou logo JPEG, PNG ou WebP.';
                atualizarPreviaLogoIdentidade();
            }
        });
        document.getElementById('botao-remover-logo')
            .addEventListener('click', () => {
                logoIdentidadeAtual = null;
                document.getElementById('identidade-logo-erro')
                    .textContent = '';
                atualizarPreviaLogoIdentidade();
            });
        document.getElementById('identidade-whatsapp')
            .addEventListener('input', evento => {
                evento.target.value =
                    mascaraTelefoneEquipe(evento.target.value);
            });
        atualizarPreviaLogoIdentidade();

        formularioIdentidade.addEventListener('submit', async evento => {
            evento.preventDefault();
            const retorno =
                document.getElementById('identidade-retorno');
            retorno.textContent = '';
            const nome = document.getElementById('identidade-nome')
                .value.trim();
            const whatsappDigitos = somenteDigitosEquipe(
                document.getElementById('identidade-whatsapp').value);
            if (!nome) {
                retorno.textContent = 'Informe o nome da loja.';
                document.getElementById('identidade-nome').focus();
                return;
            }
            if (whatsappDigitos.length < 10 ||
                whatsappDigitos.length > 11) {
                retorno.textContent =
                    'Informe o WhatsApp da loja com DDD ' +
                    '(ex.: (74) 98111-9595).';
                document.getElementById('identidade-whatsapp').focus();
                return;
            }
            const whatsapp = whatsappDigitos.length === 11 ||
                whatsappDigitos.length === 10
                ? '55' + whatsappDigitos : whatsappDigitos;
            const botao = document.getElementById(
                'botao-salvar-identidade');
            botao.disabled = true;
            botao.textContent = 'Salvando…';
            try {
                const resultado = await chamarApi(
                    '/api/admin/loja/identidade',
                    { method: 'PUT',
                      body: JSON.stringify({
                          nome,
                          whatsapp,
                          logo_url: logoIdentidadeAtual
                      }) });
                const salvo = resultado.identidade ||
                    resultado.loja || resultado || {};
                /* Reaplica na Central na hora (marca, título e
                   links) sem recarregar a página. */
                if (window.DengoIdentidade) {
                    window.DengoIdentidade.definir({
                        nome: salvo.nome || nome,
                        whatsapp: salvo.whatsapp || whatsapp,
                        logo_url: salvo.logo_url !== undefined
                            ? salvo.logo_url : logoIdentidadeAtual
                    }, true);
                }
                mostrarMensagem(
                    'Identidade da loja salva. Nome, logo e ' +
                    'WhatsApp já valem no site e no Clube.',
                    'sucesso');
            } catch (erro) {
                retorno.textContent =
                    'Não foi possível salvar a identidade: ' +
                    erro.message;
                mostrarMensagem(erro.message, 'erro');
            } finally {
                botao.disabled = false;
                botao.textContent = 'Salvar identidade';
            }
        });
    }

    /* ---------- Equipe e acessos (só proprietário) ----------
       GET/POST /api/admin/equipe, PATCH /api/admin/equipe/:id,
       PATCH /api/admin/equipe/:id/status { ativo } e
       DELETE /api/admin/equipe/:id. CPF só viaja ao criar ou
       trocar (campo vazio na edição mantém o atual) e só é
       exibido mascarado (cpf_mascarado). Funcionário não tem
       esta seção e a API recusa; colegas nunca veem estes
       dados. */
    let fotoFuncionarioAtual = null;
    let funcionariosCache = [];

    function enderecoFuncionario(funcionario) {
        const endereco = funcionario.endereco &&
            typeof funcionario.endereco === 'object'
            ? funcionario.endereco : funcionario;
        return {
            cep: endereco.cep || funcionario.endereco_cep || '',
            rua: endereco.rua || funcionario.endereco_rua || '',
            numero: endereco.numero ||
                funcionario.endereco_numero || '',
            complemento: endereco.complemento ||
                funcionario.endereco_complemento || '',
            bairro: endereco.bairro ||
                funcionario.endereco_bairro || '',
            cidade: endereco.cidade ||
                funcionario.endereco_cidade || '',
            uf: endereco.uf || funcionario.endereco_uf || ''
        };
    }

    function dataCampoEquipe(valor) {
        if (!valor) return '';
        const texto = String(valor).slice(0, 10);
        return /^\d{4}-\d{2}-\d{2}$/.test(texto) ? texto : '';
    }

    function dataExibicaoEquipe(valor) {
        const campo = dataCampoEquipe(valor);
        if (!campo) return '';
        const [ano, mes, dia] = campo.split('-');
        return dia + '/' + mes + '/' + ano;
    }

    function atualizarPreviaFotoFuncionario() {
        const previa =
            document.getElementById('funcionario-foto-previa');
        if (!previa) return;
        previa.replaceChildren();
        const foto = imagemServicoValida(fotoFuncionarioAtual);
        if (foto) {
            const imagem = document.createElement('img');
            imagem.src = foto;
            const nome = document.getElementById('funcionario-nome');
            imagem.alt = 'Foto de ' +
                (nome && nome.value.trim()
                    ? nomeExibicao(nome.value) : 'funcionário');
            previa.appendChild(imagem);
        } else {
            const nome = document.getElementById('funcionario-nome');
            previa.textContent = nome && nome.value.trim()
                ? iniciaisPessoaEquipe(nome.value) : '?';
        }
        const carregar = document.getElementById(
            'botao-carregar-foto-funcionario');
        if (carregar) {
            carregar.textContent = foto ? 'Trocar foto' : 'Carregar foto';
        }
        const remover = document.getElementById(
            'botao-remover-foto-funcionario');
        if (remover) remover.hidden = !foto;
    }

    function limparFormularioFuncionario() {
        const formulario =
            document.getElementById('formulario-funcionario');
        if (!formulario) return;
        formulario.reset();
        document.getElementById('funcionario-id').value = '';
        document.getElementById('titulo-formulario-funcionario')
            .textContent = 'Novo funcionário';
        document.getElementById('botao-cadastrar-funcionario')
            .textContent = 'Cadastrar funcionário';
        document.getElementById('botao-cancelar-funcionario')
            .hidden = true;
        const senha = document.getElementById('funcionario-senha');
        senha.required = true;
        document.getElementById('funcionario-senha-ajuda')
            .textContent = 'Mínimo de 8 caracteres. Combine a ' +
                'troca no primeiro acesso.';
        document.getElementById('funcionario-cpf-ajuda')
            .textContent = 'Opcional. Fica protegido e só ' +
                'aparece mascarado.';
        document.getElementById('funcionario-retorno')
            .textContent = '';
        document.getElementById('funcionario-foto-erro')
            .textContent = '';
        document.getElementById('funcionario-cep-ajuda')
            .textContent = 'Ao completar o CEP, buscamos rua, ' +
                'bairro, cidade e UF para conferir.';
        fotoFuncionarioAtual = null;
        atualizarPreviaFotoFuncionario();
    }

    function preencherFormularioFuncionario(funcionario) {
        const formulario =
            document.getElementById('formulario-funcionario');
        if (!formulario) return;
        const endereco = enderecoFuncionario(funcionario);
        const definir = (id, valor) => {
            document.getElementById(id).value = valor || '';
        };
        definir('funcionario-id', funcionario.id);
        definir('funcionario-nome',
            nomeExibicao(funcionario.full_name || funcionario.nome));
        definir('funcionario-email', funcionario.email);
        definir('funcionario-whatsapp',
            formatarTelefoneEquipe(funcionario.whatsapp));
        /* CPF nunca pré-preenchido completo: campo vazio
           mantém o atual; a ajuda mostra só o mascarado. */
        definir('funcionario-cpf', '');
        document.getElementById('funcionario-cpf-ajuda')
            .textContent = funcionario.cpf_mascarado
                ? 'CPF atual: ' + funcionario.cpf_mascarado +
                  '. Deixe em branco para manter, ou digite um ' +
                  'novo CPF para trocar.'
                : 'Nenhum CPF cadastrado. Opcional; fica ' +
                  'protegido e só aparece mascarado.';
        definir('funcionario-nascimento',
            dataCampoEquipe(funcionario.data_nascimento));
        definir('funcionario-cargo', funcionario.cargo);
        definir('funcionario-inicio',
            dataCampoEquipe(funcionario.data_inicio));
        const senha = document.getElementById('funcionario-senha');
        senha.value = '';
        senha.required = false;
        document.getElementById('funcionario-senha-ajuda')
            .textContent = 'Deixe em branco para manter a senha ' +
                'atual. Preencha só para redefinir (mínimo de ' +
                '8 caracteres).';
        definir('funcionario-cep', mascaraCepEquipe(endereco.cep));
        definir('funcionario-rua', endereco.rua);
        definir('funcionario-numero', endereco.numero);
        definir('funcionario-complemento', endereco.complemento);
        definir('funcionario-bairro', endereco.bairro);
        definir('funcionario-cidade', endereco.cidade);
        definir('funcionario-uf', endereco.uf);
        definir('funcionario-emergencia-nome',
            funcionario.contato_emergencia_nome);
        definir('funcionario-emergencia-telefone',
            formatarTelefoneEquipe(
                funcionario.contato_emergencia_telefone));
        definir('funcionario-observacoes',
            funcionario.observacoes_internas);
        document.getElementById('titulo-formulario-funcionario')
            .textContent = 'Editar funcionário';
        document.getElementById('botao-cadastrar-funcionario')
            .textContent = 'Salvar funcionário';
        document.getElementById('botao-cancelar-funcionario')
            .hidden = false;
        document.getElementById('funcionario-retorno')
            .textContent = '';
        fotoFuncionarioAtual =
            imagemServicoValida(funcionario.foto_url);
        atualizarPreviaFotoFuncionario();
        formulario.scrollIntoView({ behavior: 'smooth', block: 'start' });
        document.getElementById('funcionario-nome').focus();
    }

    function montarCartaoFuncionario(funcionario) {
        const nome = nomeExibicao(
            funcionario.full_name || funcionario.nome) ||
            'Funcionário';
        const cartao = criarElemento('article',
            'item' + (funcionario.ativo === false
                ? ' funcionario-inativo' : ''));
        const cabecalho = criarElemento(
            'div', 'cartao-pessoa-cabecalho');
        cabecalho.appendChild(
            avatarPessoaEquipe(nome, funcionario.foto_url));
        const titulos = criarElemento('div');
        titulos.appendChild(criarElemento('h4', null, nome));
        titulos.appendChild(criarElemento('p', null,
            funcionario.cargo || 'Cargo não informado'));
        cabecalho.appendChild(titulos);
        const selo = criarElemento('span',
            'status ' + (funcionario.ativo === false
                ? 'status-cancelado' : 'status-confirmado'),
            funcionario.ativo === false ? 'Inativo' : 'Ativo');
        selo.style.marginLeft = 'auto';
        cabecalho.appendChild(selo);
        cartao.appendChild(cabecalho);

        const endereco = enderecoFuncionario(funcionario);
        const enderecoTexto = [
            [endereco.rua, endereco.numero].filter(Boolean).join(', '),
            endereco.complemento,
            endereco.bairro,
            [endereco.cidade, endereco.uf].filter(Boolean).join('/'),
            endereco.cep ? 'CEP ' + mascaraCepEquipe(endereco.cep) : ''
        ].filter(Boolean).join(' · ');
        const linhas = [
            'E-mail: ' + (funcionario.email || 'Não informado'),
            'WhatsApp: ' + (funcionario.whatsapp
                ? formatarTelefoneEquipe(funcionario.whatsapp)
                : 'Não informado'),
            'CPF: ' + (funcionario.cpf_mascarado || 'Não informado'),
            'Nascimento: ' +
                (dataExibicaoEquipe(funcionario.data_nascimento) ||
                 'Não informado'),
            'Início na loja: ' +
                (dataExibicaoEquipe(funcionario.data_inicio) ||
                 'Não informado'),
            'Endereço: ' + (enderecoTexto || 'Não informado'),
            'Emergência: ' + ([
                funcionario.contato_emergencia_nome,
                funcionario.contato_emergencia_telefone
                    ? formatarTelefoneEquipe(
                        funcionario.contato_emergencia_telefone)
                    : ''
            ].filter(Boolean).join(' · ') || 'Não informado')
        ];
        const lista = criarElemento('ul', 'detalhes-pessoa');
        linhas.forEach(linha => {
            lista.appendChild(criarElemento('li', null, linha));
        });
        cartao.appendChild(lista);
        if (funcionario.observacoes_internas) {
            cartao.appendChild(criarElemento('p', 'ajuda',
                'Observações internas (só a proprietária vê): ' +
                funcionario.observacoes_internas));
        }

        const acoes = criarElemento('div', 'acoes');
        const botaoEditar = criarElemento(
            'button', 'botao secundario', 'Editar');
        botaoEditar.type = 'button';
        botaoEditar.addEventListener('click',
            () => preencherFormularioFuncionario(funcionario));
        acoes.appendChild(botaoEditar);

        const ativar = funcionario.ativo === false;
        const botaoStatus = criarElemento('button',
            'botao secundario', ativar ? 'Ativar' : 'Desativar');
        botaoStatus.type = 'button';
        botaoStatus.addEventListener('click', async () => {
            const confirmado = await confirmarDialogoEquipe({
                titulo: (ativar ? 'Ativar ' : 'Desativar ') + nome + '?',
                paragrafos: [ativar
                    ? nome + ' volta a acessar a Central como ' +
                      'funcionário.'
                    : nome + ' perde o acesso à Central até ser ' +
                      'ativado de novo. O cadastro e o histórico ' +
                      'continuam guardados (desativar é reversível).'],
                rotuloConfirmar: ativar
                    ? 'Ativar funcionário' : 'Desativar funcionário'
            });
            if (!confirmado) return;
            botaoStatus.disabled = true;
            try {
                await chamarApi(
                    '/api/admin/equipe/' +
                        encodeURIComponent(funcionario.id) + '/status',
                    { method: 'PATCH',
                      body: JSON.stringify({ ativo: ativar }) });
                mostrarMensagem(
                    'Funcionário "' + nome + '" ' +
                    (ativar ? 'ativado.' : 'desativado.'), 'sucesso');
                await carregarFuncionarios();
            } catch (erro) {
                mostrarMensagem(
                    'Não foi possível atualizar "' + nome + '": ' +
                    erro.message, 'erro');
                botaoStatus.disabled = false;
            }
        });
        acoes.appendChild(botaoStatus);

        const botaoExcluir = criarElemento(
            'button', 'botao perigo', 'Excluir');
        botaoExcluir.type = 'button';
        botaoExcluir.addEventListener('click',
            () => excluirFuncionario(funcionario, botaoExcluir));
        acoes.appendChild(botaoExcluir);
        cartao.appendChild(acoes);
        return cartao;
    }

    /* Excluir funcionário: confirmação forte, diferente de
       Desativar (reversível). Bloqueios do backend (excluir a
       si mesma, a proprietária ou um veterinário) aparecem
       com a mensagem dele, sem fingir exclusão. */
    async function excluirFuncionario(funcionario, botao) {
        const nome = nomeExibicao(
            funcionario.full_name || funcionario.nome) ||
            'este funcionário';
        const confirmado = await confirmarDialogoEquipe({
            titulo: 'Excluir ' + nome + '?',
            paragrafos: [
                'Você está excluindo ' + nome +
                (funcionario.email
                    ? ' (' + funcionario.email + ')' : '') + '.',
                'O funcionário sai desta lista, o login é ' +
                'bloqueado, as sessões abertas são encerradas e ' +
                'os dados pessoais do cadastro são apagados.',
                'O histórico operacional é preservado: pedidos, ' +
                'agendamentos e registros antigos continuam ' +
                'guardados.',
                'Isto é diferente de Desativar, que é reversível ' +
                'e mantém o cadastro. A exclusão não pode ser ' +
                'desfeita pela lista.'
            ],
            rotuloConfirmar: 'Excluir funcionário',
            perigo: true
        });
        if (!confirmado) return;
        botao.disabled = true;
        try {
            await chamarApi(
                '/api/admin/equipe/' +
                    encodeURIComponent(funcionario.id),
                { method: 'DELETE' });
            mostrarMensagem(
                'Funcionário "' + nome + '" excluído.', 'sucesso');
            if (document.getElementById('funcionario-id') &&
                document.getElementById('funcionario-id').value ===
                    String(funcionario.id)) {
                limparFormularioFuncionario();
            }
            await carregarFuncionarios();
        } catch (erro) {
            mostrarMensagem(
                'Não foi possível excluir "' + nome + '": ' +
                erro.message, 'erro');
            botao.disabled = false;
        }
    }

    async function carregarFuncionarios() {
        const lista = document.getElementById('lista-funcionarios');
        if (!lista) return;
        estadoVazio(lista, 'Carregando funcionários…');
        try {
            const resultado = await chamarApi(
                '/api/admin/equipe?pagina=1&por_pagina=100',
                { method: 'GET' });
            funcionariosCache = resultado.equipe ||
                resultado.funcionarios || [];
            if (!funcionariosCache.length) {
                estadoVazio(lista, 'Nenhum funcionário cadastrado ainda.');
                return;
            }
            lista.replaceChildren(
                ...funcionariosCache.map(montarCartaoFuncionario));
        } catch (erro) {
            estadoVazio(lista,
                'Não foi possível carregar os funcionários: ' +
                erro.message);
        }
    }

    const formularioFuncionario =
        document.getElementById('formulario-funcionario');
    if (formularioFuncionario && areaEsperada === 'dono') {
        const arquivoFoto =
            document.getElementById('funcionario-foto-arquivo');
        document.getElementById('botao-carregar-foto-funcionario')
            .addEventListener('click', () => arquivoFoto.click());
        arquivoFoto.addEventListener('change', async () => {
            const escolhido = arquivoFoto.files && arquivoFoto.files[0];
            arquivoFoto.value = '';
            if (!escolhido) return;
            const erroFoto =
                document.getElementById('funcionario-foto-erro');
            if (!/^image\/(jpeg|png|webp)$/.test(escolhido.type) ||
                escolhido.size > 8 * 1024 * 1024) {
                erroFoto.textContent =
                    'Escolha uma imagem JPEG, PNG ou WebP de até 8 MB.';
                return;
            }
            erroFoto.textContent = '';
            try {
                fotoFuncionarioAtual =
                    await comprimirFotoServico(escolhido);
                atualizarPreviaFotoFuncionario();
            } catch (erro) {
                erroFoto.textContent =
                    'Não foi possível usar esta foto. Tente outra ' +
                    'imagem JPEG, PNG ou WebP.';
                atualizarPreviaFotoFuncionario();
            }
        });
        document.getElementById('botao-remover-foto-funcionario')
            .addEventListener('click', () => {
                fotoFuncionarioAtual = null;
                document.getElementById('funcionario-foto-erro')
                    .textContent = '';
                atualizarPreviaFotoFuncionario();
            });
        document.getElementById('funcionario-nome')
            .addEventListener('input', atualizarPreviaFotoFuncionario);
        document.getElementById('botao-cancelar-funcionario')
            .addEventListener('click', limparFormularioFuncionario);

        /* Máscaras de digitação: WhatsApp, CPF e CEP. */
        ['funcionario-whatsapp',
         'funcionario-emergencia-telefone'].forEach(id => {
            document.getElementById(id)
                .addEventListener('input', evento => {
                    evento.target.value =
                        mascaraTelefoneEquipe(evento.target.value);
                });
        });
        document.getElementById('funcionario-cpf')
            .addEventListener('input', evento => {
                evento.target.value =
                    mascaraCpfEquipe(evento.target.value);
            });
        document.getElementById('funcionario-uf')
            .addEventListener('input', evento => {
                evento.target.value = evento.target.value
                    .replace(/[^a-zA-Z]/g, '').slice(0, 2)
                    .toUpperCase();
            });

        /* Busca por CEP no mesmo padrão seguro do site
           (BrasilAPI, como na cotação de frete): preenche só
           o que voltar; em falha, nada é inventado e a
           proprietária digita o endereço. */
        const campoCep = document.getElementById('funcionario-cep');
        if (window.DengoCep) {
            window.DengoCep.ligarCampo(campoCep, {
                rua: document.getElementById('funcionario-rua'),
                bairro: document.getElementById('funcionario-bairro'),
                cidade: document.getElementById('funcionario-cidade'),
                uf: document.getElementById('funcionario-uf')
            }, {
                aoEncontrar: () => {
                    document.getElementById('funcionario-cep-ajuda')
                        .textContent =
                        'Endereço encontrado pelo CEP. Confira e ' +
                        'complete número e complemento.';
                },
                aoErro: (codigo, mensagem) => {
                    /* Falha não apaga rua/bairro/cidade/UF nem
                       número/complemento já digitados. */
                    document.getElementById('funcionario-cep-ajuda')
                        .textContent = mensagem +
                        ' Digite o endereço manualmente.';
                }
            });
        }

        atualizarPreviaFotoFuncionario();

        formularioFuncionario.addEventListener('submit', async evento => {
            evento.preventDefault();
            const retorno =
                document.getElementById('funcionario-retorno');
            retorno.textContent = '';
            const valor = id =>
                document.getElementById(id).value.trim();
            const id = valor('funcionario-id');
            const nome = valor('funcionario-nome');
            const email = valor('funcionario-email');
            const whatsappDigitos =
                somenteDigitosEquipe(valor('funcionario-whatsapp'));
            const senha = document.getElementById(
                'funcionario-senha').value;
            const cpfDigitos =
                somenteDigitosEquipe(valor('funcionario-cpf'));
            const emergenciaDigitos = somenteDigitosEquipe(
                valor('funcionario-emergencia-telefone'));
            const cepDigitos =
                somenteDigitosEquipe(valor('funcionario-cep'));

            function recusar(mensagem, idCampo) {
                retorno.textContent = mensagem;
                mostrarMensagem(mensagem, 'erro');
                if (idCampo) document.getElementById(idCampo).focus();
            }
            if (!nome) {
                recusar('Informe o nome completo do funcionário.',
                    'funcionario-nome');
                return;
            }
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                recusar('Informe um e-mail válido para o acesso.',
                    'funcionario-email');
                return;
            }
            if (whatsappDigitos.length < 10 ||
                whatsappDigitos.length > 11) {
                recusar('Informe o WhatsApp com DDD ' +
                    '(ex.: (74) 99999-9999).', 'funcionario-whatsapp');
                return;
            }
            if (cpfDigitos && !cpfValidoEquipe(cpfDigitos)) {
                recusar('Confira o CPF: os dígitos não fecham.',
                    'funcionario-cpf');
                return;
            }
            if (!id && senha.length < 8) {
                recusar('Defina uma senha inicial com pelo menos ' +
                    '8 caracteres.', 'funcionario-senha');
                return;
            }
            if (id && senha && senha.length < 8) {
                recusar('A nova senha precisa de pelo menos ' +
                    '8 caracteres, ou deixe em branco para manter ' +
                    'a atual.', 'funcionario-senha');
                return;
            }
            if (cepDigitos && cepDigitos.length !== 8) {
                recusar((window.DengoCep
                    ? window.DengoCep.mensagemErro('cep_incompleto')
                    : 'Confira o CEP: são 8 dígitos.') +
                    ' Ou deixe em branco.', 'funcionario-cep');
                return;
            }
            if (emergenciaDigitos &&
                (emergenciaDigitos.length < 10 ||
                 emergenciaDigitos.length > 11)) {
                recusar('Confira o telefone de emergência com DDD, ' +
                    'ou deixe em branco.',
                    'funcionario-emergencia-telefone');
                return;
            }

            const dados = {
                nome,
                email,
                whatsapp: '55' + whatsappDigitos,
                foto_url: fotoFuncionarioAtual,
                data_nascimento:
                    valor('funcionario-nascimento') || null,
                cargo: valor('funcionario-cargo') || null,
                data_inicio: valor('funcionario-inicio') || null,
                endereco: {
                    cep: cepDigitos || null,
                    rua: valor('funcionario-rua') || null,
                    numero: valor('funcionario-numero') || null,
                    complemento:
                        valor('funcionario-complemento') || null,
                    bairro: valor('funcionario-bairro') || null,
                    cidade: valor('funcionario-cidade') || null,
                    uf: valor('funcionario-uf').toUpperCase() || null
                },
                contato_emergencia_nome:
                    valor('funcionario-emergencia-nome') || null,
                contato_emergencia_telefone: emergenciaDigitos
                    ? '55' + emergenciaDigitos : null,
                observacoes_internas:
                    valor('funcionario-observacoes') || null
            };
            /* CPF só vai quando digitado (criar ou trocar);
               vazio na edição mantém o atual no backend. */
            if (cpfDigitos) dados.cpf = cpfDigitos;
            if (senha) dados.senha = senha;

            const botao = document.getElementById(
                'botao-cadastrar-funcionario');
            botao.disabled = true;
            try {
                await chamarApi(
                    id ? '/api/admin/equipe/' + encodeURIComponent(id)
                       : '/api/admin/equipe',
                    { method: id ? 'PATCH' : 'POST',
                      body: JSON.stringify(dados) });
                mostrarMensagem(id
                    ? 'Funcionário "' + nomeExibicao(nome) +
                      '" atualizado.'
                    : 'Funcionário cadastrado: ' +
                      nomeExibicao(nome) + '.', 'sucesso');
                limparFormularioFuncionario();
                await carregarFuncionarios();
            } catch (erro) {
                /* Erro honesto (inclusive duplicidade de
                   e-mail/CPF, sem vazar dado de outra conta):
                   o formulário fica como está para corrigir. */
                retorno.textContent = 'Não foi possível salvar: ' +
                    erro.message;
                mostrarMensagem(erro.message, 'erro');
            } finally {
                botao.disabled = false;
            }
        });
    }

    // ---------- Início ----------

    (async function iniciar() {
        atualizarSaudacao();
        if (!(await verificarAcesso())) return;
        carregarAgenda();
        carregarProdutos();
        carregarPedidosAdmin();
        carregarPedidosAguardando();
        carregarConfigEntregas();
        carregarConfigCorreios();
        carregarServicosAdmin();
        carregarVeterinariosAdmin();
        carregarAgendamentosHoje();
        carregarAlertasAdmin();
        carregarStatusWhatsappAdmin();
        if (areaEsperada === 'dono') {
            carregarResumo();
            carregarClientes();
            carregarFuncionarios();
            carregarAuditoria();
            carregarIdentidadeAdmin();
        }
    })();
})();
