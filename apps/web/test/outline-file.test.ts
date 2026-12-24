import { describe, expect, it } from "vitest";

import { readOutlineFile } from "../src/lib/outline-file";

describe("prepared taxonomy file", () => {
  it("is read whole, fields it does not show included", () => {
    const file = {
      domains: [
        {
          code: "AR",
          name: "الحساب",
          weight: 10,
          skills: [{ code: "AR-1", name: "الكسور", weight: 2 }],
        },
      ],
    };
    expect(readOutlineFile(JSON.stringify(file))).toEqual(file);
  });

  it.each([
    ["not JSON", "السؤال,أ"],
    ["another JSON file", '[{"stem":"كم؟"}]'],
    ["no domains", '{"domains":[]}'],
    ["a domain without skills", '{"domains":[{"code":"A","name":"أ","skills":[]}]}'],
  ])("refuses %s", (_, text) => {
    expect(readOutlineFile(text)).toBeNull();
  });
});
