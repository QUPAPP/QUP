import { describe, expect, it } from "vitest";

import { suggestMapping } from "../../src/modules/content-import/domain/column-suggestions.js";
import { stemFingerprint } from "../../src/modules/content-import/domain/fingerprint.js";
import {
  answerStyleOf,
  type ImportMapping,
  normaliseRow,
} from "../../src/modules/content-import/domain/row-normaliser.js";

const outline = {
  skills: [
    {
      id: "s-analogy",
      code: "V-ANALOGY",
      name: "التناظر اللفظي",
      subskills: [{ id: "ss-syn", code: "SYN", name: "المترادفات" }],
    },
    { id: "s-algebra", code: "Q-ALG", name: "الجبر", subskills: [] },
  ],
};

const mapping: ImportMapping = {
  stem: "السؤال",
  options: ["أ", "ب", "ج", "د"],
  correctAnswer: "الإجابة الصحيحة",
  skill: "المهارة",
  subskill: "المهارة الفرعية",
  questionType: "النوع",
  explanation: "الشرح",
  difficulty: "الصعوبة",
  source: "المصدر",
};

const row = (overrides: Record<string, string> = {}) => ({
  السؤال: "كم يساوي ٢ + ٢؟",
  أ: "ثلاثة",
  ب: "أربعة",
  ج: "خمسة",
  د: "",
  "الإجابة الصحيحة": "ب",
  المهارة: "q-alg",
  "المهارة الفرعية": "",
  النوع: "",
  الشرح: "جمع بسيط",
  الصعوبة: "",
  المصدر: "",
  ...overrides,
});

describe("row normaliser", () => {
  it("builds a single-choice draft from a typical Arabic row", () => {
    expect(normaliseRow(row(), mapping, outline)).toEqual({
      ok: true,
      row: {
        code: null,
        questionType: "SINGLE_CHOICE",
        passage: null,
        image: null,
        stem: "كم يساوي ٢ + ٢؟",
        options: [
          { key: "A", text: "ثلاثة", isCorrect: false },
          { key: "B", text: "أربعة", isCorrect: true },
          { key: "C", text: "خمسة", isCorrect: false },
        ],
        explanation: "جمع بسيط",
        difficulty: 0.5,
        skillId: "s-algebra",
        subskillId: null,
        source: null,
      },
    });
  });

  it.each([
    ["Latin letter", "b", [false, true, false]],
    ["number", "٣", [false, false, true]],
    ["option text", "خمسة", [false, false, true]],
    ["several, Arabic comma", "أ، ج", [true, false, true]],
  ])("reads the correct answer as a %s", (_name, answer, expected) => {
    const result = normaliseRow(row({ "الإجابة الصحيحة": answer }), mapping, outline);
    expect(result.ok && result.row.options.map((o) => o.isCorrect)).toEqual(expected);
  });

  it("infers multiple choice from several correct answers, and reads explicit types", () => {
    const multi = normaliseRow(row({ "الإجابة الصحيحة": "A,B" }), mapping, outline);
    expect(multi.ok && multi.row.questionType).toBe("MULTIPLE_CHOICE");
    const tf = normaliseRow(
      row({ النوع: "صح وخطأ", أ: "صح", ب: "خطأ", ج: "", "الإجابة الصحيحة": "أ" }),
      mapping,
      outline,
    );
    expect(tf.ok && tf.row.questionType).toBe("TRUE_FALSE");
  });

  it.each([
    ["سهل", 0.25],
    ["صعب", 0.75],
    ["متقدم", 0.9],
    ["Advanced", 0.9],
    ["0.6", 0.6],
    ["٨٠", 0.8],
  ])("reads difficulty %s", (value, expected) => {
    const result = normaliseRow(row({ الصعوبة: value }), mapping, outline);
    expect(result.ok && result.row.difficulty).toBeCloseTo(expected, 5);
  });

  it("maps to the named subskill alone, finding its skill by name with diacritics ignored", () => {
    const result = normaliseRow(
      row({ المهارة: "التَّناظُر اللفظي", "المهارة الفرعية": "المترادفات" }),
      mapping,
      outline,
    );
    expect(result.ok && [result.row.skillId, result.row.subskillId]).toEqual([null, "ss-syn"]);
  });

  it("collects every problem of a broken row", () => {
    const result = normaliseRow(
      row({
        السؤال: " ",
        أ: "",
        ب: "",
        ج: "وحيد",
        "الإجابة الصحيحة": "",
        المهارة: "غير موجودة",
        النوع: "مقالي",
        الصعوبة: "جدًا",
      }),
      mapping,
      outline,
    );
    expect(result).toEqual({
      ok: false,
      errors: [
        "STEM_MISSING",
        "OPTIONS_TOO_FEW",
        "CORRECT_ANSWER_MISSING",
        "QUESTION_TYPE_UNKNOWN",
        "SKILL_UNKNOWN",
        "DIFFICULTY_INVALID",
      ],
    });
  });

  it("flags an answer that names no option, and an unknown subskill", () => {
    expect(normaliseRow(row({ "الإجابة الصحيحة": "هـ" }), mapping, outline)).toEqual({
      ok: false,
      errors: ["CORRECT_ANSWER_UNKNOWN"],
    });
    expect(
      normaliseRow(row({ المهارة: "V-ANALOGY", "المهارة الفرعية": "الأضداد" }), mapping, outline),
    ).toEqual({ ok: false, errors: ["SUBSKILL_UNKNOWN"] });
  });
});

describe("row normaliser: what a bank of thousands gets wrong silently", () => {
  /** Two skills share a name, as in a file whose codes are finer than its names. */
  const twins = {
    skills: [
      { id: "s-1", code: "PHYS-01", name: "حساب الناتج", subskills: [] },
      { id: "s-2", code: "PHYS-02", name: "حساب الناتج", subskills: [] },
    ],
  };

  it("refuses a skill name two skills share, and still finds each by its code", () => {
    expect(normaliseRow(row({ المهارة: "حساب الناتج" }), mapping, twins)).toEqual({
      ok: false,
      errors: ["SKILL_AMBIGUOUS"],
    });
    const byCode = normaliseRow(row({ المهارة: "phys-02" }), mapping, twins);
    expect(byCode.ok && byCode.row.skillId).toBe("s-2");
  });

  it("finds a skill by its code even when another skill is named like that code", () => {
    const outlineWithClash = {
      skills: [
        { id: "s-named", code: "X", name: "ALG", subskills: [] },
        { id: "s-coded", code: "ALG", name: "الجبر", subskills: [] },
      ],
    };
    const result = normaliseRow(row({ المهارة: "ALG" }), mapping, outlineWithClash);
    expect(result.ok && result.row.skillId).toBe("s-coded");
  });

  // An English article question: option C is the word "a", and the key is A.
  const articles = { أ: "the", ب: "an", ج: "a", "الإجابة الصحيحة": "A" };

  it("reads letters as letters in a column that holds nothing else", () => {
    const result = normaliseRow(row(articles), mapping, outline, "LETTERS");
    expect(result.ok && result.row.options.map((o) => o.isCorrect)).toEqual([true, false, false]);
  });

  it("refuses an answer that means two different options", () => {
    expect(normaliseRow(row(articles), mapping, outline)).toEqual({
      ok: false,
      errors: ["CORRECT_ANSWER_AMBIGUOUS"],
    });
    // "3" is the first option's text and the third option's position.
    const numbers = { أ: "3", ب: "1", ج: "2", "الإجابة الصحيحة": "3" };
    expect(normaliseRow(row(numbers), mapping, outline)).toEqual({
      ok: false,
      errors: ["CORRECT_ANSWER_AMBIGUOUS"],
    });
  });

  it("accepts an answer whose readings agree", () => {
    const result = normaliseRow(
      row({ أ: "1", ب: "2", ج: "3", "الإجابة الصحيحة": "2" }),
      mapping,
      outline,
    );
    expect(result.ok && result.row.options.map((o) => o.isCorrect)).toEqual([false, true, false]);
  });

  it.each([
    [["A", "b", "ج", ""], "LETTERS"],
    [["A,B", "د"], "LETTERS"],
    [["A", "خمسة"], "MIXED"],
    [["1", "2"], "MIXED"],
    [["", ""], "MIXED"],
  ])("knows a column of letters: %j", (cells, expected) => {
    expect(answerStyleOf(cells)).toBe(expected);
  });

  it.each(["1", "2", "4", "9"])("refuses %s as a difficulty: a level, not a share", (value) => {
    expect(normaliseRow(row({ الصعوبة: value }), mapping, outline)).toEqual({
      ok: false,
      errors: ["DIFFICULTY_INVALID"],
    });
  });
});

describe("row normaliser: code, passage and image", () => {
  const wide: ImportMapping = {
    ...mapping,
    code: "الرمز",
    passage: "القطعة",
    image: "الصورة",
    imageAlt: "وصف الصورة",
  };
  const SHA = "a".repeat(64);

  it("reads them when present, and leaves them null when blank", () => {
    const full = normaliseRow(
      row({
        الرمز: "qup-gat-0001",
        القطعة: "نص القطعة",
        الصورة: SHA.toUpperCase(),
        "وصف الصورة": "مثلث قائم",
      }),
      wide,
      outline,
    );
    expect(full.ok && full.row).toMatchObject({
      code: "QUP-GAT-0001",
      passage: "نص القطعة",
      image: { reference: SHA, alt: "مثلث قائم" },
    });
    const blank = normaliseRow(row(), wide, outline);
    expect(blank.ok && blank.row).toMatchObject({ code: null, passage: null, image: null });
  });

  it("refuses a code the bank cannot hold, an unreadable image, and one without a description", () => {
    expect(normaliseRow(row({ الرمز: "رمز عربي", الصورة: "GEO-01.png" }), wide, outline)).toEqual({
      ok: false,
      errors: ["CODE_INVALID", "IMAGE_REFERENCE_INVALID"],
    });
    expect(normaliseRow(row({ الصورة: SHA }), wide, outline)).toEqual({
      ok: false,
      errors: ["IMAGE_ALT_MISSING"],
    });
  });
});

describe("fingerprint", () => {
  it("ignores diacritics, tatweel, alef and ya forms, punctuation, spacing and case", () => {
    expect(stemFingerprint("إِذا كانَ  الـعدد  كبيرًا؟")).toBe(stemFingerprint("اذا كان العدد كبيرا"));
    expect(stemFingerprint("Which IS bigger?")).toBe(stemFingerprint("which is bigger"));
    expect(stemFingerprint("مستشفى")).toBe(stemFingerprint("مستشفي"));
    expect(stemFingerprint("كم يساوي ٢")).not.toBe(stemFingerprint("كم يساوي ٣"));
  });
});

describe("column suggestions", () => {
  it("recognises common Arabic and English headers", () => {
    expect(
      suggestMapping([
        "رقم",
        "نص السؤال",
        "الخيار أ",
        "الخيار ب",
        "الخيار ج",
        "الإجابة الصحيحة",
        "المهارة",
        "Difficulty",
        "الشرح",
      ]),
    ).toEqual({
      stem: "نص السؤال",
      options: ["الخيار أ", "الخيار ب", "الخيار ج"],
      correctAnswer: "الإجابة الصحيحة",
      skill: "المهارة",
      difficulty: "Difficulty",
      explanation: "الشرح",
    });
    expect(suggestMapping(["question", "option 2", "option 1", "answer"])).toEqual({
      stem: "question",
      options: ["option 1", "option 2"],
      correctAnswer: "answer",
    });
    expect(
      suggestMapping([
        "code",
        "passage",
        "stem",
        "option_A",
        "option_B",
        "correct_key",
        "skill_id",
      ]),
    ).toEqual({
      code: "code",
      passage: "passage",
      stem: "stem",
      options: ["option_A", "option_B"],
      correctAnswer: "correct_key",
      skill: "skill_id",
    });
    expect(suggestMapping(["رمز السؤال", "القطعة", "السؤال", "الصورة", "وصف الصورة"])).toEqual({
      code: "رمز السؤال",
      passage: "القطعة",
      stem: "السؤال",
      image: "الصورة",
      imageAlt: "وصف الصورة",
      options: [],
    });
  });
});
