import assert from "node:assert/strict";
import type { FastifyInstance } from "fastify";
import { authHeaders } from "./auth.js";

// Reuse for resource routes/list/export as modules are added. Callers supply
// known out-of-company IDs and verify both response and unchanged stored data.
export async function assertIsolation(
  app: FastifyInstance,
  options: {
    userId: string;
    ownCompanyId: string;
    otherCompanyId: string;
    requests: Array<{
      method: "GET" | "POST" | "PATCH";
      url: string;
      payload?: Record<string, unknown>;
      foreignResource?: boolean;
    }>;
  },
) {
  for (const request of options.requests) {
    const unauthenticated = await app.inject(request);
    assert.equal(unauthenticated.statusCode, 401);
    const denied = await app.inject({
      ...request,
      headers: authHeaders(
        options.userId,
        request.foreignResource ? options.ownCompanyId : options.otherCompanyId,
      ),
    });
    assert.equal(denied.statusCode, request.foreignResource ? 404 : 403);
    assert.ok(!denied.body.includes(options.otherCompanyId));
  }
}
