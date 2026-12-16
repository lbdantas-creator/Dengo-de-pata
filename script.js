// Define o endereço da API conforme o ambiente utilizado.
const API_BASE_URL =
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1'
        ? 'http://localhost:3000'
        : 'https://landing-pet.onrender.com';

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

/* Produtos demonstrativos da loja */
const produtos = [
    {
        id: 1,
        nome: 'Ração Premium',
        categoria: 'Alimentação',
        imagem: 'img/premium.jpg',
        preco: 'R$ 89,90'
    },
    {
        id: 2,
        nome: 'Brinquedo Interativo',
        categoria: 'Brinquedos',
        imagem: 'img/brinquedo.jpg',
        preco: 'R$ 39,90'
    },
    {
        id: 3,
        nome: 'Coleira Ajustável',
        categoria: 'Acessórios',
        imagem: 'img/coleira.jpg',
        preco: 'R$ 29,90'
    },
    {
        id: 4,
        nome: 'Petisco Natural',
        categoria: 'Alimentação',
        imagem: 'img/petisco.jpg',
        preco: 'R$ 19,90'
    }
];

/* Elementos da loja */
const gradeProdutos = document.querySelector('#grade-produtos');
const botoesFiltro = document.querySelectorAll('.filtro');
const campoBusca = document.querySelector('#busca-produtos');
const mensagemVazia = document.querySelector('#mensagem-vazia');
const mensagemCarrinho = document.querySelector('#mensagem-carrinho');
const botaoLimpar = document.querySelector('#limpar-filtros');

/* Estado dos filtros */
let categoriaSelecionada = 'todos';
let textoBusca = '';

/* Exibe os produtos na página */
function mostrarProdutos(lista) {
    gradeProdutos.innerHTML = '';

    lista.forEach(produto => {
        const cartao = document.createElement('article');

        cartao.className = 'produto';

        cartao.innerHTML = `
            <div class="imagem-produto">
                <img
                    src="${produto.imagem}"
                    alt="${produto.nome}"
                    loading="lazy"
                >
            </div>

            <small class="categoria-produto">
                CURADORIA DENGO 
            </small>

            <h3>${produto.nome}</h3>

            <div class="produto-inferior">
                <strong class="preco-produto">
                    ${produto.preco}
                </strong>

                <button
                    class="botao-adicionar"
                    type="button"
                    aria-label="Adicionar ${produto.nome}"
                    data-produto="${produto.nome}"
                >
                    +
                </button>
            </div>
        `;

        gradeProdutos.appendChild(cartao);
    });

    mensagemVazia.hidden = lista.length > 0;
}

/* Aplica os filtros e a pesquisa */
function filtrarProdutos() {
    const resultados = produtos.filter(produto => {
        const correspondeCategoria =
            categoriaSelecionada === 'todos' ||
            produto.categoria === categoriaSelecionada;

        const correspondeBusca =
            produto.nome.toLowerCase().includes(textoBusca.toLowerCase());

        return correspondeCategoria && correspondeBusca;
    });

    mostrarProdutos(resultados);
}

/* Seleciona uma categoria */
botoesFiltro.forEach(botao => {
    botao.addEventListener('click', () => {
        categoriaSelecionada = botao.dataset.categoria;

        botoesFiltro.forEach(item => {
            item.classList.remove('ativo');
        });

        botao.classList.add('ativo');

        filtrarProdutos();
    });
});

/* Pesquisa pelo nome do produto */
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
        botao.classList.toggle(
            'ativo',
            botao.dataset.categoria === 'todos'
        );
    });

    filtrarProdutos();
});

/* Carrinho de compras demonstrativo */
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

/* Converte o preço exibido em número */
function converterPreco(preco) {
    return Number(
        preco.replace('R$', '').replace(/\./g, '').replace(',', '.').trim()
    );
}

/* Formata os valores em reais */
function formatarValorCarrinho(valor) {
    return valor.toLocaleString('pt-BR', {
        style: 'currency',
        currency: 'BRL'
    });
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

/* Atualiza os produtos e valores do carrinho */
function atualizarCarrinho() {
    itensCarrinho.innerHTML = '';

    if (carrinho.length === 0) {
        itensCarrinho.innerHTML = `
            <p class="carrinho-vazio">
                Sua sacola ainda está vazia.
            </p>
        `;
    }

    carrinho.forEach(item => {
        const elemento = document.createElement('div');

        elemento.className = 'item-carrinho';

        elemento.innerHTML = `
            <img
                src="${item.imagem}"
                alt="${item.nome}"
                class="imagem-item-carrinho"
            >

            <div class="informacoes-item-carrinho">
                <h3>${item.nome}</h3>

                <p>${formatarValorCarrinho(item.preco)}</p>

                <div class="quantidade-item-carrinho">
                    <button type="button" data-acao="diminuir" data-id="${item.id}">−</button>

                    <span>${item.quantidade}</span>

                    <button type="button" data-acao="aumentar" data-id="${item.id}">+</button>
                </div>
            </div>

            <button
                type="button"
                class="remover-item"
                data-acao="remover"
                data-id="${item.id}"
            >
                Remover
            </button>
        `;

        itensCarrinho.appendChild(elemento);
    });

    const quantidadeTotal = carrinho.reduce(
        (total, item) => total + item.quantidade,
        0
    );

    const valorTotal = carrinho.reduce(
        (total, item) => total + item.preco * item.quantidade,
        0
    );

    quantidadeCarrinho.textContent = quantidadeTotal;
    totalCarrinho.textContent = formatarValorCarrinho(valorTotal);

    botaoFinalizar.disabled = carrinho.length === 0;
}

/* Abre a janela de confirmação */
function abrirConfirmacao() {
    janelaConfirmacao.classList.add('aberta');
    janelaConfirmacao.setAttribute('aria-hidden', 'false');
}

/* Atualiza os produtos exibidos na janela de confirmação */
function atualizarConfirmacao() {
    resumoConfirmacao.innerHTML = '';

    if (carrinho.length === 0) {
        resumoConfirmacao.innerHTML = `
            <p class="mensagem-confirmacao-vazia">
                Sua sacola está vazia.
            </p>
        `;
    }

    carrinho.forEach(item => {
        const elemento = document.createElement('div');

        elemento.className = 'item-confirmacao';

        elemento.innerHTML = `
            <div class="informacoes-confirmacao">
                <h3>${item.nome}</h3>
                <p>${formatarValorCarrinho(item.preco * item.quantidade)}</p>
            </div>

            <div class="controles-confirmacao">
                <button
                    type="button"
                    data-acao="diminuir"
                    data-id="${item.id}"
                    aria-label="Diminuir quantidade"
                >−</button>

                <span>${item.quantidade}</span>

                <button
                    type="button"
                    data-acao="aumentar"
                    data-id="${item.id}"
                    aria-label="Aumentar quantidade"
                >+</button>
            </div>
        `;

        resumoConfirmacao.appendChild(elemento);
    });

    const valorTotal = carrinho.reduce(
        (total, item) => total + item.preco * item.quantidade,
        0
    );

    const total = document.createElement('div');
    total.className = 'total-confirmacao';

    total.innerHTML = `
        <strong>Valor total</strong>
        <strong>${formatarValorCarrinho(valorTotal)}</strong>
    `;

    resumoConfirmacao.appendChild(total);
}

/* Adiciona produtos ao carrinho */
gradeProdutos.addEventListener('click', event => {
    const botao = event.target.closest('.botao-adicionar');

    if (!botao) return;

    const produto = produtos.find(
        item => item.nome === botao.dataset.produto
    );

    if (!produto) return;

    const produtoExistente = carrinho.find(
        item => item.id === produto.id
    );

    if (produtoExistente) {
        produtoExistente.quantidade++;
    } else {
        carrinho.push({
            ...produto,
            preco: converterPreco(produto.preco),
            quantidade: 1
        });
    }

    atualizarCarrinho();
    atualizarConfirmacao();
    abrirConfirmacao();

    mensagemCarrinho.textContent =
        `${produto.nome} foi adicionado à sacola.`;
});

/* Controla as quantidades na janela de confirmação */
resumoConfirmacao.addEventListener('click', event => {
    const botao = event.target.closest('[data-acao]');

    if (!botao) return;

    const id = Number(botao.dataset.id);
    const acao = botao.dataset.acao;

    const item = carrinho.find(produto => produto.id === id);

    if (!item) return;

    if (acao === 'aumentar') {
        item.quantidade++;
    }

    if (acao === 'diminuir') {
        item.quantidade--;

        if (item.quantidade <= 0) {
            carrinho = carrinho.filter(produto => produto.id !== id);
        }
    }

    atualizarCarrinho();
    atualizarConfirmacao();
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
    if (event.target === fundoCarrinho) {
        fecharPainelCarrinho();
    }
});

/* Controla a quantidade e a remoção dos produtos */
itensCarrinho.addEventListener('click', event => {
    const botao = event.target.closest('[data-acao]');

    if (!botao) return;

    const id = Number(botao.dataset.id);
    const acao = botao.dataset.acao;

    const item = carrinho.find(produto => produto.id === id);

    if (!item) return;

    if (acao === 'aumentar') {
        item.quantidade++;
    }

    if (acao === 'diminuir') {
        item.quantidade--;

        if (item.quantidade <= 0) {
            carrinho = carrinho.filter(produto => produto.id !== id);
        }
    }

    if (acao === 'remover') {
        carrinho = carrinho.filter(produto => produto.id !== id);
    }

    atualizarCarrinho();
});

/* Fecha as janelas com a tecla Escape */
document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;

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

/* Exibe o carrinho inicialmente vazio */
atualizarCarrinho();

/* Exibe os produtos inicialmente */
mostrarProdutos(produtos);

/* Valores demonstrativos dos serviços */
const precosServicos = [
    { nome: 'Banho e tosa', preco: 60 },
    { nome: 'Tosa higiênica', preco: 35 },
    { nome: 'Hidratação e estética', preco: 50 },
    { nome: 'Atendimento veterinário', preco: 100 },
    { nome: 'Vacinação', preco: 80 },
    { nome: 'Hospedagem / diária', preco: 90 },
    { nome: 'Creche / dia', preco: 55 },
    { nome: 'Adestramento', preco: 120 },
    { nome: 'Táxi pet', preco: 25 }
];

/* Formata os valores em reais */
function formatarPreco(valor) {
    return valor.toLocaleString('pt-BR', {
        style: 'currency',
        currency: 'BRL'
    });
}

/* Preenche a tabela de preços */
const listaPrecos = document.querySelector('#lista-precos');

if (listaPrecos) {
    precosServicos.forEach(servico => {
        const linha = document.createElement('tr');

        linha.innerHTML = `
            <th scope="row">${servico.nome}</th>
            <td>${formatarPreco(servico.preco)}</td>
            <td>${formatarPreco(servico.preco * 1.25)}</td>
            <td>${formatarPreco(servico.preco * 1.5)}</td>
        `;

        listaPrecos.appendChild(linha);
    });
}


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

    return [
        ['Serviço', document.querySelector('#servico-agendamento').value],
        ['Tutor', document.querySelector('#nome-tutor').value],
        ['Pet', document.querySelector('#nome-pet').value],
        ['Raça', document.querySelector('#raca-pet').value || 'Não informada'],
        ['Espécie', document.querySelector('#especie-pet').value],
        ['Porte', document.querySelector('#porte-pet').value],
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
        '*DENGO DE PATA - SOLICITAÇÃO DEMONSTRATIVA*',
        '',
        '*Revise sua solicitação:*',
        ...dados.map(([titulo, valor]) => `*${titulo}:* ${valor}`),
        '',
        'Esta é uma demonstração. Nenhuma reserva foi realizada.'
    ].join('\n');

    const linkWhatsApp = `https://wa.me/?text=${encodeURIComponent(mensagem)}`;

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

    // Consulta se existe uma sessão válida.
    async function verificarSessaoCliente() {
        try {
            const resposta = await fetch(`${API_BASE_URL}/api/auth/me`, {
                method: 'GET',
                credentials: 'include'
            });

            if (!resposta.ok) {
                clienteAutenticado = false;
                return;
            }

            const resultado = await resposta.json();

            // Obtém o nome retornado pela API.
            const nomeCompleto =
                resultado.cliente?.full_name ||
                resultado.cliente?.nome;

            if (!nomeCompleto) {
                clienteAutenticado = false;
                return;
            }

            const primeiroNome = nomeCompleto.trim().split(/\s+/)[0];

            const nomeExibido =
                primeiroNome.charAt(0).toLocaleUpperCase('pt-BR') +
                primeiroNome.slice(1);

            clienteAutenticado = true;
            papelCliente = resultado.cliente?.role || 'cliente';

            if (botaoEntrarHeader) {
                botaoEntrarHeader.textContent = `Olá, ${nomeExibido}`;
            }

        } catch (erro) {
            clienteAutenticado = false;
            console.error('Erro ao verificar a sessão do cliente:', erro);
        }
    }

    // Configura os botões de abertura e fechamento.
    botaoAbrir.addEventListener('click', abrirModalClube);
    botaoFechar.addEventListener('click', fecharModalClube);

    // Configura o botão de acesso no cabeçalho.
    if (botaoEntrarHeader) {
        botaoEntrarHeader.addEventListener('click', () => {
            if (clienteAutenticado) {
                window.location.href = paginaDaArea(papelCliente);
                return;
            }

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
