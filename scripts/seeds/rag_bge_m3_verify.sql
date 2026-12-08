-- READ-ONLY verification for the BGE-M3 RAG migration: ONE SELECT statement,
-- so the Supabase SQL editor (which shows only the last result) shows
-- everything. It changes nothing. Run it after the migration and again after
-- a cron tick. Every row is OK / PROBLEM / INFO: investigate every PROBLEM.
-- (Before the migration is applied it fails at section 1: that is expected.)
select section, check_name, status, detail
from (

  -- 1. objects exist --------------------------------------------------------
  select '1 objects'::text as section, o.name::text as check_name,
         (case when o.found then 'OK' else 'PROBLEM' end)::text as status,
         (case when o.found then '' else 'missing' end)::text as detail
  from (values
    ('table document_pages',        to_regclass('public.document_pages') is not null),
    ('table document_rag_index',    to_regclass('public.document_rag_index') is not null),
    ('table rag_chunks',            to_regclass('public.rag_chunks') is not null),
    ('function match_rag_chunks',   to_regprocedure('public.match_rag_chunks(vector,uuid,text,integer,double precision)') is not null),
    ('function claim_rag_documents', to_regprocedure('public.claim_rag_documents(text,integer,integer)') is not null),
    ('bucket rag-source-cache (private, pdf only)', exists (
       select 1 from storage.buckets b where b.id = 'rag-source-cache' and b.public = false
         and b.allowed_mime_types = array['application/pdf'])),
    ('RLS enabled on all three new tables', (
       select count(*) = 3 and bool_and(c.relrowsecurity) from pg_class c
       where c.oid in ('public.document_pages'::regclass, 'public.document_rag_index'::regclass, 'public.rag_chunks'::regclass)))
  ) as o(name, found)

  union all
  -- 2. file / document ownership -------------------------------------------
  select '2 ownership', 'documents whose file belongs to another user',
         case when count(*) = 0 then 'OK' else 'PROBLEM' end,
         coalesce(string_agg(d.id::text, ', '), '')
  from public.documents d join public.files f on f.id = d.file_id
  where f.user_id <> d.user_id

  union all
  select '2 ownership', 'index/page/chunk rows whose user_id differs from the document owner',
         case when n = 0 then 'OK' else 'PROBLEM' end, n::text || ' rows'
  from (select (
      (select count(*) from public.document_rag_index i join public.documents d on d.id = i.document_id where i.user_id <> d.user_id) +
      (select count(*) from public.document_pages p join public.documents d on d.id = p.document_id where p.user_id <> d.user_id) +
      (select count(*) from public.rag_chunks c join public.documents d on d.id = c.document_id where c.user_id <> d.user_id)
    ) as n) x

  union all
  -- 3. eligibility (exactly claim_rag_documents' rule) ---------------------
  select '3 eligibility', 'documents: ' || reason, 'INFO', count(*)::text
  from (
    select case
        when f.id is null then 'no file row'
        when f.user_id <> d.user_id then 'file owned by another user'
        when f.status <> 'completed' then 'file status ' || f.status::text
        when coalesce(btrim(f.url), '') = '' then 'empty file url'
        when d.total_pages <= 0 then 'total_pages = 0'
        else 'eligible' end as reason
    from public.documents d left join public.files f on f.id = d.file_id
  ) e group by reason

  union all
  select '3 eligibility', 'eligible documents with no index row yet (0 expected after a cron tick)',
         case when count(*) = 0 then 'OK' else 'INFO' end, count(*)::text
  from public.documents d join public.files f on f.id = d.file_id
  where f.user_id = d.user_id and f.status = 'completed' and coalesce(btrim(f.url), '') <> '' and d.total_pages > 0
    and not exists (select 1 from public.document_rag_index i where i.document_id = d.id)

  union all
  select '3 eligibility', 'indexed documents that are NOT eligible (must be 0)',
         case when count(*) = 0 then 'OK' else 'PROBLEM' end, coalesce(string_agg(i.document_id::text, ', '), '')
  from public.document_rag_index i
  join public.documents d on d.id = i.document_id
  left join public.files f on f.id = d.file_id
  where not coalesce(f.user_id = d.user_id and f.status = 'completed' and coalesce(btrim(f.url), '') <> '' and d.total_pages > 0, false)

  union all
  select '3 eligibility', 'index status: ' || status, 'INFO', count(*)::text
  from public.document_rag_index group by status

  union all
  -- 4. page continuity ------------------------------------------------------
  select '4 pages', 'extracted_pages matches stored pages 1..N with no gaps',
         case when count(*) = 0 then 'OK' else 'PROBLEM' end,
         coalesce(string_agg(document_id::text || ' (cursor ' || extracted_pages || ', missing ' || missing || ')', '; '), '')
  from (
    select i.document_id, i.extracted_pages,
           i.extracted_pages - (select count(*) from public.document_pages p
                                where p.document_id = i.document_id and p.page_number between 1 and i.extracted_pages) as missing
    from public.document_rag_index i
  ) t where missing <> 0

  union all
  select '4 pages', 'pages stored beyond the document''s total_pages',
         case when count(*) = 0 then 'OK' else 'PROBLEM' end, coalesce(string_agg(distinct p.document_id::text, ', '), '')
  from public.document_pages p join public.documents d on d.id = p.document_id
  where p.page_number > d.total_pages

  union all
  select '4 pages', 'embedding/ready documents without all pages extracted',
         case when count(*) = 0 then 'OK' else 'PROBLEM' end, coalesce(string_agg(i.document_id::text, ', '), '')
  from public.document_rag_index i join public.documents d on d.id = i.document_id
  where i.status in ('embedding', 'ready') and i.extracted_pages < d.total_pages

  union all
  -- 5. chunks ----------------------------------------------------------------
  select '5 chunks', 'chunk_count / embedded_chunks agree with rag_chunks',
         case when count(*) = 0 then 'OK' else 'PROBLEM' end,
         coalesce(string_agg(document_id::text || ' (index ' || coalesce(chunk_count::text, 'null') || '/' || embedded_chunks || ', actual ' || actual || ')', '; '), '')
  from (
    select i.document_id, i.chunk_count, i.embedded_chunks, i.status,
           (select count(*) from public.rag_chunks c where c.document_id = i.document_id and c.embedding_version = i.embedding_version) as actual
    from public.document_rag_index i
  ) t
  where (status in ('embedding', 'ready') and embedded_chunks <> actual)
     or (status = 'ready' and (chunk_count is null or chunk_count <> actual))

  union all
  select '5 chunks', 'chunk_index contiguous 0..n-1 per document and version',
         case when count(*) = 0 then 'OK' else 'PROBLEM' end, coalesce(string_agg(document_id::text, ', '), '')
  from (select document_id from public.rag_chunks group by document_id, embedding_version
        having min(chunk_index) <> 0 or max(chunk_index) <> count(*) - 1) t

  union all
  select '5 chunks', 'all vectors 1024-dim and tagged cloudflare / @cf/baai/bge-m3',
         case when count(*) = 0 then 'OK' else 'PROBLEM' end, count(*)::text || ' bad rows'
  from public.rag_chunks
  where vector_dims(embedding) <> 1024 or embedding_dimensions <> 1024
     or embedding_provider <> 'cloudflare' or embedding_model <> '@cf/baai/bge-m3'
     or embedding_version not like embedding_provider || ':' || embedding_model || ':1024:%'

  union all
  select '5 chunks', 'page_start/page_end inside 1..total_pages and ordered',
         case when count(*) = 0 then 'OK' else 'PROBLEM' end, count(*)::text || ' bad rows'
  from public.rag_chunks c join public.documents d on d.id = c.document_id
  where c.page_start < 1 or c.page_end < c.page_start or c.page_end > d.total_pages

  union all
  select '5 chunks', 'ready: ' || d.title, 'INFO', i.chunk_count || ' chunks / ' || d.total_pages || ' pages'
  from public.document_rag_index i join public.documents d on d.id = i.document_id where i.status = 'ready'

  union all
  -- 6. privileges ---------------------------------------------------------------
  select '6 privileges', f.fn || ' executable by ' || r.role,
         case when has_function_privilege(r.role, f.sig, 'execute') = x.expected then 'OK' else 'PROBLEM' end,
         'expected ' || x.expected || ', actual ' || has_function_privilege(r.role, f.sig, 'execute')
  from (values ('match_rag_chunks',    'public.match_rag_chunks(vector,uuid,text,integer,double precision)'),
               ('claim_rag_documents', 'public.claim_rag_documents(text,integer,integer)')) as f(fn, sig)
  cross join (values ('anon'), ('authenticated'), ('service_role')) as r(role)
  cross join lateral (select (f.fn = 'match_rag_chunks' and r.role = 'authenticated')
                           or (f.fn = 'claim_rag_documents' and r.role = 'service_role') as expected) x
  where to_regprocedure(f.sig) is not null
    -- service_role keeps EXECUTE on match_rag_chunks via Supabase's default
    -- privileges; it is harmless (auth.uid() is null for it) and not checked.
    and not (f.fn = 'match_rag_chunks' and r.role = 'service_role')

  union all
  select '6 privileges', 'PUBLIC holds EXECUTE on ' || p.proname,
         case when exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                           where a.grantee = 0 and a.privilege_type = 'EXECUTE') then 'PROBLEM' else 'OK' end, ''
  from pg_proc p
  where p.oid in (to_regprocedure('public.match_rag_chunks(vector,uuid,text,integer,double precision)'),
                  to_regprocedure('public.claim_rag_documents(text,integer,integer)'))

  union all
  select '6 privileges', 'policy "' || policyname || '" on ' || tablename,
         case when cmd = 'SELECT' then 'OK' else 'PROBLEM' end, 'cmd ' || cmd
  from pg_policies
  where schemaname = 'public' and tablename in ('document_pages', 'document_rag_index', 'rag_chunks')

  union all
  -- 7. durable source-PDF cache -----------------------------------------------------
  select '7 cache', 'finished/failed documents still pointing at a cached PDF',
         case when count(*) = 0 then 'OK' else 'PROBLEM' end, coalesce(string_agg(document_id::text, ', '), '')
  from public.document_rag_index where status in ('ready', 'failed') and source_cache_path is not null

  union all
  select '7 cache', 'cached objects not needed by an unfinished document (swept after 15 min)',
         case when count(*) = 0 then 'OK' else 'INFO' end, count(*)::text || ' objects'
  from storage.objects o
  where o.bucket_id = 'rag-source-cache'
    and not exists (select 1 from public.document_rag_index i
                    where i.source_cache_path = o.name and i.status in ('pending', 'extracting', 'embedding'))

) all_checks
order by section, case status when 'PROBLEM' then 0 when 'INFO' then 1 else 2 end, check_name;
