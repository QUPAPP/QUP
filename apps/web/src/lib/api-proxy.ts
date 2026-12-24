/**
 * What the API proxy forwards, as pure functions (tested in test/api-proxy.test.ts).
 *
 * Allow-lists, not deny-lists: a header or path is forwarded because it is
 * named here. The target host is configuration and never comes from the
 * request, so the proxy cannot be pointed somewhere else (SECURITY.md: SSRF).
 */

import { isIP } from "node:net";

/** Request headers the API needs from the browser. */
const FORWARDED_REQUEST_HEADERS = [
  "accept",
  "content-type",
  "cookie",
  "idempotency-key",
  // Audio players ask for byte ranges to start and seek (question assets).
  "range",
  "user-agent",
  "x-request-id",
] as const;

/** The API trusts the client address only alongside the shared secret (PROXY_SHARED_SECRET). */
export const PROXY_SECRET_HEADER = "x-qup-proxy-secret";
export const CLIENT_IP_HEADER = "x-qup-client-ip";

/** Response headers the browser needs back. Set-Cookie is handled separately (it repeats). */
const FORWARDED_RESPONSE_HEADERS = [
  "content-type",
  "retry-after",
  "x-request-id",
  // Question images and audio: ranges, how to show them, and their sandbox.
  "accept-ranges",
  "content-range",
  "content-disposition",
  "content-security-policy",
] as const;

const SAFE_SEGMENT = /^[A-Za-z0-9._~-]+$/;

/** Methods that change something; only these can do harm from another site. */
const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * A write a browser sent from another site (CSRF, SECURITY.md "Web
 * Security"). The session cookie is SameSite=Lax; this is the second line.
 * Browsers say where a request comes from in Sec-Fetch-Site; older ones only
 * in Origin, compared with the public host. A request with neither is not
 * from a browser page, and the API still checks its session.
 */
export function isCrossSiteWrite(method: string, headers: Headers): boolean {
  if (!WRITE_METHODS.has(method.toUpperCase())) return false;
  const fetchSite = headers.get("sec-fetch-site");
  if (fetchSite !== null) return fetchSite !== "same-origin";
  const origin = headers.get("origin");
  if (origin === null) return false;
  const host = headers.get("x-forwarded-host") ?? headers.get("host");
  return !URL.canParse(origin) || new URL(origin).host !== host;
}

/**
 * The API path for the requested segments, or null when it must not be proxied.
 * Payment webhooks are for the provider, which calls the API itself; a browser
 * has no business reaching them through this app.
 */
export function upstreamPath(segments: readonly string[]): string | null {
  if (segments.length === 0) return null;
  if (!segments.every((s) => SAFE_SEGMENT.test(s) && s !== "." && s !== "..")) return null;
  if (segments[0] === "payments" && segments[1] === "webhooks") return null;
  // Likewise the email provider's delivery events (SNDR calls the API directly).
  if (segments[0] === "email" && segments[1] === "webhooks") return null;
  return `/api/v1/${segments.join("/")}`;
}

const UPSTREAM_TIMEOUT_MS = 30_000;
/**
 * AI routes wait on a model that thinks before it answers, up to the API's
 * own AI_TIMEOUT_MS on each of its attempts; the API, not this proxy, decides
 * when they give up.
 */
const AI_UPSTREAM_TIMEOUT_MS = 120_000;
const AI_ROUTE = /(^|\/)ai(\/|-|$)/;

/** How long the proxy waits for the API to start answering on this path. */
export function upstreamTimeoutMs(segments: readonly string[]): number {
  return AI_ROUTE.test(segments.join("/")) ? AI_UPSTREAM_TIMEOUT_MS : UPSTREAM_TIMEOUT_MS;
}

/**
 * The most one request may carry. Above the API's largest upload (an audio
 * file as base64, about 11 MiB), so the API's own limit on each route still
 * answers first; this one only keeps a body from filling this server's memory.
 */
export const MAX_REQUEST_BODY_BYTES = 12 * 1_048_576;

export class RequestBodyTooLarge extends Error {}

/**
 * The whole request body, read no further than the limit. The declared length
 * saves reading what is already too long; the bytes are counted all the same,
 * because a chunked request declares nothing.
 */
export async function readLimitedBody(
  request: { headers: Headers; body: ReadableStream<Uint8Array> | null },
  maxBytes: number = MAX_REQUEST_BODY_BYTES,
): Promise<Uint8Array<ArrayBuffer>> {
  if (Number(request.headers.get("content-length") ?? 0) > maxBytes) {
    throw new RequestBodyTooLarge();
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  for (let read = await reader?.read(); read && !read.done; read = await reader?.read()) {
    size += read.value.byteLength;
    if (size > maxBytes) {
      await reader?.cancel();
      throw new RequestBodyTooLarge();
    }
    chunks.push(read.value);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

/**
 * fetch that gives up when no answer starts within `timeoutMs`. Only the wait
 * is timed: once the headers are in, a long download on a slow phone may take
 * as long as it needs. `cancelled` is the visitor leaving, before or after.
 */
export async function fetchWithin(
  timeoutMs: number,
  cancelled: AbortSignal,
  target: URL,
  init: RequestInit,
): Promise<Response> {
  const waiting = new AbortController();
  const timer = setTimeout(() => waiting.abort(), timeoutMs);
  try {
    return await fetch(target, {
      ...init,
      signal: AbortSignal.any([waiting.signal, cancelled]),
    });
  } finally {
    clearTimeout(timer);
  }
}

export function upstreamUrl(
  baseUrl: string,
  segments: readonly string[],
  search: string,
): URL | null {
  const path = upstreamPath(segments);
  if (path === null) return null;
  const url = new URL(path, baseUrl);
  url.search = search;
  return url;
}

/**
 * The address of the client this app is serving. Each trusted proxy in front
 * of this app appends the address it saw to X-Forwarded-For, so the entry
 * `trustedHops` from the right is the client (`1` behind CranL's edge proxy).
 * Entries further left were written by the client and are never used. With
 * no proxy in front (`0`), Next.js keeps whatever the client sent, so no
 * address is trusted at all.
 */
export function clientAddress(incoming: Headers, trustedHops = 1): string | null {
  if (trustedHops < 1) return null;
  const entries = incoming.get("x-forwarded-for")?.split(",") ?? [];
  if (entries.length < trustedHops) return null;
  const nearest = entries.at(-trustedHops)?.trim() ?? "";
  return isIP(nearest) === 0 ? null : nearest;
}

/**
 * Headers for the API. The browser's own X-Forwarded-For never passes: the
 * API rate-limits per client, and that header is whatever the client wants.
 * With the shared secret, this app names the client it is serving instead.
 */
export function forwardedRequestHeaders(
  incoming: Headers,
  proxySecret: string | null,
  trustedHops = 1,
): Headers {
  const headers = new Headers();
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = incoming.get(name);
    if (value !== null) headers.set(name, value);
  }
  if (proxySecret !== null) {
    headers.set(PROXY_SECRET_HEADER, proxySecret);
    const client = clientAddress(incoming, trustedHops);
    if (client !== null) headers.set(CLIENT_IP_HEADER, client);
  }
  return headers;
}

export function forwardedResponseHeaders(upstream: Headers): Headers {
  const headers = new Headers();
  for (const name of FORWARDED_RESPONSE_HEADERS) {
    const value = upstream.get(name);
    if (value !== null) headers.set(name, value);
  }
  for (const cookie of upstream.getSetCookie()) headers.append("set-cookie", cookie);
  // Nothing passes through here into a shared cache. The one exception the API makes —
  // an immutable question asset — stays private to this person's browser.
  const upstreamCache = upstream.get("cache-control");
  headers.set(
    "cache-control",
    upstreamCache?.trim().startsWith("private") ? upstreamCache : "no-store",
  );
  return headers;
}
