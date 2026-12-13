# NutriKeya

Eat well with the food you already have. NutriKeya takes the foods in your kitchen, your situation (going to sleep, a match tomorrow, feeling weak) and your health profile (diabetes, high blood pressure, pregnancy…) and suggests a simple meal, with reasons. Built in Kigali, Rwanda, for Africa.

> General food guidance only. Not medical advice. Health-condition rules must be reviewed by a qualified nutritionist before public launch.

## How it's built

| Part | Where | What it does |
|---|---|---|
| Website | `web/` | Plain HTML/CSS/JS, hosted free on GitHub Pages |
| Database + login | Supabase | Accounts, health profiles, advice history (Row Level Security on) |
| AI brain | `supabase/functions/recommend` | Edge function that calls Google Gemini with NutriKeya's food rules |
| Food rules | `supabase/functions/recommend/rules.ts` | The rules the AI must follow |
| Research | `knowledge/nutrikeya-knowledge.md` | Food facts and sources behind the rules |

The Gemini key stays secret inside Supabase. The website only holds the public Supabase "anon" key.

## Setup

The Supabase project **NutriKeya** (ref `asrmtwplxpzcgsucphlx`) is already set up: tables, security rules, both edge functions (`recommend`, `send-reminders`) and the 15-minute reminder schedule. The migrations in `supabase/migrations/` record exactly what was run.

Three things are left to do by hand in the Supabase dashboard:

### 1. Gemini key (free)
1. Get a key at https://aistudio.google.com/apikey.
2. Supabase → **Edge Functions → Secrets** → add `GEMINI_API_KEY` with your key. Never put it in the website code.

### 2. Sign-in links and password reset
**Authentication → URL Configuration**
- Site URL: `https://alnaud.github.io/Nutrikeya-/`
- Redirect URLs: add `https://alnaud.github.io/Nutrikeya-/**`

Without this, confirmation and "forgot password" emails send people to `localhost`.

### 3. Sign in with Google
1. Google Cloud Console (https://console.cloud.google.com) → **APIs & Services → Credentials → Create credentials → OAuth client ID → Web application**.
2. Authorised JavaScript origins: `https://alnaud.github.io`
3. Authorised redirect URIs: `https://asrmtwplxpzcgsucphlx.supabase.co/auth/v1/callback`
4. Copy the Client ID and Client Secret into Supabase → **Authentication → Sign In / Providers → Google**, turn it on and save.
5. On the OAuth consent screen, set the app name to NutriKeya so people see "NutriKeya" when they sign in.

### 4. Email look (optional but nicer)
**Authentication → Emails → Templates**
- "Confirm signup": paste `supabase/email-templates/confirm-signup.html`, subject "Welcome to NutriKeya: confirm your email"
- "Reset password": paste `supabase/email-templates/reset-password.html`, subject "Reset your NutriKeya password"

Supabase's built-in email sender only allows a few emails an hour. Before real users arrive, connect a free sender such as Resend under **Authentication → Emails → SMTP Settings**.

### How reminders work
- Users turn on meal and/or water reminders in **Profile → Reminders**. The browser asks permission and the device is saved in `push_subscriptions`.
- Every 15 minutes, `pg_cron` calls the `send-reminders` function with a private secret. The function sends web push notifications to whoever is due.
- The push keys were created automatically and are stored in the private `private.app_secrets` table, which the website can't read.
- iPhone: notifications only work after "Add to Home Screen" (iOS 16.4 or newer).

### Run locally
Open a terminal in `web/` and run `python -m http.server 8000`, then visit http://localhost:8000.

## Roadmap
- [x] Stage 1: profiles, "my foods + my situation" advice, history
- [x] Meal and water reminders, password reset
- [ ] Nutritionist review of all condition rules
- [ ] Stage 2: Kinyarwanda and French, more conditions, food photos
- [ ] Stage 3: test with 20–50 real users
- [ ] Stage 4: paid weekly meal plans (MoMo), partnerships with clinics, gyms, schools
