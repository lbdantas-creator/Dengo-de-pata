// Configurações compartilhadas do backend.
//
// Antes, a lista de origens permitidas estava duplicada no servidor e nas
// rotas de autenticação. Centralizar aqui evita que as duas listas divirjam
// quando um novo endereço do site for adicionado.

// Indica se estamos em produção. No Render, é preciso definir
// NODE_ENV=production: sem isso o cookie de sessão sai sem a proteção
// "secure" e com SameSite=Lax, o que enfraquece e pode até quebrar o login
// entre o site (Vercel) e a API (Render), que são domínios diferentes.
const emProducao = process.env.NODE_ENV === 'production';

// Endereços autorizados a chamar a API a partir do navegador.
//
// Em produção: o site oficial (Vercel) e a cópia no GitHub Pages.
// Decisão registrada: o GitHub Pages CONTINUA autorizado porque a
// Ellen testa o site por lá; é um endereço dela, mas qualquer página
// publicada naquele domínio pode chamar a API com as credenciais de
// quem estiver logado. Quando ela parar de usar o GitHub Pages, o
// endereço deve sair desta lista (é só apagar a linha).
//
// Localhost só fora de produção: em produção, uma página rodando no
// computador de quem visita não tem por que chamar a API da loja com
// o cookie dela.
//
// APP_URL (quando https) entra automaticamente, para um domínio
// próprio futuro funcionar sem mexer no código. Origens extras podem
// vir de ORIGENS_PERMITIDAS_EXTRA (separadas por vírgula, só https).
function origensParaAmbiente(env = process.env) {
    const origens = [
        'https://landing-pet-kappa.vercel.app',
        'https://lbdantas-creator.github.io'
    ];

    const appUrl = typeof env.APP_URL === 'string'
        ? env.APP_URL.trim()
        : '';
    if (appUrl) {
        try {
            const url = new URL(appUrl);
            if (url.protocol === 'https:') {
                origens.push(url.origin);
            }
        } catch {
            // APP_URL inválida é problema da conferência de produção
            // (utils/configuracao-producao.js), não daqui.
        }
    }

    const extras = typeof env.ORIGENS_PERMITIDAS_EXTRA === 'string'
        ? env.ORIGENS_PERMITIDAS_EXTRA.split(',')
        : [];
    for (const extra of extras) {
        const texto = extra.trim();
        if (!texto) {
            continue;
        }
        try {
            const url = new URL(texto);
            if (url.protocol === 'https:') {
                origens.push(url.origin);
            }
        } catch {
            // Origem extra inválida é ignorada, nunca liberada.
        }
    }

    if (env.NODE_ENV !== 'production') {
        origens.push(
            'http://127.0.0.1:5500',
            'http://localhost:5500'
        );
    }

    return [...new Set(origens)];
}

const origensPermitidas = origensParaAmbiente();

// Porta em que o servidor escuta. No Render, a plataforma informa a porta
// pela variável PORT; localmente usamos a 3000.
const porta = Number(process.env.PORT) || 3000;

module.exports = {
    origensPermitidas,
    origensParaAmbiente,
    porta,
    emProducao
};
