export interface SubjectIcon {
  emoji: string
  bg: string
}

export const SUBJECT_ICONS: Record<string, SubjectIcon> = {
  "Social Studies": { emoji: "🌍", bg: "bg-blue-100" },
  Mathematics: { emoji: "➕", bg: "bg-rose-100" },
  "Creative Arts and Sports": { emoji: "🎨", bg: "bg-purple-100" },
  "Islamic Religious Education": { emoji: "☪️", bg: "bg-emerald-100" },
  Kiswahili: { emoji: "🔤", bg: "bg-amber-100" },
  Agriculture: { emoji: "🌱", bg: "bg-lime-100" },
  "Pre-Technical Studies": { emoji: "🛠️", bg: "bg-orange-100" },
  "Christian Religious Education": { emoji: "✝️", bg: "bg-sky-100" },
  "Religious Education (IRE)": { emoji: "☪️", bg: "bg-emerald-100" },
  "Religious Education (CRE)": { emoji: "✝️", bg: "bg-sky-100" },
  CRE: { emoji: "✝️", bg: "bg-sky-100" },
  "Creative Arts": { emoji: "🎨", bg: "bg-purple-100" },
  "Science and Technology": { emoji: "🧪", bg: "bg-green-100" },
  "Integrated Science": { emoji: "🧪", bg: "bg-green-100" },
  English: { emoji: "📖", bg: "bg-indigo-100" },
}

export const DEFAULT_SUBJECT_ICON: SubjectIcon = {
  emoji: "📚",
  bg: "bg-gray-100",
}