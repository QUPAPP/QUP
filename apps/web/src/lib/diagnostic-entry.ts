import type { NextStep } from "./api";

export type DiagnosticEntry =
  | { type: "INTRO" }
  | { type: "RESUME"; sessionId: string }
  | { type: "FINISHED" };

/**
 * What opening the free diagnostic should do, from the server's next step for
 * the exam (undefined when the student has not begun it). Only SUBSCRIBE says
 * the diagnostic is finished; every other step still offers it.
 */
export function diagnosticEntry(nextStep: NextStep | undefined): DiagnosticEntry {
  if (nextStep?.type === "RESUME_SESSION" && nextStep.sessionType === "MINI_DIAGNOSTIC")
    return { type: "RESUME", sessionId: nextStep.sessionId };
  if (nextStep?.type === "SUBSCRIBE") return { type: "FINISHED" };
  return { type: "INTRO" };
}
