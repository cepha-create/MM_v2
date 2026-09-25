// Renders server-sanitized SVG markup inline (scaled to fill its container).
export default function SafeSvg({
  svg,
  className = "",
}: {
  svg: string
  className?: string
}) {
  return (
    <div
      className={
        "[&_svg]:block [&_svg]:w-full [&_svg]:h-auto [&_svg]:max-w-full " +
        className
      }
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  )
}