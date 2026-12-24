import { describe, expect, it } from "vitest";

import type { RichContent } from "../src/lib/api";
import {
  optionIndexForKey,
  optionIndexForPress,
  optionLabel,
  optionLetter,
  optionRowDirection,
  optionScriptOf,
} from "../src/lib/diagnostics";

const text = (value: string): RichContent => ({ blocks: [{ type: "text", text: value }] });
const question = (stem: string, options: string[]) => ({
  stem: text(stem),
  options: options.map((option) => ({ content: text(option) })),
});

describe("option labels follow the question's language", () => {
  it("shows A–D on an English question", () => {
    const script = optionScriptOf(question("She ___ here.", ["live", "lives", "living", "lived"]));
    expect([0, 1, 2, 3].map((index) => optionLabel(index, script))).toEqual(["A", "B", "C", "D"]);
  });

  it.each([
    ["an Arabic question", question("ما ناتج ٢ + ٣؟", ["5", "6"])],
    ["Latin symbols under an Arabic question", question("ما رمز المغنيسيوم؟", ["Mg", "Li"])],
    ["Arabic choices under an English word", question("resilient", ["مرن", "ضعيف"])],
    ["numbers alone", question("8 × 6", ["48", "14"])],
  ])("shows أ–د on %s", (_name, shown) => {
    expect(optionLabel(0, optionScriptOf(shown))).toBe("أ");
  });

  it("finds the key marked A while the keyboard is set to Arabic", () => {
    expect(optionIndexForPress({ key: "ش", code: "KeyA" }, 4, "latin")).toBe(0);
    expect(optionIndexForPress({ key: "b", code: "KeyB" }, 4, "latin")).toBe(1);
    expect(optionIndexForPress({ key: "3", code: "Digit3" }, 4, "latin")).toBe(2);
    expect(optionIndexForPress({ key: "ش", code: "KeyA" }, 4, "arabic")).toBeNull();
    expect(optionIndexForPress({ key: "ب", code: "KeyF" }, 4, "arabic")).toBe(1);
  });
});

describe("question player options", () => {
  it("labels options with Arabic letters in display order", () => {
    expect([0, 1, 2, 3].map(optionLetter)).toEqual(["أ", "ب", "ج", "د"]);
    expect(optionLetter(20)).toBe("21");
  });

  it.each([
    ["1", 0],
    ["4", 3],
    ["٢", 1],
    ["c", 2],
    ["D", 3],
    ["أ", 0],
    ["ا", 0],
    ["ج", 2],
  ])("maps the key %s to option %i", (key, index) => {
    expect(optionIndexForKey(key, 4)).toBe(index);
  });

  it("ignores keys beyond the options shown and unrelated keys", () => {
    expect(optionIndexForKey("5", 4)).toBeNull();
    expect(optionIndexForKey("e", 4)).toBeNull();
    expect(optionIndexForKey("Enter", 4)).toBeNull();
    expect(optionIndexForKey("x", 4)).toBeNull();
  });
});

describe("the direction of an option's row", () => {
  it("runs from the left for an English question and follows the page otherwise", () => {
    expect(optionRowDirection("latin")).toBe("ltr");
    expect(optionRowDirection("arabic")).toBeUndefined();
  });
});
