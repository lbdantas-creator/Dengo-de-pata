// ==========================================================
// DENGO DE PATA — CHECKOUT E MEUS PEDIDOS
//
// Liga a sacola (script.js, via window.DengoLoja) aos
// contratos de pedidos e entregas:
//   POST  /api/pedidos
//   GET   /api/pedidos
//   PATCH /api/pedidos/:id/cancelar
//   POST  /api/entregas/cotar          { cep }
//     -> { atende, frete_centavos, prazo_min, distancia_km,
//          frete: { base_centavos, por_km_centavos,
//                   distancia_km, valor_distancia_centavos },
//          origem } ou { atende: false, mensagem }
//        (fora da área, ou 503 se a cotação estiver
//        indisponível: nos dois casos mostramos a mensagem
//        da API, que orienta conferir pelo WhatsApp)
//   GET   /api/entregas/config         { retirada,
//     whatsapp_loja, frete: { base_centavos,
//     por_km_centavos } }
//
// Frete por quilômetro (regra aprovada): valor base +
// valor por km de rota a partir do Shopping Barra, só
// para Salvador. Os valores vigentes vêm da configuração
// da API; se ela falhar, o texto da opção de entrega fica
// genérico ("calculado pela distância") e quem decide o
// valor é sempre a cotação pelo CEP.
//
// Pagamento é combinado com a loja (Pix após a confirmação
// ou na retirada): nada é cobrado online aqui. Depois do
// sucesso, o cliente pode enviar o resumo do próprio pedido
// para o WhatsApp da loja com um clique — nunca automático.
// ==========================================================

(function () {
    'use strict';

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

    // Número atual do WhatsApp da loja. Começa na constante do
    // script.js e é substituído se a configuração da API
    // devolver whatsapp_loja válido.
    let whatsappLojaAtual =
        typeof WHATSAPP_LOJA === 'string' ? WHATSAPP_LOJA : '5574981119595';

    let clienteAtual = null;
    // verificando | cliente | deslogado | equipe | erro
    let estadoIdentificacao = 'verificando';
    let configEntregas = null;
    let cotacaoAtual = null; // { cep, frete_centavos, distancia_km, prazo_min, frete, origem }
    let retornoAposLogin = null; // 'checkout' ou 'meus-pedidos'
    let enviandoPedido = false;
    /* Idempotência do pedido: uma chave por tentativa de
       compra. Clique duplo já é barrado por enviandoPedido;
       se a rede falhar depois de o servidor criar o pedido,
       o retry com os mesmos dados reusa a MESMA chave e o
       backend devolve o pedido existente em vez de criar
       outro. Mudou qualquer dado do pedido, a chave muda;
       pedido confirmado limpa a chave para a próxima compra. */
    let chaveIdempotenciaPedido = null;
    let assinaturaPedidoAtual = null;

    function novaChaveIdempotencia() {
        if (window.crypto && typeof window.crypto.randomUUID === 'function') {
            return window.crypto.randomUUID();
        }
        const bytes = new Uint8Array(16);
        window.crypto.getRandomValues(bytes);
        return Array.from(bytes, byte =>
            byte.toString(16).padStart(2, '0')).join('');
    }

    function chaveParaPedido(dados) {
        const assinatura = JSON.stringify(dados);
        if (!chaveIdempotenciaPedido ||
            assinatura !== assinaturaPedidoAtual) {
            chaveIdempotenciaPedido = novaChaveIdempotencia();
            assinaturaPedidoAtual = assinatura;
        }
        return chaveIdempotenciaPedido;
    }

    const fundoCheckout = document.getElementById('fundo-checkout');
    const fundoMeusPedidos = document.getElementById('fundo-meus-pedidos');
    if (!fundoCheckout || !window.DengoLoja) return;

    // ---------- Utilidades ----------

    function criar(tag, classe, texto) {
        const elemento = document.createElement(tag);
        if (classe) elemento.className = classe;
        if (texto !== undefined && texto !== null) elemento.textContent = texto;
        return elemento;
    }

    function formatarCentavos(centavos) {
        return (Number(centavos || 0) / 100).toLocaleString('pt-BR', {
            style: 'currency', currency: 'BRL'
        });
    }

    // Distância com vírgula decimal e 1 casa, ex.: "7,2 km".
    function formatarKm(km) {
        const numero = Number(km);
        if (!Number.isFinite(numero)) return null;
        return numero.toLocaleString('pt-BR', {
            minimumFractionDigits: 1, maximumFractionDigits: 1
        }) + ' km';
    }

    function origemTexto(origem) {
        return !origem || origem === 'Shopping Barra, Salvador'
            ? 'do Shopping Barra' : 'de ' + origem;
    }

    // Composição clara do frete, ex.: "Entrega: R$ 18,80 —
    // R$ 8,00 de base + 7,2 km × R$ 1,50, a partir do
    // Shopping Barra. Prazo estimado de 60 min."
    function textoComposicaoFrete(resultado) {
        const frete = resultado.frete || {};
        const distancia = resultado.distancia_km !== undefined &&
            resultado.distancia_km !== null
            ? resultado.distancia_km : frete.distancia_km;
        const km = formatarKm(distancia);
        let texto = 'Entrega: ' +
            formatarCentavos(resultado.frete_centavos);
        if (frete.base_centavos !== undefined && frete.base_centavos !== null &&
            frete.por_km_centavos !== undefined && frete.por_km_centavos !== null && km) {
            texto += ' — ' + formatarCentavos(frete.base_centavos) +
                ' de base + ' + km + ' × ' +
                formatarCentavos(frete.por_km_centavos) +
                ', a partir ' + origemTexto(resultado.origem);
        } else if (km) {
            texto += ' — calculado pela distância de ' + km +
                ' a partir ' + origemTexto(resultado.origem);
        }
        texto += '.';
        if (resultado.prazo_min) {
            texto += ' Prazo estimado de ' + resultado.prazo_min + ' min.';
        }
        return texto;
    }

    async function chamarApi(caminho, opcoes) {
        const { headers: headersExtras, ...resto } = opcoes || {};
        const resposta = await fetch(API_BASE_URL + caminho, {
            credentials: 'include',
            ...resto,
            headers: {
                'Content-Type': 'application/json',
                ...(headersExtras || {})
            }
        });
        const resultado = await resposta.json().catch(() => null);
        if (!resposta.ok) {
            const falha = new Error(
                (resultado && resultado.mensagem) ||
                'Não foi possível concluir a operação. Tente novamente.');
            falha.status = resposta.status;
            throw falha;
        }
        return resultado || {};
    }

    function mostrarMensagem(id, texto, tipo) {
        const elemento = document.getElementById(id);
        if (!elemento) return;
        elemento.textContent = texto || '';
        elemento.className = 'mensagem-checkout' + (tipo ? ' ' + tipo : '');
        elemento.hidden = !texto;
    }

    const ROTULOS_STATUS_PEDIDO = {
        aguardando_confirmacao: 'Aguardando confirmação da loja',
        confirmado: 'Confirmado',
        preparando: 'Preparando',
        pronto_retirada: 'Pronto para retirada',
        saiu_entrega: 'Saiu para entrega',
        concluido: 'Concluído',
        recusado: 'Recusado pela loja',
        cancelado: 'Cancelado'
    };

    const ROTULOS_PAGAMENTO = {
        pix_apos_confirmacao: 'Pix após a loja confirmar',
        pagar_na_retirada: 'Pagar na retirada'
    };

    function somenteDigitos(valor) {
        return String(valor || '').replace(/\D/g, '');
    }

    function formatarCep(valor) {
        const digitos = somenteDigitos(valor).slice(0, 8);
        return digitos.length > 5
            ? digitos.slice(0, 5) + '-' + digitos.slice(5)
            : digitos;
    }

    function enderecoTexto(endereco) {
        if (!endereco) return '';
        if (typeof endereco === 'string') return endereco;
        const linha = [
            [endereco.rua, endereco.numero].filter(Boolean).join(', '),
            endereco.complemento,
            endereco.bairro,
            endereco.cidade,
            endereco.cep ? 'CEP ' + formatarCep(endereco.cep) : null
        ].filter(Boolean);
        return linha.join(' · ');
    }

    // ---------- WhatsApp da loja ----------

    function atualizarWhatsappLoja(numero) {
        const digitos = somenteDigitos(numero);
        if (digitos.length < 10 || digitos.length > 15) return;
        whatsappLojaAtual = digitos;
        document.querySelectorAll('[data-whatsapp-loja]').forEach(link => {
            link.href = 'https://wa.me/' + whatsappLojaAtual +
                '?text=' + encodeURIComponent('Olá! Quero conhecer a Dengo de Pata.');
        });
    }

    function linkWhatsappPedido(pedido, itens, cliente) {
        const linhas = [
            '*Dengo de Pata — novo pedido*',
            '',
            '*Pedido:* #' + pedido.id,
            '*Cliente:* ' + (cliente.full_name || cliente.nome || cliente.email || ''),
            '',
            '*Itens:*'
        ];
        itens.forEach(item => {
            const nome = item.nome || (item.produto && item.produto.nome) || 'Produto';
            const detalhe = [item.marca, item.tamanho_volume].filter(Boolean).join(' · ');
            linhas.push(
                '• ' + item.quantidade + 'x ' + nome +
                (detalhe ? ' (' + detalhe + ')' : ''));
        });
        linhas.push('');
        if (pedido.recebimento === 'entrega') {
            linhas.push('*Recebimento:* Entrega');
            const endereco = enderecoTexto(pedido.endereco);
            if (endereco) linhas.push('*Endereço:* ' + endereco);
            if (pedido.frete_centavos !== undefined && pedido.frete_centavos !== null) {
                const kmPedido = formatarKm(pedido.distancia_entrega_km);
                linhas.push('*Frete:* ' + formatarCentavos(pedido.frete_centavos) +
                    (kmPedido
                        ? ' (' + kmPedido + ' a partir do Shopping Barra)' : ''));
            }
        } else {
            linhas.push('*Recebimento:* Retirada na loja');
        }
        linhas.push('*Pagamento:* ' +
            (ROTULOS_PAGAMENTO[pedido.pagamento] || pedido.pagamento || 'A combinar'));
        if (pedido.total_centavos !== undefined && pedido.total_centavos !== null) {
            linhas.push('*Total:* ' + formatarCentavos(pedido.total_centavos));
        }
        if (pedido.observacoes) linhas.push('*Observações:* ' + pedido.observacoes);
        linhas.push('', 'Acabei de fazer esse pedido no site. Podem confirmar, por favor?');
        return 'https://wa.me/' + whatsappLojaAtual +
            '?text=' + encodeURIComponent(linhas.join('\n'));
    }

    // ---------- Configuração de entregas ----------

    async function carregarConfigEntregas() {
        try {
            configEntregas = await chamarApi('/api/entregas/config', { method: 'GET' });
            if (configEntregas.whatsapp_loja) {
                atualizarWhatsappLoja(configEntregas.whatsapp_loja);
            }
            aplicarConfigRetirada();
            aplicarConfigEntrega();
        } catch (erro) {
            // Sem configuração, o checkout mantém retirada como
            // opção, o texto da entrega fica genérico e a
            // cotação pelo CEP decide o valor.
            configEntregas = null;
            aplicarConfigEntrega();
        }
        return configEntregas;
    }

    function aplicarConfigRetirada() {
        const retirada = configEntregas && configEntregas.retirada;
        const radioRetirada = document.querySelector(
            'input[name="recebimento"][value="retirada"]');
        const info = document.getElementById('checkout-retirada-info');
        if (!radioRetirada || !info) return;

        if (retirada && retirada.ativa === false) {
            radioRetirada.disabled = true;
            info.textContent = 'Retirada indisponível no momento.';
            if (radioRetirada.checked) {
                const radioEntrega = document.querySelector(
                    'input[name="recebimento"][value="entrega"]');
                if (radioEntrega) radioEntrega.checked = true;
                atualizarRecebimento();
            }
        } else {
            radioRetirada.disabled = false;
            info.textContent = (retirada && retirada.orientacao) ||
                'Grátis, após a confirmação da loja.';
        }
    }

    // Texto da opção de entrega com a regra base + por km.
    // Valores vigentes vêm de GET /api/entregas/config; sem
    // eles, texto genérico, sem prometer valor fixo.
    function aplicarConfigEntrega() {
        const info = document.getElementById('checkout-entrega-info');
        if (!info) return;
        const frete = configEntregas && configEntregas.frete;
        if (frete && frete.base_centavos !== undefined &&
            frete.base_centavos !== null &&
            frete.por_km_centavos !== undefined &&
            frete.por_km_centavos !== null) {
            info.textContent = 'Somente em Salvador: ' +
                formatarCentavos(frete.base_centavos) + ' de base + ' +
                formatarCentavos(frete.por_km_centavos) +
                ' por km a partir do Shopping Barra, calculado pelo CEP.';
        } else {
            info.textContent = 'Somente em Salvador: frete calculado ' +
                'pela distância a partir do Shopping Barra, pelo CEP.';
        }
    }

    // ---------- Identificação ----------

    /* "Enviar pedido" só habilita com conta de cliente
       identificada (e sacola com itens): deslogado, conta da
       equipe ou verificação em andamento deixam o botão
       desabilitado, com o motivo escrito nele e na tela. */
    function atualizarBotaoEnviarPedido() {
        const botao = document.getElementById('enviar-pedido');
        if (!botao) return;
        const itens = window.DengoLoja.obterCarrinho();
        const podeEnviar = Boolean(clienteAtual) &&
            estadoIdentificacao === 'cliente' &&
            itens.length > 0 && !enviandoPedido;
        botao.disabled = !podeEnviar;
        botao.textContent = enviandoPedido
            ? 'Enviando pedido…'
            : estadoIdentificacao === 'verificando'
                ? 'Verificando sua conta…'
                : clienteAtual
                    ? 'Enviar pedido'
                    : 'Entre para enviar o pedido';
        botao.title = podeEnviar ? '' : clienteAtual
            ? 'Sua sacola está vazia.'
            : 'Entre na sua conta de cliente para enviar o pedido.';
        botao.setAttribute('aria-disabled', String(!podeEnviar));
    }

    async function carregarIdentificacao() {
        const caixa = document.getElementById('checkout-identificacao');
        const botaoEntrar = document.getElementById('checkout-entrar');
        caixa.replaceChildren(criar('p', null, 'Verificando sua conta…'));
        botaoEntrar.hidden = true;
        clienteAtual = null;
        estadoIdentificacao = 'verificando';
        atualizarBotaoEnviarPedido();

        try {
            const resultado = await chamarApi('/api/auth/me', { method: 'GET' });
            const cliente = resultado.cliente || {};
            const papel = cliente.role || 'cliente';
            if (papel !== 'cliente') {
                estadoIdentificacao = 'equipe';
                caixa.replaceChildren(criar('p', null,
                    'Você está numa conta de ' +
                    (papel === 'veterinario' ? 'veterinário' : 'equipe') +
                    ' (' + papel + '). ' +
                    'Para comprar, entre com uma conta de cliente.'));
                botaoEntrar.textContent = 'Entrar com conta de cliente';
                botaoEntrar.hidden = false;
                mostrarMensagem('mensagem-checkout',
                    'Para enviar o pedido, entre com uma conta de ' +
                    'cliente. Sua sacola fica guardada aqui.', 'erro');
                atualizarBotaoEnviarPedido();
                return null;
            }
            clienteAtual = cliente;
            estadoIdentificacao = 'cliente';
            mostrarMensagem('mensagem-checkout', '');
            const nome = criar('p');
            nome.append(
                criar('strong', null, cliente.full_name || cliente.nome || 'Cliente'),
                document.createTextNode(
                    ' · ' + [cliente.email, cliente.whatsapp].filter(Boolean).join(' · '))
            );
            caixa.replaceChildren(nome);
            atualizarBotaoEnviarPedido();
            return cliente;
        } catch (erro) {
            estadoIdentificacao = erro.status === 401
                ? 'deslogado' : 'erro';
            caixa.replaceChildren(criar('p', null,
                erro.status === 401
                    ? 'Entre na sua conta ou crie uma para finalizar o pedido. Sua sacola fica guardada aqui.'
                    : 'Não foi possível verificar sua conta agora: ' + erro.message));
            botaoEntrar.textContent = 'Entrar ou criar conta';
            botaoEntrar.hidden = false;
            mostrarMensagem('mensagem-checkout',
                erro.status === 401
                    ? 'Entre na sua conta de cliente para enviar o ' +
                      'pedido. Sua sacola fica guardada aqui.'
                    : 'Não foi possível verificar sua conta agora. ' +
                      'Entre novamente para enviar o pedido.',
                'erro');
            atualizarBotaoEnviarPedido();
            return null;
        }
    }

    function pedirLogin(retorno) {
        retornoAposLogin = retorno;
        fecharCheckout();
        fecharMeusPedidos();
        document.dispatchEvent(new CustomEvent('dengo:abrir-login-checkout'));
    }

    document.addEventListener('dengo:login-concluido', async () => {
        const retorno = retornoAposLogin;
        retornoAposLogin = null;
        if (retorno === 'meus-pedidos') {
            await abrirMeusPedidos();
        } else {
            await abrirCheckout();
        }
    });

    document.getElementById('checkout-entrar')
        .addEventListener('click', () => pedirLogin('checkout'));

    // ---------- Resumo e recebimento ----------

    function recebimentoSelecionado() {
        const marcado = document.querySelector('input[name="recebimento"]:checked');
        return marcado ? marcado.value : 'retirada';
    }

    function pagamentoSelecionado() {
        const marcado = document.querySelector('input[name="pagamento"]:checked');
        return marcado ? marcado.value : 'pix_apos_confirmacao';
    }

    function freteAtualCentavos() {
        if (recebimentoSelecionado() === 'retirada') return 0;
        return cotacaoAtual ? Number(cotacaoAtual.frete_centavos || 0) : null;
    }

    function atualizarResumoCheckout() {
        const itens = window.DengoLoja.obterCarrinho();
        const caixa = document.getElementById('itens-resumo-checkout');
        caixa.replaceChildren();

        if (!itens.length) {
            caixa.appendChild(criar('p', null, 'Sua sacola está vazia.'));
        }
        itens.forEach(item => {
            const linha = criar('div', 'linha-resumo-checkout');
            const detalhe = [item.marca, item.tamanho_volume].filter(Boolean).join(' · ');
            linha.append(
                criar('span', null,
                    item.quantidade + 'x ' + item.nome + (detalhe ? ' (' + detalhe + ')' : '')),
                document.createTextNode(' '),
                criar('strong', null,
                    formatarCentavos(item.preco_centavos * item.quantidade))
            );
            caixa.appendChild(linha);
        });

        const subtotal = window.DengoLoja.subtotalCentavos();
        const frete = freteAtualCentavos();
        document.getElementById('subtotal-checkout').textContent = formatarCentavos(subtotal);
        document.getElementById('frete-checkout').textContent =
            frete === null ? 'Calcular pelo CEP' : (frete === 0 ? 'Grátis' : formatarCentavos(frete));
        const linhaDistancia = document.getElementById('linha-distancia-checkout');
        if (linhaDistancia) {
            const kmResumo = recebimentoSelecionado() === 'entrega' && cotacaoAtual
                ? formatarKm(cotacaoAtual.distancia_km) : null;
            linhaDistancia.hidden = !kmResumo;
            if (kmResumo) {
                document.getElementById('distancia-checkout').textContent =
                    kmResumo + ' do Shopping Barra';
            }
        }
        document.getElementById('total-checkout').textContent =
            frete === null ? formatarCentavos(subtotal) + ' + frete' : formatarCentavos(subtotal + frete);
        atualizarBotaoEnviarPedido();
    }

    function atualizarRecebimento() {
        const entrega = recebimentoSelecionado() === 'entrega';
        document.getElementById('campos-entrega').hidden = !entrega;

        // Pagar na retirada só faz sentido retirando.
        const radioPagarRetirada = document.querySelector(
            'input[name="pagamento"][value="pagar_na_retirada"]');
        if (radioPagarRetirada) {
            radioPagarRetirada.disabled = entrega;
            if (entrega && radioPagarRetirada.checked) {
                document.querySelector(
                    'input[name="pagamento"][value="pix_apos_confirmacao"]').checked = true;
            }
        }
        atualizarResumoCheckout();
    }

    document.querySelectorAll('input[name="recebimento"]').forEach(radio => {
        radio.addEventListener('change', atualizarRecebimento);
    });

    const campoCep = document.getElementById('checkout-cep');
    campoCep.addEventListener('input', () => {
        campoCep.value = formatarCep(campoCep.value);
        if (cotacaoAtual && somenteDigitos(campoCep.value) !== cotacaoAtual.cep) {
            cotacaoAtual = null;
            document.getElementById('resultado-frete').textContent =
                'CEP alterado: calcule o frete novamente.';
            atualizarResumoCheckout();
        }
    });

    document.getElementById('cotar-entrega').addEventListener('click', async () => {
        const cep = somenteDigitos(campoCep.value);
        const resultadoFrete = document.getElementById('resultado-frete');
        if (cep.length !== 8) {
            resultadoFrete.textContent = 'Informe um CEP válido com 8 dígitos.';
            campoCep.focus();
            return;
        }
        resultadoFrete.textContent = 'Calculando frete…';
        try {
            const resultado = await chamarApi('/api/entregas/cotar', {
                method: 'POST',
                body: JSON.stringify({ cep })
            });
            if (!resultado.atende) {
                // Fora da área: mensagem da API, como veio.
                cotacaoAtual = null;
                resultadoFrete.textContent = resultado.mensagem ||
                    'Ainda não entregamos nesse CEP. Você pode retirar na loja.';
            } else {
                cotacaoAtual = {
                    cep,
                    frete_centavos: Number(resultado.frete_centavos || 0),
                    distancia_km: resultado.distancia_km !== undefined &&
                        resultado.distancia_km !== null
                        ? Number(resultado.distancia_km)
                        : (resultado.frete &&
                            resultado.frete.distancia_km !== undefined &&
                            resultado.frete.distancia_km !== null
                            ? Number(resultado.frete.distancia_km) : null),
                    prazo_min: resultado.prazo_min || null,
                    frete: resultado.frete || null,
                    origem: resultado.origem || null
                };
                resultadoFrete.textContent = textoComposicaoFrete(resultado);
            }
        } catch (erro) {
            // Inclui o 503 de cotação indisponível: a mensagem
            // da API orienta conferir o frete pelo WhatsApp.
            cotacaoAtual = null;
            resultadoFrete.textContent = erro.message;
        }
        atualizarResumoCheckout();
    });

    // ---------- Abrir/fechar checkout ----------

    async function abrirCheckout() {
        if (!window.DengoLoja.obterCarrinho().length) return;
        window.DengoLoja.fecharSacola();
        window.DengoLoja.fecharConfirmacao();
        document.getElementById('sucesso-pedido').hidden = true;
        document.getElementById('formulario-checkout').hidden = false;
        mostrarMensagem('mensagem-checkout', '');
        fundoCheckout.classList.add('aberto');
        fundoCheckout.setAttribute('aria-hidden', 'false');
        document.body.style.overflow = 'hidden';
        atualizarRecebimento();
        document.getElementById('fechar-checkout').focus();
        await Promise.all([carregarIdentificacao(), carregarConfigEntregas()]);
        atualizarRecebimento();
    }

    function fecharCheckout() {
        fundoCheckout.classList.remove('aberto');
        fundoCheckout.setAttribute('aria-hidden', 'true');
        if (!fundoMeusPedidos.classList.contains('aberto')) {
            document.body.style.overflow = '';
        }
    }

    document.getElementById('botao-finalizar-pedido')
        .addEventListener('click', abrirCheckout);
    document.getElementById('fechar-checkout')
        .addEventListener('click', fecharCheckout);
    fundoCheckout.addEventListener('click', evento => {
        if (evento.target === fundoCheckout) fecharCheckout();
    });
    document.getElementById('sucesso-continuar')
        .addEventListener('click', fecharCheckout);
    document.getElementById('sucesso-meus-pedidos')
        .addEventListener('click', async () => {
            fecharCheckout();
            await abrirMeusPedidos();
        });

    // ---------- Enviar pedido ----------

    document.getElementById('formulario-checkout')
        .addEventListener('submit', async evento => {
            evento.preventDefault();
            if (enviandoPedido) return;
            mostrarMensagem('mensagem-checkout', '');

            const itens = window.DengoLoja.obterCarrinho();
            if (!itens.length) {
                mostrarMensagem('mensagem-checkout', 'Sua sacola está vazia.', 'erro');
                return;
            }
            if (!clienteAtual) {
                mostrarMensagem('mensagem-checkout',
                    'Entre na sua conta de cliente para enviar o pedido.', 'erro');
                document.getElementById('checkout-entrar').hidden = false;
                document.getElementById('checkout-entrar').focus();
                return;
            }

            const recebimento = recebimentoSelecionado();
            const dados = {
                itens: itens.map(item => ({
                    produto_id: item.produto_id,
                    quantidade: item.quantidade
                })),
                recebimento,
                pagamento: pagamentoSelecionado(),
                observacoes: document.getElementById('checkout-observacoes').value.trim() || null
            };

            if (recebimento === 'entrega') {
                const cep = somenteDigitos(campoCep.value);
                if (cep.length !== 8) {
                    mostrarMensagem('mensagem-checkout', 'Informe um CEP válido com 8 dígitos.', 'erro');
                    campoCep.focus();
                    return;
                }
                if (!cotacaoAtual || cotacaoAtual.cep !== cep) {
                    mostrarMensagem('mensagem-checkout',
                        'Calcule o frete desse CEP antes de enviar o pedido.', 'erro');
                    document.getElementById('cotar-entrega').focus();
                    return;
                }
                dados.endereco = {
                    cep,
                    rua: document.getElementById('checkout-rua').value.trim(),
                    numero: document.getElementById('checkout-numero').value.trim(),
                    complemento: document.getElementById('checkout-complemento').value.trim() || null,
                    bairro: document.getElementById('checkout-bairro').value.trim(),
                    cidade: document.getElementById('checkout-cidade').value.trim()
                };
                if (!dados.endereco.rua || !dados.endereco.numero ||
                    !dados.endereco.bairro || !dados.endereco.cidade) {
                    mostrarMensagem('mensagem-checkout',
                        'Preencha rua, número, bairro e cidade para a entrega.', 'erro');
                    return;
                }
            }

            enviandoPedido = true;
            atualizarResumoCheckout();
            try {
                const chaveIdempotencia = chaveParaPedido(dados);
                const resultado = await chamarApi('/api/pedidos', {
                    method: 'POST',
                    headers: {
                        'Idempotency-Key': chaveIdempotencia
                    },
                    body: JSON.stringify(dados)
                });
                const pedido = resultado.pedido || resultado;
                const itensPedido = (pedido.itens && pedido.itens.length)
                    ? pedido.itens : itens;
                const pedidoCompleto = {
                    ...pedido,
                    recebimento: pedido.recebimento || dados.recebimento,
                    endereco: pedido.endereco || dados.endereco || null,
                    pagamento: pedido.pagamento || dados.pagamento,
                    observacoes: pedido.observacoes || dados.observacoes
                };

                // Só limpa a sacola depois do sucesso confirmado.
                window.DengoLoja.limparCarrinho();
                cotacaoAtual = null;
                // Próxima compra é outra tentativa: chave nova.
                chaveIdempotenciaPedido = null;
                assinaturaPedidoAtual = null;

                document.getElementById('formulario-checkout').hidden = true;
                const sucesso = document.getElementById('sucesso-pedido');
                sucesso.hidden = false;
                const kmSucesso = formatarKm(pedido.distancia_entrega_km);
                document.getElementById('sucesso-pedido-detalhe').textContent =
                    'Pedido #' + pedido.id + ' criado e aguardando confirmação da loja' +
                    (pedido.total_centavos !== undefined && pedido.total_centavos !== null
                        ? ', total de ' + formatarCentavos(pedido.total_centavos) : '') +
                    (pedidoCompleto.recebimento === 'entrega' &&
                        pedido.frete_centavos !== undefined &&
                        pedido.frete_centavos !== null
                        ? ' (frete de ' + formatarCentavos(pedido.frete_centavos) +
                            (kmSucesso ? ', ' + kmSucesso + ' do Shopping Barra' : '') + ')'
                        : '') +
                    '. A loja confirma a disponibilidade e combina o pagamento com você.';
                document.getElementById('enviar-pedido-whatsapp').href =
                    linkWhatsappPedido(pedidoCompleto, itensPedido, clienteAtual);
                sucesso.scrollIntoView({ behavior: 'smooth', block: 'start' });
            } catch (erro) {
                // Erro não perde a sacola nem o que foi preenchido.
                mostrarMensagem('mensagem-checkout', erro.message, 'erro');
                if (erro.status === 401) {
                    clienteAtual = null;
                    estadoIdentificacao = 'deslogado';
                    atualizarBotaoEnviarPedido();
                    await carregarIdentificacao();
                }
            } finally {
                enviandoPedido = false;
                atualizarResumoCheckout();
            }
        });

    // ---------- Meus pedidos ----------

    function montarCartaoMeuPedido(pedido) {
        const cartao = criar('article', 'cartao-meu-pedido');
        const cabecalho = criar('div', 'cabecalho-meu-pedido');
        cabecalho.append(
            criar('h3', null, 'Pedido #' + pedido.id),
            document.createTextNode(' '),
            criar('span', 'selo-status-pedido',
                ROTULOS_STATUS_PEDIDO[pedido.status] || pedido.status || '')
        );
        cartao.appendChild(cabecalho);

        if (pedido.created_at || pedido.criado_em) {
            const data = new Date(pedido.created_at || pedido.criado_em);
            if (!Number.isNaN(data.getTime())) {
                cartao.appendChild(criar('p', null,
                    data.toLocaleString('pt-BR', {
                        day: '2-digit', month: '2-digit', year: 'numeric',
                        hour: '2-digit', minute: '2-digit'
                    })));
            }
        }

        const listaItens = criar('ul', 'itens-meu-pedido');
        (pedido.itens || []).forEach(item => {
            const nome = item.nome || (item.produto && item.produto.nome) || 'Produto';
            const detalhe = [item.marca, item.tamanho_volume].filter(Boolean).join(' · ');
            const subtotal = item.subtotal_centavos !== undefined
                ? item.subtotal_centavos
                : (item.preco_centavos !== undefined
                    ? item.preco_centavos * item.quantidade : null);
            listaItens.appendChild(criar('li', null,
                item.quantidade + 'x ' + nome + (detalhe ? ' (' + detalhe + ')' : '') +
                (subtotal === null || subtotal === undefined
                    ? '' : ' — ' + formatarCentavos(subtotal))));
        });
        if (listaItens.children.length) cartao.appendChild(listaItens);

        cartao.appendChild(criar('p', null,
            pedido.recebimento === 'entrega'
                ? 'Entrega' + (enderecoTexto(pedido.endereco)
                    ? ' · ' + enderecoTexto(pedido.endereco) : '')
                : 'Retirada na loja'));
        cartao.appendChild(criar('p', null,
            'Pagamento: ' + (ROTULOS_PAGAMENTO[pedido.pagamento] || pedido.pagamento || 'A combinar')));
        if (pedido.recebimento === 'entrega' &&
            pedido.frete_centavos !== undefined && pedido.frete_centavos !== null) {
            const kmMeuPedido = formatarKm(pedido.distancia_entrega_km);
            cartao.appendChild(criar('p', null,
                'Frete: ' + (pedido.frete_centavos === 0
                    ? 'grátis' : formatarCentavos(pedido.frete_centavos)) +
                (kmMeuPedido
                    ? ' · ' + kmMeuPedido + ' a partir do Shopping Barra' : '')));
        }
        if (pedido.total_centavos !== undefined && pedido.total_centavos !== null) {
            const total = criar('p');
            total.append(criar('strong', null,
                'Total: ' + formatarCentavos(pedido.total_centavos)));
            cartao.appendChild(total);
        }

        if (pedido.status === 'aguardando_confirmacao') {
            const botao = criar('button', 'botao-secundario-checkout', 'Cancelar pedido');
            botao.type = 'button';
            botao.addEventListener('click', async () => {
                if (!window.confirm('Cancelar o pedido #' + pedido.id + '?')) return;
                botao.disabled = true;
                try {
                    await chamarApi('/api/pedidos/' + encodeURIComponent(pedido.id) + '/cancelar', {
                        method: 'PATCH',
                        body: JSON.stringify({})
                    });
                    mostrarMensagem('mensagem-meus-pedidos', 'Pedido cancelado.', 'sucesso');
                    await carregarMeusPedidos();
                } catch (erro) {
                    mostrarMensagem('mensagem-meus-pedidos', erro.message, 'erro');
                    botao.disabled = false;
                }
            });
            cartao.appendChild(botao);
        }
        return cartao;
    }

    async function carregarMeusPedidos() {
        const lista = document.getElementById('lista-meus-pedidos');
        lista.replaceChildren(criar('p', null, 'Carregando seus pedidos…'));
        try {
            const resultado = await chamarApi('/api/pedidos', { method: 'GET' });
            const pedidos = resultado.pedidos || [];
            if (!pedidos.length) {
                lista.replaceChildren(criar('p', null,
                    'Você ainda não fez nenhum pedido na lojinha.'));
                return;
            }
            lista.replaceChildren(...pedidos.map(montarCartaoMeuPedido));
        } catch (erro) {
            lista.replaceChildren();
            lista.appendChild(criar('p', null,
                erro.status === 401
                    ? 'Entre na sua conta de cliente para ver seus pedidos.'
                    : 'Não foi possível carregar seus pedidos: ' + erro.message));
            if (erro.status === 401) {
                const botao = criar('button', 'botao-secundario-checkout', 'Entrar ou criar conta');
                botao.type = 'button';
                botao.addEventListener('click', () => pedirLogin('meus-pedidos'));
                lista.appendChild(botao);
            }
        }
    }

    async function abrirMeusPedidos() {
        window.DengoLoja.fecharSacola();
        mostrarMensagem('mensagem-meus-pedidos', '');
        fundoMeusPedidos.classList.add('aberto');
        fundoMeusPedidos.setAttribute('aria-hidden', 'false');
        document.body.style.overflow = 'hidden';
        document.getElementById('fechar-meus-pedidos').focus();
        await carregarMeusPedidos();
    }

    function fecharMeusPedidos() {
        fundoMeusPedidos.classList.remove('aberto');
        fundoMeusPedidos.setAttribute('aria-hidden', 'true');
        if (!fundoCheckout.classList.contains('aberto')) {
            document.body.style.overflow = '';
        }
    }

    document.getElementById('abrir-meus-pedidos')
        .addEventListener('click', abrirMeusPedidos);
    document.getElementById('fechar-meus-pedidos')
        .addEventListener('click', fecharMeusPedidos);
    fundoMeusPedidos.addEventListener('click', evento => {
        if (evento.target === fundoMeusPedidos) fecharMeusPedidos();
    });

    document.addEventListener('keydown', evento => {
        if (evento.key !== 'Escape') return;
        if (fundoMeusPedidos.classList.contains('aberto')) fecharMeusPedidos();
        else if (fundoCheckout.classList.contains('aberto')) fecharCheckout();
    });

    // Configuração inicial: botão de enviar já nasce
    // desabilitado até a conta de cliente ser identificada.
    atualizarBotaoEnviarPedido();
    carregarConfigEntregas();
})();
