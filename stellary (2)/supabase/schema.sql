-- Rant Galaxy: Profiles & Sky Diary (Supabase Postgres)
-- Run this SQL in your Supabase SQL Editor.

create extension if not exists "pgcrypto";

create table if not exists public.diary_profiles (
  id uuid primary key default gen_random_uuid(),
  username text not null check (char_length(username) between 1 and 40),
  email text not null unique check (char_length(email) between 3 and 120),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index if not exists diary_profiles_email_idx on public.diary_profiles (email);

create table if not exists public.sky_pages (
  id uuid primary key default gen_random_uuid(),
  profile_email text not null,
  title text not null default '' check (char_length(title) <= 120),
  kind text not null check (kind in ('star', 'planet', 'nebula', 'comet', 'galaxy', 'blackhole')),
  mood text not null default 'calm' check (mood in ('angry', 'sad', 'happy', 'calm')),
  color text not null,
  text text not null default '' check (char_length(text) <= 2000),
  tags text[] not null default '{}',
  author_name text not null default '' check (char_length(author_name) <= 40),
  x double precision not null,
  y double precision not null,
  photo_data_url text,
  seed bigint not null default 0,
  reactions_count integer not null default 0 check (reactions_count >= 0),
  created_at timestamptz not null default now()
);

-- Safe migrations if an earlier sky_pages table already exists
alter table public.sky_pages add column if not exists profile_email text;
alter table public.sky_pages add column if not exists title text not null default '';
alter table public.sky_pages add column if not exists mood text not null default 'calm';
alter table public.sky_pages add column if not exists tags text[] not null default '{}';
alter table public.sky_pages add column if not exists seed bigint not null default 0;
alter table public.sky_pages add column if not exists reactions_count integer not null default 0;

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'sky_pages'
      and column_name = 'user_id'
  ) then
    alter table public.sky_pages alter column user_id drop not null;
  end if;
end $$;

create or replace function public.adjust_sky_reaction(target_id uuid, delta integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  new_count integer;
begin
  if delta not in (-1, 1) then
    raise exception 'invalid delta';
  end if;

  update public.sky_pages
  set reactions_count = greatest(0, coalesce(reactions_count, 0) + delta)
  where id = target_id
  returning reactions_count into new_count;

  return coalesce(new_count, 0);
end;
$$;

create index if not exists sky_pages_email_created_idx
  on public.sky_pages (profile_email, created_at desc);

alter table public.diary_profiles enable row level security;
alter table public.sky_pages enable row level security;

drop policy if exists "Allow anon upsert diary_profiles" on public.diary_profiles;
create policy "Allow anon upsert diary_profiles"
  on public.diary_profiles for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "Allow anon access sky_pages" on public.sky_pages;
create policy "Allow anon access sky_pages"
  on public.sky_pages for all
  to anon, authenticated
  using (true)
  with check (true);

grant select, insert, update, delete on table public.diary_profiles to anon, authenticated;
grant select, insert, update, delete on table public.sky_pages to anon, authenticated;
grant execute on function public.adjust_sky_reaction(uuid, integer) to anon, authenticated;

notify pgrst, 'reload schema';
