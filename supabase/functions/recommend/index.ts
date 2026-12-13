// NutriKeya "recommend" edge function
// Takes the foods a user has + their situation, reads their health profile,
// and asks Gemini for advice that follows NutriKeya's food rules.
// The Gemini API key lives here as a secret, never in the website.

import { createClient } from "npm:@supabase/supabase-js@2";
import { RULES } from "./rules.ts";

const GEMINI_KEY = Deno.env.get("GEMINI_API_KEY")!;
const GEMINI_MODEL = Deno.env.get("GEMINI_MODEL") ?? "gemini-2.5-flash";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// Danger signs: answer with "get help now" without calling the AI.
const RED_FLAGS = [
  "chest pain", "can't breathe", "cannot breathe", "fainted", "fainting", "unconscious",
  "blood in", "vomiting blood", "seizure", "confused", "suicid", "poison",
];

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);
  if (!GEMINI_KEY) return json({ error: "NutriKeya's AI is not set up yet. Please try again later." }, 503);

  // 1. Who is asking?
  const authHeader = req.headers.get("Authorization") ?? "";
  const admin = createClient(SUPABASE_URL, SERVICE_KEY);
  const { data: userData, error: userErr } = await admin.auth.getUser(
    authHeader.replace("Bearer ", ""),
  );
  if (userErr || !userData?.user) return json({ error: "Please sign in" }, 401);
  const user = userData.user;

  // 2. Read input
  let body: { foods?: string; situation?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Bad request" }, 400);
  }
  const foods = (body.foods ?? "").trim().slice(0, 500);
  const situation = (body.situation ?? "").trim().slice(0, 500);
  if (!foods) return json({ error: "Tell us which foods you have" }, 400);

  // 3. Safety check before AI
  const text = `${foods} ${situation}`.toLowerCase();
  if (RED_FLAGS.some((w) => text.includes(w))) {
    return json({
      urgent: true,
      summary:
        "What you describe may be a medical emergency. Please get medical help now: call 912 (Rwanda emergency) or go to the nearest health centre.",
      meal: null,
      why: [],
      avoid: [],
      tips: [],
    });
  }

  // 4. Health profile
  const { data: profile } = await admin
    .from("profiles")
    .select("age, sex, country, conditions, allergies, goals")
    .eq("id", user.id)
    .maybeSingle();

  // 5. Build prompt
  const prompt = `${RULES}

USER PROFILE (may be incomplete):
${JSON.stringify(profile ?? {}, null, 2)}

FOODS THE USER HAS: ${foods}
SITUATION / HOW THEY FEEL / WHAT'S NEXT: ${situation || "not given"}

Answer ONLY with JSON in exactly this shape:
{
  "summary": "one or two friendly sentences",
  "meal": { "name": "short meal name", "ingredients": ["from the user's foods"], "portion": "simple portion guide (e.g. 'half your plate greens')", "when": "when to eat it" },
  "why": ["short reasons tied to their situation and health"],
  "avoid": ["foods from their list to skip or limit right now, with a short reason"],
  "tips": ["short practical tips, e.g. cooking method"],
  "see_health_worker": false
}`;

  // 6. Call Gemini
  const aiRes = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_KEY}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.4, responseMimeType: "application/json" },
      }),
    },
  );
  if (!aiRes.ok) {
    console.error("Gemini error", aiRes.status, await aiRes.text());
    return json({ error: "Our food advisor is busy. Please try again in a minute." }, 502);
  }
  const ai = await aiRes.json();
  const raw = ai?.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}";
  let advice;
  try {
    advice = JSON.parse(raw);
  } catch {
    return json({ error: "Could not read the advice. Please try again." }, 502);
  }

  // 7. Save history (ignore errors)
  await admin.from("recommendations").insert({
    user_id: user.id,
    foods,
    situation,
    response: advice,
  });

  return json(advice);
});
