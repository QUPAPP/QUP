import { describe, expect, it } from "vitest";

import { deliveryFailure } from "../src/lib/answer-delivery";
import { ApiError } from "../src/lib/api";

const refusal = (status: number, code: string) => new ApiError(status, code, "", undefined);

describe("a failed answer", () => {
  it.each([
    ["a dropped connection", new TypeError("Failed to fetch")],
    ["a crash after it may have been stored", refusal(500, "INTERNAL_ERROR")],
    ["the proxy giving up on a slow API", refusal(503, "SERVICE_UNAVAILABLE")],
    ["a request timeout", refusal(408, "REQUEST_TIMEOUT")],
  ])("must be sent again unchanged after %s", (_name, error) => {
    expect(deliveryFailure(error)).toBe("UNKNOWN");
  });

  it.each(["ASSESSMENT_ITEM_ALREADY_ANSWERED", "ASSESSMENT_NOT_ACTIVE"])(
    "moves on to the server's next question on %s",
    (code) => {
      expect(deliveryFailure(refusal(409, code))).toBe("SETTLED");
    },
  );

  it.each([
    [422, "INVALID_ANSWER"],
    [429, "RATE_LIMITED"],
    [403, "TRAINING_REQUIRES_ACCESS"],
    [401, "UNAUTHENTICATED"],
  ])("can be changed after a refusal that stored nothing (%i %s)", (status, code) => {
    expect(deliveryFailure(refusal(status, code))).toBe("REFUSED");
  });
});
