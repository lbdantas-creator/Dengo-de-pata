// Configurações compartilhadas do backend.
//
// Antes, a lista de origens permitidas estava duplicada no servidor e nas
// rotas de autenticação. Centralizar aqui evita que as duas listas divirjam
// quando um novo endereço do site for adicionado.

// Endereços autorizados a chamar a API a partir do navegador:
// o site oficial, a cópia no GitHub Pages e o desenvolvimento local.
const origensPermitidas = [
    'https://landing-pet-kappa.vercel.app',
    'https://lbdantas-creator.github.io',
    'http://127.0.0.1:5500',
    'http://localhost:5500'
];

// Porta em que o servidor escuta. No Render, a plataforma informa a porta
// pela variável PORT; localmente usamos a 3000.
const porta = Number(process.env.PORT) || 3000;

// Indica se estamos em produção. No Render, é preciso definir
// NODE_ENV=production: sem isso o cookie de sessão sai sem a proteção
// "secure" e com SameSite=Lax, o que enfraquece e pode até quebrar o login
// entre o site (Vercel) e a API (Render), que são domínios diferentes.
const emProducao = process.env.NODE_ENV === 'production';

module.exports = {
    origensPermitidas,
    porta,
    emProducao
};
