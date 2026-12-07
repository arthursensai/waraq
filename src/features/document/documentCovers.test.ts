import { beforeEach, describe, expect, it, vi } from "vitest";

const imagesCalls: { filters: Record<string, unknown> }[] = [];
let imageRows: { owner_id: string; url: string }[] = [];

vi.mock("@/lib/uploadThing/image-router", () => ({ uploadFiles: vi.fn() }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    from: (table: string) => {
      if (table === "documents_view") {
        return {
          select: () => ({
            then: (resolve: (v: unknown) => unknown) =>
              resolve({ data: [{ id: "d1" }, { id: "d2" }], error: null }),
          }),
        };
      }
      const filters: Record<string, unknown> = {};
      imagesCalls.push({ filters });
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.eq = (c: string, v: unknown) => ((filters[`eq:${c}`] = v), q);
      q.is = (c: string, v: unknown) => ((filters[`is:${c}`] = v), q);
      q.in = (c: string, v: unknown) => {
        filters[`in:${c}`] = v;
        return Promise.resolve({
          data: imageRows.filter((r) =>
            (v as string[]).includes(r.owner_id),
          ),
          error: null,
        });
      };
      return q;
    },
  }),
}));

import { fetchDocuments } from "./documentApi";

describe("cover retrieval scope", () => {
  beforeEach(() => {
    imagesCalls.length = 0;
    imageRows = [
      { owner_id: "d1", url: "https://x.ufs.sh/f/c1" },
      { owner_id: "someone-elses-doc", url: "https://x.ufs.sh/f/leak" },
    ];
  });

  it("asks only for covers of visible documents, excluding deleted images", async () => {
    const docs = await fetchDocuments();

    expect(imagesCalls).toHaveLength(1);
    expect(imagesCalls[0].filters).toMatchObject({
      "eq:owner_type": "document",
      "is:nulled_at": null,
      "in:owner_id": ["d1", "d2"],
    });
    expect(docs.find((d) => d.id === "d1")?.cover_url).toBe(
      "https://x.ufs.sh/f/c1",
    );
    expect(docs.find((d) => d.id === "d2")?.cover_url).toBeNull();
  });
});
