"use client";

import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";

import type { Me, User } from "./api";
import { hasPermission, homePath } from "./permissions";
import { loginPath, returnPathFrom } from "./return-path";
import { fetchMe, ME_QUERY_KEY } from "./session-cache";

export { ME_QUERY_KEY, startSession } from "./session-cache";

/**
 * The signed-in account with its roles and permissions, or null when there is
 * no session. Only a convenience for the interface: every protected call is
 * checked by the API itself.
 */
export function useMe() {
  return useQuery<Me | null>({ queryKey: ME_QUERY_KEY, queryFn: fetchMe, staleTime: 60_000 });
}

/** The signed-in user, or null when there is no session. Shares useMe's query. */
export function useCurrentUser() {
  return useQuery<Me | null, Error, User | null>({
    queryKey: ME_QUERY_KEY,
    queryFn: fetchMe,
    staleTime: 60_000,
    select: (me) => me?.user ?? null,
  });
}

const currentAddress = (): string => window.location.pathname + window.location.search;
const subscribeToNothing = () => () => {};

/** This page's address to come back to after signing in; "" while rendering on the server. */
export function useCurrentAddress(): string {
  return useSyncExternalStore(subscribeToNothing, currentAddress, () => "");
}

/** Where `?next=` asks to go after signing in, if that is a safe place (lib/return-path.ts). */
export function useReturnPath(): string | null {
  return useSyncExternalStore(
    subscribeToNothing,
    () => returnPathFrom(window.location.search),
    () => null,
  );
}

/** Where an account goes after signing in: back to the page that asked, or to its own start. */
export function pathAfterSignIn(me: Me | null): string {
  return returnPathFrom(window.location.search) ?? homePath(me);
}

/**
 * For the sign-in and sign-up pages: someone already signed in goes on. The
 * session is asked for again instead of taken from the cache, because an
 * expired one would send the visitor back and forth between here and the page
 * that needed them to sign in. `paused` while the form itself is signing in.
 */
export function useSkipSignIn({ paused }: { paused: boolean }): void {
  const router = useRouter();
  const {
    data: me,
    isSuccess,
    isFetchedAfterMount,
  } = useQuery<Me | null>({
    queryKey: ME_QUERY_KEY,
    queryFn: fetchMe,
    refetchOnMount: "always",
  });
  const signedIn = isSuccess && isFetchedAfterMount && me !== null && !paused;
  useEffect(() => {
    if (signedIn) router.replace(pathAfterSignIn(me));
  }, [signedIn, me, router]);
}

/** Sends visitors without a session to sign in once the session check has answered. */
function useLoginRedirect(signedOut: boolean): void {
  const router = useRouter();
  useEffect(() => {
    if (signedOut) router.replace(loginPath(currentAddress()));
  }, [signedOut, router]);
}

/** For pages that need an account: sends visitors without one to sign in. */
export function useRequireUser(): User | null {
  const { data: user, isSuccess } = useCurrentUser();
  useLoginRedirect(isSuccess && user === null);
  return user ?? null;
}

/**
 * For admin pages. `ready` turns true once the session check has answered;
 * `allowed` is false for an account without the permission, so the page can
 * show a no-permission state and skip its admin queries.
 */
export function useRequirePermission(code: string): {
  me: Me | null;
  allowed: boolean;
  ready: boolean;
} {
  const { data: me, isSuccess } = useMe();
  useLoginRedirect(isSuccess && me === null);
  return { me: me ?? null, allowed: hasPermission(me, code), ready: isSuccess };
}
