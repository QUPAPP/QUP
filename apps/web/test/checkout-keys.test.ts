import { describe, expect, it } from "vitest";

import { CheckoutKeys } from "../src/lib/checkout-keys";

function numberedKeys() {
  let next = 0;
  return new CheckoutKeys(() => {
    next += 1;
    return `key-${next}`;
  });
}

describe("checkout keys", () => {
  it("sends a double click under one key, so it opens one payment", () => {
    const keys = numberedKeys();
    expect(keys.keyFor("plan-a")).toBe("key-1");
    expect(keys.keyFor("plan-a")).toBe("key-1");
  });

  it("starts a new checkout after a failed one", () => {
    const keys = numberedKeys();
    keys.keyFor("plan-a");
    keys.forget("plan-a");
    expect(keys.keyFor("plan-a")).toBe("key-2");
  });

  it("keeps the plans apart", () => {
    const keys = numberedKeys();
    keys.keyFor("plan-a");
    keys.keyFor("plan-b");
    keys.forget("plan-a");
    expect(keys.keyFor("plan-b")).toBe("key-2");
  });
});
