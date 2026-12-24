import { describe, expect, it } from "vitest";

import {
  directionOf,
  type InlinePiece,
  isEnglish,
  paragraphsOf,
  segmentsOf,
} from "../src/lib/text-direction";

const isolatedIn = (text: string) =>
  segmentsOf(text, "rtl")
    .filter((segment) => segment.isolated)
    .map((segment) => segment.text);

describe("the direction of one text", () => {
  it.each([
    ["an Arabic question", "ما ناتج 5 + 3؟", { dir: "rtl" }],
    ["Arabic with an English word", "اخترنا least لأنها أدق.", { dir: "rtl" }],
    ["an English sentence", "She has lived here since 2010.", { dir: "ltr", lang: "en" }],
    ["a Latin symbol", "Mg", { dir: "ltr", lang: "en" }],
    ["a negative number", "-5", { dir: "ltr" }],
    ["an expression", "40 × 5 ÷ 10", { dir: "ltr" }],
    ["Arabic-Indic digits alone", "٤٠٧٠٢", { dir: "ltr" }],
    ["digits with Arabic punctuation", "(٢، ٦)", { dir: "ltr" }],
  ])("%s", (_name, text, expected) => {
    expect(directionOf(text)).toEqual(expected);
  });

  it("calls content English only when nothing in it is Arabic", () => {
    expect(isEnglish("Choose the correct word. least most")).toBe(true);
    expect(isEnglish("Mg Li ما الرمز؟")).toBe(false);
    expect(isEnglish("12 15 18")).toBe(false);
  });
});

describe("expressions inside Arabic text", () => {
  it.each([
    ["a calculation", "نضرب الطول في العرض. الحساب: 8 × 6 = 48.", ["8 × 6 = 48"]],
    ["one without spaces", "يوافق الحساب 972-60؛ للمراجعة", ["972-60"]],
    ["brackets", "الحساب: (20 × 2.5-3) × .8 = 37.6.", ["(20 × 2.5-3) × .8 = 37.6"]],
    ["a power", "يوافق الحساب (3 ÷ 8)^2؛", ["(3 ÷ 8)^2"]],
    ["a function", "الحساب: floor(min(18 ÷ 6,5 ÷ 2)) = 2.", ["floor(min(18 ÷ 6,5 ÷ 2)) = 2"]],
    ["a negative number", "تُدخل القيمة -3 في آلتين.", ["-3"]],
    ["a negative fraction", "الناتج -445/9.", ["-445/9"]],
    ["a negative value of an Arabic variable", "د(س) = -13، وهـ(س) = 7.", ["-13"]],
    ["a negative number after و", "القيمتان 5 و-3 معًا", ["-3"]],
    ["a coordinate pair", "وصورتها (-1, 0)، ثم تصبح", ["(-1, 0)"]],
    ["a named point", "نقطتان: P = (-2, -1) وQ = (-1, 0).", ["P = (-2, -1)", "Q = (-1, 0)"]],
    ["a list in brackets", "فروق القراءات هي [-1, -3, 2].", ["[-1, -3, 2]"]],
    ["an ion's charge", "يقبل Fe³⁺ إلكترونًا", ["Fe³⁺"]],
    ["a signed power in Arabic-Indic digits", "طوله ٦ × ١٠⁻⁷ م.", ["١٠⁻⁷"]],
    ["a root in Arabic-Indic digits", "ومن ثم −√٣/٢.", ["−√٣/٢"]],
  ])("keeps %s together", (_name, text, expected) => {
    expect(isolatedIn(text)).toEqual(expected);
  });

  it.each([
    ["plain numbers", "في الشكل 12 خلية و14 حدًا، والناتج 12.5."],
    ["English words", "نختار apologize for قبل السبب."],
    ["a name with a hyphen", "انتشر كوفيد-19 سريعًا"],
    ["a dash between words and numbers", "الدرجة - 5 من عشرة"],
    ["an expression in Arabic notation", "س − ١ = ٩ ومنها ٢س = ١٠٠"],
    ["Western digits joined to an Arabic variable", "ناتج 5 − 3ت هو"],
    ["the number before an Arabic variable", "المحيط 2 + 3 × س"],
    ["the number after an Arabic variable", "س + 3 = 7"],
    ["an unbalanced bracket", "الأول (12 من عشرين"],
  ])("leaves %s alone", (_name, text) => {
    expect(isolatedIn(text)).toEqual([]);
  });

  it("still isolates a negative result of an Arabic expression", () => {
    expect(isolatedIn("س + 3 = -7")).toEqual(["-7"]);
  });

  it("never changes the text", () => {
    for (const text of [
      "الحساب: (20 × 2.5-3) × .8 = 37.6.",
      "نقطتان: P = (-2, -1) وQ = (-1, 0).\nما البعد؟",
      "((((((((((((1 + 2",
      "",
    ]) {
      for (const dir of ["rtl", "ltr"] as const) {
        const joined = segmentsOf(text, dir).map((segment) => segment.text);
        expect(joined.join("")).toBe(text);
      }
    }
  });

  it("holds a bare expression in Arabic-Indic digits in its written order", () => {
    expect(segmentsOf("٣ × ١٠⁸", "ltr")).toEqual([{ text: "٣ × ١٠⁸", isolated: true }]);
    expect(segmentsOf("40 × 5", "ltr")).toEqual([{ text: "40 × 5", isolated: false }]);
  });

  it("stays quick on hostile input", () => {
    const started = performance.now();
    segmentsOf("(1+".repeat(5_000), "rtl");
    segmentsOf("-".repeat(20_000), "rtl");
    segmentsOf(`${"1+".repeat(10_000)}س`, "rtl");
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});

describe("paragraphs", () => {
  const text = (value: string): InlinePiece => ({ type: "text", text: value });
  const joined = (pieces: InlinePiece[]) =>
    paragraphsOf(pieces).map((paragraph) => ({
      dir: paragraph.direction?.dir ?? null,
      text: paragraph.pieces
        .map((piece) => (piece.type === "text" ? piece.text : `$${piece.latex}$`))
        .join(""),
    }));

  it("keeps the line breaks of a question that reads one way", () => {
    expect(joined([text("العدد ز = ٥.\nما الجزء الحقيقي؟")])).toEqual([
      { dir: "rtl", text: "العدد ز = ٥.\nما الجزء الحقيقي؟" },
    ]);
  });

  it("gives an English passage under an Arabic line its own direction", () => {
    expect(joined([text("اختر الكلمة المناسبة:\nShe ___ here.\nIt is home.")])).toEqual([
      { dir: "rtl", text: "اختر الكلمة المناسبة:" },
      { dir: "ltr", text: "She ___ here.\nIt is home." },
    ]);
  });

  it("puts a line of bare numbers with its neighbours", () => {
    expect(joined([text("احسب:\n8 × 6\nثم اطرح.")])).toEqual([
      { dir: "rtl", text: "احسب:\n8 × 6\nثم اطرح." },
    ]);
    expect(joined([text("1.\nما الناتج؟")])).toEqual([{ dir: "rtl", text: "1.\nما الناتج؟" }]);
  });

  it("keeps a formula in the sentence it belongs to", () => {
    expect(
      joined([text("إذا كان "), { type: "math", latex: "x=2" }, text("، فما قيمة ٢س؟")]),
    ).toEqual([{ dir: "rtl", text: "إذا كان $x=2$، فما قيمة ٢س؟" }]);
  });

  it("decides nothing for a formula on its own", () => {
    expect(joined([{ type: "math", latex: "x=2" }])).toEqual([{ dir: null, text: "$x=2$" }]);
  });
});
