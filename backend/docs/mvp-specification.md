# Historical MVP specification

This document preserves the original Portuguese planning README. It describes the
initial design, including statements that predate implementation. For current
status, use the [project overview](../../README.md), [backend reference](../README.md),
and [Devnet evidence](devnet-evidence.md).

# Trevio — Plano de Backend do MVP

## Objetivo e escopo

A Trevio é uma plataforma de gestão de gastos corporativos com fundos em USDC na Solana.

Este documento descreve o backend planejado. O repositório contém um protótipo de frontend; as entidades, endpoints e workers abaixo ainda precisam ser implementados.

Decisões do MVP:

- Empresas isoladas: nenhum usuário acessa ou opera dados e fundos de outra empresa.
- Quem cadastra a empresa recebe o papel de admin e convida funcionários pelo email corporativo.
- Uma empresa pode ter vários Treasuries, cada um com wallet própria e nome editável pelo admin.
- Funcionários possuem uma conta lógica de gasto e uma única policy atribuída; uma policy pode ser reutilizada por vários funcionários.
- O admin define limites e uma margem adicional que pode ser utilizada automaticamente, sem aprovação por pagamento.
- Categorias organizam os gastos; CategoryBudget define as alocações e os limites daquela categoria em um Treasury específico.
- O ativo do MVP é USDC SPL Token na Solana Devnet.
- Compra via Pix é um fluxo sandbox para financiar um Treasury da empresa.

Autenticação, dados de negócio e enforcement das policies ficam offchain. Transferências e saldos efetivos ficam onchain. Anchor é uma evolução futura (fase futura).

## Arquitetura

```mermaid
flowchart LR
    WEB[Vite + React]
    AUTH[Autenticação] (supabase auth) login google apenas
    API[Fastify API]
    DB[(Supabase PostgreSQL)]
    WORKER[Worker de pagamentos e reconciliação]
    PIX[Pix Sandbox]
    SOL[Solana Devnet / USDC]

    WEB --> AUTH
    WEB --> API
    API --> DB
    API --> PIX
    WORKER --> DB
    WORKER --> SOL
```

O trabalho de pagamento é persistido na mesma transação PostgreSQL que cria sua reserva. O worker realiza o envio e a reconciliação fora da requisição HTTP.

## Repositório e stack

Frontend e backend ficam no mesmo repositório, com dependencies, scripts, variáveis de ambiente e builds próprios.

```text
trevio/
├── frontend/
│   ├── package.json
│   ├── vite.config.ts
│   └── src/
│
├── backend/
│   ├── package.json
│   ├── prisma/
│   │   └── schema.prisma
│   └── src/
│       ├── app.ts
│       ├── server.ts
│       ├── config/
│       ├── plugins/
│       ├── modules/
│       │   ├── auth/
│       │   ├── companies/
│       │   ├── employees/
│       │   ├── treasuries/
│       │   ├── categories/
│       │   ├── budgets/
│       │   ├── policies/
│       │   ├── expenses/
│       │   ├── transactions/
│       │   └── topups/
│       ├── gateways/
│       ├── workers/
│       └── utils/
└── README.md
```

Frontend: Vite, React, TypeScript, Tailwind CSS, shadcn/ui, TanStack Table e Recharts.

Backend: Node.js, Fastify, TypeScript, Zod e Prisma.

Dados: PostgreSQL gerenciado no Supabase. A proposta de autenticação é Supabase Auth, mantendo vínculos e permissões de negócio no backend.

Blockchain: Solana, SPL Token e USDC de devnet.

Routes validam transporte e autenticação; services aplicam regras; repositories/Prisma acessam o banco. SDKs de blockchain e de pagamentos ficam encapsulados em gateways.

## Deploy

Frontend e API podem ser deployados em projetos separados na Vercel, com Root Directory `frontend` e `backend`.

O worker precisa de execução independente e recuperável. O deploy da API, sozinho, não resolve acompanhamento de pagamentos após o fim de uma requisição. A escolha entre um processo de worker e uma execução agendada/acionada por fila permanece uma decisão de infraestrutura.

Não depender de timers em memória ou de uma Promise não aguardada para concluir pagamentos.

Variáveis previstas:

```env
# Frontend
VITE_API_URL=
VITE_SUPABASE_URL=
VITE_SUPABASE_PUBLISHABLE_KEY=

# Backend
DATABASE_URL=
DIRECT_DATABASE_URL=
SUPABASE_URL=
SUPABASE_SECRET_KEY=
FRONTEND_URL=

SOLANA_RPC_URL=
SOLANA_NETWORK=devnet
USDC_MINT=
TREASURY_KEY_ENCRYPTION_KEY=
SANDBOX_FUNDING_SIGNER_REFERENCE=

PIX_MODE=sandbox
PIX_SANDBOX_EVENT_SECRET=
```

Cada Treasury referencia seu próprio assinador. Uma única TREASURY_PRIVATE_KEY global não representa os vários Treasuries da empresa.

Secrets e operações de assinatura existem apenas server-side. O mint configurado precisa corresponder ao USDC de devnet; o sistema deve rejeitar uma combinação incompatível de rede e mint.

## Identidade, convites e isolamento

O usuário que cria a empresa recebe uma Membership com papel ADMIN. Funcionários convidados recebem acesso individual com papel EMPLOYEE.

Membership registra usuário autenticado, empresa, papel e status. Employee registra o cadastro profissional e, após aceitar o convite, o vínculo com o usuário.

Invitation registra email normalizado, empresa, funcionário, expiração, status e identificador seguro de aceitação. Somente um usuário com aquele email verificado pode aceitar o convite. Não conceder acesso apenas por compartilhar o domínio de email.

O campo "Role" do formulário de funcionário, com valores como Finance e Product, representa função/departamento; não concede privilégios ADMIN.

Regras obrigatórias:

- Validar autenticação no backend e carregar a Membership ativa.
- Autorizar cada operação pelo papel e pela empresa do usuário.
- Consultas, agregações, exports e recuperação de idempotência respeitam o mesmo escopo.
- EMPLOYEE solicita e consulta seus próprios gastos; ADMIN gerencia recursos e consulta os gastos da empresa.
- Um companyId ou employeeId enviado pelo cliente não concede autorização.
- Objetos de outra empresa não ficam acessíveis por conhecer seu UUID.
- Employee, policy, conta de gasto, categoria, budget e Treasury de uma expense pertencem à mesma empresa.
- Os vínculos precisam de foreign keys compostas ou garantias equivalentes no banco, além da validação dos services.
- Prisma acessa o PostgreSQL diretamente; não presumir que o JWT do usuário aplica RLS automaticamente nessa conexão.
- Tabelas de negócio não devem ser expostas pelo acesso público do Supabase sem regras próprias de acesso.

## Modelo de Treasury e contas

Company possui vários Treasuries. Cada Treasury possui nome, wallet, rede, mint e referência de assinatura próprios.

Renomear "Operating Account" muda apenas seu nome de apresentação. IDs, wallet, histórico e vínculos permanecem iguais.

SpendingAccount é a conta lógica de gasto de um funcionário, vinculada a um Treasury de financiamento. Ela não mantém fundos em uma wallet pessoal. No MVP, cada funcionário possui uma conta de gasto ativa.

```text
Company
├── Treasury: "Company Treasury" — wallet A
│   ├── CategoryBudget: Software
│   ├── CategoryBudget: Travel
│   └── SpendingAccount: João
└── Treasury: "Operating Account Treasury" — wallet B
    ├── CategoryBudget: Office
    └── SpendingAccount: Ana
```

Os budgets associados a cada Treasury organizam a utilização do crédito daquela wallet. Uma categoria da empresa pode possuir budgets em Treasuries diferentes; seus saldos e limites não são agrupados para autorizar pagamentos.

Alocar crédito para uma categoria é uma operação offchain. Transferir fundos entre Treasuries distintos, caso seja implementado, é uma transferência onchain, pois as wallets são diferentes.

Uma expense utiliza exatamente um Treasury. Sem divisão automática de pagamento ou uso silencioso do saldo de outro Treasury.

## Categorias e alocações

Category possui identidade, nome, descrição e status. Não armazena saldo nem limite diretamente.

CategoryBudget associa Category e Treasury e define um teto/alocação mensal opcional em USDC. No MVP, o período de budgets de categoria é mensal.

- Budget finito: separa crédito para aquela categoria dentro do Treasury.
- Budget sem teto: não separa crédito antecipadamente; utiliza crédito não alocado do Treasury.
- Categoria ou budget inativo impede novos gastos, preservando o histórico.
- Gastos e reservas de vários funcionários consomem o mesmo budget da categoria.
- A margem adicional da policy do funcionário não aumenta o budget da categoria.
- Novas alocações precisam caber no crédito não alocado do Treasury.
- Reduzir um budget não pode deixá-lo abaixo do consumo confirmado mais reservas do período.
- "Near limit" e "Exceeded" são indicadores derivados; ACTIVE/INACTIVE são estados administrativos.
- Arquivar categorias utilizadas não apaga expenses, budgets ou histórico.

Exemplo: João tem autorização disponível de 1.000 USDC, mas Software no Treasury escolhido tem apenas 500 disponíveis. Uma solicitação de 800 é recusada por budget insuficiente, mesmo que João tenha margem adicional em sua policy.

## Policies e excedente automático

O admin cria, edita e atribui policies. Uma policy pode ser compartilhada, mas cada funcionário possui somente uma policy atribuída para novos gastos.

Se a policy atribuída estiver inativa ou ausente, o gasto é bloqueado. Não procurar outra policy como fallback.

Campos de regra:

```text
periodType: MONTHLY | WEEKLY | ONE_TIME
periodLimitAtomic: limite base individual
overageAllowanceAtomic: margem adicional do período, default 0
singleTransactionLimitAtomic: opcional
dailyLimitAtomic: opcional
allowedCategoryIds: categorias permitidas da própria empresa
```

A margem adicional é automática e cumulativa no período:

```text
Limite base:                    10.000 USDC
Margem adicional:                1.000 USDC
Teto efetivo:                   11.000 USDC

Já gasto + reservado:            9.800 USDC
Novo pagamento:                    800 USDC
Comprometimento resultante:      10.600 USDC
Resultado: permitido pela regra de período
```

Uma segunda solicitação de 500 elevaria o total para 11.100 e seria recusada. Não conceder uma nova margem de 1.000 a cada pagamento.

A margem aumenta somente o teto do período da policy. Limite por transação, limite diário quando configurado, categorias permitidas, CategoryBudget e disponibilidade do Treasury continuam sendo validados.

Não há aprovação manual por pagamento para utilizar essa margem no MVP. Não introduzir um estado de espera por aprovação para esse caso.

O fluxo de cadastro do funcionário pode selecionar uma policy existente ou criar uma policy com os limites informados. Personalizar apenas um funcionário que usa uma policy compartilhada exige criar uma cópia e reatribuir.

Editar uma policy compartilhada afeta avaliações futuras de todos os funcionários vinculados. Não altera snapshots de avaliações passadas e não reinicia consumo. Trocar de policy também não zera o consumo já ocorrido.

## Períodos e dinheiro

Company possui um timezone IANA. Timestamps são armazenados em TIMESTAMPTZ e retornados como ISO strings.

IDs internos usam UUID. Campos físicos em snake_case precisam de mapeamento explícito com @map; nomes de tabelas usam @@map. Queries SQL devem seguir os nomes físicos definidos nas migrations.

- MONTHLY: mês de calendário no timezone da empresa.
- WEEKLY: semana de calendário começando na segunda-feira no timezone da empresa.
- ONE_TIME: autorização sem renovação automática.
- Consumo individual do período é calculado por funcionário, incluindo gastos feitos sob policies anteriores.
- O período de consumo é fixado na reserva e preservado até sua liquidação ou liberação.
- Mudanças de periodicidade não podem criar uma nova janela para apagar consumo; exigem uma transição explícita preservando compromissos existentes.
- Renovar um budget renova o limite do período, não deposita USDC. A renovação precisa reavaliar o crédito do Treasury; se faltar crédito, novas autorizações ficam bloqueadas até ajuste ou financiamento.

USDC utiliza seis casas decimais:

```text
1 USDC = 1.000.000 atomic units
```

Valores financeiros usam BIGINT no PostgreSQL, BigInt no Prisma e bigint no backend. Não usar FLOAT, REAL ou DOUBLE PRECISION para dinheiro.

BRL no sandbox usa centavos inteiros. Cotações usam aritmética decimal ou racional explícita, sem converter o caminho financeiro para number.

Entrada e saída da API usam strings decimais:

```json
{
  "amount": "120.500001",
  "currency": "USDC"
}
```

Validar valor positivo, quantidade máxima de casas e intervalo suportado. Limites opcionais usam null para representar ausência de limite, nunca zero. Percentuais do dashboard são dados de apresentação derivados.

## Modelagem de dados planejada

As entidades abaixo são o contrato de referência para a implementação do schema Prisma e das migrations. Campos de FK devem respeitar o escopo da empresa.

### Company

`id`, `legalName`, `displayName`, `timezone`, `createdAt`, `updatedAt`.

Relações: Memberships, Invitations, Employees, Treasuries, Categories, SpendingPolicies e Expenses.

### Membership e Invitation

Membership: `id`, `companyId`, `authUserId`, `role`, `status`, timestamps. Unicidade de `(companyId, authUserId)`.

Invitation: `id`, `companyId`, `employeeId`, `email`, `tokenHash`, `status`, `expiresAt`, `acceptedAt`, timestamps. Aceitação idempotente.

### Treasury

`id`, `companyId`, `name`, `status`, `network`, `walletAddress`, `tokenMint`, `signerReference`, timestamps.

- Remover a unicidade de companyId: uma empresa tem vários Treasuries.
- Wallet individual, com unicidade de `(network, walletAddress)`.
- Balance é observado na Solana; cache pode incluir valor, slot e horário da observação.
- No ambiente devnet, uma opção de assinatura é armazenar chaves criptografadas, com a chave de criptografia somente no servidor.
- A operação de criar Treasury precisa ser recuperável, inclusive se o provisionamento da conta de token falhar.
- Não excluir um Treasury com fundos ou pagamentos em andamento.

### Category

`id`, `companyId`, `name`, `description?`, `status`, timestamps.

Nomes são normalizados para unicidade dentro da empresa. IDs preservam os vínculos mesmo após renomear.

### CategoryBudget

`id`, `companyId`, `categoryId`, `treasuryId`, `monthlyLimitAtomic?`, `status`, timestamps.

Unicidade de `(companyId, treasuryId, categoryId)`. A alocação é do Treasury associado, não de um saldo global da empresa.

Spent, reserved e remaining são derivados das expenses e reservas daquele budget no período. Alterações de limite e alocação são auditadas.

### SpendingPolicy e PolicyCategory

SpendingPolicy: `id`, `companyId`, `name`, `status`, `version`, `periodType`, `periodLimitAtomic`, `overageAllowanceAtomic`, `singleTransactionLimitAtomic?`, `dailyLimitAtomic?`, timestamps.

PolicyCategory: `companyId`, `policyId`, `categoryId`. Unicidade de `(policyId, categoryId)`; vínculos restritos à mesma empresa.

A version é incrementada ao alterar regras. O limite é individual por funcionário, não um pool compartilhado entre os usuários da policy.

### Employee e SpendingAccount

Employee: `id`, `companyId`, `authUserId?`, `name`, `email`, `department?`, `jobTitle?`, `status`, `activePolicyId?`, timestamps.

Unicidade de `(companyId, email)` normalizado. EmployeePolicy com várias atribuições simultâneas não faz parte deste modelo.

SpendingAccount: `id`, `companyId`, `employeeId`, `treasuryId`, `name`, `status`, timestamps. No MVP, unicidade de `(companyId, employeeId)`.

SpendingAccount é um vínculo lógico. O limite do funcionário não deve ser armazenado como balance da conta.

### Expense

`id`, `companyId`, `employeeId`, `spendingAccountId`, `treasuryId`, `categoryId`, `categoryBudgetId`, `amountAtomic`, `recipientWalletAddress`, `merchantName?`, `description?`, `status`.

Campos adicionais: `policyId`, `policyVersion`, `policySnapshot`, `policyEvaluation`, `idempotencyKey`, `requestHash`, `declineCode?`, `declineReason?`, `reservedAt?`, `policyPeriodStart?`, `policyPeriodEnd?`, `budgetPeriodStart?`, `budgetPeriodEnd?`, `settledAt?`, timestamps.

- Snapshot inclui limites, margem, categorias e parâmetros usados na decisão.
- PeriodEnd pode ser null no caso ONE_TIME.
- Company, funcionário, conta, Treasury, categoria e budget são validados juntos.
- Treasury, destinatário, valor e categoria ficam imutáveis após autorização. Alterações exigem uma nova solicitação.
- Unicidade de `(companyId, idempotencyKey)`.
- Índices por empresa/data, funcionário/período, Treasury/status e budget/período.

### BlockchainTransaction

`id`, `companyId`, `treasuryId`, `expenseId?`, `topUpOrderId?`, `kind`, `network`, `tokenMint`, `signature`, `signedTransaction`, `recentBlockhash`, `lastValidBlockHeight`, `sourceWalletAddress`, `destinationWalletAddress`, `amountAtomic`, `status`, `slot?`, `submittedAt?`, `finalizedAt?`, `failureCode?`, timestamps.

- Uma Expense pode ter várias tentativas, preservando todas as assinaturas.
- Assinatura única por rede; assinatura e bytes assinados existem antes do broadcast.
- SOURCE e DESTINATION distinguem wallets de contas SPL quando estas também forem registradas.
- Entrada externa, financiamento sandbox e expense não são obrigados a ter o mesmo vínculo.
- Os tipos iniciais de movimentação são EXPENSE_PAYMENT, TREASURY_DEPOSIT e SANDBOX_TOPUP.
- Tentativas não são somadas como pagamentos independentes nos relatórios.

### TopUpQuote e TopUpOrder

TopUpQuote: `id`, `companyId`, `treasuryId`, `fiatAmountCents`, `networkFeeCents`, `serviceFeeCents`, `exchangeRate`, `usdcAmountAtomic`, `expiresAt`, `mode`, timestamps.

TopUpOrder: `id`, `companyId`, `treasuryId`, `quoteId`, `providerReference`, `status`, `pixPayload`, `paymentExpiresAt`, `paidAt?`, `settledAt?`, `idempotencyKey`, `requestHash`, timestamps.

Destino é sempre um Treasury da empresa. Não oferecer wallet externa nesse fluxo do MVP. Uma cotação aceita gera somente um pedido.

### PaymentJob e AuditEvent

PaymentJob: `id`, `companyId`, `expenseId?`, `topUpOrderId?`, `status`, `attempts`, `nextRunAt`, `leaseUntil?`, `lastError?`, timestamps.

O trabalho é exclusivo por operação; lease permite recuperação após queda. Duas execuções não podem preparar pagamentos concorrentes para a mesma operação.

AuditEvent: `id`, `companyId`, `actorUserId?`, `action`, `entityType`, `entityId`, `before?`, `after?`, `createdAt`.

Registrar alterações de policies, atribuições, alocações, status, convites e simulações. Nunca incluir chaves privadas, tokens de convite ou secrets no audit log.

## Reservas, concorrência e fonte de verdade

Solana é a fonte dos fundos e das movimentações reais. PostgreSQL é a fonte de identidades, autorizações, budgets, reservas, solicitações e metadados.

Não existe uma transação atômica compartilhada entre PostgreSQL e Solana.

Na autorização de uma expense, dentro de uma transação PostgreSQL curta:

1. Validar Membership, funcionário, conta, Treasury, categoria, budget e policy.
2. Adquirir locks na ordem fixa Treasury, Employee e CategoryBudget.
3. Calcular gastos e reservas do funcionário e do budget.
4. Validar limite base mais margem, limite diário opcional e limite por pagamento.
5. Validar crédito e reserva do Treasury escolhido.
6. Persistir decisão, snapshot, reserva e PaymentJob.
7. Commit antes de executar qualquer chamada blockchain.

Finalização e liberação de reservas seguem o mesmo protocolo de locks. Usar isolamento compatível com o protocolo e retries limitados para deadlocks/conflitos.

Em falha definitiva, liberar a reserva. Em timeout ou resultado desconhecido, mantê-la até reconciliação. Na liquidação, substituir a reserva pelo gasto confirmado na mesma transação PostgreSQL.

Apenas somar expenses CONFIRMED é insuficiente para autorizar gastos concorrentes.

## Envio e confirmação onchain

O worker:

1. Revalida estados administrativos e validade da autorização antes de assinar, preservando o snapshot original para auditoria.
2. Prepara e assina uma única tentativa, usando o assinador do Treasury de origem.
3. Persiste bytes assinados, assinatura e validade antes do envio.
4. Transmite e registra o acompanhamento.
5. Consulta a assinatura até resultado definitivo.
6. Marca a expense CONFIRMED somente após sucesso sem erro em finalized.
7. Converte a reserva em consumo confirmado.

Se regras mudaram antes da assinatura, reavaliar a solicitação e substituir sua autorização/reserva atomicamente antes de prosseguir, registrando uma nova avaliação e preservando as anteriores na auditoria. Não aplicar regras novas apenas alterando o snapshot antigo.

Receber uma assinatura do RPC não significa confirmação do pagamento. Timeout não significa que a transferência falhou.

Enquanto uma tentativa continua válida, retransmitir os mesmos bytes. Não preparar uma segunda tentativa até reconciliar a anterior e estabelecer que ela não executou e não pode mais executar.

Consultar o histórico de assinaturas quando necessário; ausência no cache recente, sozinha, não comprova falha. Reconciliação deve sobreviver a reinício do worker.

No MVP, a plataforma controla o assinador; o enforcement offchain não impede movimentações feitas fora da plataforma por alguém com acesso à autoridade da wallet.

## Status de negócio e liquidação

```text
Expense:
REQUESTED → APPROVED → SUBMITTING → SUBMITTED → CONFIRMED
REQUESTED → DECLINED
APPROVED → CANCELLED (antes de assinatura/broadcast)
SUBMITTING / SUBMITTED → FAILED (somente após resultado definitivo)

BlockchainTransaction:
PREPARED → SUBMITTED → FINALIZED
PREPARED / SUBMITTED → FAILED ou EXPIRED após reconciliação

TopUpOrder:
AWAITING_PAYMENT → PAYMENT_CONFIRMED → DELIVERING → COMPLETED
AWAITING_PAYMENT → EXPIRED ou CANCELLED
DELIVERING → DELIVERY_FAILED após resultado definitivo
```

Falha de entrega de topup preserva paidAt e o evento PAYMENT_CONFIRMED no histórico do dinheiro simulado recebido; não cria outro Pix nem apaga o pedido. O status pode ser DELIVERY_FAILED. Retry de entrega continua vinculado ao mesmo pedido e segue as regras de reconciliação.

A UI pode agrupar estados intermediários em Pending e apresentar CONFIRMED como Completed. O motivo do Pending deve continuar disponível.

O excedente automático não cria AWAITING_APPROVAL no MVP.

## Pix sandbox para financiar Treasury

Fluxo:

```text
Admin escolhe Treasury da própria empresa
→ informa valor BRL
→ backend gera cotação USDC
→ admin revisa taxas, destino e validade
→ confirma pedido
→ sandbox gera payload Pix e expiração
→ evento sandbox confirma pagamento
→ worker entrega USDC de devnet ao Treasury
→ entrega onchain finalizada
→ pedido Completed e saldo atualizado
```

Regras:

- Exclusivo para ADMIN; destino é um Treasury ativo da própria empresa.
- BRL, Pix, taxas e cotação são simulados, com modo SANDBOX visível.
- Nenhum pagamento Pix real é solicitado neste MVP.
- A entrega demonstrada usa USDC de devnet de uma wallet de financiamento sandbox com saldo e SOL para taxas.
- PaymentJob de entrega e confirmação do evento são gravados atomicamente.
- Eventos possuem identificador único para impedir entregas repetidas.
- "I've paid" apenas solicita atualização; não confirma pagamento por conta própria.
- O controle de simulação chama uma rota exclusiva de sandbox autenticada, habilitada somente no modo sandbox.
- Validar expiração no servidor. Eventos atrasados ou incompatíveis não disparam entrega automática; registrar e reconciliar o pedido.
- Falta de fundos na wallet sandbox não gera saldo fictício no Treasury.
- Se o Pix simulado foi confirmado mas a entrega ficou incerta, manter o pedido em acompanhamento.
- Só concluir o pedido quando a transferência devnet efetivamente liquidar.

No sandbox, o backend calcula e bloqueia a cotação ao criá-la. Cotação e cobrança possuem expirações próprias; o frontend mostra prazos retornados pelo servidor.

A fórmula inicial deduz taxas do BRL informado:

```text
BRL líquido = valor pago - network fee - service fee
USDC recebido = BRL líquido / cotação BRL por USDC
```

Arredondar para baixo em unidades atômicas de USDC, preservando a precisão da cotação. R$ 5.000 com taxas de R$ 29,90 e câmbio de R$ 5,08 resulta em aproximadamente 978,366141 USDC.

Integração real com provedor de Pix/conversão fica para uma fase posterior, substituindo o gateway sandbox.

## Gateway blockchain

```ts
interface TreasuryGateway {
  getUsdcBalance(treasuryId: string): Promise<{
    amountAtomic: bigint;
    slot: bigint;
    observedAt: string;
  }>;

  prepareTransfer(input: {
    treasuryId: string;
    destinationWalletAddress: string;
    amountAtomic: bigint;
  }): Promise<{
    signature: string;
    signedTransaction: string;
    recentBlockhash: string;
    lastValidBlockHeight: bigint;
  }>;

  broadcast(signedTransaction: string): Promise<void>;

  getTransferStatus(input: { signature: string; lastValidBlockHeight: bigint }): Promise<{
    state: "PENDING" | "FINALIZED" | "FAILED" | "EXPIRED" | "UNKNOWN";
    slot?: bigint;
    errorCode?: string;
  }>;
}
```

prepareTransfer assina sem transmitir. EXPIRED só é retornado após reconciliar possível execução prévia.

Neste gateway, treasuryId identifica a origem de uma expense. O financiamento sandbox usa um SandboxFundingGateway separado: a origem é a wallet de financiamento configurada por SANDBOX_FUNDING_SIGNER_REFERENCE, e o Treasury da empresa é o destino. Esse gateway devolve o mesmo contrato de tentativa preparada e utiliza o mesmo processo de persistência, broadcast e reconciliação. Não utilizar o assinador do Treasury de destino para financiar a si próprio.

O gateway resolve e valida contas SPL do mint correto. recipientWalletAddress é a wallet do destinatário, não um endereço arbitrário de token account.

O pagador de taxas precisa de SOL; prever também criação da conta de token do destinatário quando necessária. Identificação de merchants não substitui um destinatário ou uma integração de pagamento.

## Dashboard e consultas

Separar dinheiro, alocação e autorização:

- totalBalance: saldo atual observado nas wallets dos Treasuries, sem somar budgets ou limites de funcionários.
- pendingPayments: reservas de despesas em execução; não incluir cotações Pix não pagas.
- availableToSpend: dinheiro utilizável após reservas ainda não refletidas no saldo observado. Cada gasto continua sujeito à policy e ao budget.
- availableToAllocate: crédito sem destinação, descontando alocações remanescentes e reservas que não estão contidas nessas alocações.
- allocatedRemaining: crédito ainda comprometido com budgets finitos, incluindo suas reservas pendentes.
- spentThisMonth: despesas efetivamente liquidadas no mês, por settledAt.
- committedSpend: gasto confirmado mais reservas, com período explicitado.
- employeeSpendingLimit: autorização, não patrimônio nem dinheiro alocado.

Para budget finito, calcular limite menos gasto menos reserva para novas solicitações. Para crédito restante alocado, descontar o gasto liquidado, mantendo a reserva dentro do crédito comprometido.

Não descontar uma reserva duas vezes: uma vez dentro da alocação e outra fora dela. Não descontar novamente gastos já refletidos no saldo onchain observado.

A observação de saldo e a reconciliação das reservas precisam usar slots/estado compatíveis. Um snapshot defasado não libera crédito que já foi utilizado.

Datas e timezone são explícitos. Filtros 7D/30D/90D, categorias, funcionários, contas e status são aplicados no backend. Listagens usam paginação e ordenação estável; export usa os mesmos filtros e permissões.

Company Spending e rankings somam liquidações, excluindo tentativas falhas e contagem duplicada. Retornos precisam de registros próprios se forem implementados; não apagar o pagamento original.

## Idempotência

POST /expenses, criação de Treasury e criação de TopUpOrder exigem Idempotency-Key.

- Escopo por empresa e operação.
- Mesmo conteúdo e mesma chave retornam o mesmo recurso.
- Chave repetida com outro conteúdo retorna 409 Conflict.
- Verificar autorização antes de retornar o recurso existente.
- Resolver chamadas simultâneas com constraint única e recuperação do registro vencedor.
- Idempotência HTTP não substitui reconciliação das tentativas onchain.
- Convites, eventos sandbox e jobs também precisam ser recuperáveis e sem efeitos duplicados.

## API inicial planejada

```text
GET    /health

POST   /companies
GET    /company
PATCH  /company

POST   /invitations/accept

GET    /dashboard

GET    /treasuries
POST   /treasuries
GET    /treasuries/:id
PATCH  /treasuries/:id
GET    /treasuries/:id/activity

GET    /categories
POST   /categories
PATCH  /categories/:id

GET    /category-budgets
POST   /category-budgets
PATCH  /category-budgets/:id

GET    /employees
POST   /employees
GET    /employees/:id
PATCH  /employees/:id
POST   /employees/:id/invitations

GET    /spending-accounts
PATCH  /spending-accounts/:id

GET    /policies
POST   /policies
PATCH  /policies/:id

POST   /expenses
GET    /expenses
GET    /expenses/:id

GET    /transactions
GET    /transactions/export
GET    /transactions/:id

POST   /topup-quotes
POST   /topup-orders
GET    /topup-orders/:id
POST   /sandbox/topup-orders/:id/events
```

Autenticação pode usar endpoints do provedor, com validação server-side na API. Rotas administrativas exigem ADMIN.

O token de aceitação do convite é enviado no corpo de POST /invitations/accept, sem incluí-lo no caminho dos logs de acesso.

POST /employees confirma cadastro, conta de gasto e policy em uma transação; envio do convite ocorre de forma recuperável depois do commit. Antes do último passo do formulário, dados são um draft de UI.

POST /expenses aceita solicitação de pagamento; não implementa o botão de mock "Add transaction". Não adicionar POST /transactions para inserir movimentos fictícios.

Resposta de expense aprovada é 202 Accepted com ID/status para acompanhamento. Recusas de negócio possuem código e motivo explícitos; validação de payload/autenticação é tratada separadamente.

## Validação e critérios de aceite

O MVP precisa demonstrar:

1. Admin cria empresa e convida um funcionário; acesso depende da aceitação pelo email verificado.
2. Empresa A não consulta, altera, exporta nem opera recursos da empresa B, inclusive por IDs conhecidos.
3. Empresa possui dois Treasuries com wallets diferentes e nomes editáveis.
4. Admin cria categoria, budget do Treasury e policy reutilizável.
5. Funcionário possui conta lógica financiada por um Treasury e uma única policy atribuída.
6. Gasto dentro do limite é reservado e liquidado em USDC devnet.
7. Gasto acima do limite base, mas dentro da margem, é autorizado automaticamente.
8. Gasto acima do teto efetivo ou do budget da categoria é recusado antes do envio.
9. Requisições concorrentes não ultrapassam limites ou consomem o mesmo crédito reservado.
10. Retry HTTP ou evento sandbox duplicado não produz outro pagamento.
11. Reinício após assinatura/envio retoma reconciliação e preserva a reserva até resultado definitivo.
12. Compra Pix sandbox financia somente o Treasury escolhido e conclui após entrega devnet.
13. Saldo, alocações, pendências e gastos do dashboard não contam o mesmo valor duas vezes.

Validação de backend: testes de autorização entre empresas, aritmética, budgets, margem cumulativa, concorrência, idempotência, expiração e recuperação de falhas.

Testes de navegador exigem autorização explícita via /browser.

<!-- ## Limites e próximas fases

Fora do MVP inicial: Pix com dinheiro real, compra para wallet externa, outros ativos, cartão ou integração comercial com merchants, criação manual de transações e aprovação humana por pagamento.

O estado Reversed do protótipo não permite simplesmente desfazer uma transferência. Se devoluções forem implementadas, registrar movimentação de retorno vinculada à original, incluindo devoluções parciais e a regra de recomposição de orçamento.

O fluxo visual de solicitação pelo funcionário e a criação/edição completa de budgets ainda precisam ser detalhados no frontend. As permissões e os contratos de pagamento acima servem como base para esses fluxos.

Fase futura: Rust, Anchor, PDAs e Treasury Vault para enforcement onchain de policies e controle de autoridade. Preservar gateways para permitir essa evolução sem levar SDKs às routes. -->

## Referências técnicas

- [Fastify na Vercel](https://vercel.com/docs/frameworks/backend/fastify).
- [Supabase Auth](https://supabase.com/docs/guides/auth).
- [Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security).
- [Envio de transações Solana](https://solana.com/docs/rpc/http/sendtransaction).
- [Status e histórico de assinaturas](https://solana.com/docs/rpc/http/getsignaturestatuses).
- [Retries de transações](https://solana.com/developers/cookbook/transactions/retry).
- [Taxas em SOL](https://solana.com/docs/core/fees).
- [Mint USDC por rede](https://developers.circle.com/stablecoins/usdc-contract-addresses).
