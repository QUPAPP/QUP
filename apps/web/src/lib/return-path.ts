/**
 * `?next=`: where to go after signing in. The value comes from the address
 * bar, so anyone can write it; only a path on this site is ever followed.
 */
const PARAMETER = "next";
const LOGIN_PATH = "/login";
/** Going back to these after signing in would only ask the visitor to sign in again. */
const SIGN_IN_PATHS = [LOGIN_PATH, "/register", "/forgot-password"];
const MAX_LENGTH = 512;

/** Letters, digits and the marks our own addresses use. No backslash, space or control character. */
const PLAIN_PATH = /^\/(?![/\\])[A-Za-z0-9\-._~/?#=&%+,:;@!$'()*[\]]*$/;
/** An encoded slash, backslash, percent sign or control character hides another address. */
const HIDDEN_CHARACTER = /%(?:2f|5c|25|0[0-9a-f]|1[0-9a-f]|7f)/i;
/** Only has to be some origin: a safe path resolves against it without leaving it. */
const ANY_ORIGIN = "https://app.invalid";

export function safeReturnPath(value: string | null | undefined): string | null {
  if (!value || value.length > MAX_LENGTH) return null;
  if (!PLAIN_PATH.test(value) || HIDDEN_CHARACTER.test(value)) return null;
  if (!URL.canParse(value, ANY_ORIGIN)) return null;
  const url = new URL(value, ANY_ORIGIN);
  // Resolving "/a/..//evil.example" leaves "//evil.example", which a browser reads as another site.
  if (url.origin !== ANY_ORIGIN || url.pathname.includes("//")) return null;
  if (SIGN_IN_PATHS.some((path) => url.pathname === path || url.pathname.startsWith(`${path}/`))) {
    return null;
  }
  return url.pathname + url.search + url.hash;
}

/** A sign-in page's address that remembers where the visitor was going. */
export function withReturnPath(href: string, next: string | null | undefined): string {
  const path = safeReturnPath(next);
  return path === null ? href : `${href}?${PARAMETER}=${encodeURIComponent(path)}`;
}

export const loginPath = (next?: string | null): string => withReturnPath(LOGIN_PATH, next);

/** The return path the current address asks for, if it is one to follow. */
export function returnPathFrom(search: string): string | null {
  return safeReturnPath(new URLSearchParams(search).get(PARAMETER));
}
