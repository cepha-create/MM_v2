/**
 * Edge-case verification harness (against the LIVE MM_v2 database).
 *
 * Uses the service-role key from scripts/.env and talks to Supabase's REST
 * endpoints directly (no SDK, no CLI) so it runs anywhere Node 18+ is present.
 *
 * Exercises the DB-backed edge cases that don't need the Edge Functions to be
 * deployed:
 *   1. claim_admission_number  -> invalid_school_code
 *   2. claim_admission_number  -> invalid_admission_number
 *   3. claim_admission_number  -> school_suspended
 *   4. claim_admission_number  -> admission_number_used (double claim)
 *   5. release -> re-claim works (compensation path)
 *   6. finalize against a REAL created auth user (FK integrity, happy path)
 *
 * It creates its own test data (school EDGE01 + auth user) and cleans up after
 * itself, so it's safe to re-run.
 *
 * Run:   node scripts/auth/edge-cases.mjs
 */

import { loadRootEnv } from "../lib/env.mjs";
loadRootEnv(import.meta.url);

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error("Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY in scripts/.env");
  process.exit(1);
}

const HEADERS = {
  apikey: SERVICE_KEY,
  Authorization: `Bearer ${SERVICE_KEY}`,
  "Content-Type": "application/json",
};

let failures = 0;
function check(name, actual, expected) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  if (pass) {
    console.log(`  ✅ ${name}`);
  } else {
    failures++;
    console.log(`  ❌ ${name}\n     expected: ${JSON.stringify(expected)}\n     actual:   ${JSON.stringify(actual)}`);
  }
}

async function rpc(fn, payload) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: HEADERS,
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  // 2xx is success. 204 (void return) has an empty body -> treat as null.
  if (res.ok) {
    if (!text) return null;
    try { return JSON.parse(text); } catch { return text; }
  }
  return { __httpError: res.status, __body: text };
}
// ---- cleanup real auth user created during previous run (if left over) ----
async function deleteUserByEmail(email) {
  try {
    const res = await fetch(
      `${SUPABASE_URL}/auth/v1/admin/users?email=${encodeURIComponent(email)}`,
      { headers: HEADERS },
    );
    const { users } = await res.json();
    for (const u of users ?? []) {
      await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${u.id}`, {
        method: "DELETE",
        headers: HEADERS,
      });
    }
  } catch { /* ignore */ }
}

async function main() {
  const SCHOOL = "EDGE01";
  const ADM = "E0001";
  const EMAIL = `edge+${Date.now()}@mwalimutest.local`;

  console.log("── Edge-case verification (live DB) ──\n");

  // Delete any leftover EDGE01 school from a prior run.
  await fetch(`${SUPABASE_URL}/rest/v1/schools?school_code=eq.EDGE01`, {
    method: "DELETE",
    headers: HEADERS,
  });

  // Create test school.
  const ins = await fetch(`${SUPABASE_URL}/rest/v1/schools`, {
    method: "POST",
    headers: { ...HEADERS, Prefer: "return=representation" },
    body: JSON.stringify({
      school_code: SCHOOL,
      name: "Edge School",
      subscription_status: "active",
      slots_purchased: 10,
    }),
  });
  const school = (await ins.json())[0];
  const schoolId = school.school_id;

  // Seed an admission number.
  await fetch(`${SUPABASE_URL}/rest/v1/admission_numbers`, {
    method: "POST",
    headers: HEADERS,
    body: JSON.stringify({ admission_number: ADM, school_id: schoolId }),
  });

  // ---- 1) Unknown school code ----
  console.log("1) Unknown school code");
  let r = await rpc("claim_admission_number", { p_school_code: "NOPE", p_admission_number: ADM });
  check("invalid_school_code", r.code, "invalid_school_code");

  // ---- 2) Unknown admission number (right school) ----
  console.log("2) Unknown admission number");
  r = await rpc("claim_admission_number", { p_school_code: SCHOOL, p_admission_number: "ZZZ" });
  check("invalid_admission_number", r.code, "invalid_admission_number");

  // ---- 3) Happy-path claim ----
  console.log("3) First claim succeeds");
  r = await rpc("claim_admission_number", { p_school_code: SCHOOL, p_admission_number: ADM });
  check("ok true", r.ok, true);
  check("school_id returned", r.school_id, schoolId);

  // ---- 4) Double claim -> used ----
  console.log("4) Second claim rejected (used)");
  r = await rpc("claim_admission_number", { p_school_code: SCHOOL, p_admission_number: ADM });
  check("admission_number_used", r.code, "admission_number_used");

  // ---- 5) Release -> re-claim (compensation path) ----
  console.log("5) Release then re-claim");
  r = await rpc("release_admission_number", { p_school_id: schoolId, p_admission_number: ADM });
  check("release ok", r, null);
  r = await rpc("claim_admission_number", { p_school_code: SCHOOL, p_admission_number: ADM });
  check("re-claim ok", r.ok, true);

  // ---- 6) Suspended school ----
  console.log("6) Suspended school");
  await fetch(`${SUPABASE_URL}/rest/v1/schools?school_id=eq.${schoolId}`, {
    method: "PATCH",
    headers: HEADERS,
    body: JSON.stringify({ subscription_status: "suspended" }),
  });
  r = await rpc("claim_admission_number", { p_school_code: SCHOOL, p_admission_number: ADM });
  check("school_suspended", r.code, "school_suspended");

  // Re-activate.
  await fetch(`${SUPABASE_URL}/rest/v1/schools?school_id=eq.${schoolId}`, {
    method: "PATCH",
    headers: HEADERS,
    body: JSON.stringify({ subscription_status: "active" }),
  });

  // ---- 7) Finalize with a REAL auth user (referential integrity) ----
  console.log("7) Finalize with a real auth user");
  r = await rpc("release_admission_number", { p_school_id: schoolId, p_admission_number: ADM });
  r = await rpc("claim_admission_number", { p_school_code: SCHOOL, p_admission_number: ADM });

  const created = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: "POST",
    headers: HEADERS,
    body: JSON.stringify({ email: EMAIL, password: "password123", email_confirm: true }),
  });
  const createdUser = await created.json();
  const userId = createdUser.id;

  r = await rpc("finalize_admission_number", {
    p_school_id: schoolId,
    p_admission_number: ADM,
    p_user_id: userId,
  });
  check("finalize ok", r, null);

  // Verify the admission row is bound.
  const verified = await fetch(
    `${SUPABASE_URL}/rest/v1/admission_numbers?admission_number=eq.${ADM}&school_id=eq.${schoolId}&select=is_used,used_by_user_id`,
    { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` } },
  );
  const row = (await verified.json())[0];
  check("is_used true", row.is_used, true);
  check("used_by_user_id set", row.used_by_user_id, userId);
// ---- cleanup ----
  console.log("\n── Cleanup ──");
  await fetch(
    `${SUPABASE_URL}/rest/v1/admission_numbers?admission_number=eq.${ADM}&school_id=eq.${schoolId}`,
    { method: "DELETE", headers: HEADERS },
  );
  await fetch(`${SUPABASE_URL}/rest/v1/schools?school_id=eq.${schoolId}`, {
    method: "DELETE",
    headers: HEADERS,
  });
  await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${userId}`, {
    method: "DELETE",
    headers: HEADERS,
  });
  await deleteUserByEmail(EMAIL);
  console.log("cleaned up test school, admission row, and auth user.\n");

  console.log(failures === 0 ? "ALL CHECKS PASSED ✅" : `${failures} CHECK(S) FAILED ❌`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});