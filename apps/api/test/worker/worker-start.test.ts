import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * worker.ts runs on import, so this imports it with Nest's context stubbed:
 * what is under test is what the process says before it starts working.
 */

// The repository's .env, if any, is not this test's configuration.
vi.mock("node:fs", async (original) => ({
  ...(await original<typeof import("node:fs")>()),
  existsSync: () => false,
}));

const createApplicationContext = vi.hoisted(() => vi.fn());
vi.mock("@nestjs/core", async (original) => ({
  ...(await original<typeof import("@nestjs/core")>()),
  NestFactory: { createApplicationContext },
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("starting the worker", () => {
  it("says which features its configuration leaves off, as the API does", async () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("DATABASE_URL", "postgresql://user:pass@127.0.0.1:1/never_connected");
    for (const name of ["SNDR_API_KEY", "SNDR_FROM", "OTP_SECRET"]) vi.stubEnv(name, undefined);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const close = vi.fn(async () => {});
    createApplicationContext.mockResolvedValue({
      useLogger: () => {},
      enableShutdownHooks: () => {},
      get: () => ({ run: async () => {} }),
      close,
    });

    await import("../../src/worker.js");
    await vi.waitFor(() => expect(close).toHaveBeenCalled());

    const printed = warn.mock.calls.map(([line]) => String(line)).join("\n");
    expect(printed).toContain("[config] Email is off");
    expect(printed).toContain("SNDR_API_KEY");
  });
});
