# MwalimuMkononi

Mobile-first CBC tutoring app (React frontend + Supabase backend).

## Structure

```
frontend/            React 19 + Vite + Tailwind (the app)
  src/lib/           Auth/API architecture (see src/lib/auth/ARCHITECTURE.md)
supabase/
  migrations/        Database schema + concurrency-safe signup RPCs
  functions/         Edge Functions: signup, me, and shared middleware (see README)
  seed_demo_school.sql
scripts/             Bulk admission-number CSV importer (see README)
```

## Quick start (frontend)

```bash
cd frontend
cp .env.example .env        # fill in keys if needed
pnpm install
pnpm dev
```

## Quick start (backend / database)

The following is **already applied** to the `MM_v2` project
(`vpcdrbdgogrnavqvrnra`):

- `schools`, `admission_numbers`, `profiles` tables
- RLS + indexes
- `claim_admission_number` / `release_admission_number` / `finalize_admission_number`
  repository functions

To seed a demo school + 50 admission numbers:

```sql
-- run supabase/seed_demo_school.sql
-- signup with school_code DEMO01, admission 2024/0001 … 2024/0050
```

To deploy the Edge Functions (require `SUPABASE_SERVICE_ROLE_KEY` secret):

```bash
supabase link --project-ref vpcdrbdgogrnavqvrnra
supabase secrets set SUPABASE_SERVICE_ROLE_KEY=<key>
supabase functions deploy signup
supabase functions deploy me
```

## The one architectural idea that matters

**Subscription suspension is a single switch.**

- Backend: every protected Edge Function goes through `withAuth`
  (`supabase/functions/_shared/auth.ts`). It checks
  `schools.subscription_status` and rejects with `school_suspended` if not
  active.
- Frontend: every request goes through the API wrapper
  (`frontend/src/lib/api.ts`). When it sees `school_suspended`, it signs the
  user out and shows the "Service unavailable" screen — globally, in one place.

To cut off an entire school:

```sql
update public.schools set subscription_status = 'suspended' where school_code = 'DEMO01';
```

Every user at that school loses access on their next request. Restore access by
setting it back to `'active'`.

## Deploying the frontend on Vercel

The app is a Vite + React SPA. Vercel only hosts the **static frontend**; the
backend (database + Edge Functions) stays in Supabase.

1. **Set the Root Directory to `frontend`**
   - In the Vercel project → **Settings → General → Root Directory → `frontend`**.
   - Vercel auto-detects Vite; build command `pnpm build`, output dir `dist`.
   - The included `frontend/vercel.json` adds the SPA rewrite so deep links like
     `/learn/<chat-id>` serve `/index.html` (no 404 on refresh).

2. **Environment variables** (Settings → Environment Variables). Copy from
   `frontend/.env` / your Supabase project:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   Add them for Production (and Preview as needed).

3. **Connect the repo / git integration** — point Vercel at this repo and it will
   deploy on every push to the connected branch.

> The Edge Functions and database are **not** deployed by Vercel. Run those from
> the Supabase CLI: `supabase functions deploy <name>` and `supabase db push`
> (see the backend sections above).

## Reading guides

- Frontend auth + API + suspension: `frontend/src/lib/auth/ARCHITECTURE.md`
- Backend Edge Functions + schema + signup races: `supabase/functions/README.md`
- Bulk-importing school rosters: `scripts/README.md`