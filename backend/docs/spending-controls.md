# Categorias, budgets e policies

As rotas administrativas exigem Membership ACTIVE/ADMIN na empresa selecionada.
IDs são UUIDs; instantes são ISO UTC. Valores de USDC são strings decimais com
até seis casas na entrada e seis na saída. `null` representa ausência de teto.
Valores individuais devem caber em BIGINT; somas entre registros usam bigint e
strings sem perder precisão, inclusive quando excedem o limite de uma coluna.

## Categorias

- `POST /categories`: `{ "name": "Software", "description": null }` retorna 201.
- `GET /categories`: `{ items, nextCursor }`, com `limit` (1–100, default 50),
  `cursor` e filtro opcional `status`.
- `GET /categories/:id`: detalhe, inclusive categoria arquivada.
- `PATCH /categories/:id`: subconjunto não vazio de `name`, `description`, `status`.

Nome usa trim/NFC e comparação case-insensitive com a normalização PostgreSQL;
duplicidade na empresa retorna `409 CATEGORY_NAME_CONFLICT`. Mesmo nome em empresas
diferentes é permitido. Estados administrativos são ACTIVE/INACTIVE. Arquivar
preserva identidade, budgets e despesas; novos gastos verificam categoria ativa.
Não existe saldo ou limite monetário no cadastro de Category.

## Category budgets

- `POST /category-budgets`: `{ "categoryId": "UUID", "treasuryId": "UUID",
"monthlyLimit": "500.000000" }`, ou `monthlyLimit: null`, retorna 201.
- `GET /category-budgets`: lista paginada, filtros opcionais `treasuryId`,
  `categoryId`, `status`, e os mesmos parâmetros `limit`/`cursor`.
- `GET /category-budgets/:id`: detalhe com consumo compartilhado da categoria.
- `PATCH /category-budgets/:id`: subconjunto não vazio de `monthlyLimit`, `status`.

O par categoria/Treasury é único; IDs associados não são editáveis. Categoria e
Treasury de outra empresa retornam 404. Finito reserva crédito no Treasury escolhido.
Sem teto não aloca antecipadamente: a despesa precisa caber no crédito não alocado
e na disponibilidade total daquele Treasury. Criar teto zero ou sem teto não cria
fundos nem exige observação utilizável; qualquer aumento real de alocação exige
Treasury ACTIVE e saldo finalized, recente e reconciliado. Reduções podem corrigir
alocações mesmo durante indisponibilidade RPC, sem ficar abaixo do comprometido.

DTO inclui `monthlyLimit`, `spentThisPeriod`, `reservedThisPeriod`,
`pendingFromPreviousPeriods`, `remaining`, `deficit` e `indicator`. Gasto e reserva
de todos os funcionários compartilham esse budget. `remaining` é limite menos
gasto confirmado e reservas do mês de autorização, limitado a zero; sem teto é
null. `deficit` informa excedente. Indicadores UNLIMITED/WITHIN_LIMIT/NEAR_LIMIT
(90% ou mais)/AT_LIMIT/EXCEEDED são derivados e não são estados administrativos.

Redução abaixo de gasto confirmado mais reservas correntes retorna
`409 BUDGET_BELOW_COMMITTED`. Aumento sem crédito não alocado retorna
`409 TREASURY_ALLOCATION_INSUFFICIENT`. INACTIVE bloqueia gasto, preservando o teto
e alocação; liberar crédito exige ajuste explícito do teto. Reservas pendentes
continuam protegidas quando o teto passa a null.

A virada mensal usa mês civil da empresa, preserva compromissos antigos e reavalia
alocações contra o saldo real. Não deposita USDC e não altera snapshots. O cálculo
usa B−D−L−Ru: gasto já refletido no saldo não é subtraído de novo; reservas de budgets
finitos já estão dentro de L. Compromissos finitos antigos vêm da primeira avaliação
imutável (`evaluation.budget.monthlyLimit`), mesmo que o teto atual tenha mudado.
Histórico sem essa procedência não é presumido: retorna
`409 FINANCIAL_HISTORY_REVIEW_REQUIRED` para revisão da autorização original.

## Policies

`POST /policies` retorna 201. Exemplo:

```json
{
  "name": "Standard",
  "periodType": "MONTHLY",
  "periodLimit": "10000",
  "overageAllowance": "1000",
  "singleTransactionLimit": null,
  "dailyLimit": null,
  "allowedCategoryIds": ["UUID"]
}
```

`periodLimit` e `allowedCategoryIds` são obrigatórios; categorias devem pertencer
à empresa e não podem se repetir. Default de período é MONTHLY, margem zero e
limites diário/por pagamento null. Lista vazia não permite categoria alguma.
Status inicial ACTIVE e version 1. Limite base mais margem deve caber em BIGINT.

`GET /policies` usa paginação e filtro `status`; `GET /policies/:id` retorna detalhe.
`PATCH /policies/:id` aceita subconjunto não vazio dos campos de regra/nome e status
ACTIVE/INACTIVE. Cada mudança incrementa version e authorizationEpoch dos empregados
afetados, sem modificar avaliações/reservas anteriores. Personalização individual
de policy compartilhada exige cópia e reatribuição. Categoria inativa pode continuar
no histórico de regras, mas nunca autoriza gasto enquanto inativa.

Limite efetivo é base mais margem cumulativa por funcionário. Com consumo 9.800,
base 10.000 e margem 1.000, +800 passa na regra de período; +500 subsequente falha
por ultrapassar 11.000. A margem não aumenta budget, fundos, teto diário, limite
por pagamento ou categorias e não cria aprovação manual. Policy ausente/inativa
bloqueia, sem fallback.

## Consumo e mudanças de periodicidade

Consumo individual é por employee, não policyId. Inclui consumo feito sob policies
anteriores e reservas antigas pendentes. Compartilhar policy não compartilha limite.
MONTHLY usa mês civil; WEEKLY começa segunda no timezone IANA da empresa. ONE_TIME
usa a âncora histórica de criação do Employee e nunca ganha um fim mensal.

Mudar periodType requer `periodTransition: { "preserveConsumption": true }` no PATCH.
Sem confirmação, retorna `409 PERIOD_TRANSITION_REQUIRED`, sem mudança de versão.
A mudança compartilhada registra EmployeePeriodTransition por empregado afetado,
com janelas anterior/nova, effectiveAt e guarda até o maior fim. Se uma janela é
ONE_TIME, a guarda não expira. Durante a guarda, a união das janelas conta cada
expense uma vez. Reservas antigas ativas permanecem comprometidas até resolução.
O helper de reatribuição usa o mesmo contrato; a rota de employees é da etapa 7.

O consumo diário usa a janela diária fixada na reserva. Liquidação após virada de
dia/mês não reatribui consumo; relatórios de liquidação usam settledAt separadamente.
Alterar timezone após consumo permanece bloqueado por TIMEZONE_MIGRATION_REQUIRED.

## Concorrência e auditoria

Escritores financeiros usam READ COMMITTED, lock compartilhado da Company para
estabilizar timezone, seguido de Treasuries→Employees→CategoryBudgets em ordem
crescente de ID. Autorização de Membership e demais regras é conferida sob locks;
policy compartilhada é bloqueada após seus recursos financeiros. Se o conjunto de
atribuições mudou durante a descoberta, POLICY_ASSIGNMENTS_CHANGED retorna 409 e
o cliente pode repetir com o estado atual. Deadlock/serialization conflict têm até
três tentativas com rollback e pequeno jitter. Não há RPC/Auth/SMTP sob esses locks.

Criações e mudanças gravam auditoria no mesmo commit. Não há endpoint de remoção
física desses cadastros. Testes usam PostgreSQL local e gateways fake; o motor de
regras e consumo já está verificado, enquanto POST /expenses e worker ainda dependem
das próximas etapas. Não há autorização financeira habilitada por cadastro isolado.

## Paginação por cursor no Swagger

`GET /policies` devolve `{ items, nextCursor }`. Comece com `cursor` vazio e
`limit: 2`, mantendo `X-Company-Id`. Se `nextCursor` contiver um UUID, copie-o
para `cursor` na próxima requisição para continuar. Se for null, não há outra
página. Neste backend, o cursor é o ID da última policy entregue; a ordenação
usa createdAt e ID. Preserve empresa e filtros ao continuar a listagem.

O limite padrão é 50, mínimo 1 e máximo 100. Com poucos cadastros,
`nextCursor: null` é esperado. O [roteiro Swagger](manual-development.md#paginar-get-policies-com-cursor)
mostra os controles. Listagens de categorias/budgets também usam limit/cursor.
