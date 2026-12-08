-- Behavioural tests of match_rag_chunks, the chunk constraints and RLS.
-- Runs after 10_claim.test.sql (reuses its users/documents).
\set ON_ERROR_STOP on
\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''

create function pg_temp.v(x float4) returns vector language sql as
  $$ select array_fill(x, array[1024])::vector $$;

insert into public.rag_chunks (document_id, user_id, embedding_version, embedding_provider, embedding_model,
    embedding_dimensions, chunk_index, page_start, page_end, content, content_hash, token_estimate, embedding) values
  ('d0000000-0000-0000-0000-000000000001', :A, 'v1', 'cloudflare', '@cf/baai/bge-m3', 1024, 0, 3, 4, 'A chunk', 'h', 10, pg_temp.v(0.5)),
  ('d0000000-0000-0000-0000-000000000006', :B, 'v1', 'cloudflare', '@cf/baai/bge-m3', 1024, 0, 1, 1, 'B chunk', 'h', 10, pg_temp.v(0.5)),
  -- tampered copy: the document belongs to A but the chunk claims B
  ('d0000000-0000-0000-0000-000000000002', :B, 'v1', 'cloudflare', '@cf/baai/bge-m3', 1024, 0, 1, 1, 'tampered', 'h', 10, pg_temp.v(0.5));

-- constraints -------------------------------------------------------------------
do $$ begin
  insert into public.rag_chunks (document_id, user_id, embedding_version, embedding_provider, embedding_model,
      embedding_dimensions, chunk_index, page_start, page_end, content, content_hash, token_estimate, embedding)
  values ('d0000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'v1', 'c', 'm', 1024, 0, 1, 1, 'dup', 'h', 1, pg_temp.v(0.1));
  raise exception 'duplicate (document, version, chunk_index) was accepted';
exception when unique_violation then null; end $$;
do $$ begin
  insert into public.rag_chunks (document_id, user_id, embedding_version, embedding_provider, embedding_model,
      embedding_dimensions, chunk_index, page_start, page_end, content, content_hash, token_estimate, embedding)
  values ('d0000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'v1', 'c', 'm', 768, 9, 1, 1, 'x', 'h', 1, pg_temp.v(0.1));
  raise exception 'embedding_dimensions <> 1024 was accepted';
exception when check_violation then null; end $$;
do $$ begin
  insert into public.rag_chunks (document_id, user_id, embedding_version, embedding_provider, embedding_model,
      embedding_dimensions, chunk_index, page_start, page_end, content, content_hash, token_estimate, embedding)
  values ('d0000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'v1', 'c', 'm', 1024, 9, 1, 1, 'x', 'h', 1, array_fill(0.1::float4, array[768])::vector);
  raise exception 'a 768-dim vector was accepted into vector(1024)';
exception when others then
  if sqlerrm not like '%dimensions%' then raise; end if;
end $$;

-- privileges on the RPC ----------------------------------------------------------
do $$
begin
  assert not has_function_privilege('anon', 'public.match_rag_chunks(vector,uuid,text,int,float)', 'execute'), 'anon must not execute match_rag_chunks';
  assert has_function_privilege('authenticated', 'public.match_rag_chunks(vector,uuid,text,int,float)', 'execute'), 'authenticated must execute match_rag_chunks';
  assert not exists (
    select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    where p.oid = 'public.match_rag_chunks(vector,uuid,text,int,float)'::regprocedure and a.grantee = 0 and a.privilege_type = 'EXECUTE'
  ), 'PUBLIC must not hold EXECUTE on match_rag_chunks';
end $$;
set role anon;
do $$ begin
  perform * from public.match_rag_chunks(array_fill(0.5::float4, array[1024])::vector, 'd0000000-0000-0000-0000-000000000001', 'v1', 8, 0);
  raise exception 'anon was able to call match_rag_chunks';
exception when insufficient_privilege then null; end $$;
reset role;

-- ownership via the RPC and RLS ---------------------------------------------------
grant select on all tables in schema public to authenticated;
set role authenticated;
select set_config('request.uid', '00000000-0000-0000-0000-00000000000a', false);
do $$
declare q vector := array_fill(0.5::float4, array[1024])::vector; r record; n int;
begin
  select * into r from public.match_rag_chunks(q, 'd0000000-0000-0000-0000-000000000001', 'v1', 8, 0);
  assert r.content = 'A chunk' and r.page_start = 3 and r.page_end = 4, 'A must retrieve own chunk with its page span';
  select count(*) into n from public.match_rag_chunks(q, 'd0000000-0000-0000-0000-000000000006', 'v1', 8, 0);
  assert n = 0, 'A must not retrieve B''s chunks';
  select count(*) into n from public.match_rag_chunks(q, 'd0000000-0000-0000-0000-000000000001', 'other-version', 8, 0);
  assert n = 0, 'a different embedding version must never match';
  select count(*) into n from public.rag_chunks;
  assert n = 1, 'direct SELECT as A sees only A''s chunks (RLS), got ' || n;
  select count(*) into n from public.match_rag_chunks(array_fill(-0.5::float4, array[1024])::vector, 'd0000000-0000-0000-0000-000000000001', 'v1', 8, 0.5);
  assert n = 0, 'min_similarity must filter dissimilar chunks';
end $$;
do $$ begin
  insert into public.rag_chunks (document_id, user_id, embedding_version, embedding_provider, embedding_model,
      embedding_dimensions, chunk_index, page_start, page_end, content, content_hash, token_estimate, embedding)
  values ('d0000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'v1', 'c', 'm', 1024, 5, 1, 1, 'x', 'h', 1, array_fill(0.1::float4, array[1024])::vector);
  raise exception 'a client was able to insert into rag_chunks';
exception when insufficient_privilege or others then
  if sqlerrm like 'a client was able%' then raise; end if;
end $$;
do $$ declare n int; begin
  update public.document_rag_index set status = 'failed';
  get diagnostics n = row_count;
  assert n = 0, 'a client must not be able to change index state';
  delete from public.document_pages;
  get diagnostics n = row_count;
  assert n = 0, 'a client must not be able to delete extracted pages';
end $$;

select set_config('request.uid', '00000000-0000-0000-0000-00000000000b', false);
do $$
declare q vector := array_fill(0.5::float4, array[1024])::vector; n int;
begin
  select count(*) into n from public.match_rag_chunks(q, 'd0000000-0000-0000-0000-000000000001', 'v1', 8, 0);
  assert n = 0, 'B must not retrieve A''s chunks';
  select count(*) into n from public.match_rag_chunks(q, 'd0000000-0000-0000-0000-000000000002', 'v1', 8, 0);
  assert n = 0, 'a chunk whose copied user_id disagrees with the document owner must not be returned';
  select count(*) into n from public.match_rag_chunks(q, 'd0000000-0000-0000-0000-000000000006', 'v1', 8, 0);
  assert n = 1, 'B retrieves own chunk';
end $$;
select set_config('request.uid', '', false);
do $$ declare n int; begin
  select count(*) into n from public.match_rag_chunks(array_fill(0.5::float4, array[1024])::vector, 'd0000000-0000-0000-0000-000000000001', 'v1', 8, 0);
  assert n = 0, 'a request without an authenticated user retrieves nothing';
end $$;
reset role;
\echo 'rpc tests: OK'
