import { describe, expect, it } from "vitest";
import { attachCovers } from "./documentApi";

describe("attachCovers", () => {
  const docs = [{ id: "a" }, { id: "b" }, { id: "c" }];

  it("attaches the stored cover to the matching document", () => {
    const result = attachCovers(docs, [
      { owner_id: "a", url: "https://x.ufs.sh/f/cover-a" },
      { owner_id: "c", url: "https://x.ufs.sh/f/cover-c" },
    ]);

    expect(result.find((d) => d.id === "a")?.cover_url).toBe(
      "https://x.ufs.sh/f/cover-a",
    );
    expect(result.find((d) => d.id === "c")?.cover_url).toBe(
      "https://x.ufs.sh/f/cover-c",
    );
  });

  it("gives documents without a cover a null cover_url (fallback)", () => {
    const result = attachCovers(docs, [
      { owner_id: "a", url: "https://x.ufs.sh/f/cover-a" },
    ]);

    expect(result.find((d) => d.id === "b")?.cover_url).toBeNull();
  });

  it("keeps documents intact when no covers could be loaded", () => {
    const result = attachCovers(docs, []);

    expect(result).toHaveLength(3);
    expect(result.every((d) => d.cover_url === null)).toBe(true);
  });

  it("prefers a cover_url already exposed by the view", () => {
    const result = attachCovers(
      [{ id: "a", cover_url: "https://x.ufs.sh/f/from-view" }],
      [{ owner_id: "a", url: "https://x.ufs.sh/f/from-images" }],
    );

    expect(result[0].cover_url).toBe("https://x.ufs.sh/f/from-view");
  });

  it("uses a single cover per document when several rows exist", () => {
    const result = attachCovers(
      [{ id: "a" }],
      [
        { owner_id: "a", url: "https://x.ufs.sh/f/first" },
        { owner_id: "a", url: "https://x.ufs.sh/f/second" },
      ],
    );

    expect(result[0].cover_url).toBe("https://x.ufs.sh/f/first");
  });
});
