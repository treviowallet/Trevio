import { randomUUID } from "node:crypto";
import type { SessionGateway, SessionResult } from "../../src/gateways/supabase-session.js";

export function sessionFixture(email = "user@example.test", id = randomUUID()): SessionResult {
  return {
    user: { id, email },
    session: {
      access_token: `access-sentinel-${id}`,
      refresh_token: `refresh-sentinel-${id}`,
      token_type: "bearer",
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
    },
  };
}

export function fakeSessions(result = sessionFixture()): SessionGateway {
  return {
    async signup() {
      return { user: result.user, session: null, requiresEmailConfirmation: true };
    },
    async login() {
      return result;
    },
    async refresh() {
      return result;
    },
  };
}
