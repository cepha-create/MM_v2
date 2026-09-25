import { loadRootEnv } from "../lib/env.mjs";
import { getRows } from "../lib/rag.mjs";
loadRootEnv(import.meta.url);
const rows = await getRows("raw_notes", "grade=eq.Grade%207&select=subject,is_processed");
const bySub = {};
for (const r of rows) {
  bySub[r.subject] = bySub[r.subject] || { total: 0, processed: 0 };
  bySub[r.subject].total++;
  if (r.is_processed) bySub[r.subject].processed++;
}
for (const [k, v] of Object.entries(bySub)) console.log(`${k}: ${v.processed}/${v.total} processed`);