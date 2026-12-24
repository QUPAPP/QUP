import { describe, expect, it } from "vitest";

import { loginPath, returnPathFrom, safeReturnPath, withReturnPath } from "../src/lib/return-path";

describe("where signing in returns to", () => {
  it.each([
    "/dashboard",
    "/exams/0b9f3c0e-1c2d-4e5f-8a9b-0c1d2e3f4a5b/training",
    "/payment/return?payment=0b9f3c0e-1c2d-4e5f-8a9b-0c1d2e3f4a5b",
    "/exams/e1/profile?trained=s1#gaps",
  ])("follows %s", (path) => {
    expect(safeReturnPath(path)).toBe(path);
  });

  it.each([
    ["an absolute address", "https://evil.example"],
    ["a scheme", "javascript:alert(1)"],
    ["a protocol-relative address", "//evil.example"],
    ["three slashes", "///evil.example"],
    ["a backslash", "/\\evil.example"],
    ["a leading backslash", "\\\\evil.example"],
    ["an encoded slash", "/%2F/evil.example"],
    ["an encoded slash in lower case", "/%2fevil.example"],
    ["an encoded backslash", "/%5Cevil.example"],
    ["a doubly encoded slash", "/%252Fevil.example"],
    ["a tab that browsers drop", "/\t/evil.example"],
    ["a line break that browsers drop", "/\n/evil.example"],
    ["an encoded line break", "/%0d%0aLocation:evil"],
    ["a path that resolves to another site", "/a/..//evil.example"],
    ["a path in dots that resolves to another site", "/.//evil.example"],
    ["a leading space", " /dashboard"],
    ["a relative path", "dashboard"],
    ["an empty value", ""],
    ["nothing", null],
    ["an overlong value", `/${"a".repeat(600)}`],
  ])("refuses %s", (_name, value) => {
    expect(safeReturnPath(value)).toBeNull();
  });

  it.each(["/login", "/login?next=/login", "/register", "/forgot-password"])(
    "does not send the visitor back to %s",
    (path) => {
      expect(safeReturnPath(path)).toBeNull();
    },
  );

  it("survives the trip through the address bar", () => {
    const path = "/payment/return?payment=p1";
    const address = new URL(loginPath(path), "https://qupedu.com");
    expect(address.pathname).toBe("/login");
    expect(returnPathFrom(address.search)).toBe(path);
  });

  it("leaves the address plain when there is nowhere safe to return", () => {
    expect(loginPath("//evil.example")).toBe("/login");
    expect(withReturnPath("/register", null)).toBe("/register");
    expect(returnPathFrom("?next=https%3A%2F%2Fevil.example")).toBeNull();
    expect(returnPathFrom("")).toBeNull();
  });
});
