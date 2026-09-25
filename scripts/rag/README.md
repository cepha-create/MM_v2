# Curriculum → RAG pipeline

Build the MwalimuMkononi knowledge base: grade/subject notes indexed by the
**official KICD strand/sub-strand/objective map** and stored as embeddings in
Supabase pgvector.

## Architecture

```
KICD curriculum design (PDF)
  -> load-curriculum.mjs      -> curriculum_strands   (the official map)
notes sources (file/URL)      -> fetch-notes.mjs      -> raw_notes        (unclassified)
  -> classify-notes.mjs       -> note_chunks          (tagged vs objectives, DeepSeek)
  -> embed-chunks.mjs         -> note_chunks.embedding (gte-small pgvector)
  -> search-notes Edge Function -> match_notes RPC     (filtered + vector retrieval)
```

All scripts are dependency-free Node 18+ scripts in `scripts/` that talk to
Supabase over REST (`lib/rag.mjs` holds the shared helpers).

| Script | Role | LLM |
|---|---|---|
| `load-curriculum.mjs` | Ingest the KICD map (grade/subject → strand → sub-strand → objective) | none |
| `fetch-notes.mjs` | Store raw notes text (local file or URL) into `raw_notes` | none |
| `classify-notes.mjs` | Tag each chunk to the objective it satisfies | DeepSeek (cheap) |
| `embed-chunks.mjs` | Embed surviving chunks (384-dim) | gte-small (local) |
| `search-notes` Edge Function | Query by question + grade/subject filters | gte-small (Supabase.ai) |

All scripts live under `scripts/rag/` and share helpers from `scripts/lib/`.

## 0. Prerequisites

1. **Apply the migration** to the live project. From **`:MM_v2`** the migration is
   `supabase/migrations/20260831120000_create_curriculum.sql`.

   - **If you have Docker** (the usual route): `supabase db push`.
   - **If you don't** (no local Postgres shadow DB, so `db push` won't start):
     open Supabase Dashboard → SQL Editor and paste the **entire contents of the
     migration file**, then Run. It creates the `vector` extension, four tables
     (`curriculum_strands`, `note_sources`, `raw_notes`, `note_chunks`), the
     indexes, and the `match_notes` retrieval function.

2. **Add keys to `scripts/.env`** (copy from `scripts/.env.example`):
   `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `OPENROUTER_API_KEY`.
   (No HF token is needed: embeddings use `Supabase.ai gte-small` at query time,
   which is built into the Edge Function runtime.)

3. **Deploy the Edge Functions** (no special secrets needed for embeddings —
   `Supabase.ai gte-small` is built into the runtime):
   `supabase functions deploy search-notes`.

## 1. Load the curriculum map (one per subject/grade)

Get the **real** KICD objectives for the subject/grade (the map the classifier
aligns against and retrieval filters by):

```bash
# Option A (recommended): extract the KICD design, structure it as JSON, then:
node scripts/run.mjs curriculum \
  --grade "Grade 7" --subject "Integrated Science" \
  --file scripts/rag/data/grade7-integrated-science.json \
  --source-url "https://kicd.ac.ke/grade-seven-designs"

# A smoke-test sample ships here (illustrative placeholders — replace objectives
# with the real KICD text before trusting the classifier):
node scripts/run.mjs curriculum \
  --grade "Grade 7" --subject "Integrated Science" \
  --file scripts/rag/data/sample-grade7-integrated-science.json

# Option B (experimental): paste the KICD design text into a .txt and let the
# heuristic parser try to derive strands/sub-strands/objectives.
```

JSON format (see the sample file):

```json
[
  {
    "strand": "Strand 3: Plants and Environment",
    "sub_strand": "Sub-strand 3.2: Photosynthesis",
    "objective": "By the end of the sub-strand, the learner should be able to ...",
    "indicators": ["..."],
    "ordering": 6,
    "source_url": "https://kicd.ac.ke/grade-seven-designs"
  }
]
```

Re-runs are idempotent (upsert on `grade, subject, strand, sub_strand, objective`).
## 2. Ingest raw notes

```bash
# From a local text/markdown file:
node scripts/run.mjs fetch \
  --grade "Grade 7" --subject "Integrated Science" \
  --source cbcteacher --source-url "https://cbcteacher.co.ke/..." \
  --title "Photosynthesis notes" --file notes/photosynthesis.txt

# From a URL (HTML auto-stripped to text):
node scripts/run.mjs fetch \
  --grade "Grade 7" --subject "Integrated Science" \
  --source cbcteacher --url "https://..." --title "..."
```

Repeat for every source for the subject/grade. `note_sources` is auto-populated.

## 3. Classify chunks against objectives (DeepSeek)

```bash
node scripts/run.mjs classify \
  --grade "Grade 7" --subject "Integrated Science"

# dry-run on a few notes first:
node scripts/run.mjs classify --grade "Grade 7" --subject "Integrated Science" --limit 2
```

- Splits each raw note into ~450-token chunks.
- Asks DeepSeek which KICD objective each chunk helps a learner satisfy.
- Drops `match=no` / below-threshold chunks (threshold via `OBJECTIVE_MATCH_MIN`,
  default 0.5).
- Merges adjacent chunks that land on the same sub-strand.
- Writes surviving chunks to `note_chunks` and marks `raw_notes` processed.
- Re-runnable/resumable.

## 4. Embed (local gte-small) & store vectors

```bash
npm install @xenova/transformers   # one-time local dependency
node scripts/rag/embed-chunks-all.mjs
```

Only touches `note_chunks` rows where `embedding is null`. Runs locally (384-dim),
no API/quota. Query-time embedding uses the same model — `Supabase.ai gte-small` in
the Edge Function runtime — so stored and query vectors share one space.

## 5. Query (Edge Function)

```bash
curl -X POST <SUPABASE_URL>/functions/v1/search-notes \
  -H "Authorization: Bearer $ANON_KEY" -H "Content-Type: application/json" \
  -d '{"grade":"Grade 7","subject":"Integrated Science","question":"What is photosynthesis?","limit":5}'
```

Returns top chunks ranked by cosine similarity, filtered by grade/subject
(+ optional `strand` / `sub_strand` / `minScore`).

## 6. Validate before scaling

Before running 36 subject/grade combos, spot-check the pilot:

1. **Curriculum map** — count strands/sub-strands match the KICD PDF.
2. **Classifier accuracy** — open 20 sample `note_chunks` and verify the
   `strand`/`sub_strand`/`objective` against the KICD design. Target ≥85%.
3. **Retrieval** — ask 3 representative questions; confirm the right strand's
   chunk surfaces with a sane similarity.

Tune by: prompt wording in `classify-notes.mjs`, `splitIntoChunks` sizes,
`OBJECTIVE_MATCH_MIN`, or adding a `sub_strand` for narrow filters.

## Scaling to the full matrix

Same 5 steps per (grade, subject). The agreed rollout order: finish Grade 7 all
subjects → Grade 8 → Grade 9 → Grade 6 → Grade 10. Grade 10 uses Senior School
pathways, so re-check its subject structure separately.

## Files

```
scripts/lib/rag.mjs                    shared REST/env/LLM/chunk helpers
scripts/rag/load-curriculum.mjs        curriculum map -> curriculum_strands
scripts/rag/fetch-notes.mjs            notes -> raw_notes
scripts/rag/classify-notes.mjs         raw -> tagged note_chunks (DeepSeek)
scripts/rag/embed-chunks.mjs           note_chunks -> embeddings (gte-small, local)
scripts/rag/self-test.mjs              no-DB helper self-test (node scripts/run.mjs selftest)
scripts/rag/data/sample-...json        illustrative curriculum sample (replace!)
supabase/migrations/...create_curriculum.sql  tables + pgvector + match_notes
supabase/functions/search-notes/      retrieval Edge Function
```
## 7. Tutor — autonomous learning mode (Edge Function)

`supabase/functions/tutor/` puts retrieval + response generation behind one
conversational endpoint. It does plan → (retrieve via `match_notes`) → respond
in a single call, persisting each conversation as a `chats` row plus ordered
`messages` rows (scoped to the authenticated user via RLS). It auto-titles the
chat on its first turn and returns `illustration_pending` when the concept is
visual, so the frontend can call `generate-illustration` next.

Deploy (needs `OPENROUTER_API_KEY` + the chats/messages migration applied):

```bash
supabase db push            # includes 20260903120000_chats_messages_illustrations.sql
supabase secrets set OPENROUTER_API_KEY=<key>
supabase functions deploy tutor
supabase functions deploy generate-illustration
```

Frontend calls it as a normal authenticated Edge Function:
`api.post("tutor", { message, chat_id?, subject, grade })` → `{ reply,
chat_id, message_id, sources, suggestions, illustration_pending }`. Model is
configurable via the `TUTOR_MODEL` function secret (default
`deepseek/deepseek-chat-v3`).

`supabase/functions/generate-illustration/` generates (or reuses) an original
educational diagram for a concept. It condenses the retrieved context to a short
topic key, keys a GLOBAL cache by `sha256(subject:grade:topic)`, calls OpenRouter
`google/gemini-3.1-flash-lite-image` on a miss, uploads the JPEG to the public
`generated_images` bucket, then links it to the message via `message_illustrations`.

> Retrieval only returns grounded context once `note_chunks.embedding` is
> populated (step 4). Until then the tutor answers from CBC knowledge and
> returns no `sources`.
