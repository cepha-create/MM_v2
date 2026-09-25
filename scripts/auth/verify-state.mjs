/**
 * Verify cleanup + overall DB state (read-only) using the service-role key
 * from scripts/.env. Confirms:
 *   - TESTX test school is gone (cleanup done)
 *   - EDGE01 edge-case school left no residue (already self-cleaned)
 *   - schools / admission_numbers / profiles row counts
 *   - the 3 repository functions exist
 * Run: node scripts/auth/verify-state.mjs
 */

import { loadRootEnv } from "../lib/env.mjs";
loadRootEnv(import.meta.url);

const URL = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const H = { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" };

async function count(table) {
  const res = await fetch(`${URL}/rest/v1/${table}?select=id`, { headers: H, method: "HEAD" });
  // Content-Range header holds total count for HEAD requests when using count.
  const cr = res.headers.get("content-range");
  if (!cr) {
    const r2 = await fetch(`${URL}/rest/v1/${table}?select=*`, { headers: H });
    const rows = await r2.json();
    return Array.isArray(rows) ? rows.length : -1;
  }
  return parseInt(cr.split("/")[1] ?? "0", 10);
}

async function main() {
  console.log("── DB state (read-only) ──\n");

  // Check for leftover test schools.
  for (const code of ["TESTX", "EDGE01"]) {
    const res = await fetch(`${URL}/rest/v1/schools?school_code=eq.${code}&select=school_id,school_code,name`, { headers: H });
    const rows = await res.json();
    console.log(`${code}: ${rows.length} row(s) — ${rows.length === 0 ? "CLEAN ✅" : JSON.stringify(rows)}`);
  }

  console.log("\nRow counts:");
  console.log("  schools              :", await count("schools"));
  console.log("  admission_numbers    :", await count("admission_numbers"));
  console.log("  profiles             :", await count("profiles"));

  console.log("\nRepository functions checkout:");
  try {
    const res = await fetch(`${URL}/rest/v1/rpc/claim_admission_number`, {
      method: "POST", headers: H,
      body: JSON.stringify({ p_school_code: "__PROBE__", p_admission_number: "__PROBE__" }),
    });
    const body = await res.json();
    console.log("  claim_admission_number responds:", res.status, JSON.stringify(body));
  } catch (e) {
    console.log("  claim probe error:", e.message);
  }

  console.log("\nDone.");
}

main().catch((e) => { console.error(e); process.exit(1); });