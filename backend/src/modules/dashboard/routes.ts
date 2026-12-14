import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "@fastify/type-provider-zod";
import { z } from "zod";
import type { Environment } from "../../config/env.js";
import type { PrismaClient } from "../../generated/prisma/client.js";
import type { AuthGateway } from "../../gateways/supabase-auth.js";
import { accessControl } from "../../plugins/auth.js";
import { resourceIdSchema } from "../../utils/resource-id.js";
import { dashboardService } from "./service.js";

const employeeMetrics = z.object({
  employeeId: z.uuid(),
  name: z.string(),
  policyStatus: z.string().nullable(),
  periodType: z.string().nullable(),
  employeeSpendingLimit: z.string().nullable(),
  overageAllowance: z.string().nullable(),
  committedSpend: z.string(),
  spentThisPeriod: z.string(),
  remaining: z.string().nullable(),
  pendingPayments: z.string(),
  spentThisMonth: z.string(),
  periodStart: z.iso.datetime().nullable(),
  periodEnd: z.iso.datetime().nullable(),
});
const common = { timezone: z.string(), asOf: z.iso.datetime() };
const treasuryMetrics = z.object({
  id: z.uuid(),
  name: z.string(),
  status: z.string(),
  walletAddress: z.string(),
  totalBalance: z.string().nullable(),
  pendingPayments: z.string(),
  availableToSpend: z.string().nullable(),
  availableToAllocate: z.string().nullable(),
  allocatedRemaining: z.string().nullable(),
  fundingRequired: z.string().nullable(),
  observation: z.object({
    slot: z.string().nullable(),
    observedAt: z.iso.datetime().nullable(),
    status: z.string(),
    stale: z.boolean(),
    usable: z.boolean(),
  }),
});
const response = z.discriminatedUnion("role", [
  employeeMetrics.extend({ ...common, role: z.literal("EMPLOYEE") }),
  z.object({
    ...common,
    role: z.literal("ADMIN"),
    totalBalance: z.string().nullable(),
    pendingPayments: z.string(),
    availableToSpend: z.string().nullable(),
    availableToAllocate: z.string().nullable(),
    allocatedRemaining: z.string().nullable(),
    fundingRequired: z.string().nullable(),
    spentThisMonth: z.string(),
    committedSpend: z.string(),
    employeeSpendingLimit: z.null(),
    employees: z.array(employeeMetrics),
    treasuries: z.array(treasuryMetrics),
  }),
]);
export function registerDashboard(
  app: FastifyInstance,
  prisma: PrismaClient,
  auth: AuthGateway,
  env: Environment,
) {
  const routes = app.withTypeProvider<ZodTypeProvider>(),
    access = accessControl(auth, prisma),
    service = dashboardService(prisma, env);
  routes.get(
    "/dashboard",
    {
      schema: {
        querystring: z.strictObject({ treasuryId: resourceIdSchema.optional() }),
        response: { 200: response },
      },
    },
    async (request) => service.get(await access.company(request), request.query.treasuryId),
  );
}
