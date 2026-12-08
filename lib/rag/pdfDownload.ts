import { request as httpsRequest, type RequestOptions } from "node:https";
import type { IncomingMessage } from "node:http";
import { MAX_PDF_SIZE_BYTES } from "@/lib/constants/files";
import {
  assertSafeSourceUrl,
  safeLookup,
  type SourceUrlPolicy,
} from "./sourceUrl";

export class SourceDownloadError extends Error {
  readonly status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = "SourceDownloadError";
    this.status = status;
  }
}

/** The file is fine to retry later? No: it can never become a valid PDF. */
export class NotAPdfError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotAPdfError";
  }
}

export type DownloadOptions = {
  deadlineAt: number;
  key: string | null;
  maxBytes?: number;
  policy?: SourceUrlPolicy;
  /** Test seams. Production uses https.request + safeLookup. */
  transport?: (url: URL, init: TransportInit) => Promise<TransportResponse>;
  lookup?: RequestOptions["lookup"];
  requestOptions?: RequestOptions;
  now?: () => number;
};

export type TransportInit = {
  signal: AbortSignal;
  lookup: RequestOptions["lookup"];
  requestOptions?: RequestOptions;
};
export type TransportResponse = {
  statusCode: number;
  headers: Record<string, string | string[] | undefined>;
  body: AsyncIterable<Uint8Array>;
  destroy: () => void;
};

const httpsTransport = (url: URL, init: TransportInit): Promise<TransportResponse> =>
  new Promise((resolve, reject) => {
    const req = httpsRequest(
      url,
      {
        method: "GET",
        lookup: init.lookup,
        signal: init.signal, // aborts connect, headers AND body
        headers: { accept: "application/pdf", "accept-encoding": "identity" },
        ...init.requestOptions,
      },
      (res: IncomingMessage) =>
        resolve({
          statusCode: res.statusCode ?? 0,
          headers: res.headers,
          body: res,
          destroy: () => res.destroy(),
        }),
    );
    req.on("error", reject);
    req.end();
  });

/**
 * Downloads a PDF into memory under a hard deadline and size cap. One
 * AbortSignal covers DNS, connect, TLS, headers and the whole body.
 * Redirects (any 3xx) are rejected, never followed.
 */
export const downloadPdf = async (
  rawUrl: string,
  opts: DownloadOptions,
): Promise<Uint8Array> => {
  const now = opts.now ?? Date.now;
  const url = assertSafeSourceUrl(rawUrl, opts.key, opts.policy);
  const maxBytes = opts.maxBytes ?? MAX_PDF_SIZE_BYTES;
  const remaining = opts.deadlineAt - now();
  if (remaining <= 0) throw new SourceDownloadError("Download deadline already passed.");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), remaining);
  const transport = opts.transport ?? httpsTransport;

  try {
    const res = await transport(url, {
      signal: controller.signal,
      lookup: opts.lookup ?? safeLookup,
      requestOptions: opts.requestOptions,
    });

    if (res.statusCode >= 300 && res.statusCode < 400) {
      res.destroy();
      throw new SourceDownloadError(
        `Source returned a redirect (HTTP ${res.statusCode}); redirects are not followed.`,
        res.statusCode,
      );
    }
    if (res.statusCode !== 200) {
      res.destroy();
      throw new SourceDownloadError(`Source download failed (HTTP ${res.statusCode}).`, res.statusCode);
    }
    const declared = Number(res.headers["content-length"]);
    if (Number.isFinite(declared) && declared > maxBytes) {
      res.destroy();
      throw new NotAPdfError(`PDF is larger than the ${maxBytes} byte limit.`);
    }

    const chunks: Uint8Array[] = [];
    let total = 0;
    for await (const chunk of res.body) {
      total += chunk.byteLength;
      if (total > maxBytes) {
        res.destroy();
        throw new NotAPdfError(`PDF is larger than the ${maxBytes} byte limit.`);
      }
      chunks.push(chunk);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      bytes.set(c, offset);
      offset += c.byteLength;
    }
    // The spec allows a little junk before the header; look in the first KB.
    const head = Buffer.from(bytes.subarray(0, 1024)).toString("latin1");
    if (!head.includes("%PDF-")) throw new NotAPdfError("Downloaded file is not a PDF.");
    return bytes;
  } catch (err) {
    if (controller.signal.aborted) {
      throw new SourceDownloadError("Source download timed out (execution budget).");
    }
    if (err instanceof SourceDownloadError || err instanceof NotAPdfError) throw err;
    if ((err as NodeJS.ErrnoException)?.code === "ESSRF") throw err;
    throw new SourceDownloadError(`Source download failed: ${(err as Error)?.message ?? "unknown"}`);
  } finally {
    clearTimeout(timer);
  }
};
