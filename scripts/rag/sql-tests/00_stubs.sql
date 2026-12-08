-- Minimal emulation of the Supabase pieces the RAG migration depends on.
-- Test-only: never run against a real Supabase project.
create extension if not exists vector;

do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin bypassrls; exception when duplicate_object then null; end $$;

create schema if not exists auth;
create table auth.users (id uuid primary key);
-- Supabase derives auth.uid() from the request JWT; tests use a GUC.
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.uid', true), '')::uuid $$;

create schema if not exists storage;
create table storage.buckets (
  id text primary key, name text not null, public boolean not null default false,
  file_size_limit bigint, allowed_mime_types text[]
);

create table storage.objects (
  id uuid primary key default gen_random_uuid(), bucket_id text, name text, created_at timestamptz default now()
);

grant usage on schema public, auth, storage to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;

-- Supabase's default privileges on the public schema (this is what makes an
-- explicit REVOKE necessary): everything new is granted to the API roles.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

create type public.document_status as enum ('pending', 'completed', 'failed');

create table public.files (
  id uuid primary key default gen_random_uuid(),
  key text not null,
  url text not null,
  status public.document_status not null default 'pending',
  user_id uuid not null references auth.users(id) on delete cascade
);
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  file_id uuid not null unique references public.files(id) on delete cascade,
  title text not null default 't',
  total_pages bigint not null default 0,
  rag_status text not null default 'pending'
);
alter table public.files enable row level security;
alter table public.documents enable row level security;
create policy documents_select_own on public.documents for select using (auth.uid() = user_id);
create policy files_manage_own on public.files for all using (auth.uid() = user_id);
