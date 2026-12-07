import MuPDF from "mupdf";
import type { SupabaseClient } from "@supabase/supabase-js";
import { MAX_PDF_SIZE_BYTES, MAX_PDF_SIZE_MB } from "@/lib/constants/files";
import { isOwnedCustomId } from "@/lib/uploadThing/ownership";

export class ProcessError extends Error {
  constructor(
    message: string,
    public status: number,
    /** When true, the verified PDF is left in storage (nothing is rolled back). */
    public preserveFile = false,
  ) {
    super(message);
  }
}

export type ProcessStorage = {
  /** Look a file up by the customId the server stamped on it. */
  resolveByCustomId: (
    customId: string,
  ) => Promise<{ key: string; url: string } | null>;
  saveCover: (
    file: File,
    name: string,
  ) => Promise<{ key: string; ufsUrl: string }>;
  deleteKeys: (keys: string[]) => Promise<void>;
};

export type ProcessDeps = {
  supabase: SupabaseClient;
  userId: string;
  storage: ProcessStorage;
  fetchImpl?: typeof fetch;
};

export type ProcessResult = {
  fileId: string;
  totalPages: number;
  coverId: string;
  coverUrl: string;
};

const MAX_COVER_EDGE_PX = 1600;

const ALLOWED_STORAGE_HOST =
  /^(?:[a-z0-9-]+\.ufs\.sh|uploadthing\.com|(?:www\.)?utfs\.io)$/i;

/**
 * Defence in depth on the URL that UPLOADTHING returned for the verified
 * file (never a client value): https, an UploadThing host, no credentials or
 * port, and a path that ends in the key UploadThing returned with it.
 */
export const isTrustedStorageUrl = (rawUrl: unknown, key: string): boolean => {
  if (typeof rawUrl !== "string" || rawUrl.length > 2048) return false;

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }

  return (
    parsed.protocol === "https:" &&
    ALLOWED_STORAGE_HOST.test(parsed.hostname) &&
    parsed.port === "" &&
    parsed.username === "" &&
    parsed.password === "" &&
    parsed.pathname.endsWith(`/${encodeURIComponent(key)}`)
  );
};

const readCapped = async (
  res: Response,
  maxBytes: number,
): Promise<ArrayBuffer> => {
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new ProcessError(
      `This PDF is too large. The maximum size is ${MAX_PDF_SIZE_MB}MB.`,
      413,
    );
  }

  if (!res.body) {
    const buf = await res.arrayBuffer();
    if (buf.byteLength > maxBytes) {
      throw new ProcessError(
        `This PDF is too large. The maximum size is ${MAX_PDF_SIZE_MB}MB.`,
        413,
      );
    }
    return buf;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new ProcessError(
        `This PDF is too large. The maximum size is ${MAX_PDF_SIZE_MB}MB.`,
        413,
      );
    }
    chunks.push(value);
  }

  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out.buffer as ArrayBuffer;
};

const looksLikePdf = (buffer: ArrayBuffer) => {
  const head = new TextDecoder("latin1").decode(
    new Uint8Array(buffer, 0, Math.min(1024, buffer.byteLength)),
  );
  return head.includes("%PDF-");
};

export const readPdf = (buffer: ArrayBuffer) => {
  if (!looksLikePdf(buffer)) {
    throw new ProcessError("The uploaded file is not a valid PDF.", 400);
  }

  try {
    const doc = MuPDF.Document.openDocument(buffer, "application/pdf");
    const totalPages = doc.countPages();
    if (!Number.isFinite(totalPages) || totalPages < 1) {
      throw new Error("no pages");
    }

    const page = doc.loadPage(0);
    const [x0, y0, x1, y1] = page.getBounds();
    const longEdge = Math.max(x1 - x0, y1 - y0, 1);
    // Bounded memory: never rasterize a huge page at 1:1.
    const scale = Math.min(1, MAX_COVER_EDGE_PX / longEdge);
    const pixmap = page.toPixmap(
      [scale, 0, 0, scale, 0, 0],
      MuPDF.ColorSpace.DeviceRGB,
    );
    const png = pixmap.asPNG();
    const cover = new File([png.buffer as ArrayBuffer], "cover.png", {
      type: "image/png",
    });

    return { totalPages, cover };
  } catch (err) {
    if (err instanceof ProcessError) throw err;
    console.error("PDF could not be read:", err);
    throw new ProcessError("The uploaded file is not a valid PDF.", 400);
  }
};

/**
 * Registers a PDF that the browser already uploaded to UploadThing.
 *
 * Ownership: the file must carry a customId stamped by our own middleware
 * for THIS authenticated user. The only client input is that customId; the
 * key AND the download URL both come from UploadThing, and any URL the
 * client might send is never read.
 *
 * Cleanup: from the moment ownership is verified, anything this request
 * created (DB rows, the cover object) and the verified PDF itself are
 * removed if a later step fails. Rows/objects that existed before this
 * request (the duplicate case) are never touched.
 */
export const processUploadedDocument = async (
  input: { customId: unknown },
  { supabase, userId, storage, fetchImpl = fetch }: ProcessDeps,
): Promise<ProcessResult> => {
  if (!isOwnedCustomId(input.customId, userId)) {
    throw new ProcessError("This file does not belong to your account.", 403);
  }
  const customId = input.customId as string;

  const resolved = await storage.resolveByCustomId(customId);
  if (!resolved?.key) {
    throw new ProcessError("Uploaded file not found.", 404);
  }
  const { key, url } = resolved;

  if (!isTrustedStorageUrl(url, key)) {
    console.error("Unexpected storage URL returned for a verified file");
    throw new ProcessError("Could not read the uploaded file.", 502);
  }

  // Duplicate check BEFORE any cleanup is possible: an already-registered
  // file is never deleted by this request.
  const { data: existing, error: existingError } = await supabase
    .from("files")
    .select("id")
    .eq("key", key)
    .limit(1);

  if (existingError) {
    throw new ProcessError("Could not process the file. Try again.", 500);
  }
  if (existing && existing.length > 0) {
    throw new ProcessError("This file was already processed.", 409);
  }

  let fileRowId: string | null = null;
  let coverRowId: string | null = null;
  let coverKey: string | null = null;

  try {
    // Never follow redirects: the server must only ever contact the URL
    // UploadThing returned (already validated above), not wherever it points.
    const res = await fetchImpl(url, { redirect: "manual" });
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel().catch(() => {});
      console.error("Storage URL answered with a redirect; not following it");
      throw new ProcessError(
        "Could not read the uploaded file. Please try again later.",
        502,
        true,
      );
    }
    if (!res.ok) {
      throw new ProcessError("Could not read the uploaded file.", 502);
    }

    const buffer = await readCapped(res, MAX_PDF_SIZE_BYTES);
    const { totalPages, cover } = readPdf(buffer);

    const savedCover = await storage.saveCover(cover, `cover_${key}.png`);
    coverKey = savedCover.key;

    const { data: fileRow, error: fileError } = await supabase
      .from("files")
      .insert({ key, url })
      .select("id")
      .single();
    if (fileError || !fileRow) throw new Error("files insert failed");
    fileRowId = fileRow.id;

    const { data: coverRow, error: coverError } = await supabase
      .from("images")
      .insert({ key: savedCover.key, url: savedCover.ufsUrl })
      .select("id")
      .single();
    if (coverError || !coverRow) throw new Error("images insert failed");
    coverRowId = coverRow.id;

    return {
      fileId: fileRow.id,
      totalPages,
      coverId: coverRow.id,
      coverUrl: savedCover.ufsUrl,
    };
  } catch (err) {
    // A redirect says nothing is wrong with the file itself, and nothing was
    // created yet, so the verified PDF stays where it is.
    if (err instanceof ProcessError && err.preserveFile) throw err;

    // Rows first: if a row cannot be removed, its storage object is KEPT so
    // the database never points at a deleted object.
    const toDelete: string[] = [];

    let keepCover = false;
    if (coverRowId) {
      const { error } = await supabase
        .from("images")
        .delete()
        .eq("id", coverRowId);
      if (error) keepCover = true;
    }
    if (coverKey && !keepCover) toDelete.push(coverKey);

    let keepPdf = false;
    if (fileRowId) {
      const { error } = await supabase
        .from("files")
        .delete()
        .eq("id", fileRowId);
      if (error) keepPdf = true;
    }
    if (!keepPdf) toDelete.push(key);

    if (toDelete.length > 0) {
      try {
        await storage.deleteKeys(toDelete);
      } catch (cleanupErr) {
        console.error("Cleanup of uploaded objects failed:", toDelete, cleanupErr);
      }
    }

    if (err instanceof ProcessError) throw err;
    console.error("Document processing failed:", err);
    throw new ProcessError("Could not process the file. Try again.", 500);
  }
};
