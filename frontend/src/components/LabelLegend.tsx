// Optional numbered legend helper. The SVG diagrams carry their own text labels;
// this renders the same parts as a compact list for accessibility/scanning.
export default function LabelLegend({ labels }: { labels?: string[] }) {
  const list = (labels ?? []).filter((l) => typeof l === "string" && l.trim())
  if (list.length === 0) return null
  return (
    <ol className="space-y-1.5">
      {list.map((label, i) => (
        <li key={i} className="flex items-start gap-2">
          <span className="flex-shrink-0 w-5 h-5 rounded-full bg-blue-600 text-white text-[11px] font-bold flex items-center justify-center">
            {i + 1}
          </span>
          <span className="leading-snug">{label}</span>
        </li>
      ))}
    </ol>
  )
}