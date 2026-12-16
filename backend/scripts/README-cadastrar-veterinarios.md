# Cadastrar os veterinários do site

Script: [`cadastrar-veterinarios-site.js`](cadastrar-veterinarios-site.js)
— cadastra a Dra. Marina Alves, o Dr. Rafael Martins e a
Dra. Camila Rocha, os três veterinários que aparecem no site.

Ele é **idempotente**: rodar de novo atualiza quem já existe pelo
nome, sem duplicar e sem trocar o id (consultas já agendadas
continuam apontando para a mesma pessoa). Os três entram numa
transação só: ou entram todos, ou nenhum.

## O que a Ellen precisa preencher (obrigatório)

O script **não inventa** especialidade nem valor da consulta — sem
esses dados ele se recusa a rodar e não grava nada. Para cada
veterinário, a Ellen define:

| Variável | O que é |
| --- | --- |
| `MARINA_ESPECIALIDADE` | Especialidade da Dra. Marina Alves |
| `MARINA_VALOR_CENTAVOS` | Valor da consulta dela, em centavos (ex.: `15000` = R$ 150,00) |
| `RAFAEL_ESPECIALIDADE` | Especialidade do Dr. Rafael Martins |
| `RAFAEL_VALOR_CENTAVOS` | Valor da consulta dele, em centavos |
| `CAMILA_ESPECIALIDADE` | Especialidade da Dra. Camila Rocha |
| `CAMILA_VALOR_CENTAVOS` | Valor da consulta dela, em centavos |

Mesmo para cadastrar alguém **inativo** (ainda sem aparecer na
escolha do cliente), especialidade e valor válidos são
obrigatórios: o banco exige os dois.

## Opcionais

Para cada prefixo (`MARINA`, `RAFAEL`, `CAMILA`):

| Variável | Padrão | O que é |
| --- | --- | --- |
| `<PREFIXO>_MODALIDADE` | `presencial` | `presencial`, `teleconsulta` ou `ambos` |
| `<PREFIXO>_HORARIOS` | `{}` (grade padrão) | Grade em JSON: `{"1":[8,9,10],"6":[9,10]}` — 1 = segunda, 6 = sábado, horas cheias de 8 a 17. `{}` é a grade padrão de segunda a sábado, das 08:00 às 17:00 |
| `<PREFIXO>_ATIVO` | `true` | `false` cadastra sem aparecer na escolha do cliente |
| `<PREFIXO>_ORDEM` | 1, 2, 3 | Posição na lista de escolha |

Modalidade e grade também podem ser ajustadas depois, a qualquer
momento, pela área da dona na Central
(`PATCH /api/admin/veterinarios/:id`, só dono) — o script é só o
cadastro inicial dos três.

## Como rodar

Pré-requisitos: migração `009-veterinarios-modalidade-horarios.sql`
já aplicada no banco e `.env` do backend configurado (o mesmo
`DATABASE_URL` do servidor). A partir da pasta `backend`:

```bash
MARINA_ESPECIALIDADE="..." MARINA_VALOR_CENTAVOS=15000 \
RAFAEL_ESPECIALIDADE="..." RAFAEL_VALOR_CENTAVOS=15000 \
CAMILA_ESPECIALIDADE="..." CAMILA_VALOR_CENTAVOS=15000 \
node scripts/cadastrar-veterinarios-site.js
```

(troque os `...` e os valores pelos definidos pela Ellen; os
`15000` acima são só exemplo de formato.)

Depois, confira `GET /api/veterinarios`: os ativos aparecem com
nome, especialidade, valor, modalidade e horários, e passam a ser
escolhíveis ao agendar uma Consulta veterinária.
