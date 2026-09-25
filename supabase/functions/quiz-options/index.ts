// quiz-options Edge Function
//
// Returns the available dropdown data for the Generate Quiz flow — populated
// from REAL backend data so the UI only shows grades/subjects/strands that
// actually exist. Grades 7 & 8 supported.
//
//   - Subjects come from both note_chunks and curriculum_strands so valid
//     curriculum-backed subjects are not hidden when notes are sparse.
//   - Strand names are merged from both sources, grouped per grade/subject.
//     Curriculum provides canonical labels, while note_chunks preserves valid
//     classified topics not yet in the map. Painted labels are cleaned before
//     they reach the UI.
//
// Body: {} (GET or POST accepted)
// Returns: {
//   subjects: string[],
//   grades: string[],
//   byGrade: Record<grade, string[]>,
//   strands: Record<grade, Record<subject, string[]>>
// }
import { createAdminClient } from "../_shared/supabase.ts"
import { jsonResponse } from "../_shared/http.ts"
import { withAuth } from "../_shared/auth.ts"

// Grades we currently support with ingested data.
const SUPPORTED_GRADES = ["Grade 6", "Grade 7", "Grade 8", "Grade 9"]

Deno.serve(withAuth(async ({ req }) => {
  if (req.method !== "GET" && req.method !== "POST") {
    return jsonResponse({ code: "method_not_allowed" }, 405)
  }

  const supabase = createAdminClient()

  try {
    const normalizeSubject = (value: string) => value.trim().replace(/\s+/g, " ")

    // --- 1. Gather all valid subjects for each supported grade from BOTH note
    // content and the canonical curriculum map. Some topics may have curriculum
    // coverage but no note_chunks rows yet, so the UI must not hide them based
    // on note availability alone.
    const subjects = new Set<string>()
    const strandMap: Record<string, Set<string>> = {}
    const gradeSubjectMap: Record<string, string[]> = {}

    let noteSubjErr: unknown, strandSubjErr: unknown

    for (const grade of SUPPORTED_GRADES) {
      const { data: noteRows, error } = await supabase
        .from("note_chunks")
        .select("subject, strand")
        .eq("grade", grade)
      noteSubjErr = error

      for (const r of (noteRows ?? []) as { subject: string; strand: string | null }[]) {
        if (r.subject) subjects.add(normalizeSubject(r.subject))
      }

      const { data: strandRows, error: strandError } = await supabase
        .from("curriculum_strands")
        .select("subject, strand")
        .eq("grade", grade)
      strandSubjErr = strandError

      for (const r of (strandRows ?? []) as { subject: string; strand: string }[]) {
        if (r.subject) subjects.add(normalizeSubject(r.subject))
      }
    }

    if (noteSubjErr) {
      console.error("quiz-options: note_chunks query failed", noteSubjErr)
      return jsonResponse(
        { code: "retrieval_failed", message: (noteSubjErr as Error).message },
        500,
      )
    }
    if (strandSubjErr) {
      console.error("quiz-options: curriculum_strands query failed", strandSubjErr)
      return jsonResponse(
        { code: "retrieval_failed", message: (strandSubjErr as Error).message },
        500,
      )
    }

    // --- 2. Strand names from both sources, per grade ---
    // Curriculum is the canonical source, but note_chunks can contain valid
    // strands absent from the map. Aggregate strand names grouped by grade so
    // each grade's dropdown reflects only its own data.
    const strandsByGradeSubject: Record<string, Record<string, string[]>> = {}

    for (const grade of SUPPORTED_GRADES) {
      const gradeSubjects = new Set<string>()

      const { data: noteRows } = await supabase
        .from("note_chunks")
        .select("subject, strand")
        .eq("grade", grade)

      for (const r of (noteRows ?? []) as { subject: string; strand: string | null }[]) {
        if (r.subject) gradeSubjects.add(normalizeSubject(r.subject))
      }

      const { data: strandRows } = await supabase
        .from("curriculum_strands")
        .select("subject, strand")
        .eq("grade", grade)

      for (const r of (strandRows ?? []) as { subject: string; strand: string }[]) {
        if (r.subject) gradeSubjects.add(normalizeSubject(r.subject))
      }

      const map: Record<string, Set<string>> = {}
      for (const r of (noteRows ?? []) as { subject: string; strand: string | null }[]) {
        if (!r.subject || !r.strand) continue
        const normalizedSubject = normalizeSubject(r.subject)
        if (!map[normalizedSubject]) map[normalizedSubject] = new Set()
        map[normalizedSubject].add(r.strand.trim())
      }
      for (const r of (strandRows ?? []) as { subject: string; strand: string }[]) {
        if (!r.subject || !r.strand) continue
        const normalizedSubject = normalizeSubject(r.subject)
        if (!map[normalizedSubject]) map[normalizedSubject] = new Set()
        map[normalizedSubject].add(r.strand.trim())
      }

      const clean = (s: string) =>
        s.replace(/^\s*Strand\s*\d*\s*:\s*/i, "").trim()

      const bySubject: Record<string, string[]> = {}
      for (const subj of gradeSubjects) {
        const set = map[subj] ?? new Set<string>()
        const deduped = new Map<string, string>()
        for (const raw of set) {
          const c = clean(raw)
          if (c && !deduped.has(c)) deduped.set(c, raw)
        }
        bySubject[subj] = [...deduped.keys()].sort((a, b) =>
          a.localeCompare(b),
        )
      }
      strandsByGradeSubject[grade] = bySubject
      gradeSubjectMap[grade] = [...gradeSubjects].sort((a, b) =>
        a.localeCompare(b),
      )
    }

    return jsonResponse({
      subjects: [...subjects].sort((a, b) => a.localeCompare(b)),
      grades: SUPPORTED_GRADES,
      byGrade: gradeSubjectMap,
      strands: strandsByGradeSubject,
    })
  } catch (err) {
    console.error("quiz-options: failed", err)
    return jsonResponse(
      {
        code: "internal_error",
        message: err instanceof Error ? err.message : "unknown error",
      },
      500,
    )
  }
}))
