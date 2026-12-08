-- ROLLBACK for rag_bge_m3_setup.sql. DESTRUCTIVE for the NEW objects only:
-- their data can be regenerated from the source PDFs. Do NOT run without
-- explicit approval. The old public.document_chunks / match_document_chunks
-- are never modified by the migration, so the old pipeline keeps working
-- after redeploying the previous app version.
--
-- 1. Stop the cron job from calling the new code first (redeploy the old
--    app version or unschedule the job), otherwise it will recreate rows.
-- 2. Empty the cache bucket BEFORE dropping it: Supabase does not allow
--    deleting a bucket that still has objects (use Dashboard > Storage >
--    rag-source-cache > select all > delete, or the Storage API).
-- 3. Then run:
drop function if exists public.claim_rag_documents(text, int, int);
drop function if exists public.match_rag_chunks(vector, uuid, text, int, float);
drop table if exists public.rag_chunks;
drop table if exists public.document_rag_index;
drop table if exists public.document_pages;
delete from storage.buckets where id = 'rag-source-cache'; -- fails if not empty
