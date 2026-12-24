import { parseArgs } from "node:util";

import type { AdminBootstrapCommand } from "../modules/auth/application/admin-bootstrap.service.js";
import { adminAccountInput } from "../modules/auth/presentation/auth.dto.js";

/**
 * What `pnpm admin:create` was asked to do. Apart from create-admin.ts, which
 * runs as soon as it is imported, so this can be tested.
 */
export interface AdminArgs {
  email?: string | undefined;
  phone?: string | undefined;
  promoteExisting: boolean;
}

/** Throws on an argument the tool does not know (a password, for one: it is never an argument). */
export function parseAdminArgs(argv: readonly string[]): AdminArgs {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      email: { type: "string" },
      phone: { type: "string" },
      "promote-existing": { type: "boolean", default: false },
    },
    strict: true,
  });
  return {
    email: values.email,
    phone: values.phone,
    promoteExisting: values["promote-existing"],
  };
}

/** Throws one error naming everything wrong with the input, by field; values are not repeated. */
export function adminCommand(args: AdminArgs, password: string): AdminBootstrapCommand {
  const { promoteExisting, ...identity } = args;
  const parsed = adminAccountInput.safeParse({ ...identity, password });
  if (!parsed.success) {
    const problems = parsed.error.issues.map(
      (i) => `  - ${i.path.join(".") || "input"}: ${i.message}`,
    );
    throw new Error(`Invalid input:\n${problems.join("\n")}`);
  }
  return { ...parsed.data, promoteExisting };
}
