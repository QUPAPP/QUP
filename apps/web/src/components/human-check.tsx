"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { getSignUpOptions } from "@/lib/api";

/** Cloudflare's widget script, loaded only on a page that shows the check. */
const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

interface TurnstileApi {
  render(
    element: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      language: string;
      callback: (token: string) => void;
      "expired-callback": () => void;
      "error-callback": () => void;
    },
  ): string;
  remove(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let loading: Promise<TurnstileApi> | null = null;

/** One script for the whole app, however many widgets mount. */
function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_URL;
    script.async = true;
    const fail = (reason: string) => {
      // Forgotten and taken off the page, so that trying again really loads it again.
      loading = null;
      script.remove();
      reject(new Error(reason));
    };
    script.onload = () =>
      window.turnstile ? resolve(window.turnstile) : fail("Turnstile missing");
    script.onerror = () => fail("Turnstile failed to load");
    document.head.append(script);
  });
  return loading;
}

const OPTIONS_RETRY_MS = 5_000;

/** The site key, or null when this deployment has no human check (TURNSTILE_* unset). */
export function useHumanCheckSiteKey(): string | null {
  const options = useQuery({
    queryKey: ["sign-up-options"],
    queryFn: getSignUpOptions,
    staleTime: Number.POSITIVE_INFINITY,
    // Unknown is not "no check": without the key the form can only be refused, so keep asking.
    refetchInterval: (query) => (query.state.status === "error" ? OPTIONS_RETRY_MS : false),
  });
  return options.data?.captchaSiteKey ?? null;
}

/**
 * Cloudflare Turnstile: usually invisible, sometimes one click. Hands the
 * form a token (or null when it expires); the API checks it with Cloudflare.
 * Remount it (change its key) after a failed submission to get a new token:
 * each one is good for a single check. The form's button waits for the token,
 * so a check that cannot load says so and offers to load again.
 */
export function HumanCheck({
  siteKey,
  action,
  onToken,
}: {
  siteKey: string;
  action: "register" | "forgot-password";
  onToken: (token: string | null) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const report = useRef(onToken);
  report.current = onToken;

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new attempt loads the widget again
  useEffect(() => {
    let widgetId: string | null = null;
    let cancelled = false;
    const fail = () => {
      if (cancelled) return;
      report.current(null);
      setFailed(true);
    };
    loadTurnstile()
      .then((turnstile) => {
        if (cancelled || !container.current) return;
        widgetId = turnstile.render(container.current, {
          sitekey: siteKey,
          action,
          language: "ar",
          callback: (token) => {
            setFailed(false);
            report.current(token);
          },
          "expired-callback": () => report.current(null),
          "error-callback": fail,
        });
      })
      .catch(fail);
    return () => {
      cancelled = true;
      if (widgetId !== null) window.turnstile?.remove(widgetId);
    };
  }, [siteKey, action, attempt]);

  return (
    <>
      <div ref={container} className="human-check" />
      {failed ? (
        <div className="notice notice--error" role="alert">
          <p>
            تعذّر التحقق من أنك لست روبوتًا، ولا يكتمل الطلب بدونه. تأكد من اتصالك، وأوقف مانع
            الإعلانات لهذه الصفحة إن كنت تستخدمه.
          </p>
          <button
            type="button"
            className="btn btn--ghost btn--small"
            onClick={() => {
              setFailed(false);
              setAttempt((n) => n + 1);
            }}
          >
            إعادة المحاولة
          </button>
        </div>
      ) : null}
    </>
  );
}
