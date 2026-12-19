# Envio nacional: Frenet (principal) x Correios direto

A Dengo de Pata vende para todo o Brasil com **Correios PAC**
e **Correios SEDEX**. Existem dois caminhos para cotar esse
frete, e o backend suporta os dois como provedores
configuráveis na Central:

## 1. Frenet — provedor principal (decisão da Ellen)

- Intermediador sem mensalidade, usando o contrato da Frenet
  com os Correios; paga-se por etiqueta.
- Não exige contrato próprio com os Correios.
- Conexão: conta da loja na Frenet + token da API na variável
  `FRENET_TOKEN` do servidor + CEP de origem na Central.
- Passo a passo completo em `docs/frenet.md`.

## 2. Correios direto — alternativa futura

- API oficial dos Correios (Preço + Prazo) com o contrato da
  própria loja.
- Exige CNPJ, contrato a faturar com os Correios, cartão de
  postagem e credenciais do CWS (usuário e código de acesso
  da API). A Ellen ainda não tem esse contrato.
- Variáveis (só nomes; valores só no servidor):
  `CORREIOS_USUARIO`, `CORREIOS_CODIGO_ACESSO`,
  `CORREIOS_CARTAO_POSTAGEM`, `CORREIOS_CONTRATO`,
  `CORREIOS_DR`, e opcionalmente `CORREIOS_CODIGO_PAC`
  (padrão documentado 38202), `CORREIOS_CODIGO_SEDEX`
  (padrão 38210) e `CORREIOS_API_BASE_URL`.
- Sem contrato/credenciais, o estado é
  `aguardando_contrato_credenciais` e nenhuma cotação é
  inventada. Nada de scraping do site dos Correios.

## Regras comuns aos dois provedores

- Só PAC e SEDEX dos Correios aparecem no checkout.
- Pacote conservador a partir do peso/dimensões cadastrados
  dos produtos (soma de peso, empilhamento de dimensões,
  mínimos de caixa e limites do serviço). Produto sem
  peso/medidas não cota.
- Cotação sempre no servidor; no pedido, recálculo no
  fechamento e snapshot gravado (provedor, transportadora,
  serviço, frete, prazo/data prevista, CEPs, peso/dimensões).
- CEP guardado só com dígitos; existência, cidade e UF são
  conferidas em consulta real (BrasilAPI). A entrega local
  por quilômetro é só para endereço confirmado em
  Salvador/BA; o envio nacional aceita CEP válido de todo o
  Brasil. CEP genérico sem endereço (ex.: 40000-001) é
  tratado como não encontrado.
- Erros de CEP com código estável para o site:
  `cep_formato`, `cep_nao_encontrado`, `cep_fora_salvador`,
  `cep_consulta_indisponivel`, `cep_rota_indisponivel`.
- Segredo nenhum no chat, no repositório, no banco ou em log.
