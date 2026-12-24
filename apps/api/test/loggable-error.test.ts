import { DrizzleQueryError } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { errorSummary, loggableError } from "../src/infrastructure/logging/loggable-error.js";

/**
 * SECURITY.md "Never log": a failed query carries the values it was given —
 * for a sign-up, an email address and a password hash. Neither the log nor the
 * outbox's last_error may hold them.
 */

const EMAIL = "sara@example.com";
const HASH = "argon2id-hash-71ce";
const SQL = 'insert into "users" ("email", "password_hash") values ($1, $2)';

/** A PostgreSQL error as postgres.js throws it: the server's fields assigned onto an Error. */
function pgError(message: string, fields: Record<string, string>) {
  const error = Object.assign(new Error(message), { severity: "ERROR", ...fields });
  error.name = "PostgresError";
  return error;
}

const uniqueViolation = () =>
  pgError('duplicate key value violates unique constraint "users_email_unique"', {
    code: "23505",
    constraint_name: "users_email_unique",
    table_name: "users",
    detail: `Key (email)=(${EMAIL}) already exists.`,
  });

const failedQuery = (cause: Error) => new DrizzleQueryError(SQL, [EMAIL, HASH], cause);

function expectNoValues(output: unknown) {
  const text = typeof output === "string" ? output : JSON.stringify(output);
  expect(text).not.toContain(EMAIL);
  expect(text).not.toContain(HASH);
  return text;
}

describe("an error as it is logged", () => {
  it("keeps a failed query's SQL, code and constraint, and drops its values", () => {
    const text = expectNoValues(loggableError(failedQuery(uniqueViolation())));
    expect(text).toContain("values ($1, $2)");
    expect(text).toContain("23505");
    expect(text).toContain("users_email_unique");
  });

  it("keeps where a failed query was thrown", () => {
    const logged = loggableError(failedQuery(uniqueViolation())) as { stack: string };
    expect(logged.stack).toContain("loggable-error.test.ts");
  });

  it("finds a failed query under the errors wrapped around it", () => {
    const wrapped = new Error("import failed", {
      cause: new Error("batch 3 failed", { cause: failedQuery(uniqueViolation()) }),
    });
    const text = expectNoValues(loggableError(wrapped));
    expect(text).toContain("import failed");
    expect(text).toContain("23505");

    const together = new AggregateError([failedQuery(uniqueViolation())], "two jobs failed");
    expect(expectNoValues(loggableError(together))).toContain("23505");
  });

  it("withholds a message that quotes the value PostgreSQL could not read", () => {
    const unreadable = pgError(`invalid input syntax for type uuid: "${EMAIL}"`, { code: "22P02" });
    expect(expectNoValues(loggableError(failedQuery(unreadable)))).toContain("22P02");
    expect(expectNoValues(errorSummary(failedQuery(unreadable)))).toContain("22P02");
  });

  it("drops the failing row and context PostgreSQL reports beside the message", () => {
    const check = pgError('new row for relation "users" violates check constraint "users_x"', {
      code: "23514",
      constraint_name: "users_x",
      detail: `Failing row contains (1, ${EMAIL}, ${HASH}).`,
      where: `unnamed portal parameter $1 = '${EMAIL}'`,
    });
    expect(expectNoValues(loggableError(check))).toContain("users_x");
  });

  it("leaves any other error as informative as it was", () => {
    const error = Object.assign(new TypeError("cannot read x"), { operation: "render" });
    expect(loggableError(error)).toMatchObject({
      type: "TypeError",
      message: "cannot read x",
      operation: "render",
      stack: error.stack,
    });
    expect(loggableError("just a string")).toBe("just a string");
  });

  it("survives an error that is its own cause", () => {
    const loop = new Error("loop");
    loop.cause = loop;
    expect(JSON.stringify(loggableError(loop))).toContain("loop");
    expect(errorSummary(loop)).toContain("loop");
  });
});

describe("an error in one line", () => {
  it("puts the reason before the SQL, so cutting the line keeps the reason", () => {
    const summary = expectNoValues(errorSummary(failedQuery(uniqueViolation())));
    expect(summary.indexOf("23505")).toBeLessThan(summary.indexOf("insert into"));
  });

  it("is the message of an ordinary error, followed by its cause", () => {
    expect(errorSummary(new Error("downstream unavailable"))).toBe("downstream unavailable");
    expect(errorSummary(new Error("send failed", { cause: new Error("timeout") }))).toBe(
      "send failed: timeout",
    );
    expect(errorSummary("a string")).toBe("a string");
  });
});
