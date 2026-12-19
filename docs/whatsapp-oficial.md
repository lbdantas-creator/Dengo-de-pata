# WhatsApp oficial da Dengo de Pata (Cloud API da Meta)

Guia de configuração dos lembretes e avisos automáticos: lembrete
de consulta 24h antes (com botão **Confirmar presença**), lembrete
1h antes (só informação, sem cancelamento) e aviso de presença
confirmada para o veterinário e para a proprietária.

## Decisão da Ellen (2026-12-19)

- **Número novo e dedicado só à API oficial.** O WhatsApp atual da
  loja **não é migrado nem alterado**: ele continua recebendo os
  pedidos e agendamentos pelo link `wa.me` aberto pelo cliente.
- **Direto com a Meta, pela Cloud API oficial**, sem provedor
  intermediário (BSP) e sem mensalidade de provedor. O backend
  chama `graph.facebook.com` diretamente com o token do app.
- Isso elimina a mensalidade do intermediário, mas **não torna as
  mensagens gratuitas**: a Meta pode cobrar por mensagem de
  template entregue, conforme categoria e país. Conferir a tabela
  vigente da Meta antes de ativar.
- O número dedicado é o **remetente** dos lembretes/avisos
  automáticos. Como ele é diferente do WhatsApp atual da loja, o
  aviso de presença confirmada pode ser entregue no WhatsApp atual
  da loja/proprietária, desde que esse número esteja em
  `WHATSAPP_PROPRIETARIO_NUMERO` (ou no WhatsApp da loja das
  configurações, usado como padrão).

Sem as credenciais configuradas, **nada é enviado e nada finge
envio**: cada mensagem fica registrada na outbox
(`whatsapp_mensagens`) com status `nao_enviado_configuracao`,
visível na Central em `GET /api/admin/whatsapp/status`. Depois de
configurar, o servidor retoma as linhas nesse status enquanto
ainda fizer sentido enviar (lembrete fora da janela vira
`nao_enviado_atrasado`, nunca sai atrasado).

## Como funciona

- **Consentimento**: o lembrete só vai para consulta em que o
  tutor marcou `lembretes_whatsapp` ao agendar (padrão desligado).
  Sem consentimento, a outbox registra
  `nao_enviado_sem_consentimento` uma vez. Sem número válido do
  tutor, `nao_enviado_sem_numero`.
- **Janelas de envio** (horário da consulta = T):
  - lembrete 24h: de **T-24h até T-2h**;
  - lembrete 1h: de **T-1h até T-5min**;
  - passou da janela sem enviar: `nao_enviado_atrasado` (não
    envia atrasado).
- **Scheduler**: o backend processa a fila na subida (catch-up) e
  a cada 60 segundos. **Limitação do Render**: no plano gratuito o
  serviço dorme sem tráfego e o scheduler dorme junto — um
  lembrete pode atrasar ou cair em `nao_enviado_atrasado`. Para
  não depender disso, configure um **cron externo** (ex.:
  cron-job.org, GitHub Actions agendado, UptimeRobot) chamando a
  cada 5 minutos:

  ```http
  POST https://SEU-BACKEND.onrender.com/api/whatsapp/processar
  x-dengo-cron-secret: <valor de WHATSAPP_CRON_SEGREDO>
  ```

  A chamada também acorda o Render. Sem
  `WHATSAPP_CRON_SEGREDO` configurado, a rota responde `503`
  (fechada); segredo errado responde `403`.
- **Confirmação de presença**: pelo botão do WhatsApp, pelo link
  "Confirmar pelo site" ou pelo botão no Clube — grava uma vez só
  (`presenca_confirmada_em/via`), cria alertas internos para
  equipe, dona e veterinário e enfileira o aviso de WhatsApp para
  o veterinário e para a proprietária. Repetir não duplica nada.
- **Teleconsulta**: o botão "Entrar na teleconsulta" aponta para
  `GET /api/teleconsulta/<token>` no backend, que redireciona
  (302) para o link efetivo **mais recente** (o da consulta ou o
  padrão atual do veterinário). Se ainda não houver link, o
  lembrete de 1h usa o template sem botão e a equipe/dona/
  veterinário recebem alerta interno.
- **Webhook**: a Meta chama `GET/POST /api/whatsapp/webhook`. O
  POST confere a assinatura `X-Hub-Signature-256` com
  `WHATSAPP_APP_SECRET`; **sem esse segredo, o POST é recusado
  (403)** para nunca aceitar confirmação forjada. Eventos são
  deduplicados por id (a Meta reenvia até receber 200) e os
  status (`sent/delivered/read/failed`) atualizam a outbox sem
  regredir.

## Variáveis de ambiente (só nomes)

Defina no Render (nunca no código, nunca no GitHub):

| Variável | Para quê |
| --- | --- |
| `WHATSAPP_API_TOKEN` | Token de acesso permanente do app na Meta (usuário do sistema) |
| `WHATSAPP_PHONE_NUMBER_ID` | ID, na Cloud API, do **número novo dedicado** que será o remetente (não é o número atual da loja) |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | ID da conta comercial (WABA); usado na gestão dos templates |
| `WHATSAPP_APP_SECRET` | Segredo do app; confere a assinatura do webhook |
| `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | Token que você inventa e cola na verificação do webhook |
| `WHATSAPP_API_VERSAO` | Versão da Graph API (opcional; padrão `v27.0`) |
| `WHATSAPP_IDIOMA_TEMPLATE` | Idioma dos templates (opcional; padrão `pt_BR`) |
| `WHATSAPP_TEMPLATE_LEMBRETE_24H` | Nome do template do lembrete de 24h |
| `WHATSAPP_TEMPLATE_LEMBRETE_1H_PRESENCIAL` | Nome do template do lembrete de 1h presencial |
| `WHATSAPP_TEMPLATE_LEMBRETE_1H_TELECONSULTA` | Nome do template do lembrete de 1h teleconsulta com link |
| `WHATSAPP_TEMPLATE_LEMBRETE_1H_TELECONSULTA_SEM_LINK` | Nome do template do lembrete de 1h teleconsulta sem link |
| `WHATSAPP_TEMPLATE_PRESENCA_CONFIRMADA_VETERINARIO` | Nome do template do aviso ao veterinário |
| `WHATSAPP_TEMPLATE_PRESENCA_CONFIRMADA_PROPRIETARIO` | Nome do template do aviso à proprietária |
| `WHATSAPP_PROPRIETARIO_NUMERO` | WhatsApp pessoal da proprietária (com DDI+DDD). Sem ele, usa o WhatsApp da loja (`store_settings.whatsapp_loja`) |
| `WHATSAPP_NUMERO_REMETENTE` | Número novo dedicado da API (com DDI+DDD), para detectar aviso para o próprio número remetente |
| `WHATSAPP_CONFIRMACAO_SEGREDO` | Segredo longo e aleatório que assina os tokens de confirmação/teleconsulta (invente um, ex.: `openssl rand -hex 32`) |
| `WHATSAPP_CRON_SEGREDO` | Segredo longo e aleatório do cron externo (invente outro) |

Atenção ao número da proprietária: ele precisa ser **diferente do
número novo dedicado remetente**. Pode ser o WhatsApp atual da
loja ou um número pessoal da proprietária. Se for igual ao
remetente, a Meta não entrega a mensagem para o próprio número;
a outbox registra `nao_enviado_mesmo_numero` e a dona recebe
alerta interno.

## Templates para criar na Meta

Crie os seis templates abaixo no Gerenciador do WhatsApp
(categoria **Utilidade**, idioma **Português (BR)** — ou o idioma
de `WHATSAPP_IDIOMA_TEMPLATE`), copie os textos exatamente e
depois coloque o **nome** de cada um na variável correspondente.
Os nomes sugeridos são os das variáveis sem o prefixo, em
minúsculas (ex.: `lembrete_24h`), mas qualquer nome aprovado
serve, desde que a variável aponte para ele.

Os parâmetros `{{n}}` são preenchidos pelo backend na ordem
indicada em cada template. Datas e horas vão no fuso
`America/Bahia` (data `dd/mm/aaaa`, hora `hh:mm`).

### 1. Lembrete de 24h — `WHATSAPP_TEMPLATE_LEMBRETE_24H`

Parâmetros do corpo: `{{1}}` tutor, `{{2}}` pet, `{{3}}`
veterinário, `{{4}}` data, `{{5}}` hora, `{{6}}`
modalidade/local (`presencial no Shopping Barra, Salvador` ou
`por teleconsulta (online)`).

Texto do corpo:

```text
Olá, {{1}}! Lembrete da Dengo de Pata: {{2}} tem consulta com {{3}} em {{4}} às {{5}}, {{6}}. Você confirma a presença?
```

Botões (nesta ordem — a ordem define os índices que o backend
envia):

1. **Resposta rápida** (quick reply), texto: `Confirmar presença`
   — o payload assinado é enviado pelo backend a cada mensagem;
   ao tocar, a presença é confirmada pelo webhook.
2. **URL**, texto: `Confirmar pelo site`, URL base:
   `https://SEU-SITE/?confirmar-presenca={{1}}` — troque
   `SEU-SITE` pelo endereço oficial do site (o mesmo de
   `APP_URL`). O `{{1}}` final é o token assinado que o backend
   completa a cada envio. A página mostra a confirmação, chama
   `POST /api/confirmacao-presenca` e remove o token da URL.

### 2. Lembrete de 1h presencial — `WHATSAPP_TEMPLATE_LEMBRETE_1H_PRESENCIAL`

Parâmetros do corpo: `{{1}}` tutor, `{{2}}` pet, `{{3}}`
veterinário, `{{4}}` data, `{{5}}` hora. Sem botões (é só
informação; não há cancelamento por aqui).

Texto do corpo:

```text
Olá, {{1}}! Daqui a 1 hora, {{2}} tem consulta presencial com {{3}} em {{4}} às {{5}}, no Shopping Barra, Salvador. Te esperamos na Dengo de Pata!
```

### 3. Lembrete de 1h teleconsulta com link — `WHATSAPP_TEMPLATE_LEMBRETE_1H_TELECONSULTA`

Parâmetros do corpo: `{{1}}` tutor, `{{2}}` pet, `{{3}}`
veterinário, `{{4}}` data, `{{5}}` hora.

Texto do corpo:

```text
Olá, {{1}}! Daqui a 1 hora, {{2}} tem teleconsulta com {{3}} em {{4}} às {{5}}. Toque no botão abaixo para entrar na hora da consulta.
```

Botão:

1. **URL**, texto: `Entrar na teleconsulta`, URL base:
   `https://SEU-BACKEND.onrender.com/api/teleconsulta/{{1}}` —
   troque pelo endereço público do backend. O `{{1}}` final é o
   token assinado; o backend redireciona para o link mais
   recente da consulta.

### 4. Lembrete de 1h teleconsulta sem link — `WHATSAPP_TEMPLATE_LEMBRETE_1H_TELECONSULTA_SEM_LINK`

Parâmetros do corpo: `{{1}}` tutor, `{{2}}` pet, `{{3}}`
veterinário, `{{4}}` data, `{{5}}` hora. Sem botões (nunca
mandamos botão quebrado); a equipe é alertada internamente para
cadastrar o link.

Texto do corpo:

```text
Olá, {{1}}! Daqui a 1 hora, {{2}} tem teleconsulta com {{3}} em {{4}} às {{5}}. O link da consulta ainda está sendo preparado: ele aparece no Clube Dengo, na aba Consultas, e a nossa equipe já foi avisada. Se precisar, fale com a loja por aqui.
```

### 5. Presença confirmada — veterinário — `WHATSAPP_TEMPLATE_PRESENCA_CONFIRMADA_VETERINARIO`

Parâmetros do corpo: `{{1}}` veterinário, `{{2}}` tutor,
`{{3}}` pet, `{{4}}` data, `{{5}}` hora, `{{6}}`
modalidade/local. Sem botões. Só sai se o veterinário tiver
WhatsApp cadastrado; sem número, a outbox registra
`nao_enviado_sem_numero` e a dona é alertada.

Texto do corpo:

```text
Olá, {{1}}! {{2}} confirmou presença na consulta de {{3}} em {{4}} às {{5}}, {{6}}. A confirmação também está na sua agenda da Dengo de Pata.
```

### 6. Presença confirmada — proprietária — `WHATSAPP_TEMPLATE_PRESENCA_CONFIRMADA_PROPRIETARIO`

Parâmetros do corpo: `{{1}}` tutor, `{{2}}` pet, `{{3}}`
veterinário, `{{4}}` data, `{{5}}` hora, `{{6}}`
modalidade/local. Sem botões.

Texto do corpo:

```text
Presença confirmada na Dengo de Pata: {{1}} confirmou a consulta de {{2}} com {{3}} em {{4}} às {{5}}, {{6}}.
```

## Passo a passo na Meta (resumo)

1. Separe um **número novo, dedicado só à API**, sem mexer no
   WhatsApp atual da loja. Crie um app em
   developers.facebook.com com o produto **WhatsApp**, conecte a
   conta comercial (WABA) e cadastre/verifique esse número novo
   como remetente da Cloud API. Não contrate provedor
   intermediário. Anote `WHATSAPP_BUSINESS_ACCOUNT_ID` (WABA) e
   `WHATSAPP_PHONE_NUMBER_ID` (ID do número novo).
2. Crie um **usuário do sistema** com acesso ao app e gere um
   token permanente com permissão de mensagens do WhatsApp:
   é o `WHATSAPP_API_TOKEN`. O segredo do app
   (Configurações → Básico) é o `WHATSAPP_APP_SECRET`.
3. Crie e envie para aprovação os seis templates acima
   (categoria Utilidade). Enquanto não forem aprovados, o envio
   falha com o erro da Meta registrado na outbox.
4. Configure o webhook no app: URL de callback
   `https://SEU-BACKEND.onrender.com/api/whatsapp/webhook`,
   token de verificação igual ao
   `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, e assine o campo
   **messages** (traz as respostas de botão e os status de
   entrega).
5. Defina todas as variáveis no Render — token, IDs e segredos
   só pelo painel/campo seguro, nunca no código ou no chat — e
   faça um novo deploy. Em `WHATSAPP_NUMERO_REMETENTE`, coloque o
   número novo dedicado; em `WHATSAPP_PROPRIETARIO_NUMERO`, o
   WhatsApp atual da loja ou o pessoal da proprietária.
   Confira na Central (`GET /api/admin/whatsapp/status`):
   `configurado: true` e `faltando: []` (ou só o que você optou
   por não definir).
6. Configure o cron externo chamando
   `POST /api/whatsapp/processar` a cada 5 minutos com o header
   `x-dengo-cron-secret`, para o lembrete não depender de o
   Render estar acordado.
7. Teste com uma consulta de verdade, com consentimento marcado,
   agendada para o dia seguinte: o lembrete de 24h chega com os
   dois botões; confirmar por qualquer caminho gera os avisos e
   os alertas internos, uma vez só.

## Status da outbox (Central)

| Status | Significado |
| --- | --- |
| `pendente` | Na fila, aguardando o scheduler/cron |
| `enviando` | Reservada por um processamento em andamento |
| `enviado` / `entregue` / `lido` | Aceita pela Meta / entregue / lida (webhook) |
| `falha` | A Meta recusou ou houve erro de rede; `erro` diz o motivo e há nova tentativa automática (até 5) quando faz sentido |
| `cancelado` | Consulta cancelada/concluída antes do envio |
| `nao_enviado_configuracao` | Faltam credenciais/templates; `erro` lista os nomes das variáveis |
| `nao_enviado_sem_consentimento` | Tutor não autorizou lembretes neste agendamento |
| `nao_enviado_sem_numero` | Destinatário sem WhatsApp válido |
| `nao_enviado_mesmo_numero` | Proprietária = número remetente; configure um número pessoal |
| `nao_enviado_atrasado` | A janela de envio passou (ex.: Render dormindo sem cron) |

Na Central, os números aparecem sempre mascarados
(`+55 *****9595`) e nenhum segredo sai na API.
