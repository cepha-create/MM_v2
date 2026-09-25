// Typed error model for the whole frontend.
//
// The backend returns `{ error: true, code, message }`. We parse those into a
// typed `ApiError`. The `code` field drives both the signup form's field-level
// errors and the global subscription-suspension handler.

export type ApiErrorCode =
  | "invalid_school_code"
  | "school_suspended"
  | "invalid_admission_number"
  | "admission_number_used"
  | "email_taken"
  | "unauthorized"
  | "bad_request"
  | "not_found"
  | "internal_error"
  | "network";

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;

  constructor(code: ApiErrorCode, message: string, status = 400) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

/** Turn any thrown value into an ApiError (network failures become "network"). */
export function toApiError(err: unknown, status = 500): ApiError {
  if (err instanceof ApiError) return err;

  // A structured error body coming from an Edge Function.
  if (
    typeof err === "object" &&
    err !== null &&
    typeof (err as { code?: unknown }).code === "string"
  ) {
    const candidate = (err as { code: string }).code;
    if (isKnownCode(candidate)) {
      return new ApiError(
        candidate,
        (err as { message?: string }).message ?? "Request failed.",
        (err as { status?: number }).status ?? status,
      );
    }
  }

  // Network-level failure (no response).
  return new ApiError("network", "Can't reach the server right now.", 0);
}

function isKnownCode(code: string): code is ApiErrorCode {
  const known = new Set<ApiErrorCode>([
    "invalid_school_code",
    "school_suspended",
    "invalid_admission_number",
    "admission_number_used",
    "email_taken",
    "unauthorized",
    "bad_request",
    "not_found",
    "internal_error",
    "network",
  ]);
  return known.has(code as ApiErrorCode);
}
