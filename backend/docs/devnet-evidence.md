# Solana Devnet evidence

[Project overview](../../README.md) · [System design](architecture.md) ·
[Security model](security.md)

## Verification summary

Three real SPL Token transfers were finalized on **October 9, 2026**. Read-only
queries to `https://api.devnet.solana.com` on **October 11, 2026** rechecked their
historical signature statuses and parsed transaction contents.

All three returned `confirmationStatus: finalized` and `err: null`. The status
query used `searchTransactionHistory: true` and returned context slot `510030875`.
Parsed `getTransaction` responses confirmed `transferChecked`, the expected mint,
six decimals, and the amounts below.

Pix is Brazil's instant payment system. The top-up scenario below uses a simulated
Pix confirmation followed by a real transfer of test USDC on Solana Devnet.

| Scenario                         | Amount in USDC | Atomic units | Finalized slot | Explorer                                                                                                                                              |
| -------------------------------- | -------------: | -----------: | -------------: | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Normal expense                   |       0.000001 |            1 |      509270674 | [Transaction](https://explorer.solana.com/tx/52dp2QqVBY9jBY9qh8HcBi5XbRGj8xxqHCvLiaWyWXTXvGmYzFySPHtNJHzesHqaA5WYY4QK3XKsQ4rkfNffypnM?cluster=devnet) |
| Expense using cumulative overage |       0.000004 |            4 |      509270732 | [Transaction](https://explorer.solana.com/tx/GW2xPBrzaf4eSY9JDBi2mr1Dgi5qEyAvoeKWBNnZocGStHd3fQhZc5z69LK2MR3btr9FHU5Cdv71Pd3icuXxktq?cluster=devnet)  |
| Sandbox top-up delivery          |       0.019685 |        19685 |      509271017 | [Transaction](https://explorer.solana.com/tx/4yZxyzXgV1QaPFGshsPVBF7vFiuFqCoia4QjFrF4ridpkoTKUGaj7F5ufumbRCDrYfuRVarjRhZf34tYCTxn8BwT?cluster=devnet) |

These small amounts intentionally exercise six-decimal precision and settlement
without requiring meaningful test-token balances. They are functional evidence,
not throughput or production-scale benchmarks.

## Public identities

| Identity                                | Address                                        |
| --------------------------------------- | ---------------------------------------------- |
| Network                                 | Solana Devnet                                  |
| USDC mint                               | `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU` |
| Reserve treasury wallet                 | `4DVmpbn398Tc91ntDkrQWJitfsbRvSagunQ4NqzSfttV` |
| Reserve USDC token account              | `5STjBaBpU8gUs8B262idq3o3JUJxDT4bsMw75HQdxCxU` |
| Sandbox funding / demo recipient wallet | `98yTWSh9zm1JzKCNTyA515bYwuWyJ8d2dLxt5hCY4a4t` |
| Funding USDC token account              | `BGfZVYebd2FX7SC7U8XYAwSH9wDS2czrVSW8sCJizdA1` |

The two expenses move tokens from Reserve to the demo recipient. The top-up moves
tokens in the opposite direction. The recipient is the sandbox funding wallet for
this controlled acceptance scenario, rather than an external merchant.

## Historical balance changes

| Transfer        | Reserve before | Reserve after |         Change |
| --------------- | -------------: | ------------: | -------------: |
| Normal expense  |       0.010001 |      0.010000 | -0.000001 USDC |
| Overage expense |       0.010000 |      0.009996 | -0.000004 USDC |
| Top-up delivery |       0.009996 |      0.029681 | +0.019685 USDC |

These are transaction-time balances, not current wallet balances. SOL pays network
fees separately from USDC.

The sandbox order used a simulated BRL amount of `30.00`. With the configured
fees and rate, its delivery amount was `0.019685` USDC. There was no real Pix
receipt or commercial currency exchange.

## What each evidence source establishes

| Evidence                     | Establishes                                                                                        | Does not establish                                    |
| ---------------------------- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Explorer and public RPC      | Signed token movement, mint, amounts, successful finality                                          | Company permissions or policy decisions               |
| Real HTTP acceptance record  | Existing-account Auth, invitation acceptance, expenses, refusals, replay, sandbox order, reporting | New email-confirmed signup or production readiness    |
| PostgreSQL integration tests | Transactional invariants, concurrency, tenant predicates, lease fencing, controlled recovery       | Live network behavior or mainnet safety               |
| Unit and HTTP tests          | Validation, gateway contracts, route behavior, precision                                           | Live identity provider, database, or chain settlement |

The October 9 [acceptance record](validation-2026-10-09.md) reports:

- 69 passing unit/HTTP tests.
- An earlier complete run of 100 PostgreSQL integration tests, followed by a rerun
  of 33 financial regression tests after a correction.
- Eight real HTTP replays of the same expense and four concurrent sandbox events,
  retaining the original operations and one payment attempt per successful payment.
- Refusals for employee period limits and category budgets without new signatures
  or reservations for the declined requests.
- Reserve balance reconciliation matching the exact top-up amount, with no duplicate
  classification as an external deposit.

These are dated execution results. The October 11 documentation update rechecked
public chain evidence; it did not rerun the financial acceptance flow.

## Reproduce the public check

Run this read-only command from a shell with `curl`. It requires no credentials and
does not prepare, sign, or submit a transaction:

```bash
curl -sS https://api.devnet.solana.com \
  -H 'Content-Type: application/json' \
  --data '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "getSignatureStatuses",
    "params": [
      [
        "52dp2QqVBY9jBY9qh8HcBi5XbRGj8xxqHCvLiaWyWXTXvGmYzFySPHtNJHzesHqaA5WYY4QK3XKsQ4rkfNffypnM",
        "GW2xPBrzaf4eSY9JDBi2mr1Dgi5qEyAvoeKWBNnZocGStHd3fQhZc5z69LK2MR3btr9FHU5Cdv71Pd3icuXxktq",
        "4yZxyzXgV1QaPFGshsPVBF7vFiuFqCoia4QjFrF4ridpkoTKUGaj7F5ufumbRCDrYfuRVarjRhZf34tYCTxn8BwT"
      ],
      { "searchTransactionHistory": true }
    ]
  }'
```

Inspect `result.value` in the same order as the signatures. Each successful
historical result has `confirmationStatus: "finalized"`, `err: null`, and the
corresponding slot above. A future null response can reflect RPC history retention
or Devnet changes; it is not by itself proof that a recorded transfer failed.

## Known limitations

The October 9 acceptance record retains an earlier Operating treasury expense in
`SUBMITTING` with a `PREPARED` attempt. Its blockhash expired during diagnosis, and
the public RPC could not supply the historical proof required for safe release or
replacement. The reservation and original signature were preserved. Its signature
and recovery context are in the [acceptance record](validation-2026-10-09.md).

The successful flow continued through Reserve after a spending-account reassignment
through the API. Original commitments remained attached to Operating and continued
to count toward employee consumption. This documents conservative recovery behavior,
not a fully resolved operational state. Its current database status was not
requeried during this documentation update.

External invitation email delivery and new signup confirmation were deferred.
SMTP was exercised against local TLS capture. Deployment and remote Cron activation
were not part of acceptance. The React product demo remains separate from backend
execution.
