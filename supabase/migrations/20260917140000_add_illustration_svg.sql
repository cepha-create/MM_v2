-- Store LLM-generated, sanitized SVG diagrams instead of Flux JPEGs.
alter table public.generated_illustrations
  add column if not exists svg_markup text;