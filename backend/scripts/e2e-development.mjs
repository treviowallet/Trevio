import "dotenv/config";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { startServer } from "../src/server.ts";
import { captureSmtp, invitationFromMessage } from "./support/smtp-capture.mjs";
import { runFinancialPhase } from "./support/e2e-phases.mjs";

// Real Auth/database/RPC, real HTTP and TLS SMTP capture; no remote fixtures/reset.
// All changes to business records go through the authenticated API.
let app, smtp;
const file = ".secrets/e2e-development.json";
let state;
let writes = Promise.resolve();
const save = () => {
  const snapshot = JSON.stringify(state, null, 2) + "\n";
  writes = writes.then(() => writeFile(file, snapshot, { mode: 0o600, flush: true }));
  return writes;
};
try {
  if (process.env.NODE_ENV !== "development") throw new Error("DEVELOPMENT_REQUIRED");
  const phase = process.argv[2] ?? "onboarding";
  if (!["onboarding", "policies", "topup", "replay", "security", "restore"].includes(phase))
    throw new Error("INVALID_E2E_PHASE");
  state = await readFile(file, "utf8")
    .then(JSON.parse)
    .catch((error) => {
      if (error.code !== "ENOENT") throw error;
      return { startedAt: new Date().toISOString(), evidence: [] };
    });
  smtp = await captureSmtp();
  Object.assign(process.env, {
    HOST: "127.0.0.1",
    PORT: "0",
    LOG_LEVEL: "silent",
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: "465",
    INVITATION_FROM: "validation@trevio.invalid",
  });
  app = await startServer();
  const base = app.listeningOrigin;
  const users = JSON.parse(await readFile(".secrets/supabase-users.json", "utf8"));
  const sessions = {};
  async function request(role, method, path, body, expected, headers = {}) {
    const response = await fetch(base + path, {
      method,
      headers: {
        "content-type": "application/json",
        ...(sessions[role]
          ? {
              authorization: `Bearer ${sessions[role].session.access_token}`,
              ...(state.companyId ? { "x-company-id": state.companyId } : {}),
            }
          : {}),
        ...headers,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(55000),
    });
    const data = await response.json();
    assert.equal(
      response.status,
      expected,
      `${method} ${path}: ${response.status} ${data.error?.code ?? ""}`,
    );
    state.evidence.push({ method, path, status: response.status, code: data.error?.code ?? null });
    await save();
    return data;
  }
  for (const role of ["company", "employee"]) {
    // These identities were created/confirmed by the operator. Repeated signup
    // rejection is recorded separately and never presented as a new signup.
    if (phase === "onboarding") await request(undefined, "POST", "/auth/signup", users[role], 400);
    sessions[role] = await request(undefined, "POST", "/auth/login", users[role], 200);
  }
  await writeFile(".secrets/supabase-sessions.json", JSON.stringify(sessions, null, 2) + "\n", {
    mode: 0o600,
    flush: true,
  });
  if (phase !== "onboarding") {
    assert(state.onboardingCompletedAt, "ONBOARDING_REQUIRED");
    const proof = await runFinancialPhase({ phase, state, save, request, app, sessions, base });
    console.log(JSON.stringify({ phase, status: "PASSED", ...proof }));
  } else {
    state.companyId ??= (await request("company", "GET", "/company", undefined, 200)).id;
    const treasuries = (await request("company", "GET", "/treasuries", undefined, 200)).items;
    assert.equal(treasuries.length, 2);
    assert.equal(new Set(treasuries.map((t) => t.walletAddress)).size, 2);
    assert(treasuries.every((t) => t.status === "ACTIVE"));
    state.treasuryId ??= treasuries.find((t) => /Operating/i.test(t.name))?.id;
    assert(state.treasuryId, "OPERATING_TREASURY_REQUIRED");
    const employees = (await request("company", "GET", "/employees", undefined, 200)).items;
    const employee = employees.find((e) => e.email === users.employee.email);
    assert(employee, "EXISTING_EMPLOYEE_REQUIRED");
    Object.assign(state, {
      employeeId: employee.id,
      accountId: employee.spendingAccount.id,
      policyId: employee.policyId,
    });
    const categories = (await request("company", "GET", "/categories", undefined, 200)).items;
    state.categoryId ??= categories.find((c) => c.status === "ACTIVE")?.id;
    const budgets = (await request("company", "GET", "/category-budgets", undefined, 200)).items;
    state.budgetId ??= budgets.find(
      (b) => b.categoryId === state.categoryId && b.treasuryId === state.treasuryId,
    )?.id;
    assert(state.categoryId && state.budgetId && state.policyId);
    if (employee.status === "INVITED") {
      await request("employee", "GET", "/company", undefined, 403);
      const invitation = await request(
        "company",
        "POST",
        `/employees/${employee.id}/invitations`,
        {},
        201,
      );
      state.invitationId = invitation.id;
      await save();
      for (let i = 0; i < 15 && smtp.messages.length === 0; i++) {
        await request(undefined, "POST", "/internal/workers/payments/run", {}, 200, {
          authorization: `Bearer ${process.env.WORKER_SECRET}`,
        });
      }
      assert(smtp.messages.length > 0, "SMTP_CAPTURE_NOT_DELIVERED");
      const token = invitationFromMessage(smtp.messages.at(-1));
      await request("company", "POST", "/invitations/accept", { token }, 403);
      const accepted = await request("employee", "POST", "/invitations/accept", { token }, 200);
      const replay = await request("employee", "POST", "/invitations/accept", { token }, 200);
      assert.deepEqual(accepted, replay);
      state.smtp = { transport: "TLS", delivery: "LOCAL_CAPTURE", forwarded: false };
    }
    await request("employee", "GET", "/company", undefined, 200);
    await request("employee", "PATCH", "/company", { displayName: "Unauthorized change" }, 403);
    state.onboardingCompletedAt = new Date().toISOString();
    state.signup = "OPERATOR_PREEXISTING_CONFIRMED_IDENTITIES";
    await save();
    console.log(
      JSON.stringify({
        phase,
        status: "PASSED",
        smtp: state.smtp,
        companyId: state.companyId,
        employeeId: state.employeeId,
        newSignupProven: false,
      }),
    );
  }
} catch (error) {
  console.error(
    JSON.stringify({
      status: "FAILED",
      code: error.code ?? "E2E_DEVELOPMENT_FAILED",
      detail:
        error instanceof assert.AssertionError || /^[A-Z0-9_]+$/.test(error.message)
          ? error.message
          : undefined,
    }),
  );
  process.exitCode = 1;
} finally {
  await app?.close();
  await smtp?.close();
}
