-- Run the reminder sender every 15 minutes.
-- Replace asrmtwplxpzcgsucphlx with your project's ref if you set this up by hand.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule('nutrikeya-reminders') where exists (select 1 from cron.job where jobname = 'nutrikeya-reminders');
select cron.schedule(
  'nutrikeya-reminders',
  '*/15 * * * *',
  $$
  select net.http_post(
    url := 'https://asrmtwplxpzcgsucphlx.supabase.co/functions/v1/send-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select cron_secret from private.app_secrets where id = 1)
    ),
    body := '{}'::jsonb
  );
  $$
);
