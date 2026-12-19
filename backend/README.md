# Backend da Dengo de Pata 🐾

API em Node.js + Express + PostgreSQL que atende o site da Dengo de Pata:
cadastro e login (cliente, funcionário e dono) com verificação de
e-mail, recuperação de senha por e-mail, pets e agendamentos do
Clube Dengo, produtos, pedidos e entregas da loja, serviços com preços
por porte, áreas do dono/funcionário ("Central do lojista") e cadastro
na newsletter.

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
`CREATE TABLE IF NOT EXISTS` **não altera tabelas já existentes**. Para um
banco que já está no ar, aplique as migrações da fase em
[`db/migrations/`](db/migrations/), na ordem e sem apagar dados: a
`002-papeis-pets-agendamentos-produtos.sql` adiciona papéis, pets,
agendamentos e produtos, a `003-pedidos-entregas.sql` adiciona
pedidos, itens, áreas de entrega e as configurações da loja (retirada
e WhatsApp) e a `004-servicos-precos-porte.sql` adiciona os serviços
com preços por porte (com o seed da tabela aprovada) e libera "Banho"
e "Tosa" no agendamento. A `005-seguranca.sql` cria a tabela de tokens
de redefinição de senha e as colunas do CPF protegido
(`cpf_hash`/`cpf_ultimos_digitos`, com índice único parcial no hash).
A `006-frete-por-km.sql` troca o frete fixo por zona pelo frete por
quilômetro (base, valor por km e coordenadas da loja em
`store_settings`; `distancia_entrega_km` em `orders`), sem apagar as
zonas antigas, que viram legado. A `007-veterinarios.sql` cria a
tabela `veterinarians` (vazia — quem cadastra é a dona) e as colunas
`veterinario_id`/`valor_consulta_centavos` em `appointments`. A
`008-servico-novo-agendavel.sql` libera o agendamento de serviço novo
cadastrado pela dona. A `009-veterinarios-modalidade-horarios.sql`
adiciona `modalidade`/`horarios` em `veterinarians` e
`modalidade_consulta` em `appointments`, e troca o índice único de
horário: consulta com veterinário passa a ser única por
veterinário+horário (dois veterinários podem atender ao mesmo tempo)
e os demais agendamentos continuam únicos por serviço+horário. A
`010-servico-foto.sql` adiciona `imagem_url` em `services`. A
`011-preferencias-comunicacao.sql` adiciona `ofertas_email` e
`ofertas_whatsapp` em `customers` — **desligadas por padrão
(opt-in, LGPD)**: ninguém recebe oferta sem ligar o interruptor
no Clube — mais o carimbo da última mexida do cliente. A
`013-pontos-clube.sql` cria `pontos_movimentos` (crédito de
compra aprovada e estorno de cancelamento, um de cada por
pedido) e credita as compras já aprovadas antes dela; o número
012 ficou para as notificações do cliente, e a 013 é
independente dela. A `014-pontos-conclusao.sql` (depois da
013, imediatamente antes de subir o backend novo) muda a
regra: ponto só soma no saldo ao CONCLUIR — compra, consulta
e qualquer serviço; antes disso fica pendente visível. Ela
adiciona `appointment_id` e os tipos de serviço a
`pontos_movimentos`, reverte o crédito de compras ainda não
concluídas que a 013 tinha creditado na confirmação (voltam
a pendentes; compra já concluída não é tocada) e preenche o
crédito de compras e agendamentos já concluídos:

```bash
psql "$DATABASE_URL" -f db/migrations/002-papeis-pets-agendamentos-produtos.sql
psql "$DATABASE_URL" -f db/migrations/003-pedidos-entregas.sql
psql "$DATABASE_URL" -f db/migrations/004-servicos-precos-porte.sql
psql "$DATABASE_URL" -f db/migrations/005-seguranca.sql
psql "$DATABASE_URL" -f db/migrations/006-frete-por-km.sql
psql "$DATABASE_URL" -f db/migrations/007-veterinarios.sql
psql "$DATABASE_URL" -f db/migrations/008-servico-novo-agendavel.sql
psql "$DATABASE_URL" -f db/migrations/009-veterinarios-modalidade-horarios.sql
psql "$DATABASE_URL" -f db/migrations/010-servico-foto.sql
psql "$DATABASE_URL" -f db/migrations/011-preferencias-comunicacao.sql
psql "$DATABASE_URL" -f db/migrations/013-pontos-clube.sql
psql "$DATABASE_URL" -f db/migrations/014-pontos-conclusao.sql
psql "$DATABASE_URL" -f db/migrations/015-seguranca-pacote.sql
psql "$DATABASE_URL" -f db/migrations/016-veterinario-acesso-whatsapp.sql
psql "$DATABASE_URL" -f db/migrations/017-servicos-identidade-equipe.sql
psql "$DATABASE_URL" -f db/migrations/018-equipe-vet-prontuario.sql
```

A `012-notificacoes.sql` cria a tabela `notifications`
(notificações do cliente na área do coração) e é independente
da `011-preferencias-comunicacao.sql` — pode ser aplicada antes
ou depois dela:

```bash
psql "$DATABASE_URL" -f db/migrations/012-notificacoes.sql
```

A `015-seguranca-pacote.sql` é o pacote de segurança: verificação
de e-mail (`email_verificado_em` + `email_verification_tokens`,
contas existentes marcadas verificadas), newsletter com
confirmação e descadastro por token (inscrições existentes contam
como confirmadas), anonimização LGPD (`anonimizado_em`), trilha
de auditoria da equipe (`audit_log`), idempotência de pedido
(`orders.chave_idempotencia`, única por conta), foto do preço do
serviço no agendamento (`appointments.valor_servico_centavos`) e
índices das listas da equipe. É idempotente e rodar de novo não
remarca conta nova como verificada.

A `016-veterinario-acesso-whatsapp.sql` cria o acesso do
veterinário e o WhatsApp oficial: papel `veterinario` em
`customers` vinculado a `veterinarians`
(`customers.veterinarian_id`, único parcial, obrigatório só
nesse papel), `whatsapp`/`crmv`/`link_teleconsulta_padrao` em
`veterinarians`, `link_teleconsulta`,
`presenca_confirmada_em/via` e o consentimento dos lembretes
(`lembretes_whatsapp_consentidos` + carimbo) em `appointments`,
prontuários (um por consulta), receitas, arquivos clínicos
(binário até 5 MiB) e suas revisões, alertas internos
idempotentes, a outbox do WhatsApp (`whatsapp_mensagens`), os
eventos do webhook deduplicados (`whatsapp_eventos`) e os tipos
de notificação clínica. É idempotente.

A `017-servicos-identidade-equipe.sql` é o pacote de serviços,
identidade, equipe, clientes e frete nacional: exclusão lógica
de serviço (`services.excluido_em`, nome reutilizável,
`appointments.servico_id`), identidade da loja
(`store_settings.nome_loja`/`logo_url`), cadastro completo do
funcionário em `customers` (foto, cargo, datas, endereço,
emergência, observações internas; exclusão anonimiza e libera
e-mail/CPF) e frete nacional Correios PAC/SEDEX com provedor
Frenet principal (configuração em `store_settings`, peso/
dimensões em `products`, snapshot/rastreio/endereço em
`orders`). CEP é guardado só com dígitos; existência, cidade
e UF são conferidas em consulta real — a entrega local por km
só atende endereço confirmado em Salvador/BA, e o envio
nacional aceita CEP válido de todo o Brasil. É idempotente.
Ordem: aplicar a 017 **antes** de publicar o backend novo e
depois o frontend; ativar o envio nacional exige a conexão da
Frenet ([`../docs/frenet.md`](../docs/frenet.md)) — sem token,
a cotação nacional responde indisponível, sem preço inventado.

A `018-equipe-vet-prontuario.sql` é a receita em arquivo e a
linha do tempo do prontuário: `arquivos_clinicos` ganha
`categoria` (`arquivo` padrão dos antigos, `exame`, `foto` ou
`receita`), `receita_id` opcional e `data_documento` opcional
(data da receita/exame) e `veterinarians.assinatura_url`
(assinatura do próprio veterinário, data URL PNG/JPEG/WebP de
até cerca de 300 KB, para a receita impressa; nunca pública nem
para funcionário). Mesmo armazenamento, limite de 5 MiB e
conferência por magic bytes da 016. É idempotente. Ordem:
aplicar a 018 **antes** de publicar o backend novo e depois o
frontend. Nome do cliente não precisa de coluna: só o próprio
cliente altera o nome (`PATCH /api/perfil/nome`); proprietária e
funcionário recebem `403` em
`PATCH /api/admin/clientes/:id/nome`.

### Colocando o acesso do veterinário + WhatsApp (016) em produção

Ordem segura, sem derrubar a loja:

1. **Aplique a migração 016 no Neon** (idempotente, não apaga
   dados) **antes** de publicar o código novo — as colunas e
   tabelas novas são usadas nas consultas.
2. **Publique o backend** e confira `GET /health`. Sem as
   variáveis do WhatsApp ele sobe do mesmo jeito e avisa no log
   (só nomes): lembretes e avisos ficam registrados como
   `nao_enviado_configuracao` na Central, sem fingir envio.
3. **Publique o frontend** com a área do veterinário, o
   consentimento de lembretes no agendamento, a ficha clínica no
   Clube e os alertas/status na Central.
4. **Configure o WhatsApp oficial** seguindo
   [`../docs/whatsapp-oficial.md`](../docs/whatsapp-oficial.md):
   número novo dedicado só à Cloud API direta da Meta (sem
   provedor/mensalidade de intermediário e sem mexer no WhatsApp
   atual da loja), app na Meta, seis templates aprovados, webhook
   apontando para
   `POST /api/whatsapp/webhook`, variáveis no Render e cron
   externo em `POST /api/whatsapp/processar` (o Render gratuito
   dorme e atrasa o scheduler interno).
5. **Cadastre o WhatsApp de cada veterinário** na Central e crie
   o acesso dele (só a dona): sem WhatsApp no cadastro, o acesso
   não é criado e o aviso de presença não sai.

### Colocando o pacote de segurança (015) em produção

Ordem segura, sem derrubar a loja:

1. **Confira as variáveis no Render** antes de publicar o código:
   `NODE_ENV=production`, `DATABASE_URL` do Neon (com SSL, sem
   `sslmode=disable`), `CPF_HMAC_KEY` longa (mínimo de 32
   caracteres — a que já está lá, **nunca trocar**) e `APP_URL`
   em https. Com `NODE_ENV=production` o servidor é
   *fail-closed*: sem alguma dessas, ele **recusa subir** e o
   motivo sai no log (só nomes de variáveis). `RESEND_API_KEY`/
   `EMAIL_FROM` faltando não derrubam a loja: o log avisa alto e
   os e-mails ficam pendentes até o domínio ser verificado no
   Resend.
2. **Aplique a migração 015 no Neon** (idempotente, não apaga
   dados; contas e inscrições existentes são marcadas
   verificadas/confirmadas).
3. **Publique o backend** e confira `GET /health` e o log de
   subida (sem avisos de configuração).
4. **Publique o frontend** que lê os parâmetros dos links
   (`?verificar-email=`, `?newsletter-confirmar=`,
   `?newsletter-descadastrar=`) e mostra o status de verificação,
   a exclusão de conta e a paginação das listas. Backend antes
   do frontend é seguro: as respostas novas são aditivas, exceto
   cadastro duplicado e newsletter, que passam a responder
   genérico (ver Endpoints) — o front antigo continua
   funcionando, só mostra a mensagem nova.
5. **Verifique o domínio no Resend** quando puder: até lá, o
   remetente temporário só entrega para o endereço da própria
   conta Resend, então clientes novas ficam com "e-mail não
   verificado" visível e botão de reenviar (a conta funciona
   normalmente) e a newsletter fica aguardando confirmação.

**Retenção padrão (LGPD) — ajustar com orientação jurídica.**
Na exclusão da conta, os dados pessoais são anonimizados na hora
e o login deixa de funcionar. Ficam retidos, **sem identificar a
pessoa**: pedidos e itens (valores, status e datas), agendamentos
(serviço, data e status), movimentos de pontos e a trilha de
auditoria, pelo prazo de **5 anos** (referência fiscal e de
defesa do consumidor), para depois serem purgados manualmente.
Endereço de pedido em andamento só fica até a conclusão da
entrega/retirada. A Ellen pode ajustar esse prazo; o texto da
política de privacidade precisa dizer o mesmo número.

### Colocando a fase 2 em produção (passo a passo)

Nada disto é automático; faça nesta ordem, revisando cada passo:

1. **Aplique a migração 002 no Neon** (comando acima). Ela é idempotente
   e não apaga dados: contas existentes viram `cliente` ativo e o CPF
   passa a aceitar `NULL` (funcionário pode não ter CPF cadastrado; o
   cadastro público de cliente continua exigindo).
2. **Suba o backend novo no Render** e confira `NODE_ENV=production`
   (ver o aviso abaixo) e `GET /health`.
3. **Promova a conta da dona**, uma única vez, fora do site. Primeiro ela
   se cadastra normalmente pelo site; depois, com o `.env` apontando para
   o banco de produção:

   ```bash
   npm run promover-dono -- email@exemplo.com
   # ou: node scripts/promover-dono.js email@exemplo.com
   ```

   A partir daí ela entra pelo login normal, cai na área do dono e cria
   os funcionários por lá. Ninguém vira funcionário ou dono pelo
   cadastro público.

### Colocando pedidos e entregas em produção (fase 3)

1. **Aplique a migração 003 no Neon, depois da 002** (comandos acima).
   Ela só cria tabelas/índices novos e a linha única de configurações
   da loja, já com o WhatsApp informado pela dona (`5574981119595`) e a
   retirada ativa.
2. **Suba o backend novo no Render** e confira `GET /health` e
   `GET /api/entregas/config`.
3. ~~Cadastre as áreas de entrega~~ — **legado**: desde a migração 006
   o frete é por quilômetro (ver abaixo) e as áreas por prefixo de CEP
   não entram mais na cotação nem no pedido. A tabela e as rotas de
   áreas continuam existindo só para consulta/histórico.

### Colocando os serviços com preços por porte em produção (fase 4)

1. **Aplique a migração 004 no Neon, depois da 003** (comandos acima).
   Ela cria a tabela de serviços, semeia os 9 serviços com a tabela de
   preços aprovada (sem sobrescrever preços já editados, se rodar de
   novo) e amplia o `CHECK` de serviços agendáveis com "Banho" e
   "Tosa".
2. **Suba o backend novo no Render** e confira `GET /health` e
   `GET /api/servicos`.
3. **Ajuste os serviços na área do dono**, se precisar: só ele cria e
   edita serviço (preços, espécie, cobrança, duração, ordem e se está
   ativo); o funcionário só vê a lista da equipe.

### Colocando a segurança em produção (recuperação de senha e CPF)

Nesta ordem:

1. **Aplique a migração 005 no Neon, depois da 004** (comando acima).
   Ela é idempotente e não apaga dados: cria `password_reset_tokens` e
   as colunas `cpf_hash`/`cpf_ultimos_digitos`. Os CPFs em texto que já
   existem continuam lá até o passo 4.
2. **Crie as variáveis novas no Render** (serviço do backend →
   Environment), antes ou junto do deploy:
   - `RESEND_API_KEY`: chave da API criada no painel do Resend.
   - `EMAIL_FROM`: remetente verificado no Resend, por exemplo
     `Dengo de Pata <contato@seudominio.com.br>` (o domínio precisa
     estar verificado no Resend para o envio sair).
   - `APP_URL`: endereço público do site, sem barra no fim, por
     exemplo `https://landing-pet-kappa.vercel.app`. O link do e-mail
     sai como `APP_URL + "/?redefinir-senha=<token>"`; o frontend lê o
     parâmetro `redefinir-senha` e mostra o formulário de nova senha.
   - `CPF_HMAC_KEY`: chave secreta longa e aleatória. Gere, por
     exemplo, com `openssl rand -hex 32` (ou o gerador de senha do seu
     gerenciador) e cole o resultado **só** no Render. **Nunca troque
     essa chave depois de usada**: os hashes já gravados não bateriam
     mais e a duplicidade de CPF deixaria de ser detectada.
3. **Suba o backend novo no Render** e confira `GET /health` e o log de
   subida. (Na época desta fase o servidor subia mesmo sem alguma
   variável, só avisando no log; desde o pacote de segurança 015 a
   subida em produção é *fail-closed* — ver a seção do pacote acima.
   Sem as variáveis de e-mail, o "esqueci minha senha" continua
   respondendo a mensagem genérica sem enviar nada.)
4. **Os CPFs já cadastrados são protegidos sozinhos**: na subida, com
   `CPF_HMAC_KEY` definida, o servidor migra quem ainda tem CPF em
   texto (preenche `cpf_hash`/`cpf_ultimos_digitos` e anula o texto),
   de forma idempotente e sem imprimir nenhum CPF — o log mostra só a
   quantidade. Isso dispensa shell no Render. Conta com CPF já
   presente em outra conta fica para conferência manual, sem travar as
   demais. O script `npm run migrar-cpf` continua existindo como
   alternativa manual, reaproveitando a mesma lógica.
5. **Teste o fluxo**: peça a recuperação em
   `POST /api/auth/esqueci-senha`, abra o link do e-mail (vale por
   1 hora, uso único) e confira que a senha nova entra e as sessões
   antigas caíram.

### Colocando o frete por quilômetro em produção

Nesta ordem:

1. **Aplique a migração 006 no Neon, depois da 005** (comando acima),
   **antes de subir o backend novo**. Ela é idempotente e não apaga
   dados: `store_settings` ganha `frete_base_centavos` (padrão 800 =
   R$ 8,00), `frete_por_km_centavos` (padrão 150 = R$ 1,50/km) e as
   coordenadas da loja (padrão: Shopping Barra, Av. Centenário 2992,
   Salvador — coordenadas aproximadas), e `orders` ganha
   `distancia_entrega_km`. As zonas de `delivery_zones` ficam como
   legado/histórico.
2. **Suba o backend novo no Render** e confira `GET /health`,
   `GET /api/entregas/config` (traz a regra do frete) e uma cotação
   `POST /api/entregas/cotar` com um CEP de Salvador.
3. **Ajuste base/valor por km/coordenadas na área do dono**, se
   precisar (`PATCH /api/admin/entregas/config`, só dono — frete é
   preço; funcionário consulta em `GET /api/admin/entregas/config`,
   mas recebe `403` ao editar).

**Regra do frete local.** Entrega por quilômetro só para
endereço confirmado em **Salvador/BA** pela consulta real do
CEP (BrasilAPI, `utils/cep.js`): a faixa de CEP da cidade não
decide sozinha, e CEP genérico sem endereço (ex.: 40000-001) é
`cep_nao_encontrado`. Fora de Salvador, a cotação responde
`atende: false` com `codigo: cep_fora_salvador` oferecendo o
envio nacional pelos Correios (e o pedido local, `422`).
Dentro de Salvador, as coordenadas vêm da BrasilAPI ou, sem
elas, da geocodificação do logradouro/bairro no Photon
(OpenStreetMap); a rota de carro loja → CEP vem do **OSRM
público**, com timeout de ~6 s por chamada e cache em memória
(24 h). A conta é `frete = base + round(por_km × km exato da
rota)`; a distância exibida e gravada no pedido
(`distancia_entrega_km`) é o km arredondado a 2 casas. O prazo
estimado é a duração da rota + 30 min de preparo, arredondado
para cima em múltiplos de 15 min, mínimo 60. Falha de
consulta/rota responde `503` com código específico
(`cep_consulta_indisponivel`/`cep_rota_indisponivel`) — o
servidor **nunca inventa um frete** nem uma distância.

**Envio nacional.** Correios PAC/SEDEX para todo o Brasil,
com a **Frenet** como provedor principal (sem mensalidade,
contrato da Frenet com os Correios, pagamento por etiqueta;
[`../docs/frenet.md`](../docs/frenet.md)) e os Correios direto
como alternativa futura com contrato próprio
([`../docs/correios.md`](../docs/correios.md)). Cotação em
`POST /api/entregas/correios/cotacao`, configuração em
`GET/PUT /api/admin/entregas/correios` (equipe lê, só a dona
altera; sem segredo na resposta) e recálculo + snapshot no
pedido (`metodo_envio` `correios_pac`/`correios_sedex`).

### Colocando os veterinários em produção

Nesta ordem:

1. **Aplique a migração 007 no Neon, depois da 006** (comando acima),
   **antes de subir o backend novo**: o backend novo lê e grava
   `veterinarians` e as colunas novas de `appointments`, então sem a
   migração agendar e listar respondem erro. Ela é idempotente, não
   apaga dados e **não cadastra nenhum veterinário** — agendamentos
   antigos ficam com `veterinario_id`/`valor_consulta_centavos`
   `NULL`.
2. **Suba o backend novo no Render** e confira `GET /health` e
   `GET /api/veterinarios` (lista vazia até a dona cadastrar).
   Enquanto não houver veterinário ativo, a Consulta veterinária
   continua agendando sem veterinário, como antes.
3. **Cadastre os veterinários na área da dona**
   (`POST /api/admin/veterinarios`, só dono). A partir do primeiro
   veterinário ativo, agendar consulta passa a exigir a escolha do
   veterinário.

**Regra da consulta.** Havendo veterinário ativo, `POST
/api/agendamentos` de Consulta veterinária exige `veterinario_id`:
sem escolha responde `400` ("Escolha o veterinário que vai atender
a consulta."), inexistente `404`, inativo `409`. O agendamento
guarda o veterinário e uma foto do valor dele
(`valor_consulta_centavos`): mudar o valor no cadastro depois não
altera consulta já marcada. Nos outros serviços, `veterinario_id`
enviado é ignorado. `DELETE /api/admin/veterinarios/:id` **desativa**
(`ativo = false`, preserva o histórico); reativar é
`PATCH { ativo: true }`.

### Modalidade e grade de horários do veterinário (migração 009)

Nesta ordem:

1. **Aplique a migração 009 no Neon, depois da 008** (comando acima),
   **antes de subir o backend novo**: o backend novo lê e grava
   `modalidade`/`horarios`/`modalidade_consulta`, então sem a
   migração listar veterinários e agendar respondem erro. Ela é
   idempotente e não apaga dados: a veterinária já cadastrada fica
   `presencial` com grade padrão (`horarios = {}` = segunda a sábado,
   das 08:00 às 17:00), atendendo como sempre.
2. **Suba o backend novo no Render** e confira `GET /health` e
   `GET /api/veterinarios` (agora com `modalidade` e `horarios`).
3. **A dona define modalidade e grade** de cada veterinário na área
   dela (`PATCH /api/admin/veterinarios/:id`, só dono):
   `modalidade` é `presencial`, `teleconsulta` ou `ambos`;
   `horarios` é objeto dia → horas cheias de início,
   `{"1":[8,9,10],"6":[9,10]}` com 1 = segunda e 6 = sábado
   (dias 1–6, horas inteiras de 8 a 17; `{}` volta para a grade
   padrão).
4. **Cadastro inicial dos três veterinários do site** (Dra. Marina
   Alves, Dr. Rafael Martins, Dra. Camila Rocha), se a dona quiser:
   `scripts/cadastrar-veterinarios-site.js`, idempotente pelo nome.
   Especialidade e valor de cada um são definidos pela dona e
   passados por variável de ambiente — sem eles o script se recusa
   a rodar e não grava nada. Passo a passo em
   [`scripts/README-cadastrar-veterinarios.md`](scripts/README-cadastrar-veterinarios.md).

**Regra da grade e da modalidade.** A disponibilidade da consulta
com `veterinario_id` mostra só os horários da grade daquele
veterinário naquele dia (dia fora da grade devolve lista vazia com
aviso), ocupado só se ele já tiver consulta ativa no horário —
outro veterinário continua livre no mesmo horário, e os dois podem
ser agendados ao mesmo tempo; o mesmo veterinário, não (`409`).
Agendar fora da grade responde `400`. Quem atende `ambos`, o cliente
escolhe `modalidade_consulta` (`presencial` ou `teleconsulta`) —
sem escolher, `400`; modalidade fixa pode vir omitida (grava a do
veterinário) e incompatível responde `400`. A modalidade escolhida
fica em `modalidade_consulta` e volta em `GET /api/agendamentos` e
na agenda da equipe.

## Variáveis de ambiente

Veja [`.env.example`](.env.example). Resumo:

| Variável | Uso |
| --- | --- |
| `NODE_ENV` | `development` local; **`production` no Render** (ver abaixo) |
| `PORT` | Porta do servidor (no Render, a plataforma define) |
| `DATABASE_URL` | URL completa de conexão (Neon). Se definida, as `DB_*` são ignoradas |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | PostgreSQL local, quando não há `DATABASE_URL` |
| `RESEND_API_KEY` | Chave da API do Resend (recuperação de senha, verificação de e-mail, newsletter) |
| `EMAIL_FROM` | Remetente verificado no Resend, ex.: `Dengo de Pata <contato@seudominio.com.br>` |
| `APP_URL` | Endereço público do site, sem barra no fim, em https; monta os links `APP_URL/?redefinir-senha=<token>`, `?verificar-email=`, `?newsletter-confirmar=` e `?newsletter-descadastrar=` |
| `CPF_HMAC_KEY` | Chave secreta do HMAC do CPF (longa e aleatória; nunca trocar depois de usada) |
| `ORIGENS_PERMITIDAS_EXTRA` | Origens https extras permitidas, separadas por vírgula (opcional) |
| `WHATSAPP_*` | WhatsApp oficial direto na Cloud API da Meta, com número novo dedicado (sem provedor): token, phone number ID/WABA, segredos, templates, números e cron — nomes completos no [`.env.example`](.env.example) e o guia em [`../docs/whatsapp-oficial.md`](../docs/whatsapp-oficial.md). Sem elas, nenhum WhatsApp sai e a outbox registra `nao_enviado_configuracao` |

Em produção (`NODE_ENV=production`) a subida é *fail-closed*: sem
`DATABASE_URL` com SSL (o conjunto `DB_*` local não vale, e
`sslmode=disable` é recusado), sem `CPF_HMAC_KEY` de pelo menos 32
caracteres ou sem `APP_URL` em https, o servidor **não sobe** e o log
diz o motivo (só nomes de variáveis). Sem `RESEND_API_KEY`/
`EMAIL_FROM` ele sobe e avisa alto no log: a loja funciona, mas
nenhum e-mail sai — e as respostas dizem isso sem fingir envio.
Fora de produção, nada disso bloqueia o desenvolvimento.

> ⚠️ **No Render, defina `NODE_ENV=production`.** Sem isso, o cookie de
> sessão sai sem a proteção `secure` e com `SameSite=Lax`, o que enfraquece
> e pode até quebrar o login entre o site (Vercel) e a API (Render), que
> são domínios diferentes.

## Endpoints

### Públicos e autenticação

| Método e rota | Descrição |
| --- | --- |
| `GET /` | Confirma que a API está respondendo |
| `GET /health` | Verifica API + banco; responde `503` se o banco estiver fora |
| `POST /api/newsletter` | Assinar a newsletter (`nome`, `email`, `whatsapp` e `preferencia` opcionais), com **confirmação por e-mail (double opt-in)**: responde `202` genérico igual para e-mail novo, pendente, confirmado ou descadastrado, com `{ mensagem, status: 'aguardando_confirmacao', envio_disponivel }`. Sem envio configurado, `envio_disponivel: false` e a inscrição fica pendente, sem fingir envio |
| `POST /api/newsletter/confirmar` | Confirma a inscrição com `{ token }` do link `?newsletter-confirmar=<token>` (48h, uso único); token inválido/vencido responde `400` genérico |
| `POST /api/newsletter/descadastrar` | Descadastrar com `{ token }` do link `?newsletter-descadastrar=<token>`; depois disso o token morre e assinar de novo exige confirmar outra vez |
| `POST /api/auth/register` | Cadastro de **cliente** (`nome`, `cpf`, `email`, `whatsapp`, `senha`); já cria a sessão e dispara a verificação de e-mail. Devolve `{ mensagem, cliente, verificacao_email: { status: 'pendente', enviado } }` — `enviado` só é `true` se o Resend aceitou. Duplicidade de CPF **ou** e-mail responde o mesmo `409` genérico com `codigo: 'cadastro_nao_concluido'` (anti-enumeração). Qualquer `role` enviado é ignorado |
| `POST /api/auth/verificar-email` | Verifica o e-mail com `{ token }` do link `?verificar-email=<token>` (24h, uso único, sem exigir login); inválido/usado/vencido responde `400` genérico |
| `POST /api/auth/reenviar-verificacao-email` | Logado: reenvia o link de verificação; devolve `{ mensagem, email_verificado, enviado }` honesto sobre o envio. Já verificado não envia nada |
| `POST /api/auth/login` | Login único de cliente, funcionário, dono e veterinário, com `email` e `senha`; devolve `cliente` com `role`, `email_verificado`, `veterinario_id` e `veterinario` (`{ id, nome, especialidade, modalidade, crmv, whatsapp, link_teleconsulta_padrao }` no papel veterinário, `null` nos demais). Conta funciona sem verificar o e-mail |
| `GET /api/auth/me` | Conta logada: `{ cliente: { id, full_name, email, whatsapp, role, email_verificado, veterinario_id, veterinario } }` |
| `POST /api/auth/logout` | Encerra a sessão |
| `POST /api/auth/excluir-conta` | Cliente logado exclui a própria conta com `{ senha }`: anonimiza os dados pessoais, cancela pedidos aguardando e agendamentos futuros, derruba sessões e impede novo login; histórico de compras/atendimentos fica sem dado pessoal (ver retenção). Equipe recebe `403` |
| `POST /api/auth/esqueci-senha` | Pede o link de redefinição por e-mail (`email`); responde **sempre** a mesma mensagem genérica, exista a conta ou não. O link vale por 1 hora, é de uso único e um pedido novo invalida os anteriores |
| `POST /api/auth/redefinir-senha` | Troca a senha com `{ token, nova_senha }` (mesma regra do cadastro); encerra todas as sessões da conta |
| `GET /api/produtos` | Vitrine: só produtos publicados com preço (inclui indisponível, para mostrar esgotado). Equipe logada vê todos |
| `GET /api/servicos` | Vitrine de serviços: `{ servicos: [...] }` só com os ativos, ordenados por `ordem` e `id` |
| `GET /api/veterinarios` | Veterinários para a consulta: `{ veterinarios: [{ id, nome, especialidade, valor_consulta_centavos, ativo, ordem, modalidade, horarios, crmv }] }` só com os ativos, ordenados por `ordem` e `nome`. Nunca expõe `whatsapp` nem `link_teleconsulta_padrao`. `modalidade`: `presencial`/`teleconsulta`/`ambos`; `horarios`: grade dia→horas (`{"1":[8,9]}`, 1 = segunda … 6 = sábado; `{}` = grade padrão seg–sáb 08:00–17:00) |
| `GET /api/whatsapp/webhook` | Verificação do webhook da Meta (`hub.mode`/`hub.verify_token`/`hub.challenge`) |
| `POST /api/whatsapp/webhook` | Eventos da Meta sobre o corpo bruto, com assinatura `X-Hub-Signature-256` conferida pelo `WHATSAPP_APP_SECRET` (sem o segredo, `403` sem processar). Deduplica por evento, atualiza o status da outbox e o botão **Confirmar presença** confirma a consulta |
| `POST /api/whatsapp/processar` | Cron externo: processa lembretes e fila agora. Exige o header `x-dengo-cron-secret` = `WHATSAPP_CRON_SEGREDO` (sem a variável, `503`; segredo errado, `403`) |
| `POST /api/confirmacao-presenca` | Confirma presença pelo link do site com `{ token }` assinado e expirável (botão URL do lembrete de 24h); idempotente, token inválido `400`, expirado `410` |
| `GET /api/teleconsulta/:token` | Botão **Entrar na teleconsulta**: redireciona `302` para o link efetivo mais recente; sem link cadastrado responde JSON honesto, token expirado `410` |
| `GET /api/entregas/config` | Configuração da loja: `{ retirada: { ativa, orientacao }, whatsapp_loja, frete: { base_centavos, por_km_centavos } }` |
| `POST /api/entregas/cotar` | Simula o frete local por quilômetro (`{ cep }`, só endereço confirmado em Salvador/BA): `{ atende: true, frete_centavos, prazo_min, distancia_km, frete, origem, endereco }` ou `{ atende: false, erro, codigo }` com `cep_formato` (400), `cep_nao_encontrado` (404), `cep_fora_salvador` (200, oferece Correios) ou `cep_consulta_indisponivel`/`cep_rota_indisponivel` (503) |
| `GET /api/cep/:cep` | Consulta o CEP real: `{ cep, cep_formatado, rua, bairro, cidade, uf }` ou `{ erro, codigo }` (`cep_formato` 400, `cep_nao_encontrado` 404, `cep_consulta_indisponivel` 503) |
| `POST /api/entregas/correios/cotacao` | Cota o envio nacional (`{ cep_destino, itens }`): `{ integracao_configurada: true, opcoes: [{ servico: PAC\|SEDEX, preco_centavos, prazo_dias_uteis, data_prevista }] }` via Frenet (só Correios PAC/SEDEX) ou erro honesto `503/422 { erro, codigo, integracao_configurada: false }` sem preço inventado |
| `GET /api/loja/identidade` | Identidade pública da loja: `{ nome, whatsapp, logo_url }` (WhatsApp só dígitos com DDI) |

### Cliente (Clube Dengo)

| Método e rota | Descrição |
| --- | --- |
| `POST /api/pets` | Cadastra pet (`nome`, `especie` Cachorro/Gato/Outro, `raca`, `sexo`, `data_nascimento`, `peso_kg`, `informacoes_saude`, `foto_url`, `avatar_modelo`); teto de **10 pets ativos** por conta (`409` ao passar) |
| `GET /api/pets` | Meus pets ativos (`?incluir_arquivados=true` inclui arquivados) |
| `GET /api/pets/:id` | Um pet meu (de outra pessoa responde `404`) |
| `PATCH /api/pets/:id` | Edita um pet meu, incluindo trocar/remover a foto (`foto_url`: data URL JPEG/PNG/WebP de até ~300 KB, conferida por magic bytes e dimensões — não só pelo prefixo —, ou `null`) e o modelo de avatar por raça (`avatar_modelo` da lista conhecida, ou `null`); foto real tem prioridade na exibição |
| `DELETE /api/pets/:id` | Arquiva o pet (não apaga o histórico) |
| `GET /api/agendamentos/disponibilidade?servico=&data=AAAA-MM-DD` | Público: inícios 08:00–17:00 (seg–sáb, America/Bahia) com `ocupado` por serviço; domingo devolve lista vazia com aviso; sem dados de clientes/pets. Na Consulta veterinária, `&veterinario_id=` mostra só a grade daquele veterinário no dia, `ocupado` só pelas consultas dele (dia fora da grade: lista vazia com aviso; inexistente `404`, inativo `409`) |
| `POST /api/agendamentos` | Agenda (`pet_id`, `servico`, `data_hora` ISO, `observacoes`, `lembretes_whatsapp` opcional); nasce `aguardando_confirmacao`, guarda a foto do preço em `valor_servico_centavos` e respeita o teto de **10 agendamentos futuros ativos** por conta (`409`). Consulta veterinária leva `veterinario_id` (obrigatório havendo veterinário ativo) e grava a foto do valor dele em `valor_consulta_centavos`. Horário precisa estar na grade do veterinário (fora da grade, `400`); veterinário `ambos` exige `modalidade_consulta` (`presencial`/`teleconsulta`), fixa pode omitir e incompatível responde `400`; mesmo veterinário no mesmo horário responde `409`. `lembretes_whatsapp: true` só grava na Consulta veterinária (consentimento dos lembretes 24h/1h, com carimbo; padrão `false`, outro tipo responde `400`) e a resposta traz `link_teleconsulta_efetivo` (só teleconsulta), `presenca_confirmada_em/via` e `lembretes_whatsapp_consentidos` |
| `GET /api/agendamentos` | Meus agendamentos (filtro opcional `?status=`), com `veterinario_id`, `veterinario_nome`, `valor_consulta_centavos`, `valor_servico_centavos`, `modalidade_consulta`, `link_teleconsulta`, `link_teleconsulta_efetivo`, `presenca_confirmada_em/via` e `lembretes_whatsapp_consentidos` |
| `PATCH /api/agendamentos/:id/cancelar` | Cancela até 2 horas antes; lembretes de WhatsApp pendentes são cancelados junto |
| `POST /api/agendamentos/:id/confirmar-presenca` | Confirma presença na consulta (botão do Clube); idempotente, de outra pessoa `404`, consulta encerrada `409`. Gera alertas internos e avisos de WhatsApp uma vez só |
| `GET /api/clinico/pets/:petId` | Ficha clínica do meu pet: `{ pet, prontuarios, receitas, arquivos }`. Só o tutor dono: funcionário/dono/veterinário `403`, pet de outra pessoa `404` |
| `GET /api/clube/pets/:petId/prontuario` | Linha do tempo única do prontuário do meu pet: `{ pet, itens, grupos }`, itens ordenados por `data` desc e `grupos` com um bloco por atendimento/consulta reunindo prontuário, receita, arquivo de receita e exames/fotos vinculados (`atendimento_id`/`agendamento_id`); item sem vínculo aparece como grupo `avulso`. Também responde em `GET /api/clinico/pets/:petId/prontuario`. Só o tutor dono: funcionário/dono/veterinário `403`, pet de outra pessoa `404`. A receita estruturada traz `detalhes.impressao` (paciente, tutor, veterinário com especialidade/CRMV quando cadastrado e `assinatura_url` quando enviada, loja nome/WhatsApp, data, medicamentos e orientações) |
| `GET /api/clube/arquivos/:id/download` | Baixa o arquivo clínico do meu pet (binário, `Content-Disposition: attachment`); de outro tutor `404`. Também responde em `GET /api/clinico/arquivos/:id/download` |
| `GET /api/notificacoes` | Minhas notificações (área do coração), mais recentes primeiro, até 50: `{ notificacoes: [{ id, tipo, titulo, mensagem, lida, created_at }], nao_lidas }`. Só cliente: deslogado `401`, equipe `403` |
| `PATCH /api/notificacoes/:id/lida` | Marca uma notificação minha como lida: `{ ok: true, nao_lidas, notificacao }`; de outra pessoa ou inexistente, `404` |
| `PATCH /api/notificacoes/marcar-todas-lidas` | Marca todas as minhas como lidas: `{ ok: true, nao_lidas: 0 }` |
| `POST /api/pedidos` | Cria pedido da loja (ver fluxo abaixo); nasce `aguardando_confirmacao`. Aceita **chave de idempotência** (cabeçalho `Idempotency-Key` ou campo `chave_idempotencia`, 8–120 caracteres): repetir com a mesma chave devolve `200 { idempotente: true, pedido }` com o pedido original, sem duplicar. Teto de **5 pedidos aguardando confirmação** por conta (`409`) |
| `GET /api/pedidos` | Meus pedidos, mais recentes primeiro |
| `GET /api/pontos` | Meus pontos do Clube: `{ pontos: { saldo, pendentes, pendentes_detalhe, regra, historico } }`. Regra da dona: **1 ponto por R$ 1** (arredondando para baixo; R$ 377,44 = 377 pontos) e 100 pontos = R$ 10 de desconto, mas o ponto **só soma no `saldo` quando concluído** — compra concluída (sobre o total), consulta concluída (sobre o valor guardado) e qualquer outro serviço concluído (pela foto do preço guardada no agendamento, `valor_servico_centavos`; agendamento antigo sem foto usa a tabela/porte), uma única vez por pedido/agendamento (migrações `013`/`014`/`015`). Editar o preço de um serviço não muda agendamento já feito. Antes de concluir, fica em `pendentes`/`pendentes_detalhe` (origem `compra`/`consulta`/`servico`, descrição, pontos e status), sem somar. O histórico traz `pedido_id`/`agendamento_id` conforme a origem. Só papel `cliente` (dono/funcionário `403`, deslogado `401`) |
| `GET /api/pedidos/:id` | Um pedido meu (de outra pessoa responde `404`) |
| `PATCH /api/pedidos/:id/cancelar` | Cancela só antes de a loja confirmar; depois, `409` orientando falar com a loja |
| `GET /api/preferencias-comunicacao` | Minhas preferências de ofertas: `{ preferencias: { ofertas_email, ofertas_whatsapp, atualizado_em } }`. **Opt-in (LGPD): as duas nascem `false`** e `atualizado_em` é `null` até o cliente mexer (migração `011`) |
| `PATCH /api/preferencias-comunicacao` | Salva as minhas preferências: corpo `{ ofertas_email?: boolean, ofertas_whatsapp?: boolean }` (pelo menos um, booleano de verdade; outro campo — inclusive `id`/`customer_id` — responde `400`). Altera sempre a conta da sessão e devolve `{ mensagem, preferencias }` como no GET. Só papel `cliente` (dono/funcionário `403`, deslogado `401`) |

Regras de agendamento: segunda a sábado, inícios de hora em hora das
08:00 às 17:00 no fuso **America/Bahia** (horário sem fuso é lido como
horário de Salvador), um agendamento ativo por horário (consulta com
veterinário é única por veterinário+horário; os demais, por
serviço+horário; conflito responde `409`, garantido também por
índices únicos parciais no banco). Serviços: Banho, Tosa, Banho e tosa, Tosa higiênica,
Hidratação e estética, Consulta veterinária (aceita o nome antigo
"Atendimento veterinário"), Vacinação, Creche/Day Care e
Adestramento. Táxi Pet e Hospedagem ficam para depois. Na Consulta
veterinária, havendo veterinário ativo cadastrado, o cliente escolhe
o veterinário (`veterinario_id`, da vitrine `GET /api/veterinarios`)
e o agendamento guarda o valor dele na hora de agendar; sem nenhum
veterinário ativo, a consulta agenda sem veterinário.

**Fluxo do pedido.** O cliente envia
`{ itens: [{ produto_id, quantidade }], recebimento, endereco, pagamento, observacoes }`,
com `recebimento` `retirada` ou `entrega`, `endereco`
(`cep`, `rua`, `numero`, `complemento`, `bairro`, `cidade`) obrigatório
só na entrega e `pagamento` `pix_apos_confirmacao` ou
`pagar_na_retirada` (este último só na retirada). O servidor **ignora
preços enviados pelo navegador**: busca os produtos publicados no
banco, confere `disponivel`/estoque e calcula `subtotal_centavos`,
`frete_centavos` e `total_centavos`. Retirada é grátis (se estiver
ativa; desativada responde `409`); entrega é cotada pelo servidor por
quilômetro (base + valor por km a partir do Shopping Barra, só endereço
confirmado em Salvador/BA), grava `distancia_entrega_km`, responde `422`
fora de Salvador/CEP inexistente e `503` se a consulta/rota falhar, sem
criar o pedido. Envio nacional: `metodo_envio` `correios_pac`/`correios_sedex`
com `endereco_envio` completo; o servidor recalcula a cotação no provedor
(Frenet) e grava o snapshot do envio. Os itens guardam uma foto do produto (nome, marca,
tamanho/volume e preço unitário). Máximo de 50 itens distintos e 99
unidades por produto.

**Status e estoque.** O pedido nasce `aguardando_confirmacao` **sem
reservar estoque**. A equipe move por
`confirmado → preparando → pronto_retirada` (retirada) ou
`saiu_entrega` (entrega) `→ concluido`, ou `recusado`/`cancelado` nos
pontos permitidos; transição inválida responde `409`. **Confirmar
baixa o estoque uma única vez**, em transação com trava nas linhas:
se faltar estoque de qualquer item, responde `409`, nada é baixado e o
pedido continua aguardando. Recusar não mexe no estoque; cancelar
depois da confirmação **devolve** o estoque, também uma única vez (a
coluna `estoque_baixado` é a trava). O campo `disponivel` do produto é
a escolha manual da equipe e não é alterado pela baixa/devolução:
comprar exige `disponivel = true` **e** estoque suficiente, então
estoque zerado bloqueia novos pedidos sem apagar o "tem/não tem"
cadastrado.

**Pagamento e WhatsApp.** Não há cobrança online nesta fase: o
pagamento é Pix após a loja confirmar ou pagar na retirada. O pedido
chega ao WhatsApp da loja (`whatsapp_loja`, padrão `5574981119595`) por
um **link `wa.me` aberto pelo cliente** depois de enviar o pedido, com
o resumo da compra. Já os **lembretes de consulta** (24h com botão
Confirmar presença e 1h de informação) e os **avisos de presença
confirmada** vão pela API oficial, com consentimento do tutor e
outbox auditável — ver [`../docs/whatsapp-oficial.md`](../docs/whatsapp-oficial.md).
Sem credenciais configuradas, nada sai e a fila registra o motivo.

### Veterinário (área própria)

Só o papel `veterinario` vinculado entra; ele só enxerga a própria
agenda, os próprios pacientes e os próprios documentos. Acesso
cruzado responde `404`, papel errado `403`, sem login `401`.

| Método e rota | Descrição |
| --- | --- |
| `GET /api/veterinario/perfil` | `{ veterinario }` com whatsapp, crmv, link padrão e `assinatura_url`/`assinatura_disponivel` (prévia só do próprio veterinário) |
| `PATCH /api/veterinario/perfil` | Edita `{ link_teleconsulta_padrao?, whatsapp?, assinatura_url? }` (link só https ou `null`; WhatsApp válido com DDD, sincroniza a conta; assinatura é data URL PNG/JPG/WebP de até cerca de 300 KB conferida por magic bytes, `null`/vazio remove — só o próprio veterinário altera a dele) |
| `DELETE /api/veterinario/perfil/assinatura` | Remove a própria assinatura |
| `GET /api/veterinario/agenda?status=&de=&ate=` | Minhas consultas com pet e tutor, `link_teleconsulta_efetivo`, presença e consentimento |
| `PATCH /api/veterinario/agenda/:id/status` | Muda o status da minha consulta (mesmas transições/pontos/notificação/auditoria da Central; cancelar/concluir cancela lembretes pendentes) |
| `PATCH /api/veterinario/agenda/:id/link-teleconsulta` | `{ link_teleconsulta }` https ou `null`, só na minha teleconsulta |
| `GET /api/veterinario/pacientes` | Meus pacientes com tutor, `total_consultas`, `ultima_consulta_em` e `proxima_consulta_em` |
| `GET /api/veterinario/pacientes/:petId` | `{ paciente, consultas, prontuarios, receitas, arquivos }` (só os meus documentos, com observação interna); pet que nunca consultei responde `404` |
| `POST /api/veterinario/pacientes/:petId/prontuarios` | Cria o prontuário da consulta (`appointment_id` meu e do pet; um por consulta, duplicado `409`). Notifica o tutor |
| `PATCH /api/veterinario/prontuarios/:id` | Edita gravando revisão com a foto anterior, `versao` sobe; sem DELETE |
| `POST /api/veterinario/pacientes/:petId/receitas` | Cria receita (`appointment_id`/`agendamento_id` **ou** `atendimento_id`/`prontuario_id` do meu paciente, `orientacoes_gerais`, `itens` de 1 a 30). Notifica o tutor |
| `PATCH /api/veterinario/receitas/:id` | Edita com revisão e `versao`; sem DELETE |
| `POST /api/veterinario/pets/:petId/receitas-arquivo` | Envia receita como arquivo: `{ titulo?, data? (AAAA-MM-DD ou ISO), arquivo_nome, mime_tipo, conteudo_base64, atendimento_id?, agendamento_id?, receita_id? }` (também aceita `nome_original`/`mime_type`/`data_documento` e o caminho `/pacientes/:petId/receitas-arquivo`). JPEG/PNG/WebP/PDF por magic bytes, até 5 MiB, só paciente meu; vínculo de outro pet/veterinário `404`, contraditório `400`, sem vínculo fica avulso. Notifica o tutor (`receita_disponivel`) e responde `201 { arquivo, receita_arquivo }` |
| `POST /api/veterinario/pacientes/:petId/arquivos` | Envia arquivo clínico (`titulo`, `nome_original`/`arquivo_nome`, `mime_type`/`mime_tipo`, `conteudo_base64`, `categoria?` `arquivo`/`exame`/`foto`/`receita`, `data?`, `appointment_id?`/`agendamento_id?`, `prontuario_id?`/`atendimento_id?`, `receita_id?`): JPEG/PNG/WebP/PDF conferido por magic bytes, até 5 MiB. Notifica o tutor |
| `GET /api/veterinario/pets/:petId/prontuario` | Linha do tempo única do meu paciente: `{ pet, itens, grupos }` (mesmo formato do Clube, mais revisões e o campo interno do prontuário; também em `/pacientes/:petId/prontuario`). Pet que nunca consultei responde `404` |
| `GET /api/veterinario/arquivos/:id/download` | Baixa o meu arquivo clínico; de outro veterinário `404` |
| `GET /api/veterinario/alertas` | Meus alertas internos (`?nao_lidas=true` filtra) |
| `PATCH /api/veterinario/alertas/:id/lida` | Marca o meu alerta como lido |

### Equipe — Central do lojista (dono e funcionário)

| Método e rota | Quem | Descrição |
| --- | --- | --- |
| `GET /api/admin/agendamentos?status=&data=` | dono e funcionário | Agenda com pet, contato do tutor, veterinário/valor/modalidade da consulta, `link_teleconsulta`/`link_teleconsulta_efetivo`, `presenca_confirmada_em/via` e consentimento de lembretes; `data` é um dia `AAAA-MM-DD` em Salvador **ou** período `de`/`ate` (não os dois). Paginada (ver abaixo), padrão 100/página |
| `PATCH /api/admin/agendamentos/:id/status` | dono e funcionário | Muda o status pelas transições válidas (aguardando → confirmado/cancelado; confirmado → concluído/cancelado; concluído/cancelado são finais, tentativa responde `409`). Concluir qualquer serviço (consulta ou outro) credita os pontos do Clube na mesma transação (migração `014`); antes de concluir, os pontos ficam só pendentes |
| `POST /api/produtos` | dono e funcionário | Cadastra produto/variação (ver modelo abaixo) |
| `PATCH /api/produtos/:id` | dono e funcionário | Edita produto/variação |
| `GET /api/admin/funcionarios` | só dono | Lista funcionários (ativos e inativos), paginada e com período `de`/`ate` |
| `POST /api/admin/funcionarios` | só dono | Cria funcionário (`nome`, `email`, `whatsapp`, `senha` inicial, `cpf` opcional) |
| `PATCH /api/admin/funcionarios/:id` | só dono | `{ ativo: true/false }`; desativar apaga as sessões e impede login enquanto inativo. Não desativa a si mesmo nem contas que não são de funcionário |
| `GET /api/admin/clientes` | só dono | Clientes com quantidade de pets ativos e `email_verificado`, paginada e com período `de`/`ate`; conta anonimizada não aparece |
| `GET /api/admin/pets` | só dono | Pets com o tutor de cada um, paginada e com período `de`/`ate` |
| `GET /api/admin/pedidos?status=` | dono e funcionário | Pedidos da loja, com cliente, itens, endereço e totais, paginada e com período `de`/`ate` |
| `GET /api/admin/auditoria?acao=&entidade=&de=&ate=` | só dono | Trilha de auditoria da equipe, mais recentes primeiro e paginada: `{ registros: [{ id, ator_id, ator_nome, ator_papel, acao, entidade, entidade_id, detalhes, descricao_humana, detalhe_humano, created_at }], paginacao }`. `descricao_humana`/`detalhe_humano` são o texto pronto para a tela (ex.: "Funcionário desativado" / "Acesso desativado."), sem JSON cru nem dado pessoal; os campos antigos continuam |
| `PATCH /api/admin/clientes/:id/nome` | dono e funcionário | Sempre `403`: só o próprio cliente altera o nome dele, em `PATCH /api/perfil/nome` |
| `PATCH /api/admin/pedidos/:id/status` | dono e funcionário | Muda o status pelas transições válidas, com baixa/devolução de estoque (ver fluxo acima) |
| `GET /api/admin/servicos` | dono e funcionário | Todos os serviços (inclusive inativos), na ordem da vitrine |
| `POST /api/admin/servicos` | só dono | Cadastra serviço (`nome` obrigatório e único — repetido responde `409`); ver modelo abaixo |
| `PATCH /api/admin/servicos/:id` | só dono | Edita serviço (nome, espécie, cobrança, preços, duração, ordem, ativo, foto `imagem_url`); funcionário recebe `403` |
| `GET /api/admin/veterinarios` | dono e funcionário | Todos os veterinários (inclusive inativos), na ordem da vitrine. Dona vê `whatsapp`/`crmv`/`link_teleconsulta_padrao`/`acesso`; funcionário vê o cadastro operacional com `crmv`, sem whatsapp/link/acesso |
| `POST /api/admin/veterinarios` | só dono | Cadastra veterinário (`nome`, `especialidade` e `valor_consulta_centavos` inteiro maior que zero obrigatórios; `ativo`/`ordem`/`modalidade`/`horarios`/`whatsapp`/`crmv`/`link_teleconsulta_padrao` opcionais — padrão presencial e grade padrão `{}`); funcionário recebe `403` |
| `PATCH /api/admin/veterinarios/:id` | só dono | Edita veterinário (nome, especialidade, valor da consulta, modalidade, grade de horários, ordem, ativo, whatsapp, crmv, link padrão — inclusive reativar); funcionário recebe `403` |
| `DELETE /api/admin/veterinarios/:id` | só dono | Desativa o veterinário (não apaga: preserva o histórico de consultas); funcionário recebe `403` |
| `POST /api/admin/veterinarios/:id/acesso` | só dono | Cria o acesso do veterinário (`{ email, senha, whatsapp? }`, nome do cadastro, e-mail verificado, WhatsApp obrigatório do corpo ou do cadastro); já havendo acesso ou e-mail, `409` |
| `PATCH /api/admin/veterinarios/:id/acesso` | só dono | `{ ativo }`; desativar apaga as sessões na hora |
| `POST /api/admin/veterinarios/:id/acesso/redefinir-senha` | só dono | `{ senha }`; apaga as sessões |
| `PATCH /api/admin/agendamentos/:id/link-teleconsulta` | só dono | Link da teleconsulta de uma consulta (`https` ou `null`); funcionário `403` |
| `GET /api/admin/clinico/pets/:petId` | só dono | Ficha clínica completa, **com** observação interna; funcionário `403` |
| `GET /api/admin/clinico/arquivos/:id/download` | só dono | Baixa arquivo clínico; funcionário `403` |
| `GET /api/admin/alertas` | dono e funcionário | Alertas internos (funcionário vê os da equipe; dona vê também os dela) |
| `PATCH /api/admin/alertas/:id/lida` | dono e funcionário | Marca alerta visível como lido |
| `GET /api/admin/whatsapp/status` | dono e funcionário | `{ configurado, faltando, fila: { pendentes, falhas, nao_enviados, por_status }, ultimas_mensagens }` com números mascarados e nenhum segredo |
| `GET /api/admin/whatsapp/mensagens` | só dono | Últimas mensagens da outbox, números mascarados |
| `GET /api/admin/entregas/config` | dono e funcionário | Configuração completa: retirada, WhatsApp e frete (`base_centavos`, `por_km_centavos`, `loja_latitude`, `loja_longitude`) |
| `PATCH /api/admin/entregas/config` | só dono | Altera parcial: `{ ativa, orientacao, whatsapp_loja, frete_base_centavos, frete_por_km_centavos, loja_latitude, loja_longitude }` (centavos inteiros 0–100000; funcionário recebe `403`) |
| `PATCH /api/admin/entregas/retirada` | só dono | Endereço antigo da configuração (`{ ativa, orientacao, whatsapp_loja }`); delega para o mesmo tratador de `/config` |
| `GET /api/admin/entregas/areas` | dono e funcionário | Áreas de entrega legadas (não entram mais na cotação) |
| `POST /api/admin/entregas/areas` | só dono | Cadastra área legada (`nome`, `prefixo_cep` de 1 a 8 dígitos, `frete_centavos`, `prazo_min`, `ativo`) |
| `PATCH /api/admin/entregas/areas/:id` | só dono | Edita área legada (funcionário recebe `403`) |
| `DELETE /api/admin/entregas/areas/:id` | só dono | Apaga a área legada (pedidos antigos guardam o frete cobrado) |
| `GET /api/admin/resumo` | só dono | Números do negócio (formato abaixo) |

**Paginação e período das listas da equipe.** `clientes`, `pets`,
`funcionarios`, `pedidos`, `agendamentos` e `auditoria` aceitam
`pagina` (a partir de 1) e `por_pagina` (padrão 50, teto 100;
agenda padrão 100, teto 200; pedir acima do teto ajusta para o
teto) e período `de`/`ate` em `AAAA-MM-DD` no fuso de Salvador,
inclusivo nos dois extremos e com no máximo 366 dias. A resposta
mantém a chave de sempre (`clientes`, `pedidos`...) e ganha
`paginacao: { pagina, por_pagina, total, total_paginas }`. Sem
parâmetro nenhum, volta a primeira página com o padrão da lista —
o front atual continua funcionando. Parâmetro inválido responde
`400`.

**Trilha de auditoria.** Confirmar/cancelar/avançar pedido e
agendamento, criar/editar produto (com preço de/para), criar/
editar/desativar serviço e veterinário, criar/ativar/desativar
funcionário, áreas de entrega, configuração da loja (frete de/
para) e anonimização de conta gravam em `audit_log` quem fez
(conta e papel), a ação, a entidade e detalhes mínimos — nunca
dado pessoal. Só o dono lê, em `GET /api/admin/auditoria`.
Gravar é melhor esforço: se a tabela ainda não existir, a ação
principal não quebra.

**Papéis e permissões.** O login é único e o front redireciona pelo
`role`: `cliente` → Clube Dengo, `funcionario` → área do funcionário,
`dono` → área do dono, `veterinario` → área do veterinário (não é
equipe da loja: não entra na Central nem no Clube). Funcionário cuida da agenda e dos produtos, mas
**não altera preço nem publica** — se ele enviar `preco_centavos` ou
`publicado`, a API responde `403` (nunca ignora em silêncio) e o produto
fica aguardando o dono precificar. Preço só o dono altera, e publicar
exige preço definido (`400` sem preço). Conta desativada não entra e
perde as sessões na hora.

**Modelo de produto/variação.** Campos: `nome`, `marca`, `categoria`,
`para` (`caes`, `gatos` ou `caes_e_gatos`), `tamanho_volume` (texto,
ex.: `1kg`, `500ml`), `descricao`, `preco_centavos` (inteiro em
centavos: `8990` = R$ 89,90), `imagem_url` (URL `https://` válida
ou caminho do próprio site, ex.: `img/racao.jpg`; `http://` é
recusado — produto antigo com imagem `http://` já gravada continua
exibido, só não dá para gravar outra assim; upload de arquivo fica
para depois), `disponivel` (tem/não tem), `estoque`
(quantidade **desta variação**) e `publicado`. Cada linha pode
representar uma variação — a mesma ração em 1kg e em 3kg são duas
linhas, cada uma com seu estoque; agrupar variações sob um produto pai
fica para uma fase futura.

**Modelo de serviço.** Campos: `nome` (único), `descricao`, `especie`
(`caes`, `gatos` ou `caes_e_gatos`; padrão `caes_e_gatos`),
`cobrado_por` (`atendimento`, `diaria` ou `sessao`; padrão
`atendimento`), `preco_pequeno_centavos`, `preco_medio_centavos` e
`preco_grande_centavos` (preço por porte em centavos; `null` = porte
não atendido), `preco_fixo_centavos` (preço fixo, com `a_partir_de`
`true` quando é "a partir de", como a consulta e a vacinação),
`duracao_min`
(minutos, pode ser `null`, como na creche), `ativo` (inativo some da
vitrine pública), `ordem` (posição na vitrine) e `imagem_url` (foto
do serviço, na lateral do cartão da página principal; migração
`010-servico-foto.sql`). A foto aceita URL `https://` válida ou data
URL de imagem JPEG/PNG/WebP em base64 de até cerca de 400 mil
caracteres (como a foto do pet — por isso só `/api/pets` e
`/api/admin/servicos` têm teto de JSON maior que 10kb); qualquer
outro valor (`http://`, `javascript:`, `data:text` etc.) responde
`400`. No `PATCH`, `imagem_url` ausente mantém a foto atual e
`null` (ou texto vazio) explícito remove a foto. Sem foto, a vitrine
e a lista da equipe devolvem `imagem_url: null` — o seed dos 9
serviços não traz foto fictícia. O seed da migração
004 traz os 9 serviços com a tabela aprovada: banho, tosa, banho e
tosa, tosa higiênica e hidratação para cães, com preço por porte;
consulta (a partir de R$ 100) e vacinação (a partir de R$ 80) para
cães e gatos; creche por diária, com preço por porte; e adestramento
por sessão, R$ 100 para todos os portes. Serviço é preço: só o dono cria e edita, o
funcionário só vê a lista da equipe.

**Formato do resumo** (`GET /api/admin/resumo`):

```json
{
  "resumo": {
    "agendamentos_por_status": {
      "aguardando_confirmacao": 0,
      "confirmado": 0,
      "concluido": 0,
      "cancelado": 0
    },
    "agendamentos_hoje": 0,
    "total_clientes": 0,
    "pets_ativos": 0,
    "produtos": {
      "publicados": 0,
      "indisponiveis": 0,
      "aguardando_preco": 0
    },
    "pedidos": {
      "pendentes": 0,
      "total": 0,
      "por_status": {
        "aguardando_confirmacao": 0,
        "confirmado": 0,
        "preparando": 0,
        "pronto_retirada": 0,
        "saiu_entrega": 0,
        "concluido": 0,
        "recusado": 0,
        "cancelado": 0
      }
    }
  }
}
```

`agendamentos_hoje` conta os de hoje em Salvador, sem os cancelados.
`produtos.indisponiveis` conta os publicados desligados pela equipe ou
com estoque zerado. `pedidos.pendentes` é o que aguarda confirmação da
loja.

As rotas que alteram dados só aceitam requisições vindas das origens do
site (ver `config.js`: site oficial e GitHub Pages da Ellen em
produção — decisão registrada no código, remover quando ela parar de
usar o GitHub Pages —, `APP_URL` em https, extras de
`ORIGENS_PERMITIDAS_EXTRA` e localhost **só fora de produção**), têm
limite de tentativas e respondem sempre em
JSON, inclusive nos erros (400/401/403/404/409/413/422/500/503). Sem sessão
responde `401`; papel insuficiente, `403`; recurso de outra pessoa,
`404` (sem vazar que ele existe).

A sessão dura 7 dias, via cookie `httpOnly` chamado `dengo_session`; no
banco fica guardado apenas o hash do token. Cada conta pode ter no máximo
5 sessões ativas — ao passar disso, as mais antigas são encerradas. O
token de redefinição de senha segue a mesma ideia: no banco fica só o
hash SHA-256, com validade de 1 hora e uso único.

Resposta autenticada (e toda a `/api/auth`) leva
`Cache-Control: no-store`: nada de dado de conta em cache de
navegador ou intermediário.

Com `CPF_HMAC_KEY` configurada, o CPF não fica em texto no banco: o
cadastro grava o HMAC-SHA256 dos dígitos (que detecta duplicidade) e
os 4 últimos dígitos. Nenhuma rota
devolve o CPF completo; a lista de clientes do dono traz só
`cpf_mascarado` (ex.: `***.***.472-5`).

## Testes

```bash
npm test
```

Os testes usam o test runner do próprio Node (`node:test`), sobem a API
numa porta temporária com um banco falso e não precisam de PostgreSQL nem
de variáveis de ambiente. As APIs externas do frete (BrasilAPI/OSRM) são
mockadas via `buscarJson` injetado em `criarApp({ pool, buscarJson })` e
a Meta via `whatsappEnv`/`whatsappFetch` injetados — nenhum teste chama
rede de verdade.

## Estrutura

```
backend/
├── server.js          # sobe o servidor e cuida do encerramento gracioso
├── app.js             # monta o Express (fábrica testável: criarApp({ pool }))
├── config.js          # origens permitidas, porta e ambiente
├── database.js        # conexão com o PostgreSQL (pool)
├── testar-conexao.js  # teste manual de conexão com o banco
├── scripts/promover-dono.js  # promove uma conta a dono (fora do site)
├── scripts/migrar-cpf.js     # protege os CPFs em texto já cadastrados (uma vez)
├── db/schema.sql      # estrutura completa, para instalações novas
├── db/migrations/     # migrações para o banco que já está no ar
├── middleware/origem.js  # confere a origem das escritas
├── middleware/papel.js   # exige papel (cliente/funcionario/dono/veterinario)
├── utils/validacao.js # e-mail, CPF, WhatsApp e campos de texto
├── utils/cpf-protegido.js # HMAC do CPF e forma mascarada (LGPD)
├── utils/email.js     # envio pelo Resend (senha, verificação, newsletter)
├── utils/imagem.js    # foto data URL: magic bytes e dimensões
├── utils/paginacao.js # paginação e período das listas da equipe
├── utils/auditoria.js # trilha de auditoria da equipe
├── utils/configuracao-producao.js # fail-closed de produção
├── utils/agendamento.js  # serviços, horários e fuso de Salvador
├── utils/entrega.js   # CEP, configuração da loja (retirada/WhatsApp/frete)
├── utils/frete-km.js  # frete por km: BrasilAPI + OSRM, cache e conta
├── routes/auth.js
├── routes/newsletter.js
├── routes/pets.js
├── routes/preferencias-comunicacao.js # ofertas por e-mail/WhatsApp (opt-in)
├── routes/agendamentos.js
├── routes/produtos.js
├── routes/servicos.js # serviços com preços por porte (vitrine e dono)
├── routes/veterinarios.js # veterinários (vitrine, cadastro e acesso)
├── routes/veterinario.js  # área do veterinário, clínica e alertas
├── routes/whatsapp.js     # webhook, confirmação, teleconsulta e cron
├── utils/clinico.js       # link https, arquivo clínico e serializadores
├── utils/alertas-internos.js # alertas equipe/dona/veterinário
├── utils/whatsapp.js      # outbox, scheduler, tokens e webhook
├── utils/agendamento-status.js # status compartilhado Central/veterinário
├── routes/pedidos.js  # pedidos do cliente e da equipe, com estoque
├── routes/entregas.js # cotação por km, config da loja e áreas legadas
├── routes/admin.js    # agenda da equipe, funcionários e resumo
└── test/              # app/fase2/fase3/fase4/seguranca/frete-km/veterinarios.test.js e o banco falso
```

## Próximos passos (fases seguintes)

Seguindo o protótipo "Central do lojista", ainda **não** entraram nesta
fase e ficam para as próximas, nesta ordem sugerida:

- **Pagamento online**: Pix automático/cobrança no checkout (hoje é
  Pix após a confirmação ou pagar na retirada). O WhatsApp oficial
  dos lembretes/avisos já entrou (migração `016`); o pedido continua
  pelo link `wa.me` aberto pelo cliente.
- **Clientes e Clube/planos**: pontos, plano Premium e benefícios.
- **Configurações da loja**: horários e demais dados da loja (retirada
  e WhatsApp já entraram com os pedidos).
- **Upload de imagens** de produtos (hoje a foto é `imagem_url`).
- **Táxi Pet e Hospedagem** no agendamento (endereços e período).
- **Frontend dos links de e-mail**: ler `?redefinir-senha=`,
  `?verificar-email=`, `?newsletter-confirmar=` e
  `?newsletter-descadastrar=` na página inicial e chamar as rotas
  correspondentes (o backend já aceita os tokens), além de mostrar
  o status de verificação com reenvio, a exclusão de conta e a
  paginação das listas da equipe.
