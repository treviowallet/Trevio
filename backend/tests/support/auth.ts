import { z } from "zod";
import type { AuthGateway } from "../../src/gateways/supabase-auth.js";
import { ApiError } from "../../src/plugins/errors.js";

// Fake identity only for HTTP/database tests. Real gateway uses signed JWT tests.
export function fakeAuthGateway(): AuthGateway {
  return {
    async authenticate(token) {
      if (!z.uuid().safeParse(token).success)
        throw new ApiError(401, "INVALID_ACCESS_TOKEN", "Invalid test identity");
      return { userId: token, token };
    },
    async currentUser(token) {
      return { userId: token, email: `${token}@example.test`, emailVerified: true };
    },
  };
}

export function authHeaders(userId: string, companyId?: string): Record<string, string> {
  return { authorization: `Bearer ${userId}`, ...(companyId ? { "x-company-id": companyId } : {}) };
}
