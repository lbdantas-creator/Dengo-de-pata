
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
const API_BASE_URL_CLUBE =
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1'
        ? 'http://localhost:3000'
        : 'https://landing-pet.onrender.com';

const clubeConfig = {
    customerName: "Cliente",
    isPremium: false,
    points: 0,
    pendingPoints: 0
};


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

        // Obtém o nome completo da conta autenticada.
        const nomeCompleto = resultado.cliente.full_name;

        // Separa o primeiro nome e coloca a inicial em maiúscula.
        const primeiroNome = nomeCompleto.trim().split(/\s+/)[0];
        clubeConfig.customerName =
            primeiroNome.charAt(0).toLocaleUpperCase('pt-BR') +
            primeiroNome.slice(1);

        // Atualiza a saudação com o nome verdadeiro do cliente.
        if (customerNameElement) {
            customerNameElement.textContent = clubeConfig.customerName;
        }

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

   Os pontos somente serão creditados após a confirmação
   do pagamento ou da conclusão do serviço.

   Nesta etapa, os valores são apenas demonstrativos.
========================================================= */

function updatePointsDisplay() {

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


    // Atualiza o destaque do menu inferior.
    updateNavigation(sectionId);


    // Leva o cliente ao início da página depois da troca de seção.
    window.scrollTo({
        top: 0,
        behavior: "smooth"
    });
}


/* =========================================================
   7. ATUALIZAÇÃO DO MENU INFERIOR

   Algumas seções pertencem a uma opção principal do menu.

   Por exemplo:
   - Consultas pertence à Agenda.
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
        consultas: "agenda",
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
   10. ACESSO ÀS NOTIFICAÇÕES

   O botão de notificações no cabeçalho abre o histórico
   de avisos da conta.

   Futuramente, essa seção receberá notificações reais sobre:
   - Compras e pagamentos.
   - Agendamentos.
   - Pontos recebidos ou utilizados.
   - Assinatura Premium.
   - Respostas da equipe de atendimento.
========================================================= */

function openNotifications() {

    navigateToSection("notificacoes");
}


if (notificationButton) {

    notificationButton.addEventListener("click", openNotifications);
}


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


// Lista temporária que guarda os pets cadastrados durante os testes.
const registeredPets = [];


/* Abre o formulário de cadastro de um novo pet. */

function openPetForm() {

    // Verifica se o formulário está presente no HTML.
    if (!petFormContainer) {
        return;
    }

    // Torna o formulário visível.
    petFormContainer.hidden = false;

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
}


// Evento do botão responsável por abrir o formulário.
if (addPetButton) {

    addPetButton.addEventListener("click", openPetForm);
}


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

function createPetCard(pet) {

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

    name.textContent = pet.name;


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


        // Exibe uma mensagem quando ainda não existem pets.
        if (registeredPets.length === 0) {

            const emptyMessage = document.createElement("div");

            emptyMessage.className = "empty-state";

            emptyMessage.textContent = "Nenhum pet cadastrado ainda.";

            petsList.appendChild(emptyMessage);

        } else {

            // Cria e adiciona um cartão para cada pet cadastrado.
            registeredPets.forEach(pet => {

                petsList.appendChild(createPetCard(pet));
            });
        }
    }


    // Atualiza a prévia de pets exibida na página inicial.
    if (homePets) {

        homePets.replaceChildren();


        // Orienta o cliente a cadastrar seu primeiro pet.
        // Exibe o convite para cadastrar o primeiro pet.
        if (registeredPets.length === 0) {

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

            // Cria o botão de cadastro.
            const button = document.createElement("button");

            button.type = "button";
            button.textContent = "Cadastrar pet";

            // Abre a aba Pets e mostra o formulário.
            button.addEventListener("click", () => {

                navigateToSection("pets");

                requestAnimationFrame(() => {
                    openPetForm();
                });

            });

            // Organiza os elementos.
            emptyMessage.append(icon, message, button);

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

            option.textContent = pet.name;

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

    petForm.addEventListener("submit", event => {

        // Impede que o navegador recarregue a página ao enviar.
        event.preventDefault();


        // Coleta os valores preenchidos pelo tutor.
        const formData = new FormData(petForm);


        // Constrói o objeto com os dados do pet.
        // String(...).trim() evita erros quando algum campo
        // opcional não retorna um valor de texto.
        const pet = {
            id: crypto.randomUUID(),
            name: String(formData.get("petName") || "").trim(),
            species: String(formData.get("petSpecies") || ""),
            breed: String(formData.get("petBreed") || "").trim(),
            sex: String(formData.get("petSex") || ""),
            birth: String(formData.get("petBirth") || ""),
            weight: String(formData.get("petWeight") || ""),
            health: String(formData.get("petHealth") || "").trim()
        };


        // Nome e espécie são informações obrigatórias
        // para concluir este cadastro de demonstração.
        if (!pet.name || !pet.species) {

            alert("Preencha o nome e a espécie do pet.");

            return;
        }


        // Guarda o pet somente na lista temporária.
        registeredPets.push(pet);


        // Atualiza todos os locais que exibem os pets.
        renderPets();


        // Fecha e limpa o formulário.
        closePetForm();


        // Informa que o pet foi incluído apenas na visualização
        // de teste, sem afirmar que foi salvo no banco de dados.
        alert(
            "Pet adicionado à visualização de teste! Os dados ainda não foram salvos permanentemente."
        );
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

    alert(
        "Esta funcionalidade ainda precisa ser conectada ao sistema da Dengo. Nenhuma informação foi enviada ou salva."
    );
}


// Percorre os formulários que dependem do backend e adiciona
// o aviso temporário quando o cliente tenta enviá-los.
[
    consultationForm,
    supportForm,
    supportReplyForm,
    personalDataForm
].forEach(form => {

    if (form) {
        form.addEventListener("submit", showBackendNotice);
    }
});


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
   18. SAÍDA DA CONTA

   O botão de sair solicita uma confirmação antes de continuar.

   IMPORTANTE:
   A saída real precisa ser executada pelo backend, que deverá
   encerrar a sessão autenticada do cliente.

   Não basta esconder a página ou redirecionar o navegador:
   a sessão também precisa ser invalidada no servidor.
========================================================= */

const logoutButton = document.getElementById("logoutButton");

const logoutAllButton = document.getElementById("logoutAllButton");

const deleteAccountButton = document.getElementById("deleteAccountButton");


/* Solicita confirmação antes de iniciar o processo de saída. */

function requestLogout() {

    const confirmed = confirm(
        "Deseja realmente sair da sua conta?"
    );

    if (!confirmed) {
        return;
    }


    // A invalidação da sessão ainda não foi implementada.
    // Não redirecionamos o cliente para não sugerir que ele
    // saiu de uma conta que ainda pode estar autenticada.
    alert(
        "A saída da conta será conectada ao sistema de autenticação. Sua sessão ainda não foi encerrada por este botão."
    );
}


// Evento do botão de saída da conta.
if (logoutButton) {

    logoutButton.addEventListener("click", requestLogout);
}


// O botão de encerramento de todas as sessões também depende
// da autenticação. Por enquanto, apresenta o mesmo aviso.
if (logoutAllButton) {

    logoutAllButton.addEventListener("click", () => {

        const confirmed = confirm(
            "Deseja solicitar o encerramento das sessões da sua conta?"
        );

        if (confirmed) {

            alert(
                "O encerramento das sessões será conectado ao sistema de autenticação."
            );
        }
    });
}


/* =========================================================
   19. SOLICITAÇÃO DE EXCLUSÃO DA CONTA

   A exclusão de uma conta precisa ser tratada com cuidado.

   Antes de executar essa operação, o sistema deverá:
   - Confirmar a identidade do cliente.
   - Explicar quais dados poderão ser excluídos.
   - Informar quais registros precisam ser mantidos
     por obrigações legais.
   - Tratar a assinatura Premium, se estiver ativa.
   - Informar o que acontecerá com os pontos acumulados.

   Nesta etapa, o botão apenas apresenta um aviso.
========================================================= */

if (deleteAccountButton) {

    deleteAccountButton.addEventListener("click", () => {

        const confirmed = confirm(
            "Deseja iniciar uma solicitação de exclusão da sua conta?"
        );


        if (confirmed) {

            alert(
                "A solicitação de exclusão ainda não foi enviada. Essa função será conectada ao sistema de segurança da conta."
            );
        }
    });
}


/* =========================================================
   20. PREFERÊNCIAS DE NOTIFICAÇÃO

   O cliente poderá escolher como deseja receber notificações
   de divulgação e ofertas.

   As comunicações importantes sobre compras, pagamentos e
   agendamentos deverão ser tratadas separadamente das
   mensagens promocionais.

   O botão abaixo ainda não salva as preferências no servidor.
========================================================= */

const saveNotificationPreferences = document.getElementById(
    "saveNotificationPreferences"
);


if (saveNotificationPreferences) {

    saveNotificationPreferences.addEventListener("click", () => {

        alert(
            "As preferências de notificação ainda não foram salvas. Essa função será conectada ao backend."
        );
    });
}


/* =========================================================
   21. MARCAR NOTIFICAÇÕES COMO LIDAS

   O botão permite solicitar que todas as notificações sejam
   marcadas como lidas.

   Quando o backend estiver integrado, será necessário
   atualizar o histórico do cliente e também a quantidade
   de notificações não lidas exibida no cabeçalho.
========================================================= */

const markAllNotificationsRead = document.getElementById(
    "markAllNotificationsRead"
);


if (markAllNotificationsRead) {

    markAllNotificationsRead.addEventListener("click", () => {

        alert(
            "O histórico de notificações ainda não está conectado ao sistema da Dengo."
        );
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
    renderPets();


    // Define a página inicial como a primeira seção exibida.
    navigateToSection("inicio");
});


/* ========================================
   VETERINÁRIOS PARCEIROS DO CLUBE DENGO
   Perfis fictícios para demonstração
======================================== */

// Lista demonstrativa dos três veterinários parceiros.
const veterinariosClube = [
    {
        id: "marina",
        nome: "Dra. Marina Alves",
        iniciais: "MA",
        especialidade: "Clínica geral e preventiva",
        apresentacao: "Atendimento acolhedor para acompanhar a saúde do seu pet, orientar cuidados preventivos e esclarecer dúvidas sobre bem-estar.",
        valor: 120,
        experiencia: "Atendimento clínico e cuidados preventivos"
    },
    {
        id: "rafael",
        nome: "Dr. Rafael Martins",
        iniciais: "RM",
        especialidade: "Dermatologia veterinária",
        apresentacao: "Atuação voltada à avaliação de questões relacionadas à pele, pelos, coceiras e cuidados dermatológicos dos pets.",
        valor: 150,
        experiencia: "Cuidados com a pele e saúde dermatológica"
    },
    {
        id: "camila",
        nome: "Dra. Camila Rocha",
        iniciais: "CR",
        especialidade: "Nutrição e bem-estar animal",
        apresentacao: "Orientações sobre alimentação, rotina nutricional e hábitos que contribuem para a qualidade de vida dos animais.",
        valor: 130,
        experiencia: "Orientação nutricional e bem-estar animal"
    }
];


/* ========================================
   EXIBIÇÃO DOS VETERINÁRIOS
======================================== */

const veterinariansList = document.getElementById("veterinariansList");

const veterinarianProfile = document.getElementById("veterinarianProfile");

const veterinarianProfileContent = document.getElementById(
    "veterinarianProfileContent"
);

const veterinarianReviews = document.getElementById(
    "veterinarianReviews"
);

const consultationBooking = document.getElementById(
    "consultationBooking"
);


// Cria o cartão visual de cada veterinário.
function createVeterinarianCard(veterinario) {

    const card = document.createElement("article");

    card.className = "veterinarian-card";

    const avatar = document.createElement("div");

    avatar.className = "veterinarian-avatar";

    avatar.textContent = veterinario.iniciais;

    const information = document.createElement("div");

    information.className = "veterinarian-information";

    const name = document.createElement("h3");

    name.textContent = veterinario.nome;

    const specialty = document.createElement("p");

    specialty.textContent = veterinario.especialidade;

    const price = document.createElement("p");

    price.className = "veterinarian-price";

    price.textContent = `Consulta demonstrativa: ${veterinario.valor.toLocaleString(
        "pt-BR",
        {
            style: "currency",
            currency: "BRL"
        }
    )}`;

    const button = document.createElement("button");

    button.type = "button";

    button.className = "secondary-button";

    button.textContent = "Conhecer perfil";

    button.addEventListener("click", () => {

        showVeterinarianProfile(veterinario.id);

    });

    information.append(name, specialty, price);

    card.append(avatar, information, button);

    return card;
}


// Coloca os três profissionais na tela.
function renderVeterinarians() {

    if (!veterinariansList) {
        return;
    }

    veterinariansList.replaceChildren();

    veterinariosClube.forEach(veterinario => {

        const card = createVeterinarianCard(veterinario);

        veterinariansList.appendChild(card);

    });
}


/* ========================================
   PERFIL DO VETERINÁRIO
======================================== */

// Exibe os detalhes do profissional selecionado.
function showVeterinarianProfile(veterinarianId) {

    const veterinario = veterinariosClube.find(
        item => item.id === veterinarianId
    );

    if (!veterinario || !veterinarianProfileContent) {
        return;
    }

    // Limpa o perfil anterior.
    veterinarianProfileContent.replaceChildren();

    const title = document.createElement("h2");

    title.textContent = veterinario.nome;

    const specialty = document.createElement("p");

    specialty.textContent = veterinario.especialidade;

    const presentation = document.createElement("p");

    presentation.textContent = veterinario.apresentacao;

    const experience = document.createElement("p");

    experience.textContent = veterinario.experiencia;

    const price = document.createElement("p");

    price.textContent = `Valor demonstrativo da consulta: ${veterinario.valor.toLocaleString(
        "pt-BR",
        {
            style: "currency",
            currency: "BRL"
        }
    )}`;

    const bookingButton = document.createElement("button");

    bookingButton.type = "button";

    bookingButton.className = "primary-button";

    bookingButton.textContent = "Solicitar agendamento";

    bookingButton.addEventListener("click", () => {

        if (consultationBooking) {

            consultationBooking.hidden = false;

            consultationBooking.scrollIntoView({
                behavior: "smooth",
                block: "start"
            });

        }

    });

    veterinarianProfileContent.append(
        title,
        specialty,
        presentation,
        experience,
        price,
        bookingButton
    );

    // Exibe a área do perfil selecionado.
    veterinarianProfile.hidden = false;

    // Esconde a área de agendamento até o cliente solicitar.
    if (consultationBooking) {
        consultationBooking.hidden = true;
    }

    // Informa que os perfis são demonstrativos.
    if (veterinarianReviews) {

        veterinarianReviews.replaceChildren();

        const message = document.createElement("p");

        message.textContent =
            "Os perfis e valores apresentados são demonstrativos. As avaliações serão disponibilizadas quando o sistema estiver integrado.";

        veterinarianReviews.appendChild(message);

    }

    veterinarianProfile.scrollIntoView({
        behavior: "smooth",
        block: "start"
    });
}


/* ========================================
   INICIALIZAÇÃO DOS VETERINÁRIOS
======================================== */

// Aguarda o HTML estar carregado antes de exibir os cartões.
document.addEventListener("DOMContentLoaded", () => {

    renderVeterinarians();

});

// Perfis dos veterinários apresentados na página inicial
const perfisTeleconsulta = {
    MA: {
        nome: "Dra. Marina Alves",
        especialidade: "Clínica geral e medicina preventiva",
        descricao: "Atendimento clínico, avaliação geral da saúde, orientações preventivas e acompanhamento do bem-estar dos pets.",
        experiencia: "8 anos de experiência"
    },

    RM: {
        nome: "Dr. Rafael Martins",
        especialidade: "Dermatologia veterinária",
        descricao: "Atendimento voltado à avaliação de problemas de pele, alergias, coceiras e cuidados dermatológicos.",
        experiencia: "10 anos de experiência"
    },

    CR: {
        nome: "Dra. Camila Rocha",
        especialidade: "Nutrição animal",
        descricao: "Orientações nutricionais, avaliação alimentar e acompanhamento de necessidades nutricionais dos pets.",
        experiencia: "7 anos de experiência"
    }
};

// Seleciona os cards e a área onde o perfil será exibido
const cardsTeleconsulta = document.querySelectorAll(
    ".teleconsulta-profissionais article"
);

const areaPerfilTeleconsulta = document.getElementById(
    "teleconsultaPerfil"
);

// Adiciona o clique em cada veterinário
cardsTeleconsulta.forEach((card) => {
    card.style.cursor = "pointer";

    card.addEventListener("click", () => {
        const iniciais = card.querySelector(".teleconsulta-avatar").textContent.trim();
        const veterinario = perfisTeleconsulta[iniciais];

        if (!veterinario || !areaPerfilTeleconsulta) return;

        areaPerfilTeleconsulta.innerHTML = `
            <div class="teleconsulta-perfil-conteudo">
                <span class="teleconsulta-perfil-etiqueta">Conheça a profissional</span>
                <h3>${veterinario.nome}</h3>
                <strong>${veterinario.especialidade}</strong>
                <p>${veterinario.descricao}</p>
                <span>${veterinario.experiencia}</span>
            </div>
        `;

        areaPerfilTeleconsulta.classList.add("ativo");
    });
});