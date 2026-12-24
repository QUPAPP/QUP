import type { MockReviewItem } from "./api";
import { countText, QUESTIONS } from "./format";

export type ReviewFilter = "WRONG" | "NOT_ANSWERED" | "ALL";

export function reviewFilterMatches(outcome: MockReviewItem["outcome"], filter: ReviewFilter) {
  if (filter === "ALL") return true;
  if (filter === "WRONG") return outcome === "INCORRECT";
  return outcome === "NOT_ANSWERED";
}

/** Asked before handing in early; `unanswered` is null when the count could not be loaded. */
export function handInQuestion(unanswered: number | null): string {
  const left =
    unanswered === null
      ? "قد تكون لديك أسئلة دون إجابة."
      : `بقي ${countText(unanswered, QUESTIONS)} دون إجابة.`;
  return `${left} ما لم تجب عنه لا يُحتسب لك. هل تريد التسليم الآن؟`;
}

const MS_PER_MINUTE = 60_000;

/** How long the exam took, in whole minutes; null when either end is unknown. */
export function durationText(startedAt: string | null, completedAt: string | null): string | null {
  if (!startedAt || !completedAt) return null;
  const minutes = Math.round(
    (new Date(completedAt).getTime() - new Date(startedAt).getTime()) / MS_PER_MINUTE,
  );
  if (minutes < 1) return "أقل من دقيقة";
  if (minutes === 1) return "دقيقة واحدة";
  if (minutes === 2) return "دقيقتان";
  return minutes <= 10 ? `${minutes} دقائق` : `${minutes} دقيقة`;
}
