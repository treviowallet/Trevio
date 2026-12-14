import { randomUUID } from "node:crypto";
import Fastify, { LogController, type FastifyServerOptions } from "fastify";
import type { ZodTypeProvider } from "@fastify/type-provider-zod";
import { z } from "zod";
import type { Environment } from "./config/env.js";
import { registerErrors } from "./plugins/errors.js";
import { registerHttp } from "./plugins/http.js";
import { registerDocumentation } from "./plugins/documentation.js";
import type { Database } from "./plugins/database.js";
import { createAuthGateway, type AuthGateway } from "./gateways/supabase-auth.js";
import { registerCompanies } from "./modules/companies/routes.js";
import { registerTreasuries } from "./modules/treasuries/routes.js";
import { registerCategories } from "./modules/categories/routes.js";
import { registerCategoryBudgets } from "./modules/category-budgets/routes.js";
import { registerPolicies } from "./modules/policies/routes.js";
import { registerEmployees } from "./modules/employees/routes.js";
import { registerInvitations } from "./modules/invitations/routes.js";
import { registerExpenses } from "./modules/expenses/routes.js";
import { registerTopups } from "./modules/topups/routes.js";
import { registerDashboard } from "./modules/dashboard/routes.js";
import { registerTransactions } from "./modules/transactions/routes.js";
import { registerPaymentWorker } from "./modules/workers/routes.js";
import type { WorkerDependencies } from "./modules/workers/round.js";
import { createSessionGateway, type SessionGateway } from "./gateways/supabase-session.js";
import { registerSessions } from "./modules/auth/routes.js";
import { registerAccountDeletion } from "./modules/auth/account-deletion.js";
import {
  createAccountDeletionGateway,
  type AccountDeletionGateway,
} from "./gateways/account-deletion.js";
import { loggerOptions } from "./utils/logging.js";
import { accessControl } from "./plugins/auth.js";
import {
  createPrivyIdentityGateway,
  type PrivyIdentityGateway,
} from "./gateways/privy-identity.js";
import { registerPrivyIdentityProof } from "./modules/auth/privy-proof.js";
import {
  createPrivyWalletProofGateway,
  type PrivyWalletProofGateway,
} from "./gateways/privy-wallet-proof.js";

export interface AppDependencies {
  env: Environment;
  logger?: FastifyServerOptions["logger"];
  close?: () => Promise<void>;
  database?: Database;
  auth?: AuthGateway;
  sessions?: SessionGateway;
  accountDeletion?: AccountDeletionGateway;
  worker?: WorkerDependencies;
  privyIdentity?: PrivyIdentityGateway;
  privyWalletProof?: PrivyWalletProofGateway;
}

export function buildApp(dependencies: AppDependencies) {
  const app = Fastify({
    logger: dependencies.logger ?? loggerOptions(dependencies.env.LOG_LEVEL),
    logController: new LogController({ disableRequestLogging: true }),
    requestIdHeader: false,
    genReqId: () => randomUUID(),
    bodyLimit: 1024 * 1024,
  }).withTypeProvider<ZodTypeProvider>();

  registerErrors(app);
  registerHttp(app, dependencies.env);
  registerDocumentation(app);
  // Swagger must register its onRoute hook before API routes.
  app.after(() => {
    if (dependencies.env.NODE_ENV !== "production")
      registerPrivyIdentityProof(
        app,
        dependencies.auth ?? createAuthGateway(dependencies.env),
        dependencies.privyIdentity ?? createPrivyIdentityGateway(dependencies.env),
        dependencies.privyWalletProof ?? createPrivyWalletProofGateway(dependencies.env),
        dependencies.database
          ? accessControl(
              dependencies.auth ?? createAuthGateway(dependencies.env),
              dependencies.database.prisma,
            ).admin
          : undefined,
      );
    if (dependencies.env.NODE_ENV !== "production")
      registerSessions(
        app,
        dependencies.env,
        dependencies.sessions ?? createSessionGateway(dependencies.env),
      );
    if (dependencies.database) {
      app.decorate("db", dependencies.database.prisma);
      app.addHook("onClose", dependencies.database.close);
      const auth = dependencies.auth ?? createAuthGateway(dependencies.env);
      registerAccountDeletion(
        app,
        dependencies.database.prisma,
        auth,
        dependencies.accountDeletion ?? createAccountDeletionGateway(dependencies.env),
      );
      registerCompanies(app, dependencies.database.prisma, auth);
      registerTreasuries(app, dependencies.database.prisma, auth, dependencies.env);
      registerCategories(app, dependencies.database.prisma, auth);
      registerCategoryBudgets(app, dependencies.database.prisma, auth, dependencies.env);
      registerPolicies(app, dependencies.database.prisma, auth);
      registerEmployees(app, dependencies.database.prisma, auth, dependencies.env);
      registerInvitations(app, dependencies.database.prisma, auth, dependencies.env);
      registerExpenses(app, dependencies.database.prisma, auth, dependencies.env);
      registerTopups(app, dependencies.database.prisma, auth, dependencies.env);
      registerDashboard(app, dependencies.database.prisma, auth, dependencies.env);
      registerTransactions(app, dependencies.database.prisma, auth);
      registerPaymentWorker(
        app,
        dependencies.database.prisma,
        dependencies.env,
        dependencies.worker,
      );
    }
    app.get(
      "/health",
      {
        schema: { response: { 200: z.object({ status: z.literal("ok") }) } },
      },
      async () => ({ status: "ok" as const }),
    );
  });
  if (dependencies.close) app.addHook("onClose", dependencies.close);
  return app;
}
