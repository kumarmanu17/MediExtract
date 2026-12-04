-- ClinicalLens Supabase Schema
-- Paste this entire script into the Supabase SQL Editor and run it.

-- 1. Tables
create table if not exists public.notes (
  id uuid primary key default gen_random_uuid(),
  image_path text,
  ocr_text text,
  status text not null default 'processing',
  error text,
  created_at timestamptz not null default now()
);

create table if not exists public.entities (
  id uuid primary key default gen_random_uuid(),
  note_id uuid not null references public.notes(id) on delete cascade,
  type text not null check (type in ('DISEASE', 'SYMPTOM', 'MEDICATION', 'ALLERGY', 'TREATMENT')),
  text text not null,
  negated boolean not null default false,
  dose text,
  code_system text,
  code text,
  preferred_term text,
  confidence double precision
);

create table if not exists public.relations (
  id uuid primary key default gen_random_uuid(),
  note_id uuid not null references public.notes(id) on delete cascade,
  head text not null,
  relation_type text not null,
  tail text not null
);

-- Indexes for common queries
create index if not exists idx_entities_note_id on public.entities(note_id);
create index if not exists idx_entities_type on public.entities(type);
create index if not exists idx_relations_note_id on public.relations(note_id);

-- 2. Enable Row Level Security (RLS) with permissive anon policies (demo mode, auth skipped)
alter table public.notes enable row level security;
alter table public.entities enable row level security;
alter table public.relations enable row level security;

drop policy if exists "Allow anon full access on notes" on public.notes;
create policy "Allow anon full access on notes"
  on public.notes
  for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "Allow anon full access on entities" on public.entities;
create policy "Allow anon full access on entities"
  on public.entities
  for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "Allow anon full access on relations" on public.relations;
create policy "Allow anon full access on relations"
  on public.relations
  for all
  to anon, authenticated
  using (true)
  with check (true);

-- 3. Public Storage bucket 'notes' + permissive policies for anon
insert into storage.buckets (id, name, public)
values ('notes', 'notes', true)
on conflict (id) do update set public = true;

drop policy if exists "Allow anon read notes bucket" on storage.objects;
create policy "Allow anon read notes bucket"
  on storage.objects
  for select
  to anon, authenticated
  using (bucket_id = 'notes');

drop policy if exists "Allow anon upload notes bucket" on storage.objects;
create policy "Allow anon upload notes bucket"
  on storage.objects
  for insert
  to anon, authenticated
  with check (bucket_id = 'notes');

drop policy if exists "Allow anon update notes bucket" on storage.objects;
create policy "Allow anon update notes bucket"
  on storage.objects
  for update
  to anon, authenticated
  using (bucket_id = 'notes')
  with check (bucket_id = 'notes');

drop policy if exists "Allow anon delete notes bucket" on storage.objects;
create policy "Allow anon delete notes bucket"
  on storage.objects
  for delete
  to anon, authenticated
  using (bucket_id = 'notes');

-- 4. Enable Realtime for live dashboard updates
alter publication supabase_realtime add table public.notes;
alter publication supabase_realtime add table public.entities;
alter publication supabase_realtime add table public.relations;
