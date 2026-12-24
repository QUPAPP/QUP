import { Inject, Injectable } from "@nestjs/common";

import { SYSTEM_ACTOR } from "../../../common/actor.js";
import { ExistingAccountUnverified } from "../domain/auth.errors.js";
import {
  AUTH_STORE,
  type AuthStore,
  CLOCK,
  type Clock,
  PASSWORD_HASHER,
  type PasswordHasher,
} from "../domain/ports.js";

/** Already validated at the boundary (the CLI), under the identity and password rules of sign-up. */
export interface AdminBootstrapCommand {
  email?: string | undefined;
  phone?: string | undefined;
  password: string;
  /** Promote an existing account even though its identifier was never verified. */
  promoteExisting?: boolean | undefined;
}

export type AdminBootstrapOutcome = "created" | "promoted" | "already-admin";

/**
 * Creates the first administrator — there is deliberately no HTTP endpoint for
 * this. Run through the CLI (`pnpm admin:create`) by someone with server access.
 *
 * Idempotent. When an account with the identifier already exists, it is
 * granted ADMIN and its password is left untouched: running the tool must not
 * become a way to take over an existing account by resetting its password.
 *
 * The reverse is guarded too. Anyone can sign up with an address that is not
 * theirs and wait for it to be promoted, so an account whose identifier was
 * never verified is refused unless the operator insists, and promotion signs
 * the account out everywhere.
 */
@Injectable()
export class AdminBootstrapService {
  constructor(
    @Inject(AUTH_STORE) private readonly store: AuthStore,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async ensureAdmin(
    command: AdminBootstrapCommand,
  ): Promise<{ userId: string; outcome: AdminBootstrapOutcome }> {
    const existing = command.email
      ? await this.store.findCredentialsByEmail(command.email)
      : command.phone
        ? await this.store.findCredentialsByPhone(command.phone)
        : null;

    if (existing) return this.promote(existing.userId, command);

    const user = await this.store.createAdmin(
      {
        email: command.email ?? null,
        phone: command.phone ?? null,
        passwordHash: await this.hasher.hash(command.password),
        displayName: null,
        // Made by an operator at the command line, not through the sign-up page.
        consent: null,
      },
      SYSTEM_ACTOR,
    );
    return { userId: user.id, outcome: "created" };
  }

  private async promote(
    userId: string,
    command: AdminBootstrapCommand,
  ): Promise<{ userId: string; outcome: AdminBootstrapOutcome }> {
    const { roles } = await this.store.loadAccess(userId);
    if (roles.includes("ADMIN")) return { userId, outcome: "already-admin" };

    // The account was found by email when one was given, else by phone — and nothing verifies a phone.
    const identifier = command.email ? "email" : "phone";
    const verified =
      identifier === "email" && (await this.store.findProfile(userId))?.emailVerifiedAt != null;
    if (!verified && !command.promoteExisting) throw new ExistingAccountUnverified(identifier);

    const promoted = await this.store.promoteToAdmin(userId, SYSTEM_ACTOR, this.clock.now());
    return { userId, outcome: promoted ? "promoted" : "already-admin" };
  }
}
