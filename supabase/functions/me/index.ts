// me Edge Function
//
// Returns the authenticated user, their profile, and their school. Used by the
// frontend on startup / after login to (a) fetch profile data and (b) trigger
// an early subscription check. Wrapped by `withAuth`, so a suspended school
// receives `school_suspended` (403) for free — the frontend globally handles it.

import { withAuth } from "../_shared/auth.ts";
import { jsonResponse } from "../_shared/http.ts";

Deno.serve(
  withAuth(async ({ user, profile, school }) => {
    return jsonResponse({
      user: { id: user.id, email: user.email },
      profile,
      school: {
        school_id: school.school_id,
        school_code: school.school_code,
        name: school.name,
      },
    });
  }),
);