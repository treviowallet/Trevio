# Teste manual pelo Swagger

Na configuração local atual (06/11), `npm run dev` em backend usa a porta 3001 e
o frontend usa `http://127.0.0.1:3001` como VITE_API_URL. A porta 3000 estava ocupada
pelo Obsidian. Use `http://127.0.0.1:3001/docs/` nesse ambiente. Os exemplos Docker
abaixo mantêm a porta 3000 do container; ajuste API ao ambiente que estiver usando.

Use `http://127.0.0.1:3000/docs/` com o container `trevio-backend` ativo. O Swagger
documenta 35 operações em development/test, incluindo signup/login/refresh.
Produção tem 32 operações e responde 404 para as três rotas de sessão.
O roteiro segue `../openspec/changes/archive/2026-11-01-build-trevio-backend-mvp/tasks.md` (a partir de `backend/`); autenticação
usa somente email e senha. O frontend não faz parte desta entrega.

## Ambiente verificado

A query runtime real e a leitura de negócio passaram com `DB_SSL=verify`, CA
configurado e role `trevio_runtime` no Session pooler. Migrations/checksums e
grants/RLS conferem. O usuário confirmou redirects em `http://localhost:5173`.
Login e refresh reais retornaram 200, sessão isolada e `Cache-Control: no-store`.
O token renovado foi reconhecido pelo gateway; sem Membership, GET /company
retornou 403, e o worker recusou o JWT de usuário com 401. Na continuação, duas
identidades distintas autenticaram com 200 e email confirmado. O usuário
desativou Confirm Email no desenvolvimento; settings confirmou
`mailer_autoconfirm=true`. Novos cadastros podem retornar sessão imediata;
o roteiro também cobre confirmação quando exigida em outros ambientes.

Um frontend em localhost ainda não precisa existir para testar login/refresh.
Quando confirmar email, o Supabase pode redirecionar para essa origem; depois
volte ao Swagger e faça login. Não há auto-confirmação administrativa no backend.
Senha curta foi recusada pelo provedor, que informou mínimo de seis caracteres.
Não registre emails, senhas ou tokens reais nas evidências.

`GET /health` retorna 200 com `{"status":"ok"}` e verifica somente o processo
HTTP. Conectividade, Auth e Solana são verificações separadas; detalhes em
[database.md](database.md). Integração local usa PostgreSQL descartável separado:

```bash
npm run test:db:up
npm run test:integration:local
```

As duas migrations foram aplicadas do zero e 74 testes PostgreSQL passaram.
Fixtures/seed/preparo recusam destino remoto e não sobrescrevem o `.env` da API.

### Evidência HTTP real de 2026-10-08 — parcela administrativa de 4.13

Os registros abaixo foram criados pela API no Supabase de desenvolvimento,
com identidade confirmada e autenticação por email/senha. Podem ser reutilizados
na continuação, selecionando a empresa indicada; evite repetir POST /companies.

| Recurso              | ID                                     |
| -------------------- | -------------------------------------- |
| Empresa de validação | `5ccfbf6c-4c3e-4e4e-98ff-58d9fc983d03` |
| Treasury Operating   | `f6b7b597-e564-4e54-acd3-52c1b5c36f5c` |
| Categoria Viagens    | `3532ef68-3df4-43fd-8885-70eba252f94e` |
| Policy de validação  | `f3b54288-22c3-47f0-8da9-f96a0067b65a` |

Empresa, dois Treasuries com wallets distintas, categoria, budget UNLIMITED e
policy retornaram 201. Repetir a chave do Treasury recuperou o mesmo ID/wallet;
corpo divergente retornou 409/IDEMPOTENCY_CONFLICT. GET /treasuries com limit=1
retornou duas páginas com IDs distintos e nextCursor null na última. As chaves
de criação foram `auth-20261008-operating` e `auth-20261008-reserve`.

GET /company com vínculo retornou 200. Sem token retornou 401; seleção de empresa
sem vínculo retornou 403; consulta de categoria desconhecida retornou 404.
JWT de usuário no worker retornou 401, e POST /transactions retornou 404.
Listagens de funcionários e contas retornaram 200 vazias. Esses resultados não
comprovavam inicialmente isolamento entre duas identidades. A continuação abaixo
acrescenta essa evidência.

Na continuação da task 4.13, o funcionário foi criado pela API com 201/INVITED,
conta lógica e convite PENDING. O ADMIN tentou ativá-lo antes do aceite e recebeu
409/INVITATION_ACCEPTANCE_REQUIRED. A segunda identidade ainda sem Membership
na empresa recebeu 403 nas consultas de empresa, funcionários e contas.

| Recurso adicional                             | ID                                     |
| --------------------------------------------- | -------------------------------------- |
| Funcionário convidado                         | `e9e11c97-73f2-4175-b1f4-5e2ec6c1efcf` |
| Conta lógica                                  | `8684a080-58ad-48ee-b2bc-0ac5b3b15e12` |
| Convite pendente                              | `81530586-1e9c-4b97-aef8-55fbb4eeb1c0` |
| Empresa da segunda identidade para isolamento | `215734a4-a234-4dc2-8f5a-da973065852e` |
| Despesa recusada antes do aceite              | `42f20c7f-7f90-471a-b377-9aa5d3fcce70` |

Com a segunda identidade ADMIN da empresa de isolamento, consultas aos UUIDs
conhecidos do funcionário, Treasury e categoria da primeira empresa retornaram
404; PATCH no funcionário estrangeiro também retornou 404. A despesa de teste
foi persistida DECLINED e retornou 422/EMPLOYEE_INACTIVE, sem pagamento.

Rodadas reais do worker retornaram 200, mas a entrega do convite ficou WAITING
com `SMTP_UNAVAILABLE`, attempts=1. Não houve Membership nova na empresa
convidante nem ativação do funcionário. Não foi extraído token da outbox para
simular entrega ou aceite. SMTP, aceite e guards EMPLOYEE após o vínculo
continuam pendentes na execução completa de 14.2–14.3. Os Treasuries estão
PROVISIONING/PROVISIONING_FAILED inicialmente por `PROVISIONING_GATEWAY_UNAVAILABLE`.
Após a integração do gateway RPC, ambos passaram a registrar `INSUFFICIENT_SOL`,
outbox WAITING e attempts=2, sem saldo simulado ou liquidação Devnet. A parcela de cadastros/guards de 4.13
foi executada com os bloqueios reais registrados, conforme o texto dessa task.

Verificações da continuação: 50 testes unit/HTTP e 76 testes de integração
PostgreSQL passaram, assim como format, lint, typecheck e build. Os testes locais com
gateway fake comprovam contratos e isolamento simulado; login/refresh e os
cadastros acima são evidência remota separada.

## 1. Cadastrar, confirmar e fazer login

Expanda a operação no Swagger e use **Try it out → Execute**. Para testar
ADMIN/EMPLOYEE, separe duas contas com endereços diferentes que você controla.
Se já possui conta confirmada no projeto, vá diretamente a POST /auth/login.

1. Execute **POST /auth/signup** sem Bearer e sem X-Company-Id:

```json
{ "email": "admin@example.com", "password": "SUA_SENHA_DE_TESTE" }
```

2. Espere 200 com usuário mínimo, `session` nullable e `requiresEmailConfirmation`.
   Sessão null é esperada quando a confirmação é exigida. Confirme o email
   recebido. Cadastros repetidos seguem a resposta segura do provedor;
   HTTP 200 não garante criação de uma nova identidade.
3. Execute **POST /auth/login** com o mesmo corpo. Espere 200 contendo
   `user.id`, `user.email` e `session` com access/refresh tokens, token_type,
   expires_in e expires_at.
4. Em **Authorize → supabaseBearer**, cole somente `session.access_token`,
   sem escrever Bearer. Não use publishable key ou WORKER_SECRET nesse campo.
5. Para renovar, envie **POST /auth/refresh** sem exigir access token vigente:

```json
{ "refresh_token": "SEU_REFRESH_TOKEN_ATUAL" }
```

6. Guarde os tokens retornados e atualize manualmente Authorize. O Swagger
   não renova a autorização sozinho e não a preserva após recarregar.

Signup não cria Company, Membership ou Employee e rejeita role, metadata,
companyId ou redirect arbitrário. Todas as respostas Auth são no-store.
Credenciais inválidas: 401; confirmação pendente: 403; limites: 429;
falha/timeout do provedor: 502/504. Contrato em [auth.md](auth.md).

## 2. Criar empresa e selecionar escopo

Com a primeira identidade, execute **POST /companies**:

```json
{
  "legalName": "Empresa de desenvolvimento",
  "displayName": "Trevio Dev",
  "timezone": "America/Sao_Paulo"
}
```

Espere 201 e guarde o `id`: Company e Membership ADMIN são criadas juntas.
Esse POST não exige Membership anterior ou X-Company-Id. GET /company
confirma o cadastro. Com múltiplas Memberships ativas, a seleção é obrigatória.
Use o ID da empresa em **X-Company-Id** nas operações de negócio seguintes.
Repetir POST /companies pode criar outra empresa; consulte antes de repetir.

## 3. Criar dois Treasuries

Execute **POST /treasuries** com `{"name":"Operating account"}`, X-Company-Id
e uma chave Idempotency-Key nova. Espere 201, guarde id/walletAddress e confirme
status PROVISIONING. Repita com outro nome/chave para criar a segunda origem.
Repetir chave/corpo recupera a mesma wallet; mudar o corpo mantendo a chave
retorna 409. PROVISIONING não comprova saldo ou provisionamento Solana.

## 4. Categoria, budget e policy

1. **POST /categories** com `{"name":"Viagens","description":"Teste dev"}`:
   espere 201 e guarde categoryId.
2. **POST /category-budgets**, usando IDs reais:

```json
{ "treasuryId": "SEU_TREASURY_ID", "categoryId": "SUA_CATEGORIA_ID", "monthlyLimit": null }
```

Espere 201/UNLIMITED. Null cadastra sem alocar fundos. Limite positivo exige
origem operacional, saldo conciliado e crédito; não altere o banco para simular isso.

3. **POST /policies**:

```json
{
  "name": "Policy Dev",
  "periodType": "MONTHLY",
  "periodLimit": "100.000000",
  "overageAllowance": "10.000000",
  "singleTransactionLimit": "50.000000",
  "dailyLimit": "80.000000",
  "allowedCategoryIds": ["SUA_CATEGORIA_ID"]
}
```

Espere 201, versão 1 e guarde policyId. Consulte listagens/detalhes para conferir
os cadastros. Todos os valores monetários são strings.

## 5. Funcionário, convite e aceite

Cadastre a segunda identidade em Auth, confirme seu email quando exigido e execute
**POST /employees** com ADMIN e os IDs reais:

```json
{
  "name": "Funcionario Dev",
  "email": "funcionario@example.com",
  "department": "Operacoes",
  "treasuryId": "SEU_TREASURY_ID",
  "policyId": "SUA_POLICY_ID"
}
```

Espere 201/INVITED, conta lógica e convite/outbox persistidos no mesmo commit.
Guarde employeeId e spendingAccount.id. Informe exatamente um de policyId ou
policy. Department não concede privilégio. GET /employees e GET /spending-accounts
confirmam o cadastro. O POST não envia email dentro da transação.

Com SMTP configurado, autorize **workerBearer** com WORKER_SECRET e execute
POST /internal/workers/payments/run com `{}`. A rodada processa filas de todas
as empresas; HTTP 200 não comprova entrega. Sem SMTP, a entrega fica recuperável
com SMTP_UNAVAILABLE. Supabase envia a confirmação Auth; o backend envia convites
por SMTP separado. Worker existente não configura esses serviços automaticamente.

O convite orienta cadastro, confirmação e login por email/senha com o endereço
convidado. O token está no fragmento do link, após `#token=`. Receber ou abrir o
convite não cria Membership. Não registre o token em logs ou arquivos.

Faça login como a segunda identidade, troque supabaseBearer no Authorize e envie
**POST /invitations/accept** com `{"token":"SEU_TOKEN_DO_CONVITE"}`.
Espere 200/ACCEPTED, Employee ACTIVE e Membership EMPLOYEE. Email diferente:
403; convite expirado: 410; revogado: 409. Repetição pela mesma identidade
recupera o mesmo vínculo. Use GET /spending-accounts para conferir somente a
própria conta; GET /employees exige ADMIN. Remova workerBearer após a rodada.
Sem entrega/aceite reais, o fluxo completo e os guards EMPLOYEE das tasks
14.2–14.3 continuam pendentes. A criação manual da identidade Auth não substitui
o aceite autenticado do convite.

## 6. Despesa e guards

Como ADMIN da empresa ou EMPLOYEE titular, execute POST /expenses com chave nova:

```json
{
  "spendingAccountId": "SUA_CONTA_ID",
  "categoryId": "SUA_CATEGORIA_ID",
  "amount": "10.000000",
  "recipientWalletAddress": "SUA_WALLET_SOLANA_DEVNET",
  "merchantName": "Fornecedor Dev",
  "description": "Validacao HTTP"
}
```

Antes do aceite, espere 422/EMPLOYEE_INACTIVE. Treasury não operacional pode
recusar com 422/TREASURY_NOT_OPERATIONAL; saldo sem conciliação pode retornar
409/BALANCE_RECONCILIATION_REQUIRED. Se houver ID, consulte GET /expenses/{id}.
Uma aprovação 202 significa reserva/job, sem comprovar liquidação. Solana real
e saldo utilizável foram entregues em 10.1–10.5 e 12.1. Após os airdrops, os dois
Treasuries estão ACTIVE e seus saldos USDC zero foram lidos em finalized e
publicados como RECONCILED pelo worker. SOL paga taxas; gastos exigem USDC.
Wallets, slots, assinaturas e evidências em [solana.md](solana.md).
POST /transactions não existe.

Teste 401 sem token, 403 para empresa sem Membership, 404 para recurso conhecido
de outra empresa e 401 para JWT ADMIN no worker. Funcionário só acessa seus dados.
Erros padronizados têm error.code/message/requestId; recusa de despesa usa
code/reason no DTO. Confira [expenses.md](expenses.md) e [workers.md](workers.md).

## 7. IDs e paginação

Checkpoint atualizado: financiador com USDC, depósitos devnet, aceite real do
convite por captura SMTP TLS e despesas normal/com margem liquidadas. Pix sandbox
entregou USDC ao Reserve; replay e guards reais passaram. A primeira tentativa
no Operating permanece incerta/reservada, e a conta foi retargeted ao Reserve
pela API, preservando a origem histórica. As tasks 14.3–14.6 estão concluídas;
14.2 mantém pendente a criação de uma identidade nova, pois as contas fornecidas
já estavam confirmadas. Veja [E2E executável](e2e-development.md) e
[evidências atuais](validation-2026-10-09.md).

Copie os UUIDs retornados; os exemplos não são substituídos automaticamente.
Listagens usam `limit`, `cursor` e `{items,nextCursor}`. Comece sem cursor;
use nextCursor da resposta na página seguinte e encerre quando for null.
Com dois Treasuries, limit=1 permite verificar duas páginas sem duplicação.
Headers X-Company-Id e Idempotency-Key devem ser preenchidos a cada operação.

## Alternativa pelo Git Bash

O fluxo é o mesmo por HTTP; não é necessário carregar `.env` ou copiar chaves Auth.
Use um terminal local de teste. Este exemplo obtém uma sessão pelo backend:

```bash
API='http://127.0.0.1:3000'
read -r -p 'Email confirmado: ' AUTH_EMAIL
read -r -s -p 'Senha: ' AUTH_PASSWORD
printf '\n' >&2
SESSION=$(AUTH_EMAIL="$AUTH_EMAIL" AUTH_PASSWORD="$AUTH_PASSWORD" node -e '
  process.stdout.write(JSON.stringify({email: process.env.AUTH_EMAIL, password: process.env.AUTH_PASSWORD}));
' | curl -fsS "$API/auth/login" -H 'Content-Type: application/json' --data-binary @-)
unset AUTH_PASSWORD
ACCESS_TOKEN=$(printf '%s' "$SESSION" | node -e '
  let input=""; process.stdin.on("data", p => input += p);
  process.stdin.on("end", () => process.stdout.write(JSON.parse(input).session.access_token));
')
unset SESSION
curl -i "$API/company" -H "Authorization: Bearer $ACCESS_TOKEN"
```

Para demais operações, envie o mesmo JSON do Swagger, Authorization, X-Company-Id
e Idempotency-Key quando exigido. Por exemplo:

```bash
read -r -p 'ID da empresa: ' COMPANY_ID
curl -i -X POST "$API/treasuries" \
  -H "Authorization: Bearer $ACCESS_TOKEN" -H "X-Company-Id: $COMPANY_ID" \
  -H 'Idempotency-Key: bash-treasury-001' -H 'Content-Type: application/json' \
  --data-binary '{"name":"Operating account"}'
unset ACCESS_TOKEN AUTH_EMAIL
```

Signup e refresh usam os corpos da etapa 1. No refresh, guarde os novos tokens e
atualize ACCESS_TOKEN. Não imprima tokens para registrar evidências.
Testes fake/PostgreSQL e validação Auth real têm evidências separadas;
SMTP, duas identidades e liquidação Devnet precisam de validação própria.
