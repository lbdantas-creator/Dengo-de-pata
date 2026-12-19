// ==========================================================
// DENGO DE PATA — IDENTIDADE DA LOJA (NOME, WHATSAPP, LOGO)
//
// Fonte única para todas as páginas: GET /api/loja/identidade
// devolve { nome, whatsapp, logo_url } (editado pela
// proprietária em Configurações da Central). Enquanto a API
// não responde — ou se ela falhar/ vier vazia — vale o padrão
// atual da loja (Dengo de Pata, (74) 98111-9595 e a logo do
// site), então nenhum link quebra nem o clique atrasa: os
// hrefs já nascem com o número padrão e são atualizados
// quando a identidade carrega.
//
// Como as páginas marcam o que deve acompanhar a identidade:
//   [data-loja-nome]            texto vira o nome da loja
//   [data-loja-nome-minusculo]  nome em minúsculas (logo)
//   [data-loja-logo]            <img> troca para logo_url
//   [data-whatsapp-loja]        <a> wa.me troca o número
//                               (mantém o texto da mensagem,
//                               trocando o nome da loja nele)
//   [data-whatsapp-loja-numero] texto vira o número formatado
// O título da página troca "Dengo de Pata" pelo nome atual.
//
// Não confundir com o número da API oficial de lembretes
// (WhatsApp Business): aqui é só o WhatsApp público da loja,
// o mesmo dos botões "conversar com a loja".
// ==========================================================

(function () {
    'use strict';

    // Mesma origem em produção (proxy /api do vercel.json);
    // no GitHub Pages, sem proxy, vai direto ao Render.
    const API_BASE_URL =
        window.location.hostname === 'localhost' ||
        window.location.hostname === '127.0.0.1'
            ? 'http://localhost:3000'
            : window.location.hostname.endsWith('.github.io')
                ? 'https://landing-pet.onrender.com'
                : '';

    const PADRAO = {
        nome: 'Dengo de Pata',
        whatsapp: '5574981119595',
        logo_url: null
    };

    let atual = { ...PADRAO };
    let carregadaDaApi = false;
    const ouvintes = [];

    function somenteDigitos(valor) {
        return String(valor || '').replace(/\D/g, '');
    }

    // Número brasileiro para exibição: (74) 98111-9595.
    // Sem DDD reconhecível, mostra como veio (só dígitos).
    function formatarWhatsapp(valor) {
        let digitos = somenteDigitos(valor);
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
        return digitos;
    }

    // Logo: só https ou data URL de imagem dentro do limite
    // do backend vira src (mesmo contrato da foto do serviço).
    function logoValida(valor) {
        if (typeof valor !== 'string') return null;
        const limpo = valor.trim();
        if (!limpo || limpo.length > 400000) return null;
        if (/[\s<>"'`]/.test(limpo)) return null;
        if (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/
            .test(limpo)) {
            return limpo;
        }
        try {
            const analisada = new URL(limpo);
            return analisada.protocol === 'https:' ? limpo : null;
        } catch (erro) {
            return null;
        }
    }

    function normalizar(dados) {
        const nome = dados && typeof dados.nome === 'string'
            ? dados.nome.trim() : '';
        const digitos = somenteDigitos(dados && dados.whatsapp);
        return {
            nome: nome || PADRAO.nome,
            whatsapp: digitos.length >= 10 && digitos.length <= 15
                ? digitos : PADRAO.whatsapp,
            logo_url: logoValida(dados && dados.logo_url)
        };
    }

    function linkWhatsapp(texto) {
        return 'https://wa.me/' + atual.whatsapp +
            (texto ? '?text=' + encodeURIComponent(texto) : '');
    }

    // Aplica a identidade atual nos elementos marcados.
    // Seguro chamar de novo depois de salvar na Central.
    function aplicar() {
        document.querySelectorAll('[data-loja-nome]').forEach(el => {
            el.textContent = atual.nome;
        });
        document.querySelectorAll('[data-loja-nome-minusculo]')
            .forEach(el => {
                el.textContent =
                    atual.nome.toLocaleLowerCase('pt-BR');
            });
        document.querySelectorAll('[data-loja-logo]').forEach(img => {
            // Guarda a logo original do site como reserva:
            // sem logo_url, volta para ela.
            if (!img.dataset.logoOriginal) {
                img.dataset.logoOriginal = img.getAttribute('src') || '';
            }
            img.src = atual.logo_url || img.dataset.logoOriginal;
            img.alt = 'Logo ' + atual.nome;
        });
        document.querySelectorAll('[data-whatsapp-loja]')
            .forEach(link => {
                // Mantém a mensagem já montada no href,
                // trocando o nome padrão pelo nome atual.
                let texto = '';
                try {
                    texto = new URL(link.href)
                        .searchParams.get('text') || '';
                } catch (erro) {
                    texto = '';
                }
                if (texto && atual.nome !== PADRAO.nome) {
                    texto = texto.split(PADRAO.nome).join(atual.nome);
                }
                link.href = linkWhatsapp(texto);
            });
        document.querySelectorAll('[data-whatsapp-loja-numero]')
            .forEach(el => {
                const prefixo = el.dataset.whatsappLojaNumero || '';
                el.textContent = prefixo +
                    formatarWhatsapp(atual.whatsapp);
            });
        if (document.title.includes(PADRAO.nome) &&
            atual.nome !== PADRAO.nome) {
            document.title =
                document.title.split(PADRAO.nome).join(atual.nome);
        }
    }

    function definir(dados, daApi) {
        atual = normalizar(dados);
        if (daApi) carregadaDaApi = true;
        aplicar();
        ouvintes.slice().forEach(fn => {
            try { fn({ ...atual }); } catch (erro) { /* ouvinte */ }
        });
        return { ...atual };
    }

    async function carregar() {
        try {
            const resposta = await fetch(
                API_BASE_URL + '/api/loja/identidade',
                { credentials: 'include' });
            if (!resposta.ok) throw new Error('identidade');
            const corpo = await resposta.json().catch(() => null);
            const dados = corpo && (corpo.identidade || corpo.loja ||
                corpo);
            if (!dados || typeof dados !== 'object') {
                throw new Error('identidade vazia');
            }
            return definir(dados, true);
        } catch (erro) {
            // Falha ou rota ainda sem backend: fica o padrão
            // atual, sem quebrar layout nem links.
            aplicar();
            return { ...atual };
        }
    }

    window.DengoIdentidade = {
        get nome() { return atual.nome; },
        get whatsapp() { return atual.whatsapp; },
        get logoUrl() { return atual.logo_url; },
        get carregadaDaApi() { return carregadaDaApi; },
        formatarWhatsapp,
        linkWhatsapp,
        aplicar,
        definir,
        carregar,
        aoAtualizar(fn) {
            if (typeof fn === 'function') ouvintes.push(fn);
        }
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', carregar);
    } else {
        carregar();
    }
})();
