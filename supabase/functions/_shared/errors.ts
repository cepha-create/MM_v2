// Central, documented error codes shared by every Edge Function.
// The frontend (`src/lib/apiErrors.ts`) maps these exact strings to UI copy.

export type ApiErrorCode =
  | "invalid_school_code"
  | "school_suspended"
  | "invalid_admission_number"
  | "admission_number_used"
  | "email_taken"
  | "unauthorized"
  | "bad_request"
  | "not_found"
  | "internal_error";

import { jsonResponse } from "./http.ts";

/** Return a structured error body in the shape the frontend expects. */
export function apiError(
  code: ApiErrorCode,
  message: string,
  status = 400,
): Response {
  return jsonResponse(
    { error: true, code, message },
    status,
  );
}