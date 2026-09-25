// Auth operations used by the UI.
//
//  * signUp      -> POSTs to the `signup` Edge Function, which validates the
//                   school + admission number and creates the account. Throws
//                   an ApiError whose `.code` matches the backend error codes.
//  * login       -> Supabase sign-in with email/password (standard sessions,
//                   NO single-device enforcement).
//  * logout      -> Ends the local session.
//  * resetPassword -> Supabase's built-in password reset email flow.
//  * fetchMe     -> Calls the protected `/me` endpoint (also surfaces an early
//                   subscription check on app startup).

import { supabase } from "./supabase";
import { api, publicPost } from "./api";
import { ApiError, toApiError } from "./apiErrors";

export interface SignUpInput {
  name: string;
  email: string;
  password: string;
  grade: string;
  schoolCode: string;
  admissionNumber: string;
}

export interface MeResult {
  user: { id: string; email: string | null };
  profile: {
    user_id: string;
    school_id: string;
    full_name: string;
    grade: string;
  };
  school: { school_id: string; school_code: string; name: string };
}

/** Create an account via the signup Edge Function. Throws ApiError on failure. */
export async function signUp(input: SignUpInput): Promise<void> {
  // signup is a PUBLIC endpoint — a brand-new visitor has no session, so use
  // publicPost (session-less) instead of api.post (which requires a session).
  const { data, error } = await publicPost<{ user: unknown }>("signup", input);
  if (error) throw error;
  if (!data) throw new ApiError("internal_error", "Empty signup response.", 500);
}

/** Sign in with email + password. Returns true on success. */
export async function login(email: string, password: string): Promise<boolean> {
  const { error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });
  if (error) {
    // Localise common Supabase auth errors.
    throw new ApiError(
      error.code === "invalid_credentials" ? "bad_request" : "internal_error",
      "Invalid email or password.",
      400,
    );
  }
  return true;
}

/** End the current session. */
export async function logout(): Promise<void> {
  await supabase.auth.signOut();
}

/** Trigger Supabase's password-reset email. */
export async function resetPassword(email: string): Promise<void> {
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${window.location.origin}/reset-password`,
  });
  if (error) throw toApiError(error, 400);
}

/** Fetch the logged-in user's profile + school. Throws ApiError on failure. */
export async function fetchMe(): Promise<MeResult> {
  const { data, error } = await api.get<MeResult>("me");
  if (error) throw error;
  if (!data) throw new ApiError("internal_error", "Empty /me response.", 500);
  return data;
}