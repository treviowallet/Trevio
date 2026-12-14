# Trevio Mobile

[![Expo SDK 58](https://img.shields.io/badge/Expo-SDK%2058-000020?logo=expo)](https://expo.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Fastify](https://img.shields.io/badge/Fastify-API-000000?logo=fastify)](backend/README.md)
[![Supabase](https://img.shields.io/badge/Supabase-local-3FCF8E?logo=supabase&logoColor=white)](backend/supabase/)
[![Branch](https://img.shields.io/badge/branch-dev-blue)](#branch-layout)

Trevio Mobile brings company spending into an Expo app. Sign in with a local
account, register a company, review its dashboard, and follow an expense from
submission to its final status. The app runs alongside an included Fastify API
and an isolated Supabase stack.

**[Quick start](#quick-start) · [Architecture](#architecture) · [Demo walkthrough](#demo-walkthrough) · [Troubleshooting](#troubleshooting)**

## Branch layout

| Branch | Purpose |
| --- | --- |
| `main` | Existing demo |
| `dev` | Mobile development with the local API and Supabase integration |

## Architecture

```mermaid
flowchart LR
    App["Expo app<br/>Expo Router + React Query"]
    Auth["Supabase Auth<br/>local Docker stack"]
    API["Fastify API<br/>company access and expense policy"]
    DB[("Local PostgreSQL")]
    Store["SecureStore<br/>native session storage"]

    App <-->|"Sign-in and token refresh"| Auth
    App <-->|"Save and restore session"| Store
    App -->|"Bearer token · company and expense requests"| API
    API -->|"Verify token signature"| Auth
    Auth -->|"Identity records"| DB
    API -->|"Prisma · company and expense records"| DB
```

The API decides whether a company can operate and whether a spending request can
proceed. The app displays the result, polls while the expense is in progress,
and refreshes the dashboard and activity when it reaches a final state. An
unchanged retry in the current form reuses the same idempotency key.

## Quick start

You need Node.js with npm, Docker with Compose, and an Android emulator,
a compatible Expo Go device, or a browser.

### 1. Start Supabase

From the mobile repository on `dev`:

```bash
cd backend
if [ ! -e supabase/.env.local ]; then
  printf '%s\n' 'SUPABASE_AUTH_EXTERNAL_URL=http://127.0.0.1:54321/auth/v1' > supabase/.env.local
fi
npx --yes supabase@3.6.0 start
npx --yes supabase@3.6.0 status
```

For an existing setup, edit the issuer in `supabase/.env.local` only if needed.
For a physical device, use the development machine's LAN address in the issuer
and keep the backend's `SUPABASE_URL` consistent with it. If you change the
issuer after starting Supabase, restart the local stack to apply it.

### 2. Configure and start the API

Copy [the backend environment template](backend/.env.example) to
`backend/.env` if the file does not exist. Set these values for the local stack:

| Setting | Local value |
| --- | --- |
| `DATABASE_URL`, `DIRECT_DATABASE_URL`, `OPERATOR_DATABASE_URL` | Use the database URL from local Supabase status. In Compose, replace its host with `host.docker.internal` and keep port `54322`. |
| `DB_SSL` | `disable` for the local Docker database |
| `SUPABASE_URL` | The URL used in the Auth issuer, without `/auth/v1`. Use a host address reachable from the API container, such as the development machine's LAN IP. If using a loopback issuer, point `SUPABASE_JWKS_URL` at `http://host.docker.internal:54321/auth/v1/.well-known/jwks.json`. |
| `SUPABASE_PUBLISHABLE_KEY` | Publishable key from the local Supabase CLI |
| `FRONTEND_URL` | Expo web origin, typically `http://localhost:8081` |
| `WORKER_SECRET` | Generate with `openssl rand -hex 32` |
| `TREASURY_KEY_ENCRYPTION_KEY` | Generate separately with `openssl rand -base64 32` |
| `PIX_MODE` | `disabled` |

From `backend/`:

```bash
docker compose build api
docker compose run --rm api npm run db:deploy
docker compose up -d api
curl --fail http://127.0.0.1:3300/health
```

The migration command applies the schema to your local database.
[Swagger UI](http://127.0.0.1:3300/docs/) shows the API routes and schemas.

### 3. Run the app

Back in the repository root, copy [.env.example](.env.example) to
`.env.local` if needed. Use the local publishable key and select the host
that the app can reach:

| Client | Host for app URLs |
| --- | --- |
| Browser on the development machine | `127.0.0.1` |
| Android Studio emulator | `10.0.2.2` |
| Physical device on the same Wi-Fi | Development machine's LAN IP |

Set `EXPO_PUBLIC_TREVIO_API_URL` to `http://<host>:3300` and
`EXPO_PUBLIC_SUPABASE_URL` to `http://<host>:54321`. The only Supabase key
the app needs is `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Expo bundles public
variables into the client. Keep database URLs, signing material and worker
secrets in the backend environment file.

```bash
npm ci
npm start
```

Press `a` to open Android or `w` to open the web build.

## Demo walkthrough

1. Choose **Entrar na conta local** and create a disposable account.
2. Open **Gastos da empresa** and register a company.
3. From `backend/`, approve the email used in step 1:

   ```bash
   docker compose exec -T api npm run company:admission -- \
     --email demo@trevio.local \
     --action approve \
     --operator local-demo \
     --reason "Local demo approval"
   ```

4. Refresh access in the app and open the dashboard. A fresh database has no
   treasury or transactions. The screen shows those empty states from the API.
5. To exercise expense submission, set up the company spending account and
   related resources using the [backend walkthrough](backend/docs/manual-development.md).
   With a configured account and a nonoperational treasury, the API can record a
   real decline. A confirmed on-chain payment requires a funded Solana Devnet
   treasury and the worker flow described in that walkthrough.

## Repository layout

| Path | Contents |
| --- | --- |
| `src/app/` | Expo Router screens and navigation |
| `src/features/company/` | Company API contracts and expense status mapping |
| `src/lib/` | HTTP client and Supabase session handling |
| `backend/` | Fastify API, Prisma migrations, local Supabase config and API docs |

## Development commands

```bash
npm run lint
npm run typecheck
npm run test:api
```

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| App cannot reach the API | Check `docker compose ps` in `backend/`, then check port `3300` and the client host in `.env.local`. Restart Expo after changing environment variables. |
| Login works but the API returns `401` | Check that the API expects the exact issuer emitted by local Supabase, including the `/auth/v1` suffix. Verify that the API container can reach the JWKS URL. |
| Dashboard returns `403` | Confirm that the account belongs to the company and that an operator has approved the company. |
| Expense options are empty | Check that the company has an assigned spending account and available categories. |

Stop the API with `docker compose stop api` and stop the local Supabase stack
with `npx --yes supabase@3.6.0 stop`, both from `backend/`.
