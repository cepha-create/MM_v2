import { loadRootEnv } from "../lib/env.mjs";
import { getRows } from "../lib/rag.mjs";
loadRootEnv(import.meta.url);
const rows = await getRows("note_chunks", "select=subject,alignment_score");
const bySub = {};
let keep = 0, below = 0;
for (const r of rows) {
  bySub[r.subject] = (bySub[r.subject] || 0) + 1;
  if (r.alignment_score >= 0.7) keep++; else below++;
}
for (const [k, v] of Object.entries(bySub)) console.log(`  ${k}: ${v} chunks`);
console.log(`TOTAL ${rows.length} | >=0.7: ${keep} | <0.7 (stored, held): ${below}`);