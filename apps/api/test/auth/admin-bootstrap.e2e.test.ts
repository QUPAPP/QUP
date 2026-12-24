import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminBootstrapService } from "../../src/modules/auth/application/admin-bootstrap.service.js";
import { ExistingAccountUnverified } from "../../src/modules/auth/domain/auth.errors.js";
import { Permission } from "../../src/modules/rbac/permissions.js";
import {
  deleteE2eUsers,
  E2E_DATABASE_URL,
  e2eEmail,
  e2ePhone,
  e2eSql,
} from "../support/e2e-database.js";
import { TERMS_VERSION } from "../support/terms.js";
import { buildTestApp, testConfig } from "../support/test-app.js";

const COOKIE = "qup_session";
const PASSWORD = "admin passphrase for testing";

let app: NestFastifyApplication;
let bootstrap: AdminBootstrapService;

beforeAll(async () => {
  await deleteE2eUsers();
  ({ app } = await buildTestApp({
    config: testConfig({ DATABASE_URL: E2E_DATABASE_URL, AUTH_RATE_LIMIT_PER_MINUTE: "10000" }),
  }));
  bootstrap = app.get(AdminBootstrapService);
});

afterAll(async () => {
  await app.close();
  await deleteE2eUsers();
  await e2eSql.end();
});

async function signIn(identifier: string, password: string) {
  return app.inject({
    method: "POST",
    url: "/api/v1/auth/login",
    payload: { identifier, password },
  });
}

describe("admin bootstrap", () => {
  it("creates an administrator who holds every permission", async () => {
    const email = e2eEmail("first-admin");
    const result = await bootstrap.ensureAdmin({ email, password: PASSWORD });
    expect(result.outcome).toBe("created");

    const login = await signIn(email, PASSWORD);
    const token = login.cookies.find((c) => c.name === COOKIE)?.value ?? "";
    const me = await app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      cookies: { [COOKIE]: token },
    });

    expect(me.json()).toMatchObject({
      roles: ["ADMIN"],
      permissions: Object.values(Permission).sort(),
    });
  });

  it("records the grant in the audit log, attributed to the system", async () => {
    const { userId } = await bootstrap.ensureAdmin({
      email: e2eEmail("audited"),
      password: PASSWORD,
    });

    const rows = await e2eSql<{ actor_id: string | null; metadata_redacted: unknown }[]>`
      SELECT actor_id, metadata_redacted FROM audit_logs
      WHERE action = 'user.role.grant' AND resource_id = ${userId}`;
    expect(rows).toEqual([{ actor_id: null, metadata_redacted: { role: "ADMIN" } }]);
  });

  it("is idempotent", async () => {
    const email = e2eEmail("twice");
    const first = await bootstrap.ensureAdmin({ email, password: PASSWORD });
    const second = await bootstrap.ensureAdmin({ email, password: PASSWORD });

    expect(second).toEqual({ userId: first.userId, outcome: "already-admin" });
  });

  describe("when the account already exists", () => {
    const OWN_PASSWORD = "the student's own passphrase";

    /** Signs up over HTTP; `verified` marks the address as proved, as a code from the mailbox would. */
    async function existingAccount(
      label: string,
      options: { verified: boolean; phone?: string } = { verified: true },
    ) {
      const email = e2eEmail(label);
      const register = await app.inject({
        method: "POST",
        url: "/api/v1/auth/register",
        payload: {
          email,
          ...(options.phone ? { phone: options.phone } : {}),
          password: OWN_PASSWORD,
          acceptedTermsVersion: TERMS_VERSION,
        },
      });
      expect(register.statusCode).toBe(201);
      const userId = register.json<{ user: { id: string } }>().user.id;
      if (options.verified) {
        await e2eSql`UPDATE users SET email_verified_at = now() WHERE id = ${userId}`;
      }
      return { email, userId, token: register.cookies.find((c) => c.name === COOKIE)?.value ?? "" };
    }

    const rolesOf = async (userId: string) =>
      (
        await e2eSql<{ code: string }[]>`
          SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id
          WHERE ur.user_id = ${userId} ORDER BY r.code`
      ).map((row) => row.code);

    const sessionStatus = async (token: string) =>
      (
        await app.inject({
          method: "GET",
          url: "/api/v1/auth/me",
          cookies: { [COOKIE]: token },
        })
      ).statusCode;

    it("promotes it without changing its password", async () => {
      const { email } = await existingAccount("promoted");

      const result = await bootstrap.ensureAdmin({ email, password: "attacker chosen password" });

      expect(result.outcome).toBe("promoted");
      expect((await signIn(email, OWN_PASSWORD)).statusCode).toBe(200);
      expect((await signIn(email, "attacker chosen password")).statusCode).toBe(401);
    });

    it("signs it out everywhere, so no session from before becomes an administrator's", async () => {
      const { email, token } = await existingAccount("promoted-sessions");
      expect(await sessionStatus(token)).toBe(200);

      await bootstrap.ensureAdmin({ email, password: PASSWORD });

      expect(await sessionStatus(token)).toBe(401);
    });

    it("refuses an account whose email nobody has proved they own", async () => {
      // Anyone can sign up with an address that is not theirs, and wait.
      const { email, userId, token } = await existingAccount("squatted", { verified: false });

      await expect(bootstrap.ensureAdmin({ email, password: PASSWORD })).rejects.toThrow(
        ExistingAccountUnverified,
      );

      expect(await rolesOf(userId)).toEqual(["STUDENT"]);
      expect(await sessionStatus(token)).toBe(200);
    });

    it("refuses an account found by phone: no phone number is ever verified", async () => {
      const phone = e2ePhone();
      // The email is verified, but it is not what the operator named.
      const { userId } = await existingAccount("by-phone", { verified: true, phone });

      await expect(bootstrap.ensureAdmin({ phone, password: PASSWORD })).rejects.toThrow(
        ExistingAccountUnverified,
      );
      expect(await rolesOf(userId)).toEqual(["STUDENT"]);
    });

    it("promotes an unverified account when the operator insists, and still signs it out", async () => {
      const { email, userId, token } = await existingAccount("insisted", { verified: false });

      const result = await bootstrap.ensureAdmin({
        email,
        password: PASSWORD,
        promoteExisting: true,
      });

      expect(result).toEqual({ userId, outcome: "promoted" });
      expect(await rolesOf(userId)).toEqual(["ADMIN", "STUDENT"]);
      expect(await sessionStatus(token)).toBe(401);
    });

    it("leaves an existing administrator alone, sessions included", async () => {
      const email = e2eEmail("already");
      await bootstrap.ensureAdmin({ email, password: PASSWORD });
      const token = (await signIn(email, PASSWORD)).cookies.find((c) => c.name === COOKIE)?.value;

      expect((await bootstrap.ensureAdmin({ email, password: PASSWORD })).outcome).toBe(
        "already-admin",
      );
      expect(await sessionStatus(token ?? "")).toBe(200);
    });
  });
});
