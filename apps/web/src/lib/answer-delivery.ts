import { ApiError, isApiError } from "./api";

const REQUEST_TIMEOUT = 408;
const SERVER_ERROR = 500;

/**
 * What a failed answer or skip means for the question on screen.
 *
 * - UNKNOWN: the server may have stored it before the connection dropped. The
 *   same choice must be sent again under the same key; a different one would
 *   be answered with the result of the first.
 * - SETTLED: the question or the session is already closed, elsewhere or by an
 *   earlier attempt. The next question comes from the server.
 * - REFUSED: the server said no and stored nothing. The student may change the
 *   choice and try again.
 */
export type DeliveryFailure = "UNKNOWN" | "SETTLED" | "REFUSED";

export function deliveryFailure(error: unknown): DeliveryFailure {
  if (!(error instanceof ApiError)) return "UNKNOWN";
  if (error.status >= SERVER_ERROR || error.status === REQUEST_TIMEOUT) return "UNKNOWN";
  const settled =
    isApiError(error, "ASSESSMENT_ITEM_ALREADY_ANSWERED") ||
    isApiError(error, "ASSESSMENT_NOT_ACTIVE");
  return settled ? "SETTLED" : "REFUSED";
}
