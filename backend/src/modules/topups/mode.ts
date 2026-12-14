import type { Environment } from "../../config/env.js";
import { ApiError } from "../../plugins/errors.js";

export function requireSandboxMode(env: Environment) {
  if (env.PIX_MODE !== "sandbox" || env.SOLANA_NETWORK !== "devnet")
    throw new ApiError(403, "SANDBOX_DISABLED", "Pix sandbox is disabled in this environment");
}
