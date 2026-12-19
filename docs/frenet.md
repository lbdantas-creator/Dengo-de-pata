# Frete nacional com a Frenet (Correios PAC/SEDEX)

Decisão da Ellen: o envio nacional da Dengo de Pata usa a
**Frenet** como provedor principal, no plano sem mensalidade,
usando o contrato da Frenet com os Correios e pagando por
etiqueta. No checkout só aparecem **Correios PAC** e
**Correios SEDEX** — outras transportadoras e serviços da
Frenet são filtrados pelo backend e não aparecem.

Sem a conexão feita (conta + token + CEP de origem), a
cotação responde **indisponível** com o motivo, sem preço
inventado. A retirada no Shopping Barra e a entrega local por
quilômetro em Salvador continuam funcionando normalmente.

## Passo a passo para a Ellen

1. **Criar a conta gratuita na Frenet** (site da Frenet,
   plano sem mensalidade). A conta é da loja; ninguém cria a
   conta nem aceita termos por código.
2. **Conferir os serviços Correios PAC e SEDEX** ativos na
   conta/painel da Frenet.
3. **Gerar/copiar o token da API** no painel da Frenet
   (dados cadastrais / chaves de acesso). O token é segredo:
   **nunca mandar no chat**, nunca colocar no GitHub.
4. **Colocar o token no Render** pelo painel do serviço do
   backend, na variável de ambiente chamada `FRENET_TOKEN`
   (só o nome vai no código; o valor vai direto no painel ou
   em campo seguro). Depois, reiniciar/republicar o serviço.
5. **Informar o CEP de origem** das postagens na Central do
   lojista, em Configurações de entrega → envio nacional
   (ativar, CEP de origem, dias de preparo e taxa de
   embalagem, se quiser). O CEP de origem não fica fixo no
   código: é o CEP de onde os pacotes realmente saem.
6. **Cadastrar peso e dimensões** de cada produto na Central
   (peso em gramas, altura/largura/comprimento em cm).
   Produto sem peso/medidas não cota — o site avisa em vez de
   chutar um valor.
7. **Testar a cotação**: simular uma compra para um CEP fora
   de Salvador e conferir PAC e SEDEX com preço e prazo;
   depois um pedido de teste e o código de rastreio na
   Central (a equipe informa o código, o cliente lê no
   pedido dele).
8. **Etiqueta e pagamento**: no plano sem mensalidade, a
   etiqueta é paga por envio, conforme as condições atuais
   da conta Frenet. Confira saldo/preço da etiqueta no painel
   da Frenet antes de postar — este documento não promete
   valor nenhum.

## Como o backend cota

- API oficial da Frenet (Frenet API – Shipping,
  docs.frenet.com.br): `POST https://api.frenet.com.br/shipping/quote`
  com o header `token` lido só da variável `FRENET_TOKEN`.
- O pacote é conservador: peso somado dos itens; dimensões
  empilhadas (maior comprimento, maior largura, soma das
  alturas), com mínimos de caixa e limites de peso/tamanho
  do PAC/SEDEX. Passou do limite ou faltou peso/medida: erro
  claro, sem cotação inventada.
- A resposta da Frenet é filtrada: só Correios PAC e Correios
  SEDEX, sem erro. Preço, prazo (mais os dias de preparo da
  Central) e data prevista são mapeados para o checkout.
- No fechamento do pedido o servidor **recalcula** a cotação
  (preço do navegador é ignorado) e grava o snapshot:
  provedor `frenet`, transportadora Correios, serviço
  PAC/SEDEX, frete, prazo/data, CEPs, peso e dimensões.
- Timeout e uma repetição segura em falha de rede; logs sem
  token e sem dado pessoal.

## Variáveis de ambiente (só nomes)

- `FRENET_TOKEN` — token da API da conta Frenet (obrigatório
  para cotar).
- `FRENET_API_BASE_URL` — opcional; padrão
  `https://api.frenet.com.br`.

## Alternativa futura: Correios direto

Se um dia a loja tiver CNPJ e contrato próprio com os
Correios (contrato a faturar, cartão de postagem e acesso ao
CWS), o provedor pode ser trocado na Central para
`correios_direto`, usando a API oficial de Preço/Prazo dos
Correios com as variáveis `CORREIOS_USUARIO`,
`CORREIOS_CODIGO_ACESSO`, `CORREIOS_CARTAO_POSTAGEM`,
`CORREIOS_CONTRATO` e `CORREIOS_DR` (códigos de serviço
configuráveis em `CORREIOS_CODIGO_PAC`/`CORREIOS_CODIGO_SEDEX`,
padrões documentados 38202/38210). Sem contrato e
credenciais, esse provedor responde aguardando
contrato/credenciais, também sem preço inventado. Detalhes
em `docs/correios.md`.
