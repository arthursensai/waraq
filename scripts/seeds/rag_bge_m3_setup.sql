-- RAG migration: Gemini (768-dim) -> Cloudflare BGE-M3 (1024-dim).
-- NON-DESTRUCTIVE: only creates new objects. public.document_chunks and
-- public.match_document_chunks are NOT touched, so the old pipeline keeps
-- working and rollback is just "stop using the new objects".
-- Run in the Supabase SQL Editor (Staging first). Safe to re-run.
--
-- Vectors from different models are never compared: every chunk carries its
-- provider/model/dimensions/embedding_version, and the retrieval RPC filters
-- on the version string.

-- 1. Extracted page text (so embedding outages never force a re-parse) ------
create table if not exists public.document_pages (
  document_id uuid not null references public.documents(id) on delete cascade,
  page_number int not null check (page_number >= 1),
  user_id uuid not null references auth.users(id) on delete cascade,
  content text not null,
  extracted_at timestamptz not null default now(),
  primary key (document_id, page_number)
);

alter table public.document_pages enable row level security;
drop policy if exists "Users can view their own document pages" on public.document_pages;
create policy "Users can view their own document pages"
  on public.document_pages for select
  using (auth.uid() = user_id);
-- No insert/update/delete policies: only the service role (cron) writes.

-- 2. Per-document, per-embedding-version ingestion state --------------------
create table if not exists public.document_rag_index (
  document_id uuid not null references public.documents(id) on delete cascade,
  embedding_version text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'extracting', 'embedding', 'ready', 'failed')),
  extracted_pages int not null default 0,
  chunk_count int,
  embedded_chunks int not null default 0,
  consecutive_failures int not null default 0,
  next_attempt_at timestamptz not null default now(),
  locked_until timestamptz,
  last_error text,
  -- Location of the durable copy of the source PDF in the private
  -- 'rag-source-cache' bucket while extraction is in progress.
  source_cache_path text,
  updated_at timestamptz not null default now(),
  primary key (document_id, embedding_version)
);

alter table public.document_rag_index
  add column if not exists source_cache_path text;

create index if not exists document_rag_index_work_idx
  on public.document_rag_index (next_attempt_at)
  where status in ('pending', 'extracting', 'embedding');

alter table public.document_rag_index enable row level security;
drop policy if exists "Users can view their own rag index state" on public.document_rag_index;
create policy "Users can view their own rag index state"
  on public.document_rag_index for select
  using (auth.uid() = user_id);

-- 3. 1024-dim chunks with provenance and a uniqueness guarantee --------------
create table if not exists public.rag_chunks (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  embedding_version text not null,
  embedding_provider text not null,
  embedding_model text not null,
  embedding_dimensions int not null check (embedding_dimensions = 1024),
  chunk_index int not null,
  page_start int not null,
  page_end int not null,
  content text not null,
  content_hash text not null,
  token_estimate int not null,
  embedding vector(1024) not null,
  -- 'simple' config: no stemming, works for German, Arabic and English alike.
  fts tsvector generated always as (to_tsvector('simple', content)) stored,
  created_at timestamptz not null default now(),
  unique (document_id, embedding_version, chunk_index)
);

create index if not exists rag_chunks_document_version_idx
  on public.rag_chunks (document_id, embedding_version);
create index if not exists rag_chunks_fts_idx
  on public.rag_chunks using gin (fts);
-- No ANN index on purpose: retrieval always filters to ONE document (hundreds
-- of chunks), where an exact scan is fast and, unlike HNSW/ivfflat with a
-- post-filter, never drops matches. Revisit if cross-document search is added.

alter table public.rag_chunks enable row level security;
drop policy if exists "Users can view their own rag chunks" on public.rag_chunks;
create policy "Users can view their own rag chunks"
  on public.rag_chunks for select
  using (auth.uid() = user_id);

-- 4. Retrieval RPC (same safety model as match_document_chunks) -------------
create or replace function public.match_rag_chunks(
  query_embedding vector(1024),
  match_document_id uuid,
  p_embedding_version text,
  match_count int default 8,
  min_similarity float default 0
)
returns table (
  id uuid,
  content text,
  page_start int,
  page_end int,
  similarity double precision
)
language sql
stable
set search_path to 'pg_catalog', 'public', 'auth'
as $$
  select
    rc.id,
    rc.content,
    rc.page_start,
    rc.page_end,
    1 - (rc.embedding <=> query_embedding) as similarity
  from public.rag_chunks rc
  where rc.document_id = match_document_id
    and rc.user_id = auth.uid()
    and exists (
      select 1 from public.documents d
      where d.id = rc.document_id and d.user_id = auth.uid()
    )
    and rc.embedding_version = p_embedding_version
    and 1 - (rc.embedding <=> query_embedding) >= min_similarity
  order by rc.embedding <=> query_embedding
  limit least(greatest(match_count, 1), 20);
$$;

-- Supabase's default privileges grant EXECUTE on new functions to anon and
-- authenticated, and PostgreSQL grants it to PUBLIC. Be explicit: only
-- signed-in users may call the search RPC (it additionally filters on
-- auth.uid(), and RLS applies because the function is SECURITY INVOKER).
revoke all on function public.match_rag_chunks(vector, uuid, text, int, float) from public;
revoke all on function public.match_rag_chunks(vector, uuid, text, int, float) from anon;
grant execute on function public.match_rag_chunks(vector, uuid, text, int, float) to authenticated;

-- 4b. Private bucket for the durable source-PDF cache ------------------------
-- No storage.objects policies are created, so only the service role (which
-- bypasses RLS) can read or write it. Free-plan uploads are capped at 50 MB,
-- which matches the app's own PDF limit.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('rag-source-cache', 'rag-source-cache', false, 52428800, array['application/pdf'])
on conflict (id) do nothing;

-- 5. Work claiming for the cron job (service role only) ---------------------
-- A document is ELIGIBLE for indexing only when its file exists, belongs to
-- the SAME user as the document, has status = 'completed', has a non-empty
-- URL, and the document reports at least one page. Documents whose upload is still pending are neither
-- enqueued nor touched (never marked failed); because this function runs on
-- every cron tick, they are enqueued automatically as soon as their file
-- flips to 'completed'. Leasing uses FOR UPDATE SKIP LOCKED so overlapping
-- cron runs never process the same document; a crashed run just lets its
-- lease expire.
drop function if exists public.claim_rag_documents(text, int, int);
create function public.claim_rag_documents(
  p_embedding_version text,
  p_limit int,
  p_lease_seconds int
)
returns table (
  document_id uuid,
  user_id uuid,
  total_pages int,
  status text,
  extracted_pages int,
  consecutive_failures int,
  file_url text,
  file_key text,
  source_cache_path text
)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
begin
  insert into public.document_rag_index (document_id, embedding_version, user_id)
  select d.id, p_embedding_version, d.user_id
  from public.documents d
  join public.files f on f.id = d.file_id
  where f.user_id = d.user_id
    and f.status = 'completed'
    and coalesce(btrim(f.url), '') <> ''
    and d.total_pages > 0
    and not exists (
      select 1 from public.document_rag_index i
      where i.document_id = d.id and i.embedding_version = p_embedding_version
    )
  on conflict do nothing;

  return query
  with due as (
    select i.document_id as did
    from public.document_rag_index i
    join public.documents d on d.id = i.document_id
    join public.files f on f.id = d.file_id
    where i.embedding_version = p_embedding_version
      and i.status in ('pending', 'extracting', 'embedding')
      and i.next_attempt_at <= now()
      and (i.locked_until is null or i.locked_until < now())
      and f.user_id = d.user_id
      and f.status = 'completed'
      and coalesce(btrim(f.url), '') <> ''
      and d.total_pages > 0
    order by i.next_attempt_at
    limit greatest(p_limit, 1)
    for update of i skip locked
  ),
  leased as (
    update public.document_rag_index i
    set locked_until = now() + make_interval(secs => p_lease_seconds),
        updated_at = now()
    from due
    where i.document_id = due.did and i.embedding_version = p_embedding_version
    returning i.document_id, i.user_id, i.status, i.extracted_pages,
              i.consecutive_failures, i.source_cache_path
  )
  select l.document_id, l.user_id, d.total_pages::int, l.status,
         l.extracted_pages, l.consecutive_failures, f.url, f.key,
         l.source_cache_path
  from leased l
  join public.documents d on d.id = l.document_id
  join public.files f on f.id = d.file_id;
end;
$$;

revoke all on function public.claim_rag_documents(text, int, int) from public, anon, authenticated;
grant execute on function public.claim_rag_documents(text, int, int) to service_role;
