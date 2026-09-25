// Canonical CBC subject + grade detection shared by Edge Functions.
//
// The tutor retrieves notes globally across all subjects/grades. When a student
// explicitly names a grade or subject ("what are the strands in Grade 8 English?")
// we want retrieval — and the source footer — to honour that qualifier instead of
// drifting to a semantically closest-but-wrong chunk (e.g. a Pre-Technical chunk).
// These helpers parse the qualifier out of the student's own words so the tutor can
// focus the scan.

// Canonical subject labels as stored in `note_chunks.subject`. Keep them sorted
// longest-first so "Integrated Science" is preferred over a shorter substring
// like "Science".
const KNOWN_SUBJECTS: string[] = [
  "Religious Education (IRE)",
  "Christian Religious Education",
  "Islamic Religious Education",
  "Creative Arts and Sports",
  "Pre-Technical Studies",
  "Science and Technology",
  "Integrated Science",
  "Creative Arts",
  "Social Studies",
  "Agriculture",
  "Mathematics",
  "English",
  "Kiswahili",
]

function normalizeKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

/**
 * If the text mentions a known CBC subject name, return the canonical label.
 * Returns null when no subject is named (so the caller keeps a full scan).
 */
export function matchSubject(text: string): string | null {
  const norm = normalizeKey(text)
  if (!norm) return null
  let best: string | null = null
  for (const subject of KNOWN_SUBJECTS) {
    const key = normalizeKey(subject)
    if (!key) continue
    if (norm.includes(key) && (!best || key.length > normalizeKey(best).length)) {
      best = subject
    }
  }
  return best
}

/**
 * If the text explicitly names a grade ("Grade 8", "grade 7"), return the
 * canonical "Grade N" value. Returns null otherwise.
 */
export function matchGrade(text: string): string | null {
  const norm = normalizeKey(text)
  const found = norm.match(/\bgrade\s+(6|7|8|9)\b/)
  return found ? `Grade ${found[1]}` : null
}