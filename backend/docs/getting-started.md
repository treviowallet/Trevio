# Getting started

[Project overview](../../README.md) · [Backend reference](../README.md) ·
[Security model](security.md)

## Explore before installing

For a quick product walkthrough, open the
[public demo](https://trevio-pi.vercel.app/demo) or
[product website](https://trevio.framer.website/). The demo uses local sample data
and prepared assistant responses; it requires no backend setup and moves no funds.
The [Devnet evidence](devnet-evidence.md) documents real test-token settlement
performed separately through the backend.

## Prerequisites

- Docker Desktop with Docker Compose.
- Git Bash or another Bash shell for the commands below.
- A development Supabase project with PostgreSQL and email/password Auth.
- Node.js 24 and npm if running scripts directly outside Docker.

Run all backend commands from `backend/`. Use test identities and Devnet tokens.
The Compose service uses the development Supabase database; it does not start the
disposable PostgreSQL integration-test database.

### Docker environment

The API runs in a container built from `node:24-bookworm-slim`. Docker Compose mounts
the backend source, preserves dependencies and generated Prisma Client in named
volumes, and runs `npm run dev` (`tsx watch`). The API is exposed on loopback at
`127.0.0.1:3000`; Supabase supplies the development PostgreSQL database and Auth.

`compose.test.yaml` separately starts disposable PostgreSQL 17 on
`127.0.0.1:55432` for integration tests. The development image and Compose service
are configured for local development; backend deployment and scheduler activation
remain separate operational work.

## 1. Configure the environment

Copy the template only if a local environment file does not already exist:

```bash
test -f .env || cp .env.example .env
```

Complete [.env.example](../.env.example) with the following configuration groups:

| Group                   | Required configuration                                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------------------------- |
| Runtime database        | `DATABASE_URL` using the restricted `trevio_runtime` role; `DB_SSL=verify`; `DB_SSL_CA` if needed             |
| Migrations              | `DIRECT_DATABASE_URL` using the database owner, separately from the runtime credential                        |
| Identity                | `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` from the same project                                           |
| Client origin           | `FRONTEND_URL` matching the intended frontend origin                                                          |
| Worker                  | Independent random `WORKER_SECRET` with at least 32 characters                                                |
| Signing                 | `TREASURY_KEY_ENCRYPTION_KEY`, exactly 32 random bytes encoded as base64                                      |
| Devnet                  | `SOLANA_NETWORK=devnet`, the template's RPC URL and USDC mint                                                 |
| Sandbox                 | `PIX_MODE=sandbox`, independent random `PIX_SANDBOX_EVENT_SECRET`, `SANDBOX_FUNDING_SIGNER_REFERENCE=sandbox` |
| Optional funding signer | `SANDBOX_FUNDING_SIGNER_FILE` pointing to a server-side encrypted signer file                                 |
| Optional invitations    | `SMTP_HOST`, `SMTP_PORT`, `INVITATION_FROM`, and paired SMTP username/password when authentication is used    |

Generate independent secrets locally and copy the values into `.env`:

```bash
openssl rand -hex 32
openssl rand -base64 32
openssl rand -hex 32
```

Use the first value for `WORKER_SECRET`, the second for the treasury encryption key,
and the third for `PIX_SANDBOX_EVENT_SECRET`. Keep `.env` and all signer material
private. `SUPABASE_SECRET_KEY` is optional and must remain server-side.

For persistent local development, use a direct connection when IPv6 is available,
or the Session pooler when IPv4 is needed. Copy host, database name, and port from
the project's connection settings. Supabase commonly uses the database name
`postgres`; `trevio` is the business schema, not the database name. The runtime
adapter selects it from the Prisma configuration.

The default frontend demo port is `8443`, while `.env.example` currently uses
`http://localhost:5173`. Set `FRONTEND_URL` explicitly for the client you intend to
connect. Allow the same intended origins in Supabase Auth redirect settings.

## 2. Prepare the development database

Build the development image, then apply the versioned migrations to the intended
development project through the owner connection:

```bash
docker compose build
docker compose run --rm api npm run db:deploy
```

The image build installs dependencies and generates Prisma Client. It does not
apply migrations automatically.

As the database owner, run [sql/security.sql](../sql/security.sql) in the Supabase
SQL Editor. It creates/configures the restricted `trevio_runtime` role and grants.
Provision its `LOGIN` and password through a private administrative channel, then
set `DATABASE_URL` to that credential. Keep the owner credential only in
`DIRECT_DATABASE_URL`. Do not expose the `trevio` schema through the Data API.

Review the [database runbook](database.md) for TLS, grants, and the separately noted
public migration-ledger finding. Do not run seed/reset or integration fixtures
against this development project.

## 3. Start the API

```bash
docker compose up -d api
docker compose ps
curl -fsS http://127.0.0.1:3000/health
```

Expected response: `{"status":"ok"}`. This is process liveness only. Verify
database access, authentication, and RPC separately before financial operations.
OpenAPI contracts are served at `/docs/`, `/docs/json`, and `/docs/yaml`.
Use [Swagger UI](http://127.0.0.1:3000/docs/) and the
[Swagger guide](swagger.md) to explore the generated contracts and configure
authentication and company headers.

For daily development:

```bash
docker compose logs -f api
docker compose stop api
docker compose start api
```

The source directory is mounted and `tsx watch` reloads TypeScript changes. Exit
log streaming with `Ctrl+C`. If environment values change, recreate the service to
load them. Rebuild when the Dockerfile or image dependencies change; synchronize
the mounted dependency volume with `docker compose exec api npm ci` after dependency
changes.

After editing `.env`, reload its values with:

```bash
docker compose up -d --no-deps --force-recreate api
```

## 4. Prepare a financial demo

Use a confirmed Supabase identity and follow the [manual API flow](manual-development.md)
to create a company, treasury, categories, budgets, policies, and an employee account.
The English [Swagger walkthrough](swagger.md#create-the-initial-resources) provides
a shorter resource-creation sequence.
The backend accepts real Supabase access tokens. Production clients authenticate
through Supabase; backend session convenience routes exist in development/test only.

Treasury provisioning requires SOL for account creation and fees. Spending also
requires Devnet USDC and a fresh reconciled observation. Sandbox top-up delivery
requires a distinct configured funding signer with both SOL and Devnet USDC. A
reference string alone does not configure a signer.

Pix is Brazil's instant payment system. The backend's Pix flow uses simulated
payment confirmation; a configured funding signer then delivers test USDC on
Solana Devnet. It does not process live bank payments or commercial fiat exchange.

Use [the funding runbook](solana-funding-smoke.md) for signer creation and explicit
smoke submission, and [the worker runbook](workers.md) for authenticated worker
rounds. Preserve existing signer files and journals when resuming an environment.
New wallets are for new setups, not a recovery mechanism for unresolved payments.

SMTP is optional for API startup, but required to deliver invitations. Confirming
new Auth users also requires a configured provider email path, separate from the
backend invitation outbox. The acceptance flow used existing confirmed accounts.

For judging without setting up private infrastructure, start with the
[public Devnet evidence](devnet-evidence.md) and
[deployed product demo](https://trevio-pi.vercel.app/demo). Frontend integration with
the API, backend deployment, and remote scheduler activation remain roadmap work.

## 5. Run checks

The backend's `npm run check` combines Prettier formatting checks, ESLint with zero
warnings allowed, and strict TypeScript checks for application and test code.
EditorConfig defines shared encoding, indentation, line endings, and final-newline
conventions within `backend/`.

```bash
docker compose exec api npm run check
docker compose exec api npm run build
docker compose exec api npm test
docker compose exec api npm run smoke:server
```

These use controlled unit/HTTP dependencies rather than proving live settlement.
The [backend verification guide](../README.md#verification) documents disposable
PostgreSQL integration tests. The [Devnet evidence guide](devnet-evidence.md)
separates onchain results from controlled test results.
