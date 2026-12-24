"use client";

import type { ReactNode } from "react";

import { useMe } from "@/lib/session";
import { ErrorNotice } from "./status";

/**
 * Pages in a workspace wait for the account before they load anything. When
 * the session check itself fails (not "signed out", which goes to sign-in),
 * they would wait forever; this says so once, for all of them, and asks again.
 */
export function IdentityBoundary({ children }: { children: ReactNode }) {
  const { data: me, isError, error, refetch } = useMe();
  if (!isError || me !== undefined) return children;
  return (
    <main id="main-content" className="page">
      <ErrorNotice error={error} onRetry={() => void refetch()} />
    </main>
  );
}
