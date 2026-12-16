// ==========================================================
// DENGO DE PATA — CENTRAL DO LOJISTA (DONO E FUNCIONÁRIO)
//
// Mesmo desenho para os dois papéis, conforme o protótipo
// aprovado pela Ellen, com a identidade visual do index.
// A página informa o papel esperado em <body data-area="...">
// e o menu mostra só o que esse papel pode usar. Seções sem
// backend ainda (pedidos, serviços editáveis, entregas,
// planos do Clube e configurações) são apenas visuais, com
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
//   GET    /api/admin/funcionarios  (dono)
//   POST   /api/admin/funcionarios  (dono)
//   PATCH  /api/admin/funcionarios/:id { ativo } (dono)
//   GET    /api/admin/resumo        (dono)
//   GET    /api/admin/pedidos?status=
//   PATCH  /api/admin/pedidos/:id/status { status }
//   POST   /api/entregas/cotar      { cep }
//   GET    /api/entregas/config     { retirada, whatsapp_loja? }
//   GET    /api/admin/entregas/areas
//   POST/PATCH/DELETE /api/admin/entregas/areas[/:id] (dono)
//   PATCH  /api/admin/entregas/retirada               (dono)
// ==========================================================

(function () {
    'use strict';

    // Endereço da API, no mesmo padrão do restante do site.
    const API_BASE_URL =
        window.location.hostname === 'localhost' ||
        window.location.hostname === '127.0.0.1'
            ? 'http://localhost:3000'
            : 'https://landing-pet.onrender.com';

    const areaEsperada = document.body.dataset.area; // 'dono' ou 'funcionario'
    let usuario = null;
    let produtosCache = [];
    let clientesCache = [];
    let produtosCarregados = false;

    const elementoMensagem = document.getElementById('mensagem');

    // ---------- Utilidades ----------

    function mostrarMensagem(texto, tipo) {
        elementoMensagem.textContent = texto;
        elementoMensagem.className = 'mensagem' + (tipo ? ' ' + tipo : '');
        elementoMensagem.hidden = !texto;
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
                (resultado && resultado.mensagem) ||
                'Não foi possível concluir a operação. Tente novamente.';
            const falha = new Error(mensagem);
            falha.status = resposta.status;
            throw falha;
        }

        return resultado || {};
    }

    // Cria elemento já com texto seguro (sem innerHTML com dado da API).
    function criarElemento(tag, classe, texto) {
        const elemento = document.createElement(tag);
        if (classe) elemento.className = classe;
        if (texto !== undefined && texto !== null) elemento.textContent = texto;
        return elemento;
    }

    function estadoVazio(container, texto) {
        container.replaceChildren(criarElemento('p', 'estado', texto));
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
        if (centavos === null || centavos === undefined) return 'Aguardando preço do dono';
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

    function atualizarSaudacao() {
        const elemento = document.getElementById('saudacao');
        if (!elemento) return;
        const hora = new Date().getHours();
        const periodo = hora < 12 ? 'Bom dia' : (hora < 18 ? 'Boa tarde' : 'Boa noite');
        elemento.textContent = periodo + ', equipe Dengo!';
    }

    // ---------- Acesso ----------

    function paginaDaArea(papel) {
        if (papel === 'dono') return '../dono/dono.html';
        if (papel === 'funcionario') return '../funcionario/funcionario.html';
        return '../clube-dengo/clube-dengo.html';
    }

    async function verificarAcesso() {
        let resultado;
        try {
            resultado = await chamarApi('/api/auth/me', { method: 'GET' });
        } catch (erro) {
            if (erro.status === 401) {
                window.location.href = '../index.html';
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

        document.getElementById('nome-usuario').textContent =
            usuario.full_name || usuario.nome || usuario.email || '';
        // Papéis do protótipo viram referência visual: dono é a
        // Gestão e funcionário cobre Atendimento e Estoque.
        const rotuloPapel = document.getElementById('papel-usuario');
        if (rotuloPapel) {
            rotuloPapel.textContent = papel === 'dono'
                ? 'Gestão da loja'
                : (papel === 'funcionario' ? 'Atendimento e Estoque' : papel);
        }

        if (papel !== areaEsperada) {
            document.getElementById('acesso-negado').hidden = false;
            document.getElementById('acesso-negado-texto').textContent =
                'Sua conta é de ' + papel + ' e esta área é de ' + areaEsperada + '.';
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

    function irParaSecao(chave) {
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
            if (areaEsperada === 'dono') carregarClientesDosAgendamentos();
        } catch (erro) {
            mostrarMensagem(erro.message, 'erro');
        }
    }

    function montarCartaoAgendamento(agendamento) {
        const cartao = criarElemento('article', 'item');
        const pet = agendamento.pet || {};
        const cliente = agendamento.cliente || {};

        cartao.appendChild(criarElemento('h3', null,
            (agendamento.servico || 'Serviço') + ' — ' + (pet.nome || 'Pet')));

        const linhaStatus = criarElemento('p');
        const selo = criarElemento('span',
            'status status-' + (agendamento.status || ''),
            ROTULOS_STATUS[agendamento.status] || agendamento.status || '');
        linhaStatus.append(selo, document.createTextNode(
            '  ' + formatarDataHora(agendamento.data_hora)));
        cartao.appendChild(linhaStatus);

        const detalhesPet = [pet.especie, pet.raca].filter(Boolean).join(' · ');
        if (detalhesPet) cartao.appendChild(criarElemento('p', null, 'Pet: ' + detalhesPet));

        const contato = [cliente.full_name, cliente.whatsapp, cliente.email]
            .filter(Boolean).join(' · ');
        if (contato) cartao.appendChild(criarElemento('p', null, 'Tutor: ' + contato));

        if (agendamento.observacoes) {
            cartao.appendChild(criarElemento('p', null,
                'Observações: ' + agendamento.observacoes));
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
        estadoVazio(lista, 'Carregando agendamentos…');

        const parametros = new URLSearchParams();
        const data = document.getElementById('filtro-data').value;
        const status = document.getElementById('filtro-status').value;
        if (data) parametros.set('data', data);
        if (status) parametros.set('status', status);

        try {
            const resultado = await chamarApi(
                '/api/admin/agendamentos' +
                (parametros.toString() ? '?' + parametros.toString() : ''),
                { method: 'GET' }
            );
            const agendamentos = resultado.agendamentos || [];
            if (!agendamentos.length) {
                estadoVazio(lista, 'Nenhum agendamento encontrado para este filtro.');
                return;
            }
            lista.replaceChildren(...agendamentos.map(montarCartaoAgendamento));
        } catch (erro) {
            estadoVazio(lista, 'Não foi possível carregar a agenda: ' + erro.message);
        }
    }

    const botaoFiltrar = document.getElementById('botao-filtrar-agenda');
    if (botaoFiltrar) botaoFiltrar.addEventListener('click', carregarAgenda);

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
                    : 'Aguardando preço do dono'));
            linha.appendChild(textos);
            return linha;
        }));
    }

    // ---------- Produtos ----------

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

        const tem = !produtoEsgotado(produto);
        textos.appendChild(criarElemento('p', null,
            (tem ? 'Tem no estoque' : 'Não tem no estoque') +
            (produto.estoque !== undefined && produto.estoque !== null
                ? ' (' + produto.estoque + ' un.)' : '') +
            (produto.publicado ? ' · Publicado' : ' · Não publicado')));

        if (produto.descricao) {
            textos.appendChild(criarElemento('p', null, produto.descricao));
        }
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
        document.getElementById('produto-categoria').value = produto.categoria || '';
        const valoresPara = { caes: 'Cães', gatos: 'Gatos', caes_e_gatos: 'Cães e gatos' };
        document.getElementById('produto-para').value =
            valoresPara[produto.para] || produto.para || 'Cães e gatos';
        document.getElementById('produto-tamanho').value = produto.tamanho_volume || '';
        document.getElementById('produto-imagem').value = produto.imagem_url || '';
        document.getElementById('produto-estoque').value =
            produto.estoque === undefined || produto.estoque === null ? 0 : produto.estoque;
        document.getElementById('produto-descricao').value = produto.descricao || '';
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
                para: document.getElementById('produto-para').value,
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
            if (!Number.isInteger(dados.estoque) || dados.estoque < 0) {
                mostrarMensagem('O estoque precisa ser um número inteiro a partir de zero.', 'erro');
                return;
            }
            if (dados.imagem_url && !imagemSegura(dados.imagem_url)) {
                mostrarMensagem('A URL da imagem precisa começar com http:// ou https://.', 'erro');
                return;
            }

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

    const ROTULOS_STATUS_PEDIDO = {
        aguardando_confirmacao: 'Aguardando confirmação',
        confirmado: 'Confirmado',
        preparando: 'Preparando',
        pronto_retirada: 'Pronto para retirada',
        saiu_entrega: 'Saiu para entrega',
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

    function enderecoPedidoTexto(endereco) {
        if (!endereco) return '';
        if (typeof endereco === 'string') return endereco;
        return [
            [endereco.rua, endereco.numero].filter(Boolean).join(', '),
            endereco.complemento,
            endereco.bairro,
            endereco.cidade,
            endereco.cep ? 'CEP ' + endereco.cep : null
        ].filter(Boolean).join(' · ');
    }

    // Transições oferecidas na tela; o backend valida de novo.
    function acoesDoPedido(pedido) {
        const entrega = pedido.recebimento === 'entrega';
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
            preparando: entrega
                ? [['saiu_entrega', 'Saiu para entrega', 'botao'],
                   ['cancelado', 'Cancelar', 'botao perigo']]
                : [['pronto_retirada', 'Pronto para retirada', 'botao'],
                   ['cancelado', 'Cancelar', 'botao perigo']],
            pronto_retirada: [['concluido', 'Concluir', 'botao']],
            saiu_entrega: [['concluido', 'Concluir', 'botao']]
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
            (cliente.full_name || cliente.nome || cliente.email || 'Cliente')));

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

        cartao.appendChild(criarElemento('p', null,
            pedido.recebimento === 'entrega'
                ? 'Entrega' + (enderecoPedidoTexto(pedido.endereco)
                    ? ' · ' + enderecoPedidoTexto(pedido.endereco) : '')
                : 'Retirada na loja'));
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
            valores.push('Frete ' + (pedido.frete_centavos === 0
                ? 'grátis' : formatarCentavosEquipe(pedido.frete_centavos)));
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
        const filtrados = pedidosCache.filter(pedido => {
            if (!busca) return true;
            const cliente = pedido.cliente || {};
            return [String(pedido.id), cliente.full_name, cliente.nome,
                cliente.email, cliente.whatsapp]
                .filter(Boolean).join(' ').toLowerCase().includes(busca);
        });
        if (!filtrados.length) {
            estadoVazio(lista, pedidosCache.length
                ? 'Nenhum pedido encontrado para esta busca.'
                : 'Nenhum pedido neste filtro ainda.');
            return;
        }
        lista.replaceChildren(...filtrados.map(montarCartaoPedido));
    }

    async function carregarPedidosAdmin() {
        const lista = document.getElementById('lista-pedidos-admin');
        if (!lista) return;
        estadoVazio(lista, 'Carregando pedidos…');
        const status = document.getElementById('filtro-status-pedido').value;
        try {
            const resultado = await chamarApi(
                '/api/admin/pedidos' + (status ? '?status=' + encodeURIComponent(status) : ''),
                { method: 'GET' });
            pedidosCache = resultado.pedidos || [];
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
                '/api/admin/pedidos?status=aguardando_confirmacao', { method: 'GET' });
            const pedidos = resultado.pedidos || [];
            definirIndicador('indicador-pedidos', pedidos.length);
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
                    (cliente.full_name || cliente.nome || 'Cliente')));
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
    if (buscaPedido) buscaPedido.addEventListener('input', renderizarPedidosAdmin);
    const filtroStatusPedido = document.getElementById('filtro-status-pedido');
    if (filtroStatusPedido) filtroStatusPedido.addEventListener('change', carregarPedidosAdmin);
    const botaoFiltrarPedidos = document.getElementById('botao-filtrar-pedidos');
    if (botaoFiltrarPedidos) botaoFiltrarPedidos.addEventListener('click', carregarPedidosAdmin);

    // ---------- Entregas: retirada, áreas e simulação ----------

    let areasEntregaCache = [];

    function areaAtiva(area) {
        return area.ativo !== false && area.ativa !== false;
    }

    function prefixoArea(area) {
        return area.prefixo_cep || area.prefixo || '';
    }

    async function carregarConfigRetirada() {
        const consulta = document.getElementById('retirada-consulta');
        try {
            const resultado = await chamarApi('/api/entregas/config', { method: 'GET' });
            const retirada = resultado.retirada || {};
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
        } catch (erro) {
            if (consulta) {
                estadoVazio(consulta, 'Não foi possível carregar a retirada: ' + erro.message);
            }
        }
    }

    const formularioRetirada = document.getElementById('formulario-retirada');
    if (formularioRetirada) {
        formularioRetirada.addEventListener('submit', async evento => {
            evento.preventDefault();
            try {
                await chamarApi('/api/admin/entregas/retirada', {
                    method: 'PATCH',
                    body: JSON.stringify({
                        ativa: document.getElementById('retirada-ativa').value === 'true',
                        orientacao: document.getElementById('retirada-orientacao').value.trim() || null
                    })
                });
                mostrarMensagem('Retirada atualizada.', 'sucesso');
                await carregarConfigRetirada();
            } catch (erro) {
                mostrarMensagem(erro.message, 'erro');
            }
        });
    }

    function montarCartaoArea(area) {
        const cartao = criarElemento('article', 'item');
        cartao.appendChild(criarElemento('h4', null, area.nome || 'Área de entrega'));
        cartao.appendChild(criarElemento('p', null,
            'CEP começando com ' + prefixoArea(area) +
            ' · ' + (Number(area.frete_centavos || 0) === 0
                ? 'frete grátis'
                : 'frete de ' + formatarCentavosEquipe(area.frete_centavos)) +
            (area.prazo_min ? ' · prazo de ' + area.prazo_min + ' min' : '') +
            (areaAtiva(area) ? ' · Ativa' : ' · Desativada')));

        // Funcionário só consulta: sem botões de edição.
        if (areaEsperada !== 'dono') return cartao;

        const acoes = criarElemento('div', 'acoes');
        const botaoEditar = criarElemento('button', 'botao secundario', 'Editar');
        botaoEditar.type = 'button';
        botaoEditar.addEventListener('click', () => preencherFormularioArea(area));
        acoes.appendChild(botaoEditar);

        if (areaAtiva(area)) {
            const botaoDesativar = criarElemento('button', 'botao perigo', 'Desativar');
            botaoDesativar.type = 'button';
            botaoDesativar.addEventListener('click', async () => {
                if (!window.confirm('Desativar a área "' + (area.nome || '') + '"?')) return;
                try {
                    await chamarApi('/api/admin/entregas/areas/' + encodeURIComponent(area.id), {
                        method: 'DELETE'
                    });
                    mostrarMensagem('Área desativada.', 'sucesso');
                    await carregarAreasEntrega();
                } catch (erro) {
                    mostrarMensagem(erro.message, 'erro');
                }
            });
            acoes.appendChild(botaoDesativar);
        }
        cartao.appendChild(acoes);
        return cartao;
    }

    async function carregarAreasEntrega() {
        const lista = document.getElementById('lista-areas-entrega');
        if (!lista) return;
        estadoVazio(lista, 'Carregando áreas de entrega…');
        try {
            const resultado = await chamarApi('/api/admin/entregas/areas', { method: 'GET' });
            areasEntregaCache = resultado.areas || resultado || [];
            if (!areasEntregaCache.length) {
                estadoVazio(lista, 'Nenhuma área de entrega cadastrada ainda.');
                return;
            }
            lista.replaceChildren(...areasEntregaCache.map(montarCartaoArea));
        } catch (erro) {
            estadoVazio(lista, 'Não foi possível carregar as áreas: ' + erro.message);
        }
    }

    function limparFormularioArea() {
        const formulario = document.getElementById('formulario-area-entrega');
        if (!formulario) return;
        formulario.reset();
        formulario.hidden = true;
        document.getElementById('area-id').value = '';
        document.getElementById('titulo-formulario-area').textContent = 'Nova área';
        document.getElementById('botao-salvar-area').textContent = 'Salvar área';
        document.getElementById('area-prazo').value = 60;
        document.getElementById('area-ativa').checked = true;
    }

    function preencherFormularioArea(area) {
        const formulario = document.getElementById('formulario-area-entrega');
        if (!formulario) return;
        formulario.hidden = false;
        document.getElementById('titulo-formulario-area').textContent = 'Editar área';
        document.getElementById('area-id').value = area.id;
        document.getElementById('area-nome').value = area.nome || '';
        document.getElementById('area-prefixo').value = prefixoArea(area);
        document.getElementById('area-tipo-frete').value =
            Number(area.frete_centavos || 0) === 0 ? 'gratis' : 'fixo';
        document.getElementById('area-valor-frete').value =
            area.frete_centavos === null || area.frete_centavos === undefined
                ? '' : (area.frete_centavos / 100).toFixed(2);
        document.getElementById('area-prazo').value = area.prazo_min || 60;
        document.getElementById('area-ativa').checked = areaAtiva(area);
        document.getElementById('botao-salvar-area').textContent = 'Salvar alterações';
        formulario.scrollIntoView({ behavior: 'smooth', block: 'start' });
        document.getElementById('area-nome').focus();
    }

    const formularioArea = document.getElementById('formulario-area-entrega');
    if (formularioArea) {
        document.getElementById('botao-nova-area').addEventListener('click', () => {
            limparFormularioArea();
            formularioArea.hidden = false;
            document.getElementById('area-nome').focus();
        });
        document.getElementById('botao-cancelar-area')
            .addEventListener('click', limparFormularioArea);

        formularioArea.addEventListener('submit', async evento => {
            evento.preventDefault();
            const id = document.getElementById('area-id').value;
            const nome = document.getElementById('area-nome').value.trim();
            const prefixo = document.getElementById('area-prefixo').value.replace(/\D/g, '');
            const tipoFrete = document.getElementById('area-tipo-frete').value;
            const prazo = Number(document.getElementById('area-prazo').value);
            let freteCentavos = 0;
            if (tipoFrete === 'fixo') {
                const valor = Number(
                    document.getElementById('area-valor-frete').value.replace(',', '.'));
                if (!Number.isFinite(valor) || valor < 0) {
                    mostrarMensagem('Informe um valor de frete válido.', 'erro');
                    return;
                }
                freteCentavos = Math.round(valor * 100);
            }
            if (!nome || prefixo.length < 2 || prefixo.length > 8 ||
                !Number.isInteger(prazo) || prazo <= 0) {
                mostrarMensagem(
                    'Informe nome, prefixo do CEP (2 a 8 dígitos) e prazo válido.', 'erro');
                return;
            }
            try {
                await chamarApi(
                    id ? '/api/admin/entregas/areas/' + encodeURIComponent(id)
                       : '/api/admin/entregas/areas',
                    {
                        method: id ? 'PATCH' : 'POST',
                        body: JSON.stringify({
                            nome,
                            prefixo_cep: prefixo,
                            frete_centavos: freteCentavos,
                            prazo_min: prazo,
                            ativo: document.getElementById('area-ativa').checked
                        })
                    });
                mostrarMensagem(id ? 'Área atualizada.' : 'Área cadastrada.', 'sucesso');
                limparFormularioArea();
                await carregarAreasEntrega();
            } catch (erro) {
                mostrarMensagem(erro.message, 'erro');
            }
        });
    }

    const formularioSimularCep = document.getElementById('formulario-simular-cep');
    if (formularioSimularCep) {
        const campoSimularCep = document.getElementById('simular-cep');
        campoSimularCep.addEventListener('input', () => {
            const digitos = campoSimularCep.value.replace(/\D/g, '').slice(0, 8);
            campoSimularCep.value = digitos.length > 5
                ? digitos.slice(0, 5) + '-' + digitos.slice(5) : digitos;
        });
        formularioSimularCep.addEventListener('submit', async evento => {
            evento.preventDefault();
            const cep = campoSimularCep.value.replace(/\D/g, '');
            const caixa = document.getElementById('resultado-simulacao-cep');
            if (cep.length !== 8) {
                caixa.textContent = 'Informe um CEP válido com 8 dígitos.';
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
                    ? 'Atende' + (resultado.area && resultado.area.nome
                        ? ' (' + resultado.area.nome + ')' : '') + ': ' +
                        (Number(resultado.frete_centavos || 0) === 0
                            ? 'frete grátis'
                            : 'frete de ' + formatarCentavosEquipe(resultado.frete_centavos)) +
                        (resultado.prazo_min
                            ? ', prazo estimado de ' + resultado.prazo_min + ' min' : '') + '.'
                    : (resultado.mensagem || 'Ainda não entregamos nesse CEP.');
            } catch (erro) {
                caixa.textContent = 'Não foi possível calcular o frete: ' + erro.message;
            }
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
            const clientes = linhas.find(([rotulo]) => rotulo === 'Clientes cadastrados');
            if (clientes) definirIndicador('indicador-clientes', clientes[1]);
            // Pedidos e planos do Clube ainda não têm backend:
            // os indicadores deles ficam como "—", sem número inventado.
        } catch (erro) {
            // Sem resumo, os indicadores seguem com os dados de
            // produtos/agenda; nada de número fictício no lugar.
            console.error('Resumo indisponível:', erro.message);
        }
    }

    function renderizarClientes() {
        const lista = document.getElementById('lista-clientes');
        if (!lista) return;
        const busca = (document.getElementById('busca-cliente').value || '')
            .trim().toLowerCase();
        const filtrados = clientesCache.filter(cliente =>
            [cliente.full_name, cliente.email, cliente.whatsapp]
                .filter(Boolean).join(' ').toLowerCase().includes(busca));
        if (!filtrados.length) {
            estadoVazio(lista, clientesCache.length
                ? 'Nenhum cliente encontrado para esta busca.'
                : 'Nenhum cliente com agendamento ainda.');
            return;
        }
        lista.replaceChildren(...filtrados.map(cliente => {
            const cartao = criarElemento('article', 'item');
            cartao.appendChild(criarElemento('h4', null, cliente.full_name || 'Cliente'));
            const contato = [cliente.whatsapp, cliente.email].filter(Boolean).join(' · ');
            if (contato) cartao.appendChild(criarElemento('p', null, contato));
            const selo = criarElemento('span', 'chip', 'Plano: em breve');
            cartao.appendChild(selo);
            return cartao;
        }));
    }

    async function carregarClientesDosAgendamentos() {
        const lista = document.getElementById('lista-clientes');
        if (!lista) return;
        try {
            const resultado = await chamarApi('/api/admin/agendamentos', { method: 'GET' });
            const porCliente = new Map();
            (resultado.agendamentos || []).forEach(agendamento => {
                const cliente = agendamento.cliente || {};
                const chave = cliente.email || cliente.whatsapp || cliente.full_name;
                if (chave && !porCliente.has(chave)) porCliente.set(chave, cliente);
            });
            clientesCache = [...porCliente.values()];
            renderizarClientes();
        } catch (erro) {
            estadoVazio(lista, 'Não foi possível carregar os clientes: ' + erro.message);
        }
    }

    const buscaCliente = document.getElementById('busca-cliente');
    if (buscaCliente) buscaCliente.addEventListener('input', renderizarClientes);

    async function carregarFuncionarios() {
        const lista = document.getElementById('lista-funcionarios');
        if (!lista) return;
        estadoVazio(lista, 'Carregando funcionários…');
        try {
            const resultado = await chamarApi('/api/admin/funcionarios', { method: 'GET' });
            const funcionarios = resultado.funcionarios || [];
            if (!funcionarios.length) {
                estadoVazio(lista, 'Nenhum funcionário cadastrado ainda.');
                return;
            }
            lista.replaceChildren(...funcionarios.map(funcionario => {
                const cartao = criarElemento('article', 'item');
                cartao.appendChild(criarElemento('h3', null,
                    funcionario.full_name || funcionario.nome || 'Funcionário'));
                const contato = [funcionario.email, funcionario.whatsapp]
                    .filter(Boolean).join(' · ');
                if (contato) cartao.appendChild(criarElemento('p', null, contato));
                cartao.appendChild(criarElemento('p', null,
                    funcionario.ativo === false ? 'Desativado' : 'Ativo'));

                const acoes = criarElemento('div', 'acoes');
                const botao = criarElemento('button', 'botao secundario',
                    funcionario.ativo === false ? 'Ativar' : 'Desativar');
                botao.type = 'button';
                botao.addEventListener('click', async () => {
                    const ativar = funcionario.ativo === false;
                    if (!window.confirm(
                        (ativar ? 'Ativar' : 'Desativar') + ' este funcionário?')) return;
                    try {
                        await chamarApi(
                            '/api/admin/funcionarios/' + encodeURIComponent(funcionario.id),
                            { method: 'PATCH', body: JSON.stringify({ ativo: ativar }) }
                        );
                        mostrarMensagem('Funcionário atualizado.', 'sucesso');
                        await carregarFuncionarios();
                    } catch (erro) {
                        mostrarMensagem(erro.message, 'erro');
                    }
                });
                acoes.appendChild(botao);
                cartao.appendChild(acoes);
                return cartao;
            }));
        } catch (erro) {
            estadoVazio(lista, 'Não foi possível carregar os funcionários: ' + erro.message);
        }
    }

    const formularioFuncionario = document.getElementById('formulario-funcionario');
    if (formularioFuncionario) {
        formularioFuncionario.addEventListener('submit', async evento => {
            evento.preventDefault();
            const dados = {
                nome: document.getElementById('funcionario-nome').value.trim(),
                email: document.getElementById('funcionario-email').value.trim(),
                whatsapp: document.getElementById('funcionario-whatsapp').value.trim(),
                senha: document.getElementById('funcionario-senha').value
            };
            if (!dados.nome || !dados.email || !dados.whatsapp || dados.senha.length < 8) {
                mostrarMensagem('Preencha nome, e-mail, WhatsApp e uma senha com pelo menos 8 caracteres.', 'erro');
                return;
            }
            try {
                await chamarApi('/api/admin/funcionarios', {
                    method: 'POST',
                    body: JSON.stringify(dados)
                });
                mostrarMensagem('Funcionário cadastrado.', 'sucesso');
                formularioFuncionario.reset();
                await carregarFuncionarios();
            } catch (erro) {
                mostrarMensagem(erro.message, 'erro');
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
        carregarConfigRetirada();
        carregarAreasEntrega();
        if (areaEsperada === 'dono') {
            carregarResumo();
            carregarClientesDosAgendamentos();
            carregarFuncionarios();
        }
    })();
})();
