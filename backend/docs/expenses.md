# Despesas e autorização

`POST /expenses` exige Bearer, Membership ativa, empresa selecionada e
`Idempotency-Key` ASCII de 1–200 caracteres. ADMIN solicita pagamentos para qualquer
funcionário da própria empresa; EMPLOYEE opera somente a própria conta lógica.
Empresa, funcionário, atribuição histórica, Treasury, policy e budget são resolvidos
pelo servidor. IDs de colegas/outras empresas retornam 404 sem revelar dados.

```json
{
  "spendingAccountId": "UUID da conta lógica",
  "categoryId": "UUID da categoria",
  "amount": "80.000000",
  "recipientWalletAddress": "wallet Solana válida",
  "merchantName": "Fornecedor",
  "description": "Viagem"
}
```

`merchantName` e `description` são opcionais e aceitam null. Campos desconhecidos
são rejeitados; não fornecer employeeId, treasuryId, policyId ou budgetId. Valores
USDC usam strings positivas com até seis casas, normalizadas para a idempotência.
Endereço válido sintaticamente não comprova conta SPL operacional; essa verificação
pertence ao gateway antes da assinatura, sem envio durante autorização HTTP.

## Decisão e consulta

202 retorna a despesa `APPROVED`, ID, valor, origem, destinatário, categoria,
policy/versão/evaluationId, horários e `pendingReason: QUEUED_FOR_PAYMENT`.
Despesa, avaliação imutável, períodos, reserva ACTIVE e PaymentJob são persistidos
no mesmo commit; qualquer falha reverte tudo. A margem é automática e cumulativa,
com teto base+margem; não existe estado AWAITING_APPROVAL.

422 retorna a despesa `DECLINED` com `id`, `code` e `reason`, sem reserva ou job.
Os códigos distinguem funcionário/conta/Treasury/categoria inativos, policy ausente
ou inativa, categoria proibida, limite por pagamento, diário ou do período,
budget inativo/insuficiente, déficit de alocação e fundos insuficientes do Treasury.
`CATEGORY_NOT_ALLOWED`, `SINGLE_TRANSACTION_LIMIT_EXCEEDED`, `DAILY_LIMIT_EXCEEDED`,
`PERIOD_LIMIT_EXCEEDED`, `CATEGORY_BUDGET_INSUFFICIENT` e
`TREASURY_INSUFFICIENT_FUNDS` são exemplos estáveis para o frontend.

Saldo ausente, vencido, inconclusivo ou de outra versão de tentativas retorna
409 `BALANCE_RECONCILIATION_REQUIRED`, sem criar decisão nem reservar fundos.
Sincronize e repita. Conta retargetada enquanto a operação espera lock retorna
409 `ACCOUNT_ASSIGNMENT_CHANGED`; categoria sem budget no Treasury é recurso
inválido (404). Não há chamada RPC dentro da transação de autorização.

Mesma chave/conteúdo normalizado recupera a resposta original (202 ou 422), mesmo
após alteração das regras ou retargeting da conta; conteúdo diferente retorna 409.
Autorização e titularidade são verificadas antes de recuperar o resultado.
Chamadas concorrentes iguais criam somente uma despesa/reserva/job.

`GET /expenses/:id` retorna 200 para qualquer estado permitido ao usuário.
`GET /expenses` aceita `limit` (1–100, padrão 50), cursor UUID, status, employeeId,
treasuryId e categoryId. Paginação decrescente usa `(created_at,id)` com precisão
do PostgreSQL; não expõe despesas de colegas ao EMPLOYEE nem permite cursor alheio.
`pendingReason` indica fila, espera de finalized ou código operacional seguro do
job. Assinatura recebida não é CONFIRMED. O [worker](workers.md) já processa o
contrato de pagamento; gateway RPC real e sincronização das próximas etapas
ainda precisam ser integrados para liquidar no runtime; não há processamento simulado
automático no bootstrap.

## Concorrência e liquidação

Company estabiliza timezone; locks são adquiridos por Treasury→Employee→Budget e,
depois, categoria/policy. Regras, versão, atribuição e observação de saldo são
relidas dentro da transação. Deadlock/serialization failure provoca no máximo três
tentativas completas, incluindo idempotência, sem repetir efeitos externos.

Avaliação guarda limites, margem, categorias, consumo, períodos, timezone,
authorizationEpoch, atribuição, observação/slot e teto original do budget.
Reservas pendentes antigas continuam comprometendo crédito. Budget é compartilhado
pelos colegas daquele Treasury; patrimônio e limites individuais não se misturam.

O helper interno de liquidação valida a tentativa persistida contra empresa,
Treasury, mint/rede, origem, destino e valor autorizados. Sucesso finalized converte
ACTIVE em CONSUMED e confirma despesa/job atomicamente; falha definitiva libera uma
única vez. TIMEOUT/UNKNOWN/PENDING mantêm a reserva. Workers passam sua verificação
de lease dentro da transação; o helper não possui endpoint público. Valores, origem,
destino e categoria autorizados também são protegidos por trigger SQL.

Movimentos só vêm de pagamentos/depósitos onchain. Não existe `POST /transactions`
para criar linhas fictícias. Testes PostgreSQL usam saldos/tentativas fabricados
explicitamente no banco local dedicado; não são evidência de liquidação devnet.
