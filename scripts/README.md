# MwalimuMkononi — Admin scripts

A set of small Node script(s) for admin tasks against the live MM_v2 project.

## Setup (once)

All scripts that need the service-role key read it from `scripts/.env`:

```env
SUPABASE_URL=https://vpcdrbdgogrnavqvrnra.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<your service_role key>
```

`.env` is gitignored — never commit it. The e2e script also reads the anon key
from `frontend/.env`.

## The scripts

Use the runner for everything:

```bash
node scripts/run.mjs verify        # read-only check of DB state (cleanup verification)
node scripts/run.mjs edge          # DB-backed edge cases (creates + self-cleans test data)
node scripts/run.mjs e2e           # full E2E against the DEPLOYED functions
node scripts/run.mjs import FILE   # bulk import an admissions CSV
node scripts/run.mjs export-maps   # export the 10 core curriculum maps -> rag/data/maps/
node scripts/run.mjs load-maps     # load all exported maps into curriculum_strands
node scripts/run.mjs fetch-news    # download + ingest Grade 7 notes from educationnewshub
node scripts/run.mjs selftest      # run the rag helper self-test (no DB/keys needed)
```

| Script | What it does |
|---|---|
| `auth/verify-state.mjs` | Confirms test data is gone + table row counts + that the RPC functions respond. |
| `auth/edge-cases.mjs` | Exercises the concurrency-safe RPCs: invalid school/admission, double-claim, release→re-claim, suspended school, finalize with a real user. Self-cleaning. |
| `auth/e2e-deployed.mjs` | Calls the live deployed `signup` + `me` functions, sign-in, error codes, and suspension gate. Self-cleaning. |
| `auth/import-admission-numbers.mjs` | CSV → `admission_numbers`. |

## Layout

```
scripts/
  run.mjs            # dispatcher — all the one-liners above go through here
  .env / .env.example
  lib/
    env.mjs          # shared .env loader (works from any nested script)
    rag.mjs          # shared RAG helpers (Supabase REST, Gemini, DeepSeek, chunking)
  auth/              # auth-system / school-operations scripts
    verify-state.mjs
    edge-cases.mjs
    e2e-deployed.mjs
    import-admission-numbers.mjs
  rag/               # curriculum → RAG ingestion pipeline
    core-subjects.mjs     # canonical 10 core subjects + per-grade aliases
    curricula-source.mjs  # download/cache/parse curricula.js + objective stem
    export-curriculum.mjs # curricula.js -> data/maps/<grade>/<subject>.json
    load-curriculum.mjs   # map JSON/text -> curriculum_strands (DB)
    fetch-notes.mjs
    classify-notes.mjs
    embed-chunks.mjs
    self-test.mjs
    data/
      maps/<grade>/<subject>.json   # exported official maps (the curriculum we consume)
      cache/                        # cached curricula.js (gitignored)
    README.md
```

The curriculum→RAG pipeline (KICD map → DeepSeek tagging → Gemini embeddings →
pgvector retrieval) lives under `scripts/rag/` — see `scripts/rag/README.md`.

---

# Bulk-importing admission numbers

Imports admission numbers from the CSV rosters schools send you (converted from
Excel/PDF) into the `admission_numbers` table.

## CSV format

Two columns (headers can be customised with flags):

```csv
school_code,admission_number
ABC12,2024/0001
ABC12,2024/0002
XYZ99,2023/0110
```

## Usage

```bash
node scripts/run.mjs import data/school-a.csv

# Or run the importer directly for the same result:
node scripts/auth/import-admission-numbers.mjs \
  --file data/roster.csv \
  --schoolColumn "CODE" \
  --admissionColumn "ADM NO"
```

What it does:

1. Parses the CSV (handles quoted fields).
2. Deduplicates `(school_code, admission_number)` pairs within the file.
3. Resolves all school codes in one query and flags unknown codes.
4. Upserts rows, ignoring duplicates already in the table
   (`ON CONFLICT (admission_number, school_id) DO NOTHING`).

It prints a summary: total rows, unique pairs, inserted, and any school codes
that couldn't be found. Unknown school codes are **never** skipped silently —
they're reported so you can fix your roster.

## Getting the service-role key

Dashboard → project settings → API keys → `service_role` key. **Never** expose
this in the frontend — it's only for admin/server scripts like this one.

---

# Deploying the backend (Supabase CLI)

The Supabase CLI is installed globally (`supabase`). Helper commands:

```bash
# Auth / link (done once):
supabase login                 # interactive, or: supabase login --token <PAT>
supabase link --project-ref vpcdrbdgogrnavqvrnra

# Deploy Edge Functions:
supabase functions deploy signup
supabase functions deploy me

# Migration status / push:
supabase migration list
supabase db push

# Set a NON-SUPABASE_ secret if ever needed:
supabase secrets set SOME_KEY=value
```

> `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` are
> **auto-injected** by the Edge Runtime — you do not (and the CLI will not) set
> them via `supabase secrets set` (names starting with `SUPABASE_` are blocked).
> The functions read `SUPABASE_SERVICE_ROLE_KEY` for the admin client.