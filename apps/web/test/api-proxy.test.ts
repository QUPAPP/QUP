import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";

import {
  fetchWithin,
  forwardedRequestHeaders,
  forwardedResponseHeaders,
  isCrossSiteWrite,
  MAX_REQUEST_BODY_BYTES,
  RequestBodyTooLarge,
  readLimitedBody,
  upstreamPath,
  upstreamTimeoutMs,
  upstreamUrl,
} from "../src/lib/api-proxy";

describe("which paths are proxied", () => {
  it("maps the requested segments under the API's versioned prefix", () => {
    expect(upstreamPath(["auth", "me"])).toBe("/api/v1/auth/me");
    expect(upstreamPath(["exams", "0b9f3c0e-1c2d-4e5f-8a9b-0c1d2e3f4a5b", "plans"])).toBe(
      "/api/v1/exams/0b9f3c0e-1c2d-4e5f-8a9b-0c1d2e3f4a5b/plans",
    );
  });

  it("never exposes the payment webhooks to browsers", () => {
    expect(upstreamPath(["payments", "webhooks", "stream"])).toBeNull();
    expect(upstreamPath(["email", "webhooks", "sndr"])).toBeNull();
    expect(upstreamPath(["payments", "0b9f3c0e"])).not.toBeNull();
  });

  it.each([
    ["an empty path", []],
    ["a parent-directory segment", ["..", "admin"]],
    ["a current-directory segment", ["auth", "."]],
    ["an encoded slash smuggled in a segment", ["auth%2F..%2Fhealth"]],
    ["a segment with a slash", ["auth/me"]],
    ["a segment with a query", ["me?x=1"]],
    ["an empty segment", ["auth", ""]],
  ])("refuses %s", (_name, segments) => {
    expect(upstreamPath(segments)).toBeNull();
  });

  it("keeps the configured host whatever the request asks for", () => {
    const url = upstreamUrl("http://api.internal:3000", ["exams"], "?limit=5");
    expect(url?.toString()).toBe("http://api.internal:3000/api/v1/exams?limit=5");
    // A segment that looks like a host is still just a path segment.
    expect(upstreamUrl("http://api.internal:3000", ["evil.example.com"], "")?.host).toBe(
      "api.internal:3000",
    );
  });
});

const SECRET = "test-proxy-secret-0123456789abcdef";

describe("which headers cross the proxy", () => {
  it("forwards what the API needs and nothing else", () => {
    const headers = forwardedRequestHeaders(
      new Headers({
        cookie: "qup_session=abc",
        "content-type": "application/json",
        "idempotency-key": "k-1",
        "x-forwarded-for": "203.0.113.7",
        host: "qupedu.com",
        authorization: "Bearer should-not-pass",
        "x-api-key": "should-not-pass",
        "x-qup-client-ip": "198.51.100.1",
        connection: "keep-alive",
      }),
      null,
    );
    expect(Object.fromEntries(headers)).toEqual({
      cookie: "qup_session=abc",
      "content-type": "application/json",
      "idempotency-key": "k-1",
    });
  });

  it("vouches for the client address its own edge proxy saw (C4)", () => {
    // The browser wrote 10.0.0.1; the edge proxy appended the address it saw.
    const headers = forwardedRequestHeaders(
      new Headers({ "x-forwarded-for": "10.0.0.1, 203.0.113.7" }),
      SECRET,
    );
    expect(Object.fromEntries(headers)).toEqual({
      "x-qup-proxy-secret": SECRET,
      "x-qup-client-ip": "203.0.113.7",
    });
  });

  it.each([
    ["no forwarded address", {}],
    ["a malformed one", { "x-forwarded-for": "10.0.0.1, not-an-address" }],
  ])("names no client for %s", (_name, incoming) => {
    const headers = forwardedRequestHeaders(new Headers(incoming), SECRET);
    expect(Object.fromEntries(headers)).toEqual({ "x-qup-proxy-secret": SECRET });
  });

  it("trusts no forwarded address when no proxy sits in front", () => {
    // Published directly, the whole header is written by the client.
    const headers = forwardedRequestHeaders(
      new Headers({ "x-forwarded-for": "203.0.113.7" }),
      SECRET,
      0,
    );
    expect(Object.fromEntries(headers)).toEqual({ "x-qup-proxy-secret": SECRET });
  });

  it("counts trusted proxies from the right", () => {
    const headers = forwardedRequestHeaders(
      new Headers({ "x-forwarded-for": "10.0.0.1, 203.0.113.7, 198.51.100.2" }),
      SECRET,
      2,
    );
    expect(headers.get("x-qup-client-ip")).toBe("203.0.113.7");
  });

  it("accepts an IPv6 client", () => {
    const headers = forwardedRequestHeaders(
      new Headers({ "x-forwarded-for": "2001:db8::7" }),
      SECRET,
    );
    expect(headers.get("x-qup-client-ip")).toBe("2001:db8::7");
  });

  it("returns every Set-Cookie and forbids caching", () => {
    const upstream = new Headers({ "content-type": "application/json", "x-request-id": "r-1" });
    upstream.append("set-cookie", "a=1; Path=/; HttpOnly");
    upstream.append("set-cookie", "b=2; Path=/; HttpOnly");
    upstream.set("cache-control", "public, max-age=3600");
    upstream.set("x-internal-debug", "should-not-pass");

    const headers = forwardedResponseHeaders(upstream);
    expect(headers.getSetCookie()).toEqual(["a=1; Path=/; HttpOnly", "b=2; Path=/; HttpOnly"]);
    expect(headers.get("cache-control")).toBe("no-store");
    expect(headers.get("x-request-id")).toBe("r-1");
    expect(headers.get("x-internal-debug")).toBeNull();
  });

  it("lets a private, immutable asset stay in this browser, with its range headers", () => {
    const upstream = new Headers({
      "content-type": "audio/mpeg",
      "cache-control": "private, max-age=31536000, immutable",
      "content-range": "bytes 0-99/1000",
      "accept-ranges": "bytes",
      "content-security-policy": "default-src 'none'; sandbox",
    });
    const headers = forwardedResponseHeaders(upstream);
    expect(headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
    expect(headers.get("content-range")).toBe("bytes 0-99/1000");
    expect(headers.get("content-security-policy")).toContain("sandbox");
  });

  it("forwards a range request", () => {
    const headers = forwardedRequestHeaders(new Headers({ range: "bytes=0-" }), null);
    expect(headers.get("range")).toBe("bytes=0-");
  });
});

describe("cross-site writes (C4, CSRF defence in depth)", () => {
  const request = (method: string, headers: Record<string, string>) =>
    isCrossSiteWrite(method, new Headers({ host: "qupedu.com", ...headers }));

  it.each([
    ["a same-origin write", "POST", { "sec-fetch-site": "same-origin" }, false],
    ["a write from another site", "POST", { "sec-fetch-site": "cross-site" }, true],
    ["a write from a sibling subdomain", "PUT", { "sec-fetch-site": "same-site" }, true],
    ["a write the user typed or bookmarked", "DELETE", { "sec-fetch-site": "none" }, true],
    ["a read from another site", "GET", { "sec-fetch-site": "cross-site" }, false],
    ["an old browser's same-origin write", "POST", { origin: "https://qupedu.com" }, false],
    ["an old browser's write from elsewhere", "PATCH", { origin: "https://evil.example" }, true],
    ["an opaque origin", "POST", { origin: "null" }, true],
    ["a client that is not a browser", "POST", {}, false],
  ])("%s", (_name, method, headers, refused) => {
    expect(request(method, headers)).toBe(refused);
  });

  it("compares with the public host behind a proxy", () => {
    const behindProxy = new Headers({
      host: "10.0.0.5:3001",
      "x-forwarded-host": "qupedu.com",
      origin: "https://qupedu.com",
    });
    expect(isCrossSiteWrite("POST", behindProxy)).toBe(false);
  });
});

describe("how long the proxy waits", () => {
  it("gives AI routes the time a model needs and everything else the usual limit", () => {
    expect(upstreamTimeoutMs(["admin", "ai", "question-drafts"])).toBe(120_000);
    expect(upstreamTimeoutMs(["admin", "question-versions", "v1", "ai", "explanation-draft"])).toBe(
      120_000,
    );
    expect(upstreamTimeoutMs(["exams", "e1", "mistakes", "q1", "ai-explanation"])).toBe(120_000);
    expect(upstreamTimeoutMs(["exams", "e1", "mistakes"])).toBe(30_000);
    expect(upstreamTimeoutMs(["admin", "aims"])).toBe(30_000);
  });
});

describe("how much one request may carry", () => {
  /** A body that arrives in pieces, and says whether it was read to the end. */
  function chunked(chunks: number[], headers: Record<string, string> = {}) {
    const state = { sent: 0, cancelled: false };
    const body = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          const size = chunks[state.sent];
          if (size === undefined) return controller.close();
          state.sent += 1;
          controller.enqueue(new Uint8Array(size).fill(state.sent));
        },
        cancel() {
          state.cancelled = true;
        },
      },
      { highWaterMark: 0 },
    );
    return { state, request: { headers: new Headers(headers), body } };
  }

  it("passes a body within the limit on unchanged", async () => {
    const { request } = chunked([2, 1]);
    expect([...(await readLimitedBody(request, 3))]).toEqual([1, 1, 2]);
    expect(await readLimitedBody({ headers: new Headers(), body: null }, 3)).toHaveLength(0);
  });

  it("refuses a declared length over the limit without reading it", async () => {
    const { request, state } = chunked([1], { "content-length": "4" });
    await expect(readLimitedBody(request, 3)).rejects.toBeInstanceOf(RequestBodyTooLarge);
    expect(state.sent).toBe(0);
  });

  it.each([
    ["declares no length", {}],
    ["declares a false one", { "content-length": "1" }],
  ])("stops reading at the limit when the request %s", async (_name, headers) => {
    const { request, state } = chunked([2, 2, 2, 2], headers);
    await expect(readLimitedBody(request, 3)).rejects.toBeInstanceOf(RequestBodyTooLarge);
    expect(state).toEqual({ sent: 2, cancelled: true });
  });

  it("leaves room for the largest upload the API accepts", () => {
    const audioAsBase64 = Math.ceil((8 * 1_048_576) / 3) * 4 + 65_536;
    expect(MAX_REQUEST_BODY_BYTES).toBeGreaterThan(audioAsBase64);
  });
});

describe("what the time limit covers", () => {
  let server: Server | null = null;
  afterEach(() => {
    server?.closeAllConnections();
    server?.close();
    server = null;
  });

  /** A server on this machine that starts answering, and finishes, after the given delays. */
  async function answering(headersAfterMs: number, bodyAfterMs: number): Promise<URL> {
    server = createServer((_request, response) => {
      setTimeout(() => {
        response.writeHead(200);
        response.write("a");
        setTimeout(() => response.end("b"), bodyAfterMs);
      }, headersAfterMs);
    });
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    return new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
  }
  const nobodyLeft = new AbortController().signal;

  it("gives up on an API that does not start answering", async () => {
    const target = await answering(2_000, 0);
    await expect(fetchWithin(50, nobodyLeft, target, {})).rejects.toThrow();
  });

  it("lets a download that has started run past it", async () => {
    const target = await answering(0, 600);
    const response = await fetchWithin(300, nobodyLeft, target, {});
    expect(await response.text()).toBe("ab");
  });

  it("drops the request when the visitor leaves", async () => {
    const target = await answering(0, 2_000);
    const visitor = new AbortController();
    const response = await fetchWithin(1_000, visitor.signal, target, {});
    visitor.abort();
    await expect(response.text()).rejects.toThrow();
  });
});
