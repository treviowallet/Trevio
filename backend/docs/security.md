# Security model

[Project overview](../../README.md) · [System design](architecture.md) ·
[Devnet evidence](devnet-evidence.md)

Trevio's MVP is a custodial Devnet backend. It implements controls for unauthorized
access, concurrent overspending, replay, and payment uncertainty. This document
describes those controls and their limits; it is not a security certification or
an independent audit.

## Assets and trust assumptions

Protected assets include treasury signing keys, authenticated company data,
spending authorizations, reservations, payment history, and operational credentials.
The API runtime, PostgreSQL administration, and server configuration are trusted.
Clients, request identifiers, submitted amounts, and external event data are not.

Policies are enforced offchain. A compromised signing runtime could bypass the
application's authorization logic. Encrypting keys at rest does not remove this
custody risk because the runtime holds the decryption capability.

## Implemented controls

| Threat                                         | Control                                                                                            | Implementation                                                                                        |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Forged or inappropriate identity               | Supabase claim verification; issuer, audience, expiry, session, and anonymous-user checks          | [Auth gateway](../src/gateways/supabase-auth.ts)                                                      |
| Cross-company resource access                  | Active membership, company-scoped queries, role checks, and composite foreign keys                 | [Access control](../src/plugins/auth.ts), [data model](../prisma/schema.prisma)                       |
| Invitation accepted by the wrong user          | Current provider identity and verified email checked against the invitation                        | [Invitation module](../src/modules/invitations)                                                       |
| Concurrent overspending                        | Ordered financial row locks and atomic reservations                                                | [Financial locks](../src/utils/financial-locks.ts)                                                    |
| Duplicate financial requests                   | Canonical payload hash, scoped idempotency key, transactional replay result                        | [Idempotency utility](../src/utils/idempotency.ts)                                                    |
| Duplicate transfers after a timeout            | Persist signed attempt before broadcast; reconcile original signature and reuse original bytes     | [Worker module](../src/modules/workers), [Solana payment gateway](../src/gateways/solana/payments.ts) |
| Secret envelope substitution or modification   | AES-256-GCM, random 96-bit nonce, authenticated context, and versioned envelope                    | [Secret envelopes](../src/utils/secret-envelope.ts)                                                   |
| Business user invoking privileged work         | Independent worker secret, fixed-size digest comparison, and no client-selected payment parameters | [Worker routes](../src/modules/workers/routes.ts)                                                     |
| Direct public access to business tables        | Private schema, revoked public privileges, forced RLS, and a restricted runtime role               | [Database security SQL](../sql/security.sql)                                                          |
| Sensitive diagnostics exposure                 | Explicit log redaction, sanitized errors, and server-generated request IDs                         | [Logging](../src/utils/logging.ts), [errors](../src/plugins/errors.ts)                                |
| Invalid HTTP input or unwanted browser origins | Zod schemas, body-size limit, Helmet, configured CORS origins                                      | [Application](../src/application.ts), [HTTP configuration](../src/plugins/http.ts)                    |

Auth session endpoints additionally use per-IP, per-instance rate limits. This is
not a distributed rate limit for the entire API.

## Database isolation

The `trevio` schema is accessed through the backend. It must remain outside the
Supabase Data API's exposed schemas. Runtime connections use `trevio_runtime`;
migrations use a separate owner connection. Production configuration requires
verified database TLS.

The runtime role has explicit grants, does not own business tables, and does not
have `BYPASSRLS`. Audit events, evaluations, and assignment history have restricted
mutation privileges and database history guards.

RLS policies allow the backend runtime to access business rows. **They do not
implement tenant-specific JWT isolation for Prisma connections.** Tenant enforcement
depends on API authorization and scoped relationships. A compromised runtime
database credential can access data across companies within its grants.

The existing database runbook also records a separately exposed migration ledger
in `public`. The private business schema does not protect that ledger. Its grants
and RLS require an explicit environment review and remediation before production;
see the [database findings](database.md).

## Signing and secrets

Each treasury has its own signer. Encrypted envelopes are bound to their purpose
and scope with authenticated additional data. Raw signing material is server-side;
public DTOs exclude keys, envelopes, and signed transaction bytes. Decrypted buffers
are cleared where the implementation owns them, without claiming complete memory
erasure across JavaScript or SDK internals.

`WORKER_SECRET`, `PIX_SANDBOX_EVENT_SECRET`, and the treasury encryption key are
independent credentials. The funding signer reference is an identifier, not a key
and not evidence that the signer is configured or funded.

Preserve both encrypted signer records and their encryption key for recovery.
Private backups and transaction journals may contain credentials or recovery
material and belong in restricted storage. They must never be included in public
hackathon evidence. The repository does not yet implement managed KMS/HSM signing
or a complete automated key-rotation lifecycle.

## Financial uncertainty

A timeout, an expired lease, exhausted retries, or an expired blockhash does not
prove that a payment failed. Inconclusive results preserve the original attempt
and reservation. Finalized success settles once; definitive failure releases
credit once. Retrying with a fresh signature requires conclusive evidence and a
new authorization evaluation.

This favors protecting funds over continued spending from a treasury with an
unresolved payment. It can require operator intervention and an RPC provider with
adequate historical coverage.

## Known risks and production work

- **Custody:** isolate signing from the API, introduce managed key infrastructure,
  and define access review, rotation, backup, and incident recovery procedures.
- **Dependencies:** the October 9 validation record cites an earlier audit with
  six advisories, including five high and one moderate. This is a historical
  finding, not a fresh audit result. Triage the current dependency tree and verify
  fixes before a production release.
- **RPC availability:** resolve the historically uncertain Operating attempt and
  validate sufficient transaction history before relying on automatic expiry recovery.
- **Operational controls:** activate and monitor scheduling, alert on aging jobs
  and stale balances, and exercise database and signer recovery.
- **Identity delivery:** validate new signup, external confirmation emails, and
  invitation delivery to controlled real inboxes. Existing-account login and local
  SMTP capture do not establish those delivery paths.
- **Database exposure:** review the migration ledger in `public` and reapply explicit
  privilege controls after schema changes.
- **Independent review:** review authentication, custody, financial invariants, and
  deployment configuration before handling production funds.
- **Live payments:** mainnet and real Pix require provider integration, operational
  readiness, and the applicable legal and compliance work. They are outside this MVP.

These items are tracked limitations, not claims of completed hardening. Current
Devnet transactions and test coverage establish specific behavior within the
[documented verification scope](devnet-evidence.md).
