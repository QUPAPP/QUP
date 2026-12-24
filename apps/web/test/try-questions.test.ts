import { describe, expect, it } from "vitest";
import { TRY_QUESTIONS } from "../src/lib/try-questions";

describe("landing page sample questions", () => {
  it.each(TRY_QUESTIONS.map((q) => [q.exam, q] as const))(
    "%s has one valid answer among distinct options",
    (_exam, question) => {
      expect(new Set(question.options).size).toBe(question.options.length);
      expect(question.options.length).toBeGreaterThanOrEqual(2);
      expect(question.options[question.correctIndex]).toBeDefined();
      expect(question.explanation.trim()).not.toBe("");
    },
  );

  it("covers each exam once", () => {
    expect(new Set(TRY_QUESTIONS.map((q) => q.exam)).size).toBe(TRY_QUESTIONS.length);
  });
});
