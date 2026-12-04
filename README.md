# Angalia — Cosmetic Ingredient Allergy Checker

Angalia reads a cosmetic ingredient list and checks it against EU Regulation (EC) No 1223/2009
and the person's skin profile. Status and open work are in [projectplan.md](projectplan.md).

- `apps/web` — Next.js 15 app (Vercel): check page, sign-in, profile, on-device photo reading
- `apps/api` — Fastify API (Render): analysis, ingredient search, barcode lookup
- `packages/shared` — Zod schemas and the scoring contract shared by both

## How it fits together

```mermaid
flowchart LR
  B[Browser] -->|pages, OCR engine| V[Vercel: apps/web]
  B -->|sign-in, profile with RLS| S[(Supabase: auth + Postgres)]
  B -->|Bearer token: analyze, search, barcode| A[Render: apps/api]
  A -->|verifies token with public keys| S
  A -->|reference data, read only| S
  A -->|barcode| O[Open Beauty Facts]
```

Photographs are read on the device first, and only the text is sent to the API. If that fails,
the person can choose to send the photo through the API to OCR.space (`OCR_SPACE_API_KEY`,
optional, see section 3). The API stores nothing about a request.

"Find my skin type" combines eight questions with an optional camera check. The check runs only in
the browser with MediaPipe's face landmarker (runtime and model served from `/mediapipe`, copied or
fetched by `apps/web/scripts/copy-mediapipe-assets.mjs`). It estimates forehead, nose and cheek
shine and cheek redness with unvalidated thresholds, and `apps/web/lib/skin-analysis.ts` weighs it
against the answers: the answers lead, and the photo can confirm them, settle a close call, or be
shown as a disagreement. The photo is never sent anywhere, redness is only offered as a reaction
the person may add, and nothing is stored until they accept a result. It cannot tell dry from
normal skin and cannot detect allergies.

## Data and attribution

- Regulation (EC) No 1223/2009 and Commission Regulation (EU) 2023/1545, reused under the
  EUR-Lex terms.
- EU Glossary of Common Ingredient Names (Decision 96/335/EC) and the European Commission's
  CosIng database (Ingredients/Fragrance Inventory) for names and synonyms, identity only.
- Contains information from Open Beauty Facts, made available under the Open Database
  License (ODbL) 1.0, used for barcode lookup and the coverage measurements.
- OCR by tesseract.js with English language data from `@tesseract.js-data/eng`, served by
  Angalia itself.

No `LICENSE` file has been chosen yet.

## Setup

The checklist below is how to stand the project up from nothing. The commands are verified by
CI (`pnpm verify`: format, lint, typecheck, test, build). Dataset provenance and measurements
are archived in [docs/history/projectplan-2026-09.md](docs/history/projectplan-2026-09.md).

## Manual setup checklist

### 1. Local install

#### 1a. Prerequisites

On Windows, follow [CONTRIBUTING.md](CONTRIBUTING.md) instead — it is the same sequence in
PowerShell, with the WSL and credential notes this section leaves out.

| Tool    | Version                             | Notes                                                                                                  |
| ------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Node.js | 22.23.2 (pinned in `.nvmrc`)        | CI and the API Dockerfile both use Node 22. Don't develop on a newer major without also bumping those. |
| pnpm    | 9.12.0 (pinned in `packageManager`) | Anything else risks a lockfile diff.                                                                   |

```bash
# If you use nvm / nvm-windows:
nvm install 22.23.2
nvm use 22.23.2

# Get pnpm at the exact pinned version (corepack ships with Node):
corepack enable
corepack prepare pnpm@9.12.0 --activate

node --version    # expect v22.23.2
pnpm --version    # expect 9.12.0
```

If `corepack` is unavailable, `npm install -g pnpm@9.12.0` works too.

#### 1b. Install dependencies

```bash
cd allergy-checker
pnpm install
```

That single command installs all three workspaces (`apps/api`, `apps/web`,
`packages/shared`) — there is no need to install per-package. It also runs the `prepare`
script, which sets up the pre-commit hook already defined in `.husky/`. Do **not** run
`husky init`; it would overwrite the existing hook.

#### 1c. If the install 403s or hangs on a corporate network

This is the failure mode to expect on a managed laptop. If your global npm config points
at an internal mirror, some packages may not be mirrored and you'll get
`ERR_PNPM_FETCH_403` (this happened here on `next@15.0.0`). Check what registry you're
actually resolving against:

```bash
pnpm config get registry
cat ~/.npmrc        # Windows: type %USERPROFILE%\.npmrc
```

If it is not `https://registry.npmjs.org/`, install against public npm explicitly:

```bash
pnpm install --registry=https://registry.npmjs.org/
```

If public npm is itself blocked by your proxy, you'll need either registry credentials
(`pnpm login`) or an off-network machine to produce the lockfile. The repo deliberately
does **not** pin a registry in `.npmrc`, so it inherits whatever your environment provides.

#### 1d. The lockfile

`pnpm-lock.yaml` is committed. CI runs `pnpm install --frozen-lockfile` and
`apps/api/Dockerfile` copies it, so install with `--frozen-lockfile` locally too and treat
any lockfile change as a deliberate reviewable edit rather than install noise.

#### 1e. Verify the install locally

Run the same sequence CI runs. All five must pass before you push (`pnpm verify` runs them
in one go):

```bash
pnpm format:check
pnpm turbo run lint
pnpm turbo run typecheck
pnpm turbo run test
pnpm turbo run build
```

`pnpm format:check` failing is normal on a fresh checkout if your editor reformats — run
`pnpm format` once and commit the result.

Note on build order: `packages/shared` compiles to `dist/` and both apps consume it from
there, not as raw TypeScript. Turborepo's `^build` dependency handles the ordering
automatically, which is why the commands above go through `turbo` rather than calling
`tsc`/`next` directly.

Useful per-package commands once the install is clean:

```bash
pnpm --filter @allergy-checker/api dev      # Fastify on :3001
pnpm --filter @allergy-checker/web dev      # Next.js on :3000
pnpm --filter @allergy-checker/shared build # compile shared types only
```

### 2. Supabase

1. Create a project at supabase.com.
2. Copy `.env.example` to `.env` at the repo root, then fill it in.
   - `SUPABASE_URL` is read by the API, which uses it to check sign-in tokens. Nothing reads
     `SUPABASE_SERVICE_ROLE_KEY`, so do not set it anywhere.
   - `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` are the browser-visible
     pair. Next.js only inlines `NEXT_PUBLIC_*` into the client bundle, so the un-prefixed
     names are invisible to browser code. Never give the service role key a
     `NEXT_PUBLIC_` prefix — that publishes an RLS-bypassing credential to every visitor.
     Next itself looks for an env file in `apps/web` only, so `apps/web/next.config.mjs` also
     reads the `NEXT_PUBLIC_` names from this root file. Nothing else in it reaches the web
     app, and `turbo.json` counts the file as an input to the web build, so `pnpm build` is
     not answered from a build made before you edited it. Restart `pnpm dev` after editing
     them: until the web app has both, the sign-in and sign-up pages say sign-in is not set
     up, and still accept what is typed.
3. Copy the Postgres connection string into `DATABASE_URL`.
4. **Do this before writing a single table:** in the Supabase SQL editor, confirm Row Level
   Security is enabled by default on new tables in your project settings. Every table created
   from Phase 1 onward must have RLS policies — this is a non-negotiable from the original
   stack requirements, not optional hardening.

### 2a. Accounts and sign-in

The web app signs people in with Supabase Auth, by email and password or with Google. The
tool (`/check`) needs a signed-in visitor; the landing page, About and Privacy do not. The
API refuses any request without a valid token except `/health`, and a route added later is
closed until it is marked public. Set this up once per Supabase project:

1. **Authentication > URL Configuration.** Set **Site URL** to the production domain. Under
   **Redirect URLs** add `https://<production-domain>/**`, for previews
   `https://*-<team>.vercel.app/**`, and `http://localhost:3000/**` while developing. Without
   the entry, Google and emailed links land on the Site URL instead of `/auth/callback`.
2. **Authentication > Providers > Google.** In Google Cloud Console create an OAuth client ID
   of type _Web application_. Add the production domain and `http://localhost:3000` as
   authorised JavaScript origins, and the callback URL shown on Supabase's Google page as the
   authorised redirect URI. Paste the client ID and secret into Supabase and enable the
   provider. Only the `openid`, email and profile scopes are needed.
3. **Email.** Supabase's built-in mailer delivers only to addresses on your Supabase
   organisation's team, at two messages an hour. People who sign up with a password need a
   custom SMTP provider (Authentication > Emails > SMTP Settings). Until one is set, Google
   sign-in works for everyone. Switching "Confirm email" off instead lets anyone create an
   account under an address they do not own.
4. **Email templates** (Authentication > Email Templates). Point each link at this site, so
   it works when opened on another device or in a mail app's own browser. The defaults work
   only in the browser that asked.
   - **Confirm signup:** `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email`
   - **Reset password:** `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery`

   A reset link always ends at `/reset-password`, whatever else the address says. A link that
   has run out sends the person to `/forgot-password` to ask for another.

5. **API.** On Render set `SUPABASE_URL` to the project URL. If Project Settings > JWT Keys
   still shows the legacy secret, also set `SUPABASE_JWT_SECRET`, or migrate the project to
   signing keys, which needs no secret. In production the API will not start without
   `SUPABASE_URL`; `AUTH_REQUIRED=false` switches enforcement off, and is logged at boot.
6. **Keep the project awake.** A Supabase Free project is paused after a week without
   activity, and its address stops resolving. Sign-in lives in the same project, so a paused
   project locks everyone out of the tool, not just the reference data. Restore it from the
   dashboard (Restore project), then either move to a paid plan or send a request to it at
   least every few days. `.github/workflows/keep-awake.yml` does that every ten minutes, and
   also wakes the Render API, which sleeps after 15 idle minutes. Add repository secrets
   `SUPABASE_URL` and `SUPABASE_ANON_KEY` (Settings > Secrets and variables > Actions; the
   publishable key is enough) or the Supabase half only logs a warning.
7. **Create the profile table.** Run `apps/api/drizzle/manual/0002_user_profiles.sql` once in
   the Supabase SQL editor. It creates `public.user_profiles` (one row per user, row-level
   security so a person can only touch their own, `updated_at` set by the database) and is safe
   to run again. Without it the check page still works; the "Save to my account" button
   reports that the account could not be reached. A row exists only after the person chooses to
   save, and it is deleted with the account. After running it, confirm in Table Editor that RLS
   shows as enabled.
8. **Allow account deletion.** Run `apps/api/drizzle/manual/0003_delete_account.sql` once in
   the SQL editor. It adds `public.delete_my_account()`, which a signed-in person calls to delete
   only their own account (and, by cascade, their profile). Without it the "Delete my account"
   button reports that deletion is not available yet and deletes nothing.

### 3. Model providers (none) and the online reader

No AI model is used. Photographs are read on the device. Upstash Redis was dropped because
there is no background work.

Optional: set `OCR_SPACE_API_KEY` on Render (a free key from ocr.space) to enable the "online
reader", offered only after the on-device reader fails and only if the person presses "Send this
photo". It is rate limited to 5 a minute per caller and 400 a day in total, under the free plan's
500 a day. Without the key the route answers 503 and the button reports it is not available.

### 4. Sentry

1. Create a project (Node platform for the API; a separate Next.js project for the web
   app — `apps/web` is already wired to `@sentry/nextjs`, expecting org `wanjiku-wakiama`
   and project `javascript-nextjs` in `next.config.mjs`).
2. API: copy the DSN into `SENTRY_DSN`. Web: copy the DSN into `NEXT_PUBLIC_SENTRY_DSN`
   (one DSN covers the client, server and edge runtimes; DSNs are not secret, so the
   `NEXT_PUBLIC_` prefix is fine). Both are no-ops when empty, so local dev without a DSN
   stays offline.
3. Optional: `SENTRY_AUTH_TOKEN` (Settings > Auth Tokens) uploads source maps on
   `next build` so production stack traces show real code instead of minified output.
   Missing it just skips the upload rather than failing the build.
4. No Sentry account? Set `ALERT_WEBHOOK_URL` on the API to a Slack or Discord incoming
   webhook instead. Each 5xx posts its route, error and request id (at most once a
   minute), and the full stack stays in the service log under that id. Browser errors are
   not covered — only Sentry on the web app catches those.

### 5. GitHub repo

```bash
git init
git add .
git commit -m "chore: phase 0 scaffold"
```

Push to a new GitHub repo. The CI workflow at `.github/workflows/ci.yml` runs automatically
on push — it format-checks, lints, typechecks, tests, and builds. It should go green on this
first commit with no real feature code yet, **provided `pnpm-lock.yaml` is in that commit**
(step 1d) — CI installs with `--frozen-lockfile` and will fail immediately without it.
If CI doesn't go green, that's a Phase 0 blocker to fix before Phase 1 starts, not something
to carry forward.

`.github/dependabot.yml` is also wired up (weekly npm, GitHub Actions, and Docker updates).
It does nothing until the repo is on GitHub.

Note: `turbo.json` is configured for caching but **not** wired to Turborepo's remote cache
service yet — that requires a `TURBO_TOKEN`/`TURBO_TEAM` and is worth skipping until CI run
times actually become a problem. Don't spend Phase 0 time on it now.

### 6. Vercel (web deployment)

1. Import the GitHub repo into Vercel.
2. Set the root directory to `apps/web`. `apps/web/vercel.json` carries the install and
   build commands — the build runs `pnpm turbo run build --filter=@allergy-checker/web` from
   the repo root, because `@allergy-checker/shared` must be compiled to `dist/` before
   `next build` can resolve it — and `engines` in `apps/web/package.json` selects Node 22.
3. Add `NEXT_PUBLIC_API_URL` (the Render URL) for Production and Preview. A production build
   refuses to run without it. Add `NEXT_PUBLIC_SUPABASE_URL` and
   `NEXT_PUBLIC_SUPABASE_ANON_KEY` (the project URL and its public key) the same way: nobody
   can sign in without them, and a production build refuses to run without them too. Because
   Next.js inlines `NEXT_PUBLIC_*` at build time, changing any of these later requires a
   **redeploy**, not just an env var edit. Do **not** add `SUPABASE_SERVICE_ROLE_KEY`
   here — it does not belong in a browser bundle.
4. Deploy, then add the production domain to the API's `CORS_ORIGIN`.

### 7. Render (API deployment)

`render.yaml` at the repo root describes this service, so the fastest path is a Blueprint;
the dashboard equivalents are given in case you'd rather click through it.

1. In the Render dashboard choose **New > Blueprint** and pick this repo. Render reads
   `render.yaml` and proposes one web service on the Free plan in Frankfurt.
2. If you create the service by hand instead, set **Language** to `Docker` first. If the
   form is asking for a **Start Command**, the language is still Node: a Docker service
   has no required start command, and its optional **Docker Command** should stay blank
   so the Dockerfile's `CMD` runs. Then: **Root Directory** left _blank_, **Dockerfile
   Path** `apps/api/Dockerfile`, **Docker Build Context Directory** `.`, and **Health Check
   Path** `/health`. The root directory must stay empty — the Dockerfile needs the whole
   monorepo as its build context to resolve the pnpm workspace, and Render makes nothing
   outside the root directory available at build time.
3. Set the environment variables Render prompts for (they are declared `sync: false` in
   `render.yaml` precisely so they stay out of the repo): `DATABASE_URL`, `SUPABASE_URL`,
   `CORS_ORIGIN=https://<vercel-domain>`, and optionally `SENTRY_DSN` and
   `ALERT_WEBHOOK_URL`. `CORS_ORIGIN` and `SUPABASE_URL` are not optional: in production the
   API refuses to start without them, rather than reflect any origin or answer someone who
   has not signed in (see "Accounts and sign-in"). A Blueprint also sets `NODE_ENV`,
   `TRUST_PROXY` and `SENTRY_ENVIRONMENT` from `render.yaml`, but a service created by
   hand never reads that file: add `TRUST_PROXY=true` yourself, or the rate limiter counts
   every visitor as one caller. (`NODE_ENV=production` is already set in the Docker
   image.) Leave `PORT` unset — Render injects `10000` and the server binds it.
4. Deploy. Confirm `https://<your-service>.onrender.com/health` returns `{"status":"ok",...}`

Know what the Free plan costs you in behaviour, because none of it is a bug:

- **It spins down after 15 minutes idle and takes about a minute to wake.** The first
  request after a quiet spell will look like a hang. The server also builds the ingredient
  index at boot, which adds to that first wait.
- **0.1 CPU and 512 MB RAM.** The fuzzy matcher is CPU-bound, so expect analysis to be
  slower than it is locally.
- **Frankfurt is the closest region on offer** — Render has none in Africa, so Kenyan users
  pay a round trip to Europe.
- **No shell access and no one-off jobs.** Run `db:migrate` and the seed scripts from your
  own machine against Supabase, as section 5 of [CONTRIBUTING.md](CONTRIBUTING.md) describes.
- **750 instance-hours, bandwidth and build minutes are metered monthly.** Exceeding them
  without a payment method on file suspends the service until the month rolls over.

## Definition of done for Phase 0

- [ ] `pnpm install` runs clean locally **and `pnpm-lock.yaml` is committed**
- [ ] CI is green on a no-op commit
- [ ] Web app is live on a Vercel URL (placeholder page is fine)
- [ ] API is live on a Render URL and `/health` returns 200
- [ ] Supabase project exists, `DATABASE_URL` confirmed working
- [ ] Sentry DSN captured (SDK wiring can follow once you're testing against it)

Once every box above is checked, Phase 0 is genuinely done — not "code is written," but
"the whole path from commit to live deployment actually works." That's the bar, because
Phase 1 onward assumes this pipe already works and builds features on top of it, not
around it.

## Phase 1 — running the dataset seed (once Supabase is live)

These scripts run with `apps/api` as the working directory but read `.env` from the **repo
root** (`drizzle.config.ts` and `src/db/client.ts` both load `.env` then `../../.env`, so a
local `apps/api/.env` wins if you'd rather keep API secrets separate). If `DATABASE_URL`
isn't set you'll get an explicit error naming the variable, not a cryptic driver failure.

From `apps/api`, in order:

```bash
pnpm db:generate     # drizzle-kit reads src/db/schema.ts, generates SQL migrations
pnpm db:migrate       # applies them to your Supabase Postgres instance
```

Then apply `drizzle/manual/0001_rls_policies.sql` manually in the Supabase SQL editor —
drizzle-kit doesn't manage RLS policies, so this file is not auto-applied. It lives in
`drizzle/manual/` rather than `drizzle/` precisely so drizzle-kit's generated migrations
can't collide with it. Do this before seeding any data; RLS must be on before real rows
exist, not after.

```bash
pnpm seed:curated     # seeds the curated fragrance-allergen + preservative-sensitizer list
pnpm seed:obf /path/to/en_openbeautyfacts_org_products.csv    # imports the filtered ~1,552 rows
```

## Seeding and restoring the ingredient corpus

The API answers only from a **complete** corpus. On every load it checks that it holds at least
1,000 ingredients, the curated allergens, the skin-type rules, and a set of names found on
nearly every label (Aqua, Water, Glycerin, Sodium Laureth Sulfate, Linalool and others; see
`apps/api/src/matching/integrity.ts`). If any check fails, `/analyze` and `/ingredients`
answer **503** with a message saying the label could not be checked, instead of reporting every
ingredient as "not recognised". The server reads the database again every 30 seconds, so a
reseed takes effect without a redeploy.

Check it from anywhere, without signing in:

```bash
curl https://allergy-checker-api.onrender.com/ready
# 200 {"status":"ready","corpus":{"ingredients":24075,...}}
# 503 {"status":"not-ready","problems":["Only 10 ingredients are loaded; ..."]}
```

The keep-awake workflow calls `/ready` on its schedule and fails when it is not 200, so GitHub
emails the owner.

To seed from nothing, or restore, run from `apps/api` in WSL with Node 22. `DATABASE_URL` in the
root `.env` must be **the same Supabase project as the one in Render's environment**; seeding a
different project changes nothing the site sees.

```bash
cd apps/api
pnpm seed:curated                 # Annex III allergens and the literature-curated lists
pnpm seed:prohibited              # Annex II prohibited substances
pnpm seed:skin-types              # skin-type sensitivity rules
# Identity names: CosIng (Ingredients/Fragrance Inventory CSV) or the EU Glossary CSV.
pnpm seed:identity --glossary ../../CosIng_Ingredients.csv --dry-run
pnpm seed:identity --glossary ../../CosIng_Ingredients.csv
pnpm corpus:check                 # READY, or what is missing and which command fixes it
```

`seed:identity` detects CosIng or Glossary from the file's header, skips anything the cited
corpus already resolves, adds the label names that differ from EU INCI (Water, Eau for AQUA;
Fragrance, Perfume for PARFUM), and finishes with the same check the API runs, exiting non-zero
if the result would be refused. Every seed is safe to re-run.

The source CSVs are not committed (`/*.csv` is ignored). The CosIng export used for the current
corpus is the 2016 Ingredients/Fragrance Inventory, about 24,000 names, reused under the
European Commission's reuse policy (Decision 2011/833/EU) with attribution.
