import { describe, expect, it } from "vitest";
import { diagnosticEntry } from "../src/lib/diagnostic-entry";

describe("diagnosticEntry", () => {
  it("shows the introduction to a student who has not begun", () => {
    expect(diagnosticEntry(undefined)).toEqual({ type: "INTRO" });
    expect(diagnosticEntry({ type: "START_MINI_DIAGNOSTIC" })).toEqual({ type: "INTRO" });
  });

  it("goes straight back to a diagnostic left unfinished", () => {
    expect(
      diagnosticEntry({
        type: "RESUME_SESSION",
        sessionId: "s1",
        sessionType: "MINI_DIAGNOSTIC",
      }),
    ).toEqual({ type: "RESUME", sessionId: "s1" });
  });

  it("never resumes another kind of session as the diagnostic", () => {
    expect(
      diagnosticEntry({
        type: "RESUME_SESSION",
        sessionId: "s1",
        sessionType: "ADAPTIVE_TRAINING",
      }),
    ).toEqual({ type: "INTRO" });
  });

  it("leads a student who finished it to the result", () => {
    expect(diagnosticEntry({ type: "SUBSCRIBE" })).toEqual({ type: "FINISHED" });
  });
});
