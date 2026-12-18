# MwalimuMkononi

A mobile-first AI tutor for Kenyan CBC (Competency-Based Curriculum) students. It answers questions using notes mapped to the official KICD curriculum, generates quizzes, and draws original diagrams for concepts. Schools sign students up with admission numbers and can be switched on or off with a single subscription flag.

**Live app:** https://mwalimumkononi.vercel.app

## Screenshots

**Home.** A personal dashboard with a shortcut to the tutor and the subject you were last studying.

![Home screen with an Ask Mwalimu shortcut and a Continue Learning card](docs/screenshots/home.png)

**AI tutor chat.** Saved chats, answers with curriculum sources, tables and suggested follow-up questions.

![AI tutor chat answering a mixture versus compound question with a comparison table and a sources chip](docs/screenshots/tutor-chat.png)

**Quizzes.** An overall average score and per-topic results, plus a Generate Quiz button.

![Quizzes screen showing an average score and practice cards with percentage scores per topic](docs/screenshots/quizzes.png)

**Quiz question.** Instant feedback with an explanation after each answer.

![A multiple-choice agriculture question showing a wrong answer in red, the correct answer in green and an explanation](docs/screenshots/quiz-question.png)

## Features

- **AI tutor.** Each turn is planned first (intent, whether retrieval is needed, whether an illustration helps). Relevant curriculum notes are then retrieved by vector search, filtered by grade and subject, and the reply is generated from them. Chats are saved, auto-titled, and return sources and follow-up suggestions.
- **Quizzes.** Multiple-choice quizzes are generated for a chosen grade, subject and strand, grounded in curriculum notes or the official KICD objectives map. Quiz variants and each student's attempts are stored, and the app shows per-topic scores and an overall average.
- **Original illustrations.** Labelled SVG diagrams are generated for concepts, sanitised before use, and cached globally by subject, grade and topic. A concept is generated once for the whole app, which keeps cost flat as users grow.
- **Curriculum RAG pipeline.** Scripts load the KICD strand, sub-strand and objective map, ingest notes, classify each chunk against the objectives, and embed them into Postgres (pgvector).
- **Multi-tenant schools.** Students sign up with a school code and a one-time admission number. The claim is atomic in Postgres, so two people can never claim the same number.
- **One-switch suspension.** Setting a school's `subscription_status` to suspended cuts off every user at that school on their next request.
- **Installable PWA** with an offline screen, a responsive desktop shell, and math rendering (KaTeX) in answers.

The curriculum map covers Grades 6 to 9. Note coverage is still growing, so the grades and subjects available vary (see `scripts/rag/TODO.md`).

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS 4, React Router, Framer Motion, react-markdown with KaTeX, PWA (vite-plugin-pwa) |
| Backend | Supabase: Postgres with Row Level Security, pgvector, Auth, Edge Functions (Deno) |
| AI | OpenRouter for chat models (default `openai/gpt-oss-120b`, with smaller models for planning and labelling); `gte-small` (384-dim) embeddings |
| Hosting | Vercel (static frontend), Supabase (database and functions) |

## Architecture

```
browser (React PWA)
   │  every request goes through frontend/src/lib/api.ts (Bearer JWT)
   ▼
Edge Functions (Deno) ── withAuth middleware ──────────────┐
   • verify JWT                                            │
   • load profile + school                                 │
   • enforce schools.subscription_status                   │
   │                                                       │
   ├─ tutor ───────────► plan → match_notes (pgvector) → reply
   ├─ generate-quiz ───► notes or curriculum map → MCQs
   ├─ complete-quiz ───► score + store attempt
   ├─ generate-illustration ─► SVG (sanitised, cached)
   ├─ quiz-options / search-notes / me / signup
   ▼
Postgres (Supabase)
   schools → admission_numbers, profiles → auth.users
   chats → messages → message_illustrations → generated_illustrations
   curriculum_strands, raw_notes, note_chunks (vector 384), note_sources
   quiz_variants, user_quiz_attempts, tutor_sessions
```

### The idea that matters: subscription suspension is one switch

- **Backend:** every protected Edge Function is wrapped in `withAuth` (`supabase/functions/_shared/auth.ts`). It checks `schools.subscription_status` and rejects with `school_suspended` if the school is not active.
- **Frontend:** every request goes through the API wrapper (`frontend/src/lib/api.ts`). When it sees `school_suspended`, it signs the user out and shows the "Service unavailable" screen, in one place for the whole app.

To cut off an entire school:

```sql
update public.schools set subscription_status = 'suspended' where school_code = 'DEMO01';
```

Every user at that school loses access on their next request. Set it back to `'active'` to restore access.

### Security notes

- Row Level Security is enabled on all tables. `admission_numbers` has no client-facing policies, so browsers can never list or change admission numbers.
- The `service_role` key is used only by Edge Functions and local admin scripts. It must never go in `frontend/.env`.
- AI-generated SVGs are sanitised on the server (`_shared/svg.ts`) and rendered through a safe component (`SafeSvg.tsx`).

## Project structure

```
frontend/            React app (Vite)
  src/components/    Screens: Home, Learn (tutor chat), Quiz, Login, SignUp, offline and suspended screens
  src/lib/           api.ts (central API wrapper), auth.ts, apiErrors.ts, supabase.ts
                     (see src/lib/auth/ARCHITECTURE.md)
supabase/
  migrations/        Schema, RLS, signup functions, curriculum, chats, quizzes, illustrations
  functions/         Edge Functions and shared helpers (see supabase/functions/README.md)
  seed_demo_school.sql
scripts/             Admin tools and the curriculum → RAG pipeline
  auth/              Signup tests, DB checks, admission-number importer
  rag/               Load curriculum, ingest, classify, embed (see rag/README.md)
```

## Getting started

### 1. Frontend

```bash
cd frontend
cp .env.example .env        # then fill in your Supabase URL and anon key
pnpm install
pnpm dev
```

The two variables the app reads are `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.

### 2. Backend

Create a Supabase project, then from the repo root:

```bash
supabase link --project-ref <your-project-ref>
supabase db push                                   # apply migrations
supabase secrets set SUPABASE_SERVICE_ROLE_KEY=<key>
supabase secrets set OPENROUTER_API_KEY=<key>
# Optional model overrides:
# supabase secrets set TUTOR_MODEL=<openrouter-model-id> PLANNER_MODEL=<openrouter-model-id>

for fn in signup me tutor quiz-options generate-quiz complete-quiz generate-illustration search-notes; do
  supabase functions deploy $fn
done
```

Seed a demo school with 50 admission numbers by running `supabase/seed_demo_school.sql`. You can then sign up with school code `DEMO01` and admission numbers `2024/0001` to `2024/0050`.

### 3. Admin scripts and the RAG pipeline

```bash
cd scripts
cp .env.example .env        # SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, OPENROUTER_API_KEY
pnpm install

node run.mjs verify         # read-only check of database state
node run.mjs edge           # database edge cases (creates and cleans up test data)
node run.mjs e2e            # end-to-end test against the deployed functions
node run.mjs import FILE    # bulk-import an admissions CSV (see scripts/sample-admissions.csv)
```

The RAG steps (`curriculum`, `fetch`, `classify`, `embed`, `selftest`) are described in `scripts/rag/README.md`.

## Deploying the frontend on Vercel

The app is a Vite + React SPA. Vercel hosts only the static frontend. The database and Edge Functions stay in Supabase.

1. In the Vercel project, set **Settings → General → Root Directory** to `frontend`. Vercel detects Vite (build command `pnpm build`, output `dist`). `frontend/vercel.json` adds the SPA rewrite so deep links like `/learn/<chat-id>` don't 404 on refresh.
2. Add the environment variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` for Production (and Preview if needed).
3. Connect the repository so every push to the chosen branch deploys.

Edge Functions and migrations are deployed from the Supabase CLI (`supabase functions deploy <name>`, `supabase db push`), not by Vercel.

## Roadmap

- Study Plan screen (placeholder in the app today)
- More grades and subjects in the notes library

## Reading guides

- Frontend auth, API wrapper and suspension flow: `frontend/src/lib/auth/ARCHITECTURE.md`
- Backend functions, schema and signup race handling: `supabase/functions/README.md`
- Curriculum → RAG pipeline: `scripts/rag/README.md`
- Bulk-importing school rosters: `scripts/README.md`

## License

## License

Copyright (c) 2026 Cephas. All rights reserved.

This source code is published for viewing and portfolio purposes. You may not copy, modify, distribute, or use it commercially without written permission. To ask about permission or licensing, contact prooflinehq@gmail.com

Curriculum notes and other third-party content used by the app are not included and remain the property of their owners.
