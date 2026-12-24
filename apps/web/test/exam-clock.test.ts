import { describe, expect, it } from "vitest";

import { serverClockOffset } from "../src/lib/exam-clock";

const SERVER = "2026-12-24T10:00:00.000Z";
const FIVE_MINUTES = 5 * 60 * 1000;

describe("the mock exam runs on the server's clock", () => {
  it.each([
    ["a device five minutes fast", FIVE_MINUTES],
    ["a device five minutes slow", -FIVE_MINUTES],
    ["a device that is right", 0],
  ])("corrects %s", (_name, drift) => {
    const receivedAt = Date.parse(SERVER) + drift;
    const offset = serverClockOffset(SERVER, receivedAt);
    // Ten seconds later, whatever the device shows, the corrected time is the server's.
    expect(receivedAt + 10_000 + offset).toBe(Date.parse(SERVER) + 10_000);
  });

  it("falls back to the device's clock without a usable server time", () => {
    expect(serverClockOffset(undefined, 1_000)).toBe(0);
    expect(serverClockOffset("not a time", 1_000)).toBe(0);
  });
});
