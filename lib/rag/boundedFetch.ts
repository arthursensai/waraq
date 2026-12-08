import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export type BoundedFetchOptions = {
  /** Upper bound for any single HTTP request to Supabase. */
  opTimeoutMs: number;
  /**
   * Absolute epoch-ms by which every Supabase request must be finished. This
   * is the function's real stop line (leave a margin below maxDuration): no
   * request is ever allowed to be in flight after it, and requests that
   * would start too close to it are refused without touching the network.
   */
  hardDeadlineAt: number;
  /**
   * A request needs at least this long to be worth attempting. When less
   * than `minRequestMs` is left before `hardDeadlineAt` the call fails
   * immediately (DeadlineExceededError) instead of being given a "floor" of
   * extra time, so a chain of sequential calls near the end of the run can
   * never push the function past `hardDeadlineAt`.
   */
  minRequestMs?: number;
  baseFetch?: typeof fetch;
  now?: () => number;
};

/** Thrown (before any network I/O) when the run's hard deadline is too close. */
export class DeadlineExceededError extends Error {
  constructor(msRemaining: number) {
    super(
      `Supabase request refused: ${Math.max(0, Math.round(msRemaining))}ms left before the function's hard deadline.`,
    );
    this.name = "DeadlineExceededError";
  }
}

export const DEFAULT_MIN_REQUEST_MS = 500;

/**
 * fetch wrapper that gives EVERY Supabase request (PostgREST, RPC and Storage
 * all go through the client's global fetch) a timeout and guarantees that no
 * request outlives `hardDeadlineAt`:
 *
 *   budget = min(opTimeoutMs, hardDeadlineAt - now)
 *
 * and a request whose budget would be below `minRequestMs` is rejected up
 * front. The persistence reserve is therefore the window between the work
 * deadline and `hardDeadlineAt`; inside it each request is still allowed up
 * to opTimeoutMs, but nothing can extend the run past the hard deadline, no
 * matter how many sequential operations are attempted.
 *
 * The timeout is an AbortSignal that remains attached to the Response, so it
 * also aborts a body that stalls after the headers arrived.
 */
export const createBoundedFetch = (o: BoundedFetchOptions): typeof fetch => {
  const base = o.baseFetch ?? ((...a) => fetch(...a));
  const now = o.now ?? Date.now;
  const minRequestMs = o.minRequestMs ?? DEFAULT_MIN_REQUEST_MS;

  return async (input, init) => {
    const remaining = o.hardDeadlineAt - now();
    if (remaining < minRequestMs) throw new DeadlineExceededError(remaining);
    const budget = Math.min(o.opTimeoutMs, remaining);
    const timeout = AbortSignal.timeout(budget);
    const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    return base(input, { ...init, signal });
  };
};

export const createRagAdminClient = (o: BoundedFetchOptions): SupabaseClient => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("Missing SUPABASE_SERVICE_ROLE_KEY or NEXT_PUBLIC_SUPABASE_URL");
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: createBoundedFetch(o) },
  });
};
