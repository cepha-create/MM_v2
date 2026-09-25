import { withAuth } from "../_shared/auth.ts"
import { jsonResponse } from "../_shared/http.ts"
import { createAdminClient } from "../_shared/supabase.ts"

interface QuizQuestion {
  options: string[]
  answer: number
}

Deno.serve(withAuth(async ({ user, req }) => {
  if (req.method !== "POST") {
    return jsonResponse({ code: "method_not_allowed" }, 405)
  }

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return jsonResponse({ code: "invalid_json" }, 400)
  }

  const variantId = typeof body.variant_id === "string" ? body.variant_id : ""
  const answers = Array.isArray(body.answers) ? body.answers : null
  if (!variantId || !answers) {
    return jsonResponse(
      { code: "missing_fields", message: "variant_id and answers are required" },
      400,
    )
  }

  const supabase = createAdminClient()
  const { data: variant, error: variantError } = await supabase
    .from("quiz_variants")
    .select("id, questions")
    .eq("id", variantId)
    .maybeSingle()

  if (variantError) {
    console.error("complete-quiz: variant lookup failed", variantError)
    return jsonResponse({ code: "internal_error", message: "Could not load quiz." }, 500)
  }
  if (!variant) return jsonResponse({ code: "not_found", message: "Quiz not found." }, 404)

  const questions = Array.isArray(variant.questions)
    ? (variant.questions as QuizQuestion[])
    : []
  if (answers.length !== questions.length) {
    return jsonResponse({ code: "invalid_answers", message: "Answer count does not match quiz." }, 400)
  }

  let score = 0
  for (let index = 0; index < questions.length; index += 1) {
    const answer = answers[index]
    if (answer !== null && typeof answer !== "number") {
      return jsonResponse({ code: "invalid_answers", message: "Answers must be option indexes or null." }, 400)
    }
    if (typeof answer === "number" && (answer < 0 || answer >= questions[index].options.length)) {
      return jsonResponse({ code: "invalid_answers", message: "Answer option is out of range." }, 400)
    }
    if (answer === questions[index].answer) score += 1
  }

  const total = questions.length
  const percentage = total > 0 ? (score / total) * 100 : 0
  const { data: attempt, error: insertError } = await supabase
    .from("user_quiz_attempts")
    .insert({
      user_id: user.id,
      quiz_variant_id: variantId,
      score,
      total,
      percentage,
    })
    .select("id, score, total, percentage")
    .single()

  if (insertError || !attempt) {
    console.error("complete-quiz: attempt insert failed", insertError)
    return jsonResponse({ code: "internal_error", message: "Could not save quiz attempt." }, 500)
  }

  return jsonResponse({ attempt_id: attempt.id, score: attempt.score, total: attempt.total, percentage: attempt.percentage })
}))