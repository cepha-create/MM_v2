// Safe rendering guard for LLM-generated SVG. Diagrams are rendered inline on the
// frontend (dangerouslySetInnerHTML), so everything here is defensively stripped
// before it is ever stored or served.

const SAFE_TAGS = new Set([
  "svg", "g", "defs", "marker", "rect", "circle", "ellipse", "line",
  "polyline", "polygon", "path", "text", "tspan", "title", "desc",
  "stop", "linearGradient", "radialGradient", "clipPath", "mask",
  "style",
]);

const TAG_RE = /<(\/?)([a-zA-Z][\w:.-]*)((?:"[^"]*"|'[^']*'|[^'"<>])*?)(\/?)>/g;

/** Strip dangerous SVG features and return a single safe <svg>...</svg> (or ""). */
export function sanitizeSvg(raw: string): string {
  if (typeof raw !== "string") return "";

  const start = raw.indexOf("<svg");
  if (start === -1) return "";
  let out = raw.slice(start);

  // Remove processing instructions, comments, CDATA, doctypes.
  out = out.replace(/<\?[\s\S]*?\?>/g, "");
  out = out.replace(/<![ \t]*--[\s\S]*?--[ \t]*>/g, "");
  out = out.replace(/<!\[CDATA\[[\s\S]*?\]\]>/gi, "");

  // Remove dangerous blocks and elements.
  out = out.replace(/<script\b[\s\S]*?<\/script\s*>/gi, "");
  out = out.replace(/<script\b[^>]*\/?>/gi, "");
  out = out.replace(/<foreignObject\b[\s\S]*?<\/foreignObject\s*>/gi, "");
  out = out.replace(/<foreignObject\b[^>]*\/?>/gi, "");
  out = out.replace(/<image\b[^>]*\/?>/gi, "");
  out = out.replace(/<use\b[^>]*\/?>/gi, "");
  out = out.replace(/<a\b[\s\S]*?<\/a\s*>/gi, "");

  // Kill event handlers, URL-bearing attrs, and JS in attribute values.
  out = out.replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  out = out.replace(/\s(?:href|xlink:href|src|style)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  out = out.replace(/javascript\s*:/gi, "");
  out = out.replace(/vbscript\s*:/gi, "");
  out = out.replace(/expression\s*\(/gi, "");

  // Keep only a single top-level <svg>...</svg>.
  const end = out.lastIndexOf("</svg>");
  if (end === -1) return "";
  out = out.slice(0, end + "</svg>".length);

  if (out.length < 40 || out.length > 20000) return "";

  // Drop any tag not in the safe set (both open and close).
  out = out.replace(TAG_RE, (full: string, _close: string, name: string) =>
    SAFE_TAGS.has(name.toLowerCase()) ? full : "");

  return out;
}