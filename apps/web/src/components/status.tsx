import type { ReactNode } from "react";

import { isApiError } from "@/lib/api";
import { errorMessage } from "@/lib/messages";
import { SignInLink } from "./sign-in-link";

export function Loading({ label = "جارٍ التحميل…" }: { label?: string }) {
  return (
    <div className="loading-state" role="status" aria-live="polite">
      <span className="small muted">{label}</span>
      <span className="skeleton" aria-hidden="true" />
      <span className="skeleton" aria-hidden="true" />
      <span className="skeleton" aria-hidden="true" />
    </div>
  );
}

/**
 * What went wrong and the way out of it: signing in again once the session has
 * ended, otherwise whatever `onRetry` repeats.
 */
export function ErrorNotice({
  error,
  onRetry,
  children,
}: {
  error: unknown;
  onRetry?: () => void;
  children?: ReactNode;
}) {
  const signedOut = isApiError(error, "UNAUTHENTICATED");
  return (
    <div className="notice notice--error" role="alert">
      <p>{errorMessage(error)}</p>
      {signedOut ? <SignInLink /> : null}
      {onRetry && !signedOut ? (
        <button type="button" className="btn btn--ghost btn--small" onClick={onRetry}>
          إعادة المحاولة
        </button>
      ) : null}
      {children}
    </div>
  );
}
