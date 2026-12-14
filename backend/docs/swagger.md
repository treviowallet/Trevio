# Swagger and OpenAPI

[Project overview](../../README.md) · [Backend](../README.md) ·
[Getting started](getting-started.md)

The API generates OpenAPI contracts from its Zod route schemas. Swagger UI provides
an interactive reference for the enabled routes, including treasuries, expenses,
Pix sandbox funding, reporting, exports, and workers. Pix is Brazil's instant
payment system; this implementation simulates its payment confirmation.

## Start the local API

Configure the environment and database using the [installation guide](getting-started.md).
From `backend/`, start the Docker Compose API service:

```bash
docker compose up -d api
curl -fsS http://127.0.0.1:3000/health
```

The API container runs Node.js 24 and connects to Supabase PostgreSQL and Supabase
Auth. Open the local reference after startup:

- [Swagger UI](http://127.0.0.1:3000/docs/)
- [OpenAPI JSON](http://127.0.0.1:3000/docs/json)
- [OpenAPI YAML](http://127.0.0.1:3000/docs/yaml)

Development/test environments include signup, login, and refresh convenience
routes. Production omits those three operations. HTTP tests compare the OpenAPI
inventory with the routes actually registered.

## First request without authentication

Expand **Health → GET /health**, select **Try it out**, and execute the request.
Expect HTTP 200:

```json
{ "status": "ok" }
```

This checks HTTP process liveness only. It does not establish database, Auth, RPC,
or signer readiness. Calling `GET /company` without authentication should return
HTTP 401 with `ACCESS_TOKEN_REQUIRED`.

## Authenticate and select a company

Use a Supabase access token from the same project as the backend. In development
or test, the convenience flow is:

1. Call `POST /auth/signup` with email and password. A successful response contains
   a minimal user and a nullable session.
2. Confirm the email if required by Supabase. A null session before confirmation
   is expected; external confirmation delivery is not established by the recorded
   existing-account acceptance run.
3. Call `POST /auth/login` and copy `session.access_token`.
4. Open **Authorize → supabaseBearer** and paste only the token, without the
   `Bearer` prefix. A publishable key is not a user access token.
5. Call `GET /company` for the current company. If the identity has multiple active
   memberships, supply the company's UUID in `X-Company-Id`.
6. If needed, call `POST /companies` to create a test company. Expect HTTP 201,
   retain its `id`, and use it in subsequent `X-Company-Id` headers. The creator
   receives the `ADMIN` role.

Signup alone creates no company or membership. Employee membership comes through
invitation acceptance. See the [authentication runbook](auth.md) for the contract.

When the access token expires, call `POST /auth/refresh` with the current refresh
token, retain the replacement tokens, and update Swagger authorization. Swagger
keeps authorization only for the current page; provide it again after a reload.

## Create the initial resources

Use the operation schemas and replace example UUIDs and wallet addresses with
resources from the authenticated company.

1. **`POST /categories`:** create a category, expect HTTP 201, and retain its `id`.
   Verify it through `GET /categories`.
2. **`POST /treasuries`:** provide a name and a new `Idempotency-Key`, such as
   `swagger-treasury-001`. Expect HTTP 201 with `PROVISIONING`; retain the treasury
   ID and follow its status through `GET /treasuries`.
3. **`POST /category-budgets`:** use real `categoryId` and `treasuryId` values.
   A null `monthlyLimit` means no category ceiling and does not allocate funds.
4. **`POST /policies`:** replace `allowedCategoryIds` with actual category IDs.
   USDC amounts are decimal strings, for example `"100.000000"`.
5. **`POST /employees`:** provide the real `treasuryId` and exactly one of
   `policyId` or inline `policy`. Registration also creates invitation/outbox work.
6. After invitation acceptance, provisioning, funding, and reconciliation, use
   **`POST /expenses`** with a stable `Idempotency-Key` to request spending.
   Follow the resulting expense through `GET /expenses/:id`.

Each creation request writes to the configured Supabase database. Company and
category creation are not idempotent. For treasury and expense creation, replaying
the same key and normalized body recovers the original result; a different body
under that key conflicts. Use a new key for a new operation.

## Funding and payment status

Creating a treasury does not fund it. Provisioning, payment delivery, and finalized
balance reconciliation are worker responsibilities. SOL pays network fees; it is
separate from the USDC balance.

An expense response of HTTP 202 records authorization and reservation, not completed
settlement. Financial refusals can return HTTP 422. Uncertain chain outcomes can
remain pending while the reservation is preserved. See [expenses](expenses.md),
[Solana](solana.md), and [funding verification](solana-funding-smoke.md).

Pix sandbox orders and events simulate fiat confirmation. Their subsequent test-USDC
delivery uses real Devnet transfers when the server-side funding signer is configured
and funded. There is no real Pix receipt or commercial exchange. See
[top-ups](topups.md) and [public Devnet evidence](devnet-evidence.md).

## Worker authentication

The internal worker endpoint uses **workerBearer** with `WORKER_SECRET`, independently
of the Supabase user token:

```bash
curl -sS -X POST http://127.0.0.1:3000/internal/workers/payments/run \
  -H 'Authorization: Bearer <WORKER_SECRET>' \
  -H 'Content-Type: application/json' \
  --data '{}'
```

It processes eligible jobs across companies, including invitations and financial
operations. It accepts no client-selected payment amount or recipient. Keep this
server-side credential private. See the [worker runbook](workers.md) for execution
budgets, leases, retries, and recovery.

## Troubleshoot database TLS

If `/health` succeeds but database operations fail with `SELF_SIGNED_CERT_IN_CHAIN`,
configure the correct project CA certificate in `DB_SSL_CA` and keep `DB_SSL=verify`.

Obtain the CA certificate from the Supabase project's database SSL configuration.
`DB_SSL_CA` takes the complete PEM contents, including
`-----BEGIN CERTIFICATE-----` and `-----END CERTIFICATE-----`, rather than a file
path. In `.env`, use a double-quoted value containing the PEM line breaks.

Recreate the API service after changing its environment:

```bash
docker compose up -d --no-deps --force-recreate api
```

See the [database runbook](database.md) for TLS and restricted runtime-role setup.
