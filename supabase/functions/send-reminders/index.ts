// NutriKeya reminder sender. Called every 15 minutes by pg_cron (see migrations/003_schedule.sql).
// It checks the shared secret, finds devices whose meal or water reminder is due, and sends a web push.
// The first time it runs it creates the push (VAPID) keys and stores them privately in the database.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CONTACT = Deno.env.get("PUSH_CONTACT") ?? "mailto:mugishaarnold12@gmail.com";

const MESSAGES: Record<string, { title: string; body: string }> = {
  breakfast: { title: "Breakfast time 🍳", body: "Start the day well. Ask NutriKeya what to make with the food you have." },
  lunch: { title: "Lunch time 🍲", body: "Ask NutriKeya for a good lunch from what's in your kitchen." },
  dinner: { title: "Dinner time 🥘", body: "Plan a light, healthy dinner with NutriKeya." },
  water: { title: "Drink some water 💧", body: "Nywa amazi. A glass of water now keeps your energy up." },
};

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  const admin = createClient(SUPABASE_URL, SERVICE_KEY);
  const { data: rows, error } = await admin.rpc("app_secrets");
  if (error || !rows?.length) return json({ error: "Setup missing" }, 500);
  let { cron_secret, vapid_public, vapid_private } = rows[0];

  if (req.headers.get("x-cron-secret") !== cron_secret) return json({ error: "Forbidden" }, 403);

  // First run: create the push keys once
  if (!vapid_public || !vapid_private) {
    const keys = webpush.generateVAPIDKeys();
    await admin.rpc("set_vapid_keys", { p_public: keys.publicKey, p_private: keys.privateKey });
    const again = await admin.rpc("app_secrets");
    ({ vapid_public, vapid_private } = again.data[0]);
  }
  webpush.setVapidDetails(CONTACT, vapid_public, vapid_private);

  const { data: due, error: dueErr } = await admin.rpc("due_reminders");
  if (dueErr) return json({ error: dueErr.message }, 500);

  let sent = 0, removed = 0, failed = 0;
  for (const d of due ?? []) {
    const msg = MESSAGES[d.kind];
    if (!msg) continue;
    try {
      await webpush.sendNotification(
        { endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } },
        JSON.stringify({ ...msg, kind: d.kind }),
        { TTL: 60 * 30 },
      );
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) {
        // the browser unsubscribed or the subscription expired
        await admin.from("push_subscriptions").delete().eq("id", d.subscription_id);
        removed++;
      } else failed++;
    }
  }
  return json({ due: due?.length ?? 0, sent, removed, failed });
});
