// generate-quiz Edge Function

//

// Generates a grade-appropriate quiz (default 10 MCQ questions) for a given

// (grade, subject, strand), grounded in real curriculum data:

//

//   - Mathematics: questions are generated from the curriculum_strands

//     sub-strand guide (the AI's knowledge of CBC Math), since note_chunks has

//     almost no Math content.

//   - Other subjects: retrieves the top note_chunks for the strand and grounds

//     the questions in that content. If a specific strand has no note content,

//     it falls back to the official curriculum_strands map (sub-strands +

//     objectives) for that subject — same grounding as Math — and only uses

//     general AI knowledge if the curriculum map is also missing.

//

// Uses the shared llmChat (gpt-oss-120b via Groq fast routing) with json mode.

//

// Body:

//   { grade: "Grade 7", subject: "Integrated Science", strand: "Mixtures, Elements, and Compounds", count?: 10 }

// Returns:

//   { strand: "subject / strand", questions: [{ q, options: string[4], answer: int, explanation }] }

import { createAdminClient } from "../_shared/supabase.ts"

import { jsonResponse } from "../_shared/http.ts"

import { llmChat, parseLlmJson } from "../_shared/llm.ts"
import { withAuth } from "../_shared/auth.ts"

const MATH = "mathematics"

const DEFAULT_COUNT = 10

const MAX_COUNT = 10

interface Question {
  q: string

  options: string[]

  answer: number

  explanation: string
}

interface QuizBody {
  grade?: string | null

  subject?: string | null

  strand?: string | null

  count?: number | null
}

function readBody(b: Record<string, unknown>): QuizBody {
  return {
    grade: typeof b.grade === "string" ? b.grade : null,

    subject: typeof b.subject === "string" ? b.subject : null,

    strand: typeof b.strand === "string" ? b.strand : null,

    count: typeof b.count === "number" ? b.count : null,
  }
}

async function getCurriculumGuidance(
  supabase: ReturnType<typeof createAdminClient>,
  grade: string,
  subject: string,
  strand: string,
) {
  // curriculum_strands stores strand names like "Algebra" and the official
  // sub-strand/objective labels per grade+subject. Used to ground Math AND as
  // the fallback for non-Math strands that happen to have no note content.
  const { data, error } = await supabase
    .from("curriculum_strands")
    .select("strand, sub_strand, objective")
    .eq("grade", grade)
    .ilike("subject", subject)
    .ilike("strand", `%${strand}%`)
    .limit(30)

  if (error) throw error

  return (data ?? []) as {
    strand: string
    sub_strand: string | null
    objective: string | null
  }[]
}

async function getNoteChunks(
  supabase: ReturnType<typeof createAdminClient>,

  grade: string,

  subject: string,

  strand: string,
) {
  const { data, error } = await supabase

    .from("note_chunks")

    .select("strand, sub_strand, objective, body, alignment_score")

    .eq("grade", grade)

    .eq("subject", subject)

    .ilike("strand", `%${strand}%`)

    .order("alignment_score", { ascending: false })

    .limit(8)

  if (error) throw error

  return (data ?? []) as {
    strand: string

    sub_strand: string | null

    objective: string

    body: string

    alignment_score: number | null
  }[]
}

Deno.serve(withAuth(async ({ user, req }) => {
  if (req.method !== "POST")
    return jsonResponse({ code: "method_not_allowed" }, 405)

  let body: Record<string, unknown>

  try {
    body = await req.json()
  } catch {
    return jsonResponse({ code: "invalid_json" }, 400)
  }

  const { grade, subject, strand, count } = readBody(body)

  if (!grade || !subject || !strand) {
    return jsonResponse(
      {
        code: "missing_fields",
        message: "grade, subject and strand are required",
      },
      400,
    )
  }

  const want = Math.min(Math.max(count ?? DEFAULT_COUNT, 1), MAX_COUNT)
  const fullLabel = `${subject} / ${strand}`

  const supabase = createAdminClient()

  const { data: variants, error: variantsError } = await supabase
    .from("quiz_variants")
    .select("id, variant_number, questions")
    .eq("grade", grade)
    .eq("subject", subject)
    .eq("strand", strand)
    .order("variant_number", { ascending: true })

  if (variantsError) throw variantsError

  const { data: attempts, error: attemptsError } = await supabase
    .from("user_quiz_attempts")
    .select("quiz_variant_id")
    .eq("user_id", user.id)

  if (attemptsError) throw attemptsError

  const completedIds = new Set(
    ((attempts ?? []) as { quiz_variant_id: string }[]).map(
      (attempt) => attempt.quiz_variant_id,
    ),
  )
  const availableVariants = (variants ?? []) as {
    id: string
    variant_number: number
    questions: Question[]
  }[]
  const cachedVariant = availableVariants.find(
    (variant) => !completedIds.has(variant.id),
  )

  if (cachedVariant) {
    return jsonResponse({
      variant_id: cachedVariant.id,
      strand: fullLabel,
      questions: cachedVariant.questions,
      cached: true,
    })
  }

  const isMath = subject.toLowerCase().trim() === MATH

  try {
    let sourceText: string

    if (isMath) {
      const guide = await getCurriculumGuidance(
        supabase,
        grade,
        subject,
        strand,
      )

      if (guide.length === 0) {
        return jsonResponse(
          {
            code: "not_found",
            message: "No curriculum guidance found for this strand.",
          },
          404,
        )
      }

      sourceText = guide

        .map((g) => `${g.strand} — ${g.sub_strand}`)

        .slice(0, 30)

        .join("\n")
    } else {
      const chunks = await getNoteChunks(supabase, grade, subject, strand)

      if (chunks.length === 0) {
        // No note content for this strand: fall back to the official
        // curriculum map (sub-strands + objectives) so questions stay aligned
        // with CBC even without note material — same as the Math path. Only if
        // even the curriculum map is missing do we fall back to general knowledge.
        const guide = await getCurriculumGuidance(
          supabase,
          grade,
          subject,
          strand,
        )

        if (guide.length === 0) {
          sourceText = `(No curriculum material available for this strand — generate from general ${subject} knowledge at ${grade} level.)`
        } else {
          sourceText = guide
            .map((g) =>
              g.sub_strand || g.objective
                ? `${g.sub_strand || g.strand} — ${g.objective || ""}`.trim()
                : (g.strand || "").trim(),
            )
            .filter((s) => s.length > 0)
            .slice(0, 30)
            .join("\n")
        }
      } else {
        sourceText = chunks

          .map(
            (c) =>
              `[${c.strand}${
                c.sub_strand ? " / " + c.sub_strand : ""
              }]\n${c.body}`,
          )

          .join("\n\n")

          .slice(0, 6000)
      }
    }

    const sys =
      `You are an expert CBC Kenya examiner generating a ${subject} quiz for ${grade} students. ` +
      `Create EXACTLY ${want} high-quality multiple-choice questions. ` +
      `Each question MUST be answerable from the provided reference material. ` +
      `All options must be plausible; exactly one is correct. ` +
      `Respond ONLY with JSON of this exact shape: ` +
      `{"questions":[{"q":"stem","options":["a","b","c","d"],"answer":0,"explanation":"brief"}]} ` +
      `where "answer" is the 0-based index of the correct option. Do not add prose outside the JSON.`

    const user =
      `Grade: ${grade}\nSubject: ${subject}\nStrand: ${strand}\n\n` +
      `Reference material:\n${sourceText}\n\n` +
      `Generate ${want} multiple-choice questions.`

    const raw = await llmChat(
      [
        { role: "system", content: sys },

        { role: "user", content: user },
      ],

      { json: true, maxTokens: 4000 },
    )

    const parsed = parseLlmJson<{ questions?: Question[] }>(raw)

    const questions = (parsed?.questions ?? []).filter((q) => {
      return (
        typeof q.q === "string" &&
        Array.isArray(q.options) &&
        q.options.length >= 2 &&
        typeof q.answer === "number" &&
        q.answer >= 0 &&
        q.answer < q.options.length &&
        typeof q.explanation === "string"
      )
    })

    if (questions.length === 0) {
      return jsonResponse(
        {
          code: "internal_error",
          message: "The quiz generator returned no valid questions.",
        },
        500,
      )
    }

    const nextVariantNumber =
      availableVariants.reduce(
        (max, variant) => Math.max(max, variant.variant_number),
        0,
      ) + 1
    const storedQuestions = questions.slice(0, want)
    const { data: inserted, error: insertError } = await supabase
      .from("quiz_variants")
      .insert({
        grade,
        subject,
        strand,
        variant_number: nextVariantNumber,
        questions: storedQuestions,
      })
      .select("id, questions")
      .maybeSingle()

    if (insertError || !inserted) {
      const { data: raced } = await supabase
        .from("quiz_variants")
        .select("id, questions")
        .eq("grade", grade)
        .eq("subject", subject)
        .eq("strand", strand)
        .eq("variant_number", nextVariantNumber)
        .maybeSingle()
      if (!raced) throw insertError ?? new Error("Could not save quiz variant")
      return jsonResponse({
        variant_id: raced.id,
        strand: fullLabel,
        questions: raced.questions,
        cached: true,
      })
    }

    return jsonResponse({
      variant_id: inserted.id,
      strand: fullLabel,
      questions: inserted.questions,
      cached: false,
    })
  } catch (err) {
    console.error("generate-quiz: failed", err)

    return jsonResponse(
      {
        code: "internal_error",
        message: err instanceof Error ? err.message : "unknown error",
      },
      500,
    )
  }
}))
