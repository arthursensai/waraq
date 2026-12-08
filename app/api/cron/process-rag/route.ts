import { after, NextRequest, NextResponse } from "next/server";
import {
  EmbeddingProviderError,
  getEmbeddingProvider,
} from "@/lib/ai/embeddings";
import { createRagAdminClient } from "@/lib/rag/boundedFetch";
import { downloadPdf } from "@/lib/rag/pdfDownload";
import { extractPdfPages } from "@/lib/rag/pdfExtractor";
import { processRagBatch } from "@/lib/rag/processor";
import { createSupabaseSourceCache } from "@/lib/rag/sourceCache";
import { createSupabaseRagStore } from "@/lib/rag/supabaseStore";

// Work runs after the response is sent (see below), so this is the budget for
// the background work, not for the HTTP request pg_net is waiting on.
export const maxDuration = 60;

// Of the 60s: 35s is the processor's work budget (download, parse, embed).
// The window up to HARD_DEADLINE_MS is the persistence reserve (save state,
// release leases, best-effort cache sweep): every Supabase request is capped
// at 6s AND may never be in flight after the hard deadline; calls attempted
// later fail immediately instead of extending the run. The remaining 5s are
// the margin to maxDuration.
const HARD_DEADLINE_MS = 55_000;
const SUPABASE_OP_TIMEOUT_MS = 6_000;

// `startedAt` is taken when the request arrives, so every deadline is
// measured from the invocation's real start (maxDuration counts from there).
const run = (startedAt: number) => {
  const db = createRagAdminClient({
    opTimeoutMs: SUPABASE_OP_TIMEOUT_MS,
    hardDeadlineAt: startedAt + HARD_DEADLINE_MS,
  });
  return processRagBatch(
    {
      store: createSupabaseRagStore(db),
      provider: getEmbeddingProvider(),
      cache: createSupabaseSourceCache(db),
      download: (url, key, deadlineAt) => downloadPdf(url, { key, deadlineAt }),
      extract: extractPdfPages,
    },
    { requestBudgetMs: SUPABASE_OP_TIMEOUT_MS, startedAt },
  );
};

export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  const authHeader = req.headers.get("authorization");

  if (
    !process.env.CRON_SECRET ||
    authHeader !== `Bearer ${process.env.CRON_SECRET}`
  ) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Fail fast and loudly on missing/invalid provider configuration. Documents
  // stay queued untouched; fixing the environment is enough to resume.
  try {
    getEmbeddingProvider();
  } catch (err) {
    if (err instanceof EmbeddingProviderError) {
      console.error("process-rag: embedding provider not configured:", err.message);
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    throw err;
  }

  // `?wait=1` runs inline and returns per-document results (manual staging
  // validation). The pg_cron call omits it: pg_net's default HTTP timeout is
  // only a few seconds, so the cron request is answered immediately and the
  // work continues in the background via after().
  if (req.nextUrl.searchParams.get("wait") === "1") {
    try {
      return NextResponse.json({ processed: await run(startedAt) });
    } catch (err) {
      console.error("process-rag: batch failed", err);
      return NextResponse.json({ error: "Batch failed" }, { status: 500 });
    }
  }

  after(async () => {
    try {
      const results = await run(startedAt);
      if (results.length > 0) console.log("process-rag:", JSON.stringify(results));
    } catch (err) {
      console.error("process-rag: batch failed", err);
    }
  });

  return NextResponse.json({ accepted: true }, { status: 202 });
}
