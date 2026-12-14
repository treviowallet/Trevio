# System design

[Project overview](../../README.md) · [Backend](../README.md) ·
[Security model](security.md) · [Devnet evidence](devnet-evidence.md)

## Design goals

Trevio connects corporate spending authorization to recoverable blockchain
settlement. Its central constraint is that PostgreSQL and Solana cannot participate
in the same atomic transaction. The system therefore records payment intent and
signed attempts durably, then reconciles their outcomes.

The MVP prioritizes financial correctness, tenant isolation, and traceability over
immediate availability when chain history is inconclusive.

## Components and trust boundaries

| Component     | Responsibility                                                                   | Boundary                                                 |
| ------------- | -------------------------------------------------------------------------------- | -------------------------------------------------------- |
| API client    | Submit requests and observe status                                               | Client IDs and amounts are untrusted input               |
| Supabase Auth | Issue and validate user identity                                                 | Identity alone does not grant company permissions        |
| Fastify API   | Validate requests, resolve membership, enforce business rules                    | Trusted authorization layer                              |
| PostgreSQL    | Store policies, reservations, jobs, attempts, and audit history                  | Private business schema, restricted runtime role         |
| Worker        | Provision treasuries, deliver invitations, settle payments, synchronize balances | Separate worker credential; bounded execution            |
| Solana RPC    | Submit transactions and provide chain evidence                                   | Responses can time out, lag, or lack historical coverage |
| SMTP gateway  | Deliver invitation messages                                                      | Delivery requires operational SMTP configuration         |
| Pix sandbox   | Exercise quotes, orders, and simulated payment events                            | No real bank payment or fiat conversion                  |

The React interface currently uses demonstration data. Real backend acceptance was
performed through HTTP tooling; a connected frontend is a roadmap milestone.

Pix is Brazil's instant payment system. Its confirmation events are simulated in
this MVP; a configured funding signer delivers test USDC on Solana Devnet afterward.

## Runtime and code organization

The local API runs in Docker Compose using Node.js 24 and `tsx watch`, with the
source mounted into the container. Supabase hosts PostgreSQL and Auth. A separate
Compose file provides disposable local PostgreSQL for integration tests. Bounded
workers run through an authenticated HTTP endpoint in the API process and persist
their progress before returning; they are not a separate resident worker service.

Business capabilities live in `src/modules/`. Zod schemas and routes define the HTTP
boundary; services coordinate database state; expense evaluation and settlement
are separated. Gateways isolate Solana, Auth, SMTP, and Pix sandbox integrations
so tests can inject controlled dependencies. Shared plugins configure HTTP concerns,
and utilities implement money, locking, idempotency, and time handling.

Strict TypeScript, ESLint, Prettier, and EditorConfig support consistent code. The
[backend quality guide](../README.md#code-organization-and-quality) documents the
commands; behavioral and database tests verify the financial invariants.

## Domain model

```mermaid
erDiagram
    COMPANY ||--o{ MEMBERSHIP : grants
    COMPANY ||--o{ TREASURY : owns
    COMPANY ||--o{ EMPLOYEE : employs
    COMPANY ||--o{ CATEGORY : defines
    COMPANY ||--o{ SPENDING_POLICY : defines
    EMPLOYEE ||--o| SPENDING_ACCOUNT : uses
    SPENDING_POLICY |o--o{ EMPLOYEE : governs
    TREASURY ||--o{ SPENDING_ACCOUNT_ASSIGNMENT : funds
    SPENDING_ACCOUNT ||--o{ SPENDING_ACCOUNT_ASSIGNMENT : retains
    TREASURY ||--o{ CATEGORY_BUDGET : allocates
    CATEGORY ||--o{ CATEGORY_BUDGET : classifies
    SPENDING_ACCOUNT_ASSIGNMENT ||--o{ EXPENSE : originates
    CATEGORY_BUDGET ||--o{ EXPENSE : constrains
    EXPENSE ||--o{ EXPENSE_EVALUATION : records
    EXPENSE ||--o| EXPENSE_RESERVATION : reserves
    EXPENSE ||--o| PAYMENT_JOB : schedules
    EXPENSE ||--o{ BLOCKCHAIN_TRANSACTION : attempts
    TREASURY ||--o{ TOPUP_ORDER : receives
    TOPUP_ORDER ||--o| PAYMENT_JOB : schedules
    TOPUP_ORDER ||--o{ BLOCKCHAIN_TRANSACTION : attempts
```

This diagram shows the principal relationships, rather than every table or field.
The authoritative model is [schema.prisma](../prisma/schema.prisma), supplemented
by SQL constraints and triggers in the [migrations](../prisma/migrations).

A treasury is a funded wallet. A spending account is an employee's logical
authorization to spend from a treasury; it does not create a personal funded wallet.
Assignment history preserves an expense's original funding source when an account
is later reassigned. Category budgets allocate credit within a treasury without
moving tokens onchain.

## Expense lifecycle

1. **Resolve identity and scope.** Verify the Supabase token and active company
   membership. Resolve the spending account and its resources within that company.
2. **Authorize under locks.** Check treasury readiness, reconciled credit, employee
   policy, category eligibility, category budget, and existing commitments.
3. **Commit intent.** Persist the expense, immutable evaluation, reservation,
   payment job, and idempotent response in the same transaction.
4. **Recheck before signing.** A worker claims the job and evaluates current rules.
   Preparation happens outside financial locks. A subsequent guarded commit checks
   that the relevant authorization state and lease still permit the attempt.
5. **Persist before broadcast.** Store signature, exact signed bytes, source and
   destination, mint, amount, blockhash, and validity metadata before sending.
6. **Reconcile and settle.** Query the stored signature. A finalized success consumes
   the reservation once; a definitive failure releases it once. An inconclusive
   outcome retains the reservation.

The request returns before settlement. HTTP acceptance is a durable authorization
and scheduling result, not a claim that the recipient has received tokens.

## Authorization and money

USDC uses six decimal places. The API accepts decimal strings; the backend uses
`bigint` atomic units and PostgreSQL `BIGINT`. BRL sandbox values use integer cents.
Quotes use rational integer arithmetic with explicit rounding down to USDC units.

The employee's effective period cap is its base limit plus its overage allowance.
Confirmed spending and active reservations consume that cap cumulatively. The
allowance does not increase the daily cap, transaction cap, category budget, or
treasury's credit. Changing policy does not erase prior employee consumption.

Company IANA timezones define calendar boundaries. Stored timestamps use UTC;
period windows have an inclusive start and exclusive end.

## Concurrency and idempotency

Financial transactions acquire a company share lock, then ordered row locks for
treasuries, employees, and category budgets. IDs are sorted within each resource
type. Competing requests therefore evaluate shared commitments under the same
locking discipline. Deadlock or serialization failures trigger a bounded retry of
the complete database operation.

Idempotency is scoped by company, operation, and key. Validated payloads are
canonicalized before hashing. Business effects and the replay response commit
together. A different payload under the same key is rejected, and authorization
is checked before returning a stored result.

Database uniqueness constraints protect active payment attempts and payment
identity by network and signature. Deposit identity includes the instruction index
and treasury so multiple transfers in one transaction remain distinguishable.

## Worker execution

`POST /internal/workers/payments/run` executes a bounded round. It receives no
client-selected payment amount, recipient, or operation ID. Defaults are five jobs,
a 20-second execution budget, and a 60-second lease.

Jobs are claimed with `FOR UPDATE SKIP LOCKED`. Leases and scheduling use the
database clock. State changes require the current lease token and an unexpired
lease, including a commit-time guard. An expired worker cannot publish results on
behalf of a new owner. Existing prepared or submitted attempts take priority over
unsigned work.

External calls have deadlines. Work that cannot finish within a round is persisted
as waiting with a future execution time. The scheduler must call the endpoint
again; the API does not depend on resident timers or detached promises. A Cron/Vault
template is prepared but remote scheduling has not been activated in the recorded
acceptance environment.

## Recovery behavior

| Failure                                | Response                                                      | Reason                                                     |
| -------------------------------------- | ------------------------------------------------------------- | ---------------------------------------------------------- |
| API stops before the intent commits    | No authorized reservation/job is committed                    | Business effects share one database transaction            |
| API response is lost after commit      | Replay the request with the original key and payload          | Recover the stored operation                               |
| Worker stops after preparation commits | Query the stored signature before any retransmission          | The attempt may already have reached the network           |
| Broadcast response is lost             | Reconcile, and retransmit identical bytes when appropriate    | A timeout cannot prove the transfer failed                 |
| Two worker runs overlap                | Claim and fence work through PostgreSQL leases                | Execution ownership is checked on progress and commit      |
| Blockhash expires                      | Require conclusive historical evidence before another attempt | Expiry alone does not prove a previous transfer was absent |
| RPC history is incomplete              | Retain reservation and expose unresolved state                | Avoid making potentially spent credit available again      |
| SMTP fails                             | Retain recoverable invitation outbox work                     | Business registration and message delivery are distinct    |

The protocol supports repeated job execution and idempotent effects. It does not
claim globally exactly-once delivery across PostgreSQL and Solana.

## Balance reconciliation

Authorization requires a sufficiently fresh, usable balance observation. The
synchronizer checks known attempts and reads token balances at `finalized`, with a
slot floor that includes known finalized payments.

Publication checks slot monotonicity, the treasury's attempt version, and lease
ownership. A payment prepared during an RPC read invalidates that read for credit
publication. Unresolved attempts keep the treasury unreconciled. The deposited
amount in a quote or a scanner event is never added to a synthetic balance.

External deposits are recorded from finalized transfer instructions. Known sandbox
deliveries are excluded from external-deposit classification to avoid counting the
same funding event twice in reports.

## Tradeoffs and scaling path

PostgreSQL provides a compact durable queue and shares transactions with financial
state. This simplifies the MVP's recovery model while making database contention,
worker throughput, and scheduler health explicit operational concerns.

The system favors safety when chain evidence is incomplete. One historical
Operating treasury attempt remains unresolved because the public RPC could not
supply the proof needed to retry safely. See [known limitations](devnet-evidence.md#known-limitations).

As usage grows, dedicated workers or an external queue can trigger the same durable
jobs, provided attempt persistence, lease fencing, and reconciliation remain intact.
Managed signing, stronger RPC history guarantees, and operational observability
precede mainnet readiness. Moving policy enforcement to an Anchor program would
change the trust model and requires a separate design and audit.
