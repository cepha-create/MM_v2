import { supabase } from "./supabase"

export interface QuizAttemptSummary {
  strand: string
  subject: string
  questionCount: number
  latestPercentage: number
}

export interface QuizStats {
  overallAverage: number | null
  totalAttempts: number
  topicSummaries: QuizAttemptSummary[]
}

interface AttemptRow {
  percentage: number
  completed_at: string
  quiz_variants:
    | {
        strand: string
        subject: string
        questions: unknown
      }
    | {
        strand: string
        subject: string
        questions: unknown
      }[]
    | null
}

export async function getQuizStats(userId: string): Promise<QuizStats> {
  const { data, error } = await supabase
    .from("user_quiz_attempts")
    .select("percentage, completed_at, quiz_variants(strand, subject, questions)")
    .eq("user_id", userId)
    .order("completed_at", { ascending: false })

  if (error) throw error
  const rows = (data ?? []) as AttemptRow[]
  if (rows.length === 0) {
    return { overallAverage: null, totalAttempts: 0, topicSummaries: [] }
  }

  const overallAverage = Math.round(
    rows.reduce((sum, row) => sum + Number(row.percentage), 0) / rows.length,
  )
  const seenStrands = new Set<string>()
  const topicSummaries: QuizAttemptSummary[] = []

  for (const row of rows) {
    const variant = Array.isArray(row.quiz_variants)
      ? row.quiz_variants[0]
      : row.quiz_variants
    if (!variant || seenStrands.has(variant.strand)) continue
    seenStrands.add(variant.strand)
    topicSummaries.push({
      strand: variant.strand,
      subject: variant.subject,
      questionCount: Array.isArray(variant.questions)
        ? variant.questions.length
        : 0,
      latestPercentage: Math.round(Number(row.percentage)),
    })
  }

  return { overallAverage, totalAttempts: rows.length, topicSummaries }
}
