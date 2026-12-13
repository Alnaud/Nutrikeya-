-- NutriKeya: initial schema
-- Run this in Supabase: SQL Editor -> New query -> paste -> Run

-- 1. Health profile, one row per user
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  age int check (age between 1 and 120),
  sex text check (sex in ('female', 'male', 'other')),
  country text default 'Rwanda',
  conditions text[] default '{}',      -- e.g. {diabetes, hypertension, anaemia, pregnancy, kidney_disease}
  allergies text,
  goals text,                          -- e.g. "gain energy for football"
  consent_health_data boolean not null default false,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- 2. History of advice, so users can look back and we can improve
create table if not exists public.recommendations (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  foods text not null,
  situation text,
  response jsonb not null,
  created_at timestamptz default now()
);

-- 3. Waitlist for paid plans (free during beta)
create table if not exists public.waitlist (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users(id) on delete cascade,
  plan text,
  created_at timestamptz default now()
);

-- Row Level Security: every user only sees their own rows
alter table public.profiles enable row level security;
alter table public.recommendations enable row level security;
alter table public.waitlist enable row level security;

create policy "own profile read"   on public.profiles for select using (auth.uid() = id);
create policy "own profile insert" on public.profiles for insert with check (auth.uid() = id);
create policy "own profile update" on public.profiles for update using (auth.uid() = id);
create policy "own profile delete" on public.profiles for delete using (auth.uid() = id);

create policy "own recs read"   on public.recommendations for select using (auth.uid() = user_id);
create policy "own recs delete" on public.recommendations for delete using (auth.uid() = user_id);
-- inserts into recommendations happen only from the edge function (service role)

create policy "own waitlist insert" on public.waitlist for insert with check (auth.uid() = user_id);
create policy "own waitlist read"   on public.waitlist for select using (auth.uid() = user_id);

-- New Supabase projects don't expose tables to the API until access is granted
grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update, delete on public.profiles to authenticated;
grant select, delete on public.recommendations to authenticated;
grant select, insert on public.waitlist to authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
