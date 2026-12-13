// NutriKeya web app (plain JavaScript, no build step)
const { SUPABASE_URL, SUPABASE_ANON_KEY } = window.NUTRIKEYA_CONFIG;
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const $ = (sel) => document.querySelector(sel);
const views = ["home", "auth", "reset", "profile", "ask", "history"];
let session = null;
let signUpMode = false;
let recovering = false;

// ---------- helpers ----------
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function msg(el, text, isErr = false) {
  el.textContent = text;
  el.classList.toggle("err", isErr);
}
function show(name) {
  if (["ask", "profile", "history", "reset"].includes(name) && !session) name = "auth";
  views.forEach((v) => ($(`#view-${v}`).hidden = v !== name));
  if (name === "profile") { loadProfile(); loadReminders(); }
  if (name === "history") loadHistory();
  window.scrollTo(0, 0);
}
document.addEventListener("click", (e) => {
  const go = e.target.closest("[data-go]");
  if (go) { e.preventDefault(); show(go.dataset.go); }
});

function renderNav() {
  const inApp = !!session;
  document.querySelectorAll("#nav [data-go='ask'], #nav [data-go='history'], #nav [data-go='profile'], #signout")
    .forEach((b) => (b.hidden = !inApp));
  $("#signin-btn").hidden = inApp;
}

// ---------- auth ----------
$("#auth-toggle").addEventListener("click", () => {
  signUpMode = !signUpMode;
  $("#auth-title").textContent = signUpMode ? "Create your account" : "Sign in";
  $("#auth-submit").textContent = signUpMode ? "Create account" : "Sign in";
  $("#auth-toggle").textContent = signUpMode ? "Already have an account? Sign in" : "New here? Create an account";
});

$("#auth-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  const email = f.get("email"), password = f.get("password");
  const out = $("#auth-msg");
  msg(out, "Please wait…");
  const { error } = signUpMode
    ? await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.href.split("#")[0] } })
    : await sb.auth.signInWithPassword({ email, password });
  if (error) return msg(out, error.message, true);
  if (signUpMode) msg(out, "Check your email to confirm your account, then sign in.");
});

// Sign in with Google (Google must be turned on in Supabase: Authentication -> Sign In / Providers)
$("#google-btn").addEventListener("click", async () => {
  const { error } = await sb.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: location.href.split("#")[0] },
  });
  if (error) msg($("#auth-msg"), error.message, true);
});

// Forgot password: email a reset link that brings the user back here
$("#forgot-btn").addEventListener("click", async () => {
  const email = $("#auth-form").elements.email.value.trim();
  const out = $("#auth-msg");
  if (!email) return msg(out, "Type your email above first, then tap \"Forgot your password?\" again.", true);
  msg(out, "Please wait…");
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.href.split("#")[0] });
  if (error) return msg(out, error.message, true);
  msg(out, "If an account exists for this email, we've sent a link to reset your password. Check your inbox and spam folder.");
});

$("#reset-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  const out = $("#reset-msg");
  if (f.get("password") !== f.get("password2")) return msg(out, "The two passwords are different.", true);
  const { error } = await sb.auth.updateUser({ password: f.get("password") });
  if (error) return msg(out, error.message, true);
  msg(out, "Password changed. You're signed in.");
  recovering = false;
  setTimeout(() => show("ask"), 800);
});

$("#signout").addEventListener("click", async () => {
  // stop reminders on this device when signing out
  try {
    const reg = swReg || (pushSupported && (await navigator.serviceWorker.ready));
    const sub = reg && (await reg.pushManager.getSubscription());
    if (sub) {
      await sb.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
      await sub.unsubscribe();
    }
  } catch {}
  await sb.auth.signOut();
});

sb.auth.onAuthStateChange(async (event, s) => {
  const wasSignedIn = !!session;
  session = s;
  renderNav();
  if (event === "PASSWORD_RECOVERY") { recovering = true; return show("reset"); }
  if (s && !wasSignedIn && !recovering) {
    const { data } = await sb.from("profiles").select("id").eq("id", s.user.id).maybeSingle();
    show(data ? "ask" : "profile");
  }
  if (!s) show("home");
});

// ---------- profile ----------
async function loadProfile() {
  const form = $("#profile-form");
  const { data } = await sb.from("profiles").select("*").eq("id", session.user.id).maybeSingle();
  if (!data) return;
  ["full_name", "age", "sex", "country", "allergies", "goals"].forEach((k) => {
    if (data[k] != null) form.elements[k].value = data[k];
  });
  const conds = data.conditions || [];
  form.querySelectorAll("[name=conditions]").forEach((c) => (c.checked = conds.includes(c.value)));
  form.elements.weight_goal.value = conds.find((c) => c === "lose_weight" || c === "gain_weight") || "";
  form.elements.consent_health_data.checked = !!data.consent_health_data;
}

$("#profile-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.target;
  const f = new FormData(form);
  const row = {
    id: session.user.id,
    full_name: f.get("full_name") || null,
    age: f.get("age") ? Number(f.get("age")) : null,
    sex: f.get("sex") || null,
    country: f.get("country") || "Rwanda",
    conditions: [...f.getAll("conditions"), f.get("weight_goal")].filter(Boolean),
    allergies: f.get("allergies") || null,
    goals: f.get("goals") || null,
    consent_health_data: form.elements.consent_health_data.checked,
    updated_at: new Date().toISOString(),
  };
  const { error } = await sb.from("profiles").upsert(row);
  if (error) return msg($("#profile-msg"), error.message, true);
  msg($("#profile-msg"), "Saved!");
  setTimeout(() => show("ask"), 600);
});

$("#delete-profile").addEventListener("click", async () => {
  await sb.from("recommendations").delete().eq("user_id", session.user.id);
  const { error } = await sb.from("profiles").delete().eq("id", session.user.id);
  msg($("#profile-msg"), error ? error.message : "Your health data was deleted.", !!error);
  $("#profile-form").reset();
});

// ---------- reminders (web push) ----------
const pushSupported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
let swReg = null;
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").then((r) => (swReg = r)).catch(() => {});
}

function b64ToBytes(b64) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

async function pushState() {
  if (!pushSupported) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  const reg = swReg || (await navigator.serviceWorker.ready);
  const sub = await reg.pushManager.getSubscription();
  return sub ? "on" : "off";
}

async function showPushStatus() {
  const st = await pushState();
  const out = $("#push-status");
  if (st === "unsupported") msg(out, "This browser can't show notifications. On iPhone, add NutriKeya to your Home Screen first.", true);
  else if (st === "denied") msg(out, "Notifications are blocked for NutriKeya. Allow them in your browser settings to get reminders.", true);
  else if (st === "on") msg(out, "Notifications are on for this device.");
  else msg(out, "");
}

// Ask permission and register this device for reminders
async function enablePush() {
  if (!pushSupported) throw new Error("This browser can't show notifications. On iPhone, add NutriKeya to your Home Screen first.");
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error("Please allow notifications so NutriKeya can remind you.");
  const { data: key, error } = await sb.rpc("vapid_public_key");
  if (error || !key) throw new Error("Reminders are not ready yet. Please try again in a few minutes.");
  const reg = swReg || (await navigator.serviceWorker.ready);
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
  const j = sub.toJSON();
  const { error: saveErr } = await sb.rpc("save_push_subscription", {
    p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth,
  });
  if (saveErr) throw saveErr;
}

async function loadReminders() {
  const form = $("#reminders-form");
  const { data } = await sb.from("reminder_settings").select("*").eq("user_id", session.user.id).maybeSingle();
  if (data) {
    form.elements.meals_on.checked = data.meals_on;
    form.elements.water_on.checked = data.water_on;
    ["breakfast", "lunch", "dinner", "water_start", "water_end"].forEach((k) => {
      if (data[k]) form.elements[k].value = data[k].slice(0, 5);
    });
    form.elements.water_every_hours.value = String(data.water_every_hours);
  }
  showPushStatus();
}

$("#reminders-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.target;
  const out = $("#reminders-msg");
  const wantsAny = form.elements.meals_on.checked || form.elements.water_on.checked;
  msg(out, "Saving…");
  try {
    if (wantsAny) await enablePush();
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Africa/Kigali";
    const { error } = await sb.from("reminder_settings").upsert({
      user_id: session.user.id,
      meals_on: form.elements.meals_on.checked,
      breakfast: form.elements.breakfast.value || null,
      lunch: form.elements.lunch.value || null,
      dinner: form.elements.dinner.value || null,
      water_on: form.elements.water_on.checked,
      water_every_hours: Number(form.elements.water_every_hours.value),
      water_start: form.elements.water_start.value || "08:00",
      water_end: form.elements.water_end.value || "20:00",
      timezone: tz,
      updated_at: new Date().toISOString(),
    });
    if (error) throw error;
    msg(out, wantsAny ? "Saved! Your reminders are on." : "Saved. Reminders are off.");
    showPushStatus();
  } catch (err) {
    msg(out, err.message || "Could not save reminders.", true);
  }
});

// ---------- ask ----------
const FOOD_CHIPS = ["beans", "cassava", "sweet potato", "Irish potato", "rice", "cooking banana", "maize flour", "sorghum flour", "isombe", "dodo (amaranth)", "cabbage", "tomatoes", "eggs", "milk", "isambaza", "groundnuts", "bananas", "avocado", "pineapple", "noodles"];
const SITUATION_CHIPS = ["going to sleep soon", "football match tomorrow", "just finished training", "studying late", "feeling tired and weak", "I have a fever", "diarrhoea", "no appetite", "breakfast before work"];

function makeChips(container, items, field) {
  items.forEach((t) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "chip"; b.textContent = t;
    b.onclick = () => {
      const el = $("#ask-form").elements[field];
      el.value = el.value ? `${el.value.replace(/,\s*$/, "")}, ${t}` : t;
    };
    container.appendChild(b);
  });
}
makeChips($("#food-chips"), FOOD_CHIPS, "foods");
makeChips($("#situation-chips"), SITUATION_CHIPS, "situation");

function renderAdvice(a) {
  if (a.urgent) return `<div class="alert"><b>${esc(a.summary)}</b></div>`;
  const list = (title, items) =>
    items && items.length ? `<p class="label">${title}</p><ul>${items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>` : "";
  const m = a.meal || {};
  return `
    <div class="card result">
      <p>${esc(a.summary)}</p>
      ${m.name ? `<div class="meal">
        <h3>${esc(m.name)}</h3>
        ${m.ingredients ? `<p>${m.ingredients.map(esc).join(" · ")}</p>` : ""}
        ${m.portion ? `<p><b>How much:</b> ${esc(m.portion)}</p>` : ""}
        ${m.when ? `<p><b>When:</b> ${esc(m.when)}</p>` : ""}
      </div>` : ""}
      ${list("Why this works", a.why)}
      ${list("Skip or limit for now", a.avoid)}
      ${list("Tips", a.tips)}
      ${a.see_health_worker ? `<div class="alert">Please also talk to a doctor or health worker about this.</div>` : ""}
      <p class="note">General food guidance, not medical advice.</p>
    </div>`;
}

$("#ask-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  const btn = $("#ask-btn");
  btn.disabled = true; btn.textContent = "Thinking…";
  $("#result").innerHTML = "";
  try {
    const { data, error } = await sb.functions.invoke("recommend", {
      body: { foods: f.get("foods"), situation: f.get("situation") },
    });
    if (error) throw error;
    if (data?.error) throw new Error(data.error);
    $("#result").innerHTML = renderAdvice(data);
  } catch (err) {
    $("#result").innerHTML = `<div class="alert">${esc(err.message || "Something went wrong. Please try again.")}</div>`;
  } finally {
    btn.disabled = false; btn.textContent = "Get my meal";
  }
});

// ---------- history ----------
async function loadHistory() {
  const box = $("#history-list");
  box.innerHTML = "<p class='muted'>Loading…</p>";
  const { data, error } = await sb.from("recommendations")
    .select("foods, situation, response, created_at")
    .order("created_at", { ascending: false }).limit(30);
  if (error) return (box.innerHTML = `<p class="msg err">${esc(error.message)}</p>`);
  if (!data.length) return (box.innerHTML = "<p class='muted'>No meals yet. Ask for your first one!</p>");
  box.innerHTML = data.map((r) => `
    <div class="hist-item">
      <small>${new Date(r.created_at).toLocaleString()}</small>
      <p><b>${esc(r.response?.meal?.name || "Advice")}</b></p>
      <p class="muted">Foods: ${esc(r.foods)}${r.situation ? " · " + esc(r.situation) : ""}</p>
      <p>${esc(r.response?.summary)}</p>
    </div>`).join("");
}

// ---------- start ----------
(async () => {
  const { data } = await sb.auth.getSession();
  session = data.session;
  renderNav();
  show(session ? "ask" : "home");
})();
