import type { SupabaseClient } from "@supabase/supabase-js";

export const SOURCE_CACHE_BUCKET = "rag-source-cache";

export const sourceCachePathFor = (documentId: string) => `${documentId}/source.pdf`;

export type CacheEntry = { path: string; createdAt: number };

/** Everything `list` needs to stay inside the run's execution budget. */
export type CacheListOptions = {
  /** Stop once this many objects were collected. */
  limit: number;
  /**
   * Absolute epoch-ms. A Storage request is only started when the time left
   * is at least `requestBudgetMs`, i.e. when it can still finish (each
   * request is itself capped at that long by the bounded fetch).
   */
  deadlineAt: number;
  /** Worst-case duration of one Storage request. */
  requestBudgetMs: number;
  /** Strict cap on sequential per-folder list requests (top-level list excluded). */
  maxFolderRequests: number;
  now?: () => number;
};

/** Folder names fetched by ONE root listing request (a page). */
export const ROOT_PAGE_SIZE = 100;
/**
 * Pages of the root listing the sweeper can reach. Together with
 * ROOT_PAGE_SIZE this is an explicit upper bound on the folders that are ever
 * discovered: ROOT_PAGE_SIZE * MAX_ROOT_PAGES (= 2000). The cache only holds
 * documents that are mid-extraction, so this is far above any real count;
 * folders past the bound are not swept (a warning is logged when the last
 * supported page is full).
 */
export const MAX_ROOT_PAGES = 20;
export const MAX_SWEPT_FOLDERS = ROOT_PAGE_SIZE * MAX_ROOT_PAGES;

/**
 * Which root page and which window of folders this invocation looks at,
 * derived only from the clock (no stored cursor, no schema). Every invocation
 * makes exactly ONE root request, at `offset = page * ROOT_PAGE_SIZE`:
 *  - even minutes always read page 0 (so a small cache is swept every other
 *    tick, no waiting for a rotation);
 *  - odd minutes walk pages 1..MAX_ROOT_PAGES-1 in turn (an empty page just
 *    means there is nothing that deep: that tick is a no-op);
 *  - within a page the window of `step` folders advances on each visit and
 *    wraps, so a page is fully covered after ceil(pageLength / step) visits.
 */
export const sweepSchedule = (nowMs: number, step: number) => {
  const tick = Math.floor(nowMs / 60_000);
  const half = Math.floor(tick / 2);
  const deep = tick % 2 === 1;
  const page = deep ? 1 + (half % (MAX_ROOT_PAGES - 1)) : 0;
  const visit = deep ? Math.floor(half / (MAX_ROOT_PAGES - 1)) : half;
  return { page, windowStart: visit * Math.max(1, step) };
};

/**
 * Durable, cross-invocation copy of a document's source PDF, so a book that
 * needs several cron runs to extract is downloaded from its origin once, not
 * once per run. Lives in a private Supabase Storage bucket that only the
 * service role can read or write (no storage policies are created for it).
 */
export interface SourceCache {
  /** null = not there (or unreadable): callers fall back to the origin. */
  get(path: string): Promise<Uint8Array | null>;
  put(path: string, bytes: Uint8Array): Promise<void>;
  remove(paths: string[]): Promise<void>;
  /**
   * Objects currently in the bucket, for orphan sweeping. Best-effort and
   * budget-bound: returns what it found when the deadline or the request cap
   * is reached (or a folder request fails), never more than the options
   * allow. Throws only if the root listing itself fails.
   */
  list(opts: CacheListOptions): Promise<CacheEntry[]>;
}

export const createSupabaseSourceCache = (db: SupabaseClient): SourceCache => {
  const bucket = () => db.storage.from(SOURCE_CACHE_BUCKET);
  return {
    async get(path) {
      const { data, error } = await bucket().download(path);
      if (error || !data) return null;
      return new Uint8Array(await data.arrayBuffer());
    },

    async put(path, bytes) {
      const { error } = await bucket().upload(path, bytes, {
        contentType: "application/pdf",
        upsert: true, // a retry after a crash simply overwrites
      });
      if (error) throw new Error(`source cache upload: ${error.message}`);
    },

    async remove(paths) {
      if (paths.length === 0) return;
      const { error } = await bucket().remove(paths);
      if (error) throw new Error(`source cache remove: ${error.message}`);
    },

    async list({ limit, deadlineAt, requestBudgetMs, maxFolderRequests, now = Date.now }) {
      const canRequest = () => deadlineAt - now() >= requestBudgetMs;
      const out: CacheEntry[] = [];
      if (!canRequest() || maxFolderRequests <= 0) return out;

      const { page, windowStart } = sweepSchedule(now(), maxFolderRequests);
      const { data: folders, error } = await bucket().list("", {
        limit: ROOT_PAGE_SIZE,
        offset: page * ROOT_PAGE_SIZE,
        // offsets are only meaningful over a stable order
        sortBy: { column: "name", order: "asc" },
      });
      if (error) throw new Error(`source cache list: ${error.message}`);
      const names = (folders ?? []).map((f) => f.name);
      if (names.length === 0) return out;
      if (page === MAX_ROOT_PAGES - 1 && names.length >= ROOT_PAGE_SIZE) {
        console.warn(
          `source cache: more than ${MAX_SWEPT_FOLDERS} folders; the rest are not swept`,
        );
      }

      const start = windowStart % names.length;
      let requests = 0;
      for (let i = 0; i < names.length; i++) {
        if (requests >= maxFolderRequests || out.length >= limit || !canRequest()) break;
        const name = names[(start + i) % names.length];
        requests++;
        // A failing request ends the scan: continuing against a degraded
        // Storage would only burn the remaining budget on more timeouts.
        let files;
        try {
          const res = await bucket().list(name, { limit: 10 });
          if (res.error) break;
          files = res.data ?? [];
        } catch {
          break;
        }
        for (const f of files) {
          out.push({
            path: `${name}/${f.name}`,
            createdAt: f.created_at ? Date.parse(f.created_at) : 0,
          });
        }
      }
      return out.slice(0, limit);
    },
  };
};
