import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "../src/lib/api";
import {
  countUnpublished,
  getTaxonomyOutline,
  listQuestions,
  publishAll,
  publishVersion,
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

  it("publishes everything the filters match, passing over what is refused", async () => {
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
      .mockResolvedValueOnce(page([]))
      // Left in review from before the step was removed.
      .mockResolvedValueOnce(page(["d"]))
      .mockResolvedValueOnce(Response.json({ results: [{ versionId: "d", error: null }] }))
      .mockResolvedValueOnce(page([]))
      .mockResolvedValueOnce(page([]));
    vi.stubGlobal("fetch", request);

    const progress = vi.fn();
    expect(await publishAll({ skillId: "s1" }, progress)).toEqual({
      published: 3,
      refused: { QUESTION_CONTENT_INVALID: 1 },
    });
    expect(progress.mock.calls).toEqual([[1], [2], [3]]);
    const urls = request.mock.calls.map(([url]) => String(url));
    expect(urls[0]).toBe(
      "/api/v1/admin/questions?limit=50&offset=0&status=DRAFT&skillId=s1&order=CODE",
    );
    expect(urls[1]).toBe("/api/v1/admin/question-versions/bulk/publish");
    // The refused question is still first in the list: the next slice starts after it.
    expect(urls[2]).toContain("offset=1");
    expect(urls[4]).toContain("offset=1");
    expect(urls[5]).toContain("offset=0&status=UNDER_REVIEW");
    expect(urls[8]).toContain("offset=0&status=APPROVED");
  });

  it("counts every question students cannot meet yet", async () => {
    const totals: Record<string, number> = { DRAFT: 7, UNDER_REVIEW: 2, APPROVED: 1 };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const status = new URL(url, "http://localhost").searchParams.get("status") ?? "";
        return Response.json({ items: [], page: { limit: 1, offset: 0, total: totals[status] } });
      }),
    );
    expect(await countUnpublished({})).toBe(10);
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

  it("keeps the broken rules of a refused publish", async () => {
    const details = [{ path: "", message: "x", rule: "CORRECT_ANSWER_COUNT" }];
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          Response.json({ error: { code: "QUESTION_CONTENT_INVALID", details } }, { status: 422 }),
        ),
    );
    const error = await publishVersion("qv1").catch((caught: unknown) => caught);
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
