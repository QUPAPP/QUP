import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { ApiError } from "../src/lib/api";
import { errorMessage } from "../src/lib/messages";

const API_SOURCE = join(import.meta.dirname, "../../api/src");
/** Codes a browser never receives, and the one whose message is the general one. */
const NOT_FOR_STUDENTS = new Set([
  "WEBHOOK_PAYLOAD_INVALID",
  "WEBHOOK_PROVIDER_UNKNOWN",
  "WEBHOOK_SIGNATURE_INVALID",
  // Answers the email provider's delivery events.
  "EMAIL_NOT_FOUND",
  // Printed by the create-admin command.
  "EXISTING_ACCOUNT_UNVERIFIED",
  "INTERNAL_ERROR",
]);

const messageFor = (code: string) => errorMessage(new ApiError(400, code, "server text", null));
const GENERAL = messageFor("NO_SUCH_CODE");

function apiErrorCodes(): string[] {
  const codes = new Set<string>();
  for (const file of globSync("**/*.ts", { cwd: API_SOURCE })) {
    const source = readFileSync(join(API_SOURCE, file), "utf8");
    for (const [, code] of source.matchAll(/readonly code = "([A-Z_]+)"/g)) {
      if (code) codes.add(code);
    }
  }
  const platform = readFileSync(join(API_SOURCE, "common/errors/error-mapping.ts"), "utf8");
  for (const [, code] of platform.matchAll(/code: "([A-Z_]+)"/g)) if (code) codes.add(code);
  return [...codes].sort();
}

describe("error messages", () => {
  it("has Arabic wording for every error code the API can answer with", () => {
    const codes = apiErrorCodes();
    expect(codes.length).toBeGreaterThan(80);
    const missing = codes.filter(
      (code) => !NOT_FOR_STUDENTS.has(code) && messageFor(code) === GENERAL,
    );
    expect(missing).toEqual([]);
  });

  it("names a lost connection instead of calling it unexpected", () => {
    const offline = errorMessage(new TypeError("Failed to fetch"));
    expect(offline).toContain("تعذّر الاتصال");
    expect(offline).not.toBe(GENERAL);
  });

  it("never shows the server's own text", () => {
    expect(messageFor("NO_SUCH_CODE")).not.toContain("server text");
  });

  it("offers the mistake explanation after a mock exam too", () => {
    expect(messageFor("MISTAKE_NOT_FOUND")).toContain("اختبار محاكٍ");
  });
});
