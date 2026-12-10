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

## Setup (step by step)

### 1. Supabase
1. Create a free project at https://supabase.com.
2. Open **SQL Editor → New query**, paste `supabase/migrations/001_init.sql`, click **Run**.
3. **Authentication → URL Configuration**: set Site URL to your GitHub Pages address (e.g. `https://alnaud.github.io/nutrikeya/`).
4. **Project Settings → API**: copy the Project URL and the `anon` public key into `web/config.js`.

### 2. Gemini key (free)
1. Get a key at https://aistudio.google.com/apikey.
2. Install the Supabase CLI (https://supabase.com/docs/guides/cli), then from this folder:
   ```bash
   supabase login
   supabase link --project-ref YOUR-PROJECT-REF
   supabase secrets set GEMINI_API_KEY=your-key-here
   supabase functions deploy recommend
   ```

### 3. GitHub Pages
1. Repo **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. Push to `main`. The site deploys automatically from `web/`.

### Run locally
Open a terminal in `web/` and run `python -m http.server 8000`, then visit http://localhost:8000.

## Roadmap
- [x] Stage 1: profiles, "my foods + my situation" advice, history
- [ ] Nutritionist review of all condition rules
- [ ] Stage 2: Kinyarwanda and French, more conditions, food photos
- [ ] Stage 3: test with 20–50 real users
- [ ] Stage 4: paid weekly meal plans (MoMo), partnerships with clinics, gyms, schools
