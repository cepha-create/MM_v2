// Authentication + subscription middleware.
//
// Every protected Edge Function wraps its handler with `withAuth`. This single
// choke-point:
//   1) Verifies the caller's JWT.
//   2) Loads their profile + school.
//   3) Rejects the request with `school_suspended` if the school is not active.
//
// Result: flipping `schools.subscription_status` to 'suspended' cuts off every
// user at that school on their *next* request — no per-user changes needed.

import { createAdminClient } from "./supabase.ts";
import { corsHeaders, preflight } from "./http.ts";
import { apiError } from "./errors.ts";

export interface AuthContext {
  user: {
    id: string;
    email?: string | null;
  };
  profile: {
    user_id: string;
    school_id: string;
    full_name: string;
    grade: string;
  };
  school: {
    school_id: string;
    school_code: string;
    name: string;
    subscription_status: "active" | "suspended" | "expired";
  };
  /** The raw request, so handlers can read the body. */
  req: Request;
}

export type AuthedHandler = (ctx: AuthContext) => Promise<Response>;

/**
 * Wraps a handler, injecting an authenticated + subscription-verified context.
 */
export function withAuth(handler: AuthedHandler) {
  return async (req: Request): Promise<Response> => {
    if (req.method === "OPTIONS") return preflight();

    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return apiError("unauthorized", "Missing or invalid token.", 401);
    }

    const token = authHeader.slice("Bearer ".length).trim();
    const supabase = createAdminClient();

    // 1) Verify the JWT (and that the user still exists).
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser(token);

    if (userError || !user) {
      return apiError("unauthorized", "Invalid or expired session.", 401);
    }

    // 2) Load profile + school in one request via a nested select.
    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("user_id, school_id, full_name, grade, school:schools(*)")
      .eq("user_id", user.id)
      .maybeSingle();

    if (profileError) {
      console.error("withAuth: profile lookup failed", profileError);
      return apiError("internal_error", "Something went wrong.", 500);
    }

    if (!profile) {
      // Valid auth user with no profile row (should not normally happen).
      return apiError("unauthorized", "Account profile not found.", 401);
    }

    const school = profile.school as AuthContext["school"];

    // 3) Subscription gate — the single point of enforcement.
    if (school.subscription_status !== "active") {
      return apiError(
        "school_suspended",
        "This school's access is currently suspended. Contact your school admin.",
        403,
      );
    }

    return handler({
      user: { id: user.id, email: user.email ?? null },
      profile: {
        user_id: profile.user_id,
        school_id: profile.school_id,
        full_name: profile.full_name,
        grade: profile.grade,
      },
      school,
      req,
    });
  };
}

// Export corsHeaders so children don't need a separate import for merging.
export { corsHeaders };