import { QUESTION_CODE_PATTERN } from "../../questions/questions.contract.js";
import { normaliseText } from "./text-normalisation.js";

/**
 * One spreadsheet row → the canonical question shape of
 * QUESTION_BANK_IMPORT.md ("Canonical Normalized Shape"), or the reasons it
 * cannot be one. Pure. The question bank's own content rules (option and
 * answer counts per type, mappings) are checked afterwards by the questions
 * module, so they are not repeated here.
 */

/** Columns of the file, chosen per field by the person importing. */
export interface ImportMapping {
  /** The question's permanent code; the same code is never imported twice. */
  code?: string;
  stem: string;
  /** 2–6 columns, in option order (A, B, …). */
  options: string[];
  correctAnswer: string;
  skill: string;
  subskill?: string;
  questionType?: string;
  explanation?: string;
  difficulty?: string;
  source?: string;
  /** The reading passage's text. Rows with the same text share one passage. */
  passage?: string;
  /** The figure above the stem: the SHA-256 or the id of an uploaded question image. */
  image?: string;
  /** What a screen reader says instead of the figure. */
  imageAlt?: string;
}

export type RowErrorCode =
  | "CODE_INVALID"
  | "STEM_MISSING"
  | "OPTIONS_TOO_FEW"
  | "CORRECT_ANSWER_MISSING"
  | "CORRECT_ANSWER_UNKNOWN"
  | "CORRECT_ANSWER_AMBIGUOUS"
  | "QUESTION_TYPE_UNKNOWN"
  | "SKILL_UNKNOWN"
  | "SKILL_AMBIGUOUS"
  | "SUBSKILL_UNKNOWN"
  | "SUBSKILL_AMBIGUOUS"
  | "DIFFICULTY_INVALID"
  | "IMAGE_REFERENCE_INVALID"
  | "IMAGE_ALT_MISSING";

export type ImportQuestionType = "SINGLE_CHOICE" | "MULTIPLE_CHOICE" | "TRUE_FALSE";

export interface NormalisedRow {
  code: string | null;
  questionType: ImportQuestionType;
  passage: string | null;
  /** `reference`: a lower-case SHA-256 or asset id, matched to an uploaded image later. */
  image: { reference: string; alt: string } | null;
  stem: string;
  options: { key: string; text: string; isCorrect: boolean }[];
  explanation: string | null;
  difficulty: number;
  /** Exactly one is set: the subskill when the row names one, else the skill. */
  skillId: string | null;
  subskillId: string | null;
  source: string | null;
}

/** The active skills of the chosen taxonomy version. */
export interface ImportOutline {
  skills: {
    id: string;
    code: string;
    name: string;
    subskills: { id: string; code: string; name: string }[];
  }[];
}

const OPTION_KEYS = ["A", "B", "C", "D", "E", "F"];
const ARABIC_LETTERS = ["ا", "ب", "ج", "د", "ه", "و"];
const MIN_OPTIONS = 2;
const PERCENT = 100;
/** 1–9 is a level (1 = easiest of 4, say), not a share: its scale is unknown, so it is refused. */
const SMALLEST_PERCENTAGE = 10;
const DIFFICULTY_SCALE = 1000;
const SHA256_HEX = /^[0-9a-f]{64}$/;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** ADAPTIVE_ENGINE.md §4 authoring defaults, as A2 offers them (OPEN_QUESTIONS.md). */
const DIFFICULTY_WORDS: Record<string, number> = {
  سهل: 0.25,
  easy: 0.25,
  متوسط: 0.5,
  medium: 0.5,
  صعب: 0.75,
  hard: 0.75,
  متقدم: 0.9,
  advanced: 0.9,
};
const DEFAULT_DIFFICULTY = 0.5;

const TYPE_WORDS: Record<string, ImportQuestionType> = {
  single: "SINGLE_CHOICE",
  single_choice: "SINGLE_CHOICE",
  "اختيار من متعدد": "SINGLE_CHOICE",
  "اجابه واحده": "SINGLE_CHOICE",
  multiple: "MULTIPLE_CHOICE",
  multiple_choice: "MULTIPLE_CHOICE",
  "متعدد الاجابات": "MULTIPLE_CHOICE",
  "اكثر من اجابه": "MULTIPLE_CHOICE",
  true_false: "TRUE_FALSE",
  "صح وخطا": "TRUE_FALSE",
  "صح او خطا": "TRUE_FALSE",
};

/**
 * How a file writes its answers. A column of nothing but option letters is
 * read as letters, so an option whose text is the word "a" cannot take the
 * place of option A.
 */
export type AnswerStyle = "LETTERS" | "MIXED";

export function answerStyleOf(answers: readonly string[]): AnswerStyle {
  const parts = answers.flatMap(answerParts);
  return parts.length > 0 && parts.every((part) => letterPosition(part) >= 0) ? "LETTERS" : "MIXED";
}

export function normaliseRow(
  raw: Readonly<Record<string, string>>,
  mapping: ImportMapping,
  outline: ImportOutline,
  answerStyle: AnswerStyle = "MIXED",
): { ok: true; row: NormalisedRow } | { ok: false; errors: RowErrorCode[] } {
  const cell = (column: string | undefined) => (column ? (raw[column] ?? "").trim() : "");
  const errors: RowErrorCode[] = [];

  const code = cell(mapping.code).toUpperCase() || null;
  if (code !== null && !QUESTION_CODE_PATTERN.test(code)) errors.push("CODE_INVALID");

  const stem = cell(mapping.stem);
  if (!stem) errors.push("STEM_MISSING");

  const texts = mapping.options.map(cell).filter((text) => text !== "");
  if (texts.length < MIN_OPTIONS) errors.push("OPTIONS_TOO_FEW");

  const answer = cell(mapping.correctAnswer);
  let correct: Set<number> | null = null;
  if (!answer) errors.push("CORRECT_ANSWER_MISSING");
  else {
    const read = correctPositions(answer, texts, answerStyle);
    if (typeof read === "string") errors.push(read);
    else correct = read;
  }

  const typeCell = normaliseText(cell(mapping.questionType));
  let questionType: ImportQuestionType | undefined;
  if (typeCell) {
    questionType = TYPE_WORDS[typeCell];
    if (!questionType) errors.push("QUESTION_TYPE_UNKNOWN");
  }

  const node = resolveNode(cell(mapping.skill), cell(mapping.subskill), outline);
  if (node.error) errors.push(node.error);

  const difficulty = readDifficulty(cell(mapping.difficulty));
  if (difficulty === null) errors.push("DIFFICULTY_INVALID");

  const image = readImage(cell(mapping.image), cell(mapping.imageAlt));
  if (typeof image === "string") errors.push(image);

  if (errors.length > 0 || !correct || difficulty === null || typeof image === "string") {
    return { ok: false, errors };
  }
  return {
    ok: true,
    row: {
      code,
      passage: cell(mapping.passage) || null,
      image,
      questionType: questionType ?? (correct.size > 1 ? "MULTIPLE_CHOICE" : "SINGLE_CHOICE"),
      stem,
      options: texts.map((text, index) => ({
        key: OPTION_KEYS[index] ?? String(index + 1),
        text,
        isCorrect: correct.has(index),
      })),
      explanation: cell(mapping.explanation) || null,
      difficulty,
      skillId: node.subskillId ? null : node.skillId,
      subskillId: node.subskillId,
      source: cell(mapping.source) || null,
    },
  };
}

const answerParts = (answer: string): string[] =>
  answer
    .split(/[,،;]/)
    .map(normaliseText)
    .filter((part) => part !== "");

/** "b" or "ب" → 1; -1 when the text is not a single option letter. */
function letterPosition(token: string): number {
  const latin = OPTION_KEYS.indexOf(token.toUpperCase());
  return latin >= 0 ? latin : ARABIC_LETTERS.indexOf(token);
}

/**
 * "ب", "B", "2", or an option's own text; several joined by "," or "،".
 * Outside a column of letters, a part that is one option's text and another
 * option's letter or position is refused, never guessed: a wrong answer key
 * would teach the wrong answer.
 */
function correctPositions(
  answer: string,
  options: readonly string[],
  style: AnswerStyle,
): Set<number> | "CORRECT_ANSWER_UNKNOWN" | "CORRECT_ANSWER_AMBIGUOUS" {
  const normalisedOptions = options.map(normaliseText);
  const positions = new Set<number>();
  for (const token of answerParts(answer)) {
    const byMark = /^[1-6]$/.test(token) ? Number(token) - 1 : letterPosition(token);
    const byText = style === "LETTERS" ? -1 : normalisedOptions.indexOf(token);
    const readings = new Set(
      [byText, byMark].filter((position) => position >= 0 && position < options.length),
    );
    if (readings.size > 1) return "CORRECT_ANSWER_AMBIGUOUS";
    const [position] = readings;
    if (position === undefined) return "CORRECT_ANSWER_UNKNOWN";
    positions.add(position);
  }
  return positions.size > 0 ? positions : "CORRECT_ANSWER_UNKNOWN";
}

/** A code names one node; a name counts only when no other node shares it. */
function findNode<T extends { code: string; name: string }>(
  nodes: readonly T[],
  value: string,
): T | "UNKNOWN" | "AMBIGUOUS" {
  const byCode = nodes.filter((node) => node.code.toUpperCase() === value.toUpperCase());
  const found =
    byCode.length > 0
      ? byCode
      : nodes.filter((node) => normaliseText(node.name) === normaliseText(value));
  const [node] = found;
  if (!node) return "UNKNOWN";
  return found.length === 1 ? node : "AMBIGUOUS";
}

function resolveNode(
  skillCell: string,
  subskillCell: string,
  outline: ImportOutline,
): { skillId: string | null; subskillId: string | null; error?: RowErrorCode } {
  const none = { skillId: null, subskillId: null };
  const skill = skillCell ? findNode(outline.skills, skillCell) : "UNKNOWN";
  if (typeof skill === "string") return { ...none, error: `SKILL_${skill}` };
  if (!subskillCell) return { skillId: skill.id, subskillId: null };
  const subskill = findNode(skill.subskills, subskillCell);
  if (typeof subskill === "string") return { ...none, error: `SUBSKILL_${subskill}` };
  return { skillId: skill.id, subskillId: subskill.id };
}

function readImage(
  value: string,
  alt: string,
): NormalisedRow["image"] | "IMAGE_REFERENCE_INVALID" | "IMAGE_ALT_MISSING" {
  if (!value) return null;
  const reference = value.toLowerCase();
  if (!SHA256_HEX.test(reference) && !UUID.test(reference)) return "IMAGE_REFERENCE_INVALID";
  return alt ? { reference, alt } : "IMAGE_ALT_MISSING";
}

/** Below 1 as is, 10–100 as a percentage, or a word; blank → the default. Null when unreadable. */
function readDifficulty(value: string): number | null {
  if (!value) return DEFAULT_DIFFICULTY;
  const normalised = normaliseText(value);
  const word = DIFFICULTY_WORDS[normalised];
  if (word !== undefined) return word;
  if (!/^\d+(\.\d+)?$/.test(normalised)) return null;
  const number = Number(normalised);
  if (number < 1) return Math.round(number * DIFFICULTY_SCALE) / DIFFICULTY_SCALE;
  if (number < SMALLEST_PERCENTAGE || number > PERCENT) return null;
  return Math.round((number / PERCENT) * DIFFICULTY_SCALE) / DIFFICULTY_SCALE;
}
