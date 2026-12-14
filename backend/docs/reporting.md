# Dashboard, atividade e exportação

Todas as rotas exigem JWT Supabase e Membership ativa. `X-Company-Id` seleciona
a empresa quando houver múltiplos vínculos. Dinheiro é string decimal USDC com
seis casas; slots são strings inteiras. Não converta valores para `Number` para
somar ou decidir limites. O contrato executável está em `/docs/json`.

## Dashboard

`GET /dashboard?treasuryId=<UUID>` aceita um Treasury opcional. ADMIN recebe
agregação dos Treasuries autorizados e métricas individuais em `employees`.
EMPLOYEE recebe somente suas métricas, sem saldo da empresa, colegas ou rankings.
Filtro por Treasury de colega ou empresa diferente retorna 404.

`timezone` é o fuso IANA da empresa; `asOf` é a hora UTC da consulta, não a hora
da blockchain. Cada Treasury informa `observation.slot`, `observedAt`, `status`,
`stale` e `usable`. `totalBalance` é o saldo SPL observado com commitment finalized,
e não uma soma do histórico de transações. Sem observação é `null`. Uma observação
antiga continua visível como referência, porém não autoriza gasto.

`usable` exige Treasury ACTIVE, observação RECONCILED, versão das tentativas atual
e idade dentro de `BALANCE_MAX_AGE_MS`. Saldo stale, não reconciliado ou inexistente
gera disponibilidade `null`; o frontend deve mostrar pendência de sincronização.
Se qualquer Treasury da agregação não está utilizável, as disponibilidades
agregadas também são `null`, evitando apresentar um total parcial como completo.

Para uma observação de saldo B:

- `pendingPayments`: reservas ACTIVE de despesas, incluindo períodos anteriores.
- `availableToSpend`: max(0, B − D − R), onde D são despesas confirmadas ainda não
  refletidas no slot observado e R são reservas ainda não refletidas nesse slot.
- `allocatedRemaining` (L): compromissos restantes de budgets finitos no mês,
  incluindo reservas antigas protegidas pelo snapshot original. Para cada budget
  corrente, usa max(limite − gasto confirmado do período, reserva corrente, 0).
- `availableToAllocate`: max(0, B − D − L − Ru), onde Ru são reservas de budgets
  sem limite. Reservas finitas já estão em L; não são descontadas novamente.
- `fundingRequired`: max(0, D + L + Ru − B).
- `spentThisMonth`: expenses CONFIRMED pelo `settledAt` no mês civil da empresa,
  independentemente da data da autorização. Tentativas falhas não entram.
- `committedSpend`: consumo confirmado e reservas nos períodos fixados da policy,
  com proteção de transições e pendências antigas. Não é patrimônio.
- `employeeSpendingLimit`: limite da policy individual, separado do saldo/alocação.
  No agregado ADMIN é `null`; os limites estão em `employees`. A margem aparece
  separadamente em `overageAllowance`.

Exemplo testado: B=1.000, L=500, reserva finita=100 e D=Ru=0 produz
availableToSpend=900, allocatedRemaining=500 e availableToAllocate=500.
Gasto autorizado em janeiro e liquidado em fevereiro entra em fevereiro por
settledAt; sua reserva continua protegida enquanto pendente. Quotes e pedidos Pix
não aumentam B; apenas nova observação onchain reconciliada incorpora a entrega.

## Transações e atividade

`GET /transactions`, `GET /transactions/:id` e
`GET /treasuries/:id/activity` compartilham predicados de empresa/titularidade.
Filtros: `treasuryId`, `employeeId`, `categoryId`, `kind`, `status`, `range`,
`from`, `to`, `cursor`, `limit` (1–100, padrão 50). EMPLOYEE recebe apenas suas
expenses, sem depósitos/topups da empresa ou gastos de colegas.

O ID público é `KIND:UUID`; `resourceId` referencia a entidade de negócio:

- EXPENSE_PAYMENT: uma linha por expense, incluindo recusas/pendências.
- SANDBOX_TOPUP: uma linha por pedido, desde AWAITING_PAYMENT até COMPLETED.
- TREASURY_DEPOSIT: uma linha por instrução externa finalized conciliada.

`movementConfirmed` é true somente para CONFIRMED, COMPLETED ou FINALIZED,
respectivamente. `amount` não comprova liquidação; acompanhe status,
`pendingReason`, `settledAt` e as provas em `attempts` do detalhe. Uma assinatura
SUBMITTED é pendente. Tentativas sucessivas nunca viram novas linhas financeiras.
Não existe POST /transactions para inserir movimentação fictícia.

Os filtros de data usam **createdAt**, início inclusivo e fim exclusivo.
`range=7D|30D|90D` começa à meia-noite no fuso da empresa, inclui hoje e os N−1
dias anteriores e termina na hora da consulta. Alternativamente use `from`/`to`
ISO 8601 com offset; não combine datas explícitas com range. São testadas viradas
de mês e horário de verão. A ordenação é createdAt decrescente e ID como desempate,
preservando microssegundos no PostgreSQL. `nextCursor` é opaco para o frontend;
repita os mesmos filtros ao paginar. Recursos/cursors fora do escopo retornam 404.

## CSV

`GET /transactions/export` usa os mesmos filtros, inclusive cursor. `limit` é
parâmetro de paginação da listagem e não corta a exportação. `maxRows` controla
o limite explícito (1–10.000, padrão 10.000). Se houver mais linhas, retorna
413 EXPORT_LIMIT_EXCEEDED, sem arquivo parcial; valores fora do intervalo dão 400.
Restrinja o período/filtros ou exporte outro intervalo.

O arquivo tem text/csv UTF-8, cabeçalho, CRLF, attachment e Cache-Control no-store.
Campos são delimitados por aspas, aspas internas duplicadas, e quebras de linha
permanecem dentro do campo. Textos iniciados por =, +, − ou @ (incluindo espaços
antes do sinal) recebem apóstrofo para prevenir fórmulas. Importes/timestamps
mantêm sua precisão. Não há secrets, envelopes, tokens ou bytes assinados.

## Auditoria e migração do frontend

Policies, atribuições, budgets, status, convites e eventos sandbox registram
empresa, ator quando aplicável, ação, entidade e snapshots seguros. Triggers
impedem alterar auditoria, avaliações e atribuições antigas. Atualizar uma policy
não reescreve a autorização de uma expense já registrada. Workers usam ator
ausente quando a ação é do sistema. Logs ocultam bodies e credenciais; auditoria
exclui tokens de convite, material privado e transações assinadas.

Substitua os mocks do frontend pelos DTOs reais. Faça login com Supabase Auth,
envie JWT/empresa, respeite a união ADMIN/EMPLOYEE e trate `null` como desconhecido.
Remova somas entre wallet, saldo, limite individual e alocação. Substitua Add
transaction por POST /expenses com idempotência e polling; 202 não é pagamento.
O fluxo Pix usa quote → order → evento sandbox explícito → polling; atualizar a
tela não confirma Pix. Preserve strings decimais e use cursores do backend.

Fixtures locais comprovam saldo/alocação sem dupla contagem, virada de mês,
permissões, CSV e uma linha por operação. Scanner e workers testam retries e
exclusão apenas da instrução SANDBOX_TOPUP, sem excluir outros depósitos com a
mesma assinatura. Esses testes usam Auth/gateways fake em PostgreSQL isolado;
o gate Pix com assinatura devnet real permanece separado.
