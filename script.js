// Define o endereço da API conforme o ambiente utilizado.
const API_BASE_URL =
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1'
        ? 'http://localhost:3000'
        : 'https://landing-pet.onrender.com';

// WhatsApp oficial da loja (74 98111-9595), em formato internacional.
// Se GET /api/entregas/config devolver whatsapp_loja, o checkout
// prefere aquele valor e usa este como reserva.
const WHATSAPP_LOJA = '5574981119595';

/* Efeito de rolagem do cabeçalho */
const header = document.querySelector('.header');

if (header) {
    window.addEventListener('scroll', () => {
        if (window.scrollY > 50) {
            header.classList.add('scrolled');
        } else {
            header.classList.remove('scrolled');
        }
    });
}


/* Lista de serviços da Dengo de Pata */
const servicos = [
    {
        nome: 'Banho e tosa',
        imagem: 'img/banho.jpg',
        descricao: 'Banho cuidadoso e tosa para manter a pelagem limpa, saudável e confortável, sempre respeitando as características de cada pet.'
    },
    {
        nome: 'Tosa higiênica',
        imagem: 'img/tosa.jpg',
        descricao: 'Aparos delicados nas regiões que precisam de cuidados especiais, contribuindo para a higiene e o conforto do seu pet.'
    },
    {
        nome: 'Hidratação e estética',
        imagem: 'img/hidratacao-e-estetica.jpg',
        descricao: 'Cuidados estéticos e hidratação da pelagem para ajudar a manter os pelos macios, brilhantes e bem cuidados.'
    },
    {
        nome: 'Atendimento veterinário',
        imagem: 'img/atendimento.jpg',
        descricao: 'Atenção à saúde do seu pet com avaliação e orientação veterinária, considerando as necessidades de cada fase da vida.'
    },
    {
        nome: 'Vacinação',
        imagem: 'img/vacina.jpg',
        descricao: 'Acompanhamento do calendário de vacinação e orientações para manter a prevenção e a proteção do seu companheiro em dia.'
    },
    {
        nome: 'Hospedagem',
        imagem: 'img/hospedagem.png',
        descricao: 'Um espaço preparado para receber seu pet durante sua ausência, com atenção à rotina, ao conforto e ao bem-estar.'
    },
    {
        nome: 'Creche / Day Care',
        imagem: 'img/creche.png',
        descricao: 'Momentos de brincadeira, interação e atividades ao longo do dia, respeitando o ritmo e as necessidades de cada animal.'
    },
    {
        nome: 'Adestramento',
        imagem: 'img/adestramento.png',
        descricao: 'Orientação e atividades de aprendizagem que ajudam a desenvolver bons hábitos e fortalecer a comunicação entre pet e família.'
    },
    {
        nome: 'Táxi pet',
        imagem: 'img/taxi.png',
        descricao: 'Transporte do seu pet com cuidado e atenção, facilitando o deslocamento para os serviços e compromissos combinados.'
    },
    {
        nome: 'Rações e acessórios',
        imagem: 'img/racao.png',
        descricao: 'Uma seleção de produtos para a rotina do seu pet, incluindo alimentação, brinquedos e acessórios.'
    }
];


/* Elementos da seção de serviços */
const listaServicos = document.querySelector('.lista-servicos');
const destaqueServico = document.querySelector('.destaque-servico');

console.log('Lista de serviços:', listaServicos);
console.log('Destaque do serviço:', destaqueServico);
console.log('Quantidade de serviços:', servicos.length);

/* Exibição dos serviços */
if (listaServicos && destaqueServico) {

    let servicoSelecionado = 0;

    function mostrarServico(indice) {

        const servico = servicos[indice];

        if (!servico) return;

        servicoSelecionado = indice;

        /* Atualiza o estado visual e acessível dos botões */
        listaServicos.querySelectorAll('button').forEach((botao, posicao) => {

            const selecionado = posicao === servicoSelecionado;

            botao.classList.toggle('ativo', selecionado);

            botao.setAttribute('aria-pressed', String(selecionado));

        });


        /* Atualiza o painel com as informações do serviço escolhido */
        destaqueServico.innerHTML = `
            <img
                src="${servico.imagem}"
                alt="Imagem ilustrativa de ${servico.nome}"
                loading="lazy"
            >

            <div>
                <span class="texto-superior">
                    FEITO COM CALMA. FEITO COM DENGO.
                </span>

                <h3>${servico.nome}</h3>

                <p>${servico.descricao}</p>

                <footer>
                    <span>Consulte disponibilidade e valores</span>

                    <a
                        class="botao-redondo"
                        href="#contato"
                        aria-label="Consultar ${servico.nome}"
                        title="Consultar serviço"
                    >↗</a>
                </footer>
            </div>
        `;
    }


    /* Cria os dez botões da lista */
    servicos.forEach((servico, indice) => {

        const botao = document.createElement('button');

        botao.type = 'button';
        botao.className = 'item-servico';

        botao.setAttribute('aria-pressed', 'false');

        botao.innerHTML = `
            <span class="numero-item">
                ${String(indice + 1).padStart(2, '0')}
            </span>

            <span>${servico.nome}</span>

            <span class="seta-servico" aria-hidden="true">↗</span>
        `;

        botao.addEventListener('click', () => {
            mostrarServico(indice);
        });

        listaServicos.appendChild(botao);

    });


    /* Exibe o primeiro serviço ao carregar a página */
    mostrarServico(0);

}

/* ==========================================================
   LOJINHA — PRODUTOS REAIS, SACOLA E PREÇOS EM CENTAVOS

   A vitrine vem de GET /api/produtos. Sem produtos ou com a
   API fora do ar, mostramos o estado real: nada de voltar
   aos produtos demonstrativos como se fossem da loja.
   ========================================================== */

let produtos = [];

/* Elementos da loja */
const gradeProdutos = document.querySelector('#grade-produtos');
const botoesFiltro = document.querySelectorAll('.filtro');
const campoBusca = document.querySelector('#busca-produtos');
const mensagemVazia = document.querySelector('#mensagem-vazia');
const mensagemCarrinho = document.querySelector('#mensagem-carrinho');
const estadoProdutos = document.querySelector('#estado-produtos');
const botaoLimpar = document.querySelector('#limpar-filtros');

/* Estado dos filtros */
let categoriaSelecionada = 'todos';
let textoBusca = '';

/* Cria elemento com texto seguro, sem innerHTML com dado da API. */
function criarElementoLoja(tag, classe, texto) {
    const elemento = document.createElement(tag);
    if (classe) elemento.className = classe;
    if (texto !== undefined && texto !== null) elemento.textContent = texto;
    return elemento;
}

/* Dinheiro sempre em centavos, formatado em pt-BR. */
function formatarCentavos(centavos) {
    return (Number(centavos || 0) / 100).toLocaleString('pt-BR', {
        style: 'currency',
        currency: 'BRL'
    });
}

/* Só aceita imagem http(s) ou caminho relativo simples do site. */
function imagemSeguraLoja(url) {
    if (!url || typeof url !== 'string') return null;
    if (/^(img\/|\.\/img\/|\/)/.test(url)) return url;
    try {
        const analisada = new URL(url);
        return (analisada.protocol === 'https:' || analisada.protocol === 'http:')
            ? url
            : null;
    } catch (erro) {
        return null;
    }
}

function produtoEsgotadoLoja(produto) {
    return produto.disponivel === false ||
        (produto.estoque !== null && produto.estoque !== undefined &&
            Number(produto.estoque) <= 0);
}

/* Exibe os produtos reais na página */
function mostrarProdutos(lista) {
    gradeProdutos.replaceChildren();

    lista.forEach(produto => {
        const esgotado = produtoEsgotadoLoja(produto);
        const cartao = criarElementoLoja('article', 'produto' + (esgotado ? ' produto-esgotado' : ''));

        const caixaImagem = criarElementoLoja('div', 'imagem-produto');
        const urlImagem = imagemSeguraLoja(produto.imagem_url);
        if (urlImagem) {
            const imagem = document.createElement('img');
            imagem.src = urlImagem;
            imagem.alt = produto.nome || 'Produto da Dengo de Pata';
            imagem.loading = 'lazy';
            imagem.addEventListener('error', () => {
                caixaImagem.replaceChildren(
                    criarElementoLoja('span', 'produto-sem-foto', 'Foto em breve')
                );
            }, { once: true });
            caixaImagem.appendChild(imagem);
        } else {
            caixaImagem.appendChild(
                criarElementoLoja('span', 'produto-sem-foto', 'Foto em breve')
            );
        }
        if (esgotado) {
            caixaImagem.appendChild(criarElementoLoja('span', 'selo-esgotado', 'Esgotado'));
        }
        cartao.appendChild(caixaImagem);

        const rotulosPara = {
            caes: 'Cães', gatos: 'Gatos', caes_e_gatos: 'Cães e gatos'
        };
        cartao.appendChild(criarElementoLoja('small', 'categoria-produto',
            [produto.categoria, rotulosPara[produto.para] || produto.para]
                .filter(Boolean).join(' · ') || 'Curadoria Dengo'));
        cartao.appendChild(criarElementoLoja('h3', null, produto.nome || 'Produto'));

        const detalhes = [produto.marca, produto.tamanho_volume].filter(Boolean).join(' · ');
        if (detalhes) cartao.appendChild(criarElementoLoja('p', 'detalhe-produto', detalhes));
        if (produto.descricao) {
            cartao.appendChild(criarElementoLoja('p', 'descricao-produto', produto.descricao));
        }

        const inferior = criarElementoLoja('div', 'produto-inferior');
        inferior.appendChild(criarElementoLoja('strong', 'preco-produto',
            formatarCentavos(produto.preco_centavos)));

        if (esgotado) {
            inferior.appendChild(criarElementoLoja('span', 'texto-esgotado', 'Esgotado'));
        } else {
            const botao = criarElementoLoja('button', 'botao-adicionar', '+');
            botao.type = 'button';
            botao.dataset.produtoId = String(produto.id);
            botao.setAttribute('aria-label', 'Adicionar ' + (produto.nome || 'produto') + ' à sacola');
            inferior.appendChild(botao);
        }
        cartao.appendChild(inferior);
        gradeProdutos.appendChild(cartao);
    });

    mensagemVazia.hidden = lista.length > 0;
    if (estadoProdutos) {
        estadoProdutos.hidden = produtos.length > 0;
        if (!produtos.length) {
            estadoProdutos.textContent = 'Nenhum produto publicado na lojinha ainda.';
        }
    }
}

/* Aplica os filtros e a pesquisa */
function filtrarProdutos() {
    const busca = textoBusca.trim().toLowerCase();
    const resultados = produtos.filter(produto => {
        const correspondeCategoria =
            categoriaSelecionada === 'todos' ||
            produto.categoria === categoriaSelecionada;
        const texto = [produto.nome, produto.marca, produto.categoria, produto.tamanho_volume]
            .filter(Boolean).join(' ').toLowerCase();
        return correspondeCategoria && (!busca || texto.includes(busca));
    });
    mostrarProdutos(resultados);
}

/* Busca a vitrine real; equipe logada recebe todos os produtos
   da API, então a vitrine filtra publicados com preço aqui. */
async function carregarProdutosLoja() {
    if (estadoProdutos) {
        estadoProdutos.hidden = false;
        estadoProdutos.textContent = 'Carregando produtos da loja…';
    }
    try {
        const resposta = await fetch(`${API_BASE_URL}/api/produtos`, {
            method: 'GET',
            credentials: 'include'
        });
        const resultado = await resposta.json().catch(() => null);
        if (!resposta.ok) {
            throw new Error((resultado && resultado.mensagem) || 'Não foi possível carregar os produtos.');
        }
        produtos = (resultado.produtos || []).filter(produto =>
            produto.publicado && produto.preco_centavos !== null &&
            produto.preco_centavos !== undefined);
        filtrarProdutos();
    } catch (erro) {
        produtos = [];
        gradeProdutos.replaceChildren();
        mensagemVazia.hidden = true;
        if (estadoProdutos) {
            estadoProdutos.hidden = false;
            estadoProdutos.textContent =
                'Não foi possível carregar os produtos agora. Tente novamente em instantes.';
        }
        console.error('Erro ao carregar produtos:', erro);
    }
}

/* Seleciona uma categoria */
botoesFiltro.forEach(botao => {
    botao.addEventListener('click', () => {
        categoriaSelecionada = botao.dataset.categoria;
        botoesFiltro.forEach(item => item.classList.remove('ativo'));
        botao.classList.add('ativo');
        filtrarProdutos();
    });
});

/* Pesquisa pelo nome, marca, categoria ou tamanho */
campoBusca.addEventListener('input', () => {
    textoBusca = campoBusca.value;
    filtrarProdutos();
});

/* Limpa os filtros */
botaoLimpar.addEventListener('click', () => {
    categoriaSelecionada = 'todos';
    textoBusca = '';
    campoBusca.value = '';
    botoesFiltro.forEach(botao => {
        botao.classList.toggle('ativo', botao.dataset.categoria === 'todos');
    });
    filtrarProdutos();
});

/* Sacola: itens guardam produto_id, quantidade e preço em centavos. */
let carrinho = [];

/* Elementos do carrinho */
const abrirCarrinho = document.querySelector('#abrir-carrinho');
const fecharCarrinho = document.querySelector('#fechar-carrinho');
const fundoCarrinho = document.querySelector('#fundo-carrinho');
const itensCarrinho = document.querySelector('#itens-carrinho');
const totalCarrinho = document.querySelector('#total-carrinho');
const quantidadeCarrinho = document.querySelector('#quantidade-carrinho');
const botaoFinalizar = document.querySelector('.botao-finalizar');

/* Elementos da janela de confirmação */
const janelaConfirmacao = document.querySelector('#janela-confirmacao');
const resumoConfirmacao = document.querySelector('#resumo-confirmacao');
const fecharConfirmacao = document.querySelector('#fechar-confirmacao');

function subtotalCarrinhoCentavos() {
    return carrinho.reduce(
        (total, item) => total + item.preco_centavos * item.quantidade, 0);
}

function quantidadeMaximaItem(item) {
    return item.estoque === null || item.estoque === undefined
        ? Infinity
        : Math.max(0, Number(item.estoque));
}

/* Abre o painel */
function abrirPainelCarrinho() {
    fundoCarrinho.classList.add('aberto');
    fundoCarrinho.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
}

/* Fecha o painel */
function fecharPainelCarrinho() {
    fundoCarrinho.classList.remove('aberto');
    fundoCarrinho.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
}

function montarImagemItem(item, classe) {
    const url = imagemSeguraLoja(item.imagem_url);
    if (!url) return criarElementoLoja('span', classe + ' item-sem-foto', 'Foto em breve');
    const imagem = document.createElement('img');
    imagem.src = url;
    imagem.alt = item.nome || 'Produto';
    imagem.className = classe;
    imagem.addEventListener('error', () => {
        imagem.replaceWith(criarElementoLoja('span', classe + ' item-sem-foto', 'Foto em breve'));
    }, { once: true });
    return imagem;
}

function botaoQuantidade(acao, id, texto, rotulo) {
    const botao = criarElementoLoja('button', null, texto);
    botao.type = 'button';
    botao.dataset.acao = acao;
    botao.dataset.id = String(id);
    botao.setAttribute('aria-label', rotulo);
    return botao;
}

/* Atualiza os produtos e valores do carrinho */
function atualizarCarrinho() {
    itensCarrinho.replaceChildren();

    if (carrinho.length === 0) {
        itensCarrinho.appendChild(
            criarElementoLoja('p', 'carrinho-vazio', 'Sua sacola ainda está vazia.'));
    }

    carrinho.forEach(item => {
        const elemento = criarElementoLoja('div', 'item-carrinho');
        elemento.appendChild(montarImagemItem(item, 'imagem-item-carrinho'));

        const informacoes = criarElementoLoja('div', 'informacoes-item-carrinho');
        informacoes.appendChild(criarElementoLoja('h3', null, item.nome));
        const detalhes = [item.marca, item.tamanho_volume].filter(Boolean).join(' · ');
        if (detalhes) informacoes.appendChild(criarElementoLoja('p', null, detalhes));
        informacoes.appendChild(criarElementoLoja('p', null,
            formatarCentavos(item.preco_centavos * item.quantidade)));

        const quantidade = criarElementoLoja('div', 'quantidade-item-carrinho');
        quantidade.append(
            botaoQuantidade('diminuir', item.produto_id, '−', 'Diminuir quantidade de ' + item.nome),
            criarElementoLoja('span', null, String(item.quantidade)),
            botaoQuantidade('aumentar', item.produto_id, '+', 'Aumentar quantidade de ' + item.nome)
        );
        informacoes.appendChild(quantidade);
        elemento.appendChild(informacoes);

        const remover = criarElementoLoja('button', 'remover-item', 'Remover');
        remover.type = 'button';
        remover.dataset.acao = 'remover';
        remover.dataset.id = String(item.produto_id);
        elemento.appendChild(remover);
        itensCarrinho.appendChild(elemento);
    });

    quantidadeCarrinho.textContent = carrinho.reduce(
        (total, item) => total + item.quantidade, 0);
    totalCarrinho.textContent = formatarCentavos(subtotalCarrinhoCentavos());
    botaoFinalizar.disabled = carrinho.length === 0;
}

/* Abre a janela de confirmação */
function abrirConfirmacao() {
    janelaConfirmacao.classList.add('aberta');
    janelaConfirmacao.setAttribute('aria-hidden', 'false');
}

/* Atualiza os produtos exibidos na janela de confirmação */
function atualizarConfirmacao() {
    resumoConfirmacao.replaceChildren();

    if (carrinho.length === 0) {
        resumoConfirmacao.appendChild(criarElementoLoja(
            'p', 'mensagem-confirmacao-vazia', 'Sua sacola está vazia.'));
    }

    carrinho.forEach(item => {
        const elemento = criarElementoLoja('div', 'item-confirmacao');
        const informacoes = criarElementoLoja('div', 'informacoes-confirmacao');
        informacoes.appendChild(criarElementoLoja('h3', null, item.nome));
        informacoes.appendChild(criarElementoLoja('p', null,
            formatarCentavos(item.preco_centavos * item.quantidade)));
        elemento.appendChild(informacoes);

        const controles = criarElementoLoja('div', 'controles-confirmacao');
        controles.append(
            botaoQuantidade('diminuir', item.produto_id, '−', 'Diminuir quantidade'),
            criarElementoLoja('span', null, String(item.quantidade)),
            botaoQuantidade('aumentar', item.produto_id, '+', 'Aumentar quantidade')
        );
        elemento.appendChild(controles);
        resumoConfirmacao.appendChild(elemento);
    });

    const total = criarElementoLoja('div', 'total-confirmacao');
    total.append(
        criarElementoLoja('strong', null, 'Valor total'),
        criarElementoLoja('strong', null, formatarCentavos(subtotalCarrinhoCentavos()))
    );
    resumoConfirmacao.appendChild(total);
}

function alterarQuantidadeCarrinho(id, acao) {
    const item = carrinho.find(produto => String(produto.produto_id) === String(id));
    if (!item) return;

    if (acao === 'aumentar') {
        if (item.quantidade >= quantidadeMaximaItem(item)) {
            mensagemCarrinho.textContent =
                'Essa é a quantidade disponível de ' + item.nome + ' no estoque.';
            return;
        }
        item.quantidade++;
    }
    if (acao === 'diminuir') {
        item.quantidade--;
        if (item.quantidade <= 0) {
            carrinho = carrinho.filter(produto => produto.produto_id !== item.produto_id);
        }
    }
    if (acao === 'remover') {
        carrinho = carrinho.filter(produto => produto.produto_id !== item.produto_id);
    }
    atualizarCarrinho();
    atualizarConfirmacao();
}

/* Adiciona produtos ao carrinho */
gradeProdutos.addEventListener('click', event => {
    const botao = event.target.closest('.botao-adicionar');
    if (!botao) return;

    const produto = produtos.find(item => String(item.id) === botao.dataset.produtoId);
    if (!produto || produtoEsgotadoLoja(produto)) return;

    const existente = carrinho.find(item => item.produto_id === produto.id);
    if (existente) {
        if (existente.quantidade >= quantidadeMaximaItem(existente)) {
            mensagemCarrinho.textContent =
                'Essa é a quantidade disponível de ' + produto.nome + ' no estoque.';
            return;
        }
        existente.quantidade++;
    } else {
        carrinho.push({
            produto_id: produto.id,
            nome: produto.nome,
            marca: produto.marca || null,
            tamanho_volume: produto.tamanho_volume || null,
            imagem_url: produto.imagem_url || null,
            preco_centavos: Number(produto.preco_centavos),
            estoque: produto.estoque === undefined ? null : produto.estoque,
            quantidade: 1
        });
    }

    atualizarCarrinho();
    atualizarConfirmacao();
    abrirConfirmacao();
    mensagemCarrinho.textContent = produto.nome + ' foi adicionado à sacola.';
});

/* Controla as quantidades na janela de confirmação */
resumoConfirmacao.addEventListener('click', event => {
    const botao = event.target.closest('[data-acao]');
    if (botao) alterarQuantidadeCarrinho(botao.dataset.id, botao.dataset.acao);
});

/* Fecha a janela de confirmação */
function fecharJanelaConfirmacao() {
    janelaConfirmacao.classList.remove('aberta');
    janelaConfirmacao.setAttribute('aria-hidden', 'true');
}

fecharConfirmacao.addEventListener('click', fecharJanelaConfirmacao);

/* Abre e fecha o carrinho */
abrirCarrinho.addEventListener('click', abrirPainelCarrinho);
fecharCarrinho.addEventListener('click', fecharPainelCarrinho);
fundoCarrinho.addEventListener('click', event => {
    if (event.target === fundoCarrinho) fecharPainelCarrinho();
});

/* Controla a quantidade e a remoção dos produtos */
itensCarrinho.addEventListener('click', event => {
    const botao = event.target.closest('[data-acao]');
    if (botao) alterarQuantidadeCarrinho(botao.dataset.id, botao.dataset.acao);
});

/* Fecha as janelas com a tecla Escape */
document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    // Checkout e Meus pedidos cuidam do próprio Escape em loja/pedidos.js.
    if (document.querySelector('.fundo-checkout.aberto')) return;

    if (janelaAgendamento.classList.contains('aberta')) {
        fecharJanelaAgendamento();
    } else if (janelaConfirmacao.classList.contains('aberta')) {
        fecharJanelaConfirmacao();
    } else if (fundoCarrinho.classList.contains('aberto')) {
        fecharPainelCarrinho();
    } else if (ampliacaoFoto.classList.contains('aberta')) {
        fecharFoto();
    }
});

/* Ponte mínima para o checkout (loja/pedidos.js) usar a sacola
   sem duplicar o estado dela. */
window.DengoLoja = {
    obterCarrinho: () => carrinho.map(item => ({ ...item })),
    subtotalCentavos: subtotalCarrinhoCentavos,
    limparCarrinho: () => {
        carrinho = [];
        atualizarCarrinho();
        atualizarConfirmacao();
    },
    fecharSacola: fecharPainelCarrinho,
    fecharConfirmacao: fecharJanelaConfirmacao,
    recarregarProdutos: carregarProdutosLoja
};

/* Exibe o carrinho inicialmente vazio e busca a vitrine real */
atualizarCarrinho();
carregarProdutosLoja();

/* ==========================================================
   SERVIÇOS E PREÇOS POR PORTE — GET /api/servicos

   Os valores vêm da loja (centavos inteiros). Sem resposta da
   API, mostramos o aviso honesto de que o preço será
   confirmado pela loja: nenhum valor é inventado aqui.
   Serviço: { id, nome, descricao, preco_pequeno_centavos,
     preco_medio_centavos, preco_grande_centavos,
     preco_fixo_centavos, a_partir_de, cobrado_por
     ('atendimento'|'diaria'|'sessao'), especie
     ('caes'|'gatos'|'caes_e_gatos'), duracao_min, ativo, ordem }
   ========================================================== */

let servicosApi = null; // null = ainda carregando
let servicosApiErro = false;

const ROTULOS_PORTE = {
    pequeno: 'Pequeno',
    medio: 'Médio',
    grande: 'Grande'
};

const FAIXAS_PORTE = {
    pequeno: 'até 10 kg',
    medio: 'até 25 kg',
    grande: 'acima de 25 kg'
};

const CAMPOS_PRECO_PORTE = {
    pequeno: 'preco_pequeno_centavos',
    medio: 'preco_medio_centavos',
    grande: 'preco_grande_centavos'
};

/* Porte pelo peso do pet: pequeno até 10 kg, médio até 25 kg,
   grande acima de 25 kg. Sem peso válido, devolve null. */
function porteDoPeso(pesoKg) {
    const peso = Number(pesoKg);
    if (!Number.isFinite(peso) || peso <= 0) return null;
    if (peso <= 10) return 'pequeno';
    if (peso <= 25) return 'medio';
    return 'grande';
}

/* Formata valores em reais (usado no Táxi Pet). */
function formatarPreco(valor) {
    return valor.toLocaleString('pt-BR', {
        style: 'currency',
        currency: 'BRL'
    });
}

const SUFIXO_COBRADO_POR = { diaria: '/diária', sessao: '/sessão' };

/* Preço de serviço em centavos, com "a partir de" e o sufixo
   de cobrado_por ('/diária', '/sessão' ou nada no atendimento).
   Preço null (porte não atendido) vira null. */
function formatarPrecoServico(centavos, servico) {
    if (centavos === null || centavos === undefined) return null;
    const valor = formatarPreco(Number(centavos) / 100);
    const sufixo = servico ? (SUFIXO_COBRADO_POR[servico.cobrado_por] || '') : '';
    const comSufixo = valor + sufixo;
    return servico && servico.a_partir_de
        ? 'a partir de ' + comSufixo
        : comSufixo;
}

function servicoTemPrecoPorPorte(servico) {
    return Object.values(CAMPOS_PRECO_PORTE).some(campo =>
        servico[campo] !== null && servico[campo] !== undefined);
}

/* Texto de preço para resumo/WhatsApp. Com porte conhecido,
   mostra o valor daquele porte; sem porte, os três. */
function textoPrecoServico(servico, porte) {
    const fixo = formatarPrecoServico(servico.preco_fixo_centavos, servico);
    if (fixo && !servicoTemPrecoPorPorte(servico)) return fixo;
    if (porte) {
        const doPorte = formatarPrecoServico(servico[CAMPOS_PRECO_PORTE[porte]], servico);
        if (doPorte) return 'Porte ' + ROTULOS_PORTE[porte].toLowerCase() + ': ' + doPorte;
        if (fixo) return fixo;
        return 'A confirmar pela loja';
    }
    // Porte null = loja não atende aquele porte: não exibe valor.
    const partes = Object.keys(CAMPOS_PRECO_PORTE)
        .map(chave => {
            const preco = formatarPrecoServico(servico[CAMPOS_PRECO_PORTE[chave]], servico);
            return preco ? ROTULOS_PORTE[chave] + ' ' + preco : null;
        })
        .filter(Boolean);
    return (fixo ? 'Fixo ' + fixo + ' · ' : '') + partes.join(' · ');
}

/* Casa o nome escolhido no formulário com o nome da API,
   ignorando acento/caixa/barra e os apelidos já usados no site
   ("Atendimento veterinário" = "Consulta veterinária"). */
function normalizarNomeServico(nome) {
    return String(nome || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\//g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

const APELIDOS_SERVICO = {
    'atendimento veterinario': 'consulta veterinaria'
};

function encontrarServicoApi(nomeSelecionado) {
    if (!servicosApi) return null;
    let alvo = normalizarNomeServico(nomeSelecionado);
    alvo = APELIDOS_SERVICO[alvo] || alvo;
    return servicosApi.find(servico =>
        normalizarNomeServico(servico.nome) === alvo) || null;
}

/* Tabela de preços da seção 05, com os valores reais da API. */
const listaPrecos = document.querySelector('#lista-precos');

function linhaAvisoPrecos(texto) {
    const linha = document.createElement('tr');
    const celula = document.createElement('td');
    celula.colSpan = 4;
    celula.textContent = texto;
    linha.appendChild(celula);
    return linha;
}

function renderizarTabelaPrecos() {
    if (!listaPrecos) return;
    listaPrecos.replaceChildren();

    if (servicosApiErro) {
        listaPrecos.appendChild(linhaAvisoPrecos(
            'Não foi possível carregar os preços agora. ' +
            'Os valores são confirmados pela loja no agendamento.'));
        return;
    }
    if (servicosApi === null) {
        listaPrecos.appendChild(linhaAvisoPrecos('Carregando preços…'));
        return;
    }
    if (!servicosApi.length) {
        listaPrecos.appendChild(linhaAvisoPrecos(
            'Nenhum serviço com preço cadastrado ainda. ' +
            'Consulte os valores com a loja.'));
        return;
    }

    servicosApi.forEach(servico => {
        const linha = document.createElement('tr');
        const nome = document.createElement('th');
        nome.scope = 'row';
        nome.textContent = servico.nome || 'Serviço';
        linha.appendChild(nome);

        const fixo = formatarPrecoServico(servico.preco_fixo_centavos, servico);
        if (fixo && !servicoTemPrecoPorPorte(servico)) {
            const celula = document.createElement('td');
            celula.colSpan = 3;
            celula.textContent = fixo;
            linha.appendChild(celula);
        } else {
            Object.keys(CAMPOS_PRECO_PORTE).forEach(chave => {
                const celula = document.createElement('td');
                celula.textContent =
                    formatarPrecoServico(servico[CAMPOS_PRECO_PORTE[chave]], servico) || '—';
                linha.appendChild(celula);
            });
            if (fixo) {
                const detalhe = document.createElement('small');
                detalhe.textContent = ' (fixo: ' + fixo + ')';
                nome.appendChild(detalhe);
            }
        }
        listaPrecos.appendChild(linha);
    });
}

async function carregarServicosApi() {
    try {
        const resposta = await fetch(API_BASE_URL + '/api/servicos', {
            credentials: 'include'
        });
        const resultado = await resposta.json().catch(() => null);
        if (!resposta.ok) {
            throw new Error(
                (resultado && resultado.mensagem) || 'Erro ao carregar serviços.');
        }
        servicosApi = (resultado && resultado.servicos) || [];
        servicosApiErro = false;
    } catch (erro) {
        console.error('Serviços indisponíveis:', erro.message);
        servicosApi = [];
        servicosApiErro = true;
    }
    renderizarTabelaPrecos();
    atualizarPrecoServicoAgendamento();
}

renderizarTabelaPrecos();
carregarServicosApi();


/* Consulta demonstrativa de hospedagem */
const botaoHospedagem = document.querySelector('#consultar-hospedagem');
const mensagemHospedagem = document.querySelector('#mensagem-hospedagem');

if (botaoHospedagem && mensagemHospedagem) {
    botaoHospedagem.addEventListener('click', () => {
        mensagemHospedagem.textContent =
            'Esta é uma consulta demonstrativa. Entre em contato para informações sobre hospedagem.';
    });
}


/* Ampliação das imagens da galeria */
const itensGaleria = document.querySelectorAll('.item-galeria');
const ampliacaoFoto = document.querySelector('#ampliacao-foto');
const fotoAmpliada = document.querySelector('#foto-ampliada');
const fecharAmpliacao = document.querySelector('#fechar-ampliacao');

function abrirFoto(caminho, descricao) {
    fotoAmpliada.src = caminho;
    fotoAmpliada.alt = descricao;

    ampliacaoFoto.classList.add('aberta');
    ampliacaoFoto.setAttribute('aria-hidden', 'false');
}

function fecharFoto() {
    ampliacaoFoto.classList.remove('aberta');
    ampliacaoFoto.setAttribute('aria-hidden', 'true');

    fotoAmpliada.src = '';
}

itensGaleria.forEach(item => {
    item.addEventListener('click', () => {
        abrirFoto(
            item.dataset.imagem,
            item.dataset.descricao
        );
    });
});

fecharAmpliacao.addEventListener('click', fecharFoto);

/* Fecha ao clicar fora da fotografia */
ampliacaoFoto.addEventListener('click', event => {
    if (event.target === ampliacaoFoto) {
        fecharFoto();
    }
});

/* Fecha ao pressionar Escape */
document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && ampliacaoFoto.classList.contains('aberta')) {
        fecharFoto();
    }
});


/* Depoimentos demonstrativos */
const avaliacoes = [
    {
        texto: 'O cuidado e a atenção com cada detalhe fazem toda a diferença. Meu pet merece esse carinho!',
        nome: 'Marcelo',
        pet: 'Tutor do Thor',
        imagem: 'img/galeria-companhia.jpg'
    },
    {
        texto: 'Um ambiente acolhedor, pensado para o bem-estar dos animais. É muito bom saber que eles estão em boas mãos.',
        nome: 'Camila',
        pet: 'Tutora da Mel',
        imagem: 'img/galeria-cuidado.jpg'
    },
    {
        texto: 'Adorei a proposta de cuidado e a atenção com as necessidades de cada pet. Muito carinho envolvido!',
        nome: 'Rafael',
        pet: 'Tutor do Bento',
        imagem: 'img/galeria-brincadeira.jpg'
    }
];

/* Elementos do carrossel */
const textoAvaliacao = document.querySelector('#texto-avaliacao');
const nomeAvaliacao = document.querySelector('#nome-avaliacao');
const petAvaliacao = document.querySelector('#pet-avaliacao');
const imagemAvaliacao = document.querySelector('#imagem-avaliacao');
const contadorAvaliacoes = document.querySelector('#contador-avaliacoes');

const botaoAnterior = document.querySelector('#avaliacao-anterior');
const botaoProximo = document.querySelector('#proxima-avaliacao');

let avaliacaoAtual = 0;

/* Exibe o depoimento selecionado */
function mostrarAvaliacao() {
    const avaliacao = avaliacoes[avaliacaoAtual];

    textoAvaliacao.textContent = `“${avaliacao.texto}”`;
    nomeAvaliacao.textContent = avaliacao.nome;
    petAvaliacao.textContent = avaliacao.pet;
    imagemAvaliacao.src = avaliacao.imagem;
    imagemAvaliacao.alt = `Pet ilustrativo: ${avaliacao.pet}`;

    contadorAvaliacoes.textContent =
        `${avaliacaoAtual + 1} / ${avaliacoes.length}`;
}

/* Navega para o depoimento anterior */
botaoAnterior.addEventListener('click', () => {
    avaliacaoAtual--;

    if (avaliacaoAtual < 0) {
        avaliacaoAtual = avaliacoes.length - 1;
    }

    mostrarAvaliacao();
});

/* Navega para o próximo depoimento */
botaoProximo.addEventListener('click', () => {
    avaliacaoAtual++;

    if (avaliacaoAtual >= avaliacoes.length) {
        avaliacaoAtual = 0;
    }

    mostrarAvaliacao();
});

/* Exibe o primeiro depoimento */
mostrarAvaliacao();

/* Formulário da newsletter */
const formularioNewsletter = document.querySelector('#formulario-newsletter');
const mensagemNewsletter = document.querySelector('#mensagem-newsletter');

if (formularioNewsletter && mensagemNewsletter) {
    formularioNewsletter.addEventListener('submit', async event => {
        event.preventDefault();

        // Captura os dados preenchidos no formulário.
        const dadosNewsletter = {
            nome: document.querySelector('#nome-newsletter').value.trim(),
            email: document.querySelector('#email-newsletter').value.trim(),
            whatsapp: document.querySelector('#whatsapp-newsletter').value.trim(),
            preferencia: document.querySelector('#preferencia-newsletter').value
        };

        try {
            // Envia os dados para a rota de cadastro da newsletter.
            const resposta = await fetch(`${API_BASE_URL}/api/newsletter`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(dadosNewsletter)
            });

            const resultado = await resposta.json();

            if (!resposta.ok) {
                throw new Error(
                    resultado.mensagem || 'Não foi possível realizar o cadastro.'
                );
            }

            mensagemNewsletter.textContent = resultado.mensagem;
            mensagemNewsletter.style.color = 'var(--color-beige)';

            formularioNewsletter.reset();

        } catch (erro) {
            // Exibe a mensagem de erro enviada pelo backend.
            mensagemNewsletter.textContent = erro.message;
            mensagemNewsletter.style.color = '#b34b4b';

            console.error('Erro ao enviar newsletter:', erro);
        }
    });
}

/* Formulário de contato */
const formularioContato = document.querySelector('#formulario-contato');
const mensagemContatoStatus = document.querySelector('#mensagem-contato-status');

if (formularioContato && mensagemContatoStatus) {
    formularioContato.addEventListener('submit', event => {
        event.preventDefault();

        mensagemContatoStatus.textContent =
            'Mensagem registrada.';

        formularioContato.reset();
    });
}

/* Elementos dos botões de agendamento */
const botoesAgendamento = document.querySelectorAll('.botao-principal[href="#agendamento"]');
const botaoConsultarHospedagem = document.querySelector('#consultar-hospedagem');

const janelaAgendamento = document.querySelector('#janela-agendamento');
const fecharAgendamento = document.querySelector('#fechar-agendamento');

const servicoAgendamento = document.querySelector('#servico-agendamento');


/* ========================================
   TÁXI PET — ELEMENTOS DO FORMULÁRIO
======================================== */

const camposTaxiPet = document.querySelector('#campos-taxi-pet');
const origemTaxi = document.querySelector('#origem-taxi');
const destinoTaxi = document.querySelector('#destino-taxi');
const botaoCalcularTaxi = document.querySelector('#calcular-taxi');
const resultadoTaxi = document.querySelector('#resultado-taxi');
const distanciaTaxi = document.querySelector('#distancia-taxi');
const valorTaxi = document.querySelector('#valor-taxi');
const tipoPercursoTaxi = document.querySelector('#tipo-percurso-taxi');


const formularioAgendamento = document.querySelector('#formulario-agendamento');
const resumoAgendamento = document.querySelector('#resumo-agendamento');
const informacoesResumo = document.querySelector('#informacoes-resumo');
const botaoEditarAgendamento = document.querySelector('#editar-agendamento');
const botaoConfirmarAgendamento = document.querySelector('#confirmar-agendamento');

/* ========================================
   PREÇO DO SERVIÇO NO AGENDAMENTO

   Ao escolher o serviço, mostra o preço de GET /api/servicos.
   Com peso informado, o porte é calculado (pequeno até 10 kg,
   médio até 25 kg, grande acima de 25 kg) e destacado; sem
   peso, vale o porte escolhido no formulário. Sem preço da
   API, avisa que a loja confirma — sem travar o agendamento.
======================================== */

const caixaPrecoServico = document.querySelector('#preco-servico-agendamento');
const campoPortePet = document.querySelector('#porte-pet');
const campoPesoPet = document.querySelector('#peso-pet');

function porteSelecionadoAgendamento() {
    const peloPeso = campoPesoPet ? porteDoPeso(campoPesoPet.value) : null;
    if (peloPeso) return peloPeso;
    const escolhido = campoPortePet
        ? normalizarNomeServico(campoPortePet.value)
        : '';
    return CAMPOS_PRECO_PORTE[escolhido] ? escolhido : null;
}

function textoPrecoResumoAgendamento() {
    const nome = servicoAgendamento ? servicoAgendamento.value : '';
    if (!nome || nome === 'Táxi pet') return 'A confirmar pela loja';
    const servico = encontrarServicoApi(nome);
    if (!servico) return 'A confirmar pela loja';
    return textoPrecoServico(servico, porteSelecionadoAgendamento());
}

function atualizarPrecoServicoAgendamento() {
    if (!caixaPrecoServico || !servicoAgendamento) return;
    const nome = servicoAgendamento.value;

    // Táxi Pet tem cálculo próprio por percurso, logo abaixo.
    if (!nome || nome === 'Táxi pet') {
        caixaPrecoServico.hidden = true;
        caixaPrecoServico.replaceChildren();
        return;
    }

    caixaPrecoServico.hidden = false;
    caixaPrecoServico.replaceChildren();

    const aviso = texto => {
        const paragrafo = document.createElement('p');
        paragrafo.className = 'preco-servico-aviso';
        paragrafo.textContent = texto;
        caixaPrecoServico.appendChild(paragrafo);
    };

    if (servicosApi === null) {
        aviso('Carregando o preço deste serviço…');
        return;
    }

    const servico = encontrarServicoApi(nome);
    if (servicosApiErro || !servico) {
        aviso('Não foi possível carregar o preço agora. ' +
            'O valor será confirmado pela loja — você pode continuar o agendamento normalmente.');
        return;
    }

    const titulo = document.createElement('p');
    titulo.className = 'preco-servico-titulo';
    titulo.textContent = 'Preço de ' + (servico.nome || nome) +
        (servico.duracao_min ? ' · cerca de ' + servico.duracao_min + ' min' : '');
    caixaPrecoServico.appendChild(titulo);

    if (servico.descricao) {
        const descricao = document.createElement('p');
        descricao.className = 'preco-servico-descricao';
        descricao.textContent = servico.descricao;
        caixaPrecoServico.appendChild(descricao);
    }

    const porte = porteSelecionadoAgendamento();
    const fixo = formatarPrecoServico(servico.preco_fixo_centavos, servico);

    if (fixo && !servicoTemPrecoPorPorte(servico)) {
        const valor = document.createElement('p');
        valor.className = 'preco-servico-valor';
        valor.textContent = fixo;
        caixaPrecoServico.appendChild(valor);
        return;
    }

    const lista = document.createElement('ul');
    lista.className = 'precos-por-porte';
    // Porte null = loja não atende aquele porte: sem chip dele.
    Object.keys(CAMPOS_PRECO_PORTE).forEach(chave => {
        const valor = formatarPrecoServico(servico[CAMPOS_PRECO_PORTE[chave]], servico);
        if (!valor) return;
        const item = document.createElement('li');
        if (porte === chave) item.className = 'destaque';
        const rotulo = document.createElement('span');
        rotulo.textContent = ROTULOS_PORTE[chave] + ' (' + FAIXAS_PORTE[chave] + ')';
        const preco = document.createElement('strong');
        preco.textContent = valor;
        item.append(rotulo, preco);
        lista.appendChild(item);
    });
    caixaPrecoServico.appendChild(lista);

    if (fixo) aviso('Preço fixo: ' + fixo);

    if (porte && servico[CAMPOS_PRECO_PORTE[porte]] !== null &&
        servico[CAMPOS_PRECO_PORTE[porte]] !== undefined) {
        const resumo = document.createElement('p');
        resumo.className = 'preco-servico-resumo';
        resumo.textContent = textoPrecoServico(servico, porte) +
            ' — porte ' + ROTULOS_PORTE[porte].toLowerCase() +
            ' (' + FAIXAS_PORTE[porte] + ').';
        caixaPrecoServico.appendChild(resumo);
    } else if (porte) {
        aviso('Para o porte ' + ROTULOS_PORTE[porte].toLowerCase() +
            ' (' + FAIXAS_PORTE[porte] + '), a loja confirma o valor com você.');
    } else {
        aviso('Informe o peso ou o porte do pet para destacarmos o valor dele.');
    }
}

if (servicoAgendamento) {
    servicoAgendamento.addEventListener('change', atualizarPrecoServicoAgendamento);
}

if (campoPesoPet) {
    campoPesoPet.addEventListener('input', () => {
        const porte = porteDoPeso(campoPesoPet.value);
        if (porte && campoPortePet) campoPortePet.value = ROTULOS_PORTE[porte];
        atualizarPrecoServicoAgendamento();
    });
}

/* ========================================
   DISPONIBILIDADE DE HORÁRIOS

   Ao escolher serviço e data, consulta
   GET /api/agendamentos/disponibilidade e mostra os inícios
   de hora em hora (08:00 às 17:00, segunda a sábado) com os
   ocupados desabilitados e rotulados "Ocupado". Se a consulta
   falhar, avisa sem inventar disponibilidade: os horários
   aparecem para escolha, mas a confirmação continua sujeita
   ao bloqueio do backend/loja.
======================================== */

const campoDataAgendamento = document.querySelector('#data-agendamento');
const campoHorarioAgendamento = document.querySelector('#horario-agendamento');
const avisoHorarioAgendamento = document.querySelector('#aviso-horario-agendamento');

// Nome do formulário -> nome canônico da API. Hospedagem e Táxi pet
// não têm agenda de horário nesta entrega.
const SERVICO_CANONICO_AGENDAMENTO = {
    'Banho': 'Banho',
    'Tosa': 'Tosa',
    'Banho e tosa': 'Banho e tosa',
    'Tosa higiênica': 'Tosa higiênica',
    'Hidratação e estética': 'Hidratação e estética',
    'Atendimento veterinário': 'Consulta veterinária',
    'Vacinação': 'Vacinação',
    'Creche / Day care': 'Creche/Day Care',
    'Adestramento': 'Adestramento'
};

const HORARIOS_AGENDAMENTO = [
    '08:00', '09:00', '10:00', '11:00', '12:00',
    '13:00', '14:00', '15:00', '16:00', '17:00'
];

let consultaDisponibilidadeAtual = 0;

function preencherHorariosAgendamento(horarios, aviso) {
    if (!campoHorarioAgendamento) return;
    const selecionado = campoHorarioAgendamento.value;
    campoHorarioAgendamento.replaceChildren();

    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = horarios.length
        ? 'Selecione'
        : 'Nenhum horário neste dia';
    campoHorarioAgendamento.appendChild(placeholder);

    horarios.forEach(item => {
        const opcao = document.createElement('option');
        opcao.value = item.horario;
        opcao.textContent = item.ocupado
            ? item.horario + ' — Ocupado'
            : item.horario;
        opcao.disabled = Boolean(item.ocupado);
        campoHorarioAgendamento.appendChild(opcao);
    });

    // Mantém a escolha se ela continuar livre.
    const aindaLivre = horarios.some(item =>
        item.horario === selecionado && !item.ocupado
    );
    campoHorarioAgendamento.value = aindaLivre ? selecionado : '';

    if (avisoHorarioAgendamento) {
        avisoHorarioAgendamento.textContent = aviso || '';
    }
}

async function atualizarDisponibilidadeAgendamento() {
    if (!servicoAgendamento || !campoDataAgendamento ||
        !campoHorarioAgendamento) return;

    const servico = SERVICO_CANONICO_AGENDAMENTO[servicoAgendamento.value];
    const data = campoDataAgendamento.value;
    const consulta = ++consultaDisponibilidadeAtual;

    if (!servico) {
        preencherHorariosAgendamento(
            HORARIOS_AGENDAMENTO.map(horario => ({ horario, ocupado: false })),
            servicoAgendamento.value
                ? 'Este serviço é combinado direto com a loja pelo WhatsApp.'
                : 'Escolha o serviço e a data para ver os horários livres.'
        );
        return;
    }

    if (!data) {
        preencherHorariosAgendamento([], 'Escolha a data para ver os horários livres.');
        return;
    }

    preencherHorariosAgendamento([], 'Consultando os horários deste dia…');

    try {
        const resposta = await fetch(
            API_BASE_URL + '/api/agendamentos/disponibilidade' +
            '?servico=' + encodeURIComponent(servico) +
            '&data=' + encodeURIComponent(data)
        );

        if (!resposta.ok) throw new Error('disponibilidade');
        const corpo = await resposta.json();
        if (consulta !== consultaDisponibilidadeAtual) return;

        const horarios = Array.isArray(corpo.horarios) ? corpo.horarios : [];
        preencherHorariosAgendamento(
            horarios,
            corpo.aviso ||
                (horarios.some(item => !item.ocupado)
                    ? 'Horários marcados como ocupado já têm outro pet neste serviço.'
                    : 'Todos os horários deste dia estão ocupados para este serviço.')
        );
    } catch (erro) {
        if (consulta !== consultaDisponibilidadeAtual) return;
        preencherHorariosAgendamento(
            HORARIOS_AGENDAMENTO.map(horario => ({ horario, ocupado: false })),
            'Não foi possível consultar os horários agora. ' +
            'Escolha um horário e a loja confirma se ele está livre.'
        );
    }
}

if (servicoAgendamento) {
    servicoAgendamento.addEventListener(
        'change', atualizarDisponibilidadeAgendamento
    );
}

if (campoDataAgendamento) {
    campoDataAgendamento.addEventListener(
        'change', atualizarDisponibilidadeAgendamento
    );
}

if (campoPortePet) {
    campoPortePet.addEventListener('change', () => {
        // Porte escolhido à mão manda: se diverge do peso,
        // o peso deixa de dirigir o destaque.
        const peloPeso = campoPesoPet ? porteDoPeso(campoPesoPet.value) : null;
        const escolhido = normalizarNomeServico(campoPortePet.value);
        if (peloPeso && escolhido && peloPeso !== escolhido) {
            campoPesoPet.value = '';
        }
        atualizarPrecoServicoAgendamento();
    });
}



/* ========================================
   TÁXI PET — CONTROLE DOS CAMPOS
======================================== */

/* Exibe os campos específicos somente para Táxi pet. */
function atualizarCamposTaxiPet() {
    const taxiSelecionado = servicoAgendamento.value === 'Táxi pet';

    camposTaxiPet.hidden = !taxiSelecionado;

    /* Origem e destino são obrigatórios somente no Táxi pet. */
    origemTaxi.required = taxiSelecionado;
    destinoTaxi.required = taxiSelecionado;

    /* Limpa o resultado anterior quando o serviço muda. */
    if (!taxiSelecionado) {
        resultadoTaxi.hidden = true;
        distanciaTaxi.textContent = '';
        valorTaxi.textContent = '';
    }
}

/* Atualiza os campos sempre que o serviço é alterado. */
servicoAgendamento.addEventListener('change', atualizarCamposTaxiPet);



/* ========================================
   TÁXI PET — MAPBOX E AUTOCOMPLETAR
======================================== */

// Guarda a instância do mapa para reutilizá-la.
let mapaTaxi = null;

// Guarda os marcadores de origem e destino.
let marcadoresTaxi = [];

// Valores comerciais do Táxi Pet.
const TAXA_INICIAL_TAXI = 7;
const VALOR_POR_KM_TAXI = 3;
const VALOR_MINIMO_TAXI = 15;

// Coordenadas de referência de Salvador.
const PROXIMIDADE_TAXI = '-38.5014,-12.973';

// Guarda os temporizadores das buscas.
const temporizadoresTaxi = new WeakMap();

/* Cria uma lista de sugestões para cada campo. */
function prepararCampoEnderecoTaxi(campo) {

    const lista = document.createElement('div');

    lista.className = 'sugestoes-taxi';
    lista.hidden = true;

    campo.insertAdjacentElement('afterend', lista);

    campo.addEventListener('input', () => {

        // Invalida a seleção anterior quando o cliente digita novamente.
        delete campo.dataset.coordenadas;

        clearTimeout(temporizadoresTaxi.get(campo));

        const texto = campo.value.trim();

        lista.innerHTML = '';
        lista.hidden = true;

        if (texto.length < 3) return;

        lista.hidden = false;

        const carregando = document.createElement('div');
        carregando.className = 'sugestao-taxi-status';
        carregando.textContent = 'Buscando endereços...';

        lista.appendChild(carregando);

        const temporizador = setTimeout(() => {
            buscarSugestoesTaxi(campo, lista, texto);
        }, 350);

        temporizadoresTaxi.set(campo, temporizador);
    });

    campo.addEventListener('keydown', evento => {

        if (evento.key === 'Escape') {
            lista.hidden = true;
        }
    });
}

/* Consulta sugestões de endereço no Mapbox. */
async function buscarSugestoesTaxi(campo, lista, texto) {

    try {

        const parametros = new URLSearchParams({
            country: 'BR',
            language: 'pt',
            limit: '5',
            autocomplete: 'true',
            proximity: PROXIMIDADE_TAXI,
            access_token: MAPBOX_PUBLIC_TOKEN
        });

        const url =
            `https://api.mapbox.com/geocoding/v5/mapbox.places/` +
            `${encodeURIComponent(texto)}.json?${parametros}`;

        const resposta = await fetch(url);
        const dados = await resposta.json();

        // Evita mostrar sugestões de uma pesquisa anterior.
        if (campo.value.trim() !== texto) return;

        lista.innerHTML = '';

        if (!resposta.ok) {
            throw new Error(dados.message || 'Erro na busca de endereços.');
        }

        if (!dados.features || !dados.features.length) {

            const mensagem = document.createElement('div');
            mensagem.className = 'sugestao-taxi-status';
            mensagem.textContent = 'Nenhum endereço encontrado.';

            lista.appendChild(mensagem);
            lista.hidden = false;

            return;
        }

        dados.features.forEach(endereco => {

            const opcao = document.createElement('button');

            opcao.type = 'button';
            opcao.className = 'sugestao-taxi-opcao';
            opcao.textContent = endereco.place_name;

            opcao.addEventListener('click', () => {

                // Preenche o campo com o endereço selecionado.
                campo.value = endereco.place_name;

                // Guarda as coordenadas exatas da opção escolhida.
                campo.dataset.coordenadas =
                    JSON.stringify(endereco.center);

                lista.hidden = true;
                lista.innerHTML = '';
            });

            lista.appendChild(opcao);
        });

        lista.hidden = false;

    } catch (erro) {

        console.error('Erro ao buscar endereços:', erro);

        lista.innerHTML = '';

        const mensagem = document.createElement('div');
        mensagem.className = 'sugestao-taxi-status';
        mensagem.textContent = 'Não foi possível buscar endereços.';

        lista.appendChild(mensagem);
        lista.hidden = false;
    }
}

// Ativa o preenchimento automático nos dois campos.
prepararCampoEnderecoTaxi(origemTaxi);
prepararCampoEnderecoTaxi(destinoTaxi);

/* Recupera as coordenadas selecionadas pelo cliente. */
function obterCoordenadasTaxi(campo) {

    if (!campo.dataset.coordenadas) {
        throw new Error(
            'Selecione um endereço na lista de sugestões antes de calcular.'
        );
    }

    return JSON.parse(campo.dataset.coordenadas);
}

/* Consulta o percurso real pelas ruas. */
async function consultarRotaTaxi(origem, destino) {

    const coordenadas =
        `${origem[0]},${origem[1]};${destino[0]},${destino[1]}`;

    const parametros = new URLSearchParams({
        geometries: 'geojson',
        overview: 'full',
        steps: 'false',
        access_token: MAPBOX_PUBLIC_TOKEN
    });

    const url =
        `https://api.mapbox.com/directions/v5/mapbox/driving/` +
        `${coordenadas}?${parametros}`;

    const resposta = await fetch(url);
    const dados = await resposta.json();

    if (
        !resposta.ok ||
        dados.code !== 'Ok' ||
        !dados.routes ||
        !dados.routes.length
    ) {
        throw new Error(
            dados.message || 'Não foi possível calcular o percurso.'
        );
    }

    return dados.routes[0];
}

/* Inicializa o mapa ou reutiliza o que já existe. */
async function prepararMapaTaxi() {

    if (
        typeof mapboxgl === 'undefined' ||
        typeof MAPBOX_PUBLIC_TOKEN === 'undefined' ||
        !MAPBOX_PUBLIC_TOKEN.startsWith('pk.')
    ) {
        throw new Error('A configuração do Mapbox não foi encontrada.');
    }

    mapboxgl.accessToken = MAPBOX_PUBLIC_TOKEN;

    if (!mapaTaxi) {

        mapaTaxi = new mapboxgl.Map({
            container: 'mapa-taxi',
            style: 'mapbox://styles/mapbox/streets-v12',
            center: [-38.5014, -12.973],
            zoom: 11
        });

        mapaTaxi.addControl(
            new mapboxgl.NavigationControl(),
            'top-right'
        );

        await new Promise((resolve, reject) => {

            mapaTaxi.once('load', resolve);

            mapaTaxi.once('error', evento => {
                reject(evento.error || new Error('Erro ao carregar o mapa.'));
            });
        });

    } else if (!mapaTaxi.loaded()) {

        await new Promise(resolve => {
            mapaTaxi.once('load', resolve);
        });
    }

    // Ajusta o tamanho depois que o mapa fica visível.
    mapaTaxi.resize();

    return mapaTaxi;
}

/* Desenha a ida e, quando necessário, a volta. */
async function desenharRotasTaxi(rotas, origem, destino) {

    const mapa = await prepararMapaTaxi();

    // Remove os percursos anteriores.
    ['rota-ida', 'rota-volta'].forEach(id => {

        if (mapa.getLayer(id)) mapa.removeLayer(id);
        if (mapa.getSource(id)) mapa.removeSource(id);
    });

    // Remove os marcadores anteriores.
    marcadoresTaxi.forEach(marcador => marcador.remove());
    marcadoresTaxi = [];

    const limites = new mapboxgl.LngLatBounds();

    rotas.forEach((rota, indice) => {

        const identificador =
            indice === 0 ? 'rota-ida' : 'rota-volta';

        mapa.addSource(identificador, {
            type: 'geojson',
            data: {
                type: 'Feature',
                properties: {},
                geometry: rota.geometry
            }
        });

        mapa.addLayer({
            id: identificador,
            type: 'line',
            source: identificador,
            layout: {
                'line-join': 'round',
                'line-cap': 'round'
            },
            paint: {
                'line-color': indice === 0 ? '#485e4d' : '#a56851',
                'line-width': 5,
                'line-dasharray': indice === 0 ? [1, 0] : [2, 2],
                'line-offset': indice === 0 ? -2 : 2
            }
        });

        rota.geometry.coordinates.forEach(coordenada => {
            limites.extend(coordenada);
        });
    });

    // Marcador do endereço de saída.
    marcadoresTaxi.push(
        new mapboxgl.Marker({ color: '#485e4d' })
            .setLngLat(origem)
            .setPopup(new mapboxgl.Popup().setText('Origem'))
            .addTo(mapa)
    );

    // Marcador do endereço de destino.
    marcadoresTaxi.push(
        new mapboxgl.Marker({ color: '#a56851' })
            .setLngLat(destino)
            .setPopup(new mapboxgl.Popup().setText('Destino'))
            .addTo(mapa)
    );

    mapa.fitBounds(limites, {
        padding: 55,
        maxZoom: 15,
        duration: 800
    });

    setTimeout(() => mapa.resize(), 300);
}

/* Calcula o preço conforme a distância total. */
function calcularValorTaxi(distanciaKm) {

    return Math.max(
        VALOR_MINIMO_TAXI,
        TAXA_INICIAL_TAXI + VALOR_POR_KM_TAXI * distanciaKm
    );
}

/* Executa o cálculo do Táxi Pet. */
botaoCalcularTaxi.addEventListener('click', async () => {

    try {

        if (!origemTaxi.value.trim() || !destinoTaxi.value.trim()) {
            throw new Error('Informe a origem e o destino.');
        }

        // Exige que o cliente selecione as sugestões.
        const coordenadasOrigem = obterCoordenadasTaxi(origemTaxi);
        const coordenadasDestino = obterCoordenadasTaxi(destinoTaxi);

        resultadoTaxi.hidden = false;

        botaoCalcularTaxi.disabled = true;
        botaoCalcularTaxi.textContent = 'Calculando percurso...';

        distanciaTaxi.textContent = 'Calculando distância...';
        valorTaxi.textContent = '';

        // Aguarda a atualização visual do formulário.
        await new Promise(resolve => setTimeout(resolve, 150));

        // Calcula primeiro o trecho de ida.
        const rotaIda = await consultarRotaTaxi(
            coordenadasOrigem,
            coordenadasDestino
        );

        let distanciaTotalMetros = rotaIda.distance;
        const rotasParaDesenhar = [rotaIda];

        // Só calcula o retorno quando essa opção for selecionada.
        if (tipoPercursoTaxi.value === 'ida_volta') {

            const rotaVolta = await consultarRotaTaxi(
                coordenadasDestino,
                coordenadasOrigem
            );

            distanciaTotalMetros += rotaVolta.distance;
            rotasParaDesenhar.push(rotaVolta);
        }

        const distanciaTotalKm = distanciaTotalMetros / 1000;
        const valorCalculado = calcularValorTaxi(distanciaTotalKm);

        await desenharRotasTaxi(
            rotasParaDesenhar,
            coordenadasOrigem,
            coordenadasDestino
        );

        distanciaTaxi.textContent =
            `Distância total: ${distanciaTotalKm.toFixed(2)} km`;

        valorTaxi.textContent =
            `Valor estimado: ${valorCalculado.toLocaleString('pt-BR', {
                style: 'currency',
                currency: 'BRL'
            })}`;

    } catch (erro) {

        console.error('Erro no cálculo do Táxi Pet:', erro);

        resultadoTaxi.hidden = false;

        distanciaTaxi.textContent = 'Não foi possível calcular o percurso.';
        valorTaxi.textContent = erro.message;

    } finally {

        botaoCalcularTaxi.disabled = false;
        botaoCalcularTaxi.textContent = 'Calcular percurso e valor';
    }
});




/* Abre a janela de agendamento */
function abrirJanelaAgendamento(servico = '') {
    janelaAgendamento.classList.add('aberta');
    janelaAgendamento.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';

    if (servico) {
        servicoAgendamento.value = servico;
    }

    /* Atualiza os campos específicos do serviço selecionado. */
    atualizarCamposTaxiPet();
    atualizarPrecoServicoAgendamento();
    atualizarDisponibilidadeAgendamento();
}


/* Botões normais de agendamento */
botoesAgendamento.forEach(botao => {
    botao.addEventListener('click', event => {
        event.preventDefault();
        abrirJanelaAgendamento();
    });
});

/* Botão de hospedagem */
botaoConsultarHospedagem.addEventListener('click', () => {
    abrirJanelaAgendamento('Hospedagem');
});

/* Fecha a janela de agendamento */
function fecharJanelaAgendamento() {
    janelaAgendamento.classList.remove('aberta');
    janelaAgendamento.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
}

/* Fecha pelo botão X */
fecharAgendamento.addEventListener('click', fecharJanelaAgendamento);

/* Fecha ao clicar fora do formulário */
janelaAgendamento.addEventListener('click', event => {
    if (event.target === janelaAgendamento) {
        fecharJanelaAgendamento();
    }
});

/* Obtém os dados preenchidos */
function obterDadosAgendamento() {
    const data = document.querySelector('#data-agendamento').value;

    const dataFormatada = data
        ? data.split('-').reverse().join('/')
        : 'Não informada';

    const pesoPet = document.querySelector('#peso-pet').value;

    return [
        ['Serviço', document.querySelector('#servico-agendamento').value],
        ['Preço do serviço', textoPrecoResumoAgendamento()],
        ['Tutor', document.querySelector('#nome-tutor').value],
        ['Pet', document.querySelector('#nome-pet').value],
        ['Raça', document.querySelector('#raca-pet').value || 'Não informada'],
        ['Espécie', document.querySelector('#especie-pet').value],
        ['Porte', document.querySelector('#porte-pet').value],
        ...(pesoPet ? [['Peso do pet', pesoPet + ' kg']] : []),
        ['Idade', `${document.querySelector('#idade-pet').value} anos`],
        ['Data', dataFormatada],
        ['Horário', document.querySelector('#horario-agendamento').value],
        ['Observações', document.querySelector('#observacoes-agendamento').value || 'Nenhuma']
    ];
}

/* Exibe o resumo da solicitação */
function mostrarResumoAgendamento() {
    const dados = obterDadosAgendamento();

    informacoesResumo.innerHTML = '';

    dados.forEach(([titulo, valor]) => {
        const linha = document.createElement('div');
        linha.className = 'linha-resumo';

        const nomeCampo = document.createElement('strong');
        nomeCampo.textContent = titulo;

        const valorCampo = document.createElement('span');
        valorCampo.textContent = valor;

        linha.append(nomeCampo, valorCampo);
        informacoesResumo.appendChild(linha);
    });

    /* Esconde os campos e mostra o resumo */
    Array.from(formularioAgendamento.children).forEach(elemento => {
        if (elemento !== resumoAgendamento) {
            elemento.hidden = true;
        }
    });

    resumoAgendamento.hidden = false;
}

/* Volta para o formulário sem apagar os dados */
function editarAgendamento() {
    resumoAgendamento.hidden = true;

    Array.from(formularioAgendamento.children).forEach(elemento => {
        elemento.hidden = false;
    });
}

/* Abre a etapa de revisão */
formularioAgendamento.addEventListener('submit', event => {
    event.preventDefault();

    mostrarResumoAgendamento();
});

/* Volta para a edição */
botaoEditarAgendamento.addEventListener('click', editarAgendamento);

/* Compartilha a solicitação pelo WhatsApp */
botaoConfirmarAgendamento.addEventListener('click', () => {
    const dados = obterDadosAgendamento();

    const mensagem = [
        '*Dengo de Pata - solicitação demonstrativa*',
        '',
        '*Revise sua solicitação:*',
        ...dados.map(([titulo, valor]) => `*${titulo}:* ${valor}`),
        '',
        'Esta é uma demonstração. Nenhuma reserva foi realizada.'
    ].join('\n');

    const linkWhatsApp = `https://wa.me/${WHATSAPP_LOJA}?text=${encodeURIComponent(mensagem)}`;

    window.open(linkWhatsApp, '_blank', 'noopener,noreferrer');
});



// ========================================
// CLUBE DENGO - CADASTRO E LOGIN
// ========================================

document.addEventListener('DOMContentLoaded', () => {

    // Localiza os elementos da janela de cadastro do Clube Dengo.
    const modalClube = document.getElementById('modal-cadastro-clube');
    const botaoAbrir = document.getElementById('abrir-cadastro-clube');
    const botaoFechar = document.getElementById('fechar-cadastro-clube');
    const formulario = document.getElementById('formulario-cadastro-clube');
    const cabecalho = document.querySelector('.cabecalho-modal-clube');
    const acesso = document.querySelector('.acesso-clube');
    const botaoEntrarHeader = document.getElementById('abrir-login-header');

    // Interrompe a execução caso os elementos não existam nesta página.
    if (
        !modalClube ||
        !botaoAbrir ||
        !botaoFechar ||
        !formulario ||
        !cabecalho ||
        !acesso
    ) {
        return;
    }

    // Guarda o conteúdo original do formulário de cadastro.
    const formularioCadastro = formulario.innerHTML;
    const acessoCadastro = acesso.innerHTML;

    // Guarda os textos originais do cabeçalho.
    const tituloCadastro = cabecalho.querySelector('h2');
    const textoCadastro = cabecalho.querySelector('p');

    if (!tituloCadastro || !textoCadastro) return;

    const textoTituloCadastro = tituloCadastro.textContent;
    const textoDescricaoCadastro = textoCadastro.textContent;

    // Identifica qual tela está sendo exibida.
    let modoAtual = 'cadastro';

    // Guarda o estado de autenticação do cliente.
    let clienteAutenticado = false;

    // Quando o checkout pede login, voltamos para ele em vez de
    // redirecionar para a área do cliente.
    let retornoCheckout = false;

    // Guarda o papel da conta: cliente, funcionario ou dono.
    // Backend sem papel é tratado como cliente, como antes.
    let papelCliente = 'cliente';

    // Descobre para qual área cada papel deve ir após o login.
    function paginaDaArea(papel) {
        if (papel === 'dono') return 'dono/dono.html';
        if (papel === 'funcionario') return 'funcionario/funcionario.html';
        return 'clube-dengo/clube-dengo.html';
    }

    // Exibe uma mensagem de sucesso ou erro.
    function mostrarMensagem(mensagem, sucesso = false) {
        let elementoMensagem = document.getElementById('mensagem-modal-clube');

        if (!elementoMensagem) {
            elementoMensagem = document.createElement('p');
            elementoMensagem.id = 'mensagem-modal-clube';

            elementoMensagem.style.cssText = `
                margin-top: 15px;
                padding: 12px;
                border-radius: 5px;
                font-size: 11px;
                line-height: 1.6;
                text-align: center;
            `;

            formulario.insertAdjacentElement('afterend', elementoMensagem);
        }

        elementoMensagem.textContent = mensagem;
        elementoMensagem.style.background = sucesso ? '#e5eddf' : '#f5e6df';
        elementoMensagem.style.color = sucesso ? '#435f4e' : '#8f5743';
    }

    // Remove mensagens anteriores.
    function limparMensagem() {
        const mensagem = document.getElementById('mensagem-modal-clube');

        if (mensagem) {
            mensagem.remove();
        }
    }

    // Exibe o formulário de cadastro.
    function mostrarCadastro() {
        modoAtual = 'cadastro';
        limparMensagem();

        tituloCadastro.textContent = textoTituloCadastro;
        textoCadastro.textContent = textoDescricaoCadastro;

        formulario.innerHTML = formularioCadastro;
        acesso.innerHTML = acessoCadastro;

        const botaoLogin = document.getElementById('abrir-login-clube');

        if (botaoLogin) {
            botaoLogin.addEventListener('click', mostrarLogin);
        }
    }

    // Exibe o formulário de login.
    function mostrarLogin() {
        modoAtual = 'login';
        limparMensagem();

        tituloCadastro.textContent = 'Que bom ter você de volta!';
        textoCadastro.textContent =
            'Entre na sua conta para acompanhar seus pontos, compras e agendamentos.';

        formulario.innerHTML = `
            <div class="campo-modal-clube">
                <label for="email-login-clube">E-mail</label>
                <input
                    type="email"
                    id="email-login-clube"
                    name="email"
                    placeholder="seuemail@exemplo.com"
                    autocomplete="email"
                    required
                >
            </div>

            <div class="campo-modal-clube">
                <label for="senha-login-clube">Senha</label>
                <input
                    type="password"
                    id="senha-login-clube"
                    name="senha"
                    placeholder="Digite sua senha"
                    autocomplete="current-password"
                    required
                >
            </div>

            <button type="submit" class="botao-cadastro-clube">
                Entrar na minha conta
                <span aria-hidden="true">↗</span>
            </button>
        `;

        acesso.innerHTML = `
            <span>Ainda não tem conta?</span>

            <button type="button" id="voltar-cadastro-clube">
                Criar minha conta
            </button>
        `;

        document.getElementById('voltar-cadastro-clube')
            .addEventListener('click', mostrarCadastro);
    }

    // Abre a janela de cadastro.
    function abrirModalClube() {
        mostrarCadastro();

        modalClube.classList.add('ativo');
        modalClube.setAttribute('aria-hidden', 'false');

        document.body.classList.add('modal-clube-aberto');

        botaoFechar.focus();
    }

    // Fecha a janela.
    function fecharModalClube() {
        modalClube.classList.remove('ativo');
        modalClube.setAttribute('aria-hidden', 'true');

        document.body.classList.remove('modal-clube-aberto');

        botaoAbrir.focus();
    }

    // ----- Perfil no cabeçalho (logado) -----
    // Deslogado: botão Entrar. Logado: iniciais + primeiro nome
    // e menu com nome completo, perfil e Sair da conta.
    const perfilHeader = document.getElementById('perfil-header');
    const botaoPerfilHeader = document.getElementById('botao-perfil-header');
    const menuPerfilHeader = document.getElementById('menu-perfil-header');

    const ROTULOS_PERFIL_HEADER = {
        dono: 'Proprietário',
        funcionario: 'Funcionário',
        cliente: 'Cliente'
    };

    // "Ellen Dantas" -> "ED"; sem nome, usa o e-mail real.
    function iniciaisDoNome(nomeOuEmail) {
        const texto = String(nomeOuEmail || '').trim();
        if (!texto) return '?';
        const base = texto.includes('@') ? texto.split('@')[0] : texto;
        const partes = base.split(/[\s._-]+/).filter(Boolean);
        if (!partes.length) return '?';
        const letras = partes.length === 1
            ? partes[0].slice(0, 2)
            : partes[0][0] + partes[partes.length - 1][0];
        return letras.toLocaleUpperCase('pt-BR');
    }

    function fecharMenuPerfil() {
        if (!menuPerfilHeader) return;
        menuPerfilHeader.hidden = true;
        if (botaoPerfilHeader) {
            botaoPerfilHeader.setAttribute('aria-expanded', 'false');
        }
    }

    function mostrarPerfilHeader(cliente) {
        const nomeCompleto = cliente.full_name || cliente.nome || '';
        // Sem nome na API, identifica pelo e-mail real da sessão.
        const identificacao = nomeCompleto || cliente.email || 'Minha conta';
        const primeiroNome = nomeCompleto
            ? nomeCompleto.trim().split(/\s+/)[0]
            : identificacao;

        document.getElementById('iniciais-perfil-header').textContent =
            iniciaisDoNome(identificacao);
        document.getElementById('nome-perfil-header').textContent = primeiroNome;
        document.getElementById('nome-completo-perfil').textContent = identificacao;
        document.getElementById('papel-perfil-header').textContent =
            ROTULOS_PERFIL_HEADER[papelCliente] || papelCliente;

        // Painel da loja só para quem trabalha na loja; cliente
        // vê o acesso real que já existe (Meus pedidos).
        const linkPainel = document.getElementById('link-painel-loja');
        const daLoja = papelCliente === 'dono' || papelCliente === 'funcionario';
        linkPainel.hidden = !daLoja;
        if (daLoja) linkPainel.href = paginaDaArea(papelCliente);
        document.getElementById('link-meus-pedidos-perfil').hidden = daLoja;

        if (botaoEntrarHeader) botaoEntrarHeader.hidden = true;
        if (perfilHeader) perfilHeader.hidden = false;
        fecharMenuPerfil();
    }

    function esconderPerfilHeader() {
        clienteAutenticado = false;
        fecharMenuPerfil();
        if (perfilHeader) perfilHeader.hidden = true;
        if (botaoEntrarHeader) {
            botaoEntrarHeader.hidden = false;
            botaoEntrarHeader.textContent = 'Entrar';
        }
    }

    if (botaoPerfilHeader && menuPerfilHeader) {
        botaoPerfilHeader.addEventListener('click', evento => {
            evento.stopPropagation();
            const abrir = menuPerfilHeader.hidden;
            menuPerfilHeader.hidden = !abrir;
            botaoPerfilHeader.setAttribute('aria-expanded', String(abrir));
        });

        // Fecha clicando fora ou com Esc (foco volta ao botão).
        document.addEventListener('click', evento => {
            if (!menuPerfilHeader.hidden &&
                !perfilHeader.contains(evento.target)) {
                fecharMenuPerfil();
            }
        });
        document.addEventListener('keydown', evento => {
            if (evento.key === 'Escape' && !menuPerfilHeader.hidden) {
                fecharMenuPerfil();
                botaoPerfilHeader.focus();
            }
        });

        document.getElementById('link-meus-pedidos-perfil')
            .addEventListener('click', () => {
                fecharMenuPerfil();
                const abrirMeusPedidos =
                    document.getElementById('abrir-meus-pedidos');
                if (abrirMeusPedidos) abrirMeusPedidos.click();
            });

        document.getElementById('botao-sair-conta')
            .addEventListener('click', async () => {
                try {
                    const resposta = await fetch(
                        API_BASE_URL + '/api/auth/logout',
                        { method: 'POST', credentials: 'include' });
                    if (!resposta.ok) throw new Error('logout recusado');
                    papelCliente = 'cliente';
                    esconderPerfilHeader();
                } catch (erro) {
                    console.error('Erro ao sair da conta:', erro);
                    window.alert(
                        'Não foi possível sair da conta agora. Tente novamente.');
                }
            });
    }

    // Consulta se existe uma sessão válida.
    async function verificarSessaoCliente() {
        try {
            const resposta = await fetch(`${API_BASE_URL}/api/auth/me`, {
                method: 'GET',
                credentials: 'include'
            });

            if (!resposta.ok) {
                esconderPerfilHeader();
                return;
            }

            const resultado = await resposta.json();
            const cliente = resultado.cliente || {};

            clienteAutenticado = true;
            papelCliente = cliente.role || 'cliente';
            mostrarPerfilHeader(cliente);
        } catch (erro) {
            esconderPerfilHeader();
            console.error('Erro ao verificar a sessão do cliente:', erro);
        }
    }

    // Checkout (loja/pedidos.js) pede para abrir o login e
    // avisa que, depois de entrar, deve voltar para a compra.
    document.addEventListener('dengo:abrir-login-checkout', () => {
        retornoCheckout = true;
        abrirModalClube();
        mostrarLogin();
    });

    // Configura os botões de abertura e fechamento.
    botaoAbrir.addEventListener('click', abrirModalClube);
    botaoFechar.addEventListener('click', fecharModalClube);

    // Configura o botão de acesso no cabeçalho.
    if (botaoEntrarHeader) {
        botaoEntrarHeader.addEventListener('click', () => {
            abrirModalClube();
            mostrarLogin();
        });

        verificarSessaoCliente();
    }

    // Fecha a janela ao clicar fora dela.
    modalClube.addEventListener('click', evento => {
        if (evento.target === modalClube) {
            fecharModalClube();
        }
    });

    // Permite fechar a janela com a tecla Escape.
    document.addEventListener('keydown', evento => {
        if (
            evento.key === 'Escape' &&
            modalClube.classList.contains('ativo')
        ) {
            fecharModalClube();
        }
    });

    // Configura o botão de login da tela inicial.
    const botaoLoginInicial = document.getElementById('abrir-login-clube');

    if (botaoLoginInicial) {
        botaoLoginInicial.addEventListener('click', mostrarLogin);
    }

    // Envia os dados do cadastro ou login para a API.
    formulario.addEventListener('submit', async evento => {
        evento.preventDefault();
        limparMensagem();

        const cadastrando = modoAtual === 'cadastro';

        let dados;

        if (cadastrando) {
            const nome = document.getElementById('nome-clube').value.trim();
            const cpf = document.getElementById('cpf-clube').value.replace(/\D/g, '');
            const email = document.getElementById('email-clube').value.trim();
            const whatsapp = document.getElementById('whatsapp-clube').value.trim();
            const senha = document.getElementById('senha-clube').value;
            const confirmarSenha = document.getElementById('confirmar-senha-clube').value;

            if (senha.length < 8) {
                mostrarMensagem('A senha precisa ter pelo menos 8 caracteres.');
                return;
            }

            if (senha !== confirmarSenha) {
                mostrarMensagem('As senhas não são iguais. Confira e tente novamente.');
                return;
            }

            dados = { nome, cpf, email, whatsapp, senha };

        } else {
            const email = document.getElementById('email-login-clube').value.trim();
            const senha = document.getElementById('senha-login-clube').value;

            dados = { email, senha };
        }

        try {
            // Escolhe a rota correspondente à operação.
            const rota = cadastrando
                ? '/api/auth/register'
                : '/api/auth/login';

            // Envia os dados e permite o uso do cookie de sessão.
            const resposta = await fetch(`${API_BASE_URL}${rota}`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                credentials: 'include',
                body: JSON.stringify(dados)
            });

            const resultado = await resposta.json();

            if (!resposta.ok) {
                mostrarMensagem(
                    resultado.mensagem || 'Não foi possível concluir a operação.'
                );
                return;
            }

            mostrarMensagem(
                cadastrando
                    ? 'Conta criada com sucesso! Estamos preparando seu Clube Dengo...'
                    : 'Login realizado com sucesso! Estamos preparando seu Clube Dengo...',
                true
            );

            // Atualiza o estado de autenticação.
            clienteAutenticado = true;
            papelCliente = resultado.cliente?.role || 'cliente';

            // Voltando para o checkout: fecha o login e avisa a
            // lojinha, sem sair da página. Só cliente compra;
            // dono/funcionário seguem para a Central do lojista.
            if (retornoCheckout && papelCliente === 'cliente') {
                retornoCheckout = false;
                fecharModalClube();
                verificarSessaoCliente();
                document.dispatchEvent(new CustomEvent('dengo:login-concluido'));
                return;
            }
            retornoCheckout = false;

            // Redireciona cada papel para a sua área.
            window.location.href = paginaDaArea(papelCliente);

        } catch (erro) {
            mostrarMensagem(
                'Não foi possível conectar ao servidor. Tente novamente em instantes.'
            );

            console.error('Erro na autenticação:', erro);
        }
    });

});

// ========================================
// CLUBE DENGO - JANELA PREMIUM
// ========================================

// Localiza os elementos da janela Premium.
const premiumModal = document.getElementById('premiumModal');
const botaoAbrirPremium = document.getElementById('abrir-detalhes-premium');
const botaoConfirmarPremium = document.getElementById('confirmPremiumButton');

// Abre a janela com a apresentação dos benefícios Premium.
function abrirModalPremium() {
    if (!premiumModal) return;

    premiumModal.hidden = false;
    premiumModal.setAttribute('aria-hidden', 'false');

    // Impede a rolagem da página enquanto a janela estiver aberta.
    document.body.classList.add('modal-open');
}

// Fecha a janela Premium.
function fecharModalPremium() {
    if (!premiumModal) return;

    premiumModal.hidden = true;
    premiumModal.setAttribute('aria-hidden', 'true');

    // Libera a rolagem da página novamente.
    document.body.classList.remove('modal-open');
}

// Configura o botão que abre a apresentação do Premium.
if (botaoAbrirPremium && premiumModal) {
    botaoAbrirPremium.addEventListener('click', abrirModalPremium);
}

// Configura os elementos que fecham a janela.
if (premiumModal) {
    premiumModal.addEventListener('click', (evento) => {
        if (evento.target.closest('[data-action="close-premium"]')) {
            fecharModalPremium();
        }
    });
}

// Permite fechar a janela pressionando a tecla Escape.
document.addEventListener('keydown', (evento) => {
    if (evento.key === 'Escape' && premiumModal && !premiumModal.hidden) {
        fecharModalPremium();
    }
});
