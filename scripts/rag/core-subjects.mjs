// Canonical curriculum subjects for the RAG knowledge base.
//
// CBC learning areas differ slightly by level:
//   - Grade 6 (upper primary): "Science and Technology", "Creative Arts"
//   - Grade 7–9 (junior school): "Integrated Science", "Pre-Technical Studies",
//     "Creative Arts and Sports"; Religious Education splits into CRE / IRE
//
// So an item here defines ONE canonical subject plus the exact design-name it
// maps to at each grade. The exporter uses these names to pull records from the
// source data.

export const GRADE_KEY_ORDER = ["Grade 6", "Grade 7", "Grade 8", "Grade 9"];

// Canonical subject slug -> { label, byGrade: { <grade>: <source name> } }
// If a grade is absent from byGrade (or the source name isn't found), that
// combo is skipped and reported.
export const CORE_SUBJECTS = {
  english: {
    label: "English",
    byGrade: { "Grade 6": "English", "Grade 7": "English", "Grade 8": "English", "Grade 9": "English" },
  },
  kiswahili: {
    label: "Kiswahili",
    byGrade: { "Grade 6": "Kiswahili", "Grade 7": "Kiswahili", "Grade 8": "Kiswahili", "Grade 9": "Kiswahili" },
  },
  mathematics: {
    label: "Mathematics",
    byGrade: { "Grade 6": "Mathematics", "Grade 7": "Mathematics", "Grade 8": "Mathematics", "Grade 9": "Mathematics" },
  },
  integratedScience: {
    label: "Integrated Science",
    byGrade: { "Grade 6": "Science and Technology", "Grade 7": "Integrated Science", "Grade 8": "Integrated Science", "Grade 9": "Integrated Science" },
  },
  preTechnical: {
    label: "Pre-Technical Studies",
    // Not a Grade 6 (primary) learning area.
    byGrade: { "Grade 7": "Pre-Technical Studies", "Grade 8": "Pre-Technical Studies", "Grade 9": "Pre-Technical Studies" },
  },
  socialStudies: {
    label: "Social Studies",
    byGrade: { "Grade 6": "Social Studies", "Grade 7": "Social Studies", "Grade 8": "Social Studies", "Grade 9": "Social Studies" },
  },
  agriculture: {
    label: "Agriculture",
    byGrade: { "Grade 6": "Agriculture", "Grade 7": "Agriculture", "Grade 8": "Agriculture", "Grade 9": "Agriculture" },
  },
  creativeArts: {
    label: "Creative Arts",
    title: "Creative Arts and Sports",
    byGrade: { "Grade 6": "Creative Arts", "Grade 7": "Creative Arts and Sports", "Grade 8": "Creative Arts and Sports", "Grade 9": "Creative Arts and Sports" },
  },
  religiousEducationCRE: {
    label: "Religious Education (CRE)",
    byGrade: { "Grade 6": "Christian Religious Education", "Grade 7": "Christian Religious Education", "Grade 8": "Christian Religious Education", "Grade 9": "Christian Religious Education" },
  },
  religiousEducationIRE: {
    label: "Religious Education (IRE)",
    // IRE appears absent in Grade 6 and Grade 8 source data — those skip.
    byGrade: { "Grade 7": "Islamic Religious Education", "Grade 9": "Islamic Religious Education" },
  },
};

/** Resolve the source subject name for a slug at a grade (or null). */
export function sourceNameFor(slug, grade) {
  const def = CORE_SUBJECTS[slug];
  if (!def) return null;
  return def.byGrade?.[grade] ?? null;
}

/** The display label used in frontend/UI for a slug. */
export function displayLabel(slug) {
  return CORE_SUBJECTS[slug]?.title ?? CORE_SUBJECTS[slug]?.label ?? slug;
}