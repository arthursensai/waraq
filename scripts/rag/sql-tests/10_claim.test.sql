-- Behavioural tests of claim_rag_documents and its privileges. Every check is
-- an ASSERT: a failure aborts the run (psql ON_ERROR_STOP).
\set ON_ERROR_STOP on
\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''

insert into auth.users values (:A), (:B);
insert into public.files (id, key, url, status, user_id) values
  ('f0000000-0000-0000-0000-000000000001', 'k1', 'https://a.ufs.sh/f/k1', 'completed', :A),  -- eligible (Ösd Mittelbuch-like)
  ('f0000000-0000-0000-0000-000000000002', 'k2', 'https://a.ufs.sh/f/k2', 'completed', :A),  -- eligible
  ('f0000000-0000-0000-0000-000000000003', 'k3', '',                      'pending',   :A),  -- pending, no url
  ('f0000000-0000-0000-0000-000000000004', 'k4', 'https://a.ufs.sh/f/k4', 'pending',   :A),  -- pending upload
  ('f0000000-0000-0000-0000-000000000005', 'k5', '   ',                   'completed', :A),  -- blank url
  ('f0000000-0000-0000-0000-000000000006', 'k6', 'https://a.ufs.sh/f/k6', 'completed', :B),  -- eligible, other user
  ('f0000000-0000-0000-0000-000000000007', 'k7', 'https://a.ufs.sh/f/k7', 'completed', :B),  -- OWNERSHIP MISMATCH (file B, doc A)
  ('f0000000-0000-0000-0000-000000000008', 'k8', 'https://a.ufs.sh/f/k8', 'completed', :A);  -- zero pages
insert into public.documents (id, user_id, file_id, total_pages) values
  ('d0000000-0000-0000-0000-000000000001', :A, 'f0000000-0000-0000-0000-000000000001', 142),
  ('d0000000-0000-0000-0000-000000000002', :A, 'f0000000-0000-0000-0000-000000000002', 30),
  ('d0000000-0000-0000-0000-000000000003', :A, 'f0000000-0000-0000-0000-000000000003', 0),
  ('d0000000-0000-0000-0000-000000000004', :A, 'f0000000-0000-0000-0000-000000000004', 0),
  ('d0000000-0000-0000-0000-000000000005', :A, 'f0000000-0000-0000-0000-000000000005', 9),
  ('d0000000-0000-0000-0000-000000000006', :B, 'f0000000-0000-0000-0000-000000000006', 10),
  ('d0000000-0000-0000-0000-000000000007', :A, 'f0000000-0000-0000-0000-000000000007', 12),
  ('d0000000-0000-0000-0000-000000000008', :A, 'f0000000-0000-0000-0000-000000000008', 0);

-- 1. backfill + first lease, as the service role would call it ---------------
set role service_role;
do $$
declare ids uuid[]; r record;
begin
  select array_agg(document_id order by document_id) into ids
    from public.claim_rag_documents('v1', 20, 120);
  assert ids = array[
      'd0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000002',
      'd0000000-0000-0000-0000-000000000006']::uuid[],
    'only completed, same-owner, non-empty-url, >0-page documents may be claimed; got ' || coalesce(ids::text, 'none');
  select * into r from public.claim_rag_documents('v1', 20, 120) limit 1;
  assert r is null, 'rows leased a moment ago must not be returned again';
end $$;
reset role;

do $$
declare n int;
begin
  select count(*) into n from public.document_rag_index where embedding_version = 'v1';
  assert n = 3, 'exactly 3 index rows expected after backfill, got ' || n;
  assert not exists (select 1 from public.document_rag_index where document_id = 'd0000000-0000-0000-0000-000000000007'),
    'ownership-mismatched document must not be enqueued by the backfill';
  assert not exists (select 1 from public.document_rag_index where document_id in
      ('d0000000-0000-0000-0000-000000000003', 'd0000000-0000-0000-0000-000000000004',
       'd0000000-0000-0000-0000-000000000005', 'd0000000-0000-0000-0000-000000000008')),
    'pending / blank-url / zero-page documents must not be enqueued or marked failed';
  assert (select rag_status from public.documents where id = 'd0000000-0000-0000-0000-000000000004') = 'pending',
    'documents table must be untouched by the claim';
end $$;

-- 2. returned columns -------------------------------------------------------
update public.document_rag_index set locked_until = null;
update public.document_rag_index set source_cache_path = 'd0000000-0000-0000-0000-000000000001/source.pdf'
  where document_id = 'd0000000-0000-0000-0000-000000000001';
set role service_role;
do $$
declare r record;
begin
  select * into r from public.claim_rag_documents('v1', 20, 120) where document_id = 'd0000000-0000-0000-0000-000000000001';
  assert r.file_url = 'https://a.ufs.sh/f/k1' and r.file_key = 'k1' and r.total_pages = 142,
    'claim must return the file url, key and total pages';
  assert r.source_cache_path = 'd0000000-0000-0000-0000-000000000001/source.pdf', 'claim must return source_cache_path';
end $$;
reset role;

-- 3. LEASING predicate on its own: a pre-existing index row for a document
--    whose file belongs to someone else must never be leased --------------------
insert into public.document_rag_index (document_id, embedding_version, user_id)
  values ('d0000000-0000-0000-0000-000000000007', 'v1', :A);
update public.document_rag_index set locked_until = null, next_attempt_at = now() - interval '1 minute';
set role service_role;
do $$
declare ids uuid[];
begin
  select array_agg(document_id) into ids from public.claim_rag_documents('v1', 20, 120);
  assert not ('d0000000-0000-0000-0000-000000000007' = any (coalesce(ids, '{}'))),
    'leasing must also enforce f.user_id = d.user_id (ownership mismatch was leased)';
  assert 'd0000000-0000-0000-0000-000000000001' = any (ids), 'eligible documents are still leased';
end $$;
reset role;

-- 4. late eligibility: pending file completes later ---------------------------
update public.files set status = 'completed' where id = 'f0000000-0000-0000-0000-000000000004';
update public.documents set total_pages = 12 where id = 'd0000000-0000-0000-0000-000000000004';
-- ownership fixed later => becomes eligible too
update public.files set user_id = :A where id = 'f0000000-0000-0000-0000-000000000007';
update public.document_rag_index set locked_until = null;
set role service_role;
do $$
declare ids uuid[];
begin
  select array_agg(document_id) into ids from public.claim_rag_documents('v1', 20, 120);
  assert 'd0000000-0000-0000-0000-000000000004' = any (ids), 'a file that flips to completed becomes eligible automatically';
  assert 'd0000000-0000-0000-0000-000000000007' = any (ids), 'a repaired ownership mismatch becomes eligible';
end $$;
reset role;

-- 5. lease expiry, backoff, versions ----------------------------------------
update public.document_rag_index set locked_until = now() - interval '1 second'
  where document_id = 'd0000000-0000-0000-0000-000000000001';
set role service_role;
do $$
declare ids uuid[];
begin
  select array_agg(document_id) into ids from public.claim_rag_documents('v1', 20, 120);
  assert ids = array['d0000000-0000-0000-0000-000000000001']::uuid[], 'only the expired lease is claimable again';
end $$;
reset role;
update public.document_rag_index set locked_until = null, next_attempt_at = now() + interval '1 hour';
set role service_role;
do $$
declare n int;
begin
  select count(*) into n from public.claim_rag_documents('v1', 20, 120);
  assert n = 0, 'rows backed off into the future are not claimable';
  select count(*) into n from public.claim_rag_documents('v2', 20, 120);
  assert n = 5, 'a new embedding version gets its own queue of the 5 eligible documents (1,2,4,6,7), got ' || n;
end $$;
reset role;

-- 6. status filter: finished/failed rows are never claimed ----------------------
update public.document_rag_index set status = 'ready', locked_until = null, next_attempt_at = now() - interval '1 minute' where embedding_version = 'v1';
set role service_role;
do $$
declare n int;
begin
  select count(*) into n from public.claim_rag_documents('v1', 20, 120);
  assert n = 0, 'ready documents are not claimed';
end $$;
reset role;

-- 7. privileges ---------------------------------------------------------------
do $$
begin
  assert not has_function_privilege('anon', 'public.claim_rag_documents(text,int,int)', 'execute'), 'anon must not execute claim_rag_documents';
  assert not has_function_privilege('authenticated', 'public.claim_rag_documents(text,int,int)', 'execute'), 'authenticated must not execute claim_rag_documents';
  assert has_function_privilege('service_role', 'public.claim_rag_documents(text,int,int)', 'execute'), 'service_role must execute claim_rag_documents';
end $$;
set role authenticated;
do $$ begin
  perform * from public.claim_rag_documents('v1', 1, 1);
  raise exception 'authenticated was able to call claim_rag_documents';
exception when insufficient_privilege then null; end $$;
reset role;

-- 8. cache bucket -----------------------------------------------------------------
do $$
declare b record;
begin
  select * into b from storage.buckets where id = 'rag-source-cache';
  assert b.id is not null, 'rag-source-cache bucket must be created';
  assert b.public = false, 'rag-source-cache bucket must be private';
  assert b.allowed_mime_types = array['application/pdf'], 'bucket must only accept PDFs';
  assert b.file_size_limit = 52428800, 'bucket size limit must be 50 MB';
end $$;
\echo 'claim tests: OK'
