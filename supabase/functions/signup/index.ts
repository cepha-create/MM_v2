// signup Edge Function
//
// Handles the ONLY way to create an account. Validates in a strict order and
// returns typed error codes for the frontend:
//
//   invalid_school_code      -> school code not found
//   school_suspended         -> school not active
//   invalid_admission_number -> admission number not tied to this school
//   admission_number_used    -> already consumed
//   email_taken              -> email already registered
//
// Concurrency safety: the admission number is claimed atomically in Postgres
// (see 00005_signup_repository_functions.sql) so two simultaneous signups can
// never claim the same number. On any failure after a claim we roll it back so
// genuine students are never locked out.

import { createAdminClient } from "../_shared/supabase.ts";
import { preflight, jsonResponse } from "../_shared/http.ts";
import { apiError } from "../_shared/errors.ts";

const GRADES = [
  "Grade 7",
  "Grade 8",
  "Grade 9",
  "Form 1",
  "Form 2",
  "Form 3",
  "Form 4",
];

interface SignupBody {
  name: string;
  email: string;
  password: string;
  grade: string;
  schoolCode: string;
  admissionNumber: string;
}

function isSignupBody(value: unknown): value is SignupBody {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.name === "string" &&
    typeof v.email === "string" &&
    typeof v.password === "string" &&
    typeof v.grade === "string" &&
    typeof v.schoolCode === "string" &&
    typeof v.admissionNumber === "string"
  );
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return preflight();
  if (req.method !== "POST") {
    return apiError("bad_request", "Method not allowed.", 405);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError("bad_request", "Invalid JSON body.", 400);
  }

  if (!isSignupBody(body)) {
    return apiError("bad_request", "Missing required fields.", 400);
  }

  const { name, email, password, grade, schoolCode, admissionNumber } = body;

  // ---- Normalize before lookup (avoid duplicate rows from case diffs) ----
  const normalizedSchoolCode = schoolCode.trim().toUpperCase();
  const normalizedAdmission = admissionNumber.trim();
  const normalizedEmail = email.trim().toLowerCase();

  if (!GRADES.includes(grade)) {
    return apiError("bad_request", "Invalid grade.", 400);
  }

  const supabase = createAdminClient();

  // 1) Atomically claim the admission number (checks school + admission).
  const { data: claim, error: claimError } = await supabase.rpc(
    "claim_admission_number",
    {
      p_school_code: normalizedSchoolCode,
      p_admission_number: normalizedAdmission,
    },
  );

  if (claimError) {
    console.error("signup: claim failed", claimError);
    return apiError("internal_error", "Something went wrong.", 500);
  }

  const claimResult = claim as {
    ok: boolean;
    code?: string;
    school_id?: string;
  };

  if (!claimResult.ok) {
    const code = claimResult.code ?? "internal_error";
    const messageByCode: Record<string, string> = {
      invalid_school_code:
        "We couldn't find that school code. Check with your school admin.",
      school_suspended:
        "This school's access is currently unavailable. Contact your school admin.",
      invalid_admission_number:
        "That admission number isn't recognized for this school.",
      admission_number_used:
        "This admission number has already been used to create an account.",
    };
    return apiError(
      code as never,
      messageByCode[code] ?? "Something went wrong.",
      code === "school_suspended" ? 403 : 400,
    );
  }

  const schoolId = claimResult.school_id!;
  let createdUserId: string | null = null;
  try {
    // 2) Create the auth user (auto-confirmed so no email step is required).
    const { data: created, error: createErr } = await supabase.auth.admin
      .createUser({
        email: normalizedEmail,
        password,
        email_confirm: true,
        user_metadata: { full_name: name, grade },
      });

    if (createErr) {
      const emailTaken =
        createErr.code === "user_already_exists" ||
        /already been registered/i.test(createErr.message ?? "");

      if (emailTaken) {
        return apiError(
          "email_taken",
          "An account with this email already exists.",
          409,
        );
      }
      console.error("signup: createUser failed", createErr);
      return apiError("internal_error", "Could not create account.", 500);
    }

    createdUserId = created.user!.id;

    // 3) Insert the profile row.
    const { error: profileErr } = await supabase.from("profiles").insert({
      user_id: createdUserId,
      school_id: schoolId,
      full_name: name.trim(),
      grade,
    });

    if (profileErr) {
      console.error("signup: profile insert failed", profileErr);
      throw new Error("profile_insert_failed");
    }

    // 4) Bind the admission number to the new account (finalize the claim).
    await supabase.rpc("finalize_admission_number", {
      p_school_id: schoolId,
      p_admission_number: normalizedAdmission,
      p_user_id: createdUserId,
    });

    return jsonResponse(
      {
        user: {
          id: createdUserId,
          email: normalizedEmail,
          full_name: name.trim(),
          grade,
        },
      },
      201,
    );
  } catch (err) {
    // Compensation: undo anything partially completed so we never leak an
    // orphaned account or permanently consume an admission number.
    if (createdUserId) {
      try {
        await supabase.auth.admin.deleteUser(createdUserId);
      } catch (e) {
        console.error("signup: cleanup deleteUser failed", e);
      }
    }
    await supabase.rpc("release_admission_number", {
      p_school_id: schoolId,
      p_admission_number: normalizedAdmission,
    });

    if (err instanceof Error && err.message === "profile_insert_failed") {
      return apiError("internal_error", "Could not finish signup.", 500);
    }
    console.error("signup: unexpected failure", err);
    return apiError("internal_error", "Something went wrong.", 500);
  }
});
