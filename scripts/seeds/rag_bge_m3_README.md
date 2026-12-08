# RAG: Cloudflare BGE-M3 migration (Staging)

**Env (server-side only, Vercel Staging):** `EMBEDDING_PROVIDER=cloudflare`,
`CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` (Workers AI permission),
existing `CRON_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_URL`.
Optional: `RAG_MIN_SIMILARITY` (default 0.2), `RAG_PDF_ALLOWED_HOSTS`
(comma-separated extra exact hostnames the cron may download PDFs from).

**Source PDFs** live in UploadThing (`*.ufs.sh`, `utfs.io`, `uploadthing.com`);
those hosts and this project's Supabase Storage origin are allowlisted by default.

Order of operations (nothing here runs until you approve):
0. `node scripts/rag/cloudflare-smoke.mjs` (Cloudflare vars in your shell): one real call to confirm the response shape.
1. Run `rag_bge_m3_setup.sql` in the Staging SQL editor (non-destructive, re-runnable).
2. Run `rag_bge_m3_verify.sql`: section 1 must be all OK; no PROBLEM rows.
3. Set the env vars, redeploy `dev`.
4. `curl -X POST -H "Authorization: Bearer $CRON_SECRET" "https://staging.waraq.tech/api/cron/process-rag?wait=1"`
   (pg_cron's existing job keeps working; it gets a 202 and work continues in the background).
5. Re-run `rag_bge_m3_verify.sql` after a few ticks.

Tests: `npm test` (unit); `npm run test:rag-sql` runs the migration and its SQL
assertions against a throwaway local PostgreSQL with pgvector (libpq env vars; see `scripts/rag/sql-tests/run.sh`).

Rollback: redeploy the previous app version (old table/RPC are untouched);
`rag_bge_m3_rollback.sql` drops only the new objects and needs approval.
