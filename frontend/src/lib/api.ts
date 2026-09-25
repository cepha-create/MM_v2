// Central API client wrapper (interceptor).

//

// EVERY authenticated request to an Edge Function must go through this module.

// It provides two guarantees:

//

//   1. Auth: attaches the user's Bearer token automatically.

//   2. Global subscription handling: catches `school_suspended` in ONE place,

//      signs the user out, and redirects to the Service Unavailable screen —

//      no per-request handling anywhere.

import { supabase } from "./supabase"

import { ApiError, toApiError } from "./apiErrors"

/** Normalised payload the backend returns for a successful Edge Function call. */

interface ApiResult<T> {
  data: T | null

  error: ApiError | null
}

const BASE_URL = import.meta.env.VITE_SUPABASE_URL as string

const FUNCTIONS_BASE = `${BASE_URL}/functions/v1`

const ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string

// ---------------------------------------------------------------------------

// Global suspension hook

// ---------------------------------------------------------------------------

// App registers a single callback here. When ANY request comes back with

// `school_suspended`, we run it exactly once (sign out + show the screen).

// Using a plain module-level slot keeps this framework-agnostic and trivial.

let onSchoolSuspended: (() => void) | null = null

let suspensionHandled = false

function handleSchoolSuspended(): void {
  if (suspensionHandled) return // only once per session

  suspensionHandled = true

  // Fire-and-forget; we never await this from the request path.

  void supabase.auth.signOut()

  onSchoolSuspended?.()
}

/** App calls this once to register what happens on school suspension. */

export function setOnSchoolSuspended(callback: () => void): void {
  onSchoolSuspended = callback
}

/** Reset the once-only latch (mainly used when signing out normally). */

export function resetSuspensionHandled(): void {
  suspensionHandled = false
}

// ---------------------------------------------------------------------------

// Core request helper

// ---------------------------------------------------------------------------

/**
 * Fetch a protected Edge Function and parse the response.
 * Returns `{ data, error }` — call sites own the null/undefined handling.
 */

export async function apiFetch<T>(
  path: string,

  options: {
    method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"

    body?: unknown

    headers?: Record<string, string>
  } = {},
): Promise<ApiResult<T>> {
  const { method = "GET", body, headers = {} } = options

  const {
    data: { session },
  } = await supabase.auth.getSession()

  // No session -> nothing to authorise. This is a programming/UX error which

  // we surface as an "unauthorized" ApiError rather than a network confusion.

  if (!session) {
    return {
      data: null,
      error: new ApiError("unauthorized", "Not signed in.", 401),
    }
  }

  const requestHeaders: Record<string, string> = {
    "Content-Type": "application/json",

    Authorization: `Bearer ${session.access_token}`,

    ...headers,
  }

  let response: Response

  try {
    response = await fetch(`${FUNCTIONS_BASE}/${path}`, {
      method,

      headers: requestHeaders,

      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch {
    // fetch threw -> network error (offline, DNS, CORS failure).

    return {
      data: null,
      error: new ApiError("network", "Can't reach the server right now.", 0),
    }
  }

  let json: unknown = null

  try {
    json = await response.json()
  } catch {
    // Non-JSON response (e.g. a proxy error page).

    if (!response.ok) {
      return {
        data: null,
        error: new ApiError(
          "internal_error",
          "Unexpected server response.",
          response.status,
        ),
      }
    }
  }

  // Success path: 2xx. Return the parsed payload as `data`.

  if (response.ok) {
    return { data: json as T, error: null }
  }

  // Error path: parse the structured `{ error, code, message }` body.

  const error = toApiError(json ?? {}, response.status)

  if (error.code === "school_suspended") {
    handleSchoolSuspended()
  }

  return { data: null, error }
}

/**
 * POST to a public Edge Function WITHOUT requiring an existing session.
 *
 * Registration (`signup`) is the main use case: a brand-new visitor has no
 * session yet, so `apiFetch` (which bails to `unauthorized` when anonymous)
 * is the wrong tool. The client still sends the anon key so the function's
 * `verify_jwt` gate passes. Returns the same `{ data, error }` shape.
 */

export async function publicPost<T>(
  path: string,

  body: unknown,
): Promise<ApiResult<T>> {
  let response: Response

  try {
    response = await fetch(`${FUNCTIONS_BASE}/${path}`, {
      method: "POST",

      headers: {
        "Content-Type": "application/json",

        apikey: ANON_KEY,

        Authorization: `Bearer ${ANON_KEY}`,
      },

      body: JSON.stringify(body ?? {}),
    })
  } catch {
    return {
      data: null,
      error: new ApiError("network", "Can't reach the server right now.", 0),
    }
  }

  let json: unknown = null

  try {
    json = await response.json()
  } catch {
    if (!response.ok) {
      return {
        data: null,
        error: new ApiError(
          "internal_error",
          "Unexpected server response.",
          response.status,
        ),
      }
    }
  }

  if (response.ok) {
    return { data: json as T, error: null }
  }

  const error = toApiError(json ?? {}, response.status)

  if (error.code === "school_suspended") {
    handleSchoolSuspended()
  }

  return { data: null, error }
}

// ---------------------------------------------------------------------------

// Streaming tutor call (SSE)

// ---------------------------------------------------------------------------

export interface TutorStreamMeta {
  chat_id: string

  subject: string

  grade: string

  sources: {
    grade: string | null
    subject: string | null
    strand: string
    sub_strand: string | null
    objective: string
    source_url: string | null
    source_name: string | null
    similarity: number
  }[]

  suggestions: string[]

  illustration_pending: boolean

  context_available: boolean
}

/**
 * POST to the tutor Edge Function and stream the reply as SSE events.
 * onMeta fires once with the lead metadata; onDelta fires per token.
 * Resolves with the final assistant message id (or null).
 */

export async function streamTutor(
  body: unknown,

  handlers: {
    onMeta: (meta: TutorStreamMeta) => void

    onDelta: (delta: string) => void
  },
): Promise<{ message_id: string | null }> {
  const {
    data: { session },
  } = await supabase.auth.getSession()

  if (!session) {
    throw new ApiError("unauthorized", "Not signed in.", 401)
  }

  const response = await fetch(`${FUNCTIONS_BASE}/tutor`, {
    method: "POST",

    headers: {
      "Content-Type": "application/json",

      Authorization: `Bearer ${session.access_token}`,
    },

    body: JSON.stringify(body ?? {}),
  })

  if (!response.ok) {
    let json: unknown = null

    try {
      json = await response.json()
    } catch {
      /* ignore */
    }

    const error = toApiError(json ?? {}, response.status)

    if (error.code === "school_suspended") handleSchoolSuspended()

    throw error
  }

  if (!response.body) {
    throw new ApiError("network", "Can't reach the server right now.", 0)
  }

  const reader = response.body.getReader()

  const decoder = new TextDecoder()

  let buffer = ""

  let messageId: string | null = null

  try {
    while (true) {
      const { done, value } = await reader.read()

      if (done) break

      buffer += decoder.decode(value, { stream: true })

      let idx: number

      while ((idx = buffer.indexOf("\n\n")) >= 0) {
        const raw = buffer.slice(0, idx).trim()

        buffer = buffer.slice(idx + 2)

        if (!raw.startsWith("data:")) continue

        const payload = raw.slice(5).trim()

        if (!payload) continue

        let ev: { type?: string }

        try {
          ev = JSON.parse(payload)
        } catch {
          continue
        }

        if (ev.type === "meta") {
          handlers.onMeta(ev as unknown as TutorStreamMeta)
        } else if (ev.type === "delta") {
          const d = (ev as { delta?: string }).delta

          if (d) handlers.onDelta(d)
        } else if (ev.type === "done") {
          messageId = (ev as { message_id?: string | null }).message_id ?? null
        } else if (ev.type === "error") {
          throw new ApiError(
            "internal_error",

            (ev as { message?: string }).message ??
              "Could not generate a response.",

            500,
          )
        }
      }
    }
  } finally {
    try {
      reader.releaseLock()
    } catch {
      /* noop */
    }
  }

  return { message_id: messageId }
}

// ---------------------------------------------------------------------------

// Generate Quiz helpers

// ---------------------------------------------------------------------------

export interface QuizOptions {
  subjects: string[]

  grades: string[]

  /** Per-grade subjects: byGrade[grade] => string[] */
  byGrade: Record<string, string[]>

  /** Per-grade, per-subject strands: strands[grade][subject] => string[] */
  strands: Record<string, Record<string, string[]>>
}

export interface QuizQuestion {
  q: string

  options: string[]

  answer: number

  explanation: string
}

export interface GeneratedQuiz {
  variant_id: string

  strand: string

  questions: QuizQuestion[]

  cached?: boolean
}

/** Fetch the available subjects/grades/strands for the Generate Quiz flow. */

export async function getQuizOptions(): Promise<QuizOptions> {
  const { data, error } = await api.get<QuizOptions>("quiz-options")

  if (error) throw error

  if (!data)
    throw new ApiError("internal_error", "No quiz options returned.", 500)

  return data
}

export interface QuizCompletion {
  attempt_id: string
  score: number
  total: number
  percentage: number
}

export async function completeQuiz(
  variantId: string,
  answers: (number | null)[],
): Promise<QuizCompletion> {
  const { data, error } = await api.post<QuizCompletion>("complete-quiz", {
    variant_id: variantId,
    answers,
  })

  if (error) throw error
  if (!data) {
    throw new ApiError("internal_error", "Could not save quiz attempt.", 500)
  }
  return data
}

/** Ask the backend to generate a quiz for a (grade, subject, strand). */

export async function generateQuiz(
  grade: string,

  subject: string,

  strand: string,

  count = 10,
): Promise<GeneratedQuiz> {
  const { data, error } = await api.post<GeneratedQuiz>("generate-quiz", {
    grade,

    subject,

    strand,

    count,
  })

  if (error) throw error

  if (!data || !data.questions || data.questions.length === 0) {
    throw new ApiError(
      "internal_error",
      "The quiz generator returned no questions.",
      500,
    )
  }

  return data
}

// ---------------------------------------------------------------------------

// Small typed convenience helpers

// ---------------------------------------------------------------------------

export const api = {
  get<T,>(path: string, headers?: Record<string, string>) {
    return apiFetch<T>(path, { method: "GET", headers })
  },

  post<T,>(path: string, body: unknown, headers?: Record<string, string>) {
    return apiFetch<T>(path, { method: "POST", body, headers })
  },
} as const
