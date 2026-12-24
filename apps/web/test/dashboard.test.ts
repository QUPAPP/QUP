import { afterEach, describe, expect, it, vi } from "vitest";

import { type ExamProgress, getDashboard, type NextStep } from "../src/lib/api";
import {
  examEntry,
  improvementText,
  nextStepAction,
  nextStepLink,
  nextStepReason,
} from "../src/lib/next-step";

afterEach(() => vi.unstubAllGlobals());

describe("an exam's row in the exam list", () => {
  const progress = (nextStep: NextStep, hasAccess = false): ExamProgress => ({
    exam: { id: "e1", nameAr: "القدرات" },
    hasAccess,
    nextStep,
    standing: null,
  });

  it("does not call an open diagnostic finished", () => {
    const row = examEntry(
      "e1",
      progress({ type: "RESUME_SESSION", sessionId: "s1", sessionType: "MINI_DIAGNOSTIC" }),
    );
    expect(row.status).toBe("لديك جلسة لم تكتمل");
    expect(row.link.href).toBe("/assessments/s1");
  });

  it.each<[string, ExamProgress | "NOT_STARTED", string]>([
    ["nothing started", "NOT_STARTED", "لم تبدأ بعد"],
    ["the diagnostic still to do", progress({ type: "START_MINI_DIAGNOSTIC" }), "لم تبدأ بعد"],
    ["the diagnostic finished", progress({ type: "SUBSCRIBE" }), "أنهيت التشخيص المصغّر"],
    ["a subscriber", progress({ type: "TRAIN", skillName: null }, true), "مشترك في الباقة"],
  ])("says where the student stands with %s", (_name, state, status) => {
    expect(examEntry("e1", state).status).toBe(status);
  });

  it("claims nothing while the student's progress is unknown", () => {
    const row = examEntry("e1", "UNKNOWN");
    expect(row.status).toBeNull();
    expect(row.link.href).toBe("/exams/e1/diagnostic");
  });
});

describe("student dashboard", () => {
  it("reads the caller's own dashboard", async () => {
    const request = vi.fn().mockResolvedValue(Response.json({ exams: [] }));
    vi.stubGlobal("fetch", request);
    await getDashboard();
    expect(request).toHaveBeenCalledWith(
      "/api/v1/me/dashboard",
      expect.objectContaining({ method: "GET", credentials: "same-origin" }),
    );
  });

  it.each<[NextStep, string, string]>([
    [
      { type: "RESUME_SESSION", sessionId: "s1", sessionType: "ADAPTIVE_TRAINING" },
      "/assessments/s1",
      "أكمل التدريب التكيفي",
    ],
    [
      { type: "RESUME_SESSION", sessionId: "s2", sessionType: "PRACTICE" },
      "/assessments/s2",
      "أكمل جلستك",
    ],
    [
      { type: "RESUME_SESSION", sessionId: "s3", sessionType: "MOCK_EXAM" },
      "/assessments/s3",
      "أكمل الاختبار المحاكي",
    ],
    [{ type: "START_MINI_DIAGNOSTIC" }, "/exams/e1/diagnostic", "ابدأ التشخيص المصغّر"],
    [{ type: "SUBSCRIBE" }, "/subscriptions", "اشترك لتكمل رحلتك"],
    [{ type: "START_FULL_DIAGNOSTIC" }, "/exams/e1/full-diagnostic", "ابدأ التشخيص الكامل"],
    [
      { type: "REASSESS", skillId: "k1", skillName: "التناظر" },
      "/exams/e1/skills/k1/reassessment",
      "أعد قياس: التناظر",
    ],
    [{ type: "TRAIN", skillName: "الاستيعاب" }, "/exams/e1/training", "تدرّب على: الاستيعاب"],
    [{ type: "TRAIN", skillName: null }, "/exams/e1/training", "ابدأ التدريب"],
    [{ type: "ALL_MASTERED" }, "/exams/e1/profile", "أتقنت كل المهارات — ملف مهاراتي"],
  ])("links %j", (step, href, label) => {
    expect(nextStepLink(step, "e1")).toEqual({ href, label });
  });

  it.each<NextStep>([
    { type: "RESUME_SESSION", sessionId: "s1", sessionType: "MINI_DIAGNOSTIC" },
    { type: "START_MINI_DIAGNOSTIC" },
    { type: "SUBSCRIBE" },
    { type: "START_FULL_DIAGNOSTIC" },
    { type: "REASSESS", skillId: "k1", skillName: "التناظر" },
    { type: "START_FULL_REASSESSMENT" },
    { type: "TRAIN", skillName: null },
    { type: "ALL_MASTERED" },
  ])("explains and names the action for %j", (step) => {
    expect(nextStepReason(step).length).toBeGreaterThan(10);
    expect(nextStepAction(step)).not.toBe("");
  });

  it("names the paid step by what it opens", () => {
    expect(nextStepAction({ type: "SUBSCRIBE" })).toBe("عرض الباقات");
    expect(nextStepAction({ type: "TRAIN", skillName: "الاستيعاب" })).toBe("ابدأ التدريب");
  });

  it("states improvement in percentage points", () => {
    expect(improvementText(0.42, 0.58)).toBe("+16 نقطة");
    expect(improvementText(0.3, 0.304)).toBe("+أقل من نقطة");
  });
});
