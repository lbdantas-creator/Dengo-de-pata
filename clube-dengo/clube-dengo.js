/* =========================================================
   CLUBE DENGO — ÁREA EXCLUSIVA DO CLIENTE
   Arquivo: clube-dengo.js

   Este arquivo controla as interações visuais da área do
   cliente do Clube Dengo.

   IMPORTANTE:
   Neste momento, estamos preparando a interface para testes.
   As informações ainda são temporárias e não são enviadas
   nem armazenadas no banco de dados.

   Posteriormente, este arquivo será conectado ao backend
   para carregar os dados reais do cliente autenticado.
========================================================= */


/* =========================================================
   1. CONFIGURAÇÕES TEMPORÁRIAS

   Estes valores servem apenas para visualizar como a página
   funciona durante o desenvolvimento.

   Quando a autenticação estiver pronta, o nome, o plano e
   os pontos serão carregados da conta do cliente.

   Não coloque senhas, tokens ou dados pessoais reais aqui.
========================================================= */
// Define o endereço da API conforme o ambiente utilizado.
// Mesma origem em produção (proxy /api do vercel.json)
// para o cookie de sessão não ser de terceiros; no
// GitHub Pages, sem proxy, vai direto ao Render.
const API_BASE_URL_CLUBE =
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1'
        ? 'http://localhost:3000'
        : window.location.hostname.endsWith('.github.io')
            ? 'https://landing-pet.onrender.com'
            : '';

/* Segurança da conta (pacote de segurança). Contrato
   exato do backend — ver docs/seguranca-frontend-ci.md:
   - POST /api/auth/logout
   - POST /api/auth/reenviar-verificacao-email (autenticado)
   - POST /api/auth/excluir-conta { senha } */
function emailNaoVerificadoClube(cliente) {
    return Boolean(cliente) && typeof cliente === 'object' &&
        cliente.email_verificado === false;
}

async function chamarRotaSegurancaClube(rota, opcoes) {
    const resposta = await fetch(API_BASE_URL_CLUBE + rota, {
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        ...(opcoes || {})
    });
    const resultado = await resposta.json().catch(() => ({}));
    if (resposta.ok) return resultado;
    const erro = new Error(
        resultado.mensagem ||
        'Não foi possível concluir agora. Tente novamente.');
    erro.status = resposta.status;
    throw erro;
}

function atualizarAvisoEmailClube(cliente) {
    const aviso = document.getElementById('avisoEmailNaoVerificado');
    if (!aviso) return;
    aviso.hidden = !emailNaoVerificadoClube(cliente);
}

const clubeConfig = {
    customerName: "Cliente",
    customerFullName: "",
    isPremium: false,
    points: 0,
    pendingPoints: 0
};

/* Estado da leitura de GET /api/pontos: enquanto não for
   "ok" (carregando, erro ou deslogado), o saldo exibido é
   "—", nunca o zero inicial fingindo saldo zerado. */
let estadoPontosClube = "carregando";


/* =========================================================
   2. REFERÊNCIAS AOS ELEMENTOS DO HTML

   Nesta parte, o JavaScript procura os elementos do HTML
   que precisam receber informações ou responder a cliques.

   O uso de getElementById e querySelectorAll permite que
   o JavaScript encontre os elementos sem precisar alterar
   a estrutura visual da página.
========================================================= */

const contentSections = document.querySelectorAll(".content-section");

const navigationButtons = document.querySelectorAll("[data-navigate]");

const bottomNavigationButtons = document.querySelectorAll(".nav-item");

const customerNameElement = document.getElementById("customerName");

const premiumButton = document.getElementById("premiumButton");

const premiumLabel = document.getElementById("premiumLabel");

const notificationButton = document.getElementById("notificationButton");

const notificationCount = document.getElementById("notificationCount");

const homePoints = document.getElementById("homePoints");

const homePointsValue = document.getElementById("homePointsValue");

const pointsBalance = document.getElementById("pointsBalance");

const pointsDiscountValue = document.getElementById("pointsDiscountValue");

const pendingPoints = document.getElementById("pendingPoints");


/* =========================================================
   3. CARREGAMENTO DAS INFORMAÇÕES DO CLIENTE

   Esta função atualiza as informações principais exibidas
   na página inicial da área exclusiva.

   Por enquanto, os dados vêm do objeto clubeConfig.
   No futuro, serão recebidos do backend após a confirmação
   de que o cliente está autenticado.

   textContent é utilizado para inserir textos com segurança,
   evitando interpretar informações como código HTML.
========================================================= */

// Busca os dados do cliente autenticado no backend.
async function loadCustomerInformation() {

    try {
        // Consulta a conta usando o cookie de sessão do cliente.
        const resposta = await fetch(`${API_BASE_URL_CLUBE}/api/auth/me`, {
            method: 'GET',
            credentials: 'include'
        });

        // Se não houver sessão válida, retorna o cliente para a página inicial.
        if (resposta.status === 401) {
            window.location.href = '../index.html';
            return false;
        }

        // Verifica se ocorreu algum outro erro na consulta.
        if (!resposta.ok) {
            throw new Error('Não foi possível carregar os dados do cliente.');
        }

        // Recebe os dados enviados pelo backend.
        const resultado = await resposta.json();

        // O Clube é a área do tutor. Veterinário, proprietário
        // e funcionário têm área própria e não usam o Clube.
        const papelConta = (resultado.cliente || {}).role || 'cliente';
        if (papelConta === 'veterinario') {
            window.location.href = '../veterinario/veterinario.html';
            return false;
        }
        if (papelConta === 'dono') {
            window.location.href = '../dono/dono.html';
            return false;
        }
        if (papelConta === 'funcionario') {
            window.location.href = '../funcionario/funcionario.html';
            return false;
        }

        // Obtém o nome completo da conta autenticada.
        const nomeCompleto = resultado.cliente.full_name;

        // Nome capitalizado na exibição, mesmo se a conta
        // tiver sido cadastrada toda em maiúsculas/minúsculas.
        clubeConfig.customerFullName =
            nomeExibicaoClube(nomeCompleto);
        clubeConfig.customerName =
            clubeConfig.customerFullName.split(/\s+/)[0] || "Cliente";

        // Atualiza a saudação com o nome verdadeiro do cliente.
        if (customerNameElement) {
            customerNameElement.textContent = clubeConfig.customerName;
        }

        // Meus dados com os valores reais da sessão e aviso
        // de e-mail não verificado (sem travar o Clube).
        preencherNomePerfilClube(clubeConfig.customerFullName);
        const campoEmail = document.getElementById('customerEmail');
        if (campoEmail && resultado.cliente.email) {
            campoEmail.value = resultado.cliente.email;
        }
        atualizarAvisoEmailClube(resultado.cliente);

        // Atualiza as informações do plano e dos pontos.
        updateMembershipDisplay();
        updatePointsDisplay();

        return true;

    } catch (erro) {

        // Registra o erro para facilitar a identificação de problemas.
        console.error('Erro ao carregar os dados do cliente:', erro);

        alert('Não foi possível verificar sua conta. Tente novamente.');

        return false;
    }
}


/* =========================================================
   4. EXIBIÇÃO DO PLANO GRATUITO E DO PLANO PREMIUM

   O Clube Dengo possui duas modalidades:

   PLANO GRATUITO:
   - O cliente participa do programa de pontos.
   - Pode acompanhar compras, pets e agendamentos.
   - Pode contratar consultas veterinárias online.

   PLANO PREMIUM:
   - Possui os benefícios do plano gratuito.
   - Recebe os benefícios adicionais da assinatura.
   - Tem desconto nas consultas veterinárias elegíveis.

   Esta função mostra somente os elementos correspondentes
   ao plano informado em clubeConfig.isPremium.
========================================================= */


function updateMembershipDisplay() {

    const freeMembershipContent = document.getElementById(
        "freeMembershipContent"
    );

    const premiumMembershipContent = document.getElementById(
        "premiumMembershipContent"
    );

    const membershipStatus = document.getElementById(
        "membershipStatus"
    );

    const membershipTitle = document.getElementById(
        "membershipTitle"
    );

    const consultationBenefit = document.getElementById(
        "consultationBenefit"
    );

    const premiumJoinButton = document.getElementById(
        "premiumJoinButton"
    );


    // Esconde o botão do cabeçalho para clientes Premium.
    if (premiumButton) {
        premiumButton.hidden = clubeConfig.isPremium;
    }

    // Mostra a identificação Premium somente para assinantes.
    if (premiumLabel) {
        premiumLabel.hidden = !clubeConfig.isPremium;
    }

    // O conteúdo de apresentação do plano gratuito aparece apenas para clientes gratuitos.
    if (freeMembershipContent) {
        freeMembershipContent.hidden = clubeConfig.isPremium;
    }

    // A identificação de assinante aparece apenas para clientes Premium.
    if (premiumMembershipContent) {
        premiumMembershipContent.hidden = !clubeConfig.isPremium;
    }

    // Atualiza a identificação do plano atual.
    if (membershipStatus) {
        membershipStatus.textContent = clubeConfig.isPremium
            ? "Clube Dengo Premium"
            : "Clube Dengo Gratuito";
    }

    // Atualiza a mensagem principal.
    if (membershipTitle) {
        membershipTitle.textContent = clubeConfig.isPremium
            ? "Você faz parte do nosso cuidado Premium!"
            : "Seu cuidado começa aqui.";
    }

    // Exibe o desconto em consultas somente para assinantes.
    if (consultationBenefit) {
        consultationBenefit.hidden = !clubeConfig.isPremium;
    }

    // O botão de adesão desaparece para quem já é Premium.
    if (premiumJoinButton) {
        premiumJoinButton.hidden = clubeConfig.isPremium;
    }
}



/* =========================================================
   5. EXIBIÇÃO DOS PONTOS

   A regra do programa de fidelidade é:

   - O cliente recebe 1 ponto a cada R$ 1 elegível gasto.
   - A cada 100 pontos acumulados, pode utilizar R$ 10
     de desconto na finalização de uma compra.

   Enquanto a compra, a consulta ou o serviço estiver
   confirmado ou em andamento, os pontos ficam pendentes,
   visíveis sem somar no saldo disponível; só são
   creditados quando concluído. Cancelado ou recusado não
   gera pontos.

========================================================= */

function updatePointsDisplay() {

    // Sem saldo confirmado pela API, mostra "—" no saldo e
    // nos equivalentes: erro/carregando/deslogado não é zero.
    if (estadoPontosClube !== "ok") {
        if (homePoints) homePoints.textContent = "—";
        if (homePointsValue) homePointsValue.textContent = "—";
        if (pointsBalance) pointsBalance.textContent = "—";
        if (pointsDiscountValue) {
            pointsDiscountValue.textContent = "—";
        }
        if (pendingPoints) {
            pendingPoints.textContent = "— pontos";
        }
        return;
    }

    // Converte o saldo em número para evitar problemas de cálculo.
    const availablePoints = Number(clubeConfig.points) || 0;

    // Calcula o valor de desconto correspondente aos pontos.
    const discountValue = availablePoints / 10;

    // Formata o valor para o padrão monetário brasileiro.
    const formattedDiscount = discountValue.toLocaleString(
        "pt-BR",
        {
            style: "currency",
            currency: "BRL"
        }
    );


    // Atualiza o saldo de pontos na página inicial.
    if (homePoints) {
        homePoints.textContent = availablePoints;
    }


    // Atualiza o valor equivalente aos pontos na página inicial.
    if (homePointsValue) {
        homePointsValue.textContent = formattedDiscount;
    }


    // Atualiza o saldo na seção específica de pontos.
    if (pointsBalance) {
        pointsBalance.textContent = availablePoints;
    }


    // Atualiza o desconto equivalente exibido na seção de pontos.
    if (pointsDiscountValue) {
        pointsDiscountValue.textContent = formattedDiscount;
    }


    // Exibe a quantidade de pontos que ainda está pendente.
    if (pendingPoints) {
        pendingPoints.textContent = `${clubeConfig.pendingPoints} pontos`;
    }
}


/* =========================================================
   6. NAVEGAÇÃO ENTRE AS SEÇÕES

   A área do cliente funciona como um painel único.

   Ao clicar em uma opção do menu, o conteúdo correspondente
   aparece sem abrir uma nova página.

   As seções principais são:
   - Início
   - Pets
   - Consultas veterinárias
   - Agenda
   - Pontos
   - Perfil

   Outras áreas, como Compras e Meu Clube, também podem ser
   abertas por meio dos atalhos existentes no HTML.
========================================================= */

function navigateToSection(sectionId) {

    // Procura a seção que deverá ser exibida.
    const targetSection = document.getElementById(sectionId);


    // Interrompe a navegação caso a seção não exista ou não
    // esteja identificada como uma seção da área do cliente.
    if (
        !targetSection ||
        !targetSection.classList.contains("content-section")
    ) {
        console.warn(`Seção não encontrada: ${sectionId}`);
        return;
    }


    // Percorre todas as seções para esconder as que não foram
    // selecionadas e mostrar somente a seção desejada.
    contentSections.forEach(section => {

        const isActive = section.id === sectionId;

        section.hidden = !isActive;

        section.classList.toggle("active", isActive);
    });


    // Aviso temporário de outra aba não acompanha a troca;
    // erro de validação do formulário fica para corrigir.
    document.querySelectorAll(".form-aviso-clube").forEach(caixa => {
        caixa.textContent = "";
    });

    // Atualiza o destaque do menu inferior.
    updateNavigation(sectionId);


    if (sectionId === "agenda" || sectionId === "inicio" ||
        sectionId === "consultas") {
        carregarAgendaClube();
    }


    if (sectionId === "notificacoes") {
        carregarPreferenciasComunicacao();
    }

    if (sectionId === "inicio" || sectionId === "compras") {
        carregarComprasClube();
    }

    if (sectionId === "inicio" || sectionId === "pontos") {
        carregarPontosClube();
    }

    // Leva o cliente ao início da página depois da troca de seção.
    window.scrollTo({
        top: 0,
        behavior: "smooth"
    });

    // Abrir o coração busca as notificações e marca todas como lidas.
    if (sectionId === "notificacoes") {
        carregarNotificacoesClube({ marcarAoAbrir: true });
    }
}


/* =========================================================
   7. ATUALIZAÇÃO DO MENU INFERIOR

   Algumas seções pertencem a uma opção principal do menu.

   Por exemplo:
   - Compras pertence ao Perfil.
   - Meu Clube pertence ao Perfil.
   - Notificações pertence ao Perfil.

   O mapa abaixo determina qual botão deve continuar destacado
   quando o cliente estiver navegando nessas áreas.
========================================================= */

function updateNavigation(sectionId) {

    const navigationMap = {
        inicio: "inicio",
        pets: "pets",
        agenda: "agenda",
        consultas: "consultas",
        pontos: "pontos",
        perfil: "perfil",
        "meus-dados": "perfil",
        "meu-clube": "perfil",
        compras: "perfil",
        "central-ajuda": "perfil",
        "meus-atendimentos": "perfil",
        notificacoes: "perfil",
        seguranca: "perfil"
    };


    // Identifica qual opção principal do menu corresponde
    // à seção atualmente aberta.
    const activeNavigation = navigationMap[sectionId] || "inicio";


    // Percorre os botões do menu inferior e atualiza o destaque.
    bottomNavigationButtons.forEach(button => {

        const isActive = button.dataset.navigate === activeNavigation;

        button.classList.toggle("active", isActive);


        // aria-current informa aos recursos de acessibilidade
        // qual opção representa a página atualmente selecionada.
        if (isActive) {
            button.setAttribute("aria-current", "page");
        } else {
            button.removeAttribute("aria-current");
        }
    });
}


/* =========================================================
   8. EVENTOS DOS BOTÕES DE NAVEGAÇÃO

   Os botões que possuem o atributo data-navigate no HTML
   recebem um evento de clique.

   O valor desse atributo deve corresponder ao ID de uma
   seção existente no documento.

   Exemplo no HTML:
   <button data-navigate="pets">Pets</button>

   Ao clicar, o JavaScript abre a seção com id="pets".
========================================================= */

navigationButtons.forEach(button => {

    button.addEventListener("click", () => {

        const sectionId = button.dataset.navigate;

        navigateToSection(sectionId);
    });
});

// Abre o formulário de cadastro de pet pela página inicial.
const addFirstPetButton = document.getElementById("addFirstPetButton");

if (addFirstPetButton) {

    addFirstPetButton.addEventListener("click", () => {

        // Primeiro, abre a seção Pets.
        navigateToSection("pets");

        // Depois, mostra o formulário de cadastro.
        requestAnimationFrame(() => {
            openPetForm();
        });

    });

}
/* =========================================================
   9. ACESSO À ÁREA PREMIUM

   O botão "Tornar-se Premium" leva o cliente à seção
   "Meu Clube", onde poderá conhecer ou gerenciar seu plano.

   A contratação e o pagamento da assinatura ainda precisam
   ser conectados ao backend e ao sistema de pagamentos.
========================================================= */


// Abre a janela de apresentação do Clube Dengo Premium.
function openPremiumSection() {

    const premiumModal = document.getElementById("premiumModal");

    if (premiumModal) {
        premiumModal.hidden = false;
        premiumModal.setAttribute("aria-hidden", "false");
        document.body.classList.add("modal-open");
        const conteudo = premiumModal.querySelector(
            ".premium-modal-content");
        if (conteudo) conteudo.scrollTop = 0;
    }
}


// Fecha a janela de apresentação do Premium.
function closePremiumModal() {

    const premiumModal = document.getElementById("premiumModal");

    if (premiumModal) {
        premiumModal.hidden = true;
        premiumModal.setAttribute("aria-hidden", "true");
        document.body.classList.remove("modal-open");
    }
}



// Configura os botões que abrem a apresentação do Premium.
document.querySelectorAll('[data-action="open-premium"]').forEach(button => {
    button.addEventListener("click", openPremiumSection);
});


// Configura os botões que fecham a apresentação do Premium.
document.addEventListener("click", (event) => {

    if (event.target.closest('[data-action="close-premium"]')) {
        closePremiumModal();
    }

});


/* =========================================================
   10. NOTIFICAÇÕES DO CLIENTE (coração do cabeçalho)

   Lista real de GET /api/notificacoes: agendamentos,
   compras e demais avisos da conta, mais recentes
   primeiro. O selo do coração mostra as não lidas.

   Ao abrir a seção, as notificações são marcadas como
   lidas no servidor (PATCH .../marcar-todas-lidas) e o
   selo zera; o destaque visual das novas fica nesta
   visualização para a cliente ver o que chegou. Tocar
   numa notificação também a marca como lida
   (PATCH /api/notificacoes/:id/lida) e tira o destaque.

   Estados honestos: carregando, vazio, deslogado (401),
   conta da equipe (403) e erro com "Tentar de novo".
   Nenhuma notificação é inventada no navegador.
========================================================= */

let notificacoesClube = [];
let estadoNotificacoesClube = "carregando";
let naoLidasNotificacoesClube = 0;
let tokenNotificacoesClube = 0;

function atualizarSeloNotificacoes() {

    if (!notificationCount) return;

    const total = Math.max(0, naoLidasNotificacoesClube);
    notificationCount.hidden = total === 0;
    notificationCount.textContent = total > 99 ? "99+" : String(total);

    if (notificationButton) {
        notificationButton.setAttribute(
            "aria-label",
            total === 0
                ? "Notificações"
                : `Notificações, ${total} não ` +
                    (total === 1 ? "lida" : "lidas")
        );
    }

    const botaoMarcarTodas = document.getElementById(
        "markAllNotificationsRead"
    );
    if (botaoMarcarTodas) {
        botaoMarcarTodas.hidden =
            !(estadoNotificacoesClube === "ok" && total > 0);
    }
}

function avisarNotificacoes(texto) {

    const aviso = document.getElementById("notificationsStatus");
    if (!aviso) return;
    aviso.textContent = texto || "";
    aviso.hidden = !texto;
}

function formatarDataNotificacao(valor) {

    const data = new Date(valor);
    if (Number.isNaN(data.getTime())) return "";

    const dia = new Intl.DateTimeFormat("pt-BR", {
        timeZone: "America/Bahia",
        day: "2-digit",
        month: "short",
        year: "numeric"
    }).format(data);
    const hora = new Intl.DateTimeFormat("pt-BR", {
        timeZone: "America/Bahia",
        hour: "2-digit",
        minute: "2-digit"
    }).format(data);

    return `${dia} às ${hora}`;
}

function iconeNotificacao(tipo) {

    const caminhos = {
        agendamento: [
            "M5 5h14v15H5z", "M5 10h14", "M9 3v4", "M15 3v4"
        ],
        compra: [
            "M5 8h14l-1.2 11H6.2z", "M9 8V6a3 3 0 0 1 6 0v2"
        ],
        documento: [
            "M7 3h7l4 4v14H7z", "M14 3v4h4", "M10 12h5", "M10 16h5"
        ],
        coracao: [
            "M12 20.5C7 16.5 3.5 13.3 3.5 9.6 3.5 7 5.5 5 8 5" +
            "c1.6 0 3.1.8 4 2.1C12.9 5.8 14.4 5 16 5c2.5 0 " +
            "4.5 2 4.5 4.6 0 3.7-3.5 6.9-8.5 10.9z"
        ]
    };
    const texto = String(tipo || "").toLocaleLowerCase("pt-BR");
    const chave = /receita|prontuario|arquivo|clinico|exame/.test(texto)
        ? "documento"
        : /agend|consulta|servi|presenca/.test(texto)
            ? "agendamento"
            : /compra|pedido/.test(texto)
                ? "compra"
                : "coracao";

    const svg = document.createElementNS(
        "http://www.w3.org/2000/svg", "svg"
    );
    svg.setAttribute("class", "icone-svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    caminhos[chave].forEach(d => {
        const caminho = document.createElementNS(
            "http://www.w3.org/2000/svg", "path"
        );
        caminho.setAttribute("d", d);
        svg.appendChild(caminho);
    });
    return svg;
}

function estadoVazioNotificacoes(titulo, texto, acao) {

    const caixa = document.createElement("div");
    caixa.className = "notifications-empty";

    const icone = document.createElement("div");
    icone.className = "notifications-empty-icon";
    icone.appendChild(iconeNotificacao("coracao"));

    const cabecalho = document.createElement("h3");
    cabecalho.textContent = titulo;

    const paragrafo = document.createElement("p");
    paragrafo.textContent = texto;

    caixa.append(icone, cabecalho, paragrafo);
    if (acao) caixa.appendChild(acao);
    return caixa;
}

function renderizarNotificacoes() {

    const lista = document.getElementById("notificationsList");
    if (!lista) return;
    lista.replaceChildren();

    if (estadoNotificacoesClube === "carregando") {
        const carregando = document.createElement("p");
        carregando.className = "notifications-loading";
        carregando.textContent = "Carregando suas notificações...";
        lista.appendChild(carregando);
        return;
    }

    if (estadoNotificacoesClube === "deslogado") {
        const entrar = document.createElement("a");
        entrar.className = "notifications-action";
        entrar.href = "../index.html";
        entrar.textContent = "Entrar na minha conta";
        lista.appendChild(estadoVazioNotificacoes(
            "Entre para ver suas notificações",
            "Suas notificações de agendamentos e compras " +
                "aparecem aqui depois que você entra na sua conta.",
            entrar
        ));
        return;
    }

    if (estadoNotificacoesClube === "equipe") {
        lista.appendChild(estadoVazioNotificacoes(
            "Notificações do cliente",
            "Esta área mostra as notificações da conta do " +
                "cliente. Contas da equipe não recebem " +
                "notificações de agendamento e compra aqui."
        ));
        return;
    }

    if (estadoNotificacoesClube === "erro") {
        const tentar = document.createElement("button");
        tentar.type = "button";
        tentar.className = "notifications-action";
        tentar.textContent = "Tentar de novo";
        tentar.addEventListener("click", () =>
            carregarNotificacoesClube({ marcarAoAbrir: true }));
        lista.appendChild(estadoVazioNotificacoes(
            "Não foi possível carregar suas notificações",
            "Confira sua conexão e tente de novo. " +
                "Nada foi apagado da sua conta.",
            tentar
        ));
        return;
    }

    if (notificacoesClube.length === 0) {
        lista.appendChild(estadoVazioNotificacoes(
            "Você ainda não tem notificações.",
            "Quando você agendar um serviço ou fizer uma " +
                "compra, o aviso aparece aqui no coração."
        ));
        return;
    }

    notificacoesClube.forEach(notificacao => {
        const item = document.createElement("button");
        item.type = "button";
        item.className = "notification-item" +
            (notificacao.novaNestaVisualizacao ? " nao-lida" : "");

        const icone = document.createElement("span");
        icone.className = "notification-item-icon";
        icone.appendChild(iconeNotificacao(notificacao.tipo));

        const conteudo = document.createElement("span");
        conteudo.className = "notification-item-content";

        const linhaTitulo = document.createElement("span");
        linhaTitulo.className = "notification-item-title";
        const TITULOS_NOTIFICACAO_CLINICA = {
            receita_disponivel: "Receita disponível",
            arquivo_clinico_disponivel: "Arquivo do exame disponível",
            prontuario_disponivel: "Prontuário disponível"
        };
        const titulo = String(notificacao.titulo ||
            TITULOS_NOTIFICACAO_CLINICA[notificacao.tipo] ||
            "Notificação");
        linhaTitulo.textContent =
            titulo.charAt(0).toLocaleUpperCase("pt-BR") +
            titulo.slice(1);

        if (notificacao.novaNestaVisualizacao) {
            const etiqueta = document.createElement("span");
            etiqueta.className = "notification-new-tag";
            etiqueta.textContent = "Nova";
            linhaTitulo.appendChild(etiqueta);
        }

        const mensagem = document.createElement("span");
        mensagem.className = "notification-item-message";
        mensagem.textContent = String(notificacao.mensagem || "");

        const data = document.createElement("span");
        data.className = "notification-item-date";
        data.textContent =
            formatarDataNotificacao(notificacao.created_at);

        conteudo.append(linhaTitulo, mensagem, data);
        item.append(icone, conteudo);
        item.addEventListener("click", async () => {
            await marcarNotificacaoLida(notificacao, item);
            // Receita, prontuário e arquivo ficam no card do
            // pet, na aba Pets; consulta fica em Consultas.
            if (/receita|prontuario|arquivo|clinico|exame/
                .test(String(notificacao.tipo || ""))) {
                navigateToSection("pets");
            } else if (/consulta/
                .test(String(notificacao.tipo || ""))) {
                navigateToSection("consultas");
            }
        });
        lista.appendChild(item);
    });
}

async function marcarTodasNotificacoesLidas(limparDestaque) {

    if (naoLidasNotificacoesClube === 0) return true;

    try {
        const resposta = await fetch(
            API_BASE_URL_CLUBE +
                "/api/notificacoes/marcar-todas-lidas",
            { method: "PATCH", credentials: "include" }
        );
        if (!resposta.ok) throw new Error("marcar-todas");

        notificacoesClube.forEach(n => { n.lida = true; });
        naoLidasNotificacoesClube = 0;
        avisarNotificacoes("");
        if (limparDestaque) {
            notificacoesClube.forEach(n => {
                n.novaNestaVisualizacao = false;
            });
            renderizarNotificacoes();
        }
        atualizarSeloNotificacoes();
        return true;
    } catch (erro) {
        console.error("Erro ao marcar notificações como lidas:", erro);
        avisarNotificacoes(
            "Não foi possível marcar as notificações como " +
            "lidas agora. Toque em “Marcar todas como lidas” " +
            "para tentar de novo."
        );
        atualizarSeloNotificacoes();
        return false;
    }
}

async function marcarNotificacaoLida(notificacao, item) {

    const tirarDestaque = () => {
        notificacao.novaNestaVisualizacao = false;
        item.classList.remove("nao-lida");
        const etiqueta = item.querySelector(".notification-new-tag");
        if (etiqueta) etiqueta.remove();
    };

    if (notificacao.lida) {
        tirarDestaque();
        return;
    }

    try {
        const resposta = await fetch(
            API_BASE_URL_CLUBE + "/api/notificacoes/" +
                encodeURIComponent(notificacao.id) + "/lida",
            { method: "PATCH", credentials: "include" }
        );
        if (!resposta.ok) throw new Error("marcar-lida");

        notificacao.lida = true;
        naoLidasNotificacoesClube = Math.max(
            0, naoLidasNotificacoesClube - 1
        );
        avisarNotificacoes("");
        tirarDestaque();
        atualizarSeloNotificacoes();
    } catch (erro) {
        console.error("Erro ao marcar notificação como lida:", erro);
        avisarNotificacoes(
            "Não foi possível marcar esta notificação como " +
            "lida agora. Tente de novo em instantes."
        );
    }
}

async function carregarNotificacoesClube(opcoes) {

    const marcarAoAbrir = Boolean(opcoes && opcoes.marcarAoAbrir);
    const meuToken = ++tokenNotificacoesClube;

    if (notificacoesClube.length === 0 &&
        estadoNotificacoesClube !== "ok") {
        estadoNotificacoesClube = "carregando";
        renderizarNotificacoes();
    }

    try {
        const resposta = await fetch(
            API_BASE_URL_CLUBE + "/api/notificacoes",
            { credentials: "include" }
        );
        if (meuToken !== tokenNotificacoesClube) return;

        if (resposta.status === 401) {
            estadoNotificacoesClube = "deslogado";
            notificacoesClube = [];
            naoLidasNotificacoesClube = 0;
        } else if (resposta.status === 403) {
            estadoNotificacoesClube = "equipe";
            notificacoesClube = [];
            naoLidasNotificacoesClube = 0;
        } else {
            if (!resposta.ok) throw new Error("notificacoes");
            const dados = await resposta.json();
            if (meuToken !== tokenNotificacoesClube) return;

            notificacoesClube = (dados.notificacoes || []).map(n => ({
                ...n,
                novaNestaVisualizacao: !n.lida
            }));
            naoLidasNotificacoesClube =
                typeof dados.nao_lidas === "number"
                    ? dados.nao_lidas
                    : notificacoesClube.filter(n => !n.lida).length;
            estadoNotificacoesClube = "ok";
            avisarNotificacoes("");
        }
    } catch (erro) {
        if (meuToken !== tokenNotificacoesClube) return;
        console.error("Erro ao carregar notificações:", erro);
        estadoNotificacoesClube = "erro";
    }

    renderizarNotificacoes();
    atualizarSeloNotificacoes();

    // Abrir a lista marca todas como lidas no servidor e
    // zera o selo, mantendo o destaque nesta visualização.
    if (marcarAoAbrir && estadoNotificacoesClube === "ok") {
        await marcarTodasNotificacoesLidas(false);
    }
}

function openNotifications() {

    navigateToSection("notificacoes");
}


if (notificationButton) {

    notificationButton.addEventListener("click", openNotifications);
}

// Ao voltar para a página (ex.: depois de comprar no site
// principal), atualiza a lista e o selo sem polling.
document.addEventListener("visibilitychange", () => {

    if (document.visibilityState !== "visible") return;
    const secao = document.getElementById("notificacoes");
    carregarNotificacoesClube({
        marcarAoAbrir: Boolean(
            secao && secao.classList.contains("active")
        )
    });
});


/* =========================================================
   11. CADASTRO DE PETS

   Esta parte permite testar visualmente o cadastro de pets.

   Os dados são armazenados somente na memória do navegador
   enquanto a página estiver aberta.

   Se a página for atualizada ou fechada, os dados serão
   perdidos.

   Posteriormente, os pets serão associados à conta do tutor
   e armazenados no banco de dados.
========================================================= */

const petFormContainer = document.getElementById("petFormContainer");

const petForm = document.getElementById("petForm");

const addPetButton = document.getElementById("addPetButton");

const cancelPetButton = document.getElementById("cancelPetButton");

const petsList = document.getElementById("petsList");

const homePets = document.getElementById("homePets");

const appointmentPetFilter = document.getElementById(
    "appointmentPetFilter"
);

const consultationPet = document.getElementById("consultationPet");


const registeredPets = [];

/* Modelos ilustrados por raça (mesmos da página principal). */
const MODELOS_PET = [
    // Cachorros: [id, raça, fundo, pelo, orelha]
    ['cao-srd', 'SRD (viralata)', '#e8dcc3', '#b77d5b', 'caida'],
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
    ['gato-persa', 'Persa', '#eef0e6', '#e8e2d4', 'pontuda'],
    ['gato-maine-coon', 'Maine Coon', '#e3d5c8', '#8a6a4a', 'pontuda'],
    ['gato-angora', 'Angorá', '#eef0e6', '#faf7ef', 'pontuda'],
    ['gato-british-shorthair', 'British Shorthair', '#dde7ee', '#8d99a6', 'pontuda'],
    ['gato-ragdoll', 'Ragdoll', '#efe3d3', '#d9c6a8', 'pontuda'],
    ['gato-bengal', 'Bengal', '#f3e2c7', '#c98d54', 'pontuda']
].map(([id, raca, fundo, pelo, orelha]) => ({
    id,
    raca,
    especie: id.startsWith('gato-') ? 'Gato' : 'Cachorro',
    fundo,
    pelo,
    orelha
}));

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

/* Rostinho ilustrado do modelo: orelhas conforme a raça,
   focinho, olhos e nariz. Gato ganha bigodes. */
function svgModeloPet(modelo) {
    const svg = elementoSvg('svg', {
        viewBox: '0 0 100 100', role: 'img',
        'aria-label': 'Modelo ' + modelo.raca + ' (' +
            modelo.especie.toLocaleLowerCase('pt-BR') + ')'
    });
    svg.appendChild(elementoSvg('rect', {
        width: 100, height: 100, fill: modelo.fundo
    }));
    const pelo = modelo.pelo;
    const escuro = '#493e35';

    if (modelo.orelha === 'pontuda') {
        svg.append(
            elementoSvg('path', {
                d: 'M28 38 L22 12 L46 26 Z', fill: pelo
            }),
            elementoSvg('path', {
                d: 'M72 38 L78 12 L54 26 Z', fill: pelo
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
        svg.append(
            elementoSvg('circle', { cx: 28, cy: 28, r: 10, fill: pelo }),
            elementoSvg('circle', { cx: 72, cy: 28, r: 10, fill: pelo })
        );
    }

    svg.appendChild(elementoSvg('circle', {
        cx: 50, cy: 54, r: 30, fill: pelo
    }));
    // Focinho mais claro
    svg.appendChild(elementoSvg('ellipse', {
        cx: 50, cy: 68, rx: 15, ry: 11, fill: '#ffffff', opacity: 0.55
    }));
    // Olhos
    svg.append(
        elementoSvg('circle', { cx: 39, cy: 50, r: 3.4, fill: escuro }),
        elementoSvg('circle', { cx: 61, cy: 50, r: 3.4, fill: escuro })
    );
    // Nariz e boca
    svg.appendChild(elementoSvg('ellipse', {
        cx: 50, cy: 64, rx: 5, ry: 3.6,
        fill: modelo.especie === 'Gato' ? '#c47f7f' : escuro
    }));
    svg.appendChild(elementoSvg('path', {
        d: 'M50 68 Q50 74 43 74 M50 68 Q50 74 57 74',
        fill: 'none', stroke: escuro, 'stroke-width': 2,
        'stroke-linecap': 'round'
    }));

    if (modelo.especie === 'Gato') {
        // Bigodes
        [[18, 62, 34, 66], [18, 72, 34, 70],
         [82, 62, 66, 66], [82, 72, 66, 70]].forEach(
            ([x1, y1, x2, y2]) => {
                svg.appendChild(elementoSvg('line', {
                    x1, y1, x2, y2, stroke: escuro,
                    'stroke-width': 1.4, opacity: 0.55,
                    'stroke-linecap': 'round'
                }));
            });
    } else {
        // Linguinha de cachorro feliz
        svg.appendChild(elementoSvg('path', {
            d: 'M45 76 Q50 88 55 76 Z', fill: '#d98c8c'
        }));
    }
    return svg;
}


/* Patinha exibida quando não há foto nem modelo, igual à
   página principal. */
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

/* Redimensiona/comprime a foto no navegador antes de enviar,
   igual à página principal: lado maior ~512px, JPEG, até
   caber no limite que o backend aceita (~400KB). */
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

/* Imagem escolhida no formulário de cadastro do clube:
   foto real (data URL comprimida) e/ou modelo por raça.
   A foto tem prioridade na prévia, como na página principal. */
let fotoPetClube = null;
let modeloPetClube = null;
let racaSugeridaPetClube = null;

function mostrarErroFotoPetClube(mensagem) {
    const erro = document.getElementById('petPhotoError');
    if (!erro) return;
    erro.textContent = mensagem || '';
    erro.hidden = !mensagem;
}

function atualizarImagemPetClube() {
    const previa = document.getElementById('petPhotoPreview');
    if (previa) {
        previa.replaceChildren();
        if (fotoPetValida(fotoPetClube)) {
            const imagem = document.createElement('img');
            imagem.src = fotoPetClube;
            imagem.alt = 'Foto do pet';
            previa.appendChild(imagem);
        } else if (modeloPetPorId(modeloPetClube)) {
            previa.appendChild(
                svgModeloPet(modeloPetPorId(modeloPetClube)));
        } else {
            previa.appendChild(svgPatinhaPet());
        }
    }

    const removerFoto = document.getElementById('removePetPhotoButton');
    if (removerFoto) removerFoto.hidden = !fotoPetClube;
    const semModelo = document.getElementById('removePetModelButton');
    if (semModelo) semModelo.hidden = !modeloPetClube;
    const carregar = document.getElementById('uploadPetPhotoButton');
    if (carregar) {
        carregar.textContent = fotoPetClube
            ? 'Trocar foto do pet' : 'Carregar foto do pet';
    }

    /* Grade filtrada pela espécie escolhida (Outro ou sem
       espécie: todos os 24 modelos), como na página principal. */
    const grade = document.getElementById('petModelGrid');
    if (!grade) return;
    const especie = document.getElementById('petSpecies')?.value || '';
    const modelos = MODELOS_PET.filter(modelo =>
        !especie || especie === 'Outro' || modelo.especie === especie);

    grade.replaceChildren();
    modelos.forEach(modelo => {
        const botao = document.createElement('button');
        botao.type = 'button';
        botao.className = 'modelo-pet-clube' +
            (modeloPetClube === modelo.id ? ' selecionado' : '');
        botao.dataset.modeloId = modelo.id;
        botao.setAttribute('role', 'option');
        botao.setAttribute('aria-selected',
            String(modeloPetClube === modelo.id));
        botao.appendChild(svgModeloPet(modelo));
        const rotulo = document.createElement('span');
        // SRD existe para cachorro e gato: o rótulo diz a
        // espécie para não parecer modelo duplicado.
        rotulo.textContent = modelo.id === 'cao-srd'
            ? 'SRD · Cachorro'
            : modelo.id === 'gato-srd'
                ? 'SRD · Gato'
                : modelo.raca;
        botao.appendChild(rotulo);
        botao.addEventListener('click', () => {
            modeloPetClube = modelo.id;
            /* Sugere a raça do modelo (editável): preenche se
               estiver vazia ou se ainda for a sugestão anterior,
               sem apagar raça digitada à mão. */
            const campoRaca = document.getElementById('petBreed');
            if (campoRaca &&
                (!campoRaca.value.trim() ||
                 campoRaca.value.trim() === racaSugeridaPetClube)) {
                campoRaca.value = modelo.raca;
                racaSugeridaPetClube = modelo.raca;
            }
            atualizarImagemPetClube();
        });
        grade.appendChild(botao);
    });
}

function limparImagemPetClube() {
    fotoPetClube = null;
    modeloPetClube = null;
    racaSugeridaPetClube = null;
    mostrarErroFotoPetClube('');
    atualizarImagemPetClube();
}

(function ligarControlesFotoPetClube() {
    const arquivo = document.getElementById('petPhotoFile');
    const carregar = document.getElementById('uploadPetPhotoButton');
    const removerFoto = document.getElementById('removePetPhotoButton');
    const semModelo = document.getElementById('removePetModelButton');
    const especie = document.getElementById('petSpecies');

    if (carregar && arquivo) {
        carregar.addEventListener('click', () => arquivo.click());
        arquivo.addEventListener('change', async () => {
            const escolhido = arquivo.files && arquivo.files[0];
            arquivo.value = '';
            if (!escolhido) return;
            mostrarErroFotoPetClube('');
            try {
                fotoPetClube = await comprimirFotoPet(escolhido);
                atualizarImagemPetClube();
            } catch (erro) {
                console.error('Erro ao preparar foto do pet:', erro);
                mostrarErroFotoPetClube(
                    'Não foi possível usar esta foto. Tente outra ' +
                    'imagem JPEG, PNG ou WebP — o restante do ' +
                    'formulário continua preenchido.');
            }
        });
    }
    if (removerFoto) {
        removerFoto.addEventListener('click', () => {
            fotoPetClube = null;
            atualizarImagemPetClube();
        });
    }
    if (semModelo) {
        semModelo.addEventListener('click', () => {
            modeloPetClube = null;
            atualizarImagemPetClube();
        });
    }
    if (especie) {
        especie.addEventListener('change', () => {
            /* Modelo de outra espécie não vale para a nova. */
            const modelo = modeloPetPorId(modeloPetClube);
            if (modelo && especie.value &&
                especie.value !== 'Outro' &&
                modelo.especie !== especie.value) {
                modeloPetClube = null;
                const campoRaca = document.getElementById('petBreed');
                if (campoRaca &&
                    campoRaca.value.trim() === racaSugeridaPetClube) {
                    campoRaca.value = '';
                    racaSugeridaPetClube = null;
                }
            }
            atualizarImagemPetClube();
        });
    }
    atualizarImagemPetClube();
})();


function nomeExibicaoClube(nome) {
    const minusculas = ['de', 'da', 'do', 'das', 'dos', 'e'];
    return String(nome || '').trim().toLocaleLowerCase('pt-BR')
        .split(/\s+/).filter(Boolean).map((parte, i) =>
            i > 0 && minusculas.includes(parte)
                ? parte
                : parte.split('-').map(pedaco =>
                    pedaco.charAt(0).toLocaleUpperCase('pt-BR') +
                    pedaco.slice(1)).join('-')
        ).join(' ');
}
let estadoPetsClube = 'carregando';
async function loadPetsClube() {
    estadoPetsClube = 'carregando'; renderPets();
    try {
        const r = await fetch(`${API_BASE_URL_CLUBE}/api/pets`, {credentials:'include'});
        if (r.status === 401) { estadoPetsClube='deslogado'; registeredPets.length=0; renderPets(); return; }
        if (!r.ok) throw new Error('pets');
        const dados = await r.json();
        const lista = dados.pets || dados || [];
        registeredPets.length = 0;
        lista.forEach(pet => registeredPets.push({
            id: pet.id, name: pet.nome, species: pet.especie, breed: pet.raca,
            sex: pet.sexo, weight: pet.peso_kg, health: pet.informacoes_saude,
            foto_url: pet.foto_url, avatar_modelo: pet.avatar_modelo
        }));
        estadoPetsClube = 'ok';
    } catch(e) { console.error('Erro ao carregar pets do clube:', e); estadoPetsClube='erro'; }
    renderPets();
}
function mensagemEstadoPets(texto, rotuloBotao, acao) {
    const box=document.createElement('div'); box.className='empty-state';
    const msg=document.createElement('p'); msg.textContent=texto; box.appendChild(msg);
    if (rotuloBotao) { const b=document.createElement('button'); b.type='button'; b.textContent=rotuloBotao;
        b.addEventListener('click', acao); box.appendChild(b); }
    return box;
}



/* Abre o formulário de cadastro de um novo pet. */

function openPetForm() {

    // Verifica se o formulário está presente no HTML.
    if (!petFormContainer) {
        return;
    }

    // Torna o formulário visível.
    petFormContainer.hidden = false;

    // Prévia e grade de modelos sempre atualizadas ao abrir.
    atualizarImagemPetClube();

    // Rola a página até o formulário para facilitar o preenchimento.
    petFormContainer.scrollIntoView({
        behavior: "smooth",
        block: "start"
    });
}

// Abre o formulário de cadastro de pet a partir da página inicial.
document.getElementById("addFirstPetButton")?.addEventListener("click", () => {

    // Abre a aba Pets.
    document.querySelector('[data-navigate="pets"]')?.click();

    // Aguarda a abertura da aba para exibir o formulário.
    setTimeout(() => {
        openPetForm();
    }, 100);

});

/* Fecha o formulário e limpa os campos preenchidos. */

function closePetForm() {

    if (!petFormContainer) {
        return;
    }

    // Esconde o formulário.
    petFormContainer.hidden = true;

    // Limpa os campos para uma próxima utilização.
    if (petForm) {
        petForm.reset();
    }
    limparImagemPetClube();
}


// Evento do botão responsável por abrir o formulário.
if (addPetButton) {

    addPetButton.addEventListener("click", openPetForm);
}

// Botão fixo da seção "Minha família de quatro patas": fica fora da
// prévia (#homePets), que é refeita a cada renderização, para continuar
// visível com ou sem pet cadastrado.
document.getElementById("addPetHomeButton")?.addEventListener("click", () => {

    navigateToSection("pets");

    requestAnimationFrame(() => {
        openPetForm();
    });

});


// Evento do botão responsável por cancelar o cadastro.
if (cancelPetButton) {

    cancelPetButton.addEventListener("click", closePetForm);
}


/* =========================================================
   12. CRIAÇÃO VISUAL DOS CARTÕES DOS PETS

   Esta função recebe um objeto com os dados de um pet e
   constrói um cartão HTML para exibir suas informações.

   Os elementos são criados com createElement e recebem
   os dados por textContent. Isso evita inserir diretamente
   textos do usuário como código HTML.
========================================================= */

function createPetCard(pet, comProntuario) {

    const card = document.createElement("article");

    card.className = "pet-card";


    // Aplica uma apresentação temporária ao cartão.
    // Posteriormente, essa aparência poderá ficar somente no CSS.
    card.style.cssText = `
        padding: 20px;
        border: 1px solid #e6e0d6;
        border-radius: 14px;
        background: white;
        display: flex;
        flex-direction: column;
        gap: 8px;
    `;


    // Cria o título com o nome do pet.
    const name = document.createElement("h3");

    name.textContent = nomeExibicaoClube(pet.name);
    const foto = document.createElement('div');
    foto.className = 'pet-card-foto';
    if (pet.foto_url) { const img=document.createElement('img'); img.src=pet.foto_url; img.alt='Foto de '+name.textContent; foto.appendChild(img); }
    else if (modeloPetPorId(pet.avatar_modelo)) foto.appendChild(svgModeloPet(modeloPetPorId(pet.avatar_modelo)));
    card.appendChild(foto);


    // Reúne espécie, raça e sexo em uma única linha.
    const details = document.createElement("p");

    details.textContent = [
        pet.species,
        pet.breed,
        pet.sex
    ].filter(Boolean).join(" • ");


    // Exibe o peso quando essa informação foi preenchida.
    const weight = document.createElement("p");

    weight.textContent = pet.weight
        ? `Peso: ${pet.weight} kg`
        : "Peso não informado";


    // Exibe as observações de saúde informadas pelo tutor.
    const health = document.createElement("p");

    health.textContent = pet.health || "Nenhuma observação informada.";


    // Insere os elementos criados dentro do cartão.
    card.append(name, details, weight, health);

    // Na aba Pets, cada card tem o prontuário e as consultas
    // do próprio pet, expansível. Na prévia da página
    // inicial o card fica simples, sem prontuário.
    if (comProntuario) {
        card.appendChild(montarProntuarioPetCard(pet));
    }

    return card;
}


/* =========================================================
   13. ATUALIZAÇÃO DAS LISTAS DE PETS

   Depois que um pet é cadastrado, esta função atualiza:

   - A lista completa de pets na seção "Pets".
   - A prévia dos pets na página inicial.
   - Os campos de seleção de pets nos formulários.

   Assim, o cliente não precisa atualizar a página para
   visualizar um pet que acabou de cadastrar.
========================================================= */

function renderPets() {

    // Atualiza a lista completa de pets.
    if (petsList) {

        // Remove os cartões anteriores para evitar duplicações.
        petsList.replaceChildren();


        if (estadoPetsClube === 'carregando') {
            petsList.appendChild(mensagemEstadoPets('Carregando seus pets…'));
        } else if (estadoPetsClube === 'deslogado') {
            petsList.appendChild(mensagemEstadoPets('Entre na sua conta para ver seus pets.', 'Entrar', () => { window.location.href='../index.html'; }));
        } else if (estadoPetsClube === 'erro') {
            petsList.appendChild(mensagemEstadoPets('Não foi possível carregar seus pets agora. Isso não quer dizer que você não tenha pet cadastrado.', 'Tentar de novo', loadPetsClube));
        } else if (registeredPets.length === 0) {

            const emptyMessage = document.createElement("div");

            emptyMessage.className = "empty-state";

            emptyMessage.textContent = "Nenhum pet cadastrado ainda. Cadastre em Meus Pets na página principal.";

            petsList.appendChild(emptyMessage);

        } else {

            // Cria e adiciona um cartão para cada pet cadastrado.
            registeredPets.forEach(pet => {

                petsList.appendChild(createPetCard(pet, true));
            });
        }
    }


    // Atualiza a prévia de pets exibida na página inicial.
    if (homePets) {

        homePets.replaceChildren();


        // Orienta o cliente a cadastrar seu primeiro pet.
        // Exibe o convite para cadastrar o primeiro pet.
        if (estadoPetsClube !== 'ok') {
            homePets.appendChild(mensagemEstadoPets(
                estadoPetsClube==='carregando' ? 'Carregando seus pets…' :
                estadoPetsClube==='deslogado' ? 'Entre na sua conta para ver seus pets.' :
                'Não foi possível carregar seus pets agora.',
                estadoPetsClube==='erro' ? 'Tentar de novo' : null, loadPetsClube));
        } else if (registeredPets.length === 0) {

            const emptyMessage = document.createElement("div");

            emptyMessage.className = "empty-state";

            // Adiciona o ícone dos pets.
            const icon = document.createElement("img");

            icon.className = "quick-icon";
            icon.src = "../img/pets.png";
            icon.alt = "";

            // Adiciona a mensagem.
            const message = document.createElement("p");

            message.textContent = "Cadastre seu primeiro pet!";

            // O botão de cadastro é fixo, logo abaixo da prévia,
            // então não é recriado aqui.
            emptyMessage.append(icon, message);

            homePets.appendChild(emptyMessage);

        } else {

            // Mostra no máximo três pets na página inicial.
            registeredPets.slice(0, 3).forEach(pet => {

                homePets.appendChild(createPetCard(pet));
            });
        }
    }


    // Atualiza os campos de seleção utilizados em agendamentos
    // e consultas veterinárias.
    updatePetSelects();
}


/* =========================================================
   14. ATUALIZAÇÃO DOS CAMPOS DE SELEÇÃO DE PETS

   Os formulários de agendamento e consulta precisam permitir
   que o cliente escolha qual pet receberá o atendimento.

   Esta função atualiza as opções desses campos sempre que
   um novo pet é cadastrado.
========================================================= */

function updatePetSelects() {

    const selects = [
        appointmentPetFilter,
        consultationPet
    ];


    selects.forEach(select => {

        // Ignora os campos que não existem nesta página.
        if (!select) {
            return;
        }


        // Guarda a seleção atual para tentar mantê-la depois
        // da atualização das opções.
        const currentValue = select.value;


        // Remove as opções antigas.
        select.replaceChildren();


        // Cria a opção inicial de cada campo.
        const defaultOption = document.createElement("option");

        defaultOption.value = "";

        defaultOption.textContent = select === appointmentPetFilter
            ? "Todos os pets"
            : "Selecione seu pet";

        select.appendChild(defaultOption);


        // Adiciona os pets cadastrados como opções.
        registeredPets.forEach(pet => {

            const option = document.createElement("option");

            option.value = pet.id;

            option.textContent = nomeExibicaoClube(pet.name);

            select.appendChild(option);
        });


        // Tenta restaurar a seleção anterior.
        // Se o pet não estiver mais na lista, o navegador
        // manterá a opção padrão.
        select.value = currentValue;
    });
}


/* =========================================================
   15. ENVIO DO FORMULÁRIO DE CADASTRO DE PET

   Quando o tutor envia o formulário:

   1. O envio padrão do navegador é interrompido.
   2. Os valores dos campos são coletados.
   3. Os dados básicos são validados.
   4. Um identificador temporário é criado.
   5. O pet é adicionado à lista de testes.
   6. As listas e seleções são atualizadas.
   7. O formulário é fechado.

   ATENÇÃO:
   Isso ainda não representa um cadastro permanente.
========================================================= */

if (petForm) {
    petForm.addEventListener("submit", async event => {
        event.preventDefault();
        const formData = new FormData(petForm);
        const corpo = {
            nome: String(formData.get("petName") || "").trim(),
            especie: String(formData.get("petSpecies") || ""),
            raca: String(formData.get("petBreed") || "").trim() || null,
            sexo: String(formData.get("petSex") || "") || null,
            data_nascimento: String(formData.get("petBirth") || "") || null,
            peso_kg: formData.get("petWeight") ? Number(formData.get("petWeight")) : null,
            informacoes_saude: String(formData.get("petHealth") || "").trim() || null,
            foto_url: fotoPetValida(fotoPetClube) ? fotoPetClube : null,
            avatar_modelo: modeloPetPorId(modeloPetClube)
                ? modeloPetClube : null
        };
        if (!corpo.nome || !corpo.especie) {
            mostrarErroFormularioClube(petForm,
                "Preencha o nome e a espécie do pet.");
            return;
        }
        try {
            const r = await fetch(`${API_BASE_URL_CLUBE}/api/pets`, {
                method:'POST', credentials:'include',
                headers:{'Content-Type':'application/json'}, body: JSON.stringify(corpo)
            });
            if (r.status === 401) { mostrarErroFormularioClube(petForm, 'Entre na sua conta para cadastrar o pet.'); window.location.href='../index.html'; return; }
            const dados = await r.json().catch(() => ({}));
            if (!r.ok) { mostrarErroFormularioClube(petForm, dados.mensagem || 'Não foi possível cadastrar o pet.'); return; }
            closePetForm();
            await loadPetsClube();
        } catch(e) { console.error('Erro ao cadastrar pet:', e); mostrarErroFormularioClube(petForm, 'Não foi possível cadastrar o pet agora. Tente de novo.'); }
    });
}


/* =========================================================
   16. FORMULÁRIOS QUE AINDA DEPENDEM DO BACKEND

   Os formulários abaixo precisam de integração com o servidor:

   - Consulta veterinária.
   - Abertura de atendimento de suporte.
   - Resposta de atendimento.
   - Atualização dos dados pessoais.

   Até essa integração existir, o JavaScript apenas informa
   que a funcionalidade ainda não está disponível.

   Não exibimos mensagens de agendamento confirmado,
   pagamento aprovado ou dados salvos.
========================================================= */

const consultationForm = document.getElementById("consultationForm");

const supportForm = document.getElementById("supportForm");

const supportReplyForm = document.getElementById("supportReplyForm");

const personalDataForm = document.getElementById("personalDataForm");


/*
   Função temporária para impedir o envio de formulários que
   ainda não possuem uma rota de backend.

   O aviso deixa claro que nenhuma informação foi enviada.
*/
function showBackendNotice(event) {

    event.preventDefault();

    mostrarAvisoFormularioClube(event.target,
        "Esta funcionalidade ainda precisa ser conectada ao " +
        "sistema da Dengo. Nenhuma informação foi enviada ou salva.");
}


// Percorre os formulários que dependem do backend e adiciona
// o aviso temporário quando o cliente tenta enviá-los.
[
    supportForm,
    supportReplyForm
].forEach(form => {

    if (form) {
        form.addEventListener("submit", showBackendNotice);
    }
});



/* =========================================================
   EDITAR NOME E SOBRENOME (Meus dados)

   PATCH /api/perfil/nome { nome, sobrenome } — só o nome;
   e-mail, WhatsApp e CPF não mudam nesta tela nem nesta
   rota. Ao salvar, saudação e campos atualizam na hora e o
   nome novo persiste ao recarregar (vem de /api/auth/me).
========================================================= */

function preencherNomePerfilClube(nomeCompleto) {
    const partes = String(nomeCompleto || "").trim()
        .split(/\s+/).filter(Boolean);
    const campoNome = document.getElementById("customerFirstName");
    const campoSobrenome =
        document.getElementById("customerLastName");
    if (campoNome) campoNome.value = partes[0] || "";
    if (campoSobrenome) {
        campoSobrenome.value = partes.slice(1).join(" ");
    }
}

if (personalDataForm) {
    personalDataForm.addEventListener("submit", async evento => {
        evento.preventDefault();
        const campoNome = document.getElementById("customerFirstName");
        const campoSobrenome =
            document.getElementById("customerLastName");
        const status = document.getElementById("personalDataStatus");
        const botao = document.getElementById("savePersonalDataButton");
        const nome = campoNome ? campoNome.value.trim() : "";
        const sobrenome = campoSobrenome
            ? campoSobrenome.value.trim() : "";
        function avisar(texto) {
            if (status) status.textContent = texto;
        }
        if (!nome || !sobrenome) {
            avisar("Informe o nome e o sobrenome para salvar.");
            (nome ? campoSobrenome : campoNome)?.focus();
            return;
        }
        if (nome.length > 60 || sobrenome.length > 80) {
            avisar("Nome ou sobrenome longo demais. Confira e tente de novo.");
            return;
        }
        avisar("");
        if (botao) {
            botao.disabled = true;
            botao.textContent = "Salvando…";
        }
        try {
            const resposta = await fetch(
                API_BASE_URL_CLUBE + "/api/perfil/nome", {
                    method: "PATCH",
                    credentials: "include",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ nome, sobrenome })
                });
            const corpo = await resposta.json().catch(() => ({}));
            if (!resposta.ok) {
                throw new Error(corpo.mensagem || corpo.erro ||
                    "Não foi possível salvar o nome agora.");
            }
            const salvo = (corpo.cliente &&
                (corpo.cliente.full_name || corpo.cliente.nome)) ||
                corpo.full_name || corpo.nome ||
                (nome + " " + sobrenome);
            clubeConfig.customerFullName =
                nomeExibicaoClube(salvo);
            clubeConfig.customerName =
                clubeConfig.customerFullName.split(/\s+/)[0] ||
                "Cliente";
            if (customerNameElement) {
                customerNameElement.textContent =
                    clubeConfig.customerName;
            }
            preencherNomePerfilClube(clubeConfig.customerFullName);
            avisar("Nome atualizado para " +
                clubeConfig.customerFullName +
                ". Os demais campos desta tela não foram alterados.");
        } catch (erro) {
            // Erro fica na tela, sem apagar o digitado.
            avisar("Não foi possível salvar: " + erro.message);
        } finally {
            if (botao) {
                botao.disabled = false;
                botao.textContent = "Salvar nome";
            }
        }
    });
}

/* =========================================================
   17. AÇÕES DA CONTA QUE AINDA NÃO ESTÃO CONECTADAS

   Algumas funções precisam de comunicação com o servidor
   para serem executadas com segurança.

   Exemplos:
   - Alterar e-mail.
   - Alterar WhatsApp.
   - Alterar senha.
   - Gerenciar assinatura Premium.

   Como essas integrações ainda não existem, os botões
   exibem avisos informativos.
========================================================= */


/* Informa que a alteração de e-mail dependerá de verificação. */

document.querySelectorAll('[data-action="change-email"]').forEach(button => {

    button.addEventListener("click", () => {

        alert(
            "A alteração de e-mail será disponibilizada após a integração com o sistema de verificação."
        );
    });
});


/* Informa que a alteração de WhatsApp dependerá de um código. */

document.querySelectorAll('[data-action="change-phone"]').forEach(button => {

    button.addEventListener("click", () => {

        alert(
            "A alteração de WhatsApp será disponibilizada após a integração com o envio e a validação do código de confirmação."
        );
    });
});


/* Informa que a alteração de senha dependerá da autenticação. */

document.querySelectorAll('[data-action="change-password"]').forEach(button => {

    button.addEventListener("click", () => {

        alert(
            "A alteração de senha será disponibilizada após a integração com o sistema de autenticação."
        );
    });
});


/* Informa que o gerenciamento da assinatura dependerá
   da integração com o sistema de pagamentos. */

document.querySelectorAll('[data-action="manage-subscription"]').forEach(button => {

    button.addEventListener("click", () => {

        alert(
            "O gerenciamento da assinatura será disponibilizado após a integração com o sistema de pagamentos."
        );
    });
});


/* =========================================================
   18. SAÍDA DA CONTA (sessão real do backend)

   Sair encerra a sessão no servidor (POST /api/auth/logout,
   o mesmo da página inicial). Só redirecionamos depois da
   confirmação — ou se o servidor disser que já não havia
   sessão (401). Em erro, a pessoa continua no Clube com um
   aviso honesto, em vez de achar que saiu.
========================================================= */

const logoutButton = document.getElementById("logoutButton");

const logoutAllButton = document.getElementById("logoutAllButton");

const deleteAccountButton = document.getElementById("deleteAccountButton");

let saindoDaConta = false;

async function encerrarSessaoClube(botao) {
    if (saindoDaConta) return;
    saindoDaConta = true;
    if (botao) botao.disabled = true;
    try {
        const resposta = await fetch(
            API_BASE_URL_CLUBE + "/api/auth/logout", {
                method: "POST",
                credentials: "include",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({})
            });
        if (!resposta.ok && resposta.status !== 401) {
            throw new Error("logout recusado");
        }
        window.location.href = "../index.html";
    } catch (erro) {
        console.error("Erro ao sair da conta:", erro);
        alert(
            "Não foi possível sair da conta agora. " +
            "Sua sessão continua ativa; tente novamente."
        );
        saindoDaConta = false;
        if (botao) botao.disabled = false;
    }
}

function requestLogout() {
    if (!confirm("Deseja realmente sair da sua conta?")) return;
    encerrarSessaoClube(logoutButton);
}

if (logoutButton) {
    logoutButton.addEventListener("click", requestLogout);
}

/* Encerrar sessões em outros aparelhos: usa a rota do
   backend quando ela existir; sem ela, dizemos isso com
   clareza e oferecemos sair deste aparelho. */
if (logoutAllButton) {
    logoutAllButton.addEventListener("click", async () => {
        if (!confirm(
            "Encerrar as sessões da sua conta em outros " +
            "aparelhos? Você continuará conectado aqui."
        )) return;
        logoutAllButton.disabled = true;
        try {
            await chamarRotaSegurancaClube(
                "/api/auth/logout-todas-sessoes",
                { method: "POST", body: JSON.stringify({}) });
            alert(
                "Sessões em outros aparelhos encerradas. " +
                "Esta sessão continua ativa."
            );
        } catch (erro) {
            if (erro.status === 404 || erro.status === 405) {
                alert(
                    "O encerramento de sessões em outros " +
                    "aparelhos ainda não está disponível. " +
                    "Você pode sair da conta neste aparelho " +
                    "pelo botão Sair da conta do seu perfil."
                );
            } else {
                alert(
                    "Não foi possível encerrar as outras " +
                    "sessões agora. Tente novamente."
                );
            }
        } finally {
            logoutAllButton.disabled = false;
        }
    });
}

/* Reenvio do link de verificação de e-mail (autenticado). */
const reenviarVerificacaoButton =
    document.getElementById("reenviarVerificacaoButton");

if (reenviarVerificacaoButton) {
    reenviarVerificacaoButton.addEventListener("click", async () => {
        const texto = document.getElementById(
            "textoAvisoEmailNaoVerificado");
        reenviarVerificacaoButton.disabled = true;
        try {
            await chamarRotaSegurancaClube(
                "/api/auth/reenviar-verificacao-email",
                { method: "POST", body: JSON.stringify({}) });
            if (texto) {
                texto.textContent =
                    "Se sua conta ainda precisar de " +
                    "verificação, enviamos um novo link para " +
                    "o seu e-mail. Confira também a caixa de spam.";
            }
            reenviarVerificacaoButton.remove();
        } catch (erro) {
            if (texto) {
                texto.textContent = erro.status === 429
                    ? "Muitos pedidos em pouco tempo. Aguarde " +
                        "alguns minutos e tente de novo."
                    : "Não foi possível reenviar agora. Tente " +
                        "novamente em instantes ou fale com a " +
                        "loja pelo WhatsApp.";
            }
            reenviarVerificacaoButton.disabled = false;
        }
    });
}

/* =========================================================
   19. EXCLUSÃO DA CONTA (com confirmação de senha)

   A tela explica a retenção legal antes; a exclusão pede a
   senha atual e uma confirmação explícita. Quem exclui ou
   anonimiza de verdade é o backend — aqui só enviamos o
   pedido autenticado e mostramos o resultado real.
========================================================= */

const deleteAccountForm = document.getElementById("deleteAccountForm");

if (deleteAccountButton && deleteAccountForm) {
    deleteAccountButton.addEventListener("click", () => {
        const abrir = deleteAccountForm.hidden;
        deleteAccountForm.hidden = !abrir;
        deleteAccountButton.setAttribute(
            "aria-expanded", String(abrir));
        if (abrir) {
            const campoSenha = document.getElementById(
                "deleteAccountPassword");
            if (campoSenha) campoSenha.focus();
        }
    });

    const cancelDeleteAccountButton = document.getElementById(
        "cancelDeleteAccountButton");
    if (cancelDeleteAccountButton) {
        cancelDeleteAccountButton.addEventListener("click", () => {
            deleteAccountForm.reset();
            deleteAccountForm.hidden = true;
            deleteAccountButton.setAttribute("aria-expanded", "false");
            const status = document.getElementById(
                "deleteAccountStatus");
            if (status) status.textContent = "";
            deleteAccountButton.focus();
        });
    }

    deleteAccountForm.addEventListener("submit", async evento => {
        evento.preventDefault();
        const status = document.getElementById("deleteAccountStatus");
        const senha = document.getElementById(
            "deleteAccountPassword").value;
        const entendeu = document.getElementById(
            "deleteAccountUnderstanding").checked;
        const botaoConfirmar = document.getElementById(
            "confirmDeleteAccountButton");

        if (!senha) {
            if (status) {
                status.textContent =
                    "Digite sua senha para confirmar a exclusão.";
            }
            return;
        }
        if (!entendeu) {
            if (status) {
                status.textContent =
                    "Confirme que você entendeu que a exclusão " +
                    "é definitiva.";
            }
            return;
        }
        if (!confirm(
            "Excluir sua conta definitivamente? " +
            "Essa ação não pode ser desfeita."
        )) return;

        if (botaoConfirmar) botaoConfirmar.disabled = true;
        if (status) status.textContent = "Excluindo sua conta…";
        try {
            await chamarRotaSegurancaClube(
                "/api/auth/excluir-conta",
                {
                    method: "POST",
                    body: JSON.stringify({ senha })
                });
            deleteAccountForm.reset();
            alert(
                "Sua conta foi excluída. Registros que a lei " +
                "obriga a conservar ficam guardados pelo prazo " +
                "legal. Obrigado por ter feito parte do Clube Dengo."
            );
            window.location.href = "../index.html";
        } catch (erro) {
            if (status) {
                status.textContent =
                    erro.status === 401 || erro.status === 403
                        ? "Senha incorreta. Confira e tente de novo."
                        : erro.status === 404 || erro.status === 405
                            ? "A exclusão pelo site ainda não está " +
                                "disponível. Fale com a loja pelo " +
                                "WhatsApp para solicitar a exclusão."
                            : "Não foi possível excluir agora: " +
                                erro.message;
            }
            if (botaoConfirmar) botaoConfirmar.disabled = false;
        }
    });
}


/* =========================================================
   20. PREFERÊNCIAS DE COMUNICAÇÃO

   O cliente escolhe se quer receber ofertas por e-mail
   e/ou por WhatsApp quando houver campanhas. A escolha
   fica guardada na conta dele (opt-in: o padrão é
   desligado) e ainda não gera nenhum envio.

   Contrato com o backend:
   - GET /api/preferencias-comunicacao
     -> { preferencias: { ofertas_email, ofertas_whatsapp } }
   - PATCH /api/preferencias-comunicacao
     corpo { ofertas_email, ofertas_whatsapp }
     -> mesma resposta

   Enquanto as preferências salvas não chegam, as caixas
   ficam desativadas e indeterminadas: a tela não finge
   um valor que ainda não conhece. Sem sessão (401), a
   tela pede o login com o caminho para entrar.
========================================================= */

const emailPromotions = document.getElementById("emailPromotions");

const whatsappPromotions = document.getElementById(
    "whatsappPromotions"
);

const saveNotificationPreferences = document.getElementById(
    "saveNotificationPreferences"
);

const retryNotificationPreferences = document.getElementById(
    "retryNotificationPreferences"
);

const notificationPreferencesLogin = document.getElementById(
    "notificationPreferencesLogin"
);

const notificationPreferencesStatus = document.getElementById(
    "notificationPreferencesStatus"
);

let preferenciasComunicacaoCarregadas = false;
let preferenciasComunicacaoCarregando = false;
let preferenciasComunicacaoSalvando = false;

function mostrarStatusPreferencias(mensagem, tipo) {

    if (!notificationPreferencesStatus) {
        return;
    }

    notificationPreferencesStatus.textContent = mensagem;
    notificationPreferencesStatus.dataset.tipo = tipo || "info";
}

function definirControlesPreferencias(habilitados) {

    [emailPromotions, whatsappPromotions].forEach(caixa => {

        if (caixa) {
            caixa.disabled = !habilitados;
        }
    });

    if (saveNotificationPreferences) {
        saveNotificationPreferences.disabled = !habilitados;
    }
}

function mostrarAcoesPreferencias(mostrarLogin, mostrarTentarDeNovo) {

    if (notificationPreferencesLogin) {
        notificationPreferencesLogin.hidden = !mostrarLogin;
    }

    if (retryNotificationPreferences) {
        retryNotificationPreferences.hidden = !mostrarTentarDeNovo;
    }
}

/* Aplica na tela o que o servidor devolveu. Só aceita o
   formato do contrato; qualquer outra coisa é erro, para
   não mostrar uma preferência inventada. */
function aplicarPreferenciasComunicacao(dados) {

    const preferencias = dados && dados.preferencias;

    if (
        !preferencias ||
        typeof preferencias.ofertas_email !== "boolean" ||
        typeof preferencias.ofertas_whatsapp !== "boolean"
    ) {
        throw new Error("Resposta de preferências inesperada.");
    }

    if (emailPromotions) {
        emailPromotions.checked = preferencias.ofertas_email;
        emailPromotions.indeterminate = false;
    }

    if (whatsappPromotions) {
        whatsappPromotions.checked = preferencias.ofertas_whatsapp;
        whatsappPromotions.indeterminate = false;
    }
}

function pedirLoginPreferencias() {

    preferenciasComunicacaoCarregadas = false;
    definirControlesPreferencias(false);
    if (emailPromotions) {
        emailPromotions.indeterminate = true;
    }
    if (whatsappPromotions) {
        whatsappPromotions.indeterminate = true;
    }
    mostrarAcoesPreferencias(true, true);
    mostrarStatusPreferencias(
        "Entre na sua conta para ver e salvar suas " +
        "preferências de comunicação.",
        "erro"
    );
}

async function carregarPreferenciasComunicacao() {

    if (
        preferenciasComunicacaoCarregadas ||
        preferenciasComunicacaoCarregando ||
        preferenciasComunicacaoSalvando ||
        !emailPromotions ||
        !whatsappPromotions
    ) {
        return;
    }

    preferenciasComunicacaoCarregando = true;
    definirControlesPreferencias(false);
    mostrarAcoesPreferencias(false, false);
    emailPromotions.indeterminate = true;
    whatsappPromotions.indeterminate = true;
    mostrarStatusPreferencias(
        "Carregando suas preferências...",
        "info"
    );

    try {

        const resposta = await fetch(
            API_BASE_URL_CLUBE + "/api/preferencias-comunicacao",
            {
                method: "GET",
                credentials: "include",
                headers: { "Accept": "application/json" }
            }
        );

        if (resposta.status === 401) {
            pedirLoginPreferencias();
            return;
        }

        if (!resposta.ok) {
            throw new Error(
                "Não foi possível carregar as preferências."
            );
        }

        aplicarPreferenciasComunicacao(await resposta.json());

        preferenciasComunicacaoCarregadas = true;
        definirControlesPreferencias(true);
        mostrarAcoesPreferencias(false, false);
        mostrarStatusPreferencias(
            "Estas são as preferências guardadas na sua conta.",
            "info"
        );

    } catch (erro) {

        console.error(
            "Erro ao carregar preferências de comunicação:",
            erro
        );

        preferenciasComunicacaoCarregadas = false;
        definirControlesPreferencias(false);
        mostrarAcoesPreferencias(false, true);
        mostrarStatusPreferencias(
            "Não foi possível carregar suas preferências agora. " +
            "Nada foi alterado; tente de novo.",
            "erro"
        );

    } finally {

        preferenciasComunicacaoCarregando = false;
    }
}

async function salvarPreferenciasComunicacao() {

    if (
        !preferenciasComunicacaoCarregadas ||
        preferenciasComunicacaoSalvando ||
        !emailPromotions ||
        !whatsappPromotions ||
        !saveNotificationPreferences
    ) {
        return;
    }

    preferenciasComunicacaoSalvando = true;
    definirControlesPreferencias(false);
    mostrarAcoesPreferencias(false, false);
    saveNotificationPreferences.textContent = "Salvando...";
    mostrarStatusPreferencias(
        "Salvando suas preferências...",
        "info"
    );

    try {

        const resposta = await fetch(
            API_BASE_URL_CLUBE + "/api/preferencias-comunicacao",
            {
                method: "PATCH",
                credentials: "include",
                headers: {
                    "Accept": "application/json",
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    ofertas_email: emailPromotions.checked,
                    ofertas_whatsapp: whatsappPromotions.checked
                })
            }
        );

        if (resposta.status === 401) {
            pedirLoginPreferencias();
            return;
        }

        if (!resposta.ok) {
            throw new Error(
                "Não foi possível salvar as preferências."
            );
        }

        /* Mostra o que o servidor confirmou, não só o que
           foi clicado. */
        aplicarPreferenciasComunicacao(await resposta.json());

        definirControlesPreferencias(true);
        mostrarStatusPreferencias(
            "Preferências salvas. Elas ficam guardadas para " +
            "quando houver campanhas de ofertas.",
            "sucesso"
        );

    } catch (erro) {

        console.error(
            "Erro ao salvar preferências de comunicação:",
            erro
        );

        definirControlesPreferencias(true);
        mostrarStatusPreferencias(
            "Não foi possível salvar suas preferências agora. " +
            "Suas preferências anteriores continuam valendo; " +
            "tente de novo.",
            "erro"
        );

    } finally {

        preferenciasComunicacaoSalvando = false;
        saveNotificationPreferences.textContent =
            "Salvar preferências";
    }
}

if (saveNotificationPreferences) {

    saveNotificationPreferences.addEventListener(
        "click",
        salvarPreferenciasComunicacao
    );
}

if (retryNotificationPreferences) {

    retryNotificationPreferences.addEventListener("click", () => {

        preferenciasComunicacaoCarregadas = false;
        carregarPreferenciasComunicacao();
    });
}


/* =========================================================
   21. MARCAR NOTIFICAÇÕES COMO LIDAS

   O botão marca todas como lidas no servidor, limpa o
   destaque da lista e zera o selo do coração. Abrir a
   seção já faz isso mantendo o destaque da visualização;
   este botão serve para limpar de vez ou tentar de novo
   se a marcação automática falhar.
========================================================= */

const markAllNotificationsRead = document.getElementById(
    "markAllNotificationsRead"
);


if (markAllNotificationsRead) {

    markAllNotificationsRead.addEventListener("click", () => {
        marcarTodasNotificacoesLidas(true);
    });
}


/* =========================================================
   22. INICIALIZAÇÃO DA ÁREA DO CLIENTE

   Este evento é executado quando o documento HTML termina
   de ser carregado e seus elementos estão disponíveis.

   As ações iniciais são:
   1. Carregar as informações temporárias do cliente.
   2. Exibir os dados do plano e dos pontos.
   3. Renderizar a lista de pets.
   4. Abrir a seção inicial.
   
   Futuramente, antes de mostrar essa área, também deverá
   existir uma verificação de autenticação no backend.
========================================================= */

document.addEventListener("DOMContentLoaded", () => {

    // Atualiza o nome e as informações gerais do cliente.
    loadCustomerInformation();


    // Exibe a lista de pets ou a mensagem de lista vazia.
    carregarComprasClube();
    carregarPontosClube();
    loadPetsClube();
    carregarAgendaClube();
    carregarNotificacoesClube();


    // Define a página inicial como a primeira seção exibida.
    navigateToSection("inicio");
});


/* ========================================
   VETERINÁRIOS DO CLUBE DENGO

   Os cartões vêm de GET /api/veterinarios (os mesmos
   veterinários ativos cadastrados pela proprietária na
   Central), com especialidade, valor, modalidade e
   horários. Solicitar agendamento abre a consulta com o
   veterinário já escolhido, o valor dele (nunca zero) e
   os horários livres dele naquele dia.

   Sem veterinário cadastrado na API (ou com a API fora),
   nenhum nome, especialidade ou preço é inventado: as
   listas mostram um aviso honesto e o agendamento segue
   sem veterinário escolhido, com valor a confirmar e a
   loja confirmando quem atende. Enquanto a API carrega,
   só aparece o estado de carregamento.
======================================== */

const veterinariansList = document.getElementById("veterinariansList");
const veterinarianProfile = document.getElementById("veterinarianProfile");
const veterinarianProfileContent = document.getElementById(
    "veterinarianProfileContent");
const veterinarianReviews = document.getElementById("veterinarianReviews");
const consultationBooking = document.getElementById("consultationBooking");
const consultationVeterinarian = document.getElementById(
    "consultationVeterinarian");
const consultationModality = document.getElementById(
    "consultationModality");
const consultationDate = document.getElementById("consultationDate");
const availableTimes = document.getElementById("availableTimes");
const consultationPrice = document.getElementById("consultationPrice");
const consultationSummary = document.getElementById("consultationSummary");
const consultationResult = document.getElementById("consultationResult");
const teleconsultaProfissionais = document.getElementById(
    "teleconsultaProfissionais");
const teleconsultaNota = document.getElementById("teleconsultaNota");
const areaPerfilTeleconsulta = document.getElementById(
    "teleconsultaPerfil");

let veterinariosReaisClube = null; // null = ainda não carregou
let veterinarioConsultaId = null;
let modalidadeConsultaClube = "presencial";
let modalidadeAbaConsultaClube = "presencial";
let horarioConsultaClube = null;
let consultaDisponibilidadeClube = 0;

function veterinariosExibidosClube() {
    // Só cadastrados na API; carregando ou vazio = lista vazia.
    return veterinariosReaisClube || [];
}

function veterinarioAtendeModalidadeClube(veterinario, modalidade) {
    const cadastrada = modalidadeVeterinarioClube(veterinario);
    return cadastrada === "ambos" || cadastrada === modalidade;
}

function veterinariosDaAbaConsultaClube() {
    return veterinariosExibidosClube().filter(veterinario =>
        veterinarioAtendeModalidadeClube(
            veterinario, modalidadeAbaConsultaClube));
}

function avisoVeterinariosClube() {
    const aviso = document.createElement("p");
    aviso.className = "veterinarios-vazio";
    aviso.textContent = veterinariosReaisClube === null
        ? "Carregando veterinários da loja…"
        : veterinariosReaisClube.length
            ? "Nenhum veterinário atende por " +
              (modalidadeAbaConsultaClube === "teleconsulta"
                  ? "teleconsulta" : "presencial") +
              " no momento. Escolha a outra modalidade ou fale " +
              "com a loja pelo WhatsApp."
            : "Nenhum veterinário cadastrado no momento. " +
              "Fale com a loja pelo WhatsApp para saber sobre consultas.";
    return aviso;
}

function nomeVeterinarioClube(nome) {
    // Normaliza o tratamento: "DRA ANA", "dra.ana" e
    // "Doutora Ana" viram "Dra. Ana" (idem "Dr.").
    const semTratamento = String(nome || "").trim()
        .replace(/^(doutora|doutor|dra|dr)\.?\s*/i,
            (trecho, tratamento) =>
                /a$/i.test(tratamento) ? "Dra. " : "Dr. ");
    return nomeExibicaoClube(semTratamento);
}

function iniciaisVeterinarioClube(nome) {
    const partes = nomeVeterinarioClube(nome)
        .replace(/^(Dra|Dr)\.\s*/i, "").split(/\s+/).filter(Boolean);
    return ((partes[0] || "V").charAt(0) +
        (partes[1] ? partes[1].charAt(0) : ""))
        .toLocaleUpperCase("pt-BR");
}

function formatarValorClube(centavos) {
    const valor = Number(centavos);
    if (!Number.isFinite(valor) || valor <= 0) return null;
    return (valor / 100).toLocaleString("pt-BR", {
        style: "currency", currency: "BRL"
    });
}

function valorCentavosVeterinarioClube(veterinario) {
    return Number(veterinario.valor_consulta_centavos);
}

function modalidadeVeterinarioClube(veterinario) {
    const modalidade = veterinario && veterinario.modalidade;
    return ["presencial", "teleconsulta", "ambos"].includes(modalidade)
        ? modalidade : "presencial";
}

function rotuloModalidadeClube(veterinario) {
    const modalidade = modalidadeVeterinarioClube(veterinario);
    if (modalidade === "teleconsulta") return "Teleconsulta";
    if (modalidade === "ambos") return "Presencial ou teleconsulta";
    return "Presencial";
}

function rotuloModalidadeEscolhidaClube(modalidade) {
    return modalidade === "teleconsulta" ? "Teleconsulta" : "Presencial";
}

const DIAS_CLUBE = {
    1: "Segunda", 2: "Terça", 3: "Quarta",
    4: "Quinta", 5: "Sexta", 6: "Sábado"
};
const DIAS_CURTO_CLUBE = {
    1: "Seg", 2: "Ter", 3: "Qua", 4: "Qui", 5: "Sex", 6: "Sáb"
};

function gradeHorariosClube(veterinario) {
    const horarios = (veterinario && veterinario.horarios) || {};
    const grade = {};
    Object.keys(DIAS_CLUBE).forEach(dia => {
        const horas = Array.isArray(horarios[dia])
            ? [...new Set(horarios[dia].map(Number))]
                .filter(hora => Number.isInteger(hora) &&
                    hora >= 8 && hora <= 17)
                .sort((a, b) => a - b)
            : [];
        if (horas.length) grade[dia] = horas;
    });
    return grade;
}

function resumoHorariosClube(veterinario) {
    const grade = gradeHorariosClube(veterinario);
    const dias = Object.keys(grade);
    if (!dias.length) {
        return "Segunda a sábado, inícios das 08h às 17h";
    }
    const porHorario = new Map();
    dias.forEach(dia => {
        const chave = grade[dia].join(",");
        if (!porHorario.has(chave)) porHorario.set(chave, []);
        porHorario.get(chave).push(dia);
    });
    return [...porHorario.entries()].map(([chave, diasDoGrupo]) => {
        const horas = chave.split(",").map(Number);
        const rotuloDias = diasDoGrupo.length === 6
            ? "Segunda a sábado"
            : diasDoGrupo.map(dia => DIAS_CURTO_CLUBE[dia]).join(", ");
        const seguidas = horas.every((hora, indice) =>
            indice === 0 || hora === horas[indice - 1] + 1);
        const fmt = hora => String(hora).padStart(2, "0") + "h";
        const rotuloHoras = seguidas && horas.length > 2
            ? "inícios das " + fmt(horas[0]) + " às " +
              fmt(horas[horas.length - 1])
            : horas.map(fmt).join(", ");
        return rotuloDias + ": " + rotuloHoras;
    }).join(" · ");
}

function veterinarioRealSelecionadoClube() {
    if (!veterinariosReaisClube || veterinarioConsultaId === null) {
        return null;
    }
    return veterinariosReaisClube.find(veterinario =>
        String(veterinario.id) === String(veterinarioConsultaId)) || null;
}

function modalidadeEfetivaClube() {
    const veterinario = veterinarioRealSelecionadoClube();
    if (!veterinario) return modalidadeConsultaClube;
    const modalidade = modalidadeVeterinarioClube(veterinario);
    return modalidade === "ambos" ? modalidadeConsultaClube : modalidade;
}

/* Cartão da lista de consultas. */
function createVeterinarianCard(veterinario) {
    const card = document.createElement("article");
    card.className = "veterinarian-card";

    const avatar = document.createElement("div");
    avatar.className = "veterinarian-avatar";
    avatar.textContent = iniciaisVeterinarioClube(veterinario.nome);

    const information = document.createElement("div");
    information.className = "veterinarian-information";

    const name = document.createElement("h3");
    name.textContent = nomeVeterinarioClube(veterinario.nome);

    const specialty = document.createElement("p");
    specialty.textContent = veterinario.especialidade ||
        "Clínica geral";

    const meta = document.createElement("p");
    meta.className = "veterinarian-meta";
    meta.textContent = rotuloModalidadeClube(veterinario) + " · " +
        resumoHorariosClube(veterinario);

    const price = document.createElement("p");
    price.className = "veterinarian-price";
    const valor = formatarValorClube(
        valorCentavosVeterinarioClube(veterinario));
    price.textContent =
        "Consulta: " + (valor || "valor a confirmar pela loja");

    const button = document.createElement("button");
    button.type = "button";
    button.className = "secondary-button";
    button.textContent = "Conhecer perfil";
    button.addEventListener("click", () => {
        showVeterinarianProfile(veterinario.id);
    });

    information.append(name, specialty, meta, price);
    card.append(avatar, information, button);
    return card;
}

function renderVeterinarians() {
    if (veterinariansList) {
        veterinariansList.replaceChildren();
        const exibidos = veterinariosDaAbaConsultaClube();
        if (!exibidos.length) {
            veterinariansList.appendChild(avisoVeterinariosClube());
        }
        exibidos.forEach(veterinario => {
            veterinariansList.appendChild(
                createVeterinarianCard(veterinario));
        });
    }
    renderTeleconsultaProfissionais();
    preencherEscolhaVeterinarioConsulta();
}

/* Cartões da página inicial refletem os cadastrados. */
function renderTeleconsultaProfissionais() {
    if (!teleconsultaProfissionais) return;
    teleconsultaProfissionais.replaceChildren();
    if (!veterinariosExibidosClube().length) {
        teleconsultaProfissionais.appendChild(
            avisoVeterinariosClube());
    }
    veterinariosExibidosClube().forEach(veterinario => {
        const card = document.createElement("article");
        const avatar = document.createElement("div");
        avatar.className = "teleconsulta-avatar";
        avatar.textContent = iniciaisVeterinarioClube(veterinario.nome);
        const nome = document.createElement("strong");
        nome.textContent = nomeVeterinarioClube(veterinario.nome);
        const especialidade = document.createElement("span");
        especialidade.textContent = veterinario.especialidade ||
            "Clínica geral";
        const meta = document.createElement("span");
        meta.className = "teleconsulta-meta";
        const valor = formatarValorClube(
            valorCentavosVeterinarioClube(veterinario));
        meta.textContent = rotuloModalidadeClube(veterinario) +
            (valor ? " · " + valor : "");
        card.append(avatar, nome, especialidade, meta);
        card.addEventListener("click", () => {
            mostrarPerfilTeleconsulta(veterinario);
        });
        teleconsultaProfissionais.appendChild(card);
    });
    if (teleconsultaNota) {
        const valores = veterinariosExibidosClube()
            .map(item => Number(item.valor_consulta_centavos))
            .filter(valor => Number.isFinite(valor) && valor > 0);
        const menorValor = valores.length
            ? formatarValorClube(Math.min(...valores)) : null;
        teleconsultaNota.textContent =
            veterinariosReaisClube === null
                ? "Carregando veterinários da loja…"
                : veterinariosReaisClube.length
                    ? "Veterinários cadastrados pela loja. Toque em " +
                      "um cartão para conhecer o perfil." +
                      (menorValor
                          ? " Consultas a partir de " + menorValor +
                            ", conforme o veterinário escolhido."
                          : "")
                    : "Nenhum veterinário cadastrado no momento.";
    }
}

function mostrarPerfilTeleconsulta(veterinario) {
    if (!areaPerfilTeleconsulta) return;
    areaPerfilTeleconsulta.replaceChildren();
    const conteudo = document.createElement("div");
    conteudo.className = "teleconsulta-perfil-conteudo";
    const etiqueta = document.createElement("span");
    etiqueta.className = "teleconsulta-perfil-etiqueta";
    etiqueta.textContent = "Veterinário da loja";
    const titulo = document.createElement("h3");
    titulo.textContent = nomeVeterinarioClube(veterinario.nome);
    const especialidade = document.createElement("strong");
    especialidade.textContent = veterinario.especialidade ||
        "Clínica geral";
    const descricao = document.createElement("p");
    const valor = formatarValorClube(
        valorCentavosVeterinarioClube(veterinario));
    descricao.textContent = [
        rotuloModalidadeClube(veterinario),
        resumoHorariosClube(veterinario),
        valor ? "Consulta: " + valor : "Valor a confirmar pela loja"
    ].join(" · ");
    conteudo.append(etiqueta, titulo, especialidade, descricao);
    areaPerfilTeleconsulta.appendChild(conteudo);
    areaPerfilTeleconsulta.classList.add("ativo");
}

/* Perfil com solicitar agendamento já com o veterinário. */
function showVeterinarianProfile(veterinarianId) {
    const veterinario = veterinariosExibidosClube().find(
        item => String(item.id) === String(veterinarianId));
    if (!veterinario || !veterinarianProfileContent) return;

    veterinarianProfileContent.replaceChildren();

    const title = document.createElement("h2");
    title.textContent = nomeVeterinarioClube(veterinario.nome);

    const specialty = document.createElement("p");
    specialty.textContent = veterinario.especialidade || "Clínica geral";

    const meta = document.createElement("p");
    meta.textContent = rotuloModalidadeClube(veterinario) + " · " +
        resumoHorariosClube(veterinario);

    const price = document.createElement("p");
    const valor = formatarValorClube(
        valorCentavosVeterinarioClube(veterinario));
    price.textContent = "Valor da consulta: " +
        (valor || "a confirmar pela loja");

    const bookingButton = document.createElement("button");
    bookingButton.type = "button";
    bookingButton.className = "primary-button";
    bookingButton.textContent = "Solicitar agendamento";
    bookingButton.addEventListener("click", () => {
        abrirAgendamentoConsulta(veterinario.id);
    });

    veterinarianProfileContent.append(
        title, specialty, meta);
    if (veterinario.apresentacao) {
        const presentation = document.createElement("p");
        presentation.textContent = veterinario.apresentacao;
        veterinarianProfileContent.appendChild(presentation);
    }
    if (veterinario.experiencia) {
        const experience = document.createElement("p");
        experience.textContent = veterinario.experiencia;
        veterinarianProfileContent.appendChild(experience);
    }
    veterinarianProfileContent.append(price, bookingButton);

    veterinarianProfile.hidden = false;
    if (consultationBooking) consultationBooking.hidden = true;

    if (veterinarianReviews) {
        veterinarianReviews.replaceChildren();
        const message = document.createElement("p");
        message.textContent =
            "Ao solicitar, o horário fica reservado e a loja " +
            "confirma o agendamento.";
        veterinarianReviews.appendChild(message);
    }

    veterinarianProfile.scrollIntoView({
        behavior: "smooth", block: "start"
    });
}

/* Escolha de veterinário dentro do agendamento da consulta. */
function preencherEscolhaVeterinarioConsulta() {
    if (!consultationVeterinarian) return;
    const atual = veterinarioConsultaId;
    consultationVeterinarian.replaceChildren();
    if (veterinariosReaisClube === null) {
        const opcao = document.createElement("option");
        opcao.value = "";
        opcao.textContent = "Carregando veterinários…";
        consultationVeterinarian.appendChild(opcao);
        consultationVeterinarian.disabled = true;
        return;
    }
    if (!veterinariosDaAbaConsultaClube().length) {
        const opcao = document.createElement("option");
        opcao.value = "";
        opcao.textContent =
            veterinariosReaisClube.length
            ? "Nenhum veterinário nesta modalidade"
            : "A loja confirma quem vai atender seu pet";
        consultationVeterinarian.appendChild(opcao);
        consultationVeterinarian.disabled = true;
        return;
    }
    consultationVeterinarian.disabled = false;
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Escolha o veterinário";
    consultationVeterinarian.appendChild(placeholder);
    veterinariosDaAbaConsultaClube().forEach(veterinario => {
        const opcao = document.createElement("option");
        opcao.value = String(veterinario.id);
        const valor = formatarValorClube(
            veterinario.valor_consulta_centavos);
        opcao.textContent = nomeVeterinarioClube(veterinario.nome) +
            (veterinario.especialidade
                ? " — " + veterinario.especialidade : "") +
            (valor ? " · " + valor : "");
        consultationVeterinarian.appendChild(opcao);
    });
    consultationVeterinarian.value =
        atual === null ? "" : String(atual);
    if (consultationVeterinarian.value !== String(atual)) {
        veterinarioConsultaId = null;
    }
}

function renderizarModalidadeConsultaClube() {
    if (!consultationModality) return;
    const veterinario = veterinarioRealSelecionadoClube();
    // Sem veterinário real, o cliente ainda diz como prefere.
    const mostrar = !veterinario ||
        modalidadeVeterinarioClube(veterinario) === "ambos";
    consultationModality.hidden = !mostrar;
    consultationModality
        .querySelectorAll('input[name="consultationModalityChoice"]')
        .forEach(radio => {
            radio.checked = radio.value === modalidadeConsultaClube;
            radio.closest(".consultation-modality-option")
                ?.classList.toggle("selecionado", radio.checked);
        });
}

/* Valor exibido: o do veterinário escolhido, nunca zero.
   Sem escolha, a partir do menor valor cadastrado; sem
   veterinário cadastrado, valor a confirmar pela loja. */
function atualizarValorConsultaClube() {
    if (!consultationPrice) return;
    const veterinario = veterinarioRealSelecionadoClube();
    let texto = null;
    if (veterinario) {
        texto = formatarValorClube(
            veterinario.valor_consulta_centavos) ||
            "A confirmar pela loja";
    } else if (veterinariosDaAbaConsultaClube().length) {
        const valores = veterinariosDaAbaConsultaClube()
            .map(item => Number(item.valor_consulta_centavos))
            .filter(valor => Number.isFinite(valor) && valor > 0);
        texto = valores.length
            ? "a partir de " + formatarValorClube(Math.min(...valores))
            : "A confirmar pela loja";
    } else if (veterinariosReaisClube) {
        texto = "A confirmar pela loja";
    } else {
        texto = "Carregando…";
    }
    consultationPrice.textContent = texto;

    if (consultationSummary) {
        const modalidade = modalidadeEfetivaClube();
        const partes = [];
        if (veterinario) {
            partes.push(nomeVeterinarioClube(veterinario.nome));
            partes.push(resumoHorariosClube(veterinario));
        }
        if (modalidade) {
            partes.push(rotuloModalidadeEscolhidaClube(modalidade));
        } else if (veterinario &&
            modalidadeVeterinarioClube(veterinario) === "ambos") {
            partes.push("escolha presencial ou teleconsulta");
        }
        if (consultationDate && consultationDate.value) {
            partes.push(consultationDate.value
                .split("-").reverse().join("/"));
        }
        if (horarioConsultaClube) partes.push(horarioConsultaClube);
        consultationSummary.textContent = partes.join(" · ");
    }
}

function preencherHorariosConsultaClube(horarios, aviso) {
    if (!availableTimes) return;
    availableTimes.replaceChildren();
    if (aviso) {
        const mensagem = document.createElement("p");
        mensagem.className = "available-times-aviso";
        mensagem.textContent = aviso;
        availableTimes.appendChild(mensagem);
    }
    const grade = document.createElement("div");
    grade.className = "available-times-grade";
    horarios.forEach(item => {
        const botao = document.createElement("button");
        botao.type = "button";
        botao.className = "available-time" +
            (item.horario === horarioConsultaClube ? " selecionado" : "");
        botao.textContent = item.ocupado
            ? item.horario + " — Ocupado" : item.horario;
        botao.disabled = Boolean(item.ocupado);
        botao.addEventListener("click", () => {
            horarioConsultaClube = item.horario;
            grade.querySelectorAll(".available-time").forEach(outro =>
                outro.classList.toggle("selecionado", outro === botao));
            atualizarValorConsultaClube();
        });
        grade.appendChild(botao);
    });
    availableTimes.appendChild(grade);
}

/* Horários livres daquele veterinário naquele dia. */
async function atualizarHorariosConsultaClube() {
    if (!availableTimes || !consultationDate) return;
    const data = consultationDate.value;
    const veterinario = veterinarioRealSelecionadoClube();
    const consulta = ++consultaDisponibilidadeClube;

    if (veterinariosReaisClube && veterinariosReaisClube.length &&
        !veterinario) {
        horarioConsultaClube = null;
        preencherHorariosConsultaClube([],
            "Escolha o veterinário para ver os horários dele.");
        atualizarValorConsultaClube();
        return;
    }
    if (!data) {
        preencherHorariosConsultaClube([],
            "Escolha a data para ver os horários livres.");
        return;
    }
    preencherHorariosConsultaClube([],
        "Consultando os horários deste dia…");
    try {
        const resposta = await fetch(
            API_BASE_URL_CLUBE + "/api/agendamentos/disponibilidade" +
            "?servico=" + encodeURIComponent("Consulta veterinária") +
            "&data=" + encodeURIComponent(data) +
            (veterinario
                ? "&veterinario_id=" + encodeURIComponent(veterinario.id)
                : ""),
            { credentials: "include" });
        if (!resposta.ok) throw new Error("disponibilidade");
        const corpo = await resposta.json();
        if (consulta !== consultaDisponibilidadeClube) return;
        const horarios = Array.isArray(corpo.horarios)
            ? corpo.horarios : [];
        if (horarioConsultaClube &&
            !horarios.some(item => item.horario ===
                horarioConsultaClube && !item.ocupado)) {
            horarioConsultaClube = null;
        }
        preencherHorariosConsultaClube(horarios,
            corpo.aviso || (horarios.length
                ? "Horários marcados como ocupado já têm outro pet."
                : "Este veterinário não atende neste dia. " +
                  "Escolha outra data ou outro veterinário."));
    } catch (erro) {
        if (consulta !== consultaDisponibilidadeClube) return;
        // Reserva pela grade do veterinário, sem inventar horário.
        let horas = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
        const diaSemana = new Date(data + "T12:00:00Z").getUTCDay();
        if (veterinario) {
            const grade = gradeHorariosClube(veterinario);
            horas = Object.keys(grade).length
                ? (grade[diaSemana] || [])
                : (diaSemana >= 1 && diaSemana <= 6 ? horas : []);
        } else if (diaSemana === 0) {
            horas = [];
        }
        preencherHorariosConsultaClube(
            horas.map(hora => ({
                horario: String(hora).padStart(2, "0") + ":00",
                ocupado: false
            })),
            horas.length
                ? "Não foi possível consultar os horários agora. " +
                  "Escolha um horário e a loja confirma se está livre."
                : "Sem atendimento neste dia. Escolha outra data.");
    }
    atualizarValorConsultaClube();
}

function abrirAgendamentoConsulta(veterinarioId) {
    if (veterinarioId !== null && veterinarioId !== undefined) {
        veterinarioConsultaId = veterinarioId;
        modalidadeConsultaClube = modalidadeAbaConsultaClube;
        horarioConsultaClube = null;
    }
    preencherEscolhaVeterinarioConsulta();
    renderizarModalidadeConsultaClube();
    atualizarValorConsultaClube();
    atualizarHorariosConsultaClube();
    if (consultationBooking) {
        consultationBooking.hidden = false;
        consultationBooking.scrollIntoView({
            behavior: "smooth", block: "start"
        });
    }
}

async function carregarVeterinariosClube() {
    renderVeterinarians();
    atualizarValorConsultaClube();
    try {
        const resposta = await fetch(
            API_BASE_URL_CLUBE + "/api/veterinarios",
            { credentials: "include" });
        const resultado = await resposta.json().catch(() => null);
        if (!resposta.ok) throw new Error("veterinarios");
        const lista = (resultado && resultado.veterinarios) || [];
        veterinariosReaisClube = lista
            .filter(veterinario => veterinario.ativo !== false)
            .sort((a, b) =>
                (Number(a.ordem) || 0) - (Number(b.ordem) || 0));
    } catch (erro) {
        console.error("Veterinários indisponíveis:", erro.message);
        veterinariosReaisClube = [];
    }
    if (veterinarioConsultaId !== null &&
        !veterinarioRealSelecionadoClube()) {
        veterinarioConsultaId = null;
    }
    renderVeterinarians();
    renderizarModalidadeConsultaClube();
    atualizarValorConsultaClube();
    atualizarHorariosConsultaClube();
}

function sincronizarAbaModalidadeConsultaClube() {
    document.querySelectorAll(
        'input[name="consultationTabModality"]').forEach(radio => {
        radio.checked = radio.value === modalidadeAbaConsultaClube;
        radio.closest(".consultation-modality-option")
            ?.classList.toggle("selecionado", radio.checked);
    });
    const nota = document.getElementById("consultationModalityNote");
    if (nota) {
        nota.textContent = modalidadeAbaConsultaClube === "teleconsulta"
            ? "Mostrando só quem atende por teleconsulta."
            : "Mostrando só quem atende presencialmente na loja.";
    }
}

document.querySelectorAll(
    'input[name="consultationTabModality"]').forEach(radio => {
    radio.addEventListener("change", () => {
        if (!radio.checked) return;
        modalidadeAbaConsultaClube = radio.value;
        modalidadeConsultaClube = radio.value;
        const selecionado = veterinarioRealSelecionadoClube();
        if (selecionado && !veterinarioAtendeModalidadeClube(
            selecionado, modalidadeAbaConsultaClube)) {
            veterinarioConsultaId = null;
            horarioConsultaClube = null;
            if (veterinarianProfile) veterinarianProfile.hidden = true;
        }
        sincronizarAbaModalidadeConsultaClube();
        renderVeterinarians();
        renderizarModalidadeConsultaClube();
        atualizarValorConsultaClube();
        atualizarHorariosConsultaClube();
    });
});
sincronizarAbaModalidadeConsultaClube();

if (consultationVeterinarian) {
    consultationVeterinarian.addEventListener("change", () => {
        veterinarioConsultaId = consultationVeterinarian.value || null;
        modalidadeConsultaClube = modalidadeAbaConsultaClube;
        horarioConsultaClube = null;
        renderizarModalidadeConsultaClube();
        atualizarValorConsultaClube();
        atualizarHorariosConsultaClube();
    });
}

if (consultationModality) {
    consultationModality.addEventListener("change", evento => {
        if (evento.target.name !== "consultationModalityChoice") return;
        modalidadeConsultaClube = evento.target.value;
        modalidadeAbaConsultaClube = evento.target.value;
        sincronizarAbaModalidadeConsultaClube();
        renderVeterinarians();
        renderizarModalidadeConsultaClube();
        atualizarValorConsultaClube();
    });
}

if (consultationDate) {
    consultationDate.min = new Date().toISOString().slice(0, 10);
    consultationDate.addEventListener("change", () => {
        horarioConsultaClube = null;
        atualizarHorariosConsultaClube();
    });
}

/* Envio de verdade: POST /api/agendamentos com veterinário,
   modalidade e horário; a confirmação mostra os três e o
   valor, com atalho para avisar a loja no WhatsApp. */
if (consultationForm) {
    consultationForm.addEventListener("submit", async evento => {
        evento.preventDefault();
        const veterinario = veterinarioRealSelecionadoClube();
        const modalidade = modalidadeEfetivaClube();
        const petId = consultationPet ? consultationPet.value : "";
        const data = consultationDate ? consultationDate.value : "";
        const avisar = texto => {
            if (consultationResult) {
                consultationResult.textContent = texto;
            }
        };

        if (veterinariosReaisClube && veterinariosReaisClube.length &&
            !veterinario) {
            avisar("Escolha o veterinário que vai atender seu pet.");
            consultationVeterinarian?.focus();
            return;
        }
        if (veterinario &&
            modalidadeVeterinarioClube(veterinario) === "ambos" &&
            !modalidadeConsultaClube) {
            avisar("Escolha se a consulta será presencial ou por " +
                "teleconsulta.");
            consultationModality
                ?.querySelector('input[type="radio"]')?.focus();
            return;
        }
        if (!petId) {
            avisar("Escolha o pet que será atendido.");
            consultationPet?.focus();
            return;
        }
        if (!data || !horarioConsultaClube) {
            avisar("Escolha a data e um horário livre.");
            consultationDate?.focus();
            return;
        }

        const botao = document.getElementById("consultationSubmit");
        if (botao) {
            botao.disabled = true;
            botao.textContent = "Solicitando…";
        }
        try {
            const resposta = await fetch(
                API_BASE_URL_CLUBE + "/api/agendamentos", {
                    method: "POST",
                    credentials: "include",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        pet_id: Number(petId),
                        servico: "Consulta veterinária",
                        ...(veterinario
                            ? { veterinario_id: Number(veterinario.id) }
                            : {}),
                        ...(modalidade
                            ? { modalidade_consulta: modalidade }
                            : {}),
                        // Consentimento de lembretes: sem marcar
                        // a caixinha, nenhum lembrete é enviado.
                        lembretes_whatsapp: Boolean(document
                            .getElementById("consultationWhatsappReminders")
                            ?.checked),
                        data_hora: data + "T" + horarioConsultaClube +
                            ":00",
                        observacoes: null
                    })
                });
            const corpo = await resposta.json().catch(() => ({}));
            if (resposta.status === 401) {
                avisar("Entre na sua conta para solicitar a consulta.");
                window.location.href = "../index.html";
                return;
            }
            if (!resposta.ok) {
                throw new Error(corpo.mensagem ||
                    "Não foi possível solicitar a consulta.");
            }
            const agendamento = corpo.agendamento || {};
            const modalidadeFinal = agendamento.modalidade_consulta ||
                modalidade;
            const valorFinal = formatarValorClube(
                agendamento.valor_consulta_centavos) ||
                (veterinario
                    ? formatarValorClube(
                        veterinario.valor_consulta_centavos)
                    : null) ||
                "a confirmar pela loja";
            const nomeFinal = agendamento.veterinario_nome
                ? nomeVeterinarioClube(agendamento.veterinario_nome)
                : (veterinario
                    ? nomeVeterinarioClube(veterinario.nome)
                    : "a confirmar pela loja");
            const dataTexto = data.split("-").reverse().join("/");
            const petNome = consultationPet &&
                consultationPet.selectedOptions[0]
                ? consultationPet.selectedOptions[0].textContent.trim()
                : "";
            const linhas = [
                ["Serviço", "Consulta veterinária"],
                ...(petNome ? [["Pet", petNome]] : []),
                ...(clubeConfig.customerFullName
                    ? [["Tutor", clubeConfig.customerFullName]] : []),
                ["Veterinário", nomeFinal],
                ...(modalidadeFinal
                    ? [["Modalidade",
                        rotuloModalidadeEscolhidaClube(modalidadeFinal)]]
                    : []),
                ["Data", dataTexto],
                ["Horário", horarioConsultaClube],
                ["Valor da consulta", valorFinal],
                ["Lembretes no WhatsApp", document
                    .getElementById("consultationWhatsappReminders")
                    ?.checked
                    ? "Autorizados (24h e 1h antes)"
                    : "Não autorizados"]
            ];
            if (consultationResult) {
                consultationResult.replaceChildren();
                const titulo = document.createElement("strong");
                titulo.textContent = (corpo.mensagem ||
                    "Agendamento solicitado! Aguarde a confirmação " +
                    "da Dengo de Pata.") + " ";
                const detalhe = document.createElement("span");
                detalhe.textContent = linhas
                    .map(([rotulo, valor]) => rotulo + ": " + valor)
                    .join(" · ") + ". ";
                consultationResult.append(
                    titulo, detalhe,
                    criarBotaoWhatsAppAgendamentoClube(linhas));
            }
            horarioConsultaClube = null;
            atualizarHorariosConsultaClube();
            carregarAgendaClube();
            carregarNotificacoesClube();
        } catch (erro) {
            console.error("Erro ao solicitar consulta:", erro);
            avisar(erro.message +
                " Confira os dados e tente de novo.");
            atualizarHorariosConsultaClube();
        } finally {
            if (botao) {
                botao.disabled = false;
                botao.textContent = "Solicitar agendamento";
            }
        }
    });
}

/* =========================================================
   MINHA AGENDA: agendamentos reais do cliente

   A lista e a prévia "Próximos agendamentos" vêm de
   GET /api/agendamentos (sessão do cliente), incluindo
   datas futuras. Estado vazio só quando a API devolve
   lista vazia; erro mostra aviso com tentar de novo,
   nunca fingindo que não há agendamento.
========================================================= */

let agendamentosClube = [];
let estadoAgendaClube = "carregando";

const ROTULOS_STATUS_AGENDA = {
    aguardando_confirmacao: "Aguardando confirmação",
    confirmado: "Confirmado",
    em_andamento: "Em andamento",
    concluido: "Concluído",
    recusado: "Recusado",
    cancelado: "Cancelado"
};

function formatarDataHoraAgenda(valor) {
    const data = new Date(valor);
    if (Number.isNaN(data.getTime())) return "";
    const dia = new Intl.DateTimeFormat("pt-BR", {
        timeZone: "America/Bahia",
        weekday: "short", day: "2-digit", month: "2-digit",
        year: "numeric"
    }).format(data);
    const hora = new Intl.DateTimeFormat("pt-BR", {
        timeZone: "America/Bahia",
        hour: "2-digit", minute: "2-digit", hour12: false
    }).format(data);
    return dia + " às " + hora;
}

function formatarCentavosAgenda(centavos) {
    const valor = Number(centavos);
    if (!Number.isFinite(valor) || valor <= 0) return null;
    return (valor / 100).toLocaleString("pt-BR", {
        style: "currency", currency: "BRL"
    });
}

function ordenarAgendamentosClube(lista) {
    const agora = Date.now();
    const futuros = lista
        .filter(a => new Date(a.data_hora).getTime() >= agora &&
            a.status !== "cancelado")
        .sort((a, b) =>
            new Date(a.data_hora) - new Date(b.data_hora));
    const demais = lista
        .filter(a => !futuros.includes(a))
        .sort((a, b) =>
            new Date(b.data_hora) - new Date(a.data_hora));
    return futuros.concat(demais);
}

function linkHttpsClube(valor) {
    if (!valor || typeof valor !== "string") return null;
    try {
        const url = new URL(valor.trim());
        return url.protocol === "https:" ? url.href : null;
    } catch (erro) { return null; }
}

function criarCartaoAgendamentoClube(agendamento) {
    const cartao = document.createElement("article");
    cartao.className = "appointment-card";

    const titulo = document.createElement("h3");
    const petNome = agendamento.pet && agendamento.pet.nome
        ? nomeExibicaoClube(agendamento.pet.nome) : null;
    titulo.textContent = (agendamento.servico || "Serviço") +
        (petNome ? " — " + petNome : "");
    cartao.appendChild(titulo);

    const quando = document.createElement("p");
    quando.className = "appointment-when";
    quando.textContent = formatarDataHoraAgenda(agendamento.data_hora);
    cartao.appendChild(quando);

    const detalhes = [];
    if (agendamento.veterinario_nome) {
        detalhes.push("Veterinário: " +
            nomeVeterinarioClube(agendamento.veterinario_nome));
    }
    if (agendamento.modalidade_consulta) {
        detalhes.push(agendamento.modalidade_consulta ===
            "teleconsulta" ? "Teleconsulta" : "Presencial");
    }
    const valor = formatarCentavosAgenda(
        agendamento.valor_consulta_centavos);
    if (valor) detalhes.push("Valor da consulta: " + valor);
    /* valor_servico_centavos pode vir null: aí o valor do
       serviço ainda será confirmado pela loja. */
    if (!valor &&
        agendamento.valor_servico_centavos !== undefined) {
        const valorServico = formatarCentavosAgenda(
            agendamento.valor_servico_centavos);
        detalhes.push(valorServico
            ? "Valor do serviço: " + valorServico
            : "Valor do serviço: a confirmar pela loja");
    }
    if (detalhes.length) {
        const linha = document.createElement("p");
        linha.textContent = detalhes.join(" · ");
        cartao.appendChild(linha);
    }

    const selo = document.createElement("span");
    selo.className = "appointment-status status-" +
        (agendamento.status || "");
    selo.textContent = ROTULOS_STATUS_AGENDA[agendamento.status] ||
        agendamento.status || "";
    cartao.appendChild(selo);

    const ehConsulta = /consulta/i.test(agendamento.servico || "") ||
        Boolean(agendamento.modalidade_consulta);
    if (ehConsulta && agendamento.presenca_confirmada_em) {
        const presenca = document.createElement("p");
        presenca.className = "appointment-presence";
        presenca.textContent = "Presença confirmada em " +
            formatarDataHoraAgenda(agendamento.presenca_confirmada_em) + ".";
        cartao.appendChild(presenca);
    }
    if (ehConsulta &&
        agendamento.lembretes_whatsapp_consentidos !== undefined) {
        const lembretes = document.createElement("p");
        lembretes.className = "appointment-reminders";
        lembretes.textContent = agendamento.lembretes_whatsapp_consentidos
            ? "Lembretes no WhatsApp autorizados para esta consulta."
            : "Sem lembretes no WhatsApp para esta consulta.";
        cartao.appendChild(lembretes);
    }
    const acoesConsulta = document.createElement("div");
    acoesConsulta.className = "appointment-actions";
    if (agendamento.modalidade_consulta === "teleconsulta") {
        const linkTele = linkHttpsClube(
            agendamento.link_teleconsulta_efetivo);
        if (linkTele) {
            const entrar = document.createElement("a");
            entrar.className = "primary-button appointment-tele-link";
            entrar.href = linkTele;
            entrar.target = "_blank";
            entrar.rel = "noopener noreferrer";
            entrar.textContent = "Entrar na teleconsulta";
            acoesConsulta.appendChild(entrar);
        } else if (["aguardando_confirmacao", "confirmado"]
            .includes(agendamento.status)) {
            const semLink = document.createElement("p");
            semLink.className = "appointment-reminders";
            semLink.textContent =
                "O link da teleconsulta ainda não foi cadastrado. " +
                "Ele aparece aqui assim que o veterinário ou a loja " +
                "informarem.";
            cartao.appendChild(semLink);
        }
    }
    if (ehConsulta && !agendamento.presenca_confirmada_em &&
        ["aguardando_confirmacao", "confirmado"]
            .includes(agendamento.status)) {
        const confirmar = document.createElement("button");
        confirmar.type = "button";
        confirmar.className = "appointment-confirm-presence";
        confirmar.textContent = "Confirmar presença";
        confirmar.addEventListener("click", async () => {
            confirmar.disabled = true;
            confirmar.textContent = "Confirmando…";
            try {
                const resposta = await fetch(
                    API_BASE_URL_CLUBE + "/api/agendamentos/" +
                        encodeURIComponent(agendamento.id) +
                        "/confirmar-presenca",
                    { method: "POST", credentials: "include" });
                const corpo = await resposta.json().catch(() => ({}));
                if (!resposta.ok) {
                    throw new Error(corpo.mensagem ||
                        "Não foi possível confirmar a presença.");
                }
                await carregarAgendaClube();
            } catch (erro) {
                confirmar.disabled = false;
                confirmar.textContent = "Confirmar presença";
                window.alert(erro.message);
            }
        });
        acoesConsulta.appendChild(confirmar);
    }
    if (acoesConsulta.children.length) cartao.appendChild(acoesConsulta);

    // Pontos do atendimento só quando a API trouxer o valor
    // (pontos_previstos/pontos_pendentes); sem valor, não
    // inventa — a lista de pendentes em Pontos cobre. Fica
    // pendente enquanto confirmado/em andamento e só soma
    // no saldo quando concluído; cancelado/recusado não gera.
    const pontosPrevistos = Number(
        agendamento.pontos_previstos ??
        agendamento.pontos_pendentes);
    if (Number.isFinite(pontosPrevistos) &&
        agendamento.status !== "cancelado" &&
        agendamento.status !== "recusado") {
        const linhaPontos = document.createElement("p");
        linhaPontos.className = "appointment-points";
        linhaPontos.textContent =
            agendamento.status === "concluido"
                ? pontosPrevistos +
                    " pontos creditados no seu saldo do Clube."
                : pontosPrevistos + " pontos pendentes — somam " +
                    "quando o atendimento for concluído.";
        cartao.appendChild(linhaPontos);
    }
    return cartao;
}

function mensagemAgendaClube(texto, comTentarDeNovo) {
    const caixa = document.createElement("div");
    caixa.className = "empty-state";
    const msg = document.createElement("p");
    msg.textContent = texto;
    caixa.appendChild(msg);
    if (comTentarDeNovo) {
        const botao = document.createElement("button");
        botao.type = "button";
        botao.textContent = "Tentar de novo";
        botao.addEventListener("click", () => carregarAgendaClube());
        caixa.appendChild(botao);
    }
    return caixa;
}

function preencherFiltrosAgendaClube() {
    const filtroPet = document.getElementById("appointmentPetFilter");
    if (filtroPet) {
        const escolhido = filtroPet.value;
        const pets = [...new Map(agendamentosClube
            .filter(a => a.pet && a.pet.id !== undefined)
            .map(a => [String(a.pet.id),
                nomeExibicaoClube(a.pet.nome || "Pet")])).entries()];
        filtroPet.replaceChildren();
        const todos = document.createElement("option");
        todos.value = "";
        todos.textContent = "Todos os pets";
        filtroPet.appendChild(todos);
        pets.forEach(([id, nome]) => {
            const opcao = document.createElement("option");
            opcao.value = id;
            opcao.textContent = nome;
            filtroPet.appendChild(opcao);
        });
        filtroPet.value = escolhido;
    }
    const filtroServico =
        document.getElementById("appointmentServiceFilter");
    if (filtroServico) {
        const existentes = new Set(
            [...filtroServico.options].map(o => o.value));
        [...new Set(agendamentosClube.map(a => a.servico)
            .filter(Boolean))].forEach(servico => {
            if (!existentes.has(servico)) {
                const opcao = document.createElement("option");
                opcao.value = servico;
                opcao.textContent = servico;
                filtroServico.appendChild(opcao);
            }
        });
    }
}

function renderizarSuasConsultasClube() {
    const lista = document.getElementById("consultationAppointments");
    if (!lista) return;
    if (estadoAgendaClube === "carregando") {
        lista.replaceChildren(
            mensagemAgendaClube("Carregando suas consultas…"));
        return;
    }
    if (estadoAgendaClube === "deslogado") {
        lista.replaceChildren(mensagemAgendaClube(
            "Entre na sua conta para ver suas consultas."));
        return;
    }
    if (estadoAgendaClube === "erro") {
        lista.replaceChildren(mensagemAgendaClube(
            "Não foi possível carregar suas consultas agora. " +
            "Isso não quer dizer que você não tenha consulta.", true));
        return;
    }
    const consultas = ordenarAgendamentosClube(agendamentosClube)
        .filter(a => /consulta/i.test(a.servico || ""));
    lista.replaceChildren(...(consultas.length
        ? consultas.map(criarCartaoAgendamentoClube)
        : [mensagemAgendaClube(
            "Você ainda não tem consultas agendadas.")]));
}

function renderizarAgendaClube() {
    renderizarSuasConsultasClube();
    const lista = document.getElementById("appointmentsList");
    const previa = document.getElementById("homeAppointments");

    if (estadoAgendaClube === "carregando") {
        if (lista) lista.replaceChildren(
            mensagemAgendaClube("Carregando seus agendamentos…"));
        if (previa) previa.replaceChildren(
            mensagemAgendaClube("Carregando seus agendamentos…"));
        return;
    }
    if (estadoAgendaClube === "deslogado") {
        const texto = "Entre na sua conta para ver seus agendamentos.";
        if (lista) lista.replaceChildren(mensagemAgendaClube(texto));
        if (previa) previa.replaceChildren(mensagemAgendaClube(texto));
        return;
    }
    if (estadoAgendaClube === "erro") {
        const texto = "Não foi possível carregar seus agendamentos " +
            "agora. Isso não quer dizer que você não tenha " +
            "agendamento.";
        if (lista) lista.replaceChildren(
            mensagemAgendaClube(texto, true));
        if (previa) previa.replaceChildren(
            mensagemAgendaClube(texto, true));
        return;
    }

    const ordenados = ordenarAgendamentosClube(agendamentosClube);

    if (previa) {
        const agora = Date.now();
        const proximos = ordenados.filter(a =>
            new Date(a.data_hora).getTime() >= agora &&
            a.status !== "cancelado").slice(0, 3);
        if (proximos.length) {
            previa.replaceChildren(
                ...proximos.map(criarCartaoAgendamentoClube));
        } else {
            const vazio = mensagemAgendaClube(
                "Você ainda não tem agendamentos.");
            const link = document.createElement("a");
            link.href = "../index.html#servicos";
            link.textContent = "Conhecer nossos serviços";
            vazio.appendChild(link);
            previa.replaceChildren(vazio);
        }
    }

    if (!lista) return;
    const filtroPet = document.getElementById("appointmentPetFilter");
    const filtroServico =
        document.getElementById("appointmentServiceFilter");
    const filtroStatus =
        document.getElementById("appointmentStatusFilter");
    const filtrados = ordenados.filter(a => {
        if (filtroPet && filtroPet.value &&
            String(a.pet_id ?? (a.pet && a.pet.id)) !==
                filtroPet.value) return false;
        if (filtroServico && filtroServico.value &&
            a.servico !== filtroServico.value) return false;
        if (filtroStatus && filtroStatus.value &&
            ROTULOS_STATUS_AGENDA[a.status] !==
                filtroStatus.value) return false;
        return true;
    });

    if (!filtrados.length) {
        lista.replaceChildren(mensagemAgendaClube(
            agendamentosClube.length
                ? "Nenhum agendamento encontrado para este filtro."
                : "Você ainda não tem agendamentos."));
        return;
    }
    lista.replaceChildren(
        ...filtrados.map(criarCartaoAgendamentoClube));
}

async function carregarAgendaClube() {
    estadoAgendaClube = "carregando";
    renderizarAgendaClube();
    try {
        const resposta = await fetch(
            API_BASE_URL_CLUBE + "/api/agendamentos",
            { credentials: "include" });
        if (resposta.status === 401) {
            estadoAgendaClube = "deslogado";
            agendamentosClube = [];
        } else {
            if (!resposta.ok) throw new Error("agenda");
            const dados = await resposta.json();
            agendamentosClube = dados.agendamentos || [];
            estadoAgendaClube = "ok";
            preencherFiltrosAgendaClube();
        }
    } catch (erro) {
        console.error("Erro ao carregar agenda do clube:", erro);
        estadoAgendaClube = "erro";
    }
    renderizarAgendaClube();
}

["appointmentPetFilter", "appointmentServiceFilter",
    "appointmentStatusFilter"].forEach(id => {
    const filtro = document.getElementById(id);
    if (filtro) filtro.addEventListener("change",
        renderizarAgendaClube);
});

/* =========================================================
   Prontuário do pet (card do pet, aba Pets), linha do tempo
   agrupada por atendimento: cada atendimento/consulta é um
   bloco por data/hora reunindo prontuário, receita
   estruturada, arquivo de receita, exames, fotos e
   arquivos vinculados; item sem vínculo aparece avulso na
   sua data. Só registros liberados para o tutor.
   GET /api/clube/pets/:petId/prontuario
     -> { pet, itens: [{ id, tipo, data, titulo, resumo,
          veterinario_nome, agendamento_id, atendimento_id,
          receita_id, arquivo_id, retorno_recomendado,
          liberado_tutor, detalhes }] }
   Sem esse endpoint (API antiga), monta a mesma linha do
   tempo de GET /api/clinico/pets/:petId. Download sempre
   autenticado (download_url da API ou
   GET /api/clinico/arquivos/:id/download).
   Dados da API sempre via textContent/createElement.
========================================================= */

/* Prontuário dentro do card de cada pet, na aba Pets:
   botão expansível "Prontuário e consultas" que carrega a
   linha do tempo daquele pet na primeira abertura. */
function montarProntuarioPetCard(pet) {
    const caixa = document.createElement("div");
    caixa.className = "pet-prontuario";
    const painelId = "prontuario-pet-" +
        String(pet.id).replace(/[^a-zA-Z0-9_-]/g, "");
    const botao = document.createElement("button");
    botao.type = "button";
    botao.className = "pet-prontuario-botao";
    botao.setAttribute("aria-expanded", "false");
    botao.setAttribute("aria-controls", painelId);
    const icone = document.createElementNS(
        "http://www.w3.org/2000/svg", "svg");
    icone.setAttribute("class", "icone-svg");
    icone.setAttribute("viewBox", "0 0 24 24");
    icone.setAttribute("fill", "none");
    icone.setAttribute("stroke", "currentColor");
    icone.setAttribute("stroke-width", "2");
    icone.setAttribute("stroke-linecap", "round");
    icone.setAttribute("stroke-linejoin", "round");
    icone.setAttribute("aria-hidden", "true");
    icone.setAttribute("focusable", "false");
    const caminho = document.createElementNS(
        "http://www.w3.org/2000/svg", "path");
    caminho.setAttribute("d",
        "M6 3h9l4 4v14H6z M15 3v4h4 M9 12h6 M9 16h6");
    icone.appendChild(caminho);
    botao.append(icone, document.createTextNode(
        "Prontuário e consultas"));
    const painel = document.createElement("div");
    painel.className = "pet-prontuario-painel";
    painel.id = painelId;
    painel.hidden = true;
    painel.setAttribute("aria-live", "polite");
    let carregado = false;
    let carregando = false;
    botao.addEventListener("click", async () => {
        const abrir = painel.hidden;
        painel.hidden = !abrir;
        botao.setAttribute("aria-expanded", String(abrir));
        if (abrir && !carregado && !carregando) {
            carregando = true;
            try {
                carregado = await carregarProntuarioPetClube(pet, painel);
            } finally {
                carregando = false;
            }
        }
    });
    caixa.append(botao, painel);
    return caixa;
}

async function carregarProntuarioPetClube(pet, caixa) {
    caixa.replaceChildren(mensagemAgendaClube(
        "Carregando prontuário…"));
    try {
        const resposta = await fetch(
            API_BASE_URL_CLUBE + "/api/clube/pets/" +
                encodeURIComponent(pet.id) + "/prontuario",
            { credentials: "include" });
        const corpo = await resposta.json().catch(() => ({}));
        if (resposta.status === 401) {
            window.location.href = "../index.html";
            return false;
        }
        if (resposta.ok && Array.isArray(corpo.itens)) {
            renderizarLinhaTempoClinicoClube(corpo.itens,
                (corpo.pet && corpo.pet.nome) || pet.name || "", caixa);
            return true;
        }
        if (resposta.ok || resposta.status === 404 ||
            resposta.status === 405) {
            // API antiga, sem a linha do tempo nova.
            const respostaAntiga = await fetch(
                API_BASE_URL_CLUBE + "/api/clinico/pets/" +
                    encodeURIComponent(pet.id),
                { credentials: "include" });
            const corpoAntigo =
                await respostaAntiga.json().catch(() => ({}));
            if (respostaAntiga.status === 401) {
                window.location.href = "../index.html";
                return false;
            }
            if (!respostaAntiga.ok) {
                throw new Error(corpoAntigo.mensagem ||
                    "Não foi possível carregar o prontuário agora.");
            }
            renderizarLinhaTempoClinicoClube(
                construirItensClinicoClube(corpoAntigo),
                (corpoAntigo.pet && corpoAntigo.pet.nome) ||
                    pet.name || "", caixa);
            return true;
        }
        throw new Error(corpo.mensagem ||
            "Não foi possível carregar o prontuário agora.");
    } catch (erro) {
        const mensagem = mensagemAgendaClube(
            "Não foi possível carregar agora: " + erro.message +
            " Isso não quer dizer que não haja prontuário.");
        const tentar = document.createElement("button");
        tentar.type = "button";
        tentar.className = "appointment-confirm-presence";
        tentar.textContent = "Tentar de novo";
        tentar.addEventListener("click", () =>
            carregarProntuarioPetClube(pet, caixa));
        mensagem.appendChild(tentar);
        caixa.replaceChildren(mensagem);
        return false;
    }
}

function linhaClinicoClube(rotulo, valor) {
    if (!valor) return null;
    const p = document.createElement("p");
    p.className = "clinico-detalhe";
    const forte = document.createElement("strong");
    forte.textContent = rotulo + ": ";
    p.append(forte, document.createTextNode(String(valor)));
    return p;
}

/* Assinatura do veterinário na receita: só aparece quando
   a API informa a imagem. Sem imagem, linha para assinar
   com nome/CRMV quando cadastrados — nada é inventado. */
function urlAssinaturaValidaClube(valor) {
    if (typeof valor !== "string") return null;
    const limpo = valor.trim();
    if (/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/
        .test(limpo)) return limpo;
    if (limpo.startsWith("/api/")) return API_BASE_URL_CLUBE + limpo;
    try {
        const url = new URL(limpo);
        return url.protocol === "https:" ? url.href : null;
    } catch (erro) { return null; }
}

function dadosVeterinarioReceitaClube(fonte) {
    const detalhes = (fonte && fonte.detalhes) || {};
    const vet = (fonte && fonte.veterinario) ||
        detalhes.veterinario || {};
    const candidatos = [
        fonte && fonte.assinatura_url,
        fonte && fonte.assinatura_imagem_url,
        fonte && fonte.assinatura,
        detalhes.assinatura_url, detalhes.assinatura_imagem_url,
        detalhes.assinatura, vet.assinatura_url, vet.assinatura
    ];
    let assinaturaUrl = null;
    for (const candidato of candidatos) {
        assinaturaUrl = candidato && typeof candidato === "object"
            ? urlAssinaturaValidaClube(candidato.url ||
                candidato.imagem_url || candidato.arquivo_url)
            : urlAssinaturaValidaClube(candidato);
        if (assinaturaUrl) break;
    }
    return {
        nome: (fonte && fonte.veterinario_nome) || vet.nome ||
            detalhes.veterinario_nome || "",
        especialidade: vet.especialidade ||
            detalhes.veterinario_especialidade ||
            detalhes.especialidade || "",
        crmv: vet.crmv || detalhes.veterinario_crmv ||
            detalhes.crmv || "",
        assinaturaUrl
    };
}

function montarBlocoAssinaturaClube(dados) {
    const bloco = document.createElement("div");
    bloco.className = "bloco-assinatura";
    if (dados.assinaturaUrl) {
        const img = document.createElement("img");
        img.className = "imagem-assinatura";
        img.alt = "Assinatura de " +
            (nomeExibicaoClube(dados.nome) || "veterinário");
        if (dados.assinaturaUrl.includes("/api/")) {
            img.crossOrigin = "use-credentials";
        }
        img.src = dados.assinaturaUrl;
        bloco.appendChild(img);
    } else {
        const linha = document.createElement("div");
        linha.className = "linha-assinatura";
        bloco.appendChild(linha);
    }
    const identificacao = [
        nomeExibicaoClube(dados.nome),
        dados.especialidade,
        dados.crmv ? "CRMV " + dados.crmv : ""
    ].filter(Boolean).join(" · ");
    const texto = document.createElement("p");
    texto.className = "identificacao-assinatura";
    texto.textContent = identificacao || "Assinatura do veterinário";
    bloco.appendChild(texto);
    return bloco;
}

/* Receita impressa no padrão Dengo: cabeçalho com logo,
   paciente/tutor/veterinário, medicamentos organizados,
   orientações, assinatura e rodapé da loja. O CSS de
   impressão (@page) deixa a página limpa; o cabeçalho e o
   rodapé do navegador só somem por completo se a pessoa
   desmarcar essa opção na janela de impressão. */
function imprimirReceitaClube(receita, petNome, dadosVet) {
    const area = document.getElementById("areaImpressaoClube");
    if (!area) return;
    const identidade = window.DengoIdentidade || {};
    const nomeLoja = identidade.nome || "Dengo de Pata";
    const whatsappLoja = identidade.formatarWhatsapp
        ? identidade.formatarWhatsapp(
            identidade.whatsapp || "5574981119595")
        : "(74) 98111-9595";
    const vet = dadosVet || { nome: "", especialidade: "",
        crmv: "", assinaturaUrl: null };
    const folha = document.createElement("article");
    folha.className = "receita-impressa";
    const cabecalho = document.createElement("header");
    cabecalho.className = "receita-cabecalho";
    const logo = document.createElement("img");
    logo.className = "receita-logo";
    logo.alt = "Logo " + nomeLoja;
    logo.src = identidade.logoUrl || "../img/logo.png";
    const cabecalhoTexto = document.createElement("div");
    const loja = document.createElement("p");
    loja.className = "receita-loja";
    loja.textContent = nomeLoja;
    const titulo = document.createElement("h1");
    titulo.textContent = "Receita veterinária";
    cabecalhoTexto.append(loja, titulo);
    cabecalho.append(logo, cabecalhoTexto);
    folha.appendChild(cabecalho);

    const meta = document.createElement("dl");
    meta.className = "receita-meta";
    const data = receita.created_at || receita.atualizado_em ||
        receita.data;
    [["Paciente", petNome ? nomeExibicaoClube(petNome) : ""],
     ["Tutor", clubeConfig.customerFullName
        ? nomeExibicaoClube(clubeConfig.customerFullName) : ""],
     ["Veterinário", nomeExibicaoClube(vet.nome)],
     ["Especialidade", vet.especialidade],
     ["CRMV", vet.crmv],
     ["Data", data ? formatarDataHoraAgenda(data) : ""]]
        .forEach(([rotulo, valor]) => {
            if (!valor) return;
            const item = document.createElement("div");
            item.className = "receita-meta-item";
            const termo = document.createElement("dt");
            termo.textContent = rotulo;
            const definicao = document.createElement("dd");
            definicao.textContent = String(valor);
            item.append(termo, definicao);
            meta.appendChild(item);
        });
    folha.appendChild(meta);

    const secaoMedicamentos = document.createElement("h2");
    secaoMedicamentos.className = "receita-secao";
    secaoMedicamentos.textContent = "Medicamentos";
    folha.appendChild(secaoMedicamentos);
    const lista = document.createElement("ol");
    lista.className = "receita-medicamentos";
    (receita.itens || []).forEach(item => {
        const linha = document.createElement("li");
        linha.className = "receita-medicamento";
        const nome = document.createElement("strong");
        nome.textContent = item.medicamento || "Medicamento";
        linha.appendChild(nome);
        const detalhes = [item.dose, item.frequencia,
            item.duracao, item.orientacoes].filter(Boolean);
        if (detalhes.length) {
            const texto = document.createElement("span");
            texto.textContent = detalhes.join(" — ");
            linha.appendChild(texto);
        }
        lista.appendChild(linha);
    });
    folha.appendChild(lista);
    if (receita.orientacoes_gerais) {
        const secao = document.createElement("h2");
        secao.className = "receita-secao";
        secao.textContent = "Orientações gerais";
        folha.appendChild(secao);
        const orientacoes = document.createElement("p");
        orientacoes.className = "receita-orientacoes";
        orientacoes.textContent = receita.orientacoes_gerais;
        folha.appendChild(orientacoes);
    }
    folha.appendChild(montarBlocoAssinaturaClube(vet));
    const rodape = document.createElement("footer");
    rodape.className = "receita-rodape";
    rodape.textContent = nomeLoja +
        " · Shopping Barra, Salvador · WhatsApp " + whatsappLoja +
        " · Segunda a sábado, das 8h às 18h";
    folha.appendChild(rodape);
    area.replaceChildren(folha);
    window.print();
}

async function baixarArquivoClinicoClube(caminho, nomeSugerido) {
    const resposta = await fetch(
        API_BASE_URL_CLUBE + caminho, { credentials: "include" });
    if (!resposta.ok) {
        const corpo = await resposta.json().catch(() => ({}));
        throw new Error(corpo.mensagem ||
            "Não foi possível baixar o arquivo agora.");
    }
    const blob = await resposta.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = nomeSugerido || "arquivo-clinico";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
}

const ROTULOS_TIPO_CLINICO_CLUBE = {
    agendamento: "Consulta", consulta: "Consulta",
    atendimento: "Atendimento", prontuario: "Atendimento",
    receita: "Receita", receita_arquivo: "Receita em arquivo",
    arquivo: "Arquivo", foto: "Foto", exame: "Exame",
    retorno: "Retorno", revisao: "Revisão"
};

function dataClinicoClube(valor) {
    if (!valor) return null;
    const texto = String(valor);
    const soData = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
    const data = soData
        ? new Date(Number(soData[1]), Number(soData[2]) - 1,
            Number(soData[3]), 12)
        : new Date(texto);
    return Number.isNaN(data.getTime()) ? null : data;
}

function horaClinicoClube(valor) {
    if (!valor || /^\d{4}-\d{2}-\d{2}$/.test(String(valor))) return "";
    const data = dataClinicoClube(valor);
    if (!data) return "";
    return data.toLocaleTimeString("pt-BR", {
        timeZone: "America/Bahia", hour: "2-digit", minute: "2-digit"
    });
}

function idsVinculoClinicoClube(item) {
    const detalhes = (item && item.detalhes) || {};
    const atendimentoId = item.atendimento_id ??
        detalhes.atendimento_id ??
        (["atendimento", "prontuario"].includes(item.tipo) ? item.id : null);
    const agendamentoId = item.agendamento_id ??
        detalhes.agendamento_id ?? detalhes.appointment_id ??
        (["agendamento", "consulta"].includes(item.tipo) ? item.id : null);
    return {
        atendimentoId: atendimentoId ?? null,
        agendamentoId: agendamentoId ?? null
    };
}

/* Mesmo agrupamento da área do veterinário: vínculo por
   atendimento_id/agendamento_id; sem vínculo, avulso. */
function agruparClinicoClube(itens) {
    const lista = (itens || [])
        .filter(item => item && item.liberado_tutor !== false);
    // União por vínculo compartilhado: atendimento_id ou
    // agendamento_id em comum junta os itens no mesmo
    // bloco, em qualquer ordem que a API devolva.
    const pai = lista.map((_, indice) => indice);
    function raiz(indice) {
        while (pai[indice] !== indice) {
            pai[indice] = pai[pai[indice]];
            indice = pai[indice];
        }
        return indice;
    }
    const primeiroPorVinculo = new Map();
    lista.forEach((item, indice) => {
        const { atendimentoId, agendamentoId } = idsVinculoClinicoClube(item);
        [['atendimento', atendimentoId],
         ['agendamento', agendamentoId]].forEach(([tipo, id]) => {
            if (id === null || id === undefined) return;
            const chave = tipo + ':' + String(id);
            if (primeiroPorVinculo.has(chave)) {
                const a = raiz(indice);
                const b = raiz(primeiroPorVinculo.get(chave));
                if (a !== b) pai[a] = b;
            } else {
                primeiroPorVinculo.set(chave, indice);
            }
        });
    });
    const porRaiz = new Map();
    lista.forEach((item, indice) => {
        const r = raiz(indice);
        if (!porRaiz.has(r)) {
            porRaiz.set(r, { itens: [], atendimentoId: null,
                agendamentoId: null });
        }
        const grupo = porRaiz.get(r);
        grupo.itens.push(item);
        const { atendimentoId, agendamentoId } = idsVinculoClinicoClube(item);
        if (atendimentoId !== null && atendimentoId !== undefined) {
            grupo.atendimentoId = atendimentoId;
        }
        if (agendamentoId !== null && agendamentoId !== undefined) {
            grupo.agendamentoId = agendamentoId;
        }
    });
    const grupos = [...porRaiz.values()];
    const ordemTipo = { agendamento: 0, consulta: 0, atendimento: 1,
        prontuario: 1, receita: 2, receita_arquivo: 3, exame: 4,
        foto: 5, arquivo: 6, retorno: 7, revisao: 8 };
    grupos.forEach(grupo => {
        grupo.itens.sort((a, b) =>
            (ordemTipo[a.tipo] ?? 9) - (ordemTipo[b.tipo] ?? 9) ||
            String(a.data || "").localeCompare(String(b.data || "")));
        const principal = grupo.itens.find(item =>
            ["agendamento", "consulta", "atendimento", "prontuario"]
                .includes(item.tipo)) || grupo.itens[0];
        grupo.data = principal ? principal.data : null;
        grupo.principal = principal || null;
    });
    grupos.sort((a, b) => {
        const dataA = dataClinicoClube(a.data);
        const dataB = dataClinicoClube(b.data);
        if (dataA && dataB) return dataB - dataA;
        if (dataA) return -1;
        if (dataB) return 1;
        return 0;
    });
    return grupos;
}

function modalidadeClinicoClube(item) {
    const detalhes = (item && item.detalhes) || {};
    const modalidade = detalhes.modalidade_consulta ||
        detalhes.modalidade || item.modalidade_consulta ||
        item.modalidade;
    if (modalidade === "teleconsulta") return "Teleconsulta";
    if (modalidade === "presencial") return "Presencial";
    if (modalidade === "ambos") return "Presencial ou teleconsulta";
    return "";
}

function renderizarDetalhesClinicoClube(item, cartao) {
    const detalhes = (item && item.detalhes) || {};
    if (Array.isArray(detalhes.itens) && detalhes.itens.length) {
        const lista = document.createElement("ol");
        lista.className = "clinico-medicamentos";
        detalhes.itens.forEach(medicamento => {
            const linha = document.createElement("li");
            linha.textContent = medicamento &&
                typeof medicamento === "object"
                ? [medicamento.medicamento, medicamento.dose,
                   medicamento.frequencia, medicamento.duracao,
                   medicamento.orientacoes].filter(Boolean).join(" — ")
                : String(medicamento || "");
            lista.appendChild(linha);
        });
        cartao.appendChild(lista);
    }
    const rotulos = {
        motivo: "Motivo", observacoes_exame: "Observações do exame",
        diagnostico: "Diagnóstico", conduta: "Conduta",
        orientacoes_gerais: "Orientações gerais",
        observacoes: "Observações", status: "Situação",
        servico: "Serviço", arquivo_nome: "Arquivo",
        nome_original: "Arquivo"
    };
    const ignorar = new Set(["itens", "observacao_interna", "id",
        "atendimento_id", "agendamento_id", "appointment_id",
        "receita_id", "arquivo_id", "prontuario_id", "liberado_tutor",
        "download_url", "modalidade", "modalidade_consulta",
        "veterinario_nome", "retorno_recomendado", "assinatura",
        "assinatura_url", "assinatura_imagem_url", "veterinario",
        "veterinario_especialidade", "veterinario_crmv",
        "especialidade", "crmv"]);
    Object.entries(detalhes).forEach(([chave, valor]) => {
        if (ignorar.has(chave) || valor === null ||
            valor === undefined || valor === "") return;
        if (chave === "mime_type") {
            const tipos = { "application/pdf": "PDF",
                "image/jpeg": "foto JPEG", "image/png": "foto PNG",
                "image/webp": "foto WebP" };
            const linha = linhaClinicoClube("Tipo de arquivo",
                tipos[valor] || "arquivo");
            if (linha) cartao.appendChild(linha);
            return;
        }
        let texto = null;
        if (typeof valor === "string" || typeof valor === "number") {
            texto = chave === "status"
                ? (ROTULOS_STATUS_AGENDA[valor] || String(valor))
                : String(valor);
        } else if (typeof valor === "boolean") {
            texto = valor ? "Sim" : "Não";
        } else if (Array.isArray(valor) &&
            valor.every(v => typeof v === "string")) {
            texto = valor.join(", ");
        }
        if (!texto) return;
        const rotulo = rotulos[chave] || chave.replace(/_/g, " ")
            .replace(/^./, letra => letra.toLocaleUpperCase("pt-BR"));
        const linha = linhaClinicoClube(rotulo, texto);
        if (linha) cartao.appendChild(linha);
    });
}

function montarItemClinicoClube(item, petNome) {
    const cartao = document.createElement("article");
    cartao.className = "appointment-card clinico-card clinico-item";
    const selo = document.createElement("span");
    selo.className = "clinico-selo clinico-selo-" +
        String(item.tipo || "registro").replace(/[^a-z_]/g, "");
    selo.textContent = ROTULOS_TIPO_CLINICO_CLUBE[item.tipo] ||
        String(item.tipo || "Registro").replace(/_/g, " ");
    cartao.appendChild(selo);
    const titulo = document.createElement("h4");
    titulo.textContent = item.titulo ||
        ROTULOS_TIPO_CLINICO_CLUBE[item.tipo] || "Registro";
    cartao.appendChild(titulo);
    const meta = [horaClinicoClube(item.data),
        item.veterinario_nome
            ? nomeExibicaoClube(item.veterinario_nome) : "",
        modalidadeClinicoClube(item)].filter(Boolean).join(" · ");
    if (meta) {
        const linhaMeta = document.createElement("p");
        linhaMeta.className = "clinico-meta";
        linhaMeta.textContent = meta;
        cartao.appendChild(linhaMeta);
    }
    if (item.resumo && item.resumo !== item.titulo) {
        const resumo = document.createElement("p");
        resumo.textContent = item.resumo;
        cartao.appendChild(resumo);
    }
    renderizarDetalhesClinicoClube(item, cartao);
    const retorno = item.retorno_recomendado ||
        (item.detalhes && item.detalhes.retorno_recomendado);
    if (retorno) {
        const linha = linhaClinicoClube("Retorno recomendado", retorno);
        if (linha) cartao.appendChild(linha);
    }
    if (item.tipo === "receita" && item.detalhes &&
        Array.isArray(item.detalhes.itens) && item.detalhes.itens.length) {
        const dadosVet = dadosVeterinarioReceitaClube(item);
        cartao.appendChild(montarBlocoAssinaturaClube(dadosVet));
        const imprimir = document.createElement("button");
        imprimir.type = "button";
        imprimir.className = "appointment-confirm-presence";
        imprimir.textContent = "Imprimir receita";
        imprimir.addEventListener("click", () =>
            imprimirReceitaClube({
                itens: item.detalhes.itens,
                orientacoes_gerais: item.detalhes.orientacoes_gerais,
                data: item.data
            }, petNome, dadosVet));
        cartao.appendChild(imprimir);
    }
    const detalhes = item.detalhes || {};
    const arquivoId = item.arquivo_id ??
        (["arquivo", "foto", "exame", "receita_arquivo"]
            .includes(item.tipo) ? item.id : null);
    const downloadUrl = typeof detalhes.download_url === "string" &&
        detalhes.download_url.startsWith("/api/")
        ? detalhes.download_url
        : arquivoId !== null && arquivoId !== undefined
            ? "/api/clinico/arquivos/" +
              encodeURIComponent(arquivoId) + "/download"
            : null;
    if (downloadUrl && ["arquivo", "foto", "exame", "receita_arquivo"]
        .includes(item.tipo)) {
        const baixar = document.createElement("button");
        baixar.type = "button";
        baixar.className = "appointment-confirm-presence";
        baixar.textContent = item.tipo === "receita_arquivo"
            ? "Baixar arquivo da receita" : "Baixar arquivo";
        baixar.addEventListener("click", async () => {
            baixar.disabled = true;
            try {
                await baixarArquivoClinicoClube(downloadUrl,
                    detalhes.arquivo_nome || detalhes.nome_original ||
                    item.titulo || "arquivo-clinico");
            } catch (erro) {
                window.alert(erro.message);
            } finally { baixar.disabled = false; }
        });
        cartao.appendChild(baixar);
    }
    return cartao;
}

function renderizarLinhaTempoClinicoClube(itens, petNome, caixa) {
    if (!caixa) return;
    caixa.replaceChildren();
    const grupos = agruparClinicoClube(itens);
    if (!grupos.length) {
        caixa.appendChild(mensagemAgendaClube(
            "Nenhum registro ainda neste prontuário. Depois da " +
            "consulta, o atendimento, a receita e os exames " +
            "aparecem aqui, agrupados por atendimento."));
        return;
    }
    let diaAtual = null;
    grupos.forEach(grupo => {
        const data = dataClinicoClube(grupo.data);
        const chave = data
            ? data.toLocaleDateString("en-CA",
                { timeZone: "America/Bahia" })
            : "sem-data";
        if (chave !== diaAtual) {
            diaAtual = chave;
            const dia = document.createElement("h3");
            dia.className = "clinico-dia";
            if (data) {
                const rotulo = data.toLocaleDateString("pt-BR", {
                    timeZone: "America/Bahia", weekday: "long",
                    day: "numeric", month: "long", year: "numeric"
                });
                dia.textContent =
                    rotulo.charAt(0).toLocaleUpperCase("pt-BR") +
                    rotulo.slice(1);
            } else {
                dia.textContent = "Sem data";
            }
            caixa.appendChild(dia);
        }
        const bloco = document.createElement("section");
        bloco.className = "clinico-grupo";
        const temVinculo = grupo.atendimentoId !== null &&
            grupo.atendimentoId !== undefined ||
            grupo.agendamentoId !== null &&
            grupo.agendamentoId !== undefined;
        const cabecalho = document.createElement("div");
        cabecalho.className = "clinico-grupo-cabecalho";
        const tituloGrupo = document.createElement("h4");
        tituloGrupo.textContent = temVinculo
            ? (grupo.atendimentoId !== null &&
               grupo.atendimentoId !== undefined
                ? "Atendimento" : "Consulta") +
              (horaClinicoClube(grupo.data)
                ? " das " + horaClinicoClube(grupo.data) : "")
            : (ROTULOS_TIPO_CLINICO_CLUBE[grupo.principal.tipo] ||
               "Registro") + " avulso" +
              (horaClinicoClube(grupo.data)
                ? " das " + horaClinicoClube(grupo.data) : "");
        cabecalho.appendChild(tituloGrupo);
        const veterinario = grupo.itens
            .map(item => item.veterinario_nome).find(Boolean);
        const modalidade = grupo.itens
            .map(modalidadeClinicoClube).find(Boolean);
        const meta = [veterinario ? nomeExibicaoClube(veterinario) : "",
            modalidade].filter(Boolean).join(" · ");
        if (meta) {
            const linhaMeta = document.createElement("p");
            linhaMeta.className = "clinico-meta";
            linhaMeta.textContent = meta;
            cabecalho.appendChild(linhaMeta);
        }
        bloco.appendChild(cabecalho);
        grupo.itens.forEach(item => {
            bloco.appendChild(montarItemClinicoClube(item, petNome));
        });
        caixa.appendChild(bloco);
    });
}

/* Fallback da API antiga: mesma linha do tempo a partir de
   prontuários, receitas e arquivos da rota atual. */
function construirItensClinicoClube(dados) {
    const itens = [];
    (dados.consultas || dados.agendamentos || []).forEach(consulta => {
        itens.push({
            id: consulta.id, tipo: "agendamento",
            data: consulta.data_hora,
            titulo: consulta.servico || "Consulta veterinária",
            resumo: ROTULOS_STATUS_AGENDA[consulta.status] ||
                consulta.status,
            agendamento_id: consulta.id,
            veterinario_nome: consulta.veterinario_nome || null,
            detalhes: {
                modalidade_consulta: consulta.modalidade_consulta
            }
        });
    });
    (dados.prontuarios || []).forEach(prontuario => {
        itens.push({
            id: prontuario.id, tipo: "atendimento",
            data: prontuario.created_at, titulo: "Atendimento",
            resumo: prontuario.motivo || prontuario.diagnostico,
            atendimento_id: prontuario.id,
            agendamento_id: prontuario.appointment_id ?? null,
            retorno_recomendado: prontuario.retorno_recomendado,
            detalhes: {
                motivo: prontuario.motivo,
                observacoes_exame: prontuario.observacoes_exame,
                diagnostico: prontuario.diagnostico,
                conduta: prontuario.conduta
            }
        });
    });
    (dados.receitas || []).forEach(receita => {
        itens.push({
            id: receita.id, tipo: "receita",
            data: receita.created_at, titulo: "Receita",
            resumo: (receita.itens || [])
                .map(item => item.medicamento).filter(Boolean).join(", "),
            receita_id: receita.id,
            atendimento_id: receita.atendimento_id ??
                receita.prontuario_id ?? null,
            agendamento_id: receita.appointment_id ?? null,
            detalhes: { itens: receita.itens || [],
                orientacoes_gerais: receita.orientacoes_gerais }
        });
    });
    (dados.receitas_arquivo || dados.receitasArquivo || [])
        .forEach(receita => {
            itens.push({
                id: receita.id, tipo: "receita_arquivo",
                data: receita.data || receita.created_at,
                titulo: receita.titulo || "Receita em arquivo",
                arquivo_id: receita.arquivo_id ?? receita.id,
                atendimento_id: receita.atendimento_id ?? null,
                agendamento_id: receita.agendamento_id ??
                    receita.appointment_id ?? null,
                detalhes: { arquivo_nome: receita.arquivo_nome ||
                    receita.nome_original,
                    mime_tipo: receita.mime_tipo || receita.mime_type }
            });
        });
    (dados.arquivos || []).forEach(arquivo => {
        const ehFoto = String(arquivo.mime_type || "")
            .startsWith("image/");
        itens.push({
            id: arquivo.id, tipo: ehFoto ? "foto" : "arquivo",
            data: arquivo.created_at,
            titulo: arquivo.titulo || arquivo.nome_original ||
                "Arquivo clínico",
            arquivo_id: arquivo.id,
            atendimento_id: arquivo.atendimento_id ??
                arquivo.prontuario_id ?? null,
            agendamento_id: arquivo.appointment_id ?? null,
            detalhes: { nome_original: arquivo.nome_original,
                mime_type: arquivo.mime_type }
        });
    });
    return itens;
}

document.addEventListener("DOMContentLoaded", () => {
    carregarVeterinariosClube();
});

/* =========================================================
   MINHAS COMPRAS E PONTOS REAIS DO CLUBE

   As compras vêm de GET /api/pedidos (pedidos reais do
   cliente logado, com pontos_previstos por pedido) e os
   pontos de GET /api/pontos. Regra da Ellen: enquanto a
   compra, a consulta ou o serviço estiver confirmado ou em
   andamento, a pontuação fica pendente visível, sem somar
   no saldo; só quando concluída soma no saldo. Vale para
   compra, consulta veterinária e demais serviços;
   cancelado/recusado não gera pontos. A situação da compra
   continua Pendente/Aprovada/Concluído; o que muda é o
   texto dos pontos (pendentes até concluir, creditados só
   no concluído). Estado vazio só sem pedido nenhum; erro
   mostra tentar de novo e deslogado pede login — nunca
   finge lista vazia.

   Contrato assumido de GET /api/pontos:
   { pontos: { saldo, pendentes,
       historico: [movimentos creditados/estornos],
       pendentes_detalhe: [{ origem: "compra" | "consulta" |
           "servico", descricao, pontos }],
       regra } }
   Se pendentes_detalhe não vier, a tela degrada com
   elegância mostrando só o total pendente.
========================================================= */

const ROTULOS_STATUS_COMPRA = {
    aguardando_confirmacao: "Pendente — aguardando confirmação da loja",
    confirmado: "Aprovada",
    preparando: "Aprovada — preparando",
    pronto_retirada: "Aprovada — pronto para retirada",
    saiu_entrega: "Aprovada — saiu para entrega",
    enviado: "Enviado pelos Correios",
    concluido: "Concluído",
    recusado: "Recusado pela loja",
    cancelado: "Cancelado"
};

// Situações em que os pontos da compra ficam pendentes:
// visíveis, sem somar no saldo, até a compra ser concluída.
const STATUS_COMPRA_PONTOS_PENDENTES_CLUBE = [
    "aguardando_confirmacao", "confirmado", "preparando",
    "pronto_retirada", "saiu_entrega"
];

let comprasClube = [];
let estadoComprasClube = "carregando";
let historicoPontosClube = [];
// null = detalhe não veio da API (mostra só o total);
// lista = pendentes por origem (compra/consulta/serviço).
let pendentesDetalhePontosClube = null;

function formatarReaisClube(centavos) {
    const valor = Number(centavos);
    if (!Number.isFinite(valor)) return "R$ 0,00";
    return (valor / 100).toLocaleString("pt-BR", {
        style: "currency", currency: "BRL"
    });
}

function pontosDaCompraClube(pedido) {
    if (pedido.pontos_previstos !== null &&
        pedido.pontos_previstos !== undefined &&
        Number.isFinite(Number(pedido.pontos_previstos))) {
        return Number(pedido.pontos_previstos);
    }
    return Math.floor((Number(pedido.total_centavos) || 0) / 100);
}

function grupoCompraClube(pedido) {
    if (pedido.status === "aguardando_confirmacao") return "pendente";
    if (pedido.status === "concluido") return "concluido";
    if (pedido.status === "cancelado" ||
        pedido.status === "recusado") return "cancelado";
    return "aprovada";
}

function mensagemComprasClube(texto, aoTentarDeNovo) {
    const caixa = document.createElement("div");
    caixa.className = "empty-state";
    const msg = document.createElement("p");
    msg.textContent = texto;
    caixa.appendChild(msg);
    if (aoTentarDeNovo) {
        const botao = document.createElement("button");
        botao.type = "button";
        botao.textContent = "Tentar de novo";
        botao.addEventListener("click", aoTentarDeNovo);
        caixa.appendChild(botao);
    }
    return caixa;
}

function criarCartaoCompraClube(pedido) {
    const cartao = document.createElement("article");
    cartao.className = "purchase-card";

    const cabecalho = document.createElement("div");
    cabecalho.className = "purchase-card-head";
    const titulo = document.createElement("h3");
    titulo.textContent = "Pedido nº " + pedido.id;
    const selo = document.createElement("span");
    selo.className = "purchase-status status-" + grupoCompraClube(pedido);
    selo.textContent = ROTULOS_STATUS_COMPRA[pedido.status] ||
        pedido.status || "";
    cabecalho.append(titulo, selo);
    cartao.appendChild(cabecalho);

    const quando = document.createElement("p");
    quando.className = "purchase-when";
    quando.textContent = formatarDataHoraAgenda(pedido.created_at);
    cartao.appendChild(quando);

    const itens = Array.isArray(pedido.itens) ? pedido.itens : [];
    if (itens.length) {
        const lista = document.createElement("ul");
        lista.className = "purchase-items";
        itens.forEach(item => {
            const linha = document.createElement("li");
            const nome = [item.nome, item.marca, item.tamanho_volume]
                .filter(Boolean).join(" · ");
            linha.textContent = item.quantidade + " × " + nome +
                " — " + formatarReaisClube(
                    (Number(item.preco_unitario_centavos) || 0) *
                    (Number(item.quantidade) || 0));
            lista.appendChild(linha);
        });
        cartao.appendChild(lista);
    }

    const metodoCorreios = pedido.metodo === "correios_pac" ||
        pedido.recebimento === "correios_pac"
        ? "Correios PAC"
        : pedido.metodo === "correios_sedex" ||
          pedido.recebimento === "correios_sedex"
            ? "Correios SEDEX" : null;
    const enderecoEnvio = pedido.endereco_envio || pedido.endereco;
    const recebimento = metodoCorreios
        ? metodoCorreios +
            (enderecoEnvio && enderecoEnvio.cidade
                ? " — " + enderecoEnvio.cidade +
                  (enderecoEnvio.uf ? "/" + enderecoEnvio.uf : "")
                : "")
        : pedido.recebimento === "entrega"
            ? "Entrega em Salvador" +
                (pedido.endereco && pedido.endereco.bairro
                    ? " — " + pedido.endereco.bairro : "")
            : "Retirada na loja (Shopping Barra)";
    const pagamento = pedido.pagamento === "pagar_na_retirada"
        ? "Pagar na retirada"
        : "Pix após a confirmação da loja";
    const detalhes = document.createElement("p");
    detalhes.textContent = recebimento + " · " + pagamento +
        " · Subtotal " + formatarReaisClube(pedido.subtotal_centavos) +
        (Number(pedido.frete_centavos) > 0
            ? " · Frete " + formatarReaisClube(pedido.frete_centavos)
            : " · Frete grátis");
    cartao.appendChild(detalhes);

    const prazoCorreios = pedido.prazo_dias_uteis ||
        pedido.frete_prazo_dias_uteis;
    const dataPrevista = pedido.data_prevista ||
        pedido.frete_data_prevista;
    if (metodoCorreios && (prazoCorreios || dataPrevista)) {
        const linhaPrazo = document.createElement("p");
        linhaPrazo.textContent = "Prazo dos Correios: " +
            (prazoCorreios
                ? prazoCorreios +
                  (prazoCorreios === 1 ? " dia útil" : " dias úteis")
                : "") +
            (dataPrevista
                ? (prazoCorreios ? " · " : "") + "previsão " +
                  new Date(dataPrevista + "T12:00:00")
                      .toLocaleDateString("pt-BR")
                : "");
        cartao.appendChild(linhaPrazo);
    }
    if (pedido.codigo_rastreio) {
        const linhaRastreio = document.createElement("p");
        linhaRastreio.textContent =
            "Código de rastreio: " + pedido.codigo_rastreio + " ";
        const codigo = String(pedido.codigo_rastreio)
            .trim().toUpperCase();
        if (/^[A-Z]{2}\d{9}[A-Z]{2}$/.test(codigo)) {
            const ancora = document.createElement("a");
            ancora.href =
                "https://rastreamento.correios.com.br/app/index.php" +
                "?objeto=" + encodeURIComponent(codigo);
            ancora.target = "_blank";
            ancora.rel = "noopener noreferrer";
            ancora.textContent = "Rastrear nos Correios";
            linhaRastreio.appendChild(ancora);
        }
        cartao.appendChild(linhaRastreio);
    }

    const total = document.createElement("p");
    total.className = "purchase-total";
    total.textContent = "Total: " +
        formatarReaisClube(pedido.total_centavos);
    cartao.appendChild(total);

    const pontos = pontosDaCompraClube(pedido);
    const linhaPontos = document.createElement("p");
    linhaPontos.className = "purchase-points";
    if (STATUS_COMPRA_PONTOS_PENDENTES_CLUBE
        .includes(pedido.status)) {
        linhaPontos.textContent = pontos +
            " pontos pendentes — somam quando a compra " +
            "for concluída.";
    } else if (pedido.status === "concluido") {
        linhaPontos.textContent = pontos +
            " pontos creditados no seu saldo do Clube.";
    } else {
        // Recusada/cancelada (ou situação desconhecida): sem
        // prometer ponto nenhum.
        linhaPontos.textContent =
            "Esta compra não gera pontos no Clube.";
    }
    cartao.appendChild(linhaPontos);

    return cartao;
}

function renderizarComprasClube() {
    const lista = document.getElementById("purchasesList");
    const previa = document.getElementById("homePurchases");

    if (estadoComprasClube !== "ok") {
        const textos = {
            carregando: "Carregando suas compras…",
            deslogado: "Entre na sua conta para ver suas compras.",
            erro: "Não foi possível carregar suas compras agora. " +
                "Isso não quer dizer que você não tenha compras."
        };
        const tentar = estadoComprasClube === "erro"
            ? () => carregarComprasClube() : null;
        if (lista) {
            lista.replaceChildren(mensagemComprasClube(
                textos[estadoComprasClube], tentar));
        }
        if (previa) {
            previa.replaceChildren(mensagemComprasClube(
                textos[estadoComprasClube], tentar));
        }
        return;
    }

    if (previa) {
        previa.replaceChildren(...(comprasClube.length
            ? comprasClube.slice(0, 3).map(criarCartaoCompraClube)
            : [mensagemComprasClube(
                "Você ainda não realizou compras.")]));
    }

    if (!lista) return;
    const filtro = document.getElementById("purchaseStatusFilter");
    const filtradas = filtro && filtro.value
        ? comprasClube.filter(pedido =>
            grupoCompraClube(pedido) === filtro.value)
        : comprasClube;

    lista.replaceChildren(...(filtradas.length
        ? filtradas.map(criarCartaoCompraClube)
        : [mensagemComprasClube(comprasClube.length
            ? "Nenhuma compra encontrada para este filtro."
            : "Você ainda não realizou compras.")]));
}

async function carregarComprasClube() {
    estadoComprasClube = "carregando";
    renderizarComprasClube();
    try {
        const resposta = await fetch(
            API_BASE_URL_CLUBE + "/api/pedidos",
            { credentials: "include" });
        if (resposta.status === 401) {
            estadoComprasClube = "deslogado";
            comprasClube = [];
        } else {
            if (!resposta.ok) throw new Error("compras");
            const dados = await resposta.json();
            comprasClube = Array.isArray(dados.pedidos)
                ? dados.pedidos : [];
            estadoComprasClube = "ok";
        }
    } catch (erro) {
        console.error("Erro ao carregar compras do clube:", erro);
        estadoComprasClube = "erro";
    }
    renderizarComprasClube();
}

/* =========================================================
   Nova compra dentro do Clube (modal)
   Reusa os contratos existentes da lojinha/checkout:
     GET  /api/produtos
     GET  /api/entregas/config
     POST /api/entregas/cotar { cep }
     POST /api/entregas/correios/cotacao { cep_destino, itens }
       (PAC/SEDEX só quando a integração/Frenet está ativa;
       sem integração, indisponível, sem frete inventado)
     POST /api/pedidos com Idempotency-Key
   Retirada no Shopping Barra, entrega local por km em
   Salvador, Pix após confirmação ou pagar na retirada.
   Esgotado ou sem preço não entra na sacola. Ao concluir,
   o pedido pendente aparece em Minhas compras e os pontos
   ficam pendentes até a conclusão. WhatsApp da loja só
   pelo clique da pessoa, nunca automático.
========================================================= */

let produtosNovaCompra = [];
let sacolaNovaCompra = new Map(); // produto_id -> quantidade
let configEntregasNovaCompra = null;
let cotacaoEntregaNovaCompra = null;
let cotacaoCorreiosNovaCompra = null;
let correiosIndisponivelNovaCompra = false;
let enviandoPedidoNovaCompra = false;
let chaveIdempotenciaNovaCompra = null;
let assinaturaPedidoNovaCompra = null;

function elementoNovaCompra(id) {
    return document.getElementById(id);
}

function criarNovaCompra(tag, classe, texto) {
    const elemento = document.createElement(tag);
    if (classe) elemento.className = classe;
    if (texto !== undefined && texto !== null) {
        elemento.textContent = texto;
    }
    return elemento;
}

async function chamarApiNovaCompra(caminho, opcoes) {
    const opcoesApi = opcoes || {};
    const resposta = await fetch(API_BASE_URL_CLUBE + caminho, {
        credentials: "include",
        ...opcoesApi,
        headers: {
            "Content-Type": "application/json",
            ...(opcoesApi.headers || {})
        }
    });
    const corpo = await resposta.json().catch(() => null);
    if (!resposta.ok) {
        const erro = new Error((corpo &&
            (corpo.mensagem || corpo.erro)) ||
            "Não foi possível concluir agora. Tente novamente.");
        erro.status = resposta.status;
        erro.dados = corpo;
        throw erro;
    }
    return corpo || {};
}

function somenteDigitosNovaCompra(valor) {
    return String(valor || "").replace(/\D/g, "");
}

function produtoComprávelNovaCompra(produto) {
    return produto && produto.publicado !== false &&
        produto.preco_centavos !== null &&
        produto.preco_centavos !== undefined &&
        Number(produto.preco_centavos) > 0 &&
        produto.disponivel !== false &&
        !(produto.estoque !== null && produto.estoque !== undefined &&
            Number(produto.estoque) <= 0);
}

function estoqueTextoNovaCompra(produto) {
    if (produto.disponivel === false ||
        (produto.estoque !== null && produto.estoque !== undefined &&
            Number(produto.estoque) <= 0)) {
        return "Esgotado";
    }
    if (produto.estoque !== null && produto.estoque !== undefined) {
        const estoque = Number(produto.estoque);
        return estoque === 1 ? "1 em estoque" : estoque + " em estoque";
    }
    return "Disponível";
}

function imagemProdutoNovaCompra(produto) {
    const url = produto.imagem_url;
    if (typeof url !== "string" || !url) return null;
    if (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/
        .test(url)) return url;
    if (/^(\.\.\/img\/|img\/|\/)/.test(url)) {
        return url.startsWith("img/") ? "../" + url : url;
    }
    try {
        const analisada = new URL(url);
        return analisada.protocol === "https:" ||
            analisada.protocol === "http:" ? url : null;
    } catch (erro) { return null; }
}

function quantidadeMaximaNovaCompra(produto) {
    if (produto.estoque === null || produto.estoque === undefined) {
        return 99;
    }
    return Math.max(0, Number(produto.estoque));
}

function definirQuantidadeNovaCompra(produto, quantidade) {
    const maxima = quantidadeMaximaNovaCompra(produto);
    const nova = Math.max(0, Math.min(maxima, quantidade));
    if (nova === 0) sacolaNovaCompra.delete(String(produto.id));
    else sacolaNovaCompra.set(String(produto.id), nova);
    if (cotacaoCorreiosNovaCompra) {
        // PAC/SEDEX dependem dos itens: sacola mudou, a
        // cotação anterior não vale mais.
        cotacaoCorreiosNovaCompra = null;
        const opcoes = elementoNovaCompra("novaCompraOpcoesCorreios");
        if (opcoes) opcoes.replaceChildren();
        const resultado = elementoNovaCompra(
            "novaCompraResultadoCorreios");
        if (resultado) {
            resultado.textContent =
                "Sacola alterada: calcule PAC e SEDEX novamente.";
        }
    }
    renderizarProdutosNovaCompra();
    renderizarSacolaNovaCompra();
}

function montarCartaoProdutoNovaCompra(produto) {
    const compravel = produtoComprávelNovaCompra(produto);
    const quantidade = sacolaNovaCompra.get(String(produto.id)) || 0;
    const cartao = criarNovaCompra("article",
        "nova-compra-produto" + (compravel ? "" : " indisponivel"));
    const caixaFoto = criarNovaCompra("div", "nova-compra-foto");
    const urlFoto = imagemProdutoNovaCompra(produto);
    if (urlFoto) {
        const img = document.createElement("img");
        img.src = urlFoto;
        img.alt = produto.nome || "Produto da loja";
        img.loading = "lazy";
        img.addEventListener("error", () => {
            caixaFoto.replaceChildren(criarNovaCompra("span",
                "nova-compra-sem-foto", "Foto em breve"));
        }, { once: true });
        caixaFoto.appendChild(img);
    } else {
        caixaFoto.appendChild(criarNovaCompra("span",
            "nova-compra-sem-foto", "Foto em breve"));
    }
    cartao.appendChild(caixaFoto);
    const info = criarNovaCompra("div", "nova-compra-produto-info");
    const rotulosPara = { caes: "Cães", gatos: "Gatos",
        caes_e_gatos: "Cães e gatos" };
    info.appendChild(criarNovaCompra("small", "nova-compra-categoria",
        [produto.categoria, rotulosPara[produto.para] || produto.para]
            .filter(Boolean).join(" · ") || "Curadoria Dengo"));
    info.appendChild(criarNovaCompra("h4", null,
        produto.nome || "Produto"));
    const detalhe = [produto.marca, produto.tamanho_volume]
        .filter(Boolean).join(" · ");
    if (detalhe) info.appendChild(criarNovaCompra("p", null, detalhe));
    const semPreco = produto.preco_centavos === null ||
        produto.preco_centavos === undefined ||
        Number(produto.preco_centavos) <= 0;
    info.appendChild(criarNovaCompra("strong", "nova-compra-preco",
        semPreco ? "Preço a confirmar na loja"
            : formatarReaisClube(produto.preco_centavos)));
    info.appendChild(criarNovaCompra("p", "nova-compra-estoque",
        semPreco && estoqueTextoNovaCompra(produto) !== "Esgotado"
            ? estoqueTextoNovaCompra(produto) +
              " · sem preço, não dá para comprar por aqui"
            : estoqueTextoNovaCompra(produto)));
    cartao.appendChild(info);

    const controle = criarNovaCompra("div", "nova-compra-quantidade");
    if (!compravel) {
        controle.appendChild(criarNovaCompra("span",
            "nova-compra-indisponivel",
            estoqueTextoNovaCompra(produto) === "Esgotado"
                ? "Esgotado" : "Indisponível"));
    } else if (quantidade === 0) {
        const adicionar = criarNovaCompra("button",
            "primary-button nova-compra-adicionar", "Adicionar");
        adicionar.type = "button";
        adicionar.setAttribute("aria-label",
            "Adicionar " + (produto.nome || "produto") + " à sacola");
        adicionar.addEventListener("click", () =>
            definirQuantidadeNovaCompra(produto, 1));
        controle.appendChild(adicionar);
    } else {
        const diminuir = criarNovaCompra("button",
            "nova-compra-qtd-botao", "−");
        diminuir.type = "button";
        diminuir.setAttribute("aria-label",
            "Diminuir quantidade de " + (produto.nome || "produto"));
        diminuir.addEventListener("click", () =>
            definirQuantidadeNovaCompra(produto, quantidade - 1));
        const valor = criarNovaCompra("span",
            "nova-compra-qtd-valor", String(quantidade));
        valor.setAttribute("aria-label",
            quantidade + " na sacola");
        const aumentar = criarNovaCompra("button",
            "nova-compra-qtd-botao", "+");
        aumentar.type = "button";
        aumentar.disabled =
            quantidade >= quantidadeMaximaNovaCompra(produto);
        aumentar.setAttribute("aria-label",
            "Aumentar quantidade de " + (produto.nome || "produto"));
        aumentar.addEventListener("click", () =>
            definirQuantidadeNovaCompra(produto, quantidade + 1));
        controle.append(diminuir, valor, aumentar);
    }
    cartao.appendChild(controle);
    return cartao;
}

function renderizarProdutosNovaCompra() {
    const caixa = elementoNovaCompra("novaCompraProdutos");
    if (!caixa) return;
    const busca = (elementoNovaCompra("novaCompraBusca").value || "")
        .trim().toLocaleLowerCase("pt-BR");
    const categoria = elementoNovaCompra("novaCompraCategoria").value;
    const soDisponiveis =
        elementoNovaCompra("novaCompraSoDisponiveis").checked;
    const filtrados = produtosNovaCompra.filter(produto => {
        if (categoria && produto.categoria !== categoria) return false;
        if (soDisponiveis && !produtoComprávelNovaCompra(produto)) {
            return false;
        }
        if (!busca) return true;
        return [produto.nome, produto.marca, produto.categoria,
            produto.tamanho_volume].filter(Boolean).join(" ")
            .toLocaleLowerCase("pt-BR").includes(busca);
    });
    if (!produtosNovaCompra.length) {
        caixa.replaceChildren(criarNovaCompra("p", "empty-state",
            "Nenhum produto publicado na loja ainda."));
        return;
    }
    if (!filtrados.length) {
        caixa.replaceChildren(criarNovaCompra("p", "empty-state",
            "Nenhum produto encontrado para esta busca e filtro."));
        return;
    }
    caixa.replaceChildren(
        ...filtrados.map(montarCartaoProdutoNovaCompra));
}

function itensSacolaNovaCompra() {
    return [...sacolaNovaCompra.entries()].map(([id, quantidade]) => {
        const produto = produtosNovaCompra.find(p =>
            String(p.id) === id);
        return produto ? { produto, quantidade } : null;
    }).filter(Boolean);
}

function recebimentoNovaCompra() {
    const marcado = document.querySelector(
        'input[name="novaCompraRecebimento"]:checked');
    return marcado ? marcado.value : "retirada";
}

function pagamentoNovaCompra() {
    const marcado = document.querySelector(
        'input[name="novaCompraPagamento"]:checked');
    return marcado ? marcado.value : "pix_apos_confirmacao";
}

function freteNovaCompra() {
    const recebimento = recebimentoNovaCompra();
    if (recebimento === "retirada") return 0;
    if (recebimento === "correios") {
        if (!cotacaoCorreiosNovaCompra) return null;
        const opcao = cotacaoCorreiosNovaCompra.opcoes.find(o =>
            o.servico === cotacaoCorreiosNovaCompra.servico);
        return opcao ? Number(opcao.preco_centavos || 0) : null;
    }
    return cotacaoEntregaNovaCompra
        ? Number(cotacaoEntregaNovaCompra.frete_centavos || 0) : null;
}

function renderizarSacolaNovaCompra() {
    const caixa = elementoNovaCompra("novaCompraSacola");
    if (!caixa) return;
    const itens = itensSacolaNovaCompra();
    if (!itens.length) {
        caixa.replaceChildren(criarNovaCompra("p", null,
            "Sua sacola está vazia. Adicione produtos acima."));
    } else {
        caixa.replaceChildren(...itens.map(({ produto, quantidade }) => {
            const linha = criarNovaCompra("div", "nova-compra-sacola-item");
            const texto = criarNovaCompra("span", null,
                quantidade + " × " + (produto.nome || "Produto"));
            const valor = criarNovaCompra("strong", null,
                formatarReaisClube(
                    Number(produto.preco_centavos) * quantidade));
            const remover = criarNovaCompra("button",
                "nova-compra-remover", "Remover");
            remover.type = "button";
            remover.setAttribute("aria-label",
                "Remover " + (produto.nome || "produto") + " da sacola");
            remover.addEventListener("click", () =>
                definirQuantidadeNovaCompra(produto, 0));
            linha.append(texto, valor, remover);
            return linha;
        }));
    }
    const subtotal = itens.reduce((total, { produto, quantidade }) =>
        total + Number(produto.preco_centavos) * quantidade, 0);
    const frete = freteNovaCompra();
    elementoNovaCompra("novaCompraSubtotal").textContent =
        formatarReaisClube(subtotal);
    elementoNovaCompra("novaCompraFrete").textContent = frete === null
        ? (recebimentoNovaCompra() === "correios" &&
           correiosIndisponivelNovaCompra
            ? "Indisponível no momento" : "Calcular pelo CEP")
        : frete === 0 ? "Grátis" : formatarReaisClube(frete);
    elementoNovaCompra("novaCompraTotal").textContent = frete === null
        ? formatarReaisClube(subtotal) + " + frete"
        : formatarReaisClube(subtotal + frete);
    const pontos = frete === null ? null
        : Math.floor((subtotal + frete) / 100);
    elementoNovaCompra("novaCompraPontos").textContent = itens.length
        ? pontos === null
            ? "Os pontos desta compra ficam pendentes e somam " +
              "no saldo quando ela for concluída."
            : "Pontos pendentes desta compra: " + pontos +
              " — somam no saldo quando ela for concluída."
        : "";
    const enviar = elementoNovaCompra("novaCompraEnviar");
    enviar.disabled = !itens.length || enviandoPedidoNovaCompra;
    enviar.textContent = enviandoPedidoNovaCompra
        ? "Enviando pedido…" : "Enviar pedido";
}

function atualizarRecebimentoNovaCompra() {
    const recebimento = recebimentoNovaCompra();
    elementoNovaCompra("novaCompraCamposEntrega").hidden =
        recebimento !== "entrega";
    elementoNovaCompra("novaCompraCamposCorreios").hidden =
        recebimento !== "correios";
    const pagarRetirada = document.querySelector(
        'input[name="novaCompraPagamento"][value="pagar_na_retirada"]');
    if (pagarRetirada) {
        pagarRetirada.disabled = recebimento !== "retirada";
        if (recebimento !== "retirada" && pagarRetirada.checked) {
            document.querySelector(
                'input[name="novaCompraPagamento"]' +
                '[value="pix_apos_confirmacao"]').checked = true;
        }
    }
    renderizarSacolaNovaCompra();
}

function mostrarMensagemNovaCompra(texto) {
    const mensagem = elementoNovaCompra("novaCompraMensagem");
    mensagem.textContent = texto || "";
    mensagem.hidden = !texto;
    if (texto) mensagem.scrollIntoView({ behavior: "smooth",
        block: "center" });
}

async function carregarProdutosNovaCompra() {
    const caixa = elementoNovaCompra("novaCompraProdutos");
    caixa.replaceChildren(criarNovaCompra("p", "empty-state",
        "Carregando produtos…"));
    try {
        const resultado = await chamarApiNovaCompra("/api/produtos",
            { method: "GET" });
        produtosNovaCompra = (resultado.produtos || [])
            .filter(produto => produto.publicado !== false);
        // Sacola só mantém produto ainda comprável e dentro
        // do estoque atual.
        [...sacolaNovaCompra.entries()].forEach(([id, quantidade]) => {
            const produto = produtosNovaCompra.find(p =>
                String(p.id) === id);
            if (!produto || !produtoComprávelNovaCompra(produto)) {
                sacolaNovaCompra.delete(id);
            } else if (quantidade >
                quantidadeMaximaNovaCompra(produto)) {
                sacolaNovaCompra.set(id,
                    quantidadeMaximaNovaCompra(produto));
            }
        });
        const selectCategoria =
            elementoNovaCompra("novaCompraCategoria");
        const atual = selectCategoria.value;
        const categorias = [...new Set(produtosNovaCompra
            .map(p => p.categoria).filter(Boolean))]
            .sort((a, b) => a.localeCompare(b, "pt-BR"));
        selectCategoria.replaceChildren(
            criarNovaCompra("option", null, "Todas as categorias"));
        selectCategoria.firstChild.value = "";
        categorias.forEach(categoria => {
            const opcao = criarNovaCompra("option", null, categoria);
            opcao.value = categoria;
            selectCategoria.appendChild(opcao);
        });
        if (categorias.includes(atual)) selectCategoria.value = atual;
    } catch (erro) {
        produtosNovaCompra = [];
        caixa.replaceChildren(criarNovaCompra("p", "empty-state",
            "Não foi possível carregar os produtos agora: " +
            erro.message));
        return;
    }
    renderizarProdutosNovaCompra();
    renderizarSacolaNovaCompra();
}

async function carregarConfigNovaCompra() {
    try {
        configEntregasNovaCompra = await chamarApiNovaCompra(
            "/api/entregas/config", { method: "GET" });
    } catch (erro) {
        configEntregasNovaCompra = null;
    }
    const retirada = configEntregasNovaCompra &&
        configEntregasNovaCompra.retirada;
    const radioRetirada = document.querySelector(
        'input[name="novaCompraRecebimento"][value="retirada"]');
    if (retirada && retirada.ativa === false) {
        radioRetirada.disabled = true;
        elementoNovaCompra("novaCompraRetiradaInfo").textContent =
            "Retirada indisponível no momento.";
        if (radioRetirada.checked) {
            document.querySelector(
                'input[name="novaCompraRecebimento"][value="entrega"]')
                .checked = true;
        }
    } else {
        radioRetirada.disabled = false;
        elementoNovaCompra("novaCompraRetiradaInfo").textContent =
            (retirada && retirada.orientacao) ||
            "Grátis no Shopping Barra, após a confirmação da loja.";
    }
    const frete = configEntregasNovaCompra &&
        configEntregasNovaCompra.frete;
    elementoNovaCompra("novaCompraEntregaInfo").textContent =
        frete && frete.base_centavos !== null &&
        frete.base_centavos !== undefined &&
        frete.por_km_centavos !== null &&
        frete.por_km_centavos !== undefined
            ? "Entrega local em Salvador: " +
              formatarReaisClube(frete.base_centavos) + " de base + " +
              formatarReaisClube(frete.por_km_centavos) +
              " por km a partir do Shopping Barra, calculado pelo CEP."
            : "Entrega local em Salvador: frete calculado pela " +
              "distância a partir do Shopping Barra, pelo CEP.";
    atualizarRecebimentoNovaCompra();
}

function abrirNovaCompra() {
    const dialogo = elementoNovaCompra("novaCompraDialog");
    elementoNovaCompra("novaCompraSucesso").hidden = true;
    elementoNovaCompra("novaCompraForm").hidden = false;
    mostrarMensagemNovaCompra("");
    if (typeof dialogo.showModal === "function") {
        if (!dialogo.open) dialogo.showModal();
    } else {
        dialogo.setAttribute("open", "");
    }
    elementoNovaCompra("novaCompraBusca").focus();
    carregarProdutosNovaCompra();
    carregarConfigNovaCompra();
}

function fecharNovaCompra() {
    const dialogo = elementoNovaCompra("novaCompraDialog");
    if (dialogo.open && typeof dialogo.close === "function") {
        dialogo.close();
    } else {
        dialogo.removeAttribute("open");
    }
    const botao = elementoNovaCompra("novaCompraButton");
    if (botao) botao.focus();
}

function linkWhatsappPedidoNovaCompra(pedido, itens) {
    const identidade = window.DengoIdentidade || {};
    const nomeLoja = identidade.nome || "Dengo de Pata";
    const whatsapp = String(identidade.whatsapp ||
        (configEntregasNovaCompra &&
            configEntregasNovaCompra.whatsapp_loja) ||
        "5574981119595").replace(/\D/g, "");
    const linhas = ["*" + nomeLoja + " — novo pedido*", "",
        "*Pedido:* #" + pedido.id,
        "*Cliente:* " + (clubeConfig.customerFullName || ""), "",
        "*Itens:*"];
    itens.forEach(item => {
        const nome = item.nome ||
            (item.produto && item.produto.nome) || "Produto";
        const detalhe = [item.marca, item.tamanho_volume]
            .filter(Boolean).join(" · ");
        linhas.push("• " + item.quantidade + "x " + nome +
            (detalhe ? " (" + detalhe + ")" : ""));
    });
    linhas.push("");
    const metodo = pedido.metodo === "correios_sedex" ||
        pedido.recebimento === "correios_sedex"
        ? "Correios SEDEX"
        : pedido.metodo === "correios_pac" ||
          pedido.recebimento === "correios_pac"
            ? "Correios PAC" : null;
    linhas.push("*Recebimento:* " + (metodo ||
        (pedido.recebimento === "entrega"
            ? "Entrega em Salvador"
            : pedido.recebimento === "correios"
                ? "Envio pelos Correios"
                : "Retirada na loja (Shopping Barra)")));
    if (pedido.frete_centavos !== null &&
        pedido.frete_centavos !== undefined) {
        linhas.push("*Frete:* " +
            formatarReaisClube(pedido.frete_centavos));
    }
    linhas.push("*Pagamento:* " +
        (pedido.pagamento === "pagar_na_retirada"
            ? "Pagar na retirada" : "Pix após a loja confirmar"));
    if (pedido.total_centavos !== null &&
        pedido.total_centavos !== undefined) {
        linhas.push("*Total:* " +
            formatarReaisClube(pedido.total_centavos));
    }
    if (pedido.observacoes) {
        linhas.push("*Observações:* " + pedido.observacoes);
    }
    linhas.push("", "Acabei de fazer esse pedido no Clube. " +
        "Podem confirmar, por favor?");
    return "https://wa.me/" + whatsapp +
        "?text=" + encodeURIComponent(linhas.join("\n"));
}

function chaveIdempotenciaParaNovaCompra(dados) {
    const assinatura = JSON.stringify(dados);
    if (!chaveIdempotenciaNovaCompra ||
        assinatura !== assinaturaPedidoNovaCompra) {
        chaveIdempotenciaNovaCompra =
            window.crypto && window.crypto.randomUUID
                ? window.crypto.randomUUID()
                : Array.from(window.crypto.getRandomValues(
                    new Uint8Array(16)), byte =>
                    byte.toString(16).padStart(2, "0")).join("");
        assinaturaPedidoNovaCompra = assinatura;
    }
    return chaveIdempotenciaNovaCompra;
}

async function enviarPedidoNovaCompra(evento) {
    evento.preventDefault();
    if (enviandoPedidoNovaCompra) return;
    mostrarMensagemNovaCompra("");
    const itens = itensSacolaNovaCompra();
    if (!itens.length) {
        mostrarMensagemNovaCompra("Sua sacola está vazia.");
        return;
    }
    const recebimento = recebimentoNovaCompra();
    const dados = {
        itens: itens.map(({ produto, quantidade }) => ({
            produto_id: produto.id, quantidade
        })),
        recebimento,
        pagamento: pagamentoNovaCompra(),
        observacoes: elementoNovaCompra("novaCompraObservacoes")
            .value.trim() || null
    };
    if (recebimento === "entrega") {
        const cep = somenteDigitosNovaCompra(
            elementoNovaCompra("novaCompraCep").value);
        if (cep.length !== 8) {
            mostrarMensagemNovaCompra(
                "Informe um CEP válido com 8 dígitos.");
            elementoNovaCompra("novaCompraCep").focus();
            return;
        }
        if (!cotacaoEntregaNovaCompra ||
            cotacaoEntregaNovaCompra.cep !== cep) {
            mostrarMensagemNovaCompra(
                "Calcule o frete desse CEP antes de enviar o pedido.");
            elementoNovaCompra("novaCompraCotarEntrega").focus();
            return;
        }
        dados.endereco = {
            cep,
            rua: elementoNovaCompra("novaCompraRua").value.trim(),
            numero: elementoNovaCompra("novaCompraNumero").value.trim(),
            complemento: elementoNovaCompra("novaCompraComplemento")
                .value.trim() || null,
            bairro: elementoNovaCompra("novaCompraBairro").value.trim(),
            cidade: elementoNovaCompra("novaCompraCidade").value.trim()
        };
        if (!dados.endereco.rua || !dados.endereco.numero ||
            !dados.endereco.bairro || !dados.endereco.cidade) {
            mostrarMensagemNovaCompra(
                "Preencha rua, número, bairro e cidade para a entrega.");
            return;
        }
    }
    if (recebimento === "correios") {
        const cep = somenteDigitosNovaCompra(
            elementoNovaCompra("novaCompraCorreiosCep").value);
        const opcao = cotacaoCorreiosNovaCompra &&
            cotacaoCorreiosNovaCompra.opcoes.find(o =>
                o.servico === cotacaoCorreiosNovaCompra.servico);
        if (correiosIndisponivelNovaCompra) {
            mostrarMensagemNovaCompra(
                "O envio nacional pelos Correios ainda não está " +
                "disponível. Escolha retirada ou entrega em Salvador.");
            return;
        }
        if (cep.length !== 8 || !cotacaoCorreiosNovaCompra ||
            cotacaoCorreiosNovaCompra.cep !== cep || !opcao) {
            mostrarMensagemNovaCompra(
                "Calcule PAC e SEDEX desse CEP e escolha uma opção " +
                "antes de enviar o pedido.");
            elementoNovaCompra("novaCompraCotarCorreios").focus();
            return;
        }
        const enderecoEnvio = {
            destinatario: elementoNovaCompra(
                "novaCompraCorreiosDestinatario").value.trim(),
            cep,
            rua: elementoNovaCompra("novaCompraCorreiosRua")
                .value.trim(),
            numero: elementoNovaCompra("novaCompraCorreiosNumero")
                .value.trim(),
            complemento: elementoNovaCompra(
                "novaCompraCorreiosComplemento").value.trim() || null,
            bairro: elementoNovaCompra("novaCompraCorreiosBairro")
                .value.trim(),
            cidade: elementoNovaCompra("novaCompraCorreiosCidade")
                .value.trim(),
            uf: elementoNovaCompra("novaCompraCorreiosUf")
                .value.trim().toUpperCase(),
            referencia: elementoNovaCompra(
                "novaCompraCorreiosReferencia").value.trim() || null
        };
        if (!enderecoEnvio.destinatario || !enderecoEnvio.rua ||
            !enderecoEnvio.numero || !enderecoEnvio.bairro ||
            !enderecoEnvio.cidade ||
            !/^[A-Z]{2}$/.test(enderecoEnvio.uf)) {
            mostrarMensagemNovaCompra(
                "Preencha quem recebe, rua, número, bairro, cidade " +
                "e UF para o envio pelos Correios.");
            return;
        }
        dados.metodo = opcao.servico === "SEDEX"
            ? "correios_sedex" : "correios_pac";
        dados.endereco_envio = enderecoEnvio;
        dados.endereco = enderecoEnvio;
    }
    enviandoPedidoNovaCompra = true;
    renderizarSacolaNovaCompra();
    try {
        const resultado = await chamarApiNovaCompra("/api/pedidos", {
            method: "POST",
            headers: {
                "Idempotency-Key":
                    chaveIdempotenciaParaNovaCompra(dados)
            },
            body: JSON.stringify(dados)
        });
        const pedido = resultado.pedido || resultado;
        const itensPedido = pedido.itens && pedido.itens.length
            ? pedido.itens
            : itens.map(({ produto, quantidade }) => ({
                nome: produto.nome, marca: produto.marca,
                tamanho_volume: produto.tamanho_volume, quantidade
            }));
        const pedidoCompleto = {
            ...pedido,
            recebimento: pedido.recebimento || dados.recebimento,
            metodo: pedido.metodo || dados.metodo,
            pagamento: pedido.pagamento || dados.pagamento,
            observacoes: pedido.observacoes || dados.observacoes
        };
        sacolaNovaCompra.clear();
        cotacaoEntregaNovaCompra = null;
        cotacaoCorreiosNovaCompra = null;
        chaveIdempotenciaNovaCompra = null;
        assinaturaPedidoNovaCompra = null;
        renderizarProdutosNovaCompra();
        renderizarSacolaNovaCompra();
        const pontos = pontosDaCompraClube(pedidoCompleto);
        elementoNovaCompra("novaCompraSucessoDetalhe").textContent =
            "Pedido nº " + pedido.id +
            " criado e pendente, aguardando confirmação da loja" +
            (pedido.total_centavos !== null &&
             pedido.total_centavos !== undefined
                ? ", total de " +
                  formatarReaisClube(pedido.total_centavos) : "") +
            ". " + pontos + " pontos ficam pendentes e somam " +
            "no saldo quando a compra for concluída.";
        elementoNovaCompra("novaCompraWhatsapp").href =
            linkWhatsappPedidoNovaCompra(pedidoCompleto, itensPedido);
        elementoNovaCompra("novaCompraForm").hidden = true;
        elementoNovaCompra("novaCompraSucesso").hidden = false;
        elementoNovaCompra("novaCompraVerPedidos").focus();
        // Minhas compras e pontos já atualizados atrás do modal.
        carregarComprasClube();
        if (typeof carregarPontosClube === "function") {
            carregarPontosClube();
        }
    } catch (erro) {
        mostrarMensagemNovaCompra(erro.status === 401
            ? "Sua sessão expirou. Entre novamente para enviar o pedido."
            : erro.message);
    } finally {
        enviandoPedidoNovaCompra = false;
        renderizarSacolaNovaCompra();
    }
}

function ligarNovaCompraClube() {
    const botao = elementoNovaCompra("novaCompraButton");
    const dialogo = elementoNovaCompra("novaCompraDialog");
    if (!botao || !dialogo) return;
    botao.addEventListener("click", abrirNovaCompra);
    elementoNovaCompra("novaCompraFechar")
        .addEventListener("click", fecharNovaCompra);
    elementoNovaCompra("novaCompraCancelar")
        .addEventListener("click", fecharNovaCompra);
    elementoNovaCompra("novaCompraContinuar")
        .addEventListener("click", fecharNovaCompra);
    elementoNovaCompra("novaCompraVerPedidos")
        .addEventListener("click", async () => {
            fecharNovaCompra();
            const filtro = elementoNovaCompra("purchaseStatusFilter");
            if (filtro) filtro.value = "pendente";
            navigateToSection("compras");
            await carregarComprasClube();
        });
    dialogo.addEventListener("click", evento => {
        if (evento.target === dialogo) fecharNovaCompra();
    });
    dialogo.addEventListener("cancel", evento => {
        evento.preventDefault();
        fecharNovaCompra();
    });
    ["novaCompraBusca", "novaCompraCategoria",
     "novaCompraSoDisponiveis"].forEach(id => {
        elementoNovaCompra(id).addEventListener("input",
            renderizarProdutosNovaCompra);
        elementoNovaCompra(id).addEventListener("change",
            renderizarProdutosNovaCompra);
    });
    document.querySelectorAll(
        'input[name="novaCompraRecebimento"]').forEach(radio => {
        radio.addEventListener("change",
            atualizarRecebimentoNovaCompra);
    });
    if (window.DengoCep) {
        window.DengoCep.ligarCampo(elementoNovaCompra("novaCompraCep"), {
            rua: elementoNovaCompra("novaCompraRua"),
            bairro: elementoNovaCompra("novaCompraBairro"),
            cidade: elementoNovaCompra("novaCompraCidade")
        }, {
            contexto: "local",
            aoDigitar: () => {
                if (cotacaoEntregaNovaCompra &&
                    somenteDigitosNovaCompra(
                        elementoNovaCompra("novaCompraCep").value) !==
                        cotacaoEntregaNovaCompra.cep) {
                    cotacaoEntregaNovaCompra = null;
                    elementoNovaCompra("novaCompraResultadoFrete")
                        .textContent =
                        "CEP alterado: calcule o frete novamente.";
                    renderizarSacolaNovaCompra();
                }
            },
            aoErro: (codigo, mensagem) => {
                elementoNovaCompra("novaCompraResultadoFrete")
                    .textContent = mensagem;
            }
        });
        window.DengoCep.ligarCampo(
            elementoNovaCompra("novaCompraCorreiosCep"), {
                rua: elementoNovaCompra("novaCompraCorreiosRua"),
                bairro: elementoNovaCompra("novaCompraCorreiosBairro"),
                cidade: elementoNovaCompra("novaCompraCorreiosCidade"),
                uf: elementoNovaCompra("novaCompraCorreiosUf")
            }, {
                aoDigitar: () => {
                    if (cotacaoCorreiosNovaCompra &&
                        somenteDigitosNovaCompra(elementoNovaCompra(
                            "novaCompraCorreiosCep").value) !==
                            cotacaoCorreiosNovaCompra.cep) {
                        cotacaoCorreiosNovaCompra = null;
                        elementoNovaCompra("novaCompraOpcoesCorreios")
                            .replaceChildren();
                        elementoNovaCompra("novaCompraResultadoCorreios")
                            .textContent =
                            "CEP alterado: calcule PAC e SEDEX novamente.";
                        renderizarSacolaNovaCompra();
                    }
                },
                aoErro: (codigo, mensagem) => {
                    elementoNovaCompra("novaCompraResultadoCorreios")
                        .textContent = mensagem;
                }
            });
    }
    elementoNovaCompra("novaCompraCotarEntrega")
        .addEventListener("click", async () => {
            const cep = somenteDigitosNovaCompra(
                elementoNovaCompra("novaCompraCep").value);
            const resultadoCaixa =
                elementoNovaCompra("novaCompraResultadoFrete");
            if (cep.length !== 8) {
                resultadoCaixa.textContent = window.DengoCep
                    ? window.DengoCep.mensagemErro("cep_incompleto")
                    : "Confira o CEP: são 8 dígitos, no formato 00000-000.";
                elementoNovaCompra("novaCompraCep").focus();
                return;
            }
            resultadoCaixa.textContent = "Calculando frete…";
            try {
                const resultado = await chamarApiNovaCompra(
                    "/api/entregas/cotar", {
                        method: "POST",
                        body: JSON.stringify({ cep })
                    });
                if (!resultado.atende) {
                    cotacaoEntregaNovaCompra = null;
                    const codigo = resultado.codigo || resultado.code;
                    resultadoCaixa.textContent =
                        (window.DengoCep &&
                         window.DengoCep.mensagemErro(codigo, "local")) ||
                        resultado.mensagem || resultado.erro ||
                        "A entrega local não atende este CEP. Você pode " +
                        "retirar no Shopping Barra ou usar o envio " +
                        "nacional pelos Correios quando ativado.";
                } else {
                    cotacaoEntregaNovaCompra = {
                        cep,
                        frete_centavos:
                            Number(resultado.frete_centavos || 0),
                        distancia_km: resultado.distancia_km ??
                            (resultado.frete &&
                                resultado.frete.distancia_km) ?? null
                    };
                    const km = cotacaoEntregaNovaCompra.distancia_km;
                    resultadoCaixa.textContent = "Entrega: " +
                        formatarReaisClube(
                            cotacaoEntregaNovaCompra.frete_centavos) +
                        (km !== null && km !== undefined
                            ? " — " + Number(km).toLocaleString("pt-BR", {
                                minimumFractionDigits: 1,
                                maximumFractionDigits: 1 }) +
                              " km a partir do Shopping Barra"
                            : " a partir do Shopping Barra") + ".";
                }
            } catch (erro) {
                cotacaoEntregaNovaCompra = null;
                const codigo = erro.dados &&
                    (erro.dados.codigo || erro.dados.code);
                resultadoCaixa.textContent =
                    (window.DengoCep &&
                     window.DengoCep.mensagemErro(codigo, "local")) ||
                    erro.message;
            }
            renderizarSacolaNovaCompra();
        });
    elementoNovaCompra("novaCompraCotarCorreios")
        .addEventListener("click", async () => {
            const cep = somenteDigitosNovaCompra(
                elementoNovaCompra("novaCompraCorreiosCep").value);
            const resultadoCaixa =
                elementoNovaCompra("novaCompraResultadoCorreios");
            const caixaOpcoes =
                elementoNovaCompra("novaCompraOpcoesCorreios");
            if (cep.length !== 8) {
                resultadoCaixa.textContent = window.DengoCep
                    ? window.DengoCep.mensagemErro("cep_incompleto")
                    : "Confira o CEP de destino: são 8 dígitos.";
                elementoNovaCompra("novaCompraCorreiosCep").focus();
                return;
            }
            const itens = itensSacolaNovaCompra();
            if (!itens.length) {
                resultadoCaixa.textContent = "Sua sacola está vazia.";
                return;
            }
            resultadoCaixa.textContent =
                "Calculando PAC e SEDEX nos Correios…";
            const botao = elementoNovaCompra("novaCompraCotarCorreios");
            botao.disabled = true;
            try {
                const resultado = await chamarApiNovaCompra(
                    "/api/entregas/correios/cotacao", {
                        method: "POST",
                        body: JSON.stringify({
                            cep_destino: cep,
                            itens: itens.map(({ produto, quantidade }) => ({
                                produto_id: produto.id, quantidade
                            }))
                        })
                    });
                const opcoes = Array.isArray(resultado.opcoes)
                    ? resultado.opcoes.filter(opcao => opcao &&
                        (opcao.servico === "PAC" ||
                         opcao.servico === "SEDEX"))
                    : [];
                if (resultado.integracao_configurada === false ||
                    !opcoes.length) {
                    cotacaoCorreiosNovaCompra = null;
                    correiosIndisponivelNovaCompra = true;
                    caixaOpcoes.replaceChildren();
                    resultadoCaixa.textContent =
                        resultado.mensagem || resultado.erro ||
                        "O envio nacional pelos Correios ainda não " +
                        "está disponível nesta loja. Você pode retirar " +
                        "no Shopping Barra ou, em Salvador, usar a " +
                        "entrega local.";
                    return;
                }
                correiosIndisponivelNovaCompra = false;
                cotacaoCorreiosNovaCompra = {
                    cep, opcoes, servico: opcoes[0].servico
                };
                caixaOpcoes.replaceChildren(...opcoes.map(opcao => {
                    const rotulo = criarNovaCompra("label",
                        "nova-compra-opcao");
                    const radio = document.createElement("input");
                    radio.type = "radio";
                    radio.name = "novaCompraServicoCorreios";
                    radio.value = opcao.servico;
                    radio.checked =
                        opcao.servico === cotacaoCorreiosNovaCompra.servico;
                    radio.addEventListener("change", () => {
                        cotacaoCorreiosNovaCompra.servico = opcao.servico;
                        renderizarSacolaNovaCompra();
                    });
                    const prazo = opcao.prazo_dias_uteis
                        ? opcao.prazo_dias_uteis +
                          (opcao.prazo_dias_uteis === 1
                              ? " dia útil" : " dias úteis")
                        : "prazo a confirmar";
                    const prevista = opcao.data_prevista
                        ? " · previsão " + new Date(
                            opcao.data_prevista + "T12:00:00")
                            .toLocaleDateString("pt-BR")
                        : "";
                    const texto = criarNovaCompra("span");
                    texto.append(
                        criarNovaCompra("strong", null,
                            "Correios " + opcao.servico),
                        criarNovaCompra("small", null,
                            formatarReaisClube(opcao.preco_centavos) +
                            " · " + prazo + prevista));
                    rotulo.append(radio, texto);
                    return rotulo;
                }));
                resultadoCaixa.textContent =
                    "Escolha PAC ou SEDEX. O valor final é recalculado " +
                    "pela loja ao confirmar o pedido.";
            } catch (erro) {
                cotacaoCorreiosNovaCompra = null;
                const codigo = erro.dados &&
                    (erro.dados.codigo || erro.dados.code);
                correiosIndisponivelNovaCompra = Boolean(erro.dados &&
                    erro.dados.integracao_configurada === false);
                caixaOpcoes.replaceChildren();
                resultadoCaixa.textContent =
                    (window.DengoCep &&
                     window.DengoCep.mensagemErro(codigo)) ||
                    (correiosIndisponivelNovaCompra
                        ? "O envio nacional pelos Correios ainda não " +
                          "está disponível nesta loja. Você pode retirar " +
                          "no Shopping Barra ou, em Salvador, usar a " +
                          "entrega local."
                        : "Não foi possível calcular o envio agora: " +
                          erro.message);
            } finally {
                botao.disabled = false;
                renderizarSacolaNovaCompra();
            }
        });
    elementoNovaCompra("novaCompraForm")
        .addEventListener("submit", enviarPedidoNovaCompra);
}

ligarNovaCompraClube();


function renderizarHistoricoPontosClube() {
    const caixa = document.getElementById("pointsHistory");
    if (!caixa) return;

    if (estadoPontosClube !== "ok") {
        const textos = {
            carregando: "Carregando seus pontos…",
            deslogado: "Entre na sua conta para ver seus pontos.",
            erro: "Não foi possível carregar seus pontos agora."
        };
        caixa.replaceChildren(mensagemComprasClube(
            textos[estadoPontosClube],
            estadoPontosClube === "erro"
                ? () => carregarPontosClube() : null));
        return;
    }

    if (!historicoPontosClube.length) {
        caixa.replaceChildren(mensagemComprasClube(
            "Você ainda não tem pontos creditados. Quando uma " +
            "compra, consulta ou serviço for concluído, os " +
            "pontos creditados aparecem aqui; enquanto isso, " +
            "eles ficam em Pontos pendentes, sem somar no saldo."));
        return;
    }

    caixa.replaceChildren(...historicoPontosClube.map(movimento => {
        const linha = document.createElement("div");
        linha.className = "points-history-item";
        const descricao = document.createElement("span");
        descricao.textContent = movimento.descricao +
            " · " + formatarDataHoraAgenda(movimento.created_at);
        const valor = document.createElement("strong");
        const pontos = Number(movimento.pontos) || 0;
        valor.className = pontos >= 0 ? "points-plus" : "points-minus";
        valor.textContent = (pontos >= 0 ? "+" : "") + pontos +
            " pontos";
        linha.append(descricao, valor);
        return linha;
    }));
}

const ROTULOS_ORIGEM_PENDENTE_CLUBE = {
    compra: "Compras",
    consulta: "Consultas veterinárias",
    servico: "Serviços"
};

function renderizarPendentesPontosClube() {
    const caixa = document.getElementById("pendingPointsDetail");
    if (!caixa) return;

    // Sem leitura confirmada, o total já mostra "—" e o
    // detalhe fica vazio — nunca lista velha ou inventada.
    if (estadoPontosClube !== "ok") {
        caixa.replaceChildren();
        return;
    }

    const detalhe = Array.isArray(pendentesDetalhePontosClube)
        ? pendentesDetalhePontosClube.filter(item =>
            item && Number.isFinite(Number(item.pontos)))
        : null;
    const total = Number(clubeConfig.pendingPoints) || 0;

    if (!detalhe || !detalhe.length) {
        const nota = document.createElement("p");
        nota.className = "pending-points-note";
        nota.textContent = total > 0
            ? "O detalhe dos pontos pendentes não está " +
                "disponível agora. O total acima já está " +
                "reservado e soma no saldo quando cada compra, " +
                "consulta ou serviço for concluído."
            : "Você não tem pontos pendentes no momento.";
        caixa.replaceChildren(nota);
        return;
    }

    // Agrupa por origem, na ordem compra, consulta, serviço
    // (origens desconhecidas vão para o fim, sem sumir).
    const origens = ["compra", "consulta", "servico"];
    detalhe.forEach(item => {
        if (!origens.includes(item.origem)) {
            origens.push(item.origem);
        }
    });

    caixa.replaceChildren(...origens
        .map(origem => detalhe.filter(
            item => item.origem === origem))
        .filter(itens => itens.length)
        .map(itens => {
            const grupo = document.createElement("div");
            grupo.className = "pending-points-group";
            const subtotal = itens.reduce(
                (soma, item) => soma + Number(item.pontos), 0);
            const titulo = document.createElement("h3");
            titulo.textContent =
                (ROTULOS_ORIGEM_PENDENTE_CLUBE[itens[0].origem] ||
                    "Outros") + " — " + subtotal +
                " pontos pendentes";
            grupo.appendChild(titulo);
            const lista = document.createElement("ul");
            lista.className = "pending-points-list";
            itens.forEach(item => {
                const linha = document.createElement("li");
                const descricao = document.createElement("span");
                descricao.textContent = item.descricao ||
                    ROTULOS_ORIGEM_PENDENTE_CLUBE[item.origem] ||
                    "Pendente";
                const valor = document.createElement("strong");
                valor.textContent = Number(item.pontos) +
                    " pontos pendentes";
                linha.append(descricao, valor);
                lista.appendChild(linha);
            });
            grupo.appendChild(lista);
            return grupo;
        }));
}

async function carregarPontosClube() {
    estadoPontosClube = "carregando";
    updatePointsDisplay();
    renderizarPendentesPontosClube();
    renderizarHistoricoPontosClube();
    try {
        const resposta = await fetch(
            API_BASE_URL_CLUBE + "/api/pontos",
            { credentials: "include" });
        if (resposta.status === 401) {
            estadoPontosClube = "deslogado";
            historicoPontosClube = [];
            pendentesDetalhePontosClube = null;
            updatePointsDisplay();
        } else {
            if (!resposta.ok) throw new Error("pontos");
            const dados = await resposta.json();
            const pontos = dados.pontos || {};
            // Saldo disponível é só o creditado; pendentes
            // nunca somam aqui.
            clubeConfig.points = Number(pontos.saldo) || 0;
            pendentesDetalhePontosClube =
                Array.isArray(pontos.pendentes_detalhe)
                    ? pontos.pendentes_detalhe : null;
            clubeConfig.pendingPoints =
                Number.isFinite(Number(pontos.pendentes))
                    ? Number(pontos.pendentes)
                    : (pendentesDetalhePontosClube || []).reduce(
                        (soma, item) =>
                            soma + (Number(item.pontos) || 0), 0);
            historicoPontosClube = Array.isArray(pontos.historico)
                ? pontos.historico : [];
            estadoPontosClube = "ok";
            updatePointsDisplay();
        }
    } catch (erro) {
        console.error("Erro ao carregar pontos do clube:", erro);
        estadoPontosClube = "erro";
        pendentesDetalhePontosClube = null;
        updatePointsDisplay();
    }
    renderizarPendentesPontosClube();
    renderizarHistoricoPontosClube();
}

const filtroComprasClube =
    document.getElementById("purchaseStatusFilter");
if (filtroComprasClube) {
    filtroComprasClube.addEventListener(
        "change", renderizarComprasClube);
}

/* =========================================================
   WHATSAPP DA LOJA PARA AGENDAMENTOS

   Não há envio automático: o botão abre o WhatsApp da loja
   com o resumo já preenchido e é o clique do cliente que
   envia o aviso. Vale para consulta veterinária e para
   qualquer serviço agendado pelo Clube.
========================================================= */

function criarBotaoWhatsAppAgendamentoClube(linhas) {
    const caixa = document.createElement("span");
    caixa.className = "whatsapp-agendamento-clube";

    const aviso = document.createElement("span");
    aviso.textContent = "Para a loja receber seu agendamento agora, " +
        "toque no botão abaixo e envie a mensagem já pronta no " +
        "WhatsApp. Nada é enviado sem o seu clique. ";

    const botao = document.createElement("a");
    botao.className = "primary-button whatsapp-button-clube";
    const identidade = window.DengoIdentidade || {};
    botao.href = "https://wa.me/" +
        (identidade.whatsapp || "5574981119595") + "?text=" +
        encodeURIComponent(
            "*" + (identidade.nome || "Dengo de Pata") +
            " - agendamento pelo Clube*\n\n" +
            linhas.map(([rotulo, valor]) =>
                "*" + rotulo + ":* " + valor).join("\n") +
            "\n*Situação:* aguardando confirmação da loja");
    botao.target = "_blank";
    botao.rel = "noopener noreferrer";
    botao.textContent = "Enviar para o WhatsApp da loja";

    caixa.append(aviso, botao);
    return caixa;
}

/* =========================================================
   AGENDAR SERVIÇO PELA AGENDA

   Botão "Agendar" da aba Agenda: serviço, pet, data,
   horário livre (disponibilidade real da API) e resumo,
   sem sair do Clube. Ao confirmar, o novo agendamento
   entra na lista da própria Agenda e a tela de sucesso
   traz o botão de enviar o resumo para o WhatsApp da loja.
   Consulta veterinária continua na aba Consultas.
========================================================= */

let servicosAgendarClube = null;
let horarioAgendarClube = null;
let consultaDisponibilidadeAgendar = 0;

function elementosAgendarClube() {
    return {
        botao: document.getElementById("scheduleServiceButton"),
        formulario: document.getElementById("scheduleServiceForm"),
        servico: document.getElementById("scheduleService"),
        pet: document.getElementById("schedulePet"),
        data: document.getElementById("scheduleDate"),
        horarios: document.getElementById("scheduleTimes"),
        resumo: document.getElementById("scheduleSummary"),
        resultado: document.getElementById("scheduleResult"),
        enviar: document.getElementById("scheduleSubmit"),
        fechar: document.getElementById("scheduleCancel")
    };
}

function servicoAgendarSelecionado() {
    const { servico } = elementosAgendarClube();
    if (!servico || !servicosAgendarClube) return null;
    return servicosAgendarClube.find(item =>
        item.nome === servico.value) || null;
}

/* Táxi Pet é por trajeto, sem reserva de horário na Agenda:
   ele entra na lista de serviços para agendar e, ao ser
   escolhido, leva ao fluxo da página principal (endereços,
   mapa, rota e valor), que abre já com o Táxi Pet. */
const VALOR_TAXI_AGENDAR_CLUBE = "__taxi_pet__";
const URL_TAXI_PET_CLUBE =
    "../index.html?servico=taxi-pet#agendamento";

function ehTaxiAgendarClube(valor) {
    return valor === VALOR_TAXI_AGENDAR_CLUBE ||
        /t[aá]xi/i.test(valor || "");
}

function garantirOpcaoTaxiAgendarClube(servico) {
    if (!servico) return;
    const existente = [...servico.options].find(opcao =>
        ehTaxiAgendarClube(opcao.value));
    if (existente) {
        existente.textContent = "Táxi Pet (por trajeto)";
        return;
    }
    const opcao = document.createElement("option");
    opcao.value = VALOR_TAXI_AGENDAR_CLUBE;
    opcao.textContent = "Táxi Pet (por trajeto)";
    servico.appendChild(opcao);
}

function levarAoTaxiPetClube() {
    const { resultado } = elementosAgendarClube();
    horarioAgendarClube = null;
    preencherHorariosAgendarClube([],
        "Táxi Pet é por trajeto: informe os endereços na " +
        "página principal para ver a rota e o valor. " +
        "Não é reserva de horário.");
    if (resultado) {
        resultado.replaceChildren();
        const texto = document.createElement("span");
        texto.textContent = "Abrindo o Táxi Pet na página " +
            "principal… Se não abrir, toque aqui: ";
        const link = document.createElement("a");
        link.href = URL_TAXI_PET_CLUBE;
        link.textContent = "Abrir o Táxi Pet (por trajeto)";
        resultado.append(texto, link);
    }
    try {
        window.location.href = URL_TAXI_PET_CLUBE;
    } catch (erro) {
        /* O link acima continua valendo. */
    }
}

function textoValorServicoClube(servico) {
    if (!servico) return null;
    const fixo = formatarValorClube(servico.preco_fixo_centavos);
    if (fixo) {
        return (servico.a_partir_de ? "a partir de " : "") + fixo;
    }
    const precos = [
        servico.preco_pequeno_centavos,
        servico.preco_medio_centavos,
        servico.preco_grande_centavos
    ].map(Number).filter(valor => Number.isFinite(valor) && valor > 0);
    if (!precos.length) return null;
    const menor = formatarValorClube(Math.min(...precos));
    const maior = formatarValorClube(Math.max(...precos));
    return menor === maior
        ? menor
        : menor + " a " + maior + " (conforme o porte)";
}

function atualizarResumoAgendarClube() {
    const { servico, pet, data, resumo } = elementosAgendarClube();
    if (!resumo) return;
    const partes = [];
    if (servico && ehTaxiAgendarClube(servico.value)) {
        resumo.textContent = "Resumo: Táxi Pet (por trajeto) — " +
            "o valor sai pela rota, na página principal.";
        return;
    }
    if (servico && servico.value) partes.push(servico.value);
    if (pet && pet.value && pet.selectedOptions[0]) {
        partes.push("para " +
            pet.selectedOptions[0].textContent.trim());
    }
    if (data && data.value) {
        partes.push("em " + data.value.split("-").reverse().join("/"));
    }
    if (horarioAgendarClube) {
        partes.push("às " + horarioAgendarClube);
    }
    const valor = textoValorServicoClube(servicoAgendarSelecionado());
    if (valor) partes.push("Valor: " + valor);
    resumo.textContent = partes.length
        ? "Resumo: " + partes.join(" · ") + "."
        : "";
}

function preencherHorariosAgendarClube(horarios, aviso) {
    const { horarios: caixa } = elementosAgendarClube();
    if (!caixa) return;
    caixa.replaceChildren();
    if (aviso) {
        const mensagem = document.createElement("p");
        mensagem.className = "available-times-aviso";
        mensagem.textContent = aviso;
        caixa.appendChild(mensagem);
    }
    const grade = document.createElement("div");
    grade.className = "available-times-grade";
    horarios.forEach(item => {
        const botao = document.createElement("button");
        botao.type = "button";
        botao.className = "available-time" +
            (item.horario === horarioAgendarClube ? " selecionado" : "");
        botao.textContent = item.ocupado
            ? item.horario + " — Ocupado" : item.horario;
        botao.disabled = Boolean(item.ocupado);
        botao.addEventListener("click", () => {
            horarioAgendarClube = item.horario;
            grade.querySelectorAll(".available-time").forEach(outro =>
                outro.classList.toggle("selecionado", outro === botao));
            atualizarResumoAgendarClube();
        });
        grade.appendChild(botao);
    });
    caixa.appendChild(grade);
}

async function atualizarHorariosAgendarClube() {
    const { servico, data } = elementosAgendarClube();
    if (!servico || !data) return;
    const consulta = ++consultaDisponibilidadeAgendar;
    if (ehTaxiAgendarClube(servico.value)) {
        levarAoTaxiPetClube();
        atualizarResumoAgendarClube();
        return;
    }
    if (!servico.value || !data.value) {
        preencherHorariosAgendarClube([],
            "Escolha o serviço e a data para ver os horários livres.");
        atualizarResumoAgendarClube();
        return;
    }
    preencherHorariosAgendarClube([],
        "Consultando os horários deste dia…");
    try {
        const resposta = await fetch(
            API_BASE_URL_CLUBE + "/api/agendamentos/disponibilidade" +
            "?servico=" + encodeURIComponent(servico.value) +
            "&data=" + encodeURIComponent(data.value),
            { credentials: "include" });
        if (!resposta.ok) throw new Error("disponibilidade");
        const corpo = await resposta.json();
        if (consulta !== consultaDisponibilidadeAgendar) return;
        const horarios = Array.isArray(corpo.horarios)
            ? corpo.horarios : [];
        if (horarioAgendarClube &&
            !horarios.some(item => item.horario ===
                horarioAgendarClube && !item.ocupado)) {
            horarioAgendarClube = null;
        }
        preencherHorariosAgendarClube(horarios,
            corpo.aviso || (horarios.length
                ? "Horários marcados como ocupado já têm outro pet."
                : "Sem atendimento neste dia. Escolha outra data."));
    } catch (erro) {
        if (consulta !== consultaDisponibilidadeAgendar) return;
        console.error("Erro ao consultar horários:", erro);
        preencherHorariosAgendarClube([],
            "Não foi possível consultar os horários agora. " +
            "Tente de novo em instantes.");
    }
    atualizarResumoAgendarClube();
}

async function prepararAgendarClube() {
    const { servico, pet, data, resultado } = elementosAgendarClube();
    if (data && !data.min) {
        data.min = new Date().toISOString().slice(0, 10);
    }

    if (pet) {
        const escolhido = pet.value;
        pet.replaceChildren();
        const vazio = document.createElement("option");
        vazio.value = "";
        vazio.textContent = registeredPets.length
            ? "Escolha o pet"
            : "Cadastre um pet na aba Pets primeiro";
        pet.appendChild(vazio);
        registeredPets.forEach(item => {
            const opcao = document.createElement("option");
            opcao.value = item.id;
            opcao.textContent = nomeExibicaoClube(item.name || "Pet");
            pet.appendChild(opcao);
        });
        pet.value = escolhido;
    }

    if (servico && !servicosAgendarClube) {
        try {
            const resposta = await fetch(
                API_BASE_URL_CLUBE + "/api/servicos",
                { credentials: "include" });
            if (!resposta.ok) throw new Error("servicos");
            const corpo = await resposta.json();
            servicosAgendarClube = (Array.isArray(corpo.servicos)
                ? corpo.servicos : [])
                .filter(item => item && item.ativo !== false &&
                    item.nome !== "Consulta veterinária");
            const escolhido = servico.value;
            servico.replaceChildren();
            const vazio = document.createElement("option");
            vazio.value = "";
            vazio.textContent = "Escolha o serviço";
            servico.appendChild(vazio);
            servicosAgendarClube.forEach(item => {
                const opcao = document.createElement("option");
                opcao.value = item.nome;
                opcao.textContent = item.nome;
                servico.appendChild(opcao);
            });
            garantirOpcaoTaxiAgendarClube(servico);
            servico.value = escolhido;
        } catch (erro) {
            console.error("Erro ao carregar serviços:", erro);
            /* Mesmo sem a lista da API, o Táxi Pet continua
               na lista: o fluxo dele é o da página principal. */
            garantirOpcaoTaxiAgendarClube(servico);
            if (resultado) {
                resultado.textContent = "Não foi possível carregar " +
                    "os serviços agora. Feche e tente de novo.";
            }
        }
    }
    if (servico && servicosAgendarClube) {
        garantirOpcaoTaxiAgendarClube(servico);
    }
    atualizarResumoAgendarClube();
}

(function ligarAgendarClube() {
    const { botao, formulario, servico, pet, data, resultado,
        enviar, fechar } = elementosAgendarClube();
    if (!botao || !formulario) return;

    botao.addEventListener("click", async () => {
        const abrir = formulario.hidden;
        formulario.hidden = !abrir;
        botao.setAttribute("aria-expanded", String(abrir));
        if (abrir) {
            await prepararAgendarClube();
            formulario.scrollIntoView({
                behavior: "smooth", block: "start"
            });
        }
    });

    if (fechar) {
        fechar.addEventListener("click", () => {
            formulario.hidden = true;
            botao.setAttribute("aria-expanded", "false");
        });
    }

    [servico, data].forEach(campo => {
        if (campo) {
            campo.addEventListener("change", () => {
                horarioAgendarClube = null;
                atualizarHorariosAgendarClube();
            });
        }
    });
    if (pet) {
        pet.addEventListener("change", atualizarResumoAgendarClube);
    }

    formulario.addEventListener("submit", async evento => {
        evento.preventDefault();
        const avisar = texto => {
            if (resultado) resultado.textContent = texto;
        };

        if (!servico || !servico.value) {
            avisar("Escolha o serviço.");
            servico?.focus();
            return;
        }
        if (ehTaxiAgendarClube(servico.value)) {
            levarAoTaxiPetClube();
            return;
        }
        if (!pet || !pet.value) {
            avisar("Escolha o pet que será atendido.");
            pet?.focus();
            return;
        }
        if (!data || !data.value || !horarioAgendarClube) {
            avisar("Escolha a data e um horário livre.");
            data?.focus();
            return;
        }

        if (enviar) {
            enviar.disabled = true;
            enviar.textContent = "Agendando…";
        }
        try {
            const resposta = await fetch(
                API_BASE_URL_CLUBE + "/api/agendamentos", {
                    method: "POST",
                    credentials: "include",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        pet_id: Number(pet.value),
                        servico: servico.value,
                        data_hora: data.value + "T" +
                            horarioAgendarClube + ":00",
                        observacoes: null
                    })
                });
            const corpo = await resposta.json().catch(() => ({}));
            if (resposta.status === 401) {
                avisar("Entre na sua conta para agendar.");
                window.location.href = "../index.html";
                return;
            }
            if (!resposta.ok) {
                throw new Error(corpo.mensagem ||
                    "Não foi possível agendar.");
            }

            const petNome = pet.selectedOptions[0]
                ? pet.selectedOptions[0].textContent.trim() : "";
            const valor = textoValorServicoClube(
                servicoAgendarSelecionado());
            const linhas = [
                ["Serviço", servico.value],
                ...(petNome ? [["Pet", petNome]] : []),
                ...(clubeConfig.customerFullName
                    ? [["Tutor", clubeConfig.customerFullName]] : []),
                ["Data", data.value.split("-").reverse().join("/")],
                ["Horário", horarioAgendarClube],
                ...(valor ? [["Valor do serviço", valor]] : [])
            ];

            if (resultado) {
                resultado.replaceChildren();
                const titulo = document.createElement("strong");
                titulo.textContent = (corpo.mensagem ||
                    "Agendamento solicitado! Aguarde a confirmação " +
                    "da Dengo de Pata.") + " ";
                const detalhe = document.createElement("span");
                detalhe.textContent = linhas
                    .map(([rotulo, valorLinha]) =>
                        rotulo + ": " + valorLinha)
                    .join(" · ") + ". ";
                resultado.append(
                    titulo, detalhe,
                    criarBotaoWhatsAppAgendamentoClube(linhas));
            }

            horarioAgendarClube = null;
            atualizarHorariosAgendarClube();
            // O novo agendamento aparece na própria Agenda.
            await carregarAgendaClube();
        } catch (erro) {
            console.error("Erro ao agendar serviço:", erro);
            avisar(erro.message + " Confira os dados e tente de novo.");
            atualizarHorariosAgendarClube();
        } finally {
            if (enviar) {
                enviar.disabled = false;
                enviar.textContent = "Confirmar agendamento";
            }
        }
    });
})();

/* =========================================================
   VALIDAÇÃO NA PRÓPRIA TELA, SEM POPUP NATIVO

   Os formulários do Clube usam novalidate: em vez do balão
   do navegador, o campo que falta é marcado e a mensagem
   aparece dentro do próprio formulário. A captura no
   documento roda antes dos envios de cada formulário, então
   nada é enviado com campo obrigatório vazio.
========================================================= */

function caixaMensagemFormularioClube(formulario, classe, papel) {
    if (!formulario) return null;
    let caixa = formulario.querySelector("." + classe);
    if (!caixa) {
        caixa = document.createElement("p");
        caixa.className = classe;
        caixa.setAttribute("role", papel);
        const acoes = formulario.querySelector(
            ".form-actions, .schedule-actions");
        if (acoes) {
            formulario.insertBefore(caixa, acoes);
        } else {
            formulario.appendChild(caixa);
        }
    }
    return caixa;
}

function mostrarErroFormularioClube(formulario, mensagem) {
    const caixa = caixaMensagemFormularioClube(
        formulario, "form-erro-clube", "alert");
    if (caixa) caixa.textContent = mensagem;
}

function mostrarAvisoFormularioClube(formulario, mensagem) {
    const caixa = caixaMensagemFormularioClube(
        formulario, "form-aviso-clube", "status");
    if (caixa) caixa.textContent = mensagem;
}

function rotuloCampoFormularioClube(campo) {
    if (campo.id === "acceptConsultationPolicy") {
        return "o aceite das condições de agendamento e cancelamento";
    }
    const rotulo = campo.id
        ? document.querySelector(
            'label[for="' + campo.id + '"]')
        : null;
    const texto = (rotulo && rotulo.textContent) ||
        campo.getAttribute("aria-label") ||
        campo.placeholder ||
        campo.name ||
        "um campo obrigatório";
    return texto.trim().replace(/\s+/g, " ")
        .replace(/[.:\s]+$/, "")
        .toLocaleLowerCase("pt-BR");
}

document.addEventListener("submit", evento => {
    const formulario = evento.target;
    if (!formulario || formulario.tagName !== "FORM") return;

    const invalidos = [...formulario.querySelectorAll(
        "input, select, textarea")]
        .filter(campo => !campo.disabled && !campo.readOnly &&
            campo.type !== "hidden" &&
            !campo.checkValidity());

    formulario.querySelectorAll("[aria-invalid]")
        .forEach(campo => campo.removeAttribute("aria-invalid"));

    if (!invalidos.length) {
        const caixa = formulario.querySelector(".form-erro-clube");
        if (caixa) caixa.textContent = "";
        return;
    }

    evento.preventDefault();
    evento.stopPropagation();
    invalidos.forEach(campo =>
        campo.setAttribute("aria-invalid", "true"));
    mostrarErroFormularioClube(formulario,
        "Confira antes de enviar: " +
        invalidos.map(rotuloCampoFormularioClube).join(", ") + ".");
    invalidos[0].focus();
}, true);

document.addEventListener("input", evento => {
    const campo = evento.target;
    if (campo && campo.removeAttribute) {
        campo.removeAttribute("aria-invalid");
    }
}, true);
