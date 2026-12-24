/**
 * Which way a piece of question or chat text reads, as pure functions.
 *
 * The page is right to left. An English passage, a bare number or an
 * expression shown in it unmarked is reordered by the browser: "-5" reads
 * "5-", and "8 × 6 = 48" reads backwards. Nothing here changes a character;
 * it only says where the direction must be set.
 */

export interface TextDirection {
  dir: "rtl" | "ltr";
  /** English text also names its language, for screen readers and fonts. */
  lang?: "en";
}

// Letters only: Arabic-Indic digits and Arabic punctuation do not make a text Arabic.
const ARABIC_LETTER = /(?=\p{L})\p{Script=Arabic}/u;
const LATIN_LETTER = /(?=\p{L})\p{Script=Latin}/u;
const ARABIC_INDIC_DIGIT = /[٠-٩]/;

const RIGHT_TO_LEFT: TextDirection = { dir: "rtl" };
const ENGLISH: TextDirection = { dir: "ltr", lang: "en" };
const LEFT_TO_RIGHT: TextDirection = { dir: "ltr" };

export const hasArabicLetters = (text: string): boolean => ARABIC_LETTER.test(text);

/** The direction the letters ask for, or null for a bare number or expression. */
function directionOfLetters(text: string): TextDirection | null {
  if (ARABIC_LETTER.test(text)) return RIGHT_TO_LEFT;
  return LATIN_LETTER.test(text) ? ENGLISH : null;
}

export function directionOf(text: string): TextDirection {
  return directionOfLetters(text) ?? LEFT_TO_RIGHT;
}

/** English content: Latin letters somewhere and no Arabic ones anywhere. */
export function isEnglish(text: string): boolean {
  return directionOf(text) === ENGLISH;
}

export interface TextSegment {
  text: string;
  /** An expression to keep in its written order, whatever surrounds it. */
  isolated: boolean;
}

// ---------- Expressions inside Arabic text ----------

const SUPERSCRIPT = "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻";
const NUMBER = new RegExp(`(?:\\d+(?:[.,:]\\d+)*|\\.\\d+)[${SUPERSCRIPT}]*[%°]?`, "y");
const NAME = new RegExp(`[A-Za-z][A-Za-z0-9₀-₉]*[${SUPERSCRIPT}]*`, "y");
/**
 * Expressions in Arabic-Indic digits share a sentence with Arabic variables
 * ("٢س = −٣") and read right to left with it, so they are left alone. Only a
 * signed power and a root come apart there, and are kept together.
 */
const ARABIC_INDIC_TOKEN = new RegExp(`√[٠-٩]+(?:/√?[٠-٩]+)?|[٠-٩]+[⁺⁻][${SUPERSCRIPT}]+`, "y");
const SPACES = /[ \t\u00a0]*/y;
const OPERATOR = /[ \t\u00a0]*[-−–+×÷*/=<>≤≥≠±^][ \t\u00a0]*/y;
const SIGN = /[-−+±√]/;
const OPENING = /[([]/;
const CLOSING = /[)\]]/;
const LIST_SEPARATOR = /[,،;]/;
/** Past these no one wrote an expression on purpose; they keep hostile text from stalling the page. */
const MAX_DEPTH = 8;
const MAX_SIGNS = 2;
const MAX_TERMS = 60;

/** "+ س" right after an expression, or "س ×" right before it: it belongs to an Arabic one. */
const ARABIC_VARIABLE_AFTER = /^[ \t\u00a0]*[-−–+×÷*/^±][ \t\u00a0]*[\d٠-٩(]*[ء-ي]ـ?(?![ء-ي])/;
const ARABIC_VARIABLE_BEFORE =
  /(?:(?<![ء-ي])[ء-ي]ـ?|[)\]٠-٩])[ \t\u00a0]*[-−–+×÷*/^±][ \t\u00a0]*$/;
/** How far back a variable and its operator can sit. */
const CONTEXT_LENGTH = 12;

function matchEnd(pattern: RegExp, text: string, at: number): number | null {
  pattern.lastIndex = at;
  return pattern.test(text) ? pattern.lastIndex : null;
}

const skipSpaces = (text: string, at: number): number => matchEnd(SPACES, text, at) ?? at;

/** "(−2, 1)", "[1, 2]", "(3 + 4)": the end of a balanced bracket, or null. */
function bracketEnd(text: string, at: number, depth: number): number | null {
  if (depth >= MAX_DEPTH) return null;
  let position = skipSpaces(text, at + 1);
  while (true) {
    const item = expressionEnd(text, position, depth + 1);
    if (item === null) return null;
    position = skipSpaces(text, item);
    const next = text.charAt(position);
    if (CLOSING.test(next)) return position + 1;
    if (!LIST_SEPARATOR.test(next)) return null;
    position = skipSpaces(text, position + 1);
  }
}

function operandEnd(text: string, at: number, depth: number): number | null {
  return OPENING.test(text.charAt(at))
    ? bracketEnd(text, at, depth)
    : (matchEnd(NUMBER, text, at) ??
        matchEnd(ARABIC_INDIC_TOKEN, text, at) ??
        matchEnd(NAME, text, at));
}

/** A signed operand and whatever is written against it: "-3", "2(x+1)", "f(3)". */
function termEnd(text: string, at: number, depth: number): number | null {
  let start = at;
  while (SIGN.test(text.charAt(start)) && start - at < MAX_SIGNS) {
    // A root over Arabic-Indic digits is one token, sign and all.
    if (matchEnd(ARABIC_INDIC_TOKEN, text, start) !== null) break;
    start += 1;
  }
  let end = operandEnd(text, start, depth);
  if (end === null) return null;
  for (let next = operandEnd(text, end, depth); next !== null; ) {
    end = next;
    next = operandEnd(text, end, depth);
  }
  // "3س" and "6م" are Arabic terms; only a unit mark ends a number before a letter.
  const joined = /[ء-ي٠-٩]/.test(text.charAt(end)) && !/[%°]/.test(text.charAt(end - 1));
  return joined ? null : end;
}

function expressionEnd(text: string, at: number, depth: number): number | null {
  let end = termEnd(text, at, depth);
  if (end === null) return null;
  for (let terms = 1; terms < MAX_TERMS; terms += 1) {
    const operator = matchEnd(OPERATOR, text, end);
    const next = operator === null ? null : termEnd(text, operator, depth);
    if (next === null) break;
    end = next;
  }
  return end;
}

/** A minus is a sign at the start of a word, or after the conjunction in "5 و-3". */
function signAllowed(text: string, at: number): boolean {
  const before = text.slice(Math.max(0, at - 2), at);
  return !/[\p{L}\p{N}]$/u.test(before) || /(?<!\p{L})و$/u.test(before);
}

/** Plain digits and plain words keep their order on their own; anything joined does not. */
function needsIsolation(run: string): boolean {
  return /[\d٠-٩⁺⁻]/.test(run) && /[^\p{L}\p{Nd}.,₀-₉]/u.test(run);
}

/** The expression starting exactly here, or null. */
function runAt(text: string, at: number): { end: number; isolated: boolean } | null {
  if (SIGN.test(text.charAt(at)) && !signAllowed(text, at)) return null;
  const whole = expressionEnd(text, at, 0);
  if (whole === null) return null;
  const inArabicExpression =
    ARABIC_VARIABLE_BEFORE.test(text.slice(Math.max(0, at - CONTEXT_LENGTH), at)) ||
    ARABIC_VARIABLE_AFTER.test(text.slice(whole, whole + CONTEXT_LENGTH));
  const end = inArabicExpression ? (termEnd(text, at, 0) ?? whole) : whole;
  return { end, isolated: needsIsolation(text.slice(at, end)) };
}

/**
 * The text in pieces, expressions apart, for a container that reads `dir`.
 * Joined back together the pieces are the text, unchanged.
 */
export function segmentsOf(text: string, dir: TextDirection["dir"]): TextSegment[] {
  if (dir === "ltr") {
    // Browsers order Arabic-Indic digits right to left even here: "٣ × ١٠⁸" would read 10 × 3⁸.
    return [{ text, isolated: ARABIC_INDIC_DIGIT.test(text) && !hasArabicLetters(text) }];
  }
  const segments: TextSegment[] = [];
  let plainFrom = 0;
  let at = 0;
  while (at < text.length) {
    const run = runAt(text, at);
    if (run?.isolated) {
      if (at > plainFrom) segments.push({ text: text.slice(plainFrom, at), isolated: false });
      segments.push({ text: text.slice(at, run.end), isolated: true });
      plainFrom = run.end;
    }
    at = run?.end ?? at + 1;
  }
  if (plainFrom < text.length) segments.push({ text: text.slice(plainFrom), isolated: false });
  return segments;
}

// ---------- Paragraphs ----------

export type InlinePiece = { type: "text"; text: string } | { type: "math"; latex: string };

export interface Paragraph {
  /** Null when there is no text to decide by: a lone formula follows its surroundings. */
  direction: TextDirection | null;
  pieces: InlinePiece[];
}

function linesOf(pieces: readonly InlinePiece[]): InlinePiece[][] {
  const lines: InlinePiece[][] = [[]];
  for (const piece of pieces) {
    if (piece.type === "math") {
      lines.at(-1)?.push(piece);
      continue;
    }
    for (const [index, text] of piece.text.split("\n").entries()) {
      if (index > 0) lines.push([]);
      if (text !== "") lines.at(-1)?.push({ type: "text", text });
    }
  }
  return lines;
}

const textOf = (pieces: readonly InlinePiece[]): string =>
  pieces.map((piece) => (piece.type === "text" ? piece.text : "")).join("");

/**
 * Text and formulas that flow together, split where the direction changes from
 * one line to the next: an English sentence quoted under an Arabic question.
 * Neighbouring lines that read the same way stay one paragraph with their line
 * breaks; a line of bare numbers goes with the line before it.
 */
export function paragraphsOf(pieces: readonly InlinePiece[]): Paragraph[] {
  const lines = linesOf(pieces);
  const fallback = textOf(pieces).trim() === "" ? null : LEFT_TO_RIGHT;
  let current = lines.map((line) => directionOfLetters(textOf(line))).find(Boolean) ?? fallback;

  const paragraphs: Paragraph[] = [];
  for (const line of lines) {
    const own = directionOfLetters(textOf(line)) ?? current;
    const open = paragraphs.at(-1);
    if (open && own === current) {
      open.pieces.push({ type: "text", text: "\n" }, ...line);
    } else {
      paragraphs.push({ direction: own, pieces: [...line] });
    }
    current = own;
  }
  return paragraphs;
}
