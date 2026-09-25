/**
 * End-to-end test against the LIVE deployed Edge Functions + database.
 *
 * This exercises the REAL deployed `signup` and `me` Edge Functions, plus the
 * Supabase Auth + Postgres layers — the full stack. It:
 *   1. Seeds a test school + admission number (service role).
 *   2. Calls the deployed `signup` function (anon) to create a real account.
 *   3. Signs the user in and calls the deployed `me` function → expects profile.
 *   4. Asserts signup error codes: invalid school, used admission, email taken.
 *   5. Suspends the school and verifies `me` returns school_suspended.
 *   6. Cleans up (deletes user, school, admission).
 *
 * Reads SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY from scripts/.env and the anon
 * key from frontend/.env.
 *
 * Run: node scripts/auth/e2e-deployed.mjs
 */

import { loadRootEnv, loadEnvFile } from "../lib/env.mjs";
loadRootEnv(import.meta.url);
loadEnvFile(new URL("../../frontend/.env", import.meta.url));

const BASE = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const SRK = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ANON = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
if (!BASE || !SRK || !ANON) {
  console.error("Missing SUPABASE_URL / SERVICE_ROLE_KEY / ANON key.");
  process.exit(1);
}

const srH = { apikey: SRK, Authorization: `Bearer ${SRK}`, "Content-Type": "application/json" };
const anonH = { apikey: ANON, Authorization: `Bearer ${ANON}`, "Content-Type": "application/json" };

let failures = 0;
function check(name, actual, expected) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  if (pass) console.log(`  ✅ ${name}`);
  else { failures++; console.log(`  ❌ ${name}\n     expected: ${JSON.stringify(expected)}\n     actual:   ${JSON.stringify(actual)}`); }
}

async function callFunction(name, body, authToken = ANON) {
  const res = await fetch(`${BASE}/functions/v1/${name}`, {
    method: "POST",
    headers: { apikey: ANON, Authorization: `Bearer ${authToken}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json };
}

async function deleteUserByEmail(email) {
  const res = await fetch(`${BASE}/auth/v1/admin/users?email=${encodeURIComponent(email)}`, { headers: srH });
  const { users } = await res.json();
  for (const u of users ?? []) await fetch(`${BASE}/auth/v1/admin/users/${u.id}`, { method: "DELETE", headers: srH });
}

const SCHOOL = "E2E01";
const ADM = "E2E001";
const ADM2 = "E2E002";
const EMAIL = `e2e+${Date.now()}@mwalimutest.local`;
const PASSWORD = "password123";

async function main() {
  console.log("── E2E against deployed functions ──\n");

  // Seed school + admission (service role).
  await fetch(`${BASE}/rest/v1/schools?school_code=eq.${SCHOOL}`, { method: "DELETE", headers: srH });
  await deleteUserByEmail(EMAIL);
  const ins = await fetch(`${BASE}/rest/v1/schools`, {
    method: "POST", headers: { ...srH, Prefer: "return=representation" },
    body: JSON.stringify({ school_code: SCHOOL, name: "E2E School", subscription_status: "active", slots_purchased: 5 }),
  });
  const school = (await ins.json())[0];
  const schoolId = school.school_id;
  await fetch(`${BASE}/rest/v1/admission_numbers`, {
    method: "POST", headers: srH,
    body: JSON.stringify({ admission_number: ADM, school_id: schoolId }),
  });
  await fetch(`${BASE}/rest/v1/admission_numbers`, {
    method: "POST", headers: srH,
    body: JSON.stringify({ admission_number: ADM2, school_id: schoolId }),
  });
console.log("1) Happy-path signup via deployed function");
  let r = await callFunction("signup", {
    name: "E2E User", email: EMAIL, password: PASSWORD, grade: "Grade 9",
    schoolCode: SCHOOL, admissionNumber: ADM,
  });
  check("status 201", r.status, 201);
  check("user id present", typeof r.json?.user?.id, "string");
  const userId = r.json?.user?.id;

  console.log("2) Error codes from deployed function");
  r = await callFunction("signup", { name: "X", email: "x@y.z", password: "p", grade: "Grade 9", schoolCode: "NOPE", admissionNumber: "A" });
  check("invalid_school_code", r.json?.code, "invalid_school_code");

  r = await callFunction("signup", { name: "X", email: "x@y.z", password: PASSWORD, grade: "Grade 9", schoolCode: SCHOOL, admissionNumber: "NOPE" });
  check("invalid_admission_number", r.json?.code, "invalid_admission_number");

  r = await callFunction("signup", { name: "X", email: "x2@y.z", password: PASSWORD, grade: "Grade 9", schoolCode: SCHOOL, admissionNumber: ADM });
  check("admission_number_used", r.json?.code, "admission_number_used");

  r = await callFunction("signup", { name: "X", email: EMAIL, password: PASSWORD, grade: "Grade 9", schoolCode: SCHOOL, admissionNumber: ADM2 });
  check("email_taken", r.json?.code, "email_taken");

  console.log("3) Login + /me returns profile");
  const lr = await fetch(`${BASE}/auth/v1/token?grant_type=password`, {
    method: "POST", headers: { apikey: ANON, "Content-Type": "application/json" },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  });
  const login = await lr.json();
  const token = login.access_token;
  check("login ok", typeof token, "string");

  r = await callFunction("me", {}, token);
  check("me status 200", r.status, 200);
  check("me email", r.json?.user?.email, EMAIL);
  check("me school code", r.json?.school?.school_code, SCHOOL);
  check("me profile name", r.json?.profile?.full_name, "E2E User");

  console.log("4) Suspension cuts off via /me");
  await fetch(`${BASE}/rest/v1/schools?school_id=eq.${schoolId}`, {
    method: "PATCH", headers: srH, body: JSON.stringify({ subscription_status: "suspended" }),
  });
  r = await callFunction("me", {}, token);
  check("school_suspended", r.json?.code, "school_suspended");
  check("403 status", r.status, 403);

  // ---- cleanup ----
  console.log("\n── Cleanup ──");
  await fetch(`${BASE}/rest/v1/admission_numbers?admission_number=eq.${ADM}&school_id=eq.${schoolId}`,
    { method: "DELETE", headers: srH });
  await fetch(`${BASE}/rest/v1/schools?school_id=eq.${schoolId}`, { method: "DELETE", headers: srH });
  await deleteUserByEmail(EMAIL);
  console.log("cleaned up.\n");

  console.log(failures === 0 ? "ALL E2E CHECKS PASSED ✅" : `${failures} E2E CHECK(S) FAILED ❌`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });