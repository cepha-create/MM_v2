/**
 * Bulk import admission numbers from a CSV into the `admission_numbers` table.
 *
 * Converts the Excel/PDF rosters schools send you into rows. For each row it:
 *   1. Looks up the school by `school_code`.
 *   2. Skips (and counts) unknown school codes.
 *   3. Upserts the (admission_number, school_id) pair, ignoring duplicates.
 *
 * Pure Node (18+) — no dependencies. Talks to Supabase via global fetch using
 * the service-role key (bypasses RLS; admin use only).
 *
 * Usage (reads SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY from scripts/.env):
 *   node scripts/auth/import-admission-numbers.mjs --file data/school-a.csv
 *
 * Optional custom column headers:
 *   node scripts/auth/import-admission-numbers.mjs \
 *     --file data/roster.csv --schoolColumn CODE --admissionColumn "ADM NO"
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadRootEnv } from "../lib/env.mjs";
loadRootEnv(import.meta.url);

// ---- minimal CLI arg parser (no dependency) ----
function parseArgs(argv) {
  const values = { file: null, schoolColumn: "school_code", admissionColumn: "admission_number" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--file" || a === "-f") values.file = argv[++i];
    else if (a === "--schoolColumn") values.schoolColumn = argv[++i];
    else if (a === "--admissionColumn") values.admissionColumn = argv[++i];
  }
  return values;
}
// ---- minimal CSV parser (handles quoted fields + newlines in quotes) ----
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else {
      field += char;
    }
  }
  // last field if the file doesn't end with a newline
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((c) => c.trim() !== "")) rows.push(row);
  }
  return rows;
}

async function main() {
  const values = parseArgs(process.argv.slice(2));

  const filePath = values.file ? resolve(values.file) : null;
  if (!filePath) {
    console.error("Provide a CSV file: --file path/to/file.csv");
    process.exit(1);
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY env vars.");
    process.exit(1);
  }

  const H = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    "Content-Type": "application/json",
  };

  const text = readFileSync(filePath, "utf8");
  const rows = parseCsv(text);
  if (rows.length === 0) {
    console.log("No rows found.");
    return;
  }

  const header = rows[0].map((h) => h.trim());
  const schoolCol = values.schoolColumn ?? "school_code";
  const admissionCol = values.admissionColumn ?? "admission_number";
  if (!header.includes(schoolCol) || !header.includes(admissionCol)) {
    console.error(
      `CSV must contain columns "${schoolCol}" and "${admissionCol}". Found: ${header.join(", ")}`,
    );
    process.exit(1);
  }
  const schoolIdx = header.indexOf(schoolCol);
  const admissionIdx = header.indexOf(admissionCol);

  const dataRows = rows.slice(1);

  // Dedupe (code, admission) pairs within the file.
  const seen = new Set();
  const pending = [];
  for (const r of dataRows) {
    const schoolCode = (r[schoolIdx] ?? "").trim().toUpperCase();
    const admission = (r[admissionIdx] ?? "").trim();
    if (!schoolCode || !admission) continue;
    const key = `${schoolCode}|${admission}`;
    if (seen.has(key)) continue;
    seen.add(key);
    pending.push({ school_code: schoolCode, admission_number: admission });
  }
// Resolve all school codes present in the file in one query.
  const codes = [...new Set(pending.map((p) => p.school_code))];
  const res = await fetch(
    `${supabaseUrl}/rest/v1/schools?school_code=in.(${codes.join(",")})&select=school_id,school_code`,
    { headers: H },
  );
  if (!res.ok) {
    console.error("Failed to load schools:", await res.text());
    process.exit(1);
  }
  const schools = await res.json();
  const codeToId = new Map();
  for (const s of schools ?? []) codeToId.set(s.school_code, s.school_id);

  const missingSchools = new Set();
  const toInsert = [];

  for (const p of pending) {
    const schoolId = codeToId.get(p.school_code);
    if (!schoolId) {
      missingSchools.add(p.school_code);
      continue;
    }
    toInsert.push({ admission_number: p.admission_number, school_id: schoolId });
  }

  // Insert, ignoring rows already present (composite PK dedupe).
  const insertRes = await fetch(
    `${supabaseUrl}/rest/v1/admission_numbers?on_conflict=admission_number,school_id`,
    {
      method: "POST",
      headers: { ...H, Prefer: "resolution=ignore-duplicates" },
      body: JSON.stringify(toInsert),
    },
  );
  if (!insertRes.ok) {
    console.error("Insert failed:", await insertRes.text());
    process.exit(1);
  }

  // Summary
  console.log("── Import summary ─────────────────────────────");
  console.log(`Total CSV rows (excl. header): ${dataRows.length}`);
  console.log(`Unique (code, admission) pairs: ${pending.length}`);
  console.log(`Inserted / already present:    ${toInsert.length}`);
  console.log(`Missing school codes:          ${missingSchools.size}`);
  for (const code of missingSchools) console.log(`   - ${code}  (unknown code)`);
  console.log("───────────────────────────────────────────────");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});