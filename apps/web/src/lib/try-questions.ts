/**
 * One sample question per exam for the public page, written by QUP for
 * illustration. They are marketing copy: not in the question bank, never
 * scored, and labelled on the page as samples.
 */
export interface TryQuestion {
  /** The exam's public name, as the landing page calls it. */
  exam: string;
  /** The skill it measures, shown as training shows it. */
  skill: string;
  stem: string;
  options: readonly string[];
  correctIndex: number;
  explanation: string;
}

export const TRY_QUESTIONS: readonly TryQuestion[] = [
  {
    exam: "القدرات",
    skill: "النسبة المئوية والخصم",
    stem: "اشترى أحمد كتابًا بعد خصم 20%، ودفع 48 ريالًا. كم كان سعر الكتاب قبل الخصم؟",
    options: ["57.6 ريالًا", "60 ريالًا", "68 ريالًا", "38.4 ريالًا"],
    correctIndex: 1,
    explanation:
      "بعد خصم 20% يبقى 80% من السعر، فالسعر الأصلي هو 48 ÷ 0.8 = 60 ريالًا. الخطأ الشائع إضافة 20% إلى 48، والخصم محسوب من السعر الأصلي لا من المبلغ المدفوع.",
  },
  {
    exam: "التحصيلي",
    skill: "قانون نيوتن الثاني",
    stem: "تؤثر قوة محصلة مقدارها 10 نيوتن في جسم كتلته 2 كجم. ما مقدار تسارعه؟",
    options: ["0.2 م/ث²", "8 م/ث²", "5 م/ث²", "20 م/ث²"],
    correctIndex: 2,
    explanation:
      "التسارع يساوي القوة المحصلة مقسومة على الكتلة: 10 ÷ 2 = 5 م/ث². من اختار 20 ضرب القوة في الكتلة بدل القسمة.",
  },
  {
    exam: "STEP",
    skill: "Grammar: since and for",
    stem: "She has worked at the library ___ 2019.",
    options: ["since", "for", "from", "during"],
    correctIndex: 0,
    explanation:
      "نستخدم since مع نقطة بداية محددة مثل 2019، ونستخدم for مع المدة، مثل: for five years.",
  },
];
