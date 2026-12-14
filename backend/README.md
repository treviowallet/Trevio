# Trevio Backend

![Node.js 24](https://img.shields.io/badge/Node.js-24-27272A?style=flat-square&logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-27272A?style=flat-square&logo=typescript&logoColor=white)
![Fastify 5](https://img.shields.io/badge/Fastify-5-27272A?style=flat-square&logo=fastify&logoColor=white)
![Prisma 7](https://img.shields.io/badge/Prisma-7-27272A?style=flat-square&logo=prisma&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-27272A?style=flat-square&logo=postgresql&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-27272A?style=flat-square&logo=supabase&logoColor=white)
![Solana Devnet](https://img.shields.io/badge/Solana-Devnet-27272A?style=flat-square&logo=solana&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-27272A?style=flat-square&logo=docker&logoColor=white)

**Policy-based corporate spending with recoverable USDC payments on Solana Devnet.**

Trevio's backend connects company permissions, employee spending limits, and category
budgets to a persistent payment workflow. It authorizes and reserves funds in
PostgreSQL, settles transfers through Solana, and reconciles the result before
making credit available again.

The local backend runs in **Docker Compose**, using a Node.js 24 API container
connected to Supabase PostgreSQL and Supabase Auth. The public frontend demo is
deployed independently and uses local sample data.

[Try the product demo](https://trevio-pi.vercel.app/demo) ·
[Visit the website](https://trevio.framer.website/)

[Project overview](../README.md) · [System design](docs/architecture.md) ·
[Security](docs/security.md) · [Devnet evidence](docs/devnet-evidence.md) ·
[Getting started](docs/getting-started.md)

## Capabilities

- Company isolation with active `ADMIN` and `EMPLOYEE` memberships.
- Multiple treasuries, each with a distinct wallet and encrypted signer.
- Employee invitations, authenticated acceptance, and logical spending accounts.
- Shared policies with monthly, weekly, or one-time limits, allowed categories,
  optional daily and per-transaction caps, and cumulative overage allowances.
- Treasury-specific category budgets and transactional expense reservations.
- Persistent jobs, signed-attempt journals, lease fencing, retries, and recovery.
- Finalized Solana balance observations and external-deposit reconciliation.
- Sandbox Pix quotes and orders with real Devnet USDC delivery.
- Company-scoped dashboard, transaction queries, CSV export, and OpenAPI contracts.

Pix is Brazil's instant payment system. This MVP simulates Pix payment confirmation;
the subsequent USDC delivery is a real transfer of test tokens on Solana Devnet.

The server bootstrap uses real Solana gateways. Unit and HTTP tests inject
controlled dependencies; their results are distinct from onchain verification.

## Stack

| Layer           | Technology                                                       |
| --------------- | ---------------------------------------------------------------- |
| Runtime         | Node.js 24, TypeScript, native ESM                               |
| HTTP API        | Fastify 5, Zod, generated OpenAPI                                |
| Persistence     | PostgreSQL, Prisma 7, PostgreSQL driver adapter                  |
| Identity        | Supabase Auth                                                    |
| Settlement      | Solana Devnet, SPL Token, `@solana/kit`                          |
| Background work | PostgreSQL jobs and outbox, bounded HTTP-triggered runs          |
| Development     | Docker Compose, Node test runner, ESLint, Prettier, EditorConfig |

## Architecture

The API and worker share business services and durable database state. No payment
depends on an in-memory queue or work continuing after the HTTP response.

```mermaid
sequenceDiagram
    participant Client
    participant API as Fastify API
    participant DB as PostgreSQL
    participant Worker
    participant Chain as Solana Devnet

    Client->>API: POST /expenses + Idempotency-Key
    API->>DB: Lock, evaluate, reserve, create job, store response
    DB-->>API: Commit
    API-->>Client: 202 Accepted
    Worker->>DB: Claim lease and recheck authorization
    Worker->>Chain: Read finalized state and prepare transfer
    Note over Worker,Chain: Preparation signs but does not broadcast
    Worker->>DB: Persist signature, bytes, and validity metadata
    DB-->>Worker: Commit
    Worker->>Chain: Broadcast persisted bytes
    Worker->>Chain: Reconcile stored signature
    Chain-->>Worker: Finalized outcome
    Worker->>DB: Settle expense and reservation atomically
    Client->>API: GET /expenses/:id
    API-->>Client: Current payment status
```

An inconclusive chain result keeps the reservation intact. Recovery checks the
existing signature before preparing another attempt. See
[architecture and failure handling](docs/architecture.md).

### Transactional authorization

The expense service resolves company scope, locks the relevant treasury, employee,
and category-budget rows in a consistent order, and evaluates spending against both
settled amounts and active reservations. The expense, evaluation, reservation,
payment job, and idempotent response commit together.

Idempotency keys are scoped by company and operation. Normalized payloads are hashed;
a matching replay returns the stored result, while a different payload returns
`409 IDEMPOTENCY_CONFLICT`. Monetary calculations use integer atomic units rather
than floating-point amounts.

### Durable workers and uncertain outcomes

Jobs are claimed with `FOR UPDATE SKIP LOCKED`. Leases use the database clock, and
state updates verify the lease token and expiry, including a commit-time guard.
Before broadcast, a worker persists the signature, exact signed bytes, blockhash,
and validity metadata. Recovery prioritizes that existing attempt over creating
another transfer.

An RPC timeout cannot establish failure. The worker reconciles the stored signature
and can retransmit identical signed bytes when appropriate. An unresolved attempt
keeps the reservation intact. Balance observations are published only when their
slot, attempt version, and lease checks still permit it. The protocol supports
repeated execution and idempotent effects without claiming a shared atomic commit
or globally exactly-once delivery across PostgreSQL and Solana.

### Trust model

Supabase establishes identity; active company membership and scoped database queries
establish access. Wallet signing is custodial, with AES-256-GCM encrypted key
envelopes. The runtime can decrypt keys. Policies are enforced offchain, and transfers
use SPL Token; no custom Anchor program is deployed in this MVP.

## Devnet proof

Real expenses and sandbox top-up delivery were finalized on October 9, 2026.
Read-only RPC checks on October 11 confirmed all three signatures remain finalized
without errors. The [evidence guide](docs/devnet-evidence.md) includes Explorer
links, amounts, slots, wallet identities, and a reproducible RPC query.

The public demo does not initiate these transfers. See
[security boundaries](docs/security.md) for custody and production limitations.

## Getting started

Use Docker Desktop, Docker Compose, and a development Supabase project. Run all
commands in this section from `backend/`. The
[installation guide](docs/getting-started.md) covers separate runtime and migration
credentials, database privileges, secret generation, and signer funding.

After configuration and first-time database preparation:

```bash
docker compose build
docker compose up -d api
curl -fsS http://127.0.0.1:3000/health
```

The [Dockerfile](Dockerfile) uses `node:24-bookworm-slim`, generates Prisma Client
during dependency installation, and starts `tsx watch` through `npm run dev`.
[compose.yaml](compose.yaml) mounts the source for development and keeps dependency
and generated-client directories in named volumes. It exposes port 3000 on loopback.
Image builds do not apply database migrations automatically.

Supabase hosts the development database. [compose.test.yaml](compose.test.yaml)
provides a separate disposable PostgreSQL 17 service for integration tests, exposed
at `127.0.0.1:55432`. It is independent of the API development service.

Expected liveness response:

```json
{ "status": "ok" }
```

`/health` confirms the HTTP process is responding. It does not establish database,
Auth, RPC, signer, or funding readiness.

OpenAPI is available through [Swagger UI](http://127.0.0.1:3000/docs/),
[JSON](http://127.0.0.1:3000/docs/json), and
[YAML](http://127.0.0.1:3000/docs/yaml). Contracts are generated from the Zod route
schemas. The [Swagger guide](docs/swagger.md) explains user and worker authentication,
company headers, and the initial API flow.

For a configured demo, trigger a worker round with its server-side credential:

```bash
curl -sS -X POST http://127.0.0.1:3000/internal/workers/payments/run \
  -H 'Authorization: Bearer <WORKER_SECRET>' \
  -H 'Content-Type: application/json' \
  --data '{}'
```

Replace the placeholder locally. This processes eligible queued work, including
financial operations; keep the credential outside the frontend and public evidence.

## API conventions

| Concern            | Contract                                                                                    |
| ------------------ | ------------------------------------------------------------------------------------------- |
| User identity      | `Authorization: Bearer <Supabase access token>`                                             |
| Company selection  | `X-Company-Id`; required when an identity has multiple active memberships                   |
| Financial creation | `Idempotency-Key`; stable operation key scoped to company and operation                     |
| Money              | Decimal strings over HTTP; USDC uses six decimal places and integer atomic units internally |
| Async expenses     | `202` for accepted processing, `422` for a persisted financial refusal                      |
| Conflicting replay | `409 IDEMPOTENCY_CONFLICT` when the same key carries a different normalized payload         |
| Diagnostics        | Sanitized error envelope and server-generated `X-Request-Id`                                |
| Worker access      | `POST /internal/workers/payments/run` with its independent `WORKER_SECRET`                  |

Example expense body, using resources from the authenticated employee's company:

```json
{
  "spendingAccountId": "<spending-account-uuid>",
  "categoryId": "<category-uuid>",
  "amount": "0.000001",
  "recipientWalletAddress": "<solana-wallet-address>",
  "merchantName": "Demo supplier",
  "description": "Devnet verification payment"
}
```

The spending account determines the funding treasury. A request cannot borrow from
another treasury implicitly. Development/test session endpoints proxy Supabase
signup, login, and refresh; they are not registered in production.

## Code organization and quality

Clean code practices are expressed through explicit responsibilities and testable
boundaries:

- `src/modules/` groups business capabilities. Routes and Zod schemas define HTTP
  contracts; services coordinate database transactions. Expense evaluation and
  settlement have separate modules.
- `src/gateways/` isolates Solana, Supabase, SMTP, and Pix sandbox integrations behind
  contracts that tests can replace with controlled dependencies.
- `src/plugins/` wires shared HTTP concerns such as authentication, database access,
  and error handling; `src/utils/` contains shared financial and runtime helpers.
- `prisma/` and its versioned migrations define persistence, including database
  constraints that supplement application-level validation.

TypeScript strict mode is enabled. ESLint checks JavaScript and TypeScript with
`--max-warnings=0`; Prettier applies consistent formatting; EditorConfig standardizes
UTF-8, two-space indentation, LF endings, and final newlines. Markdown retains
intentional trailing spaces. `eslint-config-prettier` disables conflicting style
rules so lint and formatting have distinct responsibilities.

```bash
npm run lint
npm run format:check
npm run typecheck
```

`npm run check` runs all three. `npm run lint:fix` and `npm run format` apply local
corrections. These checks complement behavior tests and financial invariants.

## Verification

Run from `backend/`, with Node.js 24 and dependencies installed, or prefix commands
with `docker compose exec api` in the configured Docker environment:

```bash
npm run check
npm run build
npm test
npm run smoke:server
```

`npm test` selects unit and HTTP tests. PostgreSQL integration tests run separately
against the disposable local test container:

```bash
npm run test:db:up
npm run test:integration:local
```

The integration runner validates its local test target and applies migrations.
Never point test tooling at the development Supabase database. Concurrency tests
use independent database connections; controlled gateways exercise lost responses,
restarts, lease expiry, and reconciliation without generating real payments.

Historical acceptance results and their limits are recorded in
[validation-2026-10-09.md](docs/validation-2026-10-09.md). Live financial verification
requires configured signers, SOL for fees, Devnet USDC, and deliberate execution of
the documented [funding smoke](docs/solana-funding-smoke.md) or
[development E2E](docs/e2e-development.md) flow.

## Documentation

The English guides describe the current system. Existing Portuguese runbooks retain
implementation history and operational detail; dated results are historical evidence.

| Guide                                                                              | Contents                                                    |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| [Getting started](docs/getting-started.md)                                         | Installation, configuration, Docker workflow                |
| [System design](docs/architecture.md)                                              | Trust boundaries, data model, concurrency, recovery         |
| [Security](docs/security.md)                                                       | Implemented controls, custody assumptions, unresolved risks |
| [Devnet evidence](docs/devnet-evidence.md)                                         | Public transactions and reproducible verification           |
| [Swagger / OpenAPI](docs/swagger.md)                                               | API exploration, authentication, and initial operations     |
| [Authentication](docs/auth.md)                                                     | Sessions, identity checks, future email confirmation        |
| [Database](docs/database.md)                                                       | Migrations, restricted runtime role, private schema         |
| [Treasuries](docs/treasuries.md) / [Spending controls](docs/spending-controls.md)  | Wallet lifecycle, budgets, policy evaluation                |
| [Employees and invitations](docs/employees-invitations.md)                         | Onboarding and membership                                   |
| [Expenses](docs/expenses.md) / [Workers](docs/workers.md)                          | Authorization, settlement, leases, intervention             |
| [Solana](docs/solana.md) / [Top-ups](docs/topups.md)                               | RPC contracts, deposits, sandbox funding                    |
| [Reporting](docs/reporting.md)                                                     | Dashboard, transactions, exports                            |
| [Operations](docs/operations.md) / [Vercel](docs/vercel.md) / [Cron](docs/cron.md) | Deployment preparation and recovery                         |

## Next milestones

Connect the product interface to this API; complete new signup and external email
delivery; deploy and monitor worker scheduling; improve RPC history availability;
resolve dependency advisories; and move custody toward managed signing infrastructure.
Mainnet, live Pix, and Anchor-based enforcement remain future design phases. See
the [project roadmap](../README.md#roadmap) and [known risks](docs/security.md#known-risks-and-production-work).
