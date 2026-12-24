import { z } from "zod";

import type { ImportBatch, ImportBatchStatus, ImportItemStatus, ImportMapping } from "./import-api";

/**
 * The column-mapping form. It only checks that the required fields are
 * chosen; whether the columns fit the file and the rows are valid is the
 * API's decision (IMPORT_MAPPING_INVALID, row codes).
 */

export const MAX_OPTIONS = 6;
const MIN_OPTIONS = 2;

const OPTIONAL_FIELDS = [
  "code",
  "passage",
  "image",
  "imageAlt",
  "subskill",
  "questionType",
  "explanation",
  "difficulty",
  "source",
] as const satisfies readonly (keyof ImportMapping)[];

export const MAPPING_FIELDS: { field: keyof Omit<ImportMapping, "options">; label: string }[] = [
  { field: "stem", label: "نص السؤال" },
  { field: "correctAnswer", label: "الإجابة الصحيحة" },
  { field: "skill", label: "المهارة (رمزها أو اسمها)" },
  { field: "subskill", label: "المهارة الفرعية (اختياري)" },
  { field: "questionType", label: "نوع السؤال (اختياري)" },
  { field: "explanation", label: "الشرح (اختياري)" },
  { field: "difficulty", label: "الصعوبة (اختياري)" },
  { field: "source", label: "المصدر (اختياري)" },
  { field: "code", label: "رمز السؤال (اختياري)" },
  { field: "passage", label: "قطعة القراءة (اختياري)" },
  { field: "image", label: "بصمة الصورة SHA-256 (اختياري)" },
  { field: "imageAlt", label: "وصف الصورة (يلزم مع الصورة)" },
];

const chosen = z.string().min(1, "اختر عمودًا");

export const mappingFormSchema = z.object({
  taxonomyVersionId: z.string().min(1, "اختر نسخة التصنيف"),
  stem: chosen,
  options: z
    .array(z.string())
    .length(MAX_OPTIONS)
    .refine(
      (columns) => columns.filter((column) => column !== "").length >= MIN_OPTIONS,
      "اختر عمودين للخيارات على الأقل",
    ),
  correctAnswer: chosen,
  skill: chosen,
  subskill: z.string(),
  questionType: z.string(),
  explanation: z.string(),
  difficulty: z.string(),
  source: z.string(),
  code: z.string(),
  passage: z.string(),
  image: z.string(),
  imageAlt: z.string(),
});
export type MappingForm = z.output<typeof mappingFormSchema>;

/** The last mapping used on this batch, else the API's suggestion; "" is "no column". */
export function formFromBatch(batch: ImportBatch): MappingForm {
  const source: Partial<ImportMapping> = batch.mapping ?? batch.suggestedMapping ?? {};
  const options = [...(source.options ?? [])];
  return {
    taxonomyVersionId: batch.taxonomyVersionId ?? "",
    stem: source.stem ?? "",
    options: Array.from({ length: MAX_OPTIONS }, (_, index) => options[index] ?? ""),
    correctAnswer: source.correctAnswer ?? "",
    skill: source.skill ?? "",
    subskill: source.subskill ?? "",
    questionType: source.questionType ?? "",
    explanation: source.explanation ?? "",
    difficulty: source.difficulty ?? "",
    source: source.source ?? "",
    code: source.code ?? "",
    passage: source.passage ?? "",
    image: source.image ?? "",
    imageAlt: source.imageAlt ?? "",
  };
}

export function toProcessBody(form: MappingForm): {
  taxonomyVersionId: string;
  mapping: ImportMapping;
} {
  const mapping: ImportMapping = {
    stem: form.stem,
    options: form.options.filter((column) => column !== ""),
    correctAnswer: form.correctAnswer,
    skill: form.skill,
  };
  for (const field of OPTIONAL_FIELDS) {
    if (form[field] !== "") mapping[field] = form[field];
  }
  return { taxonomyVersionId: form.taxonomyVersionId, mapping };
}

export const ITEM_STATUS_LABELS: Record<ImportItemStatus, string> = {
  PENDING: "لم يُفحص بعد",
  VALID: "جاهز",
  INVALID: "يحتاج تصحيحًا",
  DUPLICATE: "مكرر",
  IMPORTED: "أُنشئت مسودته",
  SKIPPED: "متجاوَز",
};

export const BATCH_STATUS_LABELS: Record<ImportBatchStatus, string> = {
  UPLOADED: "بانتظار ربط الأعمدة",
  QUEUED: "في الانتظار",
  PARSING: "قيد القراءة",
  VALIDATING: "قيد الفحص",
  READY_FOR_REVIEW: "جاهز للمراجعة",
  COMPLETED: "اكتمل",
  PARTIALLY_FAILED: "اكتمل مع رفض بعض الصفوف",
  FAILED: "فشل",
};

const ROW_ERRORS: Record<string, string> = {
  STEM_MISSING: "نص السؤال فارغ",
  OPTIONS_TOO_FEW: "أقل من خيارين",
  CORRECT_ANSWER_MISSING: "الإجابة الصحيحة فارغة",
  CORRECT_ANSWER_UNKNOWN: "الإجابة الصحيحة لا تطابق أي خيار",
  CORRECT_ANSWER_AMBIGUOUS: "الإجابة الصحيحة تحتمل أكثر من خيار؛ اكتب حرف الخيار",
  QUESTION_TYPE_UNKNOWN: "نوع السؤال غير معروف",
  SKILL_UNKNOWN: "المهارة غير موجودة في نسخة التصنيف",
  SUBSKILL_UNKNOWN: "المهارة الفرعية غير موجودة تحت هذه المهارة",
  SKILL_AMBIGUOUS: "اسم المهارة مشترك بين أكثر من مهارة؛ اكتب رمزها",
  SUBSKILL_AMBIGUOUS: "اسم المهارة الفرعية مشترك بين أكثر من مهارة فرعية؛ اكتب رمزها",
  DIFFICULTY_INVALID:
    "الصعوبة غير مفهومة (سهل/متوسط/صعب/متقدم، أو رقم أقل من 1، أو نسبة من 10 إلى 100)",
  CODE_INVALID: "رمز السؤال غير صالح (حروف إنجليزية كبيرة وأرقام و - _ .)",
  IMAGE_REFERENCE_INVALID: "مرجع الصورة ليس بصمة SHA-256 ولا معرّف ملف",
  IMAGE_ALT_MISSING: "الصورة بلا وصف",
  IMAGE_NOT_UPLOADED: "الصورة لم تُرفع بعد؛ ارفعها ثم أعد الفحص",
  OPTION_COUNT: "عدد الخيارات لا يناسب نوع السؤال",
  CORRECT_ANSWER_COUNT: "عدد الإجابات الصحيحة لا يناسب نوع السؤال",
  DUPLICATE_OPTION_KEY: "مفاتيح الخيارات مكررة",
  DUPLICATE_IN_BANK: "السؤال موجود في بنك الأسئلة",
  DUPLICATE_IN_FILE: "السؤال مكرر في هذا الملف",
  DUPLICATE_CODE_IN_BANK: "رمز السؤال مستخدم في بنك الأسئلة",
  DUPLICATE_CODE_IN_FILE: "رمز السؤال مكرر في هذا الملف",
  DRAFT_REJECTED: "رفض بنك الأسئلة إنشاء المسودة",
};

const TAKEN_CODES: readonly string[] = ["DUPLICATE_CODE_IN_BANK", "DUPLICATE_CODE_IN_FILE"];

/** A repeated wording can be judged by a person; a taken code cannot be used twice. */
export const mayIncludeDuplicate = (errors: readonly string[]) =>
  !errors.some((code) => TAKEN_CODES.includes(code));

/** Arabic for a row problem; an unknown code is shown as is rather than hidden. */
export function rowErrorLabel(code: string): string {
  return ROW_ERRORS[code] ?? code;
}
