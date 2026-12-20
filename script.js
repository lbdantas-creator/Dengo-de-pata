// Define o endereço da API conforme o ambiente utilizado.
// Produção: a API é chamada pela mesma origem do site
// (proxy /api do vercel.json para o Render), para o
// cookie de sessão ser de primeira parte e não ser
// bloqueado como cookie de terceiros — era isso que
// fazia o login não fixar em alguns navegadores.
// No GitHub Pages não há proxy: lá vai direto ao Render.
const API_BASE_URL =
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1'
        ? 'http://localhost:3000'
        : window.location.hostname.endsWith('.github.io')
            ? 'https://landing-pet.onrender.com'
            : '';

// WhatsApp público da loja (74 98111-9595), em formato
// internacional, como reserva. A identidade editável na
// Central (GET /api/loja/identidade, via loja/identidade.js)
// é a fonte atual: nome, número e logo acompanham o que a
// proprietária salvar, com este padrão se a API falhar.
const WHATSAPP_LOJA = '5574981119595';

function whatsappLojaAtual() {
    return (window.DengoIdentidade &&
        window.DengoIdentidade.whatsapp) || WHATSAPP_LOJA;
}

function nomeLojaAtual() {
    return (window.DengoIdentidade &&
        window.DengoIdentidade.nome) || 'Dengo de Pata';
}

/* Tokens que chegam por link de e-mail (verificação de
   conta, confirmação/descadastro da newsletter e
   recuperação de senha): são lidos uma única vez, ficam
   só na memória desta página e saem da barra de endereço
   na hora, para não vazarem em histórico, compartilhamento
   da URL nem no cabeçalho de referência de recursos
   externos. Nunca são guardados em localStorage/cookie. */
const TOKENS_LINK_EMAIL = (() => {
    const parametros = new URLSearchParams(window.location.search);
    const nomes = [
        'verificar-email',
        'newsletter-confirmar',
        'newsletter-descadastrar',
        'redefinir-senha',
        'confirmar-presenca'
    ];
    const tokens = {};
    let encontrou = false;
    nomes.forEach(nome => {
        const valor = parametros.get(nome);
        if (valor) {
            tokens[nome] = valor;
            encontrou = true;
        }
        parametros.delete(nome);
    });
    if (encontrou) {
        const resto = parametros.toString();
        window.history.replaceState(null, '',
            window.location.pathname +
            (resto ? '?' + resto : '') +
            window.location.hash);
    }
    return tokens;
})();

/* O cadastro já foi verificado? Contrato do backend:
   cliente.email_verificado (booleano). Só tratamos como
   "não verificado" quando ele vem explicitamente false;
   sem o campo, nenhum aviso aparece. */
function emailNaoVerificado(cliente) {
    return Boolean(cliente) && typeof cliente === 'object' &&
        cliente.email_verificado === false;
}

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

/* Menu móvel do cabeçalho (telas estreitas): abre e fecha pelo
   botão, fecha ao escolher um link, ao tocar fora, com Esc e
   ao voltar para uma largura de desktop. */
const botaoMenuMovel = document.querySelector('#botao-menu-movel');
const navegacaoPrincipal = document.querySelector('#navegacao-principal');

if (header && botaoMenuMovel && navegacaoPrincipal) {
    const fecharMenuMovel = () => {
        header.classList.remove('menu-aberto');
        botaoMenuMovel.setAttribute('aria-expanded', 'false');
        botaoMenuMovel.setAttribute('aria-label', 'Abrir menu');
    };

    botaoMenuMovel.addEventListener('click', evento => {
        evento.stopPropagation();
        const abrir = !header.classList.contains('menu-aberto');
        header.classList.toggle('menu-aberto', abrir);
        botaoMenuMovel.setAttribute('aria-expanded', String(abrir));
        botaoMenuMovel.setAttribute(
            'aria-label', abrir ? 'Fechar menu' : 'Abrir menu');
    });

    // Escolher um destino (ou o agendamento) fecha o menu.
    navegacaoPrincipal.addEventListener('click', evento => {
        if (evento.target.closest('a')) fecharMenuMovel();
    });

    // Tocar em outra ação do cabeçalho ou fora dele também fecha,
    // para o menu nunca ficar aberto sobre o conteúdo.
    document.addEventListener('click', evento => {
        if (!header.classList.contains('menu-aberto')) return;
        const dentroDoMenu = navegacaoPrincipal.contains(evento.target);
        const noBotao = botaoMenuMovel.contains(evento.target);
        if (!dentroDoMenu && !noBotao) fecharMenuMovel();
    });

    document.addEventListener('keydown', evento => {
        if (evento.key === 'Escape' &&
            header.classList.contains('menu-aberto')) {
            fecharMenuMovel();
            botaoMenuMovel.focus();
        }
    });

    // Ao alargar para desktop, o menu volta a ser a navegação comum.
    window.matchMedia('(min-width: 901px)').addEventListener(
        'change', evento => {
            if (evento.matches) fecharMenuMovel();
        });
}


/* Lista de serviços da Dengo de Pata */
const servicos = [
    {
        nome: 'Banho e tosa',
        imagem: 'img/inicio-banho-tosa.png',
        descricao: 'Limpeza da pelagem e tosa para deixar seu pet confortável e bem cuidado. O tipo de acabamento deve ser combinado com a equipe, considerando a raça, o porte, a pelagem e as necessidades do animal.',
        orientacao: 'Informe alergias, sensibilidades da pele e preferências de tosa nas observações.'
    },
    {
        nome: 'Tosa higiênica',
        imagem: 'img/tosa.jpg',
        descricao: 'Aparos nas regiões que precisam de atenção à higiene, respeitando a anatomia e a sensibilidade do pet. Um cuidado para facilitar a rotina e manter o conforto entre os banhos.',
        orientacao: 'Converse com a equipe sobre as áreas que precisam de cuidado e possíveis sensibilidades.'
    },
    {
        nome: 'Hidratação e estética',
        imagem: 'img/hidratacao-e-estetica.jpg',
        descricao: 'Cuidados voltados à aparência e à manutenção da pelagem, com foco em maciez, brilho e conforto. A equipe orienta sobre o cuidado adequado ao tipo e à condição dos pelos.',
        orientacao: 'Informe produtos que seu pet já usa e qualquer histórico de reação ou alergia.'
    },
    {
        nome: 'Atendimento veterinário',
        imagem: 'img/atendimento.jpg',
        descricao: 'Avaliação da saúde e orientação para cada fase da vida do pet. Escolha um veterinário disponível e confira a modalidade e o valor da consulta no agendamento.',
        orientacao: 'Descreva o motivo da consulta e informe medicamentos em uso. Em uma emergência, procure atendimento veterinário imediato.'
    },
    {
        nome: 'Vacinação',
        imagem: 'img/vacina.jpg',
        descricao: 'Cuidado preventivo para acompanhar o calendário de vacinação. A equipe confirma a disponibilidade, as orientações e o profissional responsável pela aplicação.',
        orientacao: 'Tenha a carteira de vacinação em mãos e confirme com a equipe a vacina indicada e as condições do atendimento.'
    },
    {
        nome: 'Hospedagem',
        imagem: 'img/hospedagem.png',
        descricao: 'Uma opção de cuidado durante sua ausência, com atenção ao descanso e à rotina do pet. Datas, permanência e disponibilidade são combinadas diretamente com a loja.',
        orientacao: 'Informe o período desejado, alimentação, medicamentos e hábitos. A vacinação atualizada é um requisito.'
    },
    {
        nome: 'Creche / Day Care',
        imagem: 'img/creche.png',
        descricao: 'Companhia, brincadeiras e atividades ao longo do dia, respeitando o ritmo de cada pet. A equipe confirma a disponibilidade e os detalhes de adaptação e permanência.',
        orientacao: 'Conte como seu pet interage com outros animais. Para a creche, a vacinação deve estar atualizada.'
    },
    {
        nome: 'Adestramento',
        imagem: 'img/adestramento.png',
        descricao: 'Orientação para desenvolver bons hábitos e melhorar a comunicação entre pet e família. O acompanhamento considera a rotina, a fase de vida e o comportamento do animal.',
        orientacao: 'Descreva o que você gostaria de trabalhar e combine com a equipe o formato e a disponibilidade.'
    },
    {
        nome: 'Táxi pet',
        imagem: 'img/taxi.png',
        descricao: 'Transporte para facilitar o deslocamento do seu pet. Informe origem e destino para consultar o trajeto e a estimativa de valor; a loja confirma a disponibilidade após a solicitação.',
        orientacao: 'Escolha ida ou ida e volta e confira os endereços. Informe necessidades de transporte e acompanhamento.'
    },
    {
        nome: 'Rações e acessórios',
        imagem: 'img/racao.png',
        descricao: 'Alimentação, brinquedos, acessórios e itens de higiene para a rotina do seu pet. Explore as categorias da lojinha e confira preço, tamanho e disponibilidade de cada produto.',
        orientacao: 'Consulte a equipe se precisar de ajuda para escolher. O pagamento acontece depois da confirmação do pedido.'
    }
];


/* Elementos da seção de serviços */
const listaServicos = document.querySelector('.lista-servicos');
const destaqueServico = document.querySelector('.destaque-servico');

console.log('Lista de serviços:', listaServicos);
console.log('Destaque do serviço:', destaqueServico);
console.log('Quantidade de serviços:', servicos.length);

/* Exibição dos serviços do Universo de cuidados.
   Os dez itens fixos acima terminam em "Rações e acessórios".
   Serviço ativo cadastrado pela dona na Central que ainda não tem
   item fixo entra depois deles, na ordem cadastrada — assim, o
   serviço novo aparece por último, abaixo de Rações e acessórios.
   Sem resposta da API, ficam só os fixos: nenhum serviço inventado. */
let servicosUniverso = servicos.map(servico => ({ ...servico, fixo: true }));
let servicoSelecionadoUniverso = 0;

const SETA_SERVICO_SVG = '<svg class="icone-svg" viewBox="0 0 24 24" ' +
    'fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ' +
    'focusable="false"><path d="M7 17L17 7"/><path d="M8 7h9v9"/></svg>';

const PATA_SERVICO_SVG = '<svg class="icone-svg" viewBox="0 0 24 24" ' +
    'fill="currentColor" aria-hidden="true" focusable="false">' +
    '<circle cx="5.5" cy="10" r="2.2"/><circle cx="9.5" cy="5.8" r="2.4"/>' +
    '<circle cx="14.5" cy="5.8" r="2.4"/><circle cx="18.5" cy="10" r="2.2"/>' +
    '<path d="M12 11.5c3.2 0 5.8 2.6 5.8 5.2 0 1.9-1.5 3.1-3.4 3.1' +
    '-.9 0-1.5-.3-2.4-.3s-1.5.3-2.4.3c-1.9 0-3.4-1.2-3.4-3.1' +
    '0-2.6 2.6-5.2 5.8-5.2z"/></svg>';

/* Foto do serviço cadastrada na Central: só URL https ou
   data URL jpeg/png/webp dentro do limite vira src.
   javascript:, data:text e afins nunca entram no cartão. */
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

function mostrarServicoUniverso(indice) {
    if (!listaServicos || !destaqueServico) return;
    const servico = servicosUniverso[indice];
    if (!servico) return;
    servicoSelecionadoUniverso = indice;

    listaServicos.querySelectorAll('button').forEach((botao, posicao) => {
        const selecionado = posicao === servicoSelecionadoUniverso;
        botao.classList.toggle('ativo', selecionado);
        botao.setAttribute('aria-pressed', String(selecionado));
    });

    if (servico.fixo) {
        /* Painel dos itens fixos: nome, foto e descrição do site;
           o preço, quando o serviço existe na API, é o cadastrado
           na Central (servico.api) — ex.: Vacinação "a partir de
           R$ 80,00" e Banho e tosa com cada porte rotulado
           (Pequeno R$ 85,00 · Médio R$ 105,00 · Grande R$ 125,00),
           igual à tabela de preços. Sem preço da API, nenhum
           valor é inventado. */
        destaqueServico.replaceChildren();

        const imagem = document.createElement('img');
        imagem.src = servico.imagem;
        imagem.alt = 'Imagem ilustrativa de ' + servico.nome;
        imagem.loading = 'lazy';
        destaqueServico.appendChild(imagem);

        const corpo = document.createElement('div');

        const selo = document.createElement('span');
        selo.className = 'texto-superior';
        selo.textContent = 'Feito com calma. Feito com dengo.';
        corpo.appendChild(selo);

        const titulo = document.createElement('h3');
        titulo.textContent = servico.nome;
        corpo.appendChild(titulo);

        const descricao = document.createElement('p');
        descricao.textContent = servico.descricao;
        corpo.appendChild(descricao);
        if (servico.orientacao) {
            const orientacao = document.createElement('p');
            orientacao.className = 'servico-orientacao';
            const rotulo = document.createElement('strong');
            rotulo.textContent = 'Antes de agendar';
            orientacao.append(rotulo, document.createTextNode(servico.orientacao));
            corpo.appendChild(orientacao);
        }

        const rodape = document.createElement('footer');
        const chaveServico = normalizarNomeServico(servico.nome);
        const ehAtendimento = chaveServico ===
            'atendimento veterinario';
        /* Consulta: o "a partir de" é o menor valor entre os
           veterinários ativos — o mesmo do modal, onde vale o
           valor do veterinário escolhido. Enquanto a lista de
           veterinários não chega, nenhum outro valor (como o
           preço genérico do serviço) é exibido no lugar. */
        const menorVetPainel = ehAtendimento
            ? menorValorVeterinarioCentavos() : null;
        const veterinariosCarregandoPainel = ehAtendimento &&
            veterinariosApi === null;
        let precoApi = servico.api
            ? textoPrecoServico(servico.api, null)
            : null;
        if (menorVetPainel) {
            precoApi = 'a partir de ' +
                formatarPreco(menorVetPainel / 100);
        } else if (veterinariosCarregandoPainel) {
            precoApi = null;
        }
        /* Condição honesta de cada item fixo, sem prometer
           escolha ou valor que o fluxo não tem. */
        const notasFixos = {
            'atendimento veterinario': menorVetPainel
                ? 'No agendamento, vale o valor do veterinário ' +
                  'escolhido.'
                : 'A loja confirma quem vai atender e o valor ' +
                  'final da consulta.',
            'vacinacao': 'Sem escolha de profissional nesta ' +
                'etapa: a loja confirma quem vai aplicar a vacina.',
            'hospedagem': 'Disponibilidade combinada com a loja ' +
                'no agendamento.',
            'taxi pet': 'Valor calculado pelo trajeto no ' +
                'agendamento.',
            'racoes e acessorios': 'Preços conforme o produto, ' +
                'na lojinha abaixo.'
        };
        if (precoApi && precoApi !== 'A confirmar pela loja') {
            const precoCaixa = document.createElement('span');
            const precoRotulo = document.createElement('small');
            precoRotulo.textContent = 'Valor';
            const preco = document.createElement('strong');
            preco.textContent = precoApi;
            precoCaixa.append(
                precoRotulo, document.createTextNode(' '), preco);
            if (notasFixos[chaveServico]) {
                const nota = document.createElement('span');
                nota.style.display = 'block';
                nota.textContent = notasFixos[chaveServico];
                precoCaixa.appendChild(nota);
            }
            rodape.appendChild(precoCaixa);
        } else {
            const consulte = document.createElement('span');
            consulte.textContent = veterinariosCarregandoPainel
                ? 'Carregando o valor da consulta…'
                : chaveServico === 'hospedagem'
                    ? 'Valor da diária e disponibilidade combinados ' +
                      'com a loja'
                    : chaveServico === 'taxi pet'
                        ? 'Valor calculado pelo trajeto no agendamento'
                        : chaveServico === 'racoes e acessorios'
                            ? 'Preços conforme o produto, na lojinha abaixo'
                            : chaveServico === 'vacinacao'
                                ? 'Consulte valores com a loja. Sem escolha ' +
                                  'de profissional nesta etapa: a loja ' +
                                  'confirma quem vai aplicar a vacina.'
                                : 'Consulte disponibilidade e valores';
            rodape.appendChild(consulte);
        }

        if (normalizarNomeServico(servico.nome) ===
                'racoes e acessorios') {
            const verLoja = document.createElement('a');
            verLoja.className = 'botao-redondo';
            verLoja.href = '#loja';
            verLoja.setAttribute('aria-label', 'Ver a lojinha');
            verLoja.title = 'Ver a lojinha';
            verLoja.innerHTML = SETA_SERVICO_SVG;
            rodape.appendChild(verLoja);
        } else {
            const agendar = document.createElement('button');
            agendar.type = 'button';
            agendar.className = 'botao-agendar-servico-novo';
            agendar.textContent = 'Agendar ' + servico.nome.toLocaleLowerCase('pt-BR');
            agendar.setAttribute('aria-label', 'Agendar ' + servico.nome);
            agendar.addEventListener('click', () => {
                /* Nome exato da opção no seletor do agendamento
                   (a caixa de "Creche / Day care" difere do item). */
                const nomesAgendamento = {
                    'Creche / Day Care': 'Creche / Day care'
                };
                abrirJanelaAgendamento(
                    nomesAgendamento[servico.nome] || servico.nome);
            });
            rodape.appendChild(agendar);
        }

        corpo.appendChild(rodape);
        destaqueServico.appendChild(corpo);
        return;
    }

    /* Painel do serviço cadastrado na Central: nome, descrição e
       preço vêm da API e entram como texto, nunca como HTML. */
    destaqueServico.replaceChildren();

    /* Com foto válida, ela ocupa o mesmo lugar da foto dos
       cartões fixos; sem foto, fica a patinha da loja. */
    const fotoServico = imagemServicoValida(servico.imagem_url);
    if (fotoServico) {
        const imagem = document.createElement('img');
        imagem.className = 'foto-servico-novo';
        imagem.src = fotoServico;
        imagem.alt = 'Foto do serviço ' + servico.nome;
        imagem.loading = 'lazy';
        destaqueServico.appendChild(imagem);
    } else {
        const imagem = document.createElement('div');
        imagem.className = 'imagem-servico-novo';
        imagem.innerHTML = PATA_SERVICO_SVG;
        destaqueServico.appendChild(imagem);
    }

    const corpo = document.createElement('div');

    const selo = document.createElement('span');
    selo.className = 'texto-superior';
    selo.textContent = 'Cuidado da nossa loja';
    corpo.appendChild(selo);

    const titulo = document.createElement('h3');
    titulo.textContent = servico.nome;
    corpo.appendChild(titulo);

    const descricao = document.createElement('p');
    descricao.textContent = servico.descricao ||
        'Cuidado cadastrado pela loja para o bem-estar do seu pet.';
    corpo.appendChild(descricao);

    const rodape = document.createElement('footer');
    const precoCaixa = document.createElement('span');
    const precoRotulo = document.createElement('small');
    precoRotulo.textContent = 'Valor';
    const preco = document.createElement('strong');
    preco.textContent = textoPrecoServico(servico, null);
    precoCaixa.append(precoRotulo, document.createTextNode(' '), preco);
    rodape.appendChild(precoCaixa);

    const agendar = document.createElement('button');
    agendar.type = 'button';
    agendar.className = 'botao-agendar-servico-novo';
    agendar.textContent = 'Agendar ' + servico.nome.toLocaleLowerCase('pt-BR');
    agendar.setAttribute('aria-label', 'Agendar ' + servico.nome);
    agendar.addEventListener('click', () => {
        abrirJanelaAgendamento(servico.nome);
    });
    rodape.appendChild(agendar);

    corpo.appendChild(rodape);
    destaqueServico.appendChild(corpo);
}

/* Ícones e chamadas curtas dos serviços; nomes e valores continuam vindo
   das fontes existentes. Serviços novos recebem o ícone da marca. */
function apresentacaoServico(nome) {
    const opcoes = {
        'banho e tosa': ['M3 12h18v3a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5v-3ZM6 12V5a2 2 0 0 1 4 0M6 22v-2m12 2v-2M14 5v2m4 0v2', 'Higiene, conforto e muito carinho.'],
        'tosa higienica': ['M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6l-8-3Zm0 5v8m-4-4h8', 'Mais higiene e conforto no dia a dia.'],
        'hidratacao e estetica': ['m4 18 12-12 4 4L8 22Zm2-2 4 4m-1-7 4 4m-1-7 4 4m-1-7 4 4', 'Pelagem macia, saudável e bem cuidada.'],
        'atendimento veterinario': ['M5 3v6a5 5 0 0 0 10 0V3M3 3h4m6 0h4M10 14v3a4 4 0 0 0 8 0v-3m0-6a3 3 0 1 0 0 6 3 3 0 0 0 0-6', 'Atenção à saúde em cada fase da vida.'],
        'vacinacao': ['m4 20 3-3m-1-3 8-8 4 4-8 8-4-4Zm7-10 7 7m-2-9 4 4m-4-1-2 2M9 11l4 4', 'Prevenção e proteção para seu pet.'],
        'hospedagem': ['m3 11 9-8 9 8M5 10v11h14V10M9 16h6v5', 'Uma segunda casa, segura e acolhedora.'],
        'creche day care': ['M4 5h16v14H4ZM8 2v6m8-6v6M4 10h16m-8 3v3m-3-3v3m6-3v3', 'Brincadeiras, companhia e cuidado diário.'],
        'adestramento': ['M3 8h3v8H3Zm15 0h3v8h-3ZM6 12h12M8 6v12m8-12v12', 'Bons hábitos e conexão com a família.'],
        'taxi pet': ['m3 10 2-6h14l2 6v9h-3v-3H6v3H3v-9Zm0 0h18M6 13h2m8 0h2', 'Cuidado também no caminho.'],
        'racoes e acessorios': ['M4 7h16l1 14H3L4 7Zm4 0V5a4 4 0 0 1 8 0v2', 'Escolhas especiais para a rotina.']
    };
    const item = opcoes[normalizarNomeServico(nome)];
    return item ? { icone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + item[0] + '"/></svg>', texto: item[1] } : { icone: PATA_SERVICO_SVG, texto: 'Um cuidado especial para o seu pet.' };
}

function renderizarListaServicosUniverso() {
    if (!listaServicos || !destaqueServico) return;
    listaServicos.replaceChildren();

    servicosUniverso.forEach((servico, indice) => {
        const botao = document.createElement('button');
        botao.type = 'button';
        botao.className = 'item-servico';
        botao.setAttribute('aria-pressed', 'false');

        const apresentacao = apresentacaoServico(servico.nome);
        const icone = document.createElement('span');
        icone.className = 'servico-icone';
        icone.setAttribute('aria-hidden', 'true');
        icone.innerHTML = apresentacao.icone;
        const textos = document.createElement('span');
        textos.className = 'servico-textos';

        const nome = document.createElement('span');
        nome.textContent = servico.nome;
        nome.className = 'servico-nome';
        const chamada = document.createElement('span');
        chamada.className = 'servico-chamada';
        chamada.textContent = apresentacao.texto;
        textos.append(nome, chamada);

        const seta = document.createElement('span');
        seta.className = 'seta-servico';
        seta.setAttribute('aria-hidden', 'true');
        seta.innerHTML = SETA_SERVICO_SVG;

        botao.append(icone, textos, seta);
        botao.addEventListener('click', () => {
            mostrarServicoUniverso(indice);
            /* No celular a lista fica acima do painel: rola o
               painel (preço e botão Agendar) para a vista, para
               o toque não parecer que nada aconteceu. */
            if (window.matchMedia('(max-width: 768px)').matches) {
                destaqueServico.scrollIntoView({
                    behavior: 'smooth', block: 'start'
                });
            }
        });
        listaServicos.appendChild(botao);
    });

    const indiceValido = Math.min(
        servicoSelecionadoUniverso, servicosUniverso.length - 1);
    mostrarServicoUniverso(Math.max(indiceValido, 0));
}

/* Chamado quando GET /api/servicos responde: acrescenta, depois de
   Rações e acessórios, os serviços ativos sem item fixo, na ordem
   cadastrada (ordem 0 de cadastro antigo vai para o fim). */
function atualizarServicosUniverso(servicosDaApi) {
    if (!Array.isArray(servicosDaApi)) return;

    const nomesFixos = new Set(servicos.map(servico =>
        normalizarNomeServico(servico.nome)));
    /* Apelidos e serviços já cobertos por um item fixo:
       Atendimento veterinário é a Consulta veterinária da API,
       e Banho/Tosa avulsos já estão no item fixo "Banho e
       tosa" — não entram de novo como serviço dinâmico. */
    nomesFixos.add('consulta veterinaria');
    nomesFixos.add('banho');
    nomesFixos.add('tosa');

    const nomesNovosVistos = new Set();
    const novos = servicosDaApi
        .filter(servico => {
            if (!servico || !servico.nome ||
                servico.ativo === false) return false;
            const chave = normalizarNomeServico(servico.nome);
            if (nomesFixos.has(chave) ||
                nomesNovosVistos.has(chave)) return false;
            nomesNovosVistos.add(chave);
            return true;
        })
        /* Serviço novo depois dos fixos; Passeio fecha a lista. */
        .sort((a, b) =>
            (normalizarNomeServico(a.nome) === 'passeio') -
                (normalizarNomeServico(b.nome) === 'passeio') ||
            ((Number(a.ordem) || 0) === 0) -
                ((Number(b.ordem) || 0) === 0) ||
            (Number(a.ordem) || 0) - (Number(b.ordem) || 0) ||
            (Number(a.id) || 0) - (Number(b.id) || 0))
        .map(servico => ({ ...servico, fixo: false }));

    /* Serviço da Central com o nome de um item fixo e foto
       válida troca a foto ilustrativa do item fixo pela foto
       da loja (editar um serviço existente também vale). */
    const fotosFixos = {};
    servicosDaApi.forEach(servico => {
        if (!servico || !servico.nome || servico.ativo === false) return;
        const foto = imagemServicoValida(servico.imagem_url);
        if (!foto) return;
        let chave = normalizarNomeServico(servico.nome);
        if (chave === 'consulta veterinaria') {
            chave = normalizarNomeServico('Atendimento veterinário');
        }
        fotosFixos[chave] = foto;
    });

    /* Serviço da Central com o nome de um item fixo também
       empresta o preço cadastrado ao painel desse item
       (Atendimento veterinário = Consulta veterinária). */
    const apiPorNomeFixo = {};
    servicosDaApi.forEach(servico => {
        if (!servico || !servico.nome || servico.ativo === false) return;
        let chave = normalizarNomeServico(servico.nome);
        if (chave === 'consulta veterinaria') {
            chave = normalizarNomeServico('Atendimento veterinário');
        }
        apiPorNomeFixo[chave] = servico;
    });

    /* Item fixo que corresponde a um serviço da Central só
       fica no Universo se o serviço estiver na lista pública
       (ativos): inativar ou excluir na Central tira o item
       daqui também. Hospedagem, Táxi pet e Rações e
       acessórios não são serviços agendáveis da API (fluxo
       direto/loja), então continuam. Sem resposta da API,
       esta função nem é chamada e ficam os fixos. */
    const fixosSemServicoApi = new Set([
        'hospedagem', 'taxi pet', 'racoes e acessorios'
    ]);
    servicosUniverso = [
        ...servicos
            .filter(servico => {
                const chave = normalizarNomeServico(servico.nome);
                return fixosSemServicoApi.has(chave) ||
                    Boolean(apiPorNomeFixo[chave]);
            })
            .map(servico => ({
                ...servico,
                fixo: true,
                api: apiPorNomeFixo[
                    normalizarNomeServico(servico.nome)] || null,
                imagem: fotosFixos[
                    normalizarNomeServico(servico.nome)] ||
                    servico.imagem
            })),
        ...novos
    ];
    renderizarListaServicosUniverso();
}

renderizarListaServicosUniverso();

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
let catalogoDisponivel = false;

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
        /* Descrição sempre presente, para o cartão não ficar com
           buraco: sem descrição cadastrada, aviso honesto; longa
           demais, corte limpo na última palavra com reticências
           (texto completo no title). */
        const descricaoCompleta = String(produto.descricao || '').trim();
        let descricaoExibida = descricaoCompleta || 'Descrição em breve.';
        if (descricaoExibida.length > 160) {
            const corte = descricaoExibida.slice(0, 160);
            const ultimaPalavra = corte.lastIndexOf(' ');
            descricaoExibida = (ultimaPalavra > 80
                ? corte.slice(0, ultimaPalavra)
                : corte).replace(/[\s,.;:]+$/, '') + '…';
        }
        const elementoDescricao = criarElementoLoja(
            'p', 'descricao-produto', descricaoExibida);
        if (descricaoCompleta &&
                descricaoExibida !== descricaoCompleta) {
            elementoDescricao.title = descricaoCompleta;
        }
        cartao.appendChild(elementoDescricao);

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

/* Os botões da lojinha são grupos (Alimentação, Brinquedos,
   Acessórios, Higiene) e as categorias cadastradas são as reais
   da loja (Ração para cães, Brinquedo, Areia higiênica etc.):
   cada grupo casa com as categorias dele, sem acento/caixa.
   Categoria igual ao nome do grupo também entra. */
const GRUPOS_CATEGORIA_LOJA = {
    'alimentacao': ['racao', 'sache', 'petisco'],
    'brinquedos': ['brinquedo', 'arranhador'],
    'acessorios': ['acessorio', 'coleira', 'comedouro', 'guia'],
    'higiene': ['areia higienica', 'lenco', 'shampoo',
        'tapete higienico', 'escova', 'vermifugo']
};

function produtoNoGrupoLoja(produto, grupo) {
    const categoria = normalizarNomeServico(produto.categoria);
    if (!categoria) return false;
    const chaveGrupo = normalizarNomeServico(grupo);
    if (categoria === chaveGrupo) return true;
    const prefixos = GRUPOS_CATEGORIA_LOJA[chaveGrupo];
    return Boolean(prefixos) &&
        prefixos.some(prefixo => categoria.startsWith(prefixo));
}

/* Aplica os filtros e a pesquisa */
function filtrarProdutos() {
    if (!catalogoDisponivel) return;
    const busca = textoBusca.trim().toLowerCase();
    const resultados = produtos.filter(produto => {
        const correspondeCategoria =
            categoriaSelecionada === 'todos' ||
            produtoNoGrupoLoja(produto, categoriaSelecionada);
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
        catalogoDisponivel = true;
        produtos = (resultado.produtos || []).filter(produto =>
            produto.publicado && produto.preco_centavos !== null &&
            produto.preco_centavos !== undefined);
        filtrarProdutos();
    } catch (erro) {
        catalogoDisponivel = false;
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
            document.createTextNode(' '),
            criarElementoLoja('span', null, String(item.quantidade)),
            document.createTextNode(' '),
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
            document.createTextNode(' '),
            criarElementoLoja('span', null, String(item.quantidade)),
            document.createTextNode(' '),
            botaoQuantidade('aumentar', item.produto_id, '+', 'Aumentar quantidade')
        );
        elemento.appendChild(controles);
        resumoConfirmacao.appendChild(elemento);
    });

    const total = criarElementoLoja('div', 'total-confirmacao');
    total.append(
        criarElementoLoja('strong', null, 'Valor total'),
        document.createTextNode(' '),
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
   Preço null (porte não atendido) vira null. Zero ou negativo
   também é "sem preço" — era isso que fazia a consulta aparecer
   como R$ 0,00 no agendamento quando o valor gravado era 0 em
   vez de null: o front formatava o zero como preço válido. */
function formatarPrecoServico(centavos, servico) {
    if (centavos === null || centavos === undefined) return null;
    const numero = Number(centavos);
    if (!Number.isFinite(numero) || numero <= 0) return null;
    const valor = formatarPreco(numero / 100);
    const sufixo = servico ? (SUFIXO_COBRADO_POR[servico.cobrado_por] || '') : '';
    const comSufixo = valor + sufixo;
    return servico && servico.a_partir_de
        ? 'a partir de ' + comSufixo
        : comSufixo;
}

function servicoTemPrecoPorPorte(servico) {
    return Object.values(CAMPOS_PRECO_PORTE).some(campo =>
        Number(servico[campo]) > 0);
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
    const texto = (fixo ? 'Fixo ' + fixo + ' · ' : '') + partes.join(' · ');
    return texto || 'A confirmar pela loja';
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

/* Menor valor entre os veterinários ativos, em centavos.
   Tabela e painel da consulta mostram esse valor (o que vale
   no agendamento); sem veterinários, vale o preço do serviço. */
function menorValorVeterinarioCentavos() {
    if (!Array.isArray(veterinariosApi)) return null;
    const valores = veterinariosApi
        .map(v => Number(v && v.valor_consulta_centavos))
        .filter(v => Number.isFinite(v) && v > 0);
    return valores.length ? Math.min(...valores) : null;
}

function renderizarTabelaPrecos() {
    // A tabela demonstrativa da landing page não altera os preços reais da API.
    if (!listaPrecos || listaPrecos.dataset.demonstracao === 'true') return;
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
        const ehConsulta = ehConsultaVeterinaria(servico.nome);
        /* Consulta: "a partir de" é o menor valor entre os
           veterinários ativos, igual ao painel e ao modal.
           Enquanto eles carregam, não exibimos o preço
           genérico do serviço, que contradizia o modal. */
        const menorVet = ehConsulta
            ? menorValorVeterinarioCentavos() : null;
        const veterinariosCarregandoTabela = ehConsulta &&
            veterinariosApi === null;
        if (ehConsulta) {
            const nota = document.createElement('small');
            nota.textContent = menorVet
                ? ' (valor conforme o veterinário escolhido)'
                : veterinariosCarregandoTabela
                    ? ' (carregando os veterinários)'
                    : ' (a loja confirma quem vai atender)';
            nome.appendChild(nota);
        }
        linha.appendChild(nome);

        let fixo = formatarPrecoServico(servico.preco_fixo_centavos, servico);
        if (menorVet) {
            fixo = 'a partir de ' + formatarPreco(menorVet / 100);
        } else if (veterinariosCarregandoTabela) {
            fixo = 'Carregando…';
        }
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
    atualizarServicosUniverso(servicosApiErro ? null : servicosApi);
    sincronizarOpcoesServicoAgendamento();
    atualizarPrecoServicoAgendamento();
}

/* Serviço ativo cadastrado na Central entra também no seletor do
   agendamento, se ainda não estiver lá (sem duplicar os fixos). */
function sincronizarOpcoesServicoAgendamento() {
    if (!servicoAgendamento || !Array.isArray(servicosApi) ||
        servicosApiErro) return;
    const selecionado = servicoAgendamento.value;
    const ativos = new Set(servicosApi
        .filter(servico => servico && servico.nome &&
            servico.ativo !== false)
        .map(servico => normalizarNomeServico(servico.nome)));
    /* Opção fixa ou dinâmica cujo serviço saiu da lista
       pública (inativado/excluído na Central) sai do
       seletor. Hospedagem e Táxi pet são fluxo direto com a
       loja, sem serviço agendável na API, e continuam. */
    [...servicoAgendamento.options].forEach(opcao => {
        const valor = opcao.value || opcao.textContent;
        if (!valor || valor === 'Hospedagem' ||
            valor === 'Táxi pet') return;
        let chave = normalizarNomeServico(valor);
        chave = APELIDOS_SERVICO[chave] || chave;
        if (!ativos.has(chave)) opcao.remove();
    });
    const existentes = new Set(
        [...servicoAgendamento.options].map(opcao => {
            const nome = normalizarNomeServico(
                opcao.value || opcao.textContent);
            return APELIDOS_SERVICO[nome] || nome;
        }));
    servicosApi.forEach(servico => {
        if (!servico || !servico.nome ||
            servico.ativo === false) return;
        if (existentes.has(normalizarNomeServico(servico.nome))) return;
        const opcao = document.createElement('option');
        opcao.value = servico.nome;
        opcao.textContent = servico.nome;
        servicoAgendamento.appendChild(opcao);
        existentes.add(normalizarNomeServico(servico.nome));
    });
    servicoAgendamento.value =
        [...servicoAgendamento.options].some(
            opcao => opcao.value === selecionado)
            ? selecionado : '';
}

renderizarTabelaPrecos();
carregarServicosApi();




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
    if (!avaliacoes.length) {
        textoAvaliacao.textContent = 'Ainda estamos reunindo as primeiras histórias de afeto dos nossos clientes. A do seu pet pode ser a próxima.';
        nomeAvaliacao.textContent = '';
        petAvaliacao.textContent = '';
        imagemAvaliacao.remove();
        contadorAvaliacoes.remove();
        botaoAnterior.remove();
        botaoProximo.remove();
        document.querySelector('.estrelas')?.remove();
        return;
    }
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

/* Formulário da newsletter: validação própria na tela
   (novalidate), sem o balão nativo do navegador e sem rolar
   a página quando o formulário é enviado vazio. */
const formularioNewsletter = document.querySelector('#formulario-newsletter');
const mensagemNewsletter = document.querySelector('#mensagem-newsletter');

if (formularioNewsletter && mensagemNewsletter) {
    formularioNewsletter.noValidate = true;
    let enviandoNewsletter = false;

    const camposNewsletter = [
        {
            campo: document.querySelector('#nome-newsletter'),
            valido: valor => valor.trim().length >= 2,
            mensagem: 'informe seu nome'
        },
        {
            campo: document.querySelector('#email-newsletter'),
            valido: valor =>
                /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(valor.trim()),
            mensagem: 'informe um e-mail válido'
        },
        {
            campo: document.querySelector('#whatsapp-newsletter'),
            valido: valor => valor.replace(/\D/g, '').length >= 10,
            mensagem: 'informe seu WhatsApp com DDD'
        },
        {
            campo: document.querySelector('#preferencia-newsletter'),
            valido: valor => Boolean(valor),
            mensagem: 'escolha o que você quer receber'
        },
        {
            campo: document.querySelector('#autorizacao-newsletter'),
            valido: (valor, campo) => Boolean(campo && campo.checked),
            mensagem: 'autorize o cadastro para continuarmos'
        }
    ].filter(item => item.campo);

    camposNewsletter.forEach(({ campo }) => {
        campo.addEventListener('input', () => {
            campo.removeAttribute('aria-invalid');
        });
        campo.addEventListener('change', () => {
            campo.removeAttribute('aria-invalid');
        });
    });

    formularioNewsletter.addEventListener('submit', async event => {
        event.preventDefault();
        if (enviandoNewsletter) return;

        const problemas = camposNewsletter.filter(({ campo, valido }) => {
            const ok = valido(campo.value || '', campo);
            if (ok) campo.removeAttribute('aria-invalid');
            else campo.setAttribute('aria-invalid', 'true');
            return !ok;
        });
        if (problemas.length) {
            /* Mensagem na própria tela, sem foco forçado: a
               página não rola para o primeiro campo. */
            mensagemNewsletter.textContent = 'Confira o cadastro: ' +
                problemas.map(item => item.mensagem).join('; ') + '.';
            mensagemNewsletter.style.color = '#b34b4b';
            return;
        }

        const dadosNewsletter = {
            nome: document.querySelector('#nome-newsletter').value.trim(),
            email: document.querySelector('#email-newsletter').value.trim(),
            whatsapp: document.querySelector('#whatsapp-newsletter').value.trim(),
            preferencia: document.querySelector('#preferencia-newsletter').value
        };

        enviandoNewsletter = true;
        try {
            const resposta = await fetch(`${API_BASE_URL}/api/newsletter`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(dadosNewsletter)
            });
            const resultado = await resposta.json().catch(() => null);
            if (!resposta.ok) {
                throw new Error(
                    (resultado && resultado.mensagem) ||
                    'Não foi possível realizar o cadastro.'
                );
            }
            /* Contrato: POST /api/newsletter responde 202
               { status: 'aguardando_confirmacao',
                 envio_disponivel }. A inscrição só se conclui
               pelo link ?newsletter-confirmar= do e-mail; se
               o envio estiver indisponível, a tela não finge
               que o link foi enviado. */
            if (resultado &&
                resultado.status === 'aguardando_confirmacao' &&
                resultado.envio_disponivel === false) {
                mensagemNewsletter.textContent =
                    'Pedido recebido, mas o envio do e-mail de ' +
                    'confirmação está indisponível agora. Tente ' +
                    'se inscrever novamente mais tarde ou fale ' +
                    'com a loja pelo WhatsApp.';
            } else if (resultado &&
                resultado.status === 'aguardando_confirmacao') {
                mensagemNewsletter.textContent =
                    'Quase lá: enviamos um link de confirmação ' +
                    'para o seu e-mail. Abra a mensagem e ' +
                    'confirme para concluir a inscrição. ' +
                    'Confira também a caixa de spam.';
            } else {
                mensagemNewsletter.textContent =
                    (resultado && resultado.mensagem) ||
                    'Pedido recebido. Confira seu e-mail: se ' +
                    'enviarmos um link de confirmação, abra a ' +
                    'mensagem para concluir a inscrição.';
            }
            mensagemNewsletter.style.color = 'var(--color-beige)';
            formularioNewsletter.reset();
        } catch (erro) {
            mensagemNewsletter.textContent = erro.message;
            mensagemNewsletter.style.color = '#b34b4b';
            console.error('Erro ao enviar newsletter:', erro);
        } finally {
            enviandoNewsletter = false;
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

/* ========================================
   VETERINÁRIOS DA CONSULTA

   Ao escolher "Atendimento veterinário" (Consulta
   veterinária), carrega GET /api/veterinarios e mostra os
   veterinários ativos com nome, especialidade e o valor da
   consulta de cada um. O preço exibido passa a ser o do
   veterinário escolhido — nunca zero; sem escolha, "a partir
   de" o menor valor entre os veterinários ativos, igual à
   tabela e ao painel. Sem veterinários cadastrados ou com a
   API fora, mostra o preço do serviço com aviso honesto, sem
   inventar veterinário e sem travar o agendamento.
   Veterinário: { id, nome, especialidade,
     valor_consulta_centavos, ativo, ordem }
======================================== */

const camposVeterinario = document.querySelector('#campos-veterinario');
const listaVeterinarios = document.querySelector('#lista-veterinarios');
const avisoVeterinario = document.querySelector('#aviso-veterinario');

let veterinariosApi = null; // null = ainda não carregou
let veterinariosApiErro = false;
let veterinariosCarregando = false;
let veterinarioSelecionadoId = null;
// Modalidade escolhida quando o veterinário atende das duas
// formas ('presencial' | 'teleconsulta'); null = ainda não escolheu.
let modalidadeConsultaSelecionada = null;

const camposModalidadeConsulta =
    document.querySelector('#campos-modalidade-consulta');

/* Modalidade do veterinário conforme o contrato da API:
   'presencial' | 'teleconsulta' | 'ambos'. Registro antigo,
   sem o campo, é tratado como presencial. */
function modalidadeVeterinario(veterinario) {
    const modalidade = veterinario && veterinario.modalidade;
    return ['presencial', 'teleconsulta', 'ambos'].includes(modalidade)
        ? modalidade : 'presencial';
}

function rotuloModalidadeVeterinario(veterinario) {
    const modalidade = modalidadeVeterinario(veterinario);
    if (modalidade === 'teleconsulta') return 'Teleconsulta';
    if (modalidade === 'ambos') return 'Presencial ou teleconsulta';
    return 'Presencial';
}

function rotuloModalidadeConsulta(modalidade) {
    return modalidade === 'teleconsulta' ? 'Teleconsulta' : 'Presencial';
}

/* Modalidade que vale para a consulta: a do veterinário de
   modalidade única, ou a que o cliente escolheu quando ele
   atende das duas formas (null enquanto não escolheu). */
function modalidadeConsultaEfetiva() {
    const veterinario = veterinarioSelecionadoAgendamento();
    if (!veterinario) return null;
    const modalidade = modalidadeVeterinario(veterinario);
    if (modalidade !== 'ambos') return modalidade;
    return modalidadeConsultaSelecionada;
}

const DIAS_VETERINARIO = {
    1: 'Segunda', 2: 'Terça', 3: 'Quarta',
    4: 'Quinta', 5: 'Sexta', 6: 'Sábado'
};
const DIAS_VETERINARIO_CURTO = {
    1: 'Seg', 2: 'Ter', 3: 'Qua', 4: 'Qui', 5: 'Sex', 6: 'Sáb'
};

/* Horários de início válidos de um dia (8 a 17), ordenados. */
function horasValidasVeterinario(horas) {
    if (!Array.isArray(horas)) return [];
    return [...new Set(horas.map(Number))]
        .filter(hora => Number.isInteger(hora) && hora >= 8 && hora <= 17)
        .sort((a, b) => a - b);
}

/* Grade do veterinário normalizada: { '1': [8, 9], ... }.
   Objeto vazio (ou ausente) = padrão seg–sáb, inícios 08h–17h. */
function gradeHorariosVeterinario(veterinario) {
    const horarios = (veterinario && veterinario.horarios) || {};
    const grade = {};
    Object.keys(DIAS_VETERINARIO).forEach(dia => {
        const horas = horasValidasVeterinario(horarios[dia]);
        if (horas.length) grade[dia] = horas;
    });
    return grade;
}

function formatarHoraVeterinario(hora) {
    return String(hora).padStart(2, '0') + 'h';
}

/* Resumo curto da grade, ex.: "Seg e Qua: inícios das 08h às
   11h · Sáb: 09h, 10h". Grade vazia mostra o padrão. */
function resumoHorariosVeterinario(veterinario) {
    const grade = gradeHorariosVeterinario(veterinario);
    const dias = Object.keys(grade);
    if (!dias.length) {
        return 'Segunda a sábado, inícios das 08h às 17h';
    }
    const porHorario = new Map();
    dias.forEach(dia => {
        const chave = grade[dia].join(',');
        if (!porHorario.has(chave)) porHorario.set(chave, []);
        porHorario.get(chave).push(dia);
    });
    return [...porHorario.entries()].map(([chave, diasDoGrupo]) => {
        const horas = chave.split(',').map(Number);
        const rotuloDias = diasDoGrupo.length === 6
            ? 'Segunda a sábado'
            : diasDoGrupo
                .map(dia => DIAS_VETERINARIO_CURTO[dia]).join(', ');
        const seguidas = horas.every((hora, indice) =>
            indice === 0 || hora === horas[indice - 1] + 1);
        const rotuloHoras = seguidas && horas.length > 2
            ? 'inícios das ' + formatarHoraVeterinario(horas[0]) +
              ' às ' + formatarHoraVeterinario(horas[horas.length - 1])
            : horas.map(formatarHoraVeterinario).join(', ');
        return rotuloDias + ': ' + rotuloHoras;
    }).join(' · ');
}

/* Modalidade da consulta sempre visível depois de escolher o
   veterinário: quem atende das duas formas pede a escolha
   Presencial/Teleconsulta; quem atende de uma forma só mostra
   essa forma marcada e a outra desabilitada (ex.: só presencial
   aparece como "Presencial", sem escolha falsa). */
function renderizarModalidadeConsulta() {
    if (!camposModalidadeConsulta) return;
    const veterinario = veterinarioSelecionadoAgendamento();
    camposModalidadeConsulta.hidden = !veterinario;
    if (!veterinario) return;
    const modalidade = modalidadeVeterinario(veterinario);
    const ambos = modalidade === 'ambos';
    const ajuda = camposModalidadeConsulta
        .querySelector('#ajuda-modalidade-consulta');
    if (ajuda) {
        ajuda.textContent = ambos
            ? 'Como você quer ser atendido?'
            : 'Atendimento ' +
              rotuloModalidadeConsulta(modalidade).toLowerCase() +
              ' com este veterinário.';
    }
    camposModalidadeConsulta
        .querySelectorAll('input[name="modalidade-consulta"]')
        .forEach(radio => {
            radio.disabled = !ambos && radio.value !== modalidade;
            radio.checked = ambos
                ? radio.value === modalidadeConsultaSelecionada
                : radio.value === modalidade;
            radio.closest('.modalidade-opcao')?.classList.toggle(
                'selecionado', radio.checked);
        });
}

if (camposModalidadeConsulta) {
    camposModalidadeConsulta.addEventListener('change', evento => {
        if (evento.target.name !== 'modalidade-consulta') return;
        modalidadeConsultaSelecionada = evento.target.value;
        if (avisoVeterinario) avisoVeterinario.textContent = '';
        renderizarModalidadeConsulta();
        atualizarCaixaPrecoConsulta();
    });
}

function ehConsultaVeterinaria(nome) {
    const normalizado = normalizarNomeServico(nome);
    return normalizado === 'atendimento veterinario' ||
        normalizado === 'consulta veterinaria';
}

/* Nome do veterinário para exibição: primeira letra maiúscula
   em cada parte, preposições minúsculas no meio e o título
   normalizado ("DRA MARIA", "dra.maria" e "Doutora Maria"
   viram "Dra. Maria"; "DR JOAO" vira "Dr. Joao"). Só
   exibição; o dado guardado no banco não muda. */
function nomeVeterinarioExibicao(nome) {
    const minusculas = ['de', 'da', 'do', 'das', 'dos', 'e'];
    const titulos = {
        dr: 'Dr.', dra: 'Dra.', doutor: 'Dr.', doutora: 'Dra.'
    };
    const partes = String(nome || '').trim()
        .replace(/^(dra?|doutora?)\.?\s*(?=[A-Za-zÀ-ÿ])/i, '$1 ')
        .split(/\s+/).filter(Boolean);
    return partes.map((parte, indice) => {
        const baixa = parte.toLocaleLowerCase('pt-BR');
        const semPonto = baixa.replace(/\.$/, '');
        if (indice === 0 && titulos[semPonto]) return titulos[semPonto];
        if (indice > 0 && minusculas.includes(baixa)) return baixa;
        return baixa.split('-').map(trecho => trecho
            ? trecho.charAt(0).toLocaleUpperCase('pt-BR') +
              trecho.slice(1)
            : trecho).join('-');
    }).join(' ');
}

/* Texto curto da API (ex.: especialidade) em caixa normal:
   "CLÍNICA GERAL" vira "Clínica geral"; texto já em caixa
   mista fica como veio. Só exibição. */
function textoCapitalizadoExibicao(texto) {
    const limpo = String(texto || '').trim().replace(/\s+/g, ' ');
    if (!limpo) return '';
    const temMinuscula = /[a-zà-ÿ]/.test(limpo);
    const temMaiuscula = /[A-ZÀ-Þ]/.test(limpo);
    if (temMinuscula && temMaiuscula) return limpo;
    const baixa = limpo.toLocaleLowerCase('pt-BR');
    return baixa.charAt(0).toLocaleUpperCase('pt-BR') + baixa.slice(1);
}

function veterinarioSelecionadoAgendamento() {
    if (!Array.isArray(veterinariosApi) ||
        veterinarioSelecionadoId === null) return null;
    return veterinariosApi.find(veterinario =>
        String(veterinario.id) === String(veterinarioSelecionadoId)) || null;
}

/* Valor da consulta do veterinário, ou null se não houver
   valor válido — zero nunca é exibido como preço. */
function textoValorConsultaVeterinario(veterinario) {
    const centavos = Number(
        veterinario && veterinario.valor_consulta_centavos);
    if (!Number.isFinite(centavos) || centavos <= 0) return null;
    return formatarPreco(centavos / 100);
}

/* Preço da consulta quando não há veterinário cadastrado (ou
   a lista não carregou): só o preço do serviço vindo da API.
   Com veterinários ativos, quem manda é o menor valor deles.
   Sem preço do serviço, nenhum valor é inventado. */
function textoPrecoConsultaSemVeterinario() {
    const servico = encontrarServicoApi(
        servicoAgendamento ? servicoAgendamento.value : '');
    if (servico) {
        const fixo = formatarPrecoServico(
            servico.preco_fixo_centavos, servico);
        if (fixo) return fixo;
        const texto = textoPrecoServico(servico, null);
        if (texto && texto !== 'A confirmar pela loja') return texto;
    }
    return 'A confirmar pela loja';
}

async function carregarVeterinariosAgendamento() {
    if (veterinariosCarregando) return;
    veterinariosCarregando = true;
    try {
        const resposta = await fetch(API_BASE_URL + '/api/veterinarios', {
            credentials: 'include'
        });
        const resultado = await resposta.json().catch(() => null);
        if (!resposta.ok) {
            throw new Error(
                (resultado && resultado.mensagem) ||
                'Erro ao carregar veterinários.');
        }
        const lista = (resultado && resultado.veterinarios) || [];
        veterinariosApi = lista
            .filter(veterinario => veterinario.ativo !== false)
            .sort((a, b) =>
                (Number(a.ordem) || 0) - (Number(b.ordem) || 0));
        veterinariosApiErro = false;
        if (veterinarioSelecionadoId !== null &&
            !veterinarioSelecionadoAgendamento()) {
            veterinarioSelecionadoId = null;
            modalidadeConsultaSelecionada = null;
        }
    } catch (erro) {
        console.error('Veterinários indisponíveis:', erro.message);
        veterinariosApi = [];
        veterinariosApiErro = true;
        veterinarioSelecionadoId = null;
        modalidadeConsultaSelecionada = null;
    } finally {
        veterinariosCarregando = false;
    }
    renderizarVeterinariosAgendamento();
    renderizarTabelaPrecos();
    if (typeof mostrarServicoUniverso === 'function' &&
            servicosUniverso[servicoSelecionadoUniverso]) {
        mostrarServicoUniverso(servicoSelecionadoUniverso);
    }
    // Os horários da consulta dependem do veterinário escolhido.
    if (servicoAgendamento &&
        ehConsultaVeterinaria(servicoAgendamento.value)) {
        atualizarDisponibilidadeAgendamento();
    }
}

/* Caixa de preço da consulta: valor do veterinário escolhido,
   "a partir de" o menor valor enquanto ninguém foi escolhido,
   ou o preço do serviço com aviso quando não há veterinários. */
function atualizarCaixaPrecoConsulta() {
    if (!caixaPrecoServico || !servicoAgendamento) return;
    caixaPrecoServico.hidden = false;
    caixaPrecoServico.replaceChildren();

    const servico = encontrarServicoApi(servicoAgendamento.value);
    const titulo = document.createElement('p');
    titulo.className = 'preco-servico-titulo';
    titulo.textContent = 'Preço da consulta' +
        (servico && servico.duracao_min
            ? ' · cerca de ' + servico.duracao_min + ' min' : '');
    caixaPrecoServico.appendChild(titulo);

    const aviso = texto => {
        const paragrafo = document.createElement('p');
        paragrafo.className = 'preco-servico-aviso';
        paragrafo.textContent = texto;
        caixaPrecoServico.appendChild(paragrafo);
    };
    const valorGrande = texto => {
        const valor = document.createElement('p');
        valor.className = 'preco-servico-valor';
        valor.textContent = texto;
        caixaPrecoServico.appendChild(valor);
    };

    if (veterinariosApi === null) {
        aviso('Carregando os veterinários da loja…');
        return;
    }

    if (veterinariosApi.length) {
        const escolhido = veterinarioSelecionadoAgendamento();
        if (escolhido) {
            const valor = textoValorConsultaVeterinario(escolhido);
            if (valor) valorGrande(valor);
            const resumo = document.createElement('p');
            resumo.className = 'preco-servico-resumo';
            const modalidade = modalidadeConsultaEfetiva();
            resumo.textContent = 'Consulta com ' +
                nomeVeterinarioExibicao(escolhido.nome) +
                (escolhido.especialidade
                    ? ' — ' + textoCapitalizadoExibicao(escolhido.especialidade) : '') +
                ' · ' + (modalidade
                    ? rotuloModalidadeConsulta(modalidade)
                    : 'escolha presencial ou teleconsulta abaixo') +
                ' · ' + resumoHorariosVeterinario(escolhido) +
                (valor ? '.' : ' · Valor a confirmar pela loja.');
            caixaPrecoServico.appendChild(resumo);
            return;
        }
        const valores = veterinariosApi
            .map(veterinario => Number(veterinario.valor_consulta_centavos))
            .filter(centavos => Number.isFinite(centavos) && centavos > 0);
        if (valores.length) {
            valorGrande('a partir de ' +
                formatarPreco(Math.min(...valores) / 100));
        }
        aviso('Escolha o veterinário logo abaixo para ver o ' +
            'valor exato da consulta dele.');
        return;
    }

    valorGrande(textoPrecoConsultaSemVeterinario());
    aviso(veterinariosApiErro
        ? 'Não foi possível carregar os veterinários agora. Você pode ' +
          'continuar o agendamento: a loja confirma quem vai atender ' +
          'e o valor final da consulta.'
        : 'Ainda não há veterinários cadastrados para escolha aqui. ' +
          'Você pode continuar o agendamento: a loja confirma quem ' +
          'vai atender e o valor final da consulta.');
}

function renderizarVeterinariosAgendamento() {
    if (!camposVeterinario || !listaVeterinarios) return;
    const consulta = servicoAgendamento &&
        ehConsultaVeterinaria(servicoAgendamento.value);
    camposVeterinario.hidden = !consulta;
    if (!consulta) return;

    if (veterinariosApi === null && !veterinariosCarregando) {
        carregarVeterinariosAgendamento();
    }

    listaVeterinarios.replaceChildren();
    if (avisoVeterinario) avisoVeterinario.textContent = '';

    if (veterinariosApi === null) {
        const estado = document.createElement('p');
        estado.className = 'estado-veterinarios';
        estado.textContent = 'Carregando veterinários…';
        listaVeterinarios.appendChild(estado);
    } else if (veterinariosApiErro) {
        const estado = document.createElement('p');
        estado.className = 'estado-veterinarios';
        estado.textContent = 'Não foi possível carregar os veterinários agora.';
        const tentar = document.createElement('button');
        tentar.type = 'button';
        tentar.className = 'botao-tentar-veterinarios';
        tentar.textContent = 'Tentar de novo';
        tentar.addEventListener('click', () => {
            veterinariosApi = null;
            veterinariosApiErro = false;
            renderizarVeterinariosAgendamento();
        });
        listaVeterinarios.append(estado, tentar);
    } else if (!veterinariosApi.length) {
        const estado = document.createElement('p');
        estado.className = 'estado-veterinarios';
        estado.textContent =
            'Nenhum veterinário cadastrado para escolha no momento. ' +
            'A loja confirma quem vai atender seu pet.';
        listaVeterinarios.appendChild(estado);
    } else {
        veterinariosApi.forEach(veterinario => {
            const selecionado = veterinarioSelecionadoId !== null &&
                String(veterinario.id) ===
                    String(veterinarioSelecionadoId);
            const opcao = document.createElement('label');
            opcao.className = 'veterinario-opcao' +
                (selecionado ? ' selecionado' : '');

            const radio = document.createElement('input');
            radio.type = 'radio';
            radio.name = 'veterinario-agendamento';
            radio.value = String(veterinario.id);
            radio.checked = selecionado;
            radio.addEventListener('change', () => {
                veterinarioSelecionadoId = veterinario.id;
                // Trocar de veterinário zera a modalidade: quem
                // atende das duas formas pede escolha de novo.
                modalidadeConsultaSelecionada = null;
                listaVeterinarios
                    .querySelectorAll('.veterinario-opcao')
                    .forEach(item => item.classList.toggle(
                        'selecionado',
                        item.querySelector('input').checked));
                if (avisoVeterinario) avisoVeterinario.textContent = '';
                renderizarModalidadeConsulta();
                atualizarCaixaPrecoConsulta();
                // Horários livres são os daquele veterinário.
                atualizarDisponibilidadeAgendamento();
            });

            const icone = document.createElement('span');
            icone.className = 'veterinario-icone';
            icone.setAttribute('aria-hidden', 'true');
            /* Ilustração de pessoa (cabeça e ombros): não é um
               botão de adicionar, então nada de sinal de "+". */
            icone.innerHTML = '<svg class="icone-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><circle cx="12" cy="8" r="3.6"/><path d="M5 20c1.2-3.4 3.8-5 7-5s5.8 1.6 7 5"/></svg>';

            const dados = document.createElement('span');
            dados.className = 'veterinario-dados';
            const nome = document.createElement('strong');
            nome.textContent = nomeVeterinarioExibicao(veterinario.nome) ||
                'Veterinário';
            dados.appendChild(nome);
            if (veterinario.especialidade) {
                const especialidade = document.createElement('small');
                especialidade.textContent =
                    textoCapitalizadoExibicao(veterinario.especialidade);
                dados.appendChild(especialidade);
            }
            const modalidade = document.createElement('small');
            modalidade.className = 'veterinario-modalidade';
            modalidade.textContent =
                rotuloModalidadeVeterinario(veterinario);
            dados.appendChild(modalidade);
            const horarios = document.createElement('small');
            horarios.className = 'veterinario-horarios';
            horarios.textContent = resumoHorariosVeterinario(veterinario);
            dados.appendChild(horarios);

            const preco = document.createElement('span');
            preco.className = 'veterinario-preco';
            const valor = textoValorConsultaVeterinario(veterinario);
            const valorTexto = document.createElement('strong');
            valorTexto.textContent = valor || 'Valor a confirmar';
            const rotulo = document.createElement('small');
            rotulo.textContent = valor ? 'a consulta' : 'pela loja';
            preco.append(valorTexto, document.createTextNode(' '), rotulo);

            opcao.append(radio, icone, dados, preco);
            listaVeterinarios.appendChild(opcao);
        });
        if (avisoVeterinario && !veterinarioSelecionadoAgendamento()) {
            avisoVeterinario.textContent =
                'Escolha o veterinário que vai atender seu pet.';
        }
    }

    renderizarModalidadeConsulta();
    atualizarCaixaPrecoConsulta();
}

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
    if (ehConsultaVeterinaria(nome)) {
        const escolhido = veterinarioSelecionadoAgendamento();
        if (escolhido) {
            return textoValorConsultaVeterinario(escolhido) ||
                'A confirmar pela loja';
        }
        const menorVet = menorValorVeterinarioCentavos();
        if (menorVet) {
            return 'a partir de ' + formatarPreco(menorVet / 100);
        }
        return textoPrecoConsultaSemVeterinario();
    }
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
        if (camposVeterinario) camposVeterinario.hidden = true;
        return;
    }

    // Consulta: o preço é o do veterinário escolhido.
    if (ehConsultaVeterinaria(nome)) {
        renderizarVeterinariosAgendamento();
        return;
    }
    if (camposVeterinario) camposVeterinario.hidden = true;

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
    if (servicosApiErro) {
        aviso('Não foi possível carregar o preço agora. ' +
            'O valor será confirmado pela loja — você pode continuar o agendamento normalmente.');
        return;
    }
    if (!servico) {
        /* Sem preço cadastrado não é erro de carregamento:
           Hospedagem, por exemplo, é combinada direto com a
           loja, com diária e disponibilidade confirmadas por
           ela — e é isso que a tela diz. */
        aviso(nome === 'Hospedagem'
            ? 'A hospedagem é combinada direto com a loja: o ' +
              'valor da diária e a disponibilidade são ' +
              'confirmados com você no WhatsApp, conforme o ' +
              'porte do pet e o período.'
            : 'Este serviço ainda não tem preço cadastrado aqui. ' +
              'A loja confirma o valor com você — pode continuar ' +
              'o agendamento normalmente.');
        return;
    }
    /* Vacinação não tem escolha de profissional neste fluxo:
       dizer isso em vez de deixar a dúvida. */
    const avisoVacinacao = () => {
        if (normalizarNomeServico(nome) === 'vacinacao') {
            aviso('Sem escolha de profissional nesta etapa: a ' +
                'loja confirma quem vai aplicar a vacina no ' +
                'atendimento.');
        }
    };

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
        avisoVacinacao();
        return;
    }

    // Sem preço válido (null ou zero gravado): nada de R$ 0,00.
    if (!fixo && !servicoTemPrecoPorPorte(servico)) {
        aviso(nome === 'Hospedagem'
            ? 'O valor da diária será confirmado pela loja, ' +
              'conforme o porte do pet e o período — você pode ' +
              'continuar e combinar pelo WhatsApp.'
            : 'O valor deste serviço será confirmado pela loja — ' +
              'você pode continuar o agendamento normalmente.');
        avisoVacinacao();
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
        item.append(rotulo, document.createTextNode(' '), preco);
        lista.appendChild(item);
    });
    caixaPrecoServico.appendChild(lista);

    if (fixo) aviso('Preço fixo: ' + fixo);

    if (porte && Number(servico[CAMPOS_PRECO_PORTE[porte]]) > 0) {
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
    avisoVacinacao();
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

/* Hoje no fuso da loja (Salvador), em AAAA-MM-DD: é o mínimo
   do campo de data para todos os serviços — veterinário,
   hospedagem e os demais seguem o mesmo padrão. */
function hojeAgendamento() {
    try {
        return new Intl.DateTimeFormat('en-CA', {
            timeZone: 'America/Bahia',
            year: 'numeric', month: '2-digit', day: '2-digit'
        }).format(new Date());
    } catch (erro) {
        const agora = new Date();
        return agora.getFullYear() + '-' +
            String(agora.getMonth() + 1).padStart(2, '0') + '-' +
            String(agora.getDate()).padStart(2, '0');
    }
}

if (campoDataAgendamento) {
    campoDataAgendamento.min = hojeAgendamento();
}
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

/* Nome gravado no agendamento: canônico dos fixos ou o próprio
   nome do serviço novo cadastrado na Central. Hospedagem e Táxi
   pet são combinação direta, sem agenda: devolve null. */
function nomeCanonicoAgendamento(valor) {
    if (!valor || valor === 'Hospedagem' || valor === 'Táxi pet') {
        return null;
    }
    return SERVICO_CANONICO_AGENDAMENTO[valor] || valor;
}

const HORARIOS_AGENDAMENTO = [
    '08:00', '09:00', '10:00', '11:00', '12:00',
    '13:00', '14:00', '15:00', '16:00', '17:00'
];

let consultaDisponibilidadeAtual = 0;

/* opcoes.placeholder troca o texto da opção vazia (ex.:
   "Consultando horários…" enquanto a API responde, nunca
   junto de "Nenhum horário"); opcoes.desabilitado trava o
   seletor durante a consulta. */
function preencherHorariosAgendamento(horarios, aviso, opcoes = {}) {
    if (!campoHorarioAgendamento) return;
    const selecionado = campoHorarioAgendamento.value;
    campoHorarioAgendamento.replaceChildren();
    campoHorarioAgendamento.disabled = Boolean(opcoes.desabilitado);

    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = opcoes.placeholder ||
        (horarios.length ? 'Selecione' : 'Nenhum horário neste dia');
    campoHorarioAgendamento.appendChild(placeholder);

    horarios.forEach(item => {
        const opcao = document.createElement('option');
        opcao.value = item.horario;
        opcao.textContent = item.ocupado
            ? item.horario + ' — Ocupado'
            : item.horario;
        opcao.disabled = Boolean(item.ocupado);
        if (item.ocupado) opcao.className = 'horario-ocupado';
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

    const servico = nomeCanonicoAgendamento(servicoAgendamento.value);
    const data = campoDataAgendamento.value;
    const consulta = ++consultaDisponibilidadeAtual;

    if (!servico) {
        /* Hospedagem/Táxi pet não têm agenda de horário e, sem
           serviço escolhido, ainda não há grade: nada de listar
           horários como se estivessem livres. */
        preencherHorariosAgendamento(
            [],
            servicoAgendamento.value
                ? 'Este serviço é combinado direto com a loja pelo ' +
                  'WhatsApp; data e horário são combinados por lá.'
                : 'Escolha o serviço e a data para ver os horários livres.',
            {
                placeholder: servicoAgendamento.value
                    ? 'A combinar com a loja' : 'Escolha o serviço',
                desabilitado: true
            }
        );
        return;
    }

    if (!data) {
        preencherHorariosAgendamento(
            [], 'Escolha a data para ver os horários livres.',
            { placeholder: 'Escolha a data' });
        return;
    }

    if (data < hojeAgendamento()) {
        preencherHorariosAgendamento(
            [], 'Esta data já passou. Escolha uma data a partir de hoje.',
            { placeholder: 'Data já passou', desabilitado: true });
        return;
    }

    // Consulta: os horários são os do veterinário escolhido.
    const consultaVeterinaria =
        ehConsultaVeterinaria(servicoAgendamento.value);
    const veterinarioConsulta = consultaVeterinaria
        ? veterinarioSelecionadoAgendamento() : null;
    if (consultaVeterinaria && Array.isArray(veterinariosApi) &&
        veterinariosApi.length && !veterinarioConsulta) {
        preencherHorariosAgendamento([],
            'Escolha o veterinário acima para ver os horários dele.',
            { placeholder: 'Escolha o veterinário' });
        return;
    }

    preencherHorariosAgendamento(
        [], 'Consultando os horários deste dia…',
        { placeholder: 'Consultando horários…', desabilitado: true });

    try {
        const resposta = await fetch(
            API_BASE_URL + '/api/agendamentos/disponibilidade' +
            '?servico=' + encodeURIComponent(servico) +
            '&data=' + encodeURIComponent(data) +
            (veterinarioConsulta
                ? '&veterinario_id=' +
                  encodeURIComponent(veterinarioConsulta.id)
                : '')
        );

        if (!resposta.ok) throw new Error('disponibilidade');
        const corpo = await resposta.json();
        if (consulta !== consultaDisponibilidadeAtual) return;

        /* Horários da API normalizados: aceita { horario,
           ocupado } ou texto solto, descarta repetidos/inválidos
           e só trata como ocupado o que veio marcado como tal. */
        const vistos = new Set();
        const horarios = (Array.isArray(corpo.horarios)
            ? corpo.horarios : [])
            .map(item => {
                const horario = typeof item === 'string'
                    ? item : item && item.horario;
                const ocupado = Boolean(item && typeof item === 'object' &&
                    (item.ocupado === true || item.ocupado === 1 ||
                     item.ocupado === 'true'));
                return { horario, ocupado };
            })
            .filter(item => /^\d{2}:\d{2}$/.test(item.horario || '') &&
                !vistos.has(item.horario) && vistos.add(item.horario))
            .sort((a, b) => a.horario.localeCompare(b.horario));
        preencherHorariosAgendamento(
            horarios,
            corpo.aviso ||
                (!horarios.length
                    ? 'Nenhum horário neste dia para este serviço. Escolha outra data.'
                    : horarios.some(item => !item.ocupado)
                        ? 'Horários marcados como ocupado já têm outro pet neste serviço.'
                        : 'Todos os horários deste dia estão ocupados para este serviço.')
        );
    } catch (erro) {
        if (consulta !== consultaDisponibilidadeAtual) return;
        // Sem resposta da API, a consulta mostra só os inícios
        // da grade daquele veterinário naquele dia da semana —
        // sem inventar horário fora da grade dele.
        let horariosReserva = HORARIOS_AGENDAMENTO;
        if (veterinarioConsulta) {
            const grade = gradeHorariosVeterinario(veterinarioConsulta);
            const diaSemana = new Date(data + 'T12:00:00Z').getUTCDay();
            const horas = Object.keys(grade).length
                ? (grade[diaSemana] || [])
                : (diaSemana >= 1 && diaSemana <= 6
                    ? [8, 9, 10, 11, 12, 13, 14, 15, 16, 17] : []);
            horariosReserva = horas.map(hora =>
                String(hora).padStart(2, '0') + ':00');
        }
        preencherHorariosAgendamento(
            horariosReserva.map(horario => ({ horario, ocupado: false })),
            horariosReserva.length
                ? 'Não foi possível consultar os horários agora. ' +
                  'Escolha um horário e a loja confirma se ele está livre.'
                : 'Este veterinário não atende neste dia. ' +
                  'Escolha outra data ou outro veterinário.'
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
   TÁXI PET — MAPA E SUGESTÕES DE ENDEREÇO

   Sugestões enquanto digita via Photon (OpenStreetMap),
   serviço feito para autocompletar e sem chave. O Nominatim
   fica como reserva: ele bloqueia uso como autocompletar
   (responde 403), que era o motivo de as sugestões não
   aparecerem. Rota pelas ruas via OSRM público e mapa
   Leaflet/OpenStreetMap. Sem reserva falsa: o percurso é
   estimado e a combinação final é pelo WhatsApp.
======================================== */

// Guarda a instância do mapa para reutilizá-la.
let mapaTaxi = null;

// Guarda marcadores e a rota desenhada.
let marcadoresTaxi = [];

// Valores comerciais do Táxi Pet.
const TAXA_INICIAL_TAXI = 7;
const VALOR_POR_KM_TAXI = 3;
const VALOR_MINIMO_TAXI = 15;

// Centro e área de Salvador para priorizar endereços da cidade.
const CENTRO_SALVADOR_TAXI = { lat: -12.973, lon: -38.5014 };
const BBOX_SALVADOR_TAXI = '-38.65,-13.05,-38.30,-12.80';
const VIEWBOX_TAXI = '-38.65,-12.80,-38.30,-13.05';

// Temporizadores e buscas em andamento, um por campo.
const temporizadoresTaxi = new WeakMap();
const buscasTaxi = new WeakMap();

function mostrarStatusSugestoesTaxi(lista, texto) {
    lista.innerHTML = '';
    const mensagem = document.createElement('div');
    mensagem.className = 'sugestao-taxi-status';
    mensagem.textContent = texto;
    lista.appendChild(mensagem);
    lista.hidden = false;
}

/* Monta o texto legível de um resultado do Photon. */
function textoEnderecoPhoton(propriedades) {
    const partes = [];
    const rua = propriedades.street || propriedades.name;
    if (rua) {
        partes.push(
            propriedades.housenumber
                ? `${rua}, ${propriedades.housenumber}`
                : rua
        );
    }
    if (propriedades.name && propriedades.street &&
        propriedades.name !== propriedades.street) {
        partes.unshift(propriedades.name);
    }
    [propriedades.district, propriedades.city,
     propriedades.state, propriedades.postcode]
        .forEach(parte => {
            if (parte && !partes.includes(parte)) partes.push(parte);
        });
    return partes.join(', ');
}

/* Busca principal: Photon, feito para autocompletar. */
async function buscarNoPhotonTaxi(texto, sinal) {
    const parametros = new URLSearchParams({
        q: texto,
        limit: '6',
        lat: String(CENTRO_SALVADOR_TAXI.lat),
        lon: String(CENTRO_SALVADOR_TAXI.lon),
        bbox: BBOX_SALVADOR_TAXI
    });
    const resposta = await fetch(
        'https://photon.komoot.io/api/?' + parametros,
        { signal: sinal }
    );
    if (!resposta.ok) throw new Error('Photon indisponível.');
    const dados = await resposta.json();
    const vistos = new Set();
    return (dados.features || [])
        .map(item => ({
            texto: textoEnderecoPhoton(item.properties || {}),
            coordenadas: item.geometry &&
                item.geometry.coordinates
        }))
        .filter(item => {
            if (!item.texto || !item.coordenadas ||
                vistos.has(item.texto)) return false;
            vistos.add(item.texto);
            return true;
        });
}

/* Reserva: Nominatim, caso o Photon falhe. */
async function buscarNoNominatimTaxi(texto, sinal) {
    const parametros = new URLSearchParams({
        format: 'jsonv2',
        limit: '6',
        countrycodes: 'br',
        'accept-language': 'pt-BR',
        viewbox: VIEWBOX_TAXI,
        q: texto
    });
    const resposta = await fetch(
        'https://nominatim.openstreetmap.org/search?' + parametros,
        { signal: sinal }
    );
    if (!resposta.ok) throw new Error('Nominatim indisponível.');
    const dados = await resposta.json();
    if (!Array.isArray(dados)) throw new Error('Resposta inválida.');
    return dados.map(endereco => ({
        texto: endereco.display_name,
        coordenadas: [Number(endereco.lon), Number(endereco.lat)]
    }));
}

async function buscarSugestoesTaxi(campo, lista, texto) {
    // Cancela a busca anterior deste campo: só vale a última.
    const anterior = buscasTaxi.get(campo);
    if (anterior) anterior.abort();
    const controle = new AbortController();
    buscasTaxi.set(campo, controle);

    try {
        let sugestoes;
        try {
            sugestoes = await buscarNoPhotonTaxi(
                texto, controle.signal);
        } catch (erroPhoton) {
            if (erroPhoton.name === 'AbortError') return;
            sugestoes = await buscarNoNominatimTaxi(
                texto, controle.signal);
        }

        // Ignora resultado de texto que já mudou.
        if (campo.value.trim() !== texto) return;

        if (!sugestoes.length) {
            mostrarStatusSugestoesTaxi(
                lista,
                'Nenhum endereço encontrado. Confira a escrita ' +
                'ou digite o bairro.'
            );
            return;
        }

        lista.innerHTML = '';
        sugestoes.forEach(sugestao => {
            const opcao = document.createElement('button');
            opcao.type = 'button';
            opcao.className = 'sugestao-taxi-opcao';
            opcao.setAttribute('role', 'option');
            opcao.textContent = sugestao.texto;
            opcao.addEventListener('click', () => {
                selecionarEnderecoTaxi(campo, lista, sugestao);
            });
            lista.appendChild(opcao);
        });
        lista.hidden = false;

    } catch (erro) {
        if (erro.name === 'AbortError') return;
        console.error('Erro ao buscar endereços:', erro);
        if (campo.value.trim() !== texto) return;
        mostrarStatusSugestoesTaxi(
            lista,
            'Não foi possível buscar endereços agora. ' +
            'Confira sua conexão e tente de novo.'
        );
    }
}

/* Ao escolher uma sugestão: preenche, marca e, se os dois
   endereços já estiverem definidos, calcula a rota sozinho. */
function selecionarEnderecoTaxi(campo, lista, sugestao) {
    campo.value = sugestao.texto;
    campo.dataset.coordenadas = JSON.stringify(sugestao.coordenadas);
    lista.hidden = true;
    lista.innerHTML = '';

    if (origemTaxi.dataset.coordenadas &&
        destinoTaxi.dataset.coordenadas) {
        calcularPercursoTaxi();
    } else {
        // Mostra o ponto escolhido no mapa enquanto falta o outro.
        mostrarPontoTaxi(
            sugestao.coordenadas,
            campo === origemTaxi ? 'Origem' : 'Destino'
        );
        const outro = campo === origemTaxi ? destinoTaxi : origemTaxi;
        if (!outro.value.trim()) outro.focus();
    }
}

/* Liga a digitação de um campo à lista de sugestões dele,
   reaproveitando a lista que já existe no HTML. */
function prepararCampoEnderecoTaxi(campo, lista) {
    lista.hidden = true;

    campo.addEventListener('input', () => {
        // Digitar de novo invalida a seleção anterior.
        delete campo.dataset.coordenadas;
        clearTimeout(temporizadoresTaxi.get(campo));

        const texto = campo.value.trim();
        if (texto.length < 3) {
            lista.hidden = true;
            lista.innerHTML = '';
            return;
        }

        mostrarStatusSugestoesTaxi(lista, 'Buscando endereços...');

        const temporizador = setTimeout(() => {
            buscarSugestoesTaxi(campo, lista, texto);
        }, 300);
        temporizadoresTaxi.set(campo, temporizador);
    });

    campo.addEventListener('keydown', evento => {
        if (evento.key === 'Escape') {
            lista.hidden = true;
        }
        if (evento.key === 'ArrowDown') {
            const primeira =
                lista.querySelector('.sugestao-taxi-opcao');
            if (primeira) {
                evento.preventDefault();
                primeira.focus();
            }
        }
    });

    // Fecha a lista ao sair do campo, sem impedir o clique nela.
    campo.addEventListener('blur', () => {
        setTimeout(() => { lista.hidden = true; }, 180);
    });
    lista.addEventListener('keydown', evento => {
        if (evento.key === 'Escape') {
            lista.hidden = true;
            campo.focus();
        }
    });
}

prepararCampoEnderecoTaxi(
    origemTaxi,
    document.querySelector('#sugestoes-origem-taxi')
);
prepararCampoEnderecoTaxi(
    destinoTaxi,
    document.querySelector('#sugestoes-destino-taxi')
);

/* Coordenadas do campo: as da sugestão escolhida ou, se o
   cliente só digitou, a primeira sugestão da busca. */
async function obterCoordenadasTaxi(campo) {
    if (campo.dataset.coordenadas) {
        return JSON.parse(campo.dataset.coordenadas);
    }
    const texto = campo.value.trim();
    if (!texto) throw new Error('Informe a origem e o destino.');
    let sugestoes;
    try {
        sugestoes = await buscarNoPhotonTaxi(texto);
    } catch (erro) {
        sugestoes = await buscarNoNominatimTaxi(texto);
    }
    if (!sugestoes.length) {
        throw new Error(
            'Não encontramos esse endereço. Escolha uma das ' +
            'sugestões que aparecem ao digitar.'
        );
    }
    campo.dataset.coordenadas =
        JSON.stringify(sugestoes[0].coordenadas);
    return sugestoes[0].coordenadas;
}

/* Consulta o percurso real pelas ruas. */
async function consultarRotaTaxi(origem, destino) {
    const coordenadas =
        `${origem[0]},${origem[1]};${destino[0]},${destino[1]}`;
    const url =
        'https://router.project-osrm.org/route/v1/driving/' +
        coordenadas + '?overview=full&geometries=geojson';
    const resposta = await fetch(url);
    const dados = await resposta.json();
    if (!resposta.ok || dados.code !== 'Ok' ||
        !dados.routes || !dados.routes.length) {
        throw new Error('Não foi possível calcular o percurso.');
    }
    return dados.routes[0];
}

/* Inicializa o mapa ou reutiliza o que existe. */
function prepararMapaTaxi() {
    if (typeof L === 'undefined') {
        throw new Error('Não foi possível carregar o mapa.');
    }
    resultadoTaxi.hidden = false;
    if (!mapaTaxi) {
        mapaTaxi = L.map('mapa-taxi').setView(
            [CENTRO_SALVADOR_TAXI.lat, CENTRO_SALVADOR_TAXI.lon], 11);
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
            maxZoom: 19,
            attribution:
                '&copy; <a href="https://www.openstreetmap.org/copyright">' +
                'OpenStreetMap</a>'
        }).addTo(mapaTaxi);
    }
    setTimeout(() => mapaTaxi.invalidateSize(), 60);
    return mapaTaxi;
}

function limparMapaTaxi() {
    marcadoresTaxi.forEach(camada => camada.remove());
    marcadoresTaxi = [];
}

function marcadorTaxi(coordenadas, rotulo, cor) {
    /* Ponto grande, com contorno e rótulo permanente
       ("Origem"/"Destino") visível sem precisar tocar. */
    const marcador = L.circleMarker([coordenadas[1], coordenadas[0]], {
        radius: 11, color: '#ffffff', weight: 3,
        fillColor: cor, fillOpacity: 1
    }).bindPopup(rotulo);
    if (typeof marcador.bindTooltip === 'function') {
        marcador.bindTooltip(rotulo, {
            permanent: true, direction: 'top',
            offset: [0, -12], className: 'rotulo-marcador-taxi'
        });
    }
    return marcador;
}

/* Mostra um ponto escolhido antes de a rota existir. */
function mostrarPontoTaxi(coordenadas, rotulo) {
    try {
        const mapa = prepararMapaTaxi();
        limparMapaTaxi();
        const marcador = marcadorTaxi(
            coordenadas, rotulo,
            rotulo === 'Origem' ? '#465f4e' : '#b77d5b'
        ).addTo(mapa);
        marcadoresTaxi.push(marcador);
        mapa.setView([coordenadas[1], coordenadas[0]], 14);
        distanciaTaxi.textContent =
            'Agora informe o outro endereço para ver a rota e o valor.';
        valorTaxi.textContent = '';
    } catch (erro) {
        console.error('Erro ao mostrar o ponto no mapa:', erro);
    }
}

/* Desenha a rota destacada, com origem e destino. */
function desenharRotasTaxi(rotas, origem, destino) {
    const mapa = prepararMapaTaxi();
    limparMapaTaxi();
    const limites = L.latLngBounds([]);

    rotas.forEach((rota, indice) => {
        const pontos = rota.geometry.coordinates.map(
            coordenada => [coordenada[1], coordenada[0]]);
        // Contorno claro por baixo e linha forte por cima:
        // a rota fica destacada sobre as ruas do mapa.
        marcadoresTaxi.push(
            L.polyline(pontos, {
                color: '#ffffff', weight: 11, opacity: 0.9
            }).addTo(mapa)
        );
        marcadoresTaxi.push(
            L.polyline(pontos, {
                color: indice === 0 ? '#465f4e' : '#b77d5b',
                weight: 6, opacity: 1,
                dashArray: indice === 0 ? null : '2 7'
            }).addTo(mapa)
        );
        pontos.forEach(ponto => limites.extend(ponto));
    });

    marcadoresTaxi.push(
        marcadorTaxi(origem, 'Origem', '#465f4e').addTo(mapa));
    marcadoresTaxi.push(
        marcadorTaxi(destino, 'Destino', '#b77d5b').addTo(mapa));

    mapa.fitBounds(limites, { padding: [40, 40], maxZoom: 15 });
    setTimeout(() => mapa.invalidateSize(), 300);
}

function calcularValorTaxi(distanciaKm) {
    return Math.max(
        VALOR_MINIMO_TAXI,
        TAXA_INICIAL_TAXI + VALOR_POR_KM_TAXI * distanciaKm
    );
}

/* Ida e volta é o dobro do trajeto de ida — distância total
   de 2 × a ida, e o valor sai da mesma tabela sobre essa
   distância total (antes a volta era uma segunda rota do
   OSRM, que podia voltar mais curta e a conta não fechava
   com o dobro do trajeto exibido). */
function calcularPercursoTaxiValores(distanciaIdaKm, idaEVolta) {
    const idaKm = Math.max(0, Number(distanciaIdaKm) || 0);
    const distanciaTotalKm = idaEVolta ? idaKm * 2 : idaKm;
    return {
        distanciaIdaKm: idaKm,
        distanciaTotalKm,
        valor: calcularValorTaxi(distanciaTotalKm)
    };
}

function formatarKmTaxi(km) {
    return km.toFixed(2).replace('.', ',') + ' km';
}

/* Calcula rota, distância e valor, e mostra tudo no mapa. */
async function calcularPercursoTaxi() {
    try {
        if (!origemTaxi.value.trim() || !destinoTaxi.value.trim()) {
            throw new Error('Informe a origem e o destino.');
        }

        resultadoTaxi.hidden = false;
        botaoCalcularTaxi.disabled = true;
        botaoCalcularTaxi.textContent = 'Calculando percurso...';
        distanciaTaxi.textContent = 'Calculando distância...';
        valorTaxi.textContent = '';

        const coordenadasOrigem =
            await obterCoordenadasTaxi(origemTaxi);
        const coordenadasDestino =
            await obterCoordenadasTaxi(destinoTaxi);

        const rotaIda = await consultarRotaTaxi(
            coordenadasOrigem, coordenadasDestino);
        const idaEVolta = tipoPercursoTaxi.value === 'ida_volta';
        const rotasParaDesenhar = [rotaIda];

        if (idaEVolta) {
            /* Volta desenhada sobre o mesmo trajeto, tracejada
               e no sentido contrário. */
            rotasParaDesenhar.push({
                ...rotaIda,
                geometry: {
                    ...rotaIda.geometry,
                    coordinates: [...rotaIda.geometry.coordinates]
                        .reverse()
                }
            });
        }

        const calculo = calcularPercursoTaxiValores(
            rotaIda.distance / 1000, idaEVolta);

        desenharRotasTaxi(
            rotasParaDesenhar, coordenadasOrigem, coordenadasDestino);

        distanciaTaxi.textContent = idaEVolta
            ? 'Distância total: ' +
              formatarKmTaxi(calculo.distanciaTotalKm) +
              ' (ida e volta: 2 × ' +
              formatarKmTaxi(calculo.distanciaIdaKm) + ' por trajeto)'
            : 'Distância total: ' +
              formatarKmTaxi(calculo.distanciaTotalKm);
        valorTaxi.textContent =
            'Valor estimado do percurso: ' +
            formatarPreco(calculo.valor) +
            (idaEVolta ? ' (ida e volta)' : '');

        resultadoTaxi.scrollIntoView({
            behavior: 'smooth', block: 'nearest'
        });

    } catch (erro) {
        console.error('Erro no cálculo do Táxi Pet:', erro);
        resultadoTaxi.hidden = false;
        distanciaTaxi.textContent =
            'Não foi possível calcular o percurso.';
        valorTaxi.textContent = erro.message;
    } finally {
        botaoCalcularTaxi.disabled = false;
        botaoCalcularTaxi.textContent = 'Calcular percurso e valor';
    }
}

botaoCalcularTaxi.addEventListener('click', calcularPercursoTaxi);
tipoPercursoTaxi.addEventListener('change', () => {
    if (origemTaxi.dataset.coordenadas &&
        destinoTaxi.dataset.coordenadas) {
        calcularPercursoTaxi();
    }
});


/* ========================================
   FOTO E MODELOS DE AVATAR DO PET

   Sem foto, o cliente escolhe um modelo ilustrado pela raça
   (SVG próprio, no estilo da loja, sem imagem externa).
   Foto real tem prioridade na exibição; sem foto nem modelo,
   aparece a patinha. A foto é redimensionada/comprimida no
   navegador (lado maior ~512px, JPEG) antes de enviar.
======================================== */

const MODELOS_PET = [
    // Cachorros: [id, raça, fundo, pelo, orelha]
    ['cao-srd', 'SRD', '#e8dcc3', '#b77d5b', 'caida'],
    ['cao-poodle', 'Poodle', '#e3e8dd', '#f2ede2', 'longa'],
    ['cao-shih-tzu', 'Shih Tzu', '#efe3d3', '#d9b98c', 'longa'],
    ['cao-lhasa-apso', 'Lhasa Apso', '#e8dcc3', '#c8a165', 'longa'],
    ['cao-yorkshire', 'Yorkshire', '#dfe6ea', '#8a6a4a', 'pontuda'],
    ['cao-maltes', 'Maltês', '#eef0e6', '#faf7ef', 'longa'],
    ['cao-spitz-alemao', 'Spitz Alemão', '#f3e2c7', '#e0a458', 'pontuda'],
    ['cao-pinscher', 'Pinscher', '#e3d5c8', '#6b4a35', 'pontuda'],
    ['cao-dachshund', 'Dachshund', '#e8dcc3', '#9a5b33', 'longa'],
    ['cao-pug', 'Pug', '#efe6d8', '#d8bd93', 'curta'],
    ['cao-bulldog-frances', 'Bulldog Francês', '#dfe6ea', '#a89a8c', 'pontuda'],
    ['cao-golden-retriever', 'Golden Retriever', '#f3e2c7', '#dca95c', 'caida'],
    ['cao-labrador', 'Labrador', '#e3e8dd', '#5d4a36', 'caida'],
    ['cao-border-collie', 'Border Collie', '#dfe6ea', '#3c3a38', 'pontuda'],
    ['cao-husky', 'Husky', '#dde7ee', '#7d8b96', 'pontuda'],
    ['cao-pastor-alemao', 'Pastor Alemão', '#e8dcc3', '#8a5f38', 'pontuda'],
    // Gatos
    ['gato-srd', 'SRD', '#e8dcc3', '#c98d54', 'pontuda'],
    ['gato-siames', 'Siamês', '#efe6d8', '#e6d7bd', 'pontuda'],
    ['gato-persa', 'Persa', '#eef0e6', '#e8e2d4', 'curta'],
    ['gato-maine-coon', 'Maine Coon', '#e3d5c8', '#8a6a4a', 'pontuda'],
    ['gato-angora', 'Angorá', '#eef0e6', '#faf7ef', 'pontuda'],
    ['gato-british-shorthair', 'British Shorthair', '#dde7ee', '#8d99a6', 'curta'],
    ['gato-ragdoll', 'Ragdoll', '#efe3d3', '#d9c6a8', 'curta'],
    ['gato-bengal', 'Bengal', '#f3e2c7', '#c98d54', 'pontuda']
].map(([id, raca, fundo, pelo, orelha]) => ({
    id,
    raca,
    especie: id.startsWith('gato-') ? 'Gato' : 'Cachorro',
    fundo,
    pelo,
    orelha
}));

/* Declarados aqui, antes da primeira renderização dos modelos
   de raça: petSelecionadoAgendamento() lê os dois já nessa
   chamada inicial. Quando ficavam mais abaixo no arquivo, o
   script morria no carregamento (TDZ) e nenhum botão abaixo
   desse ponto — Entrar, Agendar, cookies — ganhava handler. */
const campoPetAgendamento = document.querySelector('#pet-agendamento');
let petsAgendamento = [];

let fotoPetAtual = null;      // data URL da foto real, ou null
let avatarModeloAtual = null; // id do modelo escolhido, ou null
let fotoOuModeloAlterado = false;

function modeloPetPorId(id) {
    return MODELOS_PET.find(modelo => modelo.id === id) || null;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
function elementoSvg(tag, atributos) {
    const elemento = document.createElementNS(SVG_NS, tag);
    Object.entries(atributos || {}).forEach(([nome, valor]) => {
        elemento.setAttribute(nome, valor);
    });
    return elemento;
}

/* Rostinho ilustrado do modelo, com a espécie legível:
   cachorro tem focinho alongado, nariz grande e linguinha
   (orelha pontuda de Pinscher/Husky/Pastor não vira orelha
   de gato); gato tem orelha triangular, narizinho rosa e
   bigodes (British Shorthair sem orelha redonda de rato). */
/* Retratos por raça em uma única imagem local, com o desenho original
   como alternativa caso o arquivo de retratos não carregue. */
function svgModeloPet(modelo) {
    const indice = MODELOS_PET.findIndex(item => item.id === modelo.id);
    if (indice < 0) return svgModeloPetIlustrado(modelo);
    const coluna = indice % 6;
    const linha = Math.floor(indice / 6);
    const svg = elementoSvg('svg', {
        viewBox: (coluna * 100) + ' ' + (linha * 100) + ' 100 100',
        role: 'img',
        'aria-label': 'Retrato ilustrativo de ' + modelo.raca + ' (' + modelo.especie + ')',
        class: 'retrato-modelo-pet',
        overflow: 'hidden'
    });
    const imagem = elementoSvg('image', {
        x: 0, y: 0, width: 600, height: 400, preserveAspectRatio: 'none'
    });
    imagem.addEventListener('error', () => {
        const alternativa = svgModeloPetIlustrado(modelo);
        svg.setAttribute('viewBox', '0 0 100 100');
        svg.replaceChildren(...Array.from(alternativa.children));
    }, { once: true });
    imagem.setAttribute('href', 'img/retratos-pets.png');
    svg.appendChild(imagem);
    return svg;
}

function svgModeloPetIlustrado(modelo) {
    const gato = modelo.especie === 'Gato';
    const svg = elementoSvg('svg', {
        viewBox: '0 0 100 100', role: 'img',
        'aria-label': 'Modelo ' + modelo.raca +
            ' (' + modelo.especie + ')'
    });
    svg.appendChild(elementoSvg('rect', {
        width: 100, height: 100, fill: modelo.fundo
    }));
    const pelo = modelo.pelo;
    const escuro = '#493e35';
    const interno = gato ? '#e3b7b0' : '#00000022';

    if (gato) {
        /* Orelha de gato: triângulo com ponta levemente
           arredondada; a "curta" (British, Persa, Ragdoll) é
           só mais baixa, nunca um círculo. */
        const altura = modelo.orelha === 'curta' ? 16 : 24;
        const topo = 34 - altura;
        svg.append(
            elementoSvg('path', {
                d: 'M26 40 Q24 ' + topo + ' 32 ' + (topo + 2) +
                   ' L48 30 Z', fill: pelo
            }),
            elementoSvg('path', {
                d: 'M74 40 Q76 ' + topo + ' 68 ' + (topo + 2) +
                   ' L52 30 Z', fill: pelo
            }),
            elementoSvg('path', {
                d: 'M30 36 Q29 ' + (topo + 7) + ' 33 ' + (topo + 8) +
                   ' L42 30 Z', fill: interno
            }),
            elementoSvg('path', {
                d: 'M70 36 Q71 ' + (topo + 7) + ' 67 ' + (topo + 8) +
                   ' L58 30 Z', fill: interno
            })
        );
    } else if (modelo.orelha === 'pontuda') {
        /* Orelha pontuda de cachorro: alta, estreita e com a
           base larga na lateral da cabeça. */
        svg.append(
            elementoSvg('path', {
                d: 'M30 42 L24 10 Q25 6 29 9 L48 28 Z', fill: pelo
            }),
            elementoSvg('path', {
                d: 'M70 42 L76 10 Q75 6 71 9 L52 28 Z', fill: pelo
            }),
            elementoSvg('path', {
                d: 'M32 36 L29 17 L42 29 Z', fill: interno
            }),
            elementoSvg('path', {
                d: 'M68 36 L71 17 L58 29 Z', fill: interno
            })
        );
    } else if (modelo.orelha === 'longa' || modelo.orelha === 'caida') {
        const altura = modelo.orelha === 'longa' ? 52 : 40;
        svg.append(
            elementoSvg('ellipse', {
                cx: 24, cy: 30 + altura / 2, rx: 11, ry: altura / 2,
                fill: pelo
            }),
            elementoSvg('ellipse', {
                cx: 76, cy: 30 + altura / 2, rx: 11, ry: altura / 2,
                fill: pelo
            })
        );
    } else {
        /* Orelha curta de cachorro (Pug): dobrinha lateral. */
        svg.append(
            elementoSvg('path', {
                d: 'M24 34 Q14 44 22 56 Q30 50 32 40 Z', fill: pelo
            }),
            elementoSvg('path', {
                d: 'M76 34 Q86 44 78 56 Q70 50 68 40 Z', fill: pelo
            })
        );
    }

    /* Cabeça: gato mais redonda, cachorro mais oval. */
    svg.appendChild(elementoSvg('ellipse', {
        cx: 50, cy: 54, rx: gato ? 30 : 28, ry: gato ? 28 : 30,
        fill: pelo
    }));

    /* Marcas que ajudam a reconhecer a raça. */
    if (modelo.id === 'cao-husky') {
        svg.appendChild(elementoSvg('path', {
            d: 'M50 26 Q64 34 62 52 Q58 66 50 68 Q42 66 38 52 ' +
               'Q36 34 50 26 Z', fill: '#f4f6f7'
        }));
    }
    if (modelo.id === 'cao-border-collie') {
        svg.appendChild(elementoSvg('path', {
            d: 'M44 26 L56 26 L54 62 L46 62 Z', fill: '#f4f1ea'
        }));
    }

    if (gato) {
        /* Bochechas e focinho curto de gato. */
        svg.appendChild(elementoSvg('ellipse', {
            cx: 50, cy: 66, rx: 14, ry: 10,
            fill: '#ffffff', opacity: 0.5
        }));
    } else {
        /* Focinho alongado de cachorro, projetado para baixo. */
        const focinho = modelo.id === 'cao-pinscher' ||
            modelo.id === 'cao-pastor-alemao'
            ? '#c99a68' : '#ffffff';
        svg.appendChild(elementoSvg('path', {
            d: 'M36 62 Q36 84 50 86 Q64 84 64 62 Q64 54 50 54 ' +
               'Q36 54 36 62 Z',
            fill: focinho, opacity: focinho === '#ffffff' ? 0.55 : 0.9
        }));
        if (modelo.id === 'cao-pinscher') {
            /* Sobrancelhas caramelo do Pinscher. */
            svg.append(
                elementoSvg('ellipse', {
                    cx: 39, cy: 43, rx: 4.5, ry: 2.4, fill: '#c99a68'
                }),
                elementoSvg('ellipse', {
                    cx: 61, cy: 43, rx: 4.5, ry: 2.4, fill: '#c99a68'
                })
            );
        }
    }

    // Olhos
    svg.append(
        elementoSvg('circle', { cx: 39, cy: 50, r: 3.4, fill: escuro }),
        elementoSvg('circle', { cx: 61, cy: 50, r: 3.4, fill: escuro })
    );

    if (gato) {
        // Narizinho rosa e boca de gato
        svg.appendChild(elementoSvg('path', {
            d: 'M46 62 L54 62 L50 67 Z', fill: '#c47f7f'
        }));
        svg.appendChild(elementoSvg('path', {
            d: 'M50 67 Q50 72 44 72 M50 67 Q50 72 56 72',
            fill: 'none', stroke: escuro, 'stroke-width': 2,
            'stroke-linecap': 'round'
        }));
        // Bigodes
        [[16, 60, 34, 64], [16, 70, 34, 68],
         [84, 60, 66, 64], [84, 70, 66, 68]].forEach(
            ([x1, y1, x2, y2]) => {
                svg.appendChild(elementoSvg('line', {
                    x1, y1, x2, y2, stroke: escuro,
                    'stroke-width': 1.4, opacity: 0.55,
                    'stroke-linecap': 'round'
                }));
            });
    } else {
        // Nariz grande na ponta do focinho e linguinha
        svg.appendChild(elementoSvg('ellipse', {
            cx: 50, cy: 66, rx: 6.5, ry: 4.6, fill: escuro
        }));
        svg.appendChild(elementoSvg('path', {
            d: 'M50 71 Q50 76 44 76 M50 71 Q50 76 56 76',
            fill: 'none', stroke: escuro, 'stroke-width': 2,
            'stroke-linecap': 'round'
        }));
        svg.appendChild(elementoSvg('path', {
            d: 'M45 78 Q50 90 55 78 Z', fill: '#d98c8c'
        }));
    }
    return svg;
}

function svgPatinhaPet() {
    const svg = elementoSvg('svg', {
        viewBox: '0 0 100 100', role: 'img', 'aria-label': 'Sem foto'
    });
    svg.appendChild(elementoSvg('rect', {
        width: 100, height: 100, fill: '#eeeade'
    }));
    const cor = '#465f4e';
    svg.append(
        elementoSvg('ellipse', { cx: 50, cy: 64, rx: 17, ry: 13, fill: cor }),
        elementoSvg('circle', { cx: 28, cy: 46, r: 7, fill: cor }),
        elementoSvg('circle', { cx: 42, cy: 36, r: 7.5, fill: cor }),
        elementoSvg('circle', { cx: 58, cy: 36, r: 7.5, fill: cor }),
        elementoSvg('circle', { cx: 72, cy: 46, r: 7, fill: cor })
    );
    return svg;
}

function fotoPetValida(valor) {
    return typeof valor === 'string' &&
        /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(valor);
}

/* Prévia em qualquer elemento: foto real > modelo > patinha.
   Reaproveitada pelo agendamento, por Meus pets e pela lista. */
function preencherPreviaPet(previa, foto, modeloId) {
    if (!previa) return;
    previa.replaceChildren();

    if (fotoPetValida(foto)) {
        const imagem = document.createElement('img');
        imagem.src = foto;
        imagem.alt = 'Foto do pet';
        previa.appendChild(imagem);
    } else if (modeloPetPorId(modeloId)) {
        previa.appendChild(svgModeloPet(modeloPetPorId(modeloId)));
    } else {
        previa.appendChild(svgPatinhaPet());
    }
}

function atualizarPreviaPet() {
    const previa = document.querySelector('#previa-pet');
    if (!previa) return;
    preencherPreviaPet(previa, fotoPetAtual, avatarModeloAtual);

    const remover = document.querySelector('#remover-foto-pet');
    if (remover) remover.hidden = !fotoPetAtual;
    const semModelo = document.querySelector('#sem-modelo-pet');
    if (semModelo) semModelo.hidden = !avatarModeloAtual;
    const carregar = document.querySelector('#carregar-foto-pet');
    if (carregar) {
        carregar.textContent = fotoPetAtual
            ? 'Trocar foto' : 'Carregar foto';
    }
}

function especieAtualAgendamento() {
    const pet = typeof petSelecionadoAgendamento === 'function'
        ? petSelecionadoAgendamento() : null;
    if (pet) return pet.especie;
    const campo = document.querySelector('#especie-pet');
    return campo ? campo.value : '';
}

/* Grade de modelos de uma espécie (Outro/sem espécie: todos),
   reaproveitada pelo agendamento e por Meus pets. */
function renderizarGradeModelosPet(grade, especie, selecionado, aoEscolher) {
    if (!grade) return;
    const modelos = MODELOS_PET.filter(modelo =>
        !especie || especie === 'Outro' || modelo.especie === especie);

    grade.replaceChildren();
    const misturaEspecies = new Set(
        modelos.map(modelo => modelo.especie)).size > 1;
    modelos.forEach(modelo => {
        const botao = document.createElement('button');
        botao.type = 'button';
        botao.className = 'modelo-pet' +
            (selecionado === modelo.id ? ' selecionado' : '');
        botao.setAttribute('role', 'option');
        botao.setAttribute('aria-selected',
            String(selecionado === modelo.id));
        /* SRD existe para cachorro e para gato: na lista
           misturada, o rótulo diz a espécie em vez de repetir
           "SRD" duas vezes sem distinção. */
        const nomeModelo = misturaEspecies && modelo.raca === 'SRD'
            ? 'SRD · ' + modelo.especie : modelo.raca;
        botao.setAttribute('aria-label', 'Modelo ' + nomeModelo);
        botao.appendChild(svgModeloPet(modelo));
        const rotulo = document.createElement('span');
        rotulo.textContent = nomeModelo;
        botao.appendChild(rotulo);
        botao.addEventListener('click', () => aoEscolher(modelo));
        grade.appendChild(botao);
    });
}

function renderizarModelosPet() {
    renderizarGradeModelosPet(
        document.querySelector('#grade-modelos-pet'),
        especieAtualAgendamento(),
        avatarModeloAtual,
        modelo => {
            avatarModeloAtual = modelo.id;
            fotoOuModeloAlterado = true;
            // Sugere a raça correspondente (editável).
            const campoRaca = document.querySelector('#raca-pet');
            const cadastro = document.querySelector(
                '#cadastro-pet-agendamento');
            if (campoRaca && cadastro && !cadastro.hidden) {
                campoRaca.value = modelo.raca;
            }
            renderizarModelosPet();
            atualizarPreviaPet();
        });
}

/* Redimensiona/comprime a foto no navegador antes de enviar. */
async function comprimirFotoPet(arquivo) {
    const bitmap = await createImageBitmap(arquivo);
    let lado = 512;
    let qualidade = 0.82;
    let dataUrl = '';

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
    if (bitmap.close) bitmap.close();
    if (dataUrl.length > 400 * 1024) {
        throw new Error('foto grande demais');
    }
    return dataUrl;
}

function mostrarErroFotoPet(mensagem) {
    const erro = document.querySelector('#erro-foto-pet');
    if (!erro) return;
    erro.textContent = mensagem || '';
    erro.hidden = !mensagem;
}

(function ligarControlesFotoPet() {
    const arquivo = document.querySelector('#arquivo-foto-pet');
    const carregar = document.querySelector('#carregar-foto-pet');
    const remover = document.querySelector('#remover-foto-pet');
    const semModelo = document.querySelector('#sem-modelo-pet');
    const especie = document.querySelector('#especie-pet');

    if (carregar && arquivo) {
        carregar.addEventListener('click', () => arquivo.click());
        arquivo.addEventListener('change', async () => {
            const escolhido = arquivo.files && arquivo.files[0];
            arquivo.value = '';
            if (!escolhido) return;
            mostrarErroFotoPet('');
            try {
                fotoPetAtual = await comprimirFotoPet(escolhido);
                fotoOuModeloAlterado = true;
                atualizarPreviaPet();
            } catch (erro) {
                console.error('Erro ao preparar foto do pet:', erro);
                mostrarErroFotoPet(
                    'Não foi possível usar esta foto. Tente outra ' +
                    'imagem JPEG, PNG ou WebP — o restante do ' +
                    'formulário continua preenchido.');
            }
        });
    }
    if (remover) {
        remover.addEventListener('click', () => {
            fotoPetAtual = null;
            fotoOuModeloAlterado = true;
            atualizarPreviaPet();
        });
    }
    if (semModelo) {
        semModelo.addEventListener('click', () => {
            avatarModeloAtual = null;
            fotoOuModeloAlterado = true;
            renderizarModelosPet();
            atualizarPreviaPet();
        });
    }
    if (especie) {
        especie.addEventListener('change', renderizarModelosPet);
    }
    renderizarModelosPet();
    atualizarPreviaPet();
})();


/* ========================================
   AGENDAMENTO REAL

   Serviços de agenda: o cliente logado escolhe um pet já
   cadastrado (GET /api/pets) ou cadastra um novo no próprio
   fluxo (POST /api/pets) e confirma com POST /api/agendamentos.
   O horário nasce aguardando a confirmação da loja; horário
   ocupado aparece na disponibilidade e, se ocupar no meio do
   caminho, a API responde 409 e recarregamos os horários.

   Hospedagem e Táxi pet não têm agenda de horário: são
   combinados direto com a loja pelo WhatsApp, sem fingir
   reserva. Deslogado, o login é pedido no fluxo existente e
   o formulário volta com serviço/data/horário preservados.
======================================== */

const avisoPetAgendamento = document.querySelector('#aviso-pet-agendamento');
const cadastroPetAgendamento =
    document.querySelector('#cadastro-pet-agendamento');
const sucessoAgendamento = document.querySelector('#sucesso-agendamento');
const erroAgendamento = document.querySelector('#erro-agendamento');

let sessaoAgendamento = null; // { cliente, papel } ou null deslogado
let estadoPetsAgendamento = 'inicial'; // inicial|carregando|ok|erro
let petCriadoNoFluxo = null; // evita cadastrar o mesmo pet 2x num retry

function servicoDiretoAgendamento() {
    return servicoAgendamento.value === 'Hospedagem' ||
        servicoAgendamento.value === 'Táxi pet';
}

function mostrarErroAgendamento(mensagem) {
    if (!erroAgendamento) return;
    erroAgendamento.textContent = mensagem || '';
    erroAgendamento.hidden = !mensagem;
}

function atualizarModoAgendamento() {
    const direto = servicoDiretoAgendamento();
    const novoPet = campoPetAgendamento &&
        campoPetAgendamento.value === '__novo__';

    if (cadastroPetAgendamento) {
        cadastroPetAgendamento.hidden = direto || !novoPet;
    }
    const nomePet = document.querySelector('#nome-pet');
    const especiePet = document.querySelector('#especie-pet');
    if (nomePet) nomePet.required = !direto && novoPet;
    if (especiePet) especiePet.required = !direto && novoPet;
    if (campoPetAgendamento) campoPetAgendamento.required = !direto;
    if (campoDataAgendamento) campoDataAgendamento.required = !direto;
    if (campoHorarioAgendamento) {
        campoHorarioAgendamento.required = !direto;
    }
}

function preencherPetsAgendamento() {
    if (!campoPetAgendamento) return;
    const selecionado = campoPetAgendamento.value;
    campoPetAgendamento.replaceChildren();

    if (estadoPetsAgendamento === 'carregando') {
        const opcao = document.createElement('option');
        opcao.value = '';
        opcao.textContent = 'Carregando seus pets…';
        campoPetAgendamento.appendChild(opcao);
        campoPetAgendamento.disabled = true;
        if (avisoPetAgendamento) {
            avisoPetAgendamento.textContent =
                'Buscando os pets cadastrados na sua conta…';
        }
        atualizarModoAgendamento();
        return;
    }
    campoPetAgendamento.disabled = false;

    if (estadoPetsAgendamento === 'erro') {
        const opcao = document.createElement('option');
        opcao.value = '';
        opcao.textContent = 'Não foi possível carregar seus pets';
        campoPetAgendamento.appendChild(opcao);
        if (avisoPetAgendamento) {
            avisoPetAgendamento.replaceChildren();
            avisoPetAgendamento.append(
                'Não conseguimos buscar seus pets agora — isso não ' +
                'quer dizer que você não tenha pet cadastrado. ');
            const tentar = document.createElement('button');
            tentar.type = 'button';
            tentar.className = 'link-tentar-pets';
            tentar.textContent = 'Tentar de novo';
            tentar.addEventListener('click', () => {
                carregarSessaoEPetsAgendamento();
            });
            avisoPetAgendamento.appendChild(tentar);
        }
        atualizarModoAgendamento();
        return;
    }

    if (!sessaoAgendamento) {
        const opcao = document.createElement('option');
        opcao.value = '';
        opcao.textContent = 'Entre na sua conta para ver seus pets';
        campoPetAgendamento.appendChild(opcao);
        if (avisoPetAgendamento) {
            avisoPetAgendamento.textContent =
                'Para agendar, entre ou crie sua conta: o pet fica ' +
                'cadastrado nela. Suas escolhas acima não se perdem.';
        }
        atualizarModoAgendamento();
        return;
    }

    if (sessaoAgendamento.papel !== 'cliente') {
        const opcao = document.createElement('option');
        opcao.value = '';
        opcao.textContent = 'Conta da equipe não agenda como cliente';
        campoPetAgendamento.appendChild(opcao);
        if (avisoPetAgendamento) {
            avisoPetAgendamento.textContent =
                sessaoAgendamento.papel === 'veterinario'
                    ? 'Você está numa conta de veterinário. Para ' +
                      'agendar como cliente, saia e entre com uma ' +
                      'conta de cliente; suas consultas ficam na ' +
                      'Área do veterinário.'
                    : 'Você está numa conta da loja. Para agendar como ' +
                      'cliente, saia e entre com uma conta de cliente; ' +
                      'para gerenciar a agenda, use o Painel da loja.';
        }
        atualizarModoAgendamento();
        return;
    }

    petsAgendamento.forEach(pet => {
        const opcao = document.createElement('option');
        opcao.value = String(pet.id);
        opcao.textContent = pet.nome +
            (pet.especie ? ' (' + pet.especie + ')' : '');
        campoPetAgendamento.appendChild(opcao);
    });

    const novo = document.createElement('option');
    novo.value = '__novo__';
    novo.textContent = petsAgendamento.length
        ? 'Cadastrar um novo pet'
        : 'Cadastrar meu pet';
    campoPetAgendamento.appendChild(novo);

    const aindaExiste = Array.from(campoPetAgendamento.options)
        .some(opcao => opcao.value === selecionado);
    campoPetAgendamento.value = aindaExiste
        ? selecionado
        : (petsAgendamento.length ? String(petsAgendamento[0].id) : '__novo__');

    if (avisoPetAgendamento) {
        avisoPetAgendamento.textContent = petsAgendamento.length
            ? ''
            : 'Você ainda não tem pet cadastrado. Cadastre aqui ' +
              'mesmo, rapidinho, e já agenda.';
    }
    sincronizarPesoDoPetSelecionado();
    sincronizarFotoDoPetSelecionado();
    atualizarModoAgendamento();
}

function petSelecionadoAgendamento() {
    if (!campoPetAgendamento) return null;
    return petsAgendamento.find(pet =>
        String(pet.id) === campoPetAgendamento.value) || null;
}

function sincronizarPesoDoPetSelecionado() {
    const pet = petSelecionadoAgendamento();
    if (pet && pet.peso_kg && campoPesoPet) {
        campoPesoPet.value = pet.peso_kg;
        const porte = porteDoPeso(pet.peso_kg);
        if (porte && campoPortePet) {
            campoPortePet.value = ROTULOS_PORTE[porte];
        }
    }
    atualizarPrecoServicoAgendamento();
}

async function carregarSessaoEPetsAgendamento() {
    estadoPetsAgendamento = 'carregando';
    preencherPetsAgendamento();
    try {
        const resposta = await fetch(API_BASE_URL + '/api/auth/me', {
            credentials: 'include'
        });
        if (!resposta.ok) {
            sessaoAgendamento = null;
            petsAgendamento = [];
            estadoPetsAgendamento = 'ok';
            preencherPetsAgendamento();
            return;
        }
        const resultado = await resposta.json();
        const cliente = resultado.cliente || {};
        sessaoAgendamento = {
            cliente,
            papel: cliente.role || 'cliente'
        };

        if (sessaoAgendamento.papel === 'cliente') {
            const respostaPets = await fetch(API_BASE_URL + '/api/pets', {
                credentials: 'include'
            });
            if (respostaPets.status === 401) {
                sessaoAgendamento = null;
                petsAgendamento = [];
                estadoPetsAgendamento = 'ok';
                preencherPetsAgendamento();
                return;
            }
            if (!respostaPets.ok) throw new Error('pets');
            const corpo = await respostaPets.json();
            petsAgendamento = Array.isArray(corpo.pets) ? corpo.pets : [];
        } else {
            petsAgendamento = [];
        }
    } catch (erro) {
        console.error('Erro ao carregar sessão/pets:', erro);
        estadoPetsAgendamento = 'erro';
        preencherPetsAgendamento();
        return;
    }
    estadoPetsAgendamento = 'ok';
    preencherPetsAgendamento();
}

function sincronizarFotoDoPetSelecionado() {
    const pet = petSelecionadoAgendamento();
    fotoPetAtual = pet && fotoPetValida(pet.foto_url)
        ? pet.foto_url : null;
    avatarModeloAtual = pet ? (pet.avatar_modelo || null) : null;
    fotoOuModeloAlterado = false;
    renderizarModelosPet();
    atualizarPreviaPet();
}

if (campoPetAgendamento) {
    campoPetAgendamento.addEventListener('change', () => {
        sincronizarPesoDoPetSelecionado();
        sincronizarFotoDoPetSelecionado();
        atualizarModoAgendamento();
    });
}
if (servicoAgendamento) {
    servicoAgendamento.addEventListener('change', atualizarModoAgendamento);
}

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
    atualizarModoAgendamento();
    atualizarPrecoServicoAgendamento();
    atualizarDisponibilidadeAgendamento();
    carregarSessaoEPetsAgendamento();
}

/* Botões normais de agendamento */
botoesAgendamento.forEach(botao => {
    botao.addEventListener('click', event => {
        event.preventDefault();
        abrirJanelaAgendamento();
    });
});

/* Vindo do Clube (?servico=taxi-pet#agendamento): abre direto
   o fluxo do Táxi Pet, com endereços, mapa, rota e valor. */
(function abrirTaxiPetPorParametro() {
    try {
        const parametros = new URLSearchParams(window.location.search);
        if (parametros.get('servico') === 'taxi-pet') {
            abrirJanelaAgendamento('Táxi pet');
        }
    } catch (erro) {
        /* Sem parâmetro válido, a página abre normal. */
    }
})();

/* Botão de hospedagem: combinação direta com a loja */
if (botaoConsultarHospedagem) {
    botaoConsultarHospedagem.addEventListener('click', () => {
        abrirJanelaAgendamento('Hospedagem');
    });
}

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

/* Pede login sem perder o que já foi escolhido: os valores
   ficam no formulário e a janela reabre após entrar. */
function pedirLoginAgendamento() {
    fecharJanelaAgendamento();
    document.dispatchEvent(
        new CustomEvent('dengo:abrir-login-agendamento'));
}

document.addEventListener('dengo:login-agendamento-concluido', () => {
    abrirJanelaAgendamento();
});

/* Pet cadastrado/editado em Meus pets aparece no agendamento
   sem precisar recarregar a página. */
document.addEventListener('dengo:pets-atualizados', evento => {
    if (!sessaoAgendamento ||
        sessaoAgendamento.papel !== 'cliente') return;
    const lista = evento.detail && evento.detail.pets;
    if (!Array.isArray(lista)) return;
    petsAgendamento = lista;
    estadoPetsAgendamento = 'ok';
    preencherPetsAgendamento();
});

/* Obtém os dados preenchidos */
function obterDadosAgendamento() {
    const data = document.querySelector('#data-agendamento').value;
    const dataFormatada = data
        ? data.split('-').reverse().join('/')
        : 'A combinar com a loja';
    const pet = petSelecionadoAgendamento();
    const pesoPet = document.querySelector('#peso-pet').value;
    const nomePet = pet
        ? pet.nome
        : document.querySelector('#nome-pet').value;
    const especiePet = pet
        ? pet.especie
        : document.querySelector('#especie-pet').value;

    const servicoEscolhido =
        document.querySelector('#servico-agendamento').value;
    const consulta = ehConsultaVeterinaria(servicoEscolhido);
    const veterinario = consulta
        ? veterinarioSelecionadoAgendamento() : null;

    const tutor = sessaoAgendamento &&
        sessaoAgendamento.cliente &&
        sessaoAgendamento.cliente.full_name
        ? sessaoAgendamento.cliente.full_name : null;

    return [
        ['Serviço', servicoEscolhido],
        ...(tutor ? [['Tutor', tutor]] : []),
        ...(veterinario ? [[
            'Veterinário',
            nomeVeterinarioExibicao(veterinario.nome) +
                (veterinario.especialidade
                    ? ' — ' + textoCapitalizadoExibicao(veterinario.especialidade) : '')
        ], [
            'Modalidade',
            modalidadeConsultaEfetiva()
                ? rotuloModalidadeConsulta(modalidadeConsultaEfetiva())
                : rotuloModalidadeVeterinario(veterinario)
        ]] : []),
        [consulta ? 'Valor da consulta' : 'Preço do serviço',
            textoPrecoResumoAgendamento()],
        ['Pet', nomePet],
        ['Espécie', especiePet || 'Não informada'],
        ['Porte', document.querySelector('#porte-pet').value ||
            'Não informado'],
        ...(pesoPet ? [['Peso do pet', pesoPet + ' kg']] : []),
        ['Data', dataFormatada],
        ['Horário', document.querySelector('#horario-agendamento').value ||
            'A combinar com a loja'],
        ...(consulta ? [[
            'Lembretes no WhatsApp',
            document.querySelector('#lembretes-whatsapp-agendamento')?.checked
                ? 'Autorizados (24h e 1h antes)'
                : 'Não autorizados'
        ]] : []),
        ['Observações',
            document.querySelector('#observacoes-agendamento').value ||
            'Nenhuma']
    ];
}

function preencherLinhasResumo(elemento, dados) {
    elemento.replaceChildren();
    dados.forEach(([titulo, valor]) => {
        const linha = document.createElement('div');
        linha.className = 'linha-resumo';
        const nomeCampo = document.createElement('strong');
        nomeCampo.textContent = titulo;
        const valorCampo = document.createElement('span');
        valorCampo.textContent = valor;
        linha.append(nomeCampo, document.createTextNode(' '), valorCampo);
        elemento.appendChild(linha);
    });
}

/* Exibe o resumo para revisão */
function mostrarResumoAgendamento() {
    mostrarErroAgendamento('');
    preencherLinhasResumo(informacoesResumo, obterDadosAgendamento());

    const direto = servicoDiretoAgendamento();
    botaoConfirmarAgendamento.innerHTML = direto
        ? 'Enviar para a loja no WhatsApp <svg class="icone-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 12h15"/><path d="M13 6l6 6-6 6"/></svg>'
        : 'Confirmar agendamento <svg class="icone-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 12h15"/><path d="M13 6l6 6-6 6"/></svg>';
    const avisoResumo =
        document.querySelector('#aviso-resumo-agendamento');
    if (avisoResumo) {
        avisoResumo.textContent = direto
            ? 'Hospedagem e Táxi pet são combinados direto com a ' +
              'loja: ao enviar, o resumo abre no WhatsApp da loja ' +
              'e a confirmação é feita por lá.'
            : 'Ao confirmar, o horário fica reservado para o seu ' +
              'pet e a solicitação aguarda a confirmação da loja.';
    }

    Array.from(formularioAgendamento.children).forEach(elemento => {
        if (elemento !== resumoAgendamento) elemento.hidden = true;
    });
    resumoAgendamento.hidden = false;
}

/* Volta para o formulário sem apagar os dados */
function editarAgendamento() {
    resumoAgendamento.hidden = true;
    if (sucessoAgendamento) sucessoAgendamento.hidden = true;
    Array.from(formularioAgendamento.children).forEach(elemento => {
        if (elemento !== resumoAgendamento &&
            elemento !== sucessoAgendamento) {
            elemento.hidden = false;
        }
    });
    atualizarCamposTaxiPet();
    atualizarModoAgendamento();
    atualizarPrecoServicoAgendamento();
    /* A caixa de erro da validação não volta vazia à tela. */
    mostrarErroValidacaoAgendamento('');
}

/* Validação própria do agendamento (novalidate): nada de
   balão nativo do navegador; a mensagem aparece na tela,
   acima do botão de revisar, e o campo é destacado. */
if (formularioAgendamento) formularioAgendamento.noValidate = true;

function caixaErroValidacaoAgendamento() {
    let caixa = document.querySelector('#erro-validacao-agendamento');
    if (!caixa && formularioAgendamento) {
        caixa = document.createElement('p');
        caixa.id = 'erro-validacao-agendamento';
        caixa.className = 'erro-agendamento';
        caixa.setAttribute('role', 'alert');
        caixa.hidden = true;
        const botaoRevisar = formularioAgendamento
            .querySelector('button[type="submit"]');
        if (botaoRevisar) {
            formularioAgendamento.insertBefore(caixa, botaoRevisar);
        } else {
            formularioAgendamento.appendChild(caixa);
        }
    }
    return caixa;
}

function mostrarErroValidacaoAgendamento(mensagem, campo) {
    const caixa = caixaErroValidacaoAgendamento();
    if (caixa) {
        caixa.textContent = mensagem || '';
        caixa.hidden = !mensagem;
    }
    if (campo && mensagem) {
        campo.setAttribute('aria-invalid', 'true');
        campo.focus();
        campo.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
}

if (formularioAgendamento) {
    formularioAgendamento.addEventListener('input', evento => {
        evento.target.removeAttribute('aria-invalid');
        mostrarErroValidacaoAgendamento('');
    });
    formularioAgendamento.addEventListener('change', evento => {
        evento.target.removeAttribute('aria-invalid');
    });
}

/* Devolve { campo, mensagem } do primeiro problema, ou null.
   Pet/login seguem o fluxo próprio logo abaixo: deslogado não
   é barrado aqui por um pet que ainda não pode escolher. */
function validarFormularioAgendamento() {
    const direto = servicoDiretoAgendamento();
    if (!servicoAgendamento.value) {
        return {
            campo: servicoAgendamento,
            mensagem: 'Escolha o serviço para continuar.'
        };
    }
    if (servicoAgendamento.value === 'Táxi pet') {
        if (!origemTaxi.value.trim()) {
            return {
                campo: origemTaxi,
                mensagem: 'Informe o endereço de origem do Táxi pet.'
            };
        }
        if (!destinoTaxi.value.trim()) {
            return {
                campo: destinoTaxi,
                mensagem: 'Informe o endereço de destino do Táxi pet.'
            };
        }
    }
    const novoPet = campoPetAgendamento &&
        campoPetAgendamento.value === '__novo__';
    if (!direto && novoPet) {
        const nomePet = document.querySelector('#nome-pet');
        const especiePet = document.querySelector('#especie-pet');
        if (nomePet && !nomePet.value.trim()) {
            return {
                campo: nomePet,
                mensagem: 'Informe o nome do pet para continuar.'
            };
        }
        if (especiePet && !especiePet.value) {
            return {
                campo: especiePet,
                mensagem: 'Escolha a espécie do pet para continuar.'
            };
        }
    }
    if (campoPesoPet && campoPesoPet.value !== '' &&
        !(Number(campoPesoPet.value) > 0)) {
        return {
            campo: campoPesoPet,
            mensagem: 'Confira o peso do pet: use um valor maior que zero, ou deixe o campo vazio.'
        };
    }
    if (!direto) {
        if (!campoDataAgendamento.value) {
            return {
                campo: campoDataAgendamento,
                mensagem: 'Escolha a data do atendimento.'
            };
        }
        if (campoDataAgendamento.value < hojeAgendamento()) {
            return {
                campo: campoDataAgendamento,
                mensagem: 'Esta data já passou. Escolha uma data a partir de hoje.'
            };
        }
        if (!campoHorarioAgendamento.value) {
            return {
                campo: campoHorarioAgendamento,
                mensagem: 'Escolha um horário livre para continuar.'
            };
        }
    } else if (campoDataAgendamento.value &&
        campoDataAgendamento.value < hojeAgendamento()) {
        return {
            campo: campoDataAgendamento,
            mensagem: 'Esta data já passou. Escolha uma data a partir de hoje, ou deixe a data em branco para combinar com a loja.'
        };
    }
    const autorizacao =
        document.querySelector('#autorizacao-agendamento');
    if (autorizacao && !autorizacao.checked) {
        return {
            campo: autorizacao,
            mensagem: 'Confirme os dados marcando a caixinha acima para continuar.'
        };
    }
    return null;
}

/* Revisar: valida login/pet antes do resumo nos serviços de agenda */
formularioAgendamento.addEventListener('submit', async event => {
    event.preventDefault();
    mostrarErroAgendamento('');
    mostrarErroValidacaoAgendamento('');

    const problema = validarFormularioAgendamento();
    if (problema) {
        mostrarErroValidacaoAgendamento(
            problema.mensagem, problema.campo);
        return;
    }

    // Consulta com veterinários ativos exige a escolha de quem
    // atende (o servidor também exige o veterinario_id).
    if (ehConsultaVeterinaria(servicoAgendamento.value)) {
        if (veterinariosApi === null) {
            await carregarVeterinariosAgendamento();
        }
        if (Array.isArray(veterinariosApi) && veterinariosApi.length &&
            !veterinarioSelecionadoAgendamento()) {
            renderizarVeterinariosAgendamento();
            if (avisoVeterinario) {
                avisoVeterinario.textContent =
                    'Escolha o veterinário que vai atender seu pet ' +
                    'antes de continuar.';
            }
            const primeiro = listaVeterinarios
                ? listaVeterinarios.querySelector('input[type="radio"]')
                : null;
            if (camposVeterinario) {
                camposVeterinario.scrollIntoView({
                    behavior: 'smooth', block: 'center'
                });
            }
            if (primeiro) primeiro.focus();
            return;
        }
        // Veterinário que atende das duas formas: o cliente
        // precisa dizer se quer presencial ou teleconsulta.
        const escolhido = veterinarioSelecionadoAgendamento();
        if (escolhido &&
            modalidadeVeterinario(escolhido) === 'ambos' &&
            !modalidadeConsultaSelecionada) {
            renderizarVeterinariosAgendamento();
            if (avisoVeterinario) {
                avisoVeterinario.textContent =
                    'Escolha se a consulta será presencial ou por ' +
                    'teleconsulta antes de continuar.';
            }
            if (camposModalidadeConsulta) {
                camposModalidadeConsulta.scrollIntoView({
                    behavior: 'smooth', block: 'center'
                });
                camposModalidadeConsulta
                    .querySelector('input[type="radio"]')?.focus();
            }
            return;
        }
    }

    if (!servicoDiretoAgendamento()) {
        if (!sessaoAgendamento) {
            pedirLoginAgendamento();
            return;
        }
        if (sessaoAgendamento.papel !== 'cliente') {
            if (avisoPetAgendamento) {
                avisoPetAgendamento.textContent =
                    sessaoAgendamento.papel === 'veterinario'
                        ? 'Conta de veterinário não agenda como cliente. ' +
                          'Saia e entre com uma conta de cliente para agendar.'
                        : 'Conta da loja não agenda como cliente. Saia e ' +
                          'entre com uma conta de cliente para agendar.';
            }
            return;
        }
        if (!campoPetAgendamento.value) {
            if (avisoPetAgendamento) {
                avisoPetAgendamento.textContent =
                    'Escolha ou cadastre o pet que será atendido.';
            }
            campoPetAgendamento.focus();
            return;
        }
    }

    mostrarResumoAgendamento();
});

/* Volta para a edição */
botaoEditarAgendamento.addEventListener('click', editarAgendamento);

async function lerCorpoResposta(resposta) {
    try {
        return await resposta.json();
    } catch (erro) {
        return null;
    }
}

/* Confirma: agenda de verdade ou combina direto no WhatsApp */
botaoConfirmarAgendamento.addEventListener('click', async () => {
    const dados = obterDadosAgendamento();
    mostrarErroAgendamento('');

    if (servicoDiretoAgendamento()) {
        const mensagem = [
            '*' + nomeLojaAtual() + ' - quero combinar um atendimento*',
            '',
            ...dados.map(([titulo, valor]) => `*${titulo}:* ${valor}`),
            '',
            'Podem me confirmar a disponibilidade, por favor?'
        ].join('\n');
        window.open(
            `https://wa.me/${whatsappLojaAtual()}?text=` +
                encodeURIComponent(mensagem),
            '_blank', 'noopener,noreferrer');
        return;
    }

    botaoConfirmarAgendamento.disabled = true;
    const textoOriginal = botaoConfirmarAgendamento.textContent;
    botaoConfirmarAgendamento.textContent = 'Confirmando…';

    try {
        let petId = campoPetAgendamento.value;

        // Pet novo: cadastra primeiro e guarda o id para um
        // eventual retry não cadastrar o mesmo pet de novo.
        if (petId === '__novo__') {
            if (petCriadoNoFluxo) {
                petId = String(petCriadoNoFluxo.id);
            } else {
                const peso = document.querySelector('#peso-pet').value;
                const respostaPet = await fetch(API_BASE_URL + '/api/pets', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    credentials: 'include',
                    body: JSON.stringify({
                        nome: document.querySelector('#nome-pet')
                            .value.trim(),
                        especie: document.querySelector('#especie-pet').value,
                        raca: document.querySelector('#raca-pet')
                            .value.trim() || null,
                        peso_kg: peso ? Number(peso) : null,
                        foto_url: fotoPetAtual,
                        avatar_modelo: avatarModeloAtual
                    })
                });
                const corpoPet = await lerCorpoResposta(respostaPet);
                if (!respostaPet.ok || !corpoPet || !corpoPet.pet) {
                    throw {
                        status: respostaPet.status,
                        mensagem: (corpoPet && corpoPet.mensagem) ||
                            'Não foi possível cadastrar o pet.'
                    };
                }
                petCriadoNoFluxo = corpoPet.pet;
                petsAgendamento.push(corpoPet.pet);
                petId = String(corpoPet.pet.id);
            }
        }

        // Pet já cadastrado com foto/modelo trocado neste fluxo:
        // salva a troca antes de agendar.
        if (campoPetAgendamento.value !== '__novo__' &&
            fotoOuModeloAlterado) {
            const respostaFoto = await fetch(
                API_BASE_URL + '/api/pets/' +
                    encodeURIComponent(petId),
                {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    credentials: 'include',
                    body: JSON.stringify({
                        foto_url: fotoPetAtual,
                        avatar_modelo: avatarModeloAtual
                    })
                });
            const corpoFoto = await lerCorpoResposta(respostaFoto);
            if (!respostaFoto.ok) {
                throw {
                    status: respostaFoto.status,
                    mensagem: (corpoFoto && corpoFoto.mensagem) ||
                        'Não foi possível salvar a foto do pet.'
                };
            }
            const petLocal = petSelecionadoAgendamento();
            if (petLocal && corpoFoto && corpoFoto.pet) {
                petLocal.foto_url = corpoFoto.pet.foto_url;
                petLocal.avatar_modelo = corpoFoto.pet.avatar_modelo;
            }
            fotoOuModeloAlterado = false;
        }

        const servico =
            nomeCanonicoAgendamento(servicoAgendamento.value);
        const data = campoDataAgendamento.value;
        const horario = campoHorarioAgendamento.value;
        const observacoes =
            document.querySelector('#observacoes-agendamento')
                .value.trim();
        const veterinario = ehConsultaVeterinaria(
            servicoAgendamento.value)
            ? veterinarioSelecionadoAgendamento() : null;

        const resposta = await fetch(API_BASE_URL + '/api/agendamentos', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({
                pet_id: Number(petId),
                servico,
                // Consulta com veterinário escolhido: o servidor
                // grava o valor da consulta dele.
                ...(veterinario
                    ? { veterinario_id: Number(veterinario.id) } : {}),
                ...(veterinario && modalidadeConsultaEfetiva()
                    ? { modalidade_consulta: modalidadeConsultaEfetiva() }
                    : {}),
                // Consentimento de lembretes: só consulta grava;
                // sem marcar a caixinha, nenhum lembrete é enviado.
                ...(veterinario
                    ? { lembretes_whatsapp: Boolean(document
                        .querySelector('#lembretes-whatsapp-agendamento')
                        ?.checked) }
                    : {}),
                // Sem fuso: o backend interpreta no horário de Salvador.
                data_hora: data + 'T' + horario + ':00',
                observacoes: observacoes || null
            })
        });
        const corpo = await lerCorpoResposta(resposta);

        if (!resposta.ok) {
            throw {
                status: resposta.status,
                mensagem: (corpo && corpo.mensagem) ||
                    'Não foi possível criar o agendamento.'
            };
        }

        // Sucesso: resumo com status e botão de enviar o resumo
        // para o WhatsApp da loja (é o clique que avisa a loja).
        // Veterinário e valor valem os que o servidor gravou.
        const agendamento = corpo.agendamento || {};
        const dadosSucesso = dados.map(([titulo, valor]) => {
            if (titulo === 'Veterinário' && agendamento.veterinario_nome) {
                return [titulo,
                    nomeVeterinarioExibicao(agendamento.veterinario_nome)];
            }
            if (titulo === 'Valor da consulta' &&
                Number(agendamento.valor_consulta_centavos) > 0) {
                return [titulo, formatarPreco(
                    Number(agendamento.valor_consulta_centavos) / 100)];
            }
            /* valor_servico_centavos pode vir null (valor a
               confirmar); quando vem, é o valor gravado. */
            if (titulo === 'Preço do serviço') {
                return [titulo,
                    agendamento.valor_servico_centavos === null ||
                    agendamento.valor_servico_centavos === undefined
                        ? 'A confirmar pela loja'
                        : formatarPreco(
                            Number(agendamento
                                .valor_servico_centavos) / 100)];
            }
            if (titulo === 'Modalidade' &&
                agendamento.modalidade_consulta) {
                return [titulo, rotuloModalidadeConsulta(
                    agendamento.modalidade_consulta)];
            }
            return [titulo, valor];
        });
        if (agendamento.modalidade_consulta &&
            !dadosSucesso.some(([titulo]) => titulo === 'Modalidade')) {
            dadosSucesso.splice(2, 0, ['Modalidade',
                rotuloModalidadeConsulta(
                    agendamento.modalidade_consulta)]);
        }
        if (agendamento.veterinario_nome &&
            !dadosSucesso.some(([titulo]) => titulo === 'Veterinário')) {
            dadosSucesso.splice(1, 0, ['Veterinário',
                nomeVeterinarioExibicao(agendamento.veterinario_nome)]);
        }
        preencherLinhasResumo(
            document.querySelector('#informacoes-sucesso-agendamento'),
            [
                ...dadosSucesso,
                ['Situação', 'Aguardando confirmação da loja']
            ]
        );
        document.querySelector('#texto-sucesso-agendamento').textContent =
            (corpo.mensagem ||
                'Agendamento solicitado! Aguarde a confirmação da ' +
                'Dengo de Pata.') +
            ' O horário já está reservado para o seu pet.';

        const mensagemWhats = [
            '*' + nomeLojaAtual() + ' - agendamento pelo site*',
            '',
            ...dadosSucesso.map(([titulo, valor]) => `*${titulo}:* ${valor}`),
            '*Situação:* aguardando confirmação da loja'
        ].join('\n');
        document.querySelector('#whatsapp-agendamento').href =
            `https://wa.me/${whatsappLojaAtual()}?text=` +
            encodeURIComponent(mensagemWhats);

        Array.from(formularioAgendamento.children).forEach(elemento => {
            if (elemento !== sucessoAgendamento) elemento.hidden = true;
        });
        sucessoAgendamento.hidden = false;
        petCriadoNoFluxo = null;
        atualizarDisponibilidadeAgendamento();
    } catch (erro) {
        console.error('Erro ao confirmar agendamento:', erro);

        if (erro && erro.status === 401) {
            sessaoAgendamento = null;
            preencherPetsAgendamento();
            pedirLoginAgendamento();
            return;
        }

        if (erro && erro.status === 409) {
            // 409 traz a mensagem pronta do backend (horário
            // ocupado ou teto atingido): mostramos como veio,
            // sem acrescentar orientação que pode não caber.
            editarAgendamento();
            atualizarDisponibilidadeAgendamento();
            if (avisoHorarioAgendamento) {
                avisoHorarioAgendamento.textContent =
                    erro.mensagem ||
                    'Este horário acabou de ser ocupado. ' +
                    'Escolha outro horário livre acima.';
            }
            campoHorarioAgendamento.focus();
            return;
        }

        mostrarErroAgendamento(
            (erro && erro.mensagem) ||
            'Não foi possível concluir agora. Confira os dados e ' +
            'tente de novo — nada do que você preencheu se perdeu.');
    } finally {
        botaoConfirmarAgendamento.disabled = false;
        botaoConfirmarAgendamento.textContent = textoOriginal;
    }
});

/* Concluir: fecha e limpa para um próximo agendamento */
const botaoConcluirAgendamento =
    document.querySelector('#concluir-agendamento');
if (botaoConcluirAgendamento) {
    botaoConcluirAgendamento.addEventListener('click', () => {
        fecharJanelaAgendamento();
        formularioAgendamento.reset();
        veterinarioSelecionadoId = null;
        modalidadeConsultaSelecionada = null;
        petCriadoNoFluxo = null;
        fotoPetAtual = null;
        avatarModeloAtual = null;
        fotoOuModeloAlterado = false;
        editarAgendamento();
        preencherPetsAgendamento();
        atualizarPrecoServicoAgendamento();
        atualizarDisponibilidadeAgendamento();
    });
}




/* ========================================
   MEUS PETS (cliente logado)

   Área própria fora do agendamento: lista os pets da conta
   (GET /api/pets) e adiciona/edita com foto do pet ou modelo
   ilustrado por raça, reaproveitando MODELOS_PET, os SVGs e a
   compressão de foto do agendamento. Salva via POST/PATCH
   /api/pets; arquivar usa DELETE /api/pets/:id.
======================================== */

(function ligarMeusPets() {
    const fundo = document.querySelector('#fundo-meus-pets');
    if (!fundo) return;

    const lista = document.querySelector('#lista-meus-pets');
    const vistaLista = document.querySelector('#vista-lista-meus-pets');
    const formulario = document.querySelector('#formulario-meu-pet');
    const mensagem = document.querySelector('#mensagem-meus-pets');
    const tituloFormulario = document.querySelector('#titulo-formulario-pet');
    const erroFormulario = document.querySelector('#erro-formulario-meu-pet');
    const erroFoto = document.querySelector('#erro-foto-meu-pet');
    const previa = document.querySelector('#previa-meu-pet');
    const grade = document.querySelector('#grade-modelos-meu-pet');
    const arquivo = document.querySelector('#arquivo-foto-meu-pet');
    const botaoCarregar = document.querySelector('#carregar-foto-meu-pet');
    const botaoRemoverFoto = document.querySelector('#remover-foto-meu-pet');
    const botaoSemModelo = document.querySelector('#sem-modelo-meu-pet');
    const botaoSalvar = document.querySelector('#salvar-meu-pet');
    const campos = {
        nome: document.querySelector('#nome-meu-pet'),
        especie: document.querySelector('#especie-meu-pet'),
        raca: document.querySelector('#raca-meu-pet'),
        sexo: document.querySelector('#sexo-meu-pet'),
        nascimento: document.querySelector('#nascimento-meu-pet'),
        peso: document.querySelector('#peso-meu-pet'),
        saude: document.querySelector('#saude-meu-pet')
    };

    let pets = [];
    let petEditandoId = null;
    let fotoAtual = null;
    let modeloAtual = null;

    function capitalizarNome(nome) {
        const minusculas = ['de', 'da', 'do', 'das', 'dos', 'e'];
        return String(nome || '').trim().split(/\s+/).filter(Boolean)
            .map((parte, indice) => {
                const baixa = parte.toLocaleLowerCase('pt-BR');
                if (indice > 0 && minusculas.includes(baixa)) return baixa;
                return baixa.charAt(0).toLocaleUpperCase('pt-BR') +
                    baixa.slice(1);
            }).join(' ');
    }

    function mostrarMensagem(texto, sucesso) {
        mensagem.textContent = texto || '';
        mensagem.hidden = !texto;
        mensagem.classList.toggle('mensagem-sucesso', Boolean(sucesso));
    }

    function mostrarErroFormulario(texto) {
        erroFormulario.textContent = texto || '';
        erroFormulario.hidden = !texto;
    }

    function mostrarErroFoto(texto) {
        erroFoto.textContent = texto || '';
        erroFoto.hidden = !texto;
    }

    function atualizarImagem() {
        preencherPreviaPet(previa, fotoAtual, modeloAtual);
        botaoRemoverFoto.hidden = !fotoAtual;
        botaoSemModelo.hidden = !modeloAtual;
        botaoCarregar.textContent = fotoAtual
            ? 'Trocar foto do pet' : 'Carregar foto do pet';
        renderizarGradeModelosPet(
            grade, campos.especie.value, modeloAtual, modelo => {
                modeloAtual = modelo.id;
                if (!campos.raca.value.trim()) {
                    campos.raca.value = modelo.raca;
                }
                atualizarImagem();
            });
    }

    function abrirJanela() {
        fundo.classList.add('aberto');
        fundo.setAttribute('aria-hidden', 'false');
        document.body.classList.add('modal-aberto');
    }

    function fecharJanela() {
        fundo.classList.remove('aberto');
        fundo.setAttribute('aria-hidden', 'true');
        document.body.classList.remove('modal-aberto');
    }

    function mostrarLista() {
        formulario.hidden = true;
        vistaLista.hidden = false;
        mostrarErroFormulario('');
    }

    function detalhePet(pet) {
        const partes = [pet.especie, pet.raca, pet.sexo].filter(Boolean);
        if (pet.peso_kg !== null && pet.peso_kg !== undefined) {
            partes.push(String(pet.peso_kg).replace('.', ',') + ' kg');
        }
        return partes.join(' · ');
    }

    function renderizarLista() {
        lista.replaceChildren();
        if (!pets.length) {
            const vazio = document.createElement('p');
            vazio.className = 'meus-pets-vazio';
            vazio.textContent =
                'Você ainda não cadastrou nenhum pet. ' +
                'Toque em Adicionar pet e escolha a foto ou um ' +
                'modelo pela raça.';
            lista.appendChild(vazio);
            return;
        }

        pets.forEach(pet => {
            const cartao = document.createElement('article');
            cartao.className = 'cartao-meu-pet';

            const foto = document.createElement('div');
            foto.className = 'previa-pet previa-meu-pet-lista';
            preencherPreviaPet(foto, pet.foto_url, pet.avatar_modelo);
            cartao.appendChild(foto);

            const texto = document.createElement('div');
            texto.className = 'texto-meu-pet';
            const nome = document.createElement('strong');
            nome.textContent = capitalizarNome(pet.nome);
            const detalhe = document.createElement('small');
            detalhe.textContent = detalhePet(pet);
            texto.append(nome, document.createTextNode(' '), detalhe);
            cartao.appendChild(texto);

            const acoes = document.createElement('div');
            acoes.className = 'acoes-meu-pet';
            const editar = document.createElement('button');
            editar.type = 'button';
            editar.textContent = 'Editar';
            editar.addEventListener('click', () => abrirFormulario(pet));
            const arquivar = document.createElement('button');
            arquivar.type = 'button';
            arquivar.className = 'arquivar-meu-pet';
            arquivar.textContent = 'Arquivar';
            arquivar.addEventListener('click', () => arquivarPet(pet));
            acoes.append(editar, document.createTextNode(' '), arquivar);
            cartao.appendChild(acoes);

            lista.appendChild(cartao);
        });
    }

    async function carregarPets() {
        lista.replaceChildren();
        const carregando = document.createElement('p');
        carregando.textContent = 'Carregando seus pets…';
        lista.appendChild(carregando);

        const resposta = await fetch(API_BASE_URL + '/api/pets', {
            credentials: 'include'
        });
        if (resposta.status === 401) return false;
        const corpo = await resposta.json().catch(() => ({}));
        if (!resposta.ok) {
            throw new Error(corpo.mensagem ||
                'Não foi possível carregar seus pets agora.');
        }
        pets = Array.isArray(corpo.pets) ? corpo.pets : [];
        renderizarLista();
        document.dispatchEvent(new CustomEvent(
            'dengo:pets-atualizados', { detail: { pets } }));
        return true;
    }

    /* Abre Meus pets: deslogado vai ao login e volta; conta da
       loja não usa esta área como cliente. */
    async function abrirMeusPets() {
        mostrarMensagem('');
        mostrarLista();
        abrirJanela();
        try {
            const sessao = await fetch(API_BASE_URL + '/api/auth/me', {
                credentials: 'include'
            });
            if (!sessao.ok) {
                fecharJanela();
                document.dispatchEvent(
                    new CustomEvent('dengo:abrir-login-meus-pets'));
                return;
            }
            const corpoSessao = await sessao.json().catch(() => ({}));
            const papel = (corpoSessao.cliente || {}).role || 'cliente';
            if (papel !== 'cliente') {
                lista.replaceChildren();
                const aviso = document.createElement('p');
                aviso.className = 'meus-pets-vazio';
                aviso.textContent = papel === 'veterinario'
                    ? 'Esta área é do cliente. Seus pacientes ficam ' +
                      'na Área do veterinário.'
                    : 'Esta área é do cliente. Para ver os pets da ' +
                      'loja, use o Painel da loja.';
                lista.appendChild(aviso);
                document.querySelector('#adicionar-pet').hidden = true;
                return;
            }
            document.querySelector('#adicionar-pet').hidden = false;
            const carregou = await carregarPets();
            if (!carregou) {
                fecharJanela();
                document.dispatchEvent(
                    new CustomEvent('dengo:abrir-login-meus-pets'));
            }
        } catch (erro) {
            console.error('Erro ao abrir Meus pets:', erro);
            mostrarMensagem(
                'Não foi possível carregar seus pets agora. ' +
                'Confira sua conexão e tente novamente.');
            lista.replaceChildren();
        }
    }

    function abrirFormulario(pet) {
        petEditandoId = pet ? pet.id : null;
        tituloFormulario.textContent = pet
            ? 'Editar pet' : 'Adicionar pet';
        campos.nome.value = pet ? (pet.nome || '') : '';
        campos.especie.value = pet ? (pet.especie || '') : '';
        campos.raca.value = pet ? (pet.raca || '') : '';
        campos.sexo.value = pet ? (pet.sexo || '') : '';
        campos.nascimento.value = pet ? (pet.data_nascimento || '') : '';
        campos.peso.value = pet && pet.peso_kg !== null &&
            pet.peso_kg !== undefined ? pet.peso_kg : '';
        campos.saude.value = pet ? (pet.informacoes_saude || '') : '';
        fotoAtual = pet && fotoPetValida(pet.foto_url) ? pet.foto_url : null;
        modeloAtual = pet ? (pet.avatar_modelo || null) : null;
        mostrarErroFormulario('');
        mostrarErroFoto('');
        mostrarMensagem('');
        atualizarImagem();
        vistaLista.hidden = true;
        formulario.hidden = false;
        campos.nome.focus();
    }

    async function arquivarPet(pet) {
        const nome = capitalizarNome(pet.nome);
        if (!window.confirm(
            'Arquivar ' + nome + '? Ele sai da sua lista, ' +
            'mas o histórico de agendamentos continua.')) return;
        mostrarMensagem('');
        try {
            const resposta = await fetch(
                API_BASE_URL + '/api/pets/' + encodeURIComponent(pet.id),
                { method: 'DELETE', credentials: 'include' });
            const corpo = await resposta.json().catch(() => ({}));
            if (!resposta.ok) {
                throw new Error(corpo.mensagem ||
                    'Não foi possível arquivar o pet agora.');
            }
            pets = pets.filter(item => String(item.id) !== String(pet.id));
            renderizarLista();
            document.dispatchEvent(new CustomEvent(
                'dengo:pets-atualizados', { detail: { pets } }));
            mostrarMensagem(nome + ' arquivado.', true);
        } catch (erro) {
            console.error('Erro ao arquivar pet:', erro);
            mostrarMensagem(erro.message);
        }
    }

    botaoCarregar.addEventListener('click', () => arquivo.click());
    arquivo.addEventListener('change', async () => {
        const escolhido = arquivo.files && arquivo.files[0];
        arquivo.value = '';
        if (!escolhido) return;
        mostrarErroFoto('');
        try {
            fotoAtual = await comprimirFotoPet(escolhido);
            atualizarImagem();
        } catch (erro) {
            console.error('Erro ao preparar foto do pet:', erro);
            mostrarErroFoto(
                'Não foi possível usar esta foto. Tente outra imagem ' +
                'JPEG, PNG ou WebP — o restante continua preenchido.');
        }
    });
    botaoRemoverFoto.addEventListener('click', () => {
        fotoAtual = null;
        atualizarImagem();
    });
    botaoSemModelo.addEventListener('click', () => {
        modeloAtual = null;
        atualizarImagem();
    });
    campos.especie.addEventListener('change', atualizarImagem);

    document.querySelector('#adicionar-pet')
        .addEventListener('click', () => abrirFormulario(null));
    document.querySelector('#cancelar-meu-pet')
        .addEventListener('click', mostrarLista);
    document.querySelector('#fechar-meus-pets')
        .addEventListener('click', fecharJanela);
    fundo.addEventListener('click', evento => {
        if (evento.target === fundo) fecharJanela();
    });
    document.addEventListener('keydown', evento => {
        if (evento.key === 'Escape' && fundo.classList.contains('aberto')) {
            fecharJanela();
        }
    });

    const botaoClube = document.querySelector('#abrir-meus-pets-clube');
    if (botaoClube) botaoClube.addEventListener('click', abrirMeusPets);
    document.addEventListener('dengo:abrir-meus-pets', abrirMeusPets);

    formulario.addEventListener('submit', async evento => {
        evento.preventDefault();
        mostrarErroFormulario('');

        const nome = campos.nome.value.trim();
        const especie = campos.especie.value;
        if (!nome || !especie) {
            mostrarErroFormulario(
                'Informe o nome e a espécie do pet para salvar.');
            (!nome ? campos.nome : campos.especie).focus();
            return;
        }

        const dados = {
            nome,
            especie,
            raca: campos.raca.value.trim() || null,
            sexo: campos.sexo.value || null,
            data_nascimento: campos.nascimento.value || null,
            peso_kg: campos.peso.value === ''
                ? null : Number(String(campos.peso.value).replace(',', '.')),
            informacoes_saude: campos.saude.value.trim() || null,
            foto_url: fotoAtual,
            avatar_modelo: modeloAtual
        };

        botaoSalvar.disabled = true;
        botaoSalvar.textContent = 'Salvando…';
        try {
            const editando = petEditandoId !== null;
            const resposta = await fetch(
                API_BASE_URL + '/api/pets' +
                    (editando
                        ? '/' + encodeURIComponent(petEditandoId) : ''),
                {
                    method: editando ? 'PATCH' : 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    credentials: 'include',
                    body: JSON.stringify(dados)
                });
            const corpo = await resposta.json().catch(() => ({}));
            if (resposta.status === 401) {
                fecharJanela();
                document.dispatchEvent(
                    new CustomEvent('dengo:abrir-login-meus-pets'));
                return;
            }
            if (!resposta.ok) {
                // Erro da API sem apagar nada do que foi digitado.
                mostrarErroFormulario(corpo.mensagem ||
                    'Não foi possível salvar o pet agora. ' +
                    'Confira os dados e tente novamente.');
                return;
            }

            const salvo = corpo.pet;
            if (salvo) {
                const indice = pets.findIndex(
                    item => String(item.id) === String(salvo.id));
                if (indice >= 0) pets[indice] = salvo;
                else pets.push(salvo);
            }
            mostrarLista();
            renderizarLista();
            document.dispatchEvent(new CustomEvent(
                'dengo:pets-atualizados', { detail: { pets } }));
            mostrarMensagem(
                capitalizarNome(nome) + ' salvo na sua conta.', true);
        } catch (erro) {
            console.error('Erro ao salvar pet:', erro);
            mostrarErroFormulario(
                'Não foi possível conectar ao servidor. ' +
                'Seus dados continuam aqui — tente salvar de novo.');
        } finally {
            botaoSalvar.disabled = false;
            botaoSalvar.textContent = 'Salvar pet';
        }
    });
})();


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

    // Token do link de recuperação recebido por e-mail.
    // Fica só na memória desta página: nunca é guardado em
    // localStorage nem em cookie pelo site.
    let tokenRecuperacao = '';

    // Guarda o estado de autenticação do cliente.
    let clienteAutenticado = false;
    let clienteSessao = null;

    // Quando o checkout pede login, voltamos para ele em vez de
    // redirecionar para a área do cliente.
    let retornoCheckout = false;
    let retornoAgendamento = false;
    let retornoMeusPets = false;

    // Guarda o papel da conta: cliente, funcionario, dono ou veterinario.
    // Backend sem papel é tratado como cliente, como antes.
    let papelCliente = 'cliente';

    // Descobre para qual área cada papel deve ir após o login.
    function paginaDaArea(papel) {
        if (papel === 'dono') return 'dono/dono.html';
        if (papel === 'funcionario') return 'funcionario/funcionario.html';
        if (papel === 'veterinario') return 'veterinario/veterinario.html';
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

            <div class="linha-esqueci-senha">
                <button type="button" class="link-esqueci-senha" id="abrir-esqueci-senha">
                    Esqueci minha senha
                </button>
            </div>

            <button type="submit" class="botao-cadastro-clube">
                Entrar na minha conta
                <span aria-hidden="true"><svg class="icone-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M7 17L17 7"/><path d="M8 7h9v9"/></svg></span>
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

        document.getElementById('abrir-esqueci-senha')
            .addEventListener('click', () => {
                // Leva o e-mail já digitado no login, se houver.
                const campoEmailLogin =
                    document.getElementById('email-login-clube');
                mostrarEsqueciSenha(
                    campoEmailLogin ? campoEmailLogin.value.trim() : '');
            });
    }

    // Exibe a tela de pedir o link de recuperação de senha.
    function mostrarEsqueciSenha(emailJaDigitado = '') {
        modoAtual = 'esqueci-senha';
        limparMensagem();

        tituloCadastro.textContent = 'Recuperar sua senha';
        textoCadastro.textContent =
            'Informe o e-mail da sua conta e enviaremos um link ' +
            'para você criar uma nova senha.';

        formulario.innerHTML = `
            <div class="campo-modal-clube">
                <label for="email-recuperacao-clube">E-mail</label>
                <input
                    type="email"
                    id="email-recuperacao-clube"
                    name="email"
                    placeholder="seuemail@exemplo.com"
                    autocomplete="email"
                    required
                >
            </div>

            <button type="submit" class="botao-cadastro-clube">
                Enviar link de recuperação
                <span aria-hidden="true"><svg class="icone-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M7 17L17 7"/><path d="M8 7h9v9"/></svg></span>
            </button>
        `;

        // O e-mail vem do que a pessoa digitou: entra como
        // valor do campo, nunca como HTML.
        const campoEmail =
            document.getElementById('email-recuperacao-clube');
        campoEmail.value = emailJaDigitado;

        acesso.innerHTML = `
            <span>Lembrou a senha?</span>

            <button type="button" id="voltar-login-clube">
                Entrar na minha conta
            </button>
        `;

        document.getElementById('voltar-login-clube')
            .addEventListener('click', () => {
                const email = campoEmail.value.trim();
                mostrarLogin();
                const campoEmailLogin =
                    document.getElementById('email-login-clube');
                if (campoEmailLogin) campoEmailLogin.value = email;
            });

        campoEmail.focus();
    }

    // Exibe a tela de criar a nova senha (link do e-mail).
    function mostrarRedefinirSenha() {
        modoAtual = 'redefinir-senha';
        limparMensagem();

        tituloCadastro.textContent = 'Criar nova senha';
        textoCadastro.textContent =
            'Escolha uma nova senha para a sua conta. ' +
            'Depois é só entrar com ela.';

        formulario.innerHTML = `
            <div class="campo-modal-clube">
                <label for="nova-senha-clube">Nova senha</label>
                <input
                    type="password"
                    id="nova-senha-clube"
                    name="nova-senha"
                    placeholder="Crie uma senha"
                    autocomplete="new-password"
                    minlength="8"
                    required
                >
                <small class="dica-campo-clube">
                    Use pelo menos 8 caracteres, como no cadastro.
                </small>
            </div>

            <div class="campo-modal-clube">
                <label for="confirmar-nova-senha-clube">Confirmar nova senha</label>
                <input
                    type="password"
                    id="confirmar-nova-senha-clube"
                    name="confirmar-nova-senha"
                    placeholder="Digite novamente sua senha"
                    autocomplete="new-password"
                    minlength="8"
                    required
                >
            </div>

            <button type="submit" class="botao-cadastro-clube">
                Salvar nova senha
                <span aria-hidden="true"><svg class="icone-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M7 17L17 7"/><path d="M8 7h9v9"/></svg></span>
            </button>
        `;

        acesso.innerHTML = `
            <span>O link expirou ou já foi usado?</span>

            <button type="button" id="pedir-novo-link-clube">
                Pedir um novo link
            </button>
        `;

        document.getElementById('pedir-novo-link-clube')
            .addEventListener('click', () => mostrarEsqueciSenha());

        document.getElementById('nova-senha-clube').focus();
    }

    // O token já saiu da barra de endereço ao ser lido, no
    // topo deste arquivo (TOKENS_LINK_EMAIL). Esta função é
    // só uma rede de segurança para qualquer resíduo.
    function limparParametroRecuperacao() {
        const url = new URL(window.location.href);
        let mudou = false;
        ['redefinir-senha', 'verificar-email', 'confirmar-presenca',
            'newsletter-confirmar', 'newsletter-descadastrar']
            .forEach(nome => {
                if (url.searchParams.has(nome)) {
                    url.searchParams.delete(nome);
                    mudou = true;
                }
            });
        if (mudou) window.history.replaceState(null, '', url);
    }

    /* ---------- Segurança da conta (pacote de segurança) ----------
       Contrato exato do backend (ver
       docs/seguranca-frontend-ci.md):
       - POST /api/auth/verificar-email { token }
         (link ?verificar-email=)
       - POST /api/auth/reenviar-verificacao-email
         (autenticado)
       - POST /api/newsletter/confirmar { token }
         (link ?newsletter-confirmar=)
       - POST /api/newsletter/descadastrar { token }
         (link ?newsletter-descadastrar=) */

    async function chamarRotaSeguranca(rota, corpo) {
        const resposta = await fetch(API_BASE_URL + rota, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify(corpo || {})
        });
        const resultado = await resposta.json().catch(() => ({}));
        if (resposta.ok) return resultado;
        const erro = new Error(
            resultado.mensagem ||
            'Não foi possível concluir agora. Tente novamente.');
        erro.status = resposta.status;
        throw erro;
    }

    // Tela simples de aviso dentro da janela do Clube, com
    // um botão de ação opcional (confirmar, entrar, fechar).
    function mostrarAvisoSeguranca(titulo, texto, rotuloBotao, aoClicar) {
        modoAtual = 'aviso-seguranca';
        limparMensagem();
        tituloCadastro.textContent = titulo;
        textoCadastro.textContent = texto;
        formulario.innerHTML = '';
        acesso.innerHTML = '';
        if (rotuloBotao) {
            const botao = document.createElement('button');
            botao.type = 'button';
            botao.className = 'botao-cadastro-clube';
            botao.textContent = rotuloBotao;
            botao.addEventListener('click', () => {
                if (typeof aoClicar === 'function') aoClicar(botao);
            });
            formulario.appendChild(botao);
            botao.focus();
        }
    }

    // Aviso de e-mail não verificado: aparece sem travar a
    // loja (dá para fechar e continuar comprando) e oferece
    // o reenvio do link para quem está logado.
    let avisoVerificacaoFechado = false;

    function removerAvisoVerificacao() {
        const aviso = document.getElementById('aviso-verificar-email');
        if (aviso) aviso.remove();
    }

    function atualizarAvisoVerificacao(cliente) {
        if (avisoVerificacaoFechado ||
            !emailNaoVerificado(cliente) ||
            (cliente.role && cliente.role !== 'cliente')) {
            if (!emailNaoVerificado(cliente)) removerAvisoVerificacao();
            return;
        }
        if (document.getElementById('aviso-verificar-email')) return;

        const aviso = document.createElement('div');
        aviso.id = 'aviso-verificar-email';
        aviso.className = 'aviso-verificar-email';
        aviso.setAttribute('role', 'status');

        const texto = document.createElement('p');
        texto.textContent =
            'Seu e-mail ainda não foi verificado. Confirme pelo ' +
            'link que enviamos para proteger sua conta — você ' +
            'pode continuar usando a loja normalmente.';
        aviso.appendChild(texto);

        const botaoReenviar = document.createElement('button');
        botaoReenviar.type = 'button';
        botaoReenviar.className = 'botao-reenviar-verificacao';
        botaoReenviar.textContent = 'Reenviar link de verificação';
        botaoReenviar.addEventListener('click', async () => {
            botaoReenviar.disabled = true;
            try {
                await chamarRotaSeguranca(
                    '/api/auth/reenviar-verificacao-email', {});
                texto.textContent =
                    'Se sua conta ainda precisar de verificação, ' +
                    'enviamos um novo link para o seu e-mail. ' +
                    'Confira também a caixa de spam.';
                botaoReenviar.remove();
            } catch (erro) {
                texto.textContent = erro.status === 429
                    ? 'Muitos pedidos em pouco tempo. Aguarde ' +
                        'alguns minutos e tente de novo.'
                    : 'Não foi possível reenviar agora. Tente ' +
                        'novamente em instantes ou fale com a loja ' +
                        'pelo WhatsApp.';
                botaoReenviar.disabled = false;
            }
        });
        aviso.appendChild(botaoReenviar);

        const botaoFecharAviso = document.createElement('button');
        botaoFecharAviso.type = 'button';
        botaoFecharAviso.className = 'botao-fechar-aviso-verificacao';
        botaoFecharAviso.setAttribute('aria-label', 'Fechar aviso');
        botaoFecharAviso.innerHTML =
            '<svg class="icone-svg" viewBox="0 0 24 24" fill="none" ' +
            'stroke="currentColor" stroke-width="2" ' +
            'stroke-linecap="round" aria-hidden="true" ' +
            'focusable="false"><path d="M6 6l12 12M18 6L6 18"/></svg>';
        botaoFecharAviso.addEventListener('click', () => {
            avisoVerificacaoFechado = true;
            removerAvisoVerificacao();
        });
        aviso.appendChild(botaoFecharAviso);

        document.body.appendChild(aviso);
    }

    // Quem já está cadastrado/logado não vê cadastro de novo:
    // recebe uma saudação e o caminho para a sua página.
    function mostrarSaudacaoJaCadastrado() {
        modoAtual = 'ja-cadastrado';
        limparMensagem();

        const nome = nomeExibicao(
            clienteSessao?.full_name || clienteSessao?.nome || '');
        const primeiroNome = nome ? nome.split(/\s+/)[0] : '';
        const daLoja = papelCliente === 'dono' ||
            papelCliente === 'funcionario';
        const ehVeterinario = papelCliente === 'veterinario';

        tituloCadastro.textContent = primeiroNome
            ? `Olá, ${primeiroNome}!`
            : 'Olá!';
        textoCadastro.textContent =
            'Você já está cadastrado. Quer ir para a sua página?';

        formulario.innerHTML = `
            <a class="botao-cadastro-clube botao-ir-minha-pagina"
               href="${paginaDaArea(papelCliente)}">
                ${ehVeterinario ? 'Ir para a Área do veterinário' : daLoja ? 'Ir para o Painel da loja' : 'Ir para o Meu Clube'}
                <span aria-hidden="true"><svg class="icone-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M7 17L17 7"/><path d="M8 7h9v9"/></svg></span>
            </a>
            <button type="button" class="botao-ficar-pagina"
                    id="ficar-nesta-pagina">
                Ficar nesta página
            </button>
        `;

        acesso.innerHTML = '';

        document.getElementById('ficar-nesta-pagina')
            .addEventListener('click', fecharModalClube);
        formulario.querySelector('.botao-ir-minha-pagina').focus();
    }

    // Abre a janela de cadastro. Quem chama pode pedir para
    // abrir direto em outra tela (login, recuperação...).
    function abrirModalClube(abrirEm) {
        if (typeof abrirEm === 'function') {
            abrirEm();
        } else {
            mostrarCadastro();
        }

        modalClube.classList.add('ativo');
        modalClube.setAttribute('aria-hidden', 'false');

        document.body.classList.add('modal-clube-aberto');

        // Abrindo direto numa tela (ex.: nova senha pelo link
        // do e-mail), o foco já foi para o primeiro campo.
        if (typeof abrirEm !== 'function') {
            botaoFechar.focus();
        }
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
        veterinario: 'Veterinário',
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

    function fecharMenuPerfil() {
        if (!menuPerfilHeader) return;
        menuPerfilHeader.hidden = true;
        if (botaoPerfilHeader) {
            botaoPerfilHeader.setAttribute('aria-expanded', 'false');
        }
    }

    function mostrarPerfilHeader(cliente) {
        const nomeCompleto = nomeExibicao(cliente.full_name || cliente.nome || '');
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
        const ehVeterinario = papelCliente === 'veterinario';
        linkPainel.hidden = !daLoja;
        if (daLoja) linkPainel.href = paginaDaArea(papelCliente);
        // Veterinário vê só a área dele: sem Painel da loja nem Clube.
        const linkVeterinario =
            document.getElementById('link-area-veterinario');
        if (linkVeterinario) {
            linkVeterinario.hidden = !ehVeterinario;
            linkVeterinario.href = paginaDaArea('veterinario');
        }
        document.getElementById('link-meu-clube-perfil').hidden =
            daLoja || ehVeterinario;
        document.getElementById('link-meus-pedidos-perfil').hidden =
            daLoja || ehVeterinario;
        document.getElementById('link-meu-clube-perfil')
            .addEventListener('click', () => {
                fecharMenuPerfil();
                window.location.href = paginaDaArea('cliente');
            });

        document.getElementById('link-meus-pets-perfil').hidden =
            daLoja || ehVeterinario;

        if (botaoEntrarHeader) botaoEntrarHeader.hidden = true;
        if (perfilHeader) perfilHeader.hidden = false;
        fecharMenuPerfil();
    }

    function esconderPerfilHeader() {
        clienteAutenticado = false;
        clienteSessao = null;
        removerAvisoVerificacao();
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

        document.getElementById('link-meu-clube-perfil')
            .addEventListener('click', () => {
                fecharMenuPerfil();
                window.location.href = paginaDaArea('cliente');
            });

        document.getElementById('link-meus-pets-perfil')
            .addEventListener('click', () => {
                fecharMenuPerfil();
                document.dispatchEvent(
                    new CustomEvent('dengo:abrir-meus-pets'));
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
                return null;
            }

            const resultado = await resposta.json();
            const cliente = resultado.cliente || {};

            clienteAutenticado = true;
            clienteSessao = cliente;
            papelCliente = cliente.role || 'cliente';
            mostrarPerfilHeader(cliente);
            atualizarAvisoVerificacao(cliente);
            return cliente;
        } catch (erro) {
            esconderPerfilHeader();
            console.error('Erro ao verificar a sessão do cliente:', erro);
            return null;
        }
    }

    // Checkout (loja/pedidos.js) pede para abrir o login e
    // avisa que, depois de entrar, deve voltar para a compra.
    document.addEventListener('dengo:abrir-login-checkout', () => {
        retornoCheckout = true;
        abrirModalClube();
        mostrarLogin();
    });

    // Agendamento pede login e volta para a janela de
    // agendamento com as escolhas preservadas.
    document.addEventListener('dengo:abrir-login-agendamento', () => {
        retornoAgendamento = true;
        abrirModalClube();
        mostrarLogin();
    });

    // Meus pets pede login e volta para a área de pets.
    document.addEventListener('dengo:abrir-login-meus-pets', () => {
        retornoMeusPets = true;
        abrirModalClube();
        mostrarLogin();
    });

    // Configura os botões de abertura e fechamento.
    botaoAbrir.addEventListener('click', async () => {
        // Confere a sessão na hora do clique: quem já está
        // cadastrado vê a saudação, não o cadastro de novo.
        if (!clienteAutenticado) await verificarSessaoCliente();
        if (clienteAutenticado) {
            abrirModalClube(mostrarSaudacaoJaCadastrado);
        } else {
            abrirModalClube();
        }
    });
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

    // Chegada pelos links enviados por e-mail. Os tokens já
    // foram lidos e removidos da URL no topo do arquivo;
    // aqui eles vivem só na memória desta página.
    const tokenDaUrl = TOKENS_LINK_EMAIL['redefinir-senha'] || '';
    const tokenVerificarEmail =
        TOKENS_LINK_EMAIL['verificar-email'] || '';
    const tokenConfirmarNewsletter =
        TOKENS_LINK_EMAIL['newsletter-confirmar'] || '';
    const tokenDescadastrarNewsletter =
        TOKENS_LINK_EMAIL['newsletter-descadastrar'] || '';
    const tokenConfirmarPresenca =
        TOKENS_LINK_EMAIL['confirmar-presenca'] || '';
    const chegouPorLinkEmail = Boolean(
        tokenDaUrl || tokenVerificarEmail || tokenConfirmarPresenca ||
        tokenConfirmarNewsletter || tokenDescadastrarNewsletter);

    if (tokenConfirmarPresenca) {
        /* Link do lembrete de WhatsApp (?confirmar-presenca=):
           o token já saiu da URL no topo do arquivo e fica só
           na memória. A confirmação acontece no toque da
           pessoa (POST /api/confirmacao-presenca), para
           leitores automáticos de link não confirmarem
           presença sozinhos. Repetir é seguro: o servidor
           confirma uma vez só. */
        abrirModalClube(() => mostrarAvisoSeguranca(
            'Confirmar presença na consulta?',
            'Ao confirmar, avisamos o veterinário e a loja de ' +
            'que você vem. Se precisar remarcar ou cancelar, ' +
            'fale com a Dengo de Pata pelo WhatsApp.',
            'Confirmar presença',
            async botao => {
                botao.disabled = true;
                botao.textContent = 'Confirmando…';
                try {
                    const resultado = await chamarRotaSeguranca(
                        '/api/confirmacao-presenca',
                        { token: tokenConfirmarPresenca });
                    mostrarAvisoSeguranca(
                        'Presença confirmada!',
                        (resultado && resultado.mensagem) ||
                        'Obrigado! O veterinário e a loja já foram ' +
                        'avisados. Até logo — presencial no ' +
                        'Shopping Barra ou pelo link da teleconsulta.',
                        'Fechar',
                        () => fecharModalClube());
                } catch (erro) {
                    mostrarAvisoSeguranca(
                        'Não foi possível confirmar',
                        erro.status === 404 || erro.status === 405
                            ? 'A confirmação por link ainda não está ' +
                                'disponível. Confirme pelo botão do ' +
                                'lembrete no WhatsApp ou fale com a loja.'
                            : 'Este link pode ter expirado ou a ' +
                                'consulta já ter sido cancelada. ' +
                                'Confira no seu Clube ou fale com a ' +
                                'Dengo de Pata pelo WhatsApp.',
                        'Fechar',
                        () => fecharModalClube());
                }
            }));
    } else if (tokenVerificarEmail) {
        // Verificação de e-mail: acontece ao abrir o link.
        abrirModalClube(() => mostrarAvisoSeguranca(
            'Verificando seu e-mail…',
            'Só um instante: estamos confirmando o link que ' +
            'você recebeu.'));
        chamarRotaSeguranca(
            '/api/auth/verificar-email',
            { token: tokenVerificarEmail }
        ).then(async () => {
            avisoVerificacaoFechado = false;
            removerAvisoVerificacao();
            const cliente = await verificarSessaoCliente();
            mostrarAvisoSeguranca(
                'E-mail verificado!',
                'Sua conta está confirmada. Obrigado por ' +
                'proteger seu cadastro na Dengo de Pata.',
                cliente
                    ? (papelCliente === 'veterinario'
                        ? 'Ir para a Área do veterinário'
                        : papelCliente === 'dono' ||
                            papelCliente === 'funcionario'
                            ? 'Ir para o Painel da loja'
                            : 'Ir para o Meu Clube')
                    : 'Entrar na minha conta',
                () => {
                    if (cliente) {
                        window.location.href = paginaDaArea(papelCliente);
                    } else {
                        mostrarLogin();
                    }
                });
        }).catch(erro => {
            mostrarAvisoSeguranca(
                'Não foi possível verificar',
                (erro.status === 404 || erro.status === 405
                    ? 'A verificação por link ainda não está ' +
                        'disponível. Entre na sua conta e, se o ' +
                        'aviso aparecer, peça um novo link por lá.'
                    : 'Este link pode ter expirado ou já ter ' +
                        'sido usado. Entre na sua conta e peça ' +
                        'um novo link de verificação no aviso ' +
                        'que aparece na página.'),
                'Entrar na minha conta',
                () => mostrarLogin());
        });
    } else if (tokenConfirmarNewsletter ||
        tokenDescadastrarNewsletter) {
        /* Newsletter: a confirmação/descadastro só acontece
           no clique da pessoa — leitores automáticos de
           e-mail que pré-abrem links não inscrevem nem
           descadastram ninguém sozinhos. */
        const descadastrando = Boolean(tokenDescadastrarNewsletter);
        const tokenNewsletter = descadastrando
            ? tokenDescadastrarNewsletter
            : tokenConfirmarNewsletter;
        abrirModalClube(() => mostrarAvisoSeguranca(
            descadastrando
                ? 'Descadastrar da newsletter?'
                : 'Confirmar sua inscrição?',
            descadastrando
                ? 'Ao confirmar, você deixa de receber as ' +
                    'novidades da Dengo de Pata por e-mail. ' +
                    'Sua conta e seus pedidos não são afetados.'
                : 'Ao confirmar, você passa a receber as ' +
                    'novidades e ofertas da Dengo de Pata ' +
                    'por e-mail. Dá para descadastrar quando ' +
                    'quiser pelo link no fim de cada mensagem.',
            descadastrando
                ? 'Confirmar descadastro'
                : 'Confirmar inscrição',
            async botao => {
                botao.disabled = true;
                try {
                    await chamarRotaSeguranca(
                        descadastrando
                            ? '/api/newsletter/descadastrar'
                            : '/api/newsletter/confirmar',
                        { token: tokenNewsletter });
                    mostrarAvisoSeguranca(
                        descadastrando
                            ? 'Descadastro confirmado'
                            : 'Inscrição confirmada!',
                        descadastrando
                            ? 'Você não receberá mais a newsletter ' +
                                'neste e-mail. Se mudar de ideia, ' +
                                'é só se inscrever de novo no site.'
                            : 'Pronto: você receberá as novidades ' +
                                'da Dengo de Pata neste e-mail.',
                        'Fechar',
                        () => fecharModalClube());
                } catch (erro) {
                    mostrarAvisoSeguranca(
                        'Não foi possível concluir',
                        'Este link pode ter expirado ou já ter ' +
                        'sido usado. Se precisar, inscreva-se ' +
                        'novamente no site ou fale com a loja ' +
                        'pelo WhatsApp.',
                        'Fechar',
                        () => fecharModalClube());
                }
            }));
    } else if (tokenDaUrl) {
        tokenRecuperacao = tokenDaUrl;
        abrirModalClube(mostrarRedefinirSenha);
    }

    // A Central devolve para cá quando a sessão não é
    // reconhecida: abre o login já explicando o motivo.
    const sessaoNaoReconhecida = new URLSearchParams(
        window.location.search).get('sessao') === 'nao-reconhecida';

    if (sessaoNaoReconhecida && !chegouPorLinkEmail) {
        abrirModalClube();
        mostrarLogin();
        mostrarMensagem(
            'Sua sessão não foi reconhecida neste navegador. ' +
            'Entre novamente; se continuar acontecendo, permita ' +
            'os cookies deste site.'
        );
    }

    // Configura o botão de login da tela inicial.
    const botaoLoginInicial = document.getElementById('abrir-login-clube');

    if (botaoLoginInicial) {
        botaoLoginInicial.addEventListener('click', mostrarLogin);
    }

    // Envia os dados do cadastro ou login para a API.
    formulario.addEventListener('submit', async evento => {
        evento.preventDefault();
        limparMensagem();

        if (modoAtual === 'ja-cadastrado' ||
            modoAtual === 'aviso-seguranca') return;

        const cadastrando = modoAtual === 'cadastro';

        // Recuperação de senha: pedir o link por e-mail.
        // A resposta é sempre genérica, exista a conta ou
        // não, para não revelar quais e-mails têm cadastro.
        // Em erro, o e-mail digitado continua no campo.
        if (modoAtual === 'esqueci-senha') {
            const email = document
                .getElementById('email-recuperacao-clube').value.trim();
            const botaoEnviar =
                formulario.querySelector('button[type="submit"]');
            if (botaoEnviar) botaoEnviar.disabled = true;

            try {
                const resposta = await fetch(
                    `${API_BASE_URL}/api/auth/esqueci-senha`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        credentials: 'include',
                        body: JSON.stringify({ email })
                    });

                const resultado = await resposta.json().catch(() => ({}));

                if (!resposta.ok) {
                    mostrarMensagem(
                        resultado.mensagem || resultado.erro ||
                        'Não foi possível enviar agora. Confira o e-mail e tente novamente.'
                    );
                    return;
                }

                mostrarMensagem(
                    'Se houver uma conta com esse e-mail, você receberá ' +
                    'um link para redefinir sua senha. Confira também a ' +
                    'caixa de spam ou lixo eletrônico.',
                    true
                );
            } catch (erro) {
                mostrarMensagem(
                    'Não foi possível conectar ao servidor. ' +
                    'Confira sua conexão e tente novamente.'
                );
                console.error('Erro ao pedir recuperação de senha:', erro);
            } finally {
                if (botaoEnviar) botaoEnviar.disabled = false;
            }
            return;
        }

        // Recuperação de senha: salvar a nova senha usando
        // o token do link recebido por e-mail.
        if (modoAtual === 'redefinir-senha') {
            const senha =
                document.getElementById('nova-senha-clube').value;
            const confirmarSenha = document
                .getElementById('confirmar-nova-senha-clube').value;

            // Mesma validação do cadastro.
            if (senha.length < 8) {
                mostrarMensagem('A senha precisa ter pelo menos 8 caracteres.');
                return;
            }

            if (senha !== confirmarSenha) {
                mostrarMensagem('As senhas não são iguais. Confira e tente novamente.');
                return;
            }

            if (!tokenRecuperacao) {
                mostrarMensagem(
                    'Este link de recuperação não é válido. ' +
                    'Peça um novo link abaixo.'
                );
                return;
            }

            const botaoEnviar =
                formulario.querySelector('button[type="submit"]');
            if (botaoEnviar) botaoEnviar.disabled = true;

            try {
                const resposta = await fetch(
                    `${API_BASE_URL}/api/auth/redefinir-senha`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        credentials: 'include',
                        body: JSON.stringify({
                            token: tokenRecuperacao,
                            nova_senha: senha
                        })
                    });

                const resultado = await resposta.json().catch(() => ({}));

                if (!resposta.ok) {
                    // Mensagem da API (token expirado/usado etc.)
                    // entra como texto, nunca como HTML. A tela
                    // já oferece pedir um novo link logo abaixo.
                    mostrarMensagem(
                        (resultado.mensagem || resultado.erro ||
                            'Não foi possível redefinir a senha com este link.') +
                        ' Se precisar, peça um novo link abaixo.'
                    );
                    return;
                }

                tokenRecuperacao = '';
                limparParametroRecuperacao();
                mostrarLogin();
                mostrarMensagem(
                    'Senha redefinida com sucesso! ' +
                    'Agora entre com a sua nova senha.',
                    true
                );
            } catch (erro) {
                mostrarMensagem(
                    'Não foi possível conectar ao servidor. ' +
                    'Confira sua conexão e tente novamente.'
                );
                console.error('Erro ao redefinir a senha:', erro);
            } finally {
                if (botaoEnviar) botaoEnviar.disabled = false;
            }
            return;
        }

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

        const botaoEnviarAuth =
            formulario.querySelector('button[type="submit"]');
        if (botaoEnviarAuth) botaoEnviarAuth.disabled = true;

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

            const resultado = await resposta.json().catch(() => ({}));

            if (!resposta.ok) {
                /* Cadastro com resposta genérica: nunca dizemos
                   se o e-mail/CPF já tem conta (isso vazaria
                   quem é cliente da loja). Erros de validação
                   dos próprios dados continuam aparecendo. */
                const textoErro = resultado.mensagem || '';
                if (cadastrando && resposta.status === 409 &&
                    resultado.codigo === 'cadastro_nao_concluido') {
                    mostrarMensagem(
                        'Não foi possível concluir com esses dados. ' +
                        'Se você já tiver conta, entre com seu ' +
                        'e-mail; se acabou de se cadastrar, confira ' +
                        'sua caixa de entrada para verificar o e-mail.'
                    );
                    return;
                }
                mostrarMensagem(
                    textoErro || 'Não foi possível concluir a operação.'
                );
                return;
            }

            /* Cadastro 201 traz cliente (com email_verificado)
               e verificacao_email { status, enviado }. Se um
               dia vier sem cliente, não fingimos login. */
            if (cadastrando && !resultado.cliente) {
                const emailDigitado = dados.email;
                mostrarLogin();
                const campoEmailLogin =
                    document.getElementById('email-login-clube');
                if (campoEmailLogin) campoEmailLogin.value = emailDigitado;
                mostrarMensagem(
                    'Recebemos seu cadastro. Se os dados estiverem ' +
                    'corretos, enviamos um link de verificação ' +
                    'para o seu e-mail — confira também a caixa ' +
                    'de spam. Depois de verificar, entre por aqui. ' +
                    'Se você já tiver conta, é só entrar.',
                    true
                );
                return;
            }

            const verificacaoEmail = cadastrando
                ? resultado.verificacao_email : null;
            mostrarMensagem(
                cadastrando
                    ? (emailNaoVerificado(resultado.cliente) &&
                        verificacaoEmail &&
                        verificacaoEmail.enviado === false
                        ? 'Conta criada! O envio do link de ' +
                            'verificação está indisponível agora; ' +
                            'peça um novo link no aviso da página. ' +
                            'Estamos preparando seu Clube Dengo...'
                        : emailNaoVerificado(resultado.cliente)
                            ? 'Conta criada! Enviamos um link de ' +
                                'verificação para o seu e-mail. ' +
                                'Estamos preparando seu Clube Dengo...'
                            : 'Conta criada com sucesso! Estamos preparando seu Clube Dengo...')
                    : 'Login realizado com sucesso! Estamos preparando seu Clube Dengo...',
                true
            );

            // Atualiza o estado de autenticação.
            clienteAutenticado = true;
            clienteSessao = resultado.cliente || null;
            papelCliente = resultado.cliente?.role || 'cliente';

            // Confirma que o navegador guardou a sessão antes
            // de redirecionar. Se o cookie tiver sido bloqueado
            // (cookie de terceiros), avisa em vez de fechar a
            // janela e voltar sem login e sem explicação.
            const sessaoConfirmada = await verificarSessaoCliente();
            if (!sessaoConfirmada) {
                clienteAutenticado = false;
                clienteSessao = null;
                mostrarMensagem(
                    'Seu login foi aceito, mas o navegador não ' +
                    'guardou a sessão. Tente pelo endereço oficial ' +
                    'da loja ou permita os cookies deste site e ' +
                    'entre novamente.'
                );
                return;
            }

            // Voltando para o checkout: fecha o login e avisa a
            // lojinha, sem sair da página. Só cliente compra;
            // dono/funcionário seguem para a Central do lojista.
            if (retornoAgendamento && papelCliente === 'cliente') {
                retornoAgendamento = false;
                fecharModalClube();
                verificarSessaoCliente();
                document.dispatchEvent(
                    new CustomEvent('dengo:login-agendamento-concluido'));
                return;
            }

            if (retornoMeusPets && papelCliente === 'cliente') {
                retornoMeusPets = false;
                fecharModalClube();
                verificarSessaoCliente();
                document.dispatchEvent(
                    new CustomEvent('dengo:abrir-meus-pets'));
                return;
            }
            retornoMeusPets = false;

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
        } finally {
            if (botaoEnviarAuth) botaoEnviarAuth.disabled = false;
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

/* Preferências de cookies (rodapé): abre o diálogo que explica
   o único cookie do site, o de sessão do login. */
(function ligarPreferenciasCookies() {
    const botao = document.getElementById('preferencias-cookies');
    const dialogo = document.getElementById('dialogo-cookies');
    if (!botao || !dialogo) return;

    botao.addEventListener('click', () => {
        if (typeof dialogo.showModal === 'function') {
            dialogo.showModal();
        } else {
            dialogo.setAttribute('open', '');
        }
    });

    dialogo.addEventListener('click', evento => {
        if (evento.target === dialogo ||
            evento.target.closest('[data-fechar-cookies]')) {
            dialogo.close();
        }
    });
})();


/* Consulta na tabela/painel pelo menor valor dos veterinários:
   carrega a lista já na abertura (sem abrir o agendamento e
   sem esperar as imagens da página), para o "a partir de"
   nascer unificado com o modal. */
if (veterinariosApi === null && !veterinariosCarregando) {
    carregarVeterinariosAgendamento();
}

/* Voltar de outra página (ex.: privacidade/termos) nunca pode
   mostrar a sacola como fantasma sobre a página. */
window.addEventListener('pageshow', () => {
    if (fundoCarrinho && !fundoCarrinho.classList.contains('aberto')) {
        fundoCarrinho.setAttribute('aria-hidden', 'true');
    }
});
