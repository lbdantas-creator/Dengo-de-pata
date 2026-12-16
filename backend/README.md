# Backend da Dengo de Pata 🐾

API em Node.js + Express + PostgreSQL que atende o site da Dengo de Pata:
cadastro e login de clientes (Clube Dengo) e cadastro na newsletter.

## Como rodar localmente

Pré-requisitos: Node.js 20 ou mais novo e um PostgreSQL acessível
(local ou Neon).

```bash
cd backend
npm install
cp .env.example .env   # depois preencha o .env com os seus valores
npm run dev            # desenvolvimento, reinicia ao salvar
# ou
npm start              # execução normal
```

Para conferir se a conexão com o banco está funcionando:

```bash
node testar-conexao.js
```

O script sai com código `0` em caso de sucesso e `1` em caso de falha.

## Banco de dados

A estrutura das tabelas está em [`db/schema.sql`](db/schema.sql). Para
aplicar num banco novo:

```bash
psql "$DATABASE_URL" -f db/schema.sql
```

O script é idempotente (pode rodar mais de uma vez), mas atenção:
`CREATE TABLE IF NOT EXISTS` **não altera tabelas já existentes**. Se o
banco de produção já tiver essas tabelas com outra estrutura, será preciso
uma migração separada e revisada — este arquivo não corrige tabelas
existentes.

## Variáveis de ambiente

Veja [`.env.example`](.env.example). Resumo:

| Variável | Uso |
| --- | --- |
| `NODE_ENV` | `development` local; **`production` no Render** (ver abaixo) |
| `PORT` | Porta do servidor (no Render, a plataforma define) |
| `DATABASE_URL` | URL completa de conexão (Neon). Se definida, as `DB_*` são ignoradas |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | PostgreSQL local, quando não há `DATABASE_URL` |

Se a configuração estiver incompleta, o servidor não sobe e a mensagem de
erro lista apenas os nomes das variáveis faltantes.

> ⚠️ **No Render, defina `NODE_ENV=production`.** Sem isso, o cookie de
> sessão sai sem a proteção `secure` e com `SameSite=Lax`, o que enfraquece
> e pode até quebrar o login entre o site (Vercel) e a API (Render), que
> são domínios diferentes.

## Endpoints

| Método e rota | Descrição |
| --- | --- |
| `GET /` | Confirma que a API está respondendo |
| `GET /health` | Verifica API + banco; responde `503` se o banco estiver fora |
| `POST /api/newsletter` | Cadastro na newsletter (`nome`, `email`, `whatsapp` e `preferencia` opcionais) |
| `POST /api/auth/register` | Cadastro de cliente (`nome`, `cpf`, `email`, `whatsapp`, `senha`); já cria a sessão |
| `POST /api/auth/login` | Login com `email` e `senha` |
| `GET /api/auth/me` | Dados do cliente logado (cookie de sessão) |
| `POST /api/auth/logout` | Encerra a sessão |

As rotas que alteram dados só aceitam requisições vindas das origens do
site (ver `config.js`), têm limite de tentativas e respondem sempre em
JSON, inclusive nos erros (400/401/403/404/409/413/500/503).

A sessão dura 7 dias, via cookie `httpOnly` chamado `dengo_session`; no
banco fica guardado apenas o hash do token. Cada conta pode ter no máximo
5 sessões ativas — ao passar disso, as mais antigas são encerradas.

## Testes

```bash
npm test
```

Os testes usam o test runner do próprio Node (`node:test`), sobem a API
numa porta temporária com um banco falso e não precisam de PostgreSQL nem
de variáveis de ambiente.

## Estrutura

```
backend/
├── server.js          # sobe o servidor e cuida do encerramento gracioso
├── app.js             # monta o Express (fábrica testável: criarApp({ pool }))
├── config.js          # origens permitidas, porta e ambiente
├── database.js        # conexão com o PostgreSQL (pool)
├── testar-conexao.js  # teste manual de conexão com o banco
├── db/schema.sql      # estrutura das tabelas
├── middleware/origem.js
├── utils/validacao.js # e-mail, CPF e WhatsApp
├── routes/auth.js
├── routes/newsletter.js
└── test/app.test.js
```

## Próximos passos (fases seguintes)

Já decidido, para PRs separadas depois desta fundação:

- **Pets e agendamentos reais no backend** (hoje o agendamento é uma
  simulação via WhatsApp e o Clube/pontos não têm API). Padrões aceitos
  para a primeira entrega de agendamentos: segunda a sábado, das 8h às
  18h, de hora em hora, um agendamento por serviço/horário, cancelamento
  pelo cliente até 2h antes; Táxi Pet e Hospedagem ficam para depois.
- **Áreas de dono e funcionário** no front, com papéis e permissões
  correspondentes no backend.

Ainda exigem decisão antes de implementar:

- **Recuperação de senha e verificação de e-mail**: precisam de um
  provedor de envio de e-mail e de decisões sobre prazos dos links.
- **Proteção do CPF guardado** (hash/criptografia): exige migração dos
  dados já cadastrados e uma decisão de LGPD/chave de criptografia.
