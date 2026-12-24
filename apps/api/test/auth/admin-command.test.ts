import { describe, expect, it } from "vitest";

import { adminCommand, parseAdminArgs } from "../../src/cli/admin-command.js";

/** What `pnpm admin:create` accepts: the arguments, and the password read beside them. */

const PASSWORD = "admin passphrase for testing";

describe("the admin:create command line", () => {
  it("accepts an email and a password, with nothing a sign-up form would add", () => {
    const args = parseAdminArgs(["--email", " Admin@Example.com "]);
    expect(adminCommand(args, PASSWORD)).toEqual({
      email: "admin@example.com",
      password: PASSWORD,
      promoteExisting: false,
    });
  });

  it("accepts a phone number instead of an email", () => {
    const args = parseAdminArgs(["--phone", "+966500000000"]);
    expect(adminCommand(args, PASSWORD)).toMatchObject({ phone: "+966500000000" });
  });

  it("promotes an unverified account only when told to", () => {
    const args = parseAdminArgs(["--email", "a@example.com", "--promote-existing"]);
    expect(adminCommand(args, PASSWORD).promoteExisting).toBe(true);
  });

  it("names every problem, and never repeats the password", () => {
    const problems = (() => {
      try {
        adminCommand(parseAdminArgs(["--email", "not-an-email"]), "short");
      } catch (error) {
        return (error as Error).message;
      }
      return "accepted";
    })();
    expect(problems).toContain("email:");
    expect(problems).toContain("password: must be at least");
    expect(problems).not.toContain("short");
  });

  it("needs an email or a phone number", () => {
    expect(() => adminCommand(parseAdminArgs([]), PASSWORD)).toThrow(/an email, a phone number/);
  });

  it("refuses an argument it does not know, such as a password", () => {
    expect(() => parseAdminArgs(["--email", "a@example.com", "--password", "x"])).toThrow(
      /--password/,
    );
  });
});
