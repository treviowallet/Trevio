import "dotenv/config";
import { parseArgs } from "node:util";
import { z } from "zod";
import { parseEnvironment } from "../src/config/env.ts";
import { createDatabase } from "../src/plugins/database.ts";
import { decideCompanyAdmission } from "../src/modules/companies/admission.ts";
import { ApiError } from "../src/plugins/errors.ts";
import {
  preapproveEmail,
  revokePreapproval,
  preapprovalEmail,
} from "../src/modules/companies/preapprovals.ts";

let database;
try {
  const { values } = parseArgs({
    options: {
      company: { type: "string" },
      action: { type: "string" },
      operator: { type: "string" },
      reason: { type: "string" },
      "contact-email": { type: "string" },
      email: { type: "string" },
      list: { type: "boolean" },
      "list-preapprovals": { type: "boolean" },
      "list-approvals": { type: "boolean" },
      status: { type: "string" },
    },
  });
  // Explicit private operator database credential; never fall back to a user JWT or runtime URL.
  const operatorUrl = z
    .url()
    .refine((url) => /^postgres(ql)?:/.test(url))
    .parse(process.env.OPERATOR_DATABASE_URL);
  const env = parseEnvironment({ ...process.env, DATABASE_URL: operatorUrl });
  database = createDatabase(env);
  const modes = [
    values.list,
    values["list-preapprovals"],
    values["list-approvals"],
    Boolean(values.action),
  ].filter(Boolean);
  if (
    modes.length !== 1 ||
    ((values.list || values["list-preapprovals"] || values["list-approvals"]) &&
      (values.company ||
        values.email ||
        values.operator ||
        values.reason ||
        values["contact-email"]))
  )
    throw new ApiError(400, "INVALID_ADMISSION_ARGUMENTS", "Choose one CLI operation");
  let result;
  if (values.list) {
    const status = z
      .enum(["PENDING", "APPROVED", "REJECTED", "SUSPENDED"])
      .parse(values.status ?? "PENDING");
    result = {
      items: await database.prisma.company.findMany({
        where: { accessStatus: status },
        take: 100,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          legalName: true,
          displayName: true,
          contactEmail: true,
          timezone: true,
          accessStatus: true,
          createdAt: true,
          membership_company_rows: {
            where: { role: "ADMIN", status: "ACTIVE" },
            select: { authUserId: true, role: true },
          },
          auditEvent_company_rows: {
            where: { action: "COMPANY_ADMISSION_DECIDED" },
            orderBy: { createdAt: "desc" },
            take: 1,
            select: { createdAt: true, after: true },
          },
        },
      }),
      limit: 100,
    };
  } else if (values["list-preapprovals"] || values["list-approvals"]) {
    if (values.status)
      throw new ApiError(400, "INVALID_ADMISSION_ARGUMENTS", "Status only filters companies");
    const approvals = await database.prisma.companyPreapproval.findMany({
      take: 100,
      orderBy: { createdAt: "desc" },
      include: { company: { select: { id: true, displayName: true, accessStatus: true } } },
    });
    result = {
      items: approvals.map((row) => ({
        ...row,
        status: row.revokedAt
          ? "REVOKED"
          : (row.company?.accessStatus ?? "ACCEPTED_AWAITING_REGISTRATION"),
      })),
      limit: 100,
    };
  } else if (
    values.action === "preapprove" ||
    values.action === "revoke-preapproval" ||
    (values.action === "approve" && values.email)
  ) {
    if (values.company || values.status || values["contact-email"])
      throw new ApiError(400, "INVALID_ADMISSION_ARGUMENTS", "Use email for preapprovals");
    const decision = await (
      values.action === "revoke-preapproval" ? revokePreapproval : preapproveEmail
    )(database.prisma, { email: values.email, operator: values.operator, reason: values.reason });
    result = {
      changed: decision.changed,
      approval: decision.preapproval,
      company: "company" in decision ? decision.company : null,
    };
  } else {
    if (values.status || (values.email && (values.company || values["contact-email"])))
      throw new ApiError(400, "INVALID_ADMISSION_ARGUMENTS", "Choose one company selector");
    const selectedCompany = values.email
      ? await database.prisma.company.findUnique({
          where: { contactEmail: preapprovalEmail.parse(values.email) },
          select: { id: true },
        })
      : null;
    if (values.email && !selectedCompany)
      throw new ApiError(404, "NOT_FOUND", "Company not found for this email");
    result = await decideCompanyAdmission(database.prisma, {
      companyId: selectedCompany?.id ?? values.company,
      action: values.action,
      operator: values.operator,
      reason: values.reason,
      ...(values["contact-email"] ? { contactEmail: values["contact-email"] } : {}),
    });
  }
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  console.log(
    JSON.stringify({
      status: "BLOCKED",
      code: error instanceof ApiError ? error.code : "ADMISSION_CONFIGURATION_REQUIRED",
    }),
  );
  process.exitCode = 1;
} finally {
  await database?.close();
}
