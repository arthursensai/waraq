import { describe, expect, it, vi } from "vitest";
import {
  ProcessError,
  processUploadedDocument,
  isTrustedStorageUrl,
  type ProcessStorage,
} from "./processUpload";
import { buildOwnedCustomId, isOwnedCustomId } from "@/lib/uploadThing/ownership";

const USER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const KEY = "abcDEF123key";
const URL_OK = `https://app123.ufs.sh/f/${KEY}`;

const MINIMAL_PDF = [
  "%PDF-1.4",
  "1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj",
  "2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj",
  "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj",
  "trailer<</Root 1 0 R/Size 4>>",
  "%%EOF",
].join("\n");

const pdfResponse = (body: BodyInit = MINIMAL_PDF, init?: ResponseInit) =>
  new Response(body, init);

type Calls = { table: string; op: string; arg?: unknown }[];

const makeSupabase = (
  opts: {
    existing?: boolean;
    existingError?: boolean;
    insertFail?: "files" | "images";
    deleteFail?: "files" | "images";
  } = {},
) => {
  const calls: Calls = [];
  const client = {
    from(table: string) {
      return {
        select() {
          return {
            eq() {
              return {
                limit: async () => {
                  calls.push({ table, op: "select-dup" });
                  if (opts.existingError)
                    return { data: null, error: { message: "x" } };
                  return {
                    data: opts.existing ? [{ id: "old" }] : [],
                    error: null,
                  };
                },
              };
            },
          };
        },
        insert(row: unknown) {
          calls.push({ table, op: "insert", arg: row });
          return {
            select: () => ({
              single: async () =>
                opts.insertFail === table
                  ? { data: null, error: { message: "boom" } }
                  : { data: { id: `${table}-row` }, error: null },
            }),
          };
        },
        delete() {
          return {
            eq: async (_col: string, id: string) => {
              calls.push({ table, op: "delete", arg: id });
              return {
                error: opts.deleteFail === table ? { message: "no" } : null,
              };
            },
          };
        },
      };
    },
  };
  return { client: client as never, calls };
};

const makeStorage = (overrides: Partial<ProcessStorage> = {}) => {
  const storage: ProcessStorage = {
    resolveByCustomId: vi.fn(async () => ({ key: KEY, url: URL_OK })),
    saveCover: vi.fn(async () => ({
      key: "coverKey1",
      ufsUrl: "https://app123.ufs.sh/f/coverKey1",
    })),
    deleteKeys: vi.fn(async () => {}),
    ...overrides,
  };
  return storage;
};

const run = (
  customId: unknown,
  deps: {
    supabase: never;
    storage: ProcessStorage;
    fetchImpl?: typeof fetch;
    userId?: string;
    /** Extra fields a hostile client might send; must never be used. */
    extraInput?: Record<string, unknown>;
  },
) =>
  processUploadedDocument(
    { customId, ...deps.extraInput } as { customId: unknown },
    {
      supabase: deps.supabase,
      userId: deps.userId ?? USER,
      storage: deps.storage,
      fetchImpl: deps.fetchImpl ?? (async () => pdfResponse()),
    },
  );

describe("ownership ids", () => {
  it("stamps ids with the user's own prefix and verifies it", () => {
    const id = buildOwnedCustomId(USER);
    expect(isOwnedCustomId(id, USER)).toBe(true);
    expect(isOwnedCustomId(id, OTHER)).toBe(false);
  });

  it("rejects missing, empty-suffix, non-string and oversized ids", () => {
    expect(isOwnedCustomId(undefined, USER)).toBe(false);
    expect(isOwnedCustomId(`${USER}_`, USER)).toBe(false);
    expect(isOwnedCustomId(42, USER)).toBe(false);
    expect(isOwnedCustomId(`${USER}_${"x".repeat(200)}`, USER)).toBe(false);
  });
});

describe("isTrustedStorageUrl", () => {
  it("accepts https UploadThing hosts whose path ends in the key", () => {
    expect(isTrustedStorageUrl(URL_OK, KEY)).toBe(true);
    expect(
      isTrustedStorageUrl(`https://uploadthing.com/f/${KEY}`, KEY),
    ).toBe(true);
  });

  it("rejects other hosts, schemes, credentials, ports and keys", () => {
    expect(isTrustedStorageUrl(`http://app123.ufs.sh/f/${KEY}`, KEY)).toBe(false);
    expect(isTrustedStorageUrl(`https://evil.com/f/${KEY}`, KEY)).toBe(false);
    expect(isTrustedStorageUrl(`https://ufs.sh.evil.com/f/${KEY}`, KEY)).toBe(false);
    expect(isTrustedStorageUrl(`https://app123.ufs.sh/f/OTHER`, KEY)).toBe(false);
    expect(isTrustedStorageUrl(`https://u:p@app123.ufs.sh/f/${KEY}`, KEY)).toBe(false);
    expect(isTrustedStorageUrl(`https://app123.ufs.sh:8443/f/${KEY}`, KEY)).toBe(false);
    expect(isTrustedStorageUrl(undefined, KEY)).toBe(false);
  });
});

describe("processUploadedDocument: ownership", () => {
  it("rejects another user's customId without touching storage or DB", async () => {
    const { client, calls } = makeSupabase();
    const storage = makeStorage();
    await expect(
      run(buildOwnedCustomId(OTHER), { supabase: client, storage }),
    ).rejects.toMatchObject({ status: 403 });
    expect(storage.resolveByCustomId).not.toHaveBeenCalled();
    expect(storage.deleteKeys).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
  });

  it("rejects a file with no ownership stamp", async () => {
    const { client } = makeSupabase();
    const storage = makeStorage();
    await expect(
      run(KEY, { supabase: client, storage }),
    ).rejects.toMatchObject({ status: 403 });
    expect(storage.deleteKeys).not.toHaveBeenCalled();
  });

  it("returns 404 when UploadThing does not know the customId", async () => {
    const { client } = makeSupabase();
    const storage = makeStorage({ resolveByCustomId: async () => null });
    await expect(
      run(buildOwnedCustomId(USER), { supabase: client, storage }),
    ).rejects.toMatchObject({ status: 404 });
    expect(storage.deleteKeys).not.toHaveBeenCalled();
  });

  it("uses the key from UploadThing, not from the client", async () => {
    const { client } = makeSupabase();
    const storage = makeStorage();
    const res = await run(buildOwnedCustomId(USER), {
      supabase: client,
      storage,
    });
    expect(res.totalPages).toBe(1);
    expect(res.coverUrl).toBe("https://app123.ufs.sh/f/coverKey1");
  });

  it("never fetches or stores a client-supplied URL", async () => {
    const { client, calls } = makeSupabase();
    const storage = makeStorage();
    const fetchImpl = vi.fn(async () => pdfResponse());

    await run(buildOwnedCustomId(USER), {
      supabase: client,
      storage,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      extraInput: {
        url: "https://evil.example.com/steal.pdf",
        key: "SOMEONE_ELSES_KEY",
        ufsUrl: "https://app123.ufs.sh/f/SOMEONE_ELSES_KEY",
      },
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledWith(URL_OK, { redirect: "manual" });
    const fileInsert = calls.find(
      (c) => c.table === "files" && c.op === "insert",
    );
    expect(fileInsert?.arg).toEqual({ key: KEY, url: URL_OK });
  });

  it("fails closed, without deleting, if UploadThing returns an untrusted URL", async () => {
    const { client, calls } = makeSupabase();
    const storage = makeStorage({
      resolveByCustomId: async () => ({
        key: KEY,
        url: "https://evil.example.com/f/" + KEY,
      }),
    });
    const fetchImpl = vi.fn();
    await expect(
      run(buildOwnedCustomId(USER), {
        supabase: client,
        storage,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ status: 502 });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(storage.deleteKeys).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
  });

  it.each([301, 302, 307, 308])(
    "rejects a %i redirect without following it or deleting the PDF",
    async (status) => {
      const { client, calls } = makeSupabase();
      const storage = makeStorage();
      const evil = "https://evil.example.com/steal.pdf";
      const requested: string[] = [];
      const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
        requested.push(String(input));
        return new Response(null, { status, headers: { location: evil } });
      });

      await expect(
        run(buildOwnedCustomId(USER), {
          supabase: client,
          storage,
          fetchImpl: fetchImpl as unknown as typeof fetch,
        }),
      ).rejects.toMatchObject({ status: 502 });

      // One request, to the UploadThing URL only, with redirects disabled.
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      expect(fetchImpl).toHaveBeenCalledWith(URL_OK, { redirect: "manual" });
      expect(requested).toEqual([URL_OK]);
      expect(requested).not.toContain(evil);

      // The verified PDF is kept and nothing was created.
      expect(storage.deleteKeys).not.toHaveBeenCalled();
      expect(storage.saveCover).not.toHaveBeenCalled();
      expect(calls.some((c) => c.op === "insert" || c.op === "delete")).toBe(
        false,
      );
    },
  );
});

describe("processUploadedDocument: duplicates", () => {
  it("returns 409 and NEVER deletes an already registered file", async () => {
    const { client, calls } = makeSupabase({ existing: true });
    const storage = makeStorage();
    await expect(
      run(buildOwnedCustomId(USER), { supabase: client, storage }),
    ).rejects.toMatchObject({ status: 409 });
    expect(storage.deleteKeys).not.toHaveBeenCalled();
    expect(calls.some((c) => c.op === "delete")).toBe(false);
  });

  it("does not delete anything when the duplicate lookup itself fails", async () => {
    const { client } = makeSupabase({ existingError: true });
    const storage = makeStorage();
    await expect(
      run(buildOwnedCustomId(USER), { supabase: client, storage }),
    ).rejects.toMatchObject({ status: 500 });
    expect(storage.deleteKeys).not.toHaveBeenCalled();
  });
});

describe("processUploadedDocument: failure cleanup", () => {
  it("deletes only the verified PDF when the file is not a PDF", async () => {
    const { client, calls } = makeSupabase();
    const storage = makeStorage();
    await expect(
      run(buildOwnedCustomId(USER), {
        supabase: client,
        storage,
        fetchImpl: async () => pdfResponse("not a pdf at all"),
      }),
    ).rejects.toMatchObject({ status: 400 });
    expect(storage.deleteKeys).toHaveBeenCalledWith([KEY]);
    expect(storage.saveCover).not.toHaveBeenCalled();
    expect(calls.some((c) => c.op === "insert")).toBe(false);
  });

  it("rejects oversized files by content-length and by streamed bytes", async () => {
    const { client } = makeSupabase();
    const s1 = makeStorage();
    await expect(
      run(buildOwnedCustomId(USER), {
        supabase: client,
        storage: s1,
        fetchImpl: async () =>
          pdfResponse(MINIMAL_PDF, {
            headers: { "content-length": String(60 * 1024 * 1024) },
          }),
      }),
    ).rejects.toMatchObject({ status: 413 });
    expect(s1.deleteKeys).toHaveBeenCalledWith([KEY]);

    const s2 = makeStorage();
    const big = new Uint8Array(51 * 1024 * 1024);
    await expect(
      run(buildOwnedCustomId(USER), {
        supabase: client,
        storage: s2,
        fetchImpl: async () => pdfResponse(big),
      }),
    ).rejects.toMatchObject({ status: 413 });
    expect(s2.deleteKeys).toHaveBeenCalledWith([KEY]);
  });

  it("rolls back cover object, and PDF when the files insert fails", async () => {
    const { client, calls } = makeSupabase({ insertFail: "files" });
    const storage = makeStorage();
    await expect(
      run(buildOwnedCustomId(USER), { supabase: client, storage }),
    ).rejects.toBeInstanceOf(ProcessError);
    expect(storage.deleteKeys).toHaveBeenCalledWith(["coverKey1", KEY]);
    expect(calls.some((c) => c.op === "delete")).toBe(false);
  });

  it("removes the files row (by id) when the cover insert fails", async () => {
    const { client, calls } = makeSupabase({ insertFail: "images" });
    const storage = makeStorage();
    await expect(
      run(buildOwnedCustomId(USER), { supabase: client, storage }),
    ).rejects.toMatchObject({ status: 500 });
    expect(calls).toContainEqual({
      table: "files",
      op: "delete",
      arg: "files-row",
    });
    expect(storage.deleteKeys).toHaveBeenCalledWith(["coverKey1", KEY]);
  });

  it("keeps a storage object whose row could not be deleted", async () => {
    const { client } = makeSupabase({
      insertFail: "images",
      deleteFail: "files",
    });
    const storage = makeStorage();
    await expect(
      run(buildOwnedCustomId(USER), { supabase: client, storage }),
    ).rejects.toBeInstanceOf(ProcessError);
    // PDF is kept because its `files` row is still there.
    expect(storage.deleteKeys).toHaveBeenCalledWith(["coverKey1"]);
  });

  it("still reports the original error if storage cleanup throws", async () => {
    const { client } = makeSupabase({ insertFail: "files" });
    const storage = makeStorage({
      deleteKeys: async () => {
        throw new Error("ut down");
      },
    });
    await expect(
      run(buildOwnedCustomId(USER), { supabase: client, storage }),
    ).rejects.toMatchObject({ status: 500 });
  });

  it("does not delete anything on success", async () => {
    const { client, calls } = makeSupabase();
    const storage = makeStorage();
    const res = await run(buildOwnedCustomId(USER), {
      supabase: client,
      storage,
    });
    expect(res).toMatchObject({ fileId: "files-row", coverId: "images-row" });
    expect(storage.deleteKeys).not.toHaveBeenCalled();
    expect(calls.filter((c) => c.op === "delete")).toHaveLength(0);
  });
});
