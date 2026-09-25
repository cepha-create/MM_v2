// search-notes Edge Function

//

// Retrieval for the curriculum knowledge base. Given a learner's question, it:

//   1. embeds the question with gte-small (Supabase.ai, built into the runtime)

//   2. calls the `match_notes` pgvector RPC, which ranks by cosine similarity

//   3. returns the top chunks with full metadata so the frontend can show

//      grade/subject/strand attribution alongside the answer.

//

// grade and subject are OPTIONAL. When omitted (or null), retrieval scans the

// entire note_chunks corpus across all grades and subjects — matching the tutor's

// global, topic-driven retrieval. Callers that know the scope can still pass

// grade/subject to narrow the search.

//

// This function does NOT generate the answer — it only retrieves context. The

// generation step (a separate `tutor` function / LLM call) consumes its output.

//

// Body:

//   {

//     grade?: "Grade 7",

//     subject?: "Integrated Science",

//     question: "What is photosynthesis?",

//     strand?: "Plants and Environment",

//     sub_strand?: "...",

//     minScore?: 0.6,

//     limit?: 5

//   }

//

// Needs secrets: none beyond auto-injected SUPABASE_URL / _SERVICE_ROLE_KEY.

import { createAdminClient } from "../_shared/supabase.ts"

import { jsonResponse, preflight } from "../_shared/http.ts"

import { embedText } from "../_shared/embed.ts"

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return preflight()

  if (req.method !== "POST")
    return jsonResponse({ code: "method_not_allowed" }, 405)

  let body: Record<string, unknown>

  try {
    body = await req.json()
  } catch {
    return jsonResponse({ code: "invalid_json" }, 400)
  }

  const grade =
    typeof body.grade === "string" && body.grade.trim() ? body.grade : null

  const subject =
    typeof body.subject === "string" && body.subject.trim()
      ? body.subject
      : null

  const question =
    typeof body.question === "string" ? body.question.trim() : null

  if (!question) {
    return jsonResponse(
      { code: "missing_fields", message: "question is required" },
      400,
    )
  }

  try {
    const embedding = await embedText(question)

    const supabase = createAdminClient()

    const { data, error } = await supabase.rpc("match_notes", {
      p_grade: grade,

      p_subject: subject,

      p_question_embedding: embedding,

      p_strand: body.strand ?? null,

      p_sub_strand: body.sub_strand ?? null,

      p_min_score: typeof body.minScore === "number" ? body.minScore : 0.6,

      p_limit: typeof body.limit === "number" ? Math.min(20, body.limit) : 5,
    })

    if (error) {
      return jsonResponse(
        { code: "retrieval_failed", message: error.message },
        500,
      )
    }

    return jsonResponse({
      question,

      grade,

      subject,

      results: data ?? [],
    })
  } catch (err) {
    return jsonResponse(
      {
        code: "internal_error",
        message: err instanceof Error ? err.message : "unknown error",
      },

      500,
    )
  }
})
