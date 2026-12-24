import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "../src/lib/api";
import {
  getTaxonomyOutline,
  listQuestions,
  moveAllVersions,
  reviewVersion,
  submitForReview,
  updateDraft,
} from "../src/lib/question-api";

afterEach(() => vi.unstubAllGlobals());

const content = {
  questionType: "SINGLE_CHOICE" as const,
  stem: { blocks: [{ type: "text" as const, text: "سؤال" }] },
  difficulty: 0.5,
  taxonomyVersionId: "v1",
  options: [],
  mappings: [],
};

describe("question client", () => {
  it("lists questions with paging and filters in the query", async () => {
    const request = vi
      .fn()
      .mockResolvedValue(Response.json({ items: [], page: { limit: 20, offset: 40, total: 0 } }));
    vi.stubGlobal("fetch", request);
    await listQuestions({ limit: 20, offset: 40, status: "DRAFT" });
    expect(request).toHaveBeenCalledWith(
      "/api/v1/admin/questions?limit=20&offset=40&status=DRAFT",
      expect.objectContaining({ method: "GET" }),
    );
  });

  it("moves everything the filters match, passing over what is refused", async () => {
    const page = (ids: string[]) =>
      Response.json({
        items: ids.map((id) => ({ latestVersion: { id } })),
        page: { limit: 100, offset: 0, total: 9 },
      });
    const request = vi
      .fn()
      .mockResolvedValueOnce(page(["a", "b"]))
      .mockResolvedValueOnce(
        Response.json({
          results: [
            { versionId: "a", error: null },
            { versionId: "b", error: "QUESTION_CONTENT_INVALID" },
          ],
        }),
      )
      .mockResolvedValueOnce(page(["c"]))
      .mockResolvedValueOnce(Response.json({ results: [{ versionId: "c", error: null }] }))
      .mockResolvedValueOnce(page([]));
    vi.stubGlobal("fetch", request);

    expect(await moveAllVersions("submit-review", { skillId: "s1" })).toEqual({
      moved: 2,
      refused: { QUESTION_CONTENT_INVALID: 1 },
    });
    const urls = request.mock.calls.map(([url]) => String(url));
    expect(urls[0]).toBe(
      "/api/v1/admin/questions?limit=100&offset=0&status=DRAFT&skillId=s1&order=CODE",
    );
    expect(urls[1]).toBe("/api/v1/admin/question-versions/bulk/submit-review");
    // The refused question is still first in the list: the next slice starts after it.
    expect(urls[2]).toContain("offset=1");
    expect(urls[4]).toContain("offset=1");
  });

  it("replaces a draft's content with PUT", async () => {
    const request = vi.fn().mockResolvedValue(Response.json({ id: "qv1" }));
    vi.stubGlobal("fetch", request);
    await updateDraft("qv1", content);
    expect(request).toHaveBeenCalledWith(
      "/api/v1/admin/question-versions/qv1",
      expect.objectContaining({ method: "PUT", body: JSON.stringify(content) }),
    );
  });

  it("sends a review decision with its notes", async () => {
    const request = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", request);
    await reviewVersion("qv1", { decision: "CHANGES_REQUESTED", notes: "وضّح الخيار ب" });
    expect(request).toHaveBeenCalledWith(
      "/api/v1/admin/question-versions/qv1/reviews",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ decision: "CHANGES_REQUESTED", notes: "وضّح الخيار ب" }),
      }),
    );
  });

  it("keeps the broken rules of an invalid submission", async () => {
    const details = [{ path: "", message: "x", rule: "CORRECT_ANSWER_COUNT" }];
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          Response.json({ error: { code: "QUESTION_CONTENT_INVALID", details } }, { status: 422 }),
        ),
    );
    const error = await submitForReview("qv1").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).details).toEqual(details);
  });

  it("reads a version's outline from the authoring context", async () => {
    const request = vi.fn().mockResolvedValue(Response.json({ version: {}, domains: [] }));
    vi.stubGlobal("fetch", request);
    await getTaxonomyOutline("v1");
    expect(request).toHaveBeenCalledWith(
      "/api/v1/admin/question-authoring/taxonomy-versions/v1/outline",
      expect.anything(),
    );
  });
});
