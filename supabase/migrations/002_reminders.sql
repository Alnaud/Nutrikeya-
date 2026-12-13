-- NutriKeya: meal and water reminders (web push notifications)

-- 1. Each user's reminder settings
create table if not exists public.reminder_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  meals_on boolean not null default false,
  breakfast time default '07:00',
  lunch time default '12:30',
  dinner time default '19:00',
  water_on boolean not null default false,
  water_every_hours int not null default 2 check (water_every_hours between 1 and 4),
  water_start time not null default '08:00',
  water_end time not null default '20:00',
  timezone text not null default 'Africa/Kigali',
  updated_at timestamptz default now()
);
alter table public.reminder_settings enable row level security;
create policy "own reminders read"   on public.reminder_settings for select using (auth.uid() = user_id);
create policy "own reminders insert" on public.reminder_settings for insert with check (auth.uid() = user_id);
create policy "own reminders update" on public.reminder_settings for update using (auth.uid() = user_id);
create policy "own reminders delete" on public.reminder_settings for delete using (auth.uid() = user_id);
grant select, insert, update, delete on public.reminder_settings to authenticated;

-- 2. Browser push subscriptions (one per device)
create table if not exists public.push_subscriptions (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz default now()
);
alter table public.push_subscriptions enable row level security;
create policy "own subs read"   on public.push_subscriptions for select using (auth.uid() = user_id);
create policy "own subs delete" on public.push_subscriptions for delete using (auth.uid() = user_id);
grant select, delete on public.push_subscriptions to authenticated;
grant all on public.reminder_settings, public.push_subscriptions to service_role;

-- Save this device's subscription for the signed-in user (moves it if another account used this browser)
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  insert into push_subscriptions (user_id, endpoint, p256dh, auth)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
end $$;
revoke all on function public.save_push_subscription(text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text) to authenticated;

-- 3. Private settings: push keys and the secret the scheduler uses. Not reachable from the API.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.app_secrets (
  id int primary key default 1 check (id = 1),
  cron_secret text not null default encode(extensions.gen_random_bytes(32), 'hex'),
  vapid_public text,
  vapid_private text
);
insert into private.app_secrets (id) values (1) on conflict do nothing;

-- Public half of the push key, needed by browsers to subscribe
create or replace function public.vapid_public_key()
returns text language sql security definer set search_path = private, public stable as $$
  select vapid_public from private.app_secrets where id = 1
$$;
grant execute on function public.vapid_public_key() to anon, authenticated;

-- Server-only helpers (service role)
create or replace function public.app_secrets()
returns table (cron_secret text, vapid_public text, vapid_private text)
language sql security definer set search_path = private, public stable as $$
  select cron_secret, vapid_public, vapid_private from private.app_secrets where id = 1
$$;
create or replace function public.set_vapid_keys(p_public text, p_private text)
returns void language sql security definer set search_path = private, public as $$
  update private.app_secrets set vapid_public = p_public, vapid_private = p_private
  where id = 1 and vapid_public is null
$$;

-- Which devices should get a reminder right now (called every 15 minutes)
create or replace function public.due_reminders(p_now timestamptz default now())
returns table (subscription_id bigint, endpoint text, p256dh text, auth text, kind text)
language sql security definer set search_path = public stable as $$
  with s as (
    select r.*, date_trunc('minute', (p_now at time zone r.timezone))::time as t0
    from reminder_settings r
  ), slot as (
    -- round local time down to the 15-minute slot
    select s.*, make_time(extract(hour from t0)::int, (extract(minute from t0)::int / 15) * 15, 0) as t
    from s
  ), kinds as (
    select user_id, 'breakfast' as kind from slot where meals_on and breakfast is not null
      and make_time(extract(hour from breakfast)::int, (extract(minute from breakfast)::int / 15) * 15, 0) = t
    union all
    select user_id, 'lunch' from slot where meals_on and lunch is not null
      and make_time(extract(hour from lunch)::int, (extract(minute from lunch)::int / 15) * 15, 0) = t
    union all
    select user_id, 'dinner' from slot where meals_on and dinner is not null
      and make_time(extract(hour from dinner)::int, (extract(minute from dinner)::int / 15) * 15, 0) = t
    union all
    select user_id, 'water' from slot where water_on
      and extract(minute from t) = 0
      and t >= water_start and t <= water_end
      and ((extract(hour from t)::int - extract(hour from water_start)::int) % water_every_hours) = 0
  )
  select p.id, p.endpoint, p.p256dh, p.auth, k.kind
  from kinds k join push_subscriptions p on p.user_id = k.user_id
$$;

revoke all on function public.app_secrets(), public.set_vapid_keys(text, text), public.due_reminders(timestamptz)
  from public, anon, authenticated;
grant execute on function public.app_secrets(), public.set_vapid_keys(text, text), public.due_reminders(timestamptz)
  to service_role;
