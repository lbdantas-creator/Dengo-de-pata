# Pacote de segurança — frontend e CI

Este documento registra o contrato que o frontend espera do
backend, a ordem segura de publicação e os limites conhecidos.
Ele acompanha o PR de frontend/CI do pacote de segurança da
Dengo de Pata.

## Contrato exato com o backend (PR #58)

O frontend usa exatamente estes nomes — sem rotas ou campos
alternativos. Erros mostram a `mensagem` pronta do backend
(inclusive nos tetos com 409), sem acrescentar orientação
que pode não caber.

| Fluxo | Contrato | Observações |
| --- | --- | --- |
| Verificar e-mail | `POST /api/auth/verificar-email` `{ token }` | Link `/?verificar-email=TOKEN`; a verificação acontece ao abrir o link e o token sai da URL na hora |
| Reenviar verificação | `POST /api/auth/reenviar-verificacao-email` (autenticado) | Resposta genérica; 429 mostra "aguarde" |
| Cadastro | `201 { cliente: { email_verificado, ... }, verificacao_email: { status, enviado } }` | `email_verificado: false` mostra o aviso com reenvio; `verificacao_email.enviado: false` avisa que o envio está indisponível. Duplicidade: `409 { codigo: 'cadastro_nao_concluido' }` vira mensagem genérica que não confirma nem nega conta existente |
| Inscrever na newsletter | `POST /api/newsletter` → `202 { status: 'aguardando_confirmacao', envio_disponivel }` | `envio_disponivel: false` avisa que o link não pôde ser enviado, sem fingir envio |
| Confirmar newsletter | `POST /api/newsletter/confirmar` `{ token }` | Link `/?newsletter-confirmar=TOKEN`; só confirma no clique da pessoa |
| Descadastrar newsletter | `POST /api/newsletter/descadastrar` `{ token }` | Link `/?newsletter-descadastrar=TOKEN`; só descadastra no clique |
| Excluir conta | `POST /api/auth/excluir-conta` `{ senha }` | Não é `DELETE`. 401/403 = senha incorreta; a tela avisa da retenção legal antes |
| Sair do Clube | `POST /api/auth/logout` | Mesma rota da página inicial; só redireciona após a confirmação (401 = já estava fora) |
| Encerrar outras sessões | `POST /api/auth/logout-todas-sessoes` | Sem a rota, a tela avisa que ainda não está disponível |
| Listas da Central | `GET /api/admin/clientes`, `/pedidos`, `/agendamentos`, `/pets`, `/funcionarios`, `/auditoria` com `?pagina=&por_pagina=&de=&ate=` | Datas `AAAA-MM-DD` inclusivas em America/Bahia, período de no máximo 366 dias (a tela valida antes de pedir). Na agenda, `data` OU `de`/`ate`, nunca os dois. Filtros antigos (`status`, `busca`) seguem junto |
| Auditoria | `GET /api/admin/auditoria` (só proprietário) | Lista em `registros[]` com `ator_nome`, `ator_papel`, `acao`, `entidade`, `entidade_id`, `detalhes`, `created_at`. 404/403 = trilha indisponível, sem dado inventado |
| Idempotência de pedido | `POST /api/pedidos` com cabeçalho `Idempotency-Key` (o backend também aceita `chave_idempotencia` no corpo; o frontend usa só o cabeçalho) | Mesma chave no retry com os mesmos dados; dados diferentes geram chave nova |

### Formatos

- **Paginação:** a resposta mantém a chave antiga de cada
  lista (`clientes`, `pedidos`, `agendamentos`, `pets`,
  `funcionarios`; na auditoria, `registros`) e acrescenta
  `paginacao: { pagina, por_pagina, total, total_paginas }`.
  Se uma API antiga devolver a lista inteira sem
  `paginacao`, o período e a paginação de 20 em 20 são
  aplicados no navegador como fallback.
- **Valor do serviço:** `agendamento.valor_servico_centavos`
  pode vir `null`; nesse caso a tela mostra "a confirmar
  pela loja" em vez de um valor inventado. Quando vem, é o
  valor gravado pelo backend.
- **Tokens na URL:** `verificar-email`, `newsletter-confirmar`,
  `newsletter-descadastrar` e `redefinir-senha` são lidos uma
  vez, removidos da barra de endereço imediatamente e guardados
  só na memória da página.

## Cabeçalhos de segurança e CSP (Vercel)

O `vercel.json` mantém o rewrite same-origin
`/api/:path*` → Render e adiciona, para todas as rotas:
CSP, `X-Content-Type-Options`, `X-Frame-Options: DENY`,
`Referrer-Policy: strict-origin-when-cross-origin` (não vaza
token de link para recursos externos), `Permissions-Policy`
restritiva, `Cross-Origin-Opener-Policy: same-origin` e HSTS
de um ano (sem `includeSubDomains`, para não afetar outros
subdomínios do domínio sem decisão expressa). Páginas HTML
recebem `Cache-Control: public, max-age=0, must-revalidate`.

A CSP foi montada a partir do que o site realmente usa:

- `script-src 'self' https://unpkg.com` — Leaflet 1.9.4 com
  SRI (`integrity` + `crossorigin`) no `index.html`;
- `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://unpkg.com`
  — fontes do Google, CSS do Leaflet e estilos inline que o
  Leaflet e o próprio site aplicam aos elementos;
- `font-src 'self' https://fonts.gstatic.com data:`;
- `img-src 'self' data: blob: https:` — fotos de produtos em
  HTTPS de domínios variados, foto do pet em `data:` e tiles
  do OpenStreetMap;
- `connect-src 'self' https://landing-pet.onrender.com https://photon.komoot.io https://nominatim.openstreetmap.org https://router.project-osrm.org`
  — API same-origin na Vercel, API direta no GitHub Pages e
  busca de endereço/rota do Táxi Pet;
- `frame-src https://www.google.com https://maps.google.com`
  — mapa incorporado do Shopping Barra;
- `object-src 'none'`, `frame-ancestors 'none'`,
  `base-uri 'self'`, `form-action 'self'` e
  `upgrade-insecure-requests`.

Links para o WhatsApp (`https://wa.me/5574981119595`) são
navegação comum e não precisam de permissão na CSP.

### Limitação do GitHub Pages

O GitHub Pages **não permite cabeçalhos HTTP personalizados**:
lá, `vercel.json` é ignorado e a CSP/HSTS acima não se aplicam.
Por isso o endereço oficial para clientes deve ser o da Vercel;
o GitHub Pages serve apenas como reserva, chamando a API
direto no Render (como o código já faz). Não usamos CSP via
`<meta>` porque ela também valeria na Vercel e no ambiente
local (`http://localhost:3000`), quebrando o desenvolvimento
ou enfraquecendo a política de produção.

## CI, Dependabot e segredos

- `.github/workflows/testes.yml`: em PRs e pushes na `main`,
  confere a sintaxe do frontend (`node --check`), valida o
  `vercel.json`, instala o backend com `npm ci` e roda
  `npm test` (pool falso, sem segredos nem banco real).
- `.github/workflows/gitleaks.yml` + `.gitleaks.toml`:
  procura segredos vazados em PRs, pushes na `main` e uma vez
  por semana no histórico inteiro. Usa só o token automático
  do GitHub Actions — nenhum segredo novo foi criado. A única
  exceção é `backend/.env.example` (modelo sem valores reais).
  Se a primeira execução apontar algo, trate como segredo
  vazado: troque a credencial na origem antes de mexer na
  configuração.
- `.github/dependabot.yml`: atualizações semanais de npm
  (raiz e `backend/`) e das actions, agrupando minor/patch.
- **Secret scanning nativo do GitHub** não pode ser ligado por
  arquivo: a proprietária precisa ativar em
  *Settings → Code security and analysis → Secret scanning*
  e *Push protection* do repositório. O gitleaks cobre a
  detecção enquanto isso não é feito.

## Ordem segura de publicação

1. Publicar o **backend** do pacote (migrações e rotas novas)
   e confirmar as rotas da tabela acima em produção.
2. Ligar secret scanning + push protection no GitHub.
3. Mergear este PR de frontend/CI e publicar na Vercel **uma
   única vez** (o pacote inteiro vai junto).
4. Conferir em produção: mapa da home e do Táxi Pet, fontes,
   fotos de produtos, login, cadastro, link de verificação,
   newsletter, checkout e as listas da Central. Se a CSP
   bloquear algo legítimo, ajuste a diretiva específica —
   não remova a política inteira.
5. Se algo quebrar, reverta o merge na Vercel (publicação
   anterior) e corrija com calma; o backend novo continua
   compatível com o frontend antigo nos fluxos principais.

## Fora do escopo deste PR

- Rotas, migrações e `no-store` do backend (pacote paralelo).
- Ativar secret scanning/push protection (passo manual acima).
- Troca de senha dentro do Clube e foto de perfil, que seguem
  como estavam.

### Ativação dos workflows (permissão do aplicativo)

Ao publicar este PR, o GitHub recusou a criação de arquivos em
`.github/workflows/` com `403 Resource not accessible by
integration`: o aplicativo usado pela Muse não tem a permissão
**Workflows** neste repositório. Por isso os dois workflows
estão versionados em `docs/ci/testes.yml` e
`docs/ci/gitleaks.yml`, prontos para ativar de um destes jeitos:

1. No GitHub, em *Settings → Actions* do repositório ou na
   instalação do aplicativo, conceder a permissão de workflows
   e pedir para a Muse mover os arquivos para
   `.github/workflows/`; ou
2. Mover manualmente pela interface do GitHub: abrir cada
   arquivo em `docs/ci/`, usar *Rename* e trocar o caminho para
   `.github/workflows/testes.yml` e
   `.github/workflows/gitleaks.yml`.

Enquanto isso não for feito, Dependabot e a configuração do
gitleaks já estão no repositório, mas os testes automáticos e a
varredura de segredos **ainda não rodam** em cada PR.
