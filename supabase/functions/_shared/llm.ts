// Shared OpenRouter chat-completions helper for Edge Functions.

//

// All LLM calls (tutor plan/generate, illustration topic-condensation, chat

// autotitle) go through here so we have one place for model selection, the

// JSON-object response mode, and consistent headers.

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"

const DEFAULT_MODEL = "openai/gpt-oss-120b"

export interface LlmMessage {
  role: string

  content: string
}

export interface LlmOptions {
  json?: boolean

  maxTokens?: number

  model?: string

  temperature?: number
}

/** Call OpenRouter (OpenAI-compatible). Returns the assistant content string. */

export async function llmChat(
  messages: LlmMessage[],

  opts: LlmOptions = {},
): Promise<string> {
  const key = Deno.env.get("OPENROUTER_API_KEY")

  if (!key) throw new Error("OPENROUTER_API_KEY not set")

  const model = opts.model ?? Deno.env.get("TUTOR_MODEL") ?? DEFAULT_MODEL

  const body: Record<string, unknown> = {
    model,

    messages,

    temperature: typeof opts.temperature === "number" ? opts.temperature : 0,

    stream: false,

    // Prefer Groq for speed. Llama-3.1-8b is Groq-hosted, fast, cheap, and
    // emits valid JSON reliably. allow_fallbacks keeps it working if Groq is
    // momentarily unavailable.
    provider: {
      sort: "throughput",

      order: ["Groq"],

      allow_fallbacks: true,
    },
  }

  if (opts.json) body.response_format = { type: "json_object" }

  if (opts.maxTokens) body.max_tokens = opts.maxTokens

  const res = await fetch(OPENROUTER_URL, {
    method: "POST",

    headers: {
      "Content-Type": "application/json",

      Authorization: `Bearer ${key}`,

      "HTTP-Referer": "https://mwalimumkononi.app/",

      "X-Title": "MwalimuMkononi",
    },

    body: JSON.stringify(body),
  })

  if (!res.ok) {
    const text = await res.text().catch(() => "")

    throw new Error(`OpenRouter ${res.status}: ${text.slice(0, 300)}`)
  }

  const data = await res.json()

  const msg = data?.choices?.[0]?.message

  let content: unknown = msg?.content

  // Providers (Groq + json_object) can return content as null/absent or as a

  // non-string (array/object). Coerce the best available value.

  if (typeof content !== "string") {
    if (typeof msg?.text === "string") content = msg.text
    else if (content != null) {
      try {
        content = JSON.stringify(content)
      } catch {
        content = null
      }
    }
  }

  if (typeof content !== "string" || content.trim() === "") {
    console.warn("llmChat: OpenRouter returned no usable content", data)
    throw new Error("OpenRouter returned no usable content")
  }

  return content as string
}

/**
 * Parse an LLM reply as JSON. Strips any markdown fences the model may add.
 * Returns null if it cannot be parsed.
 */

export function parseLlmJson<T>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T
  } catch {
    const match = raw.match(/\{[\s\S]*\}/)

    if (match) {
      try {
        return JSON.parse(match[0]) as T
      } catch {
        return null
      }
    }

    return null
  }
}

/**
 * Stream a chat-completion from OpenRouter (SSE). Calls onDelta for each
 * content token; resolves with the fully accumulated content string.
 */

export async function llmStream(
  messages: LlmMessage[],

  opts: LlmOptions = {},

  onDelta?: (chunk: string) => void,
): Promise<string> {
  const key = Deno.env.get("OPENROUTER_API_KEY")

  if (!key) throw new Error("OPENROUTER_API_KEY not set")

  const model = opts.model ?? Deno.env.get("TUTOR_MODEL") ?? DEFAULT_MODEL

  const body: Record<string, unknown> = {
    model,

    messages,

    stream: true,

    temperature: typeof opts.temperature === "number" ? opts.temperature : 0,

    // Force fast routing: prioritize throughput and prefer Groq (an optimized host

    // for this model). allow_fallbacks keeps the request working if Groq is unavailable.

    provider: {
      sort: "throughput",

      order: ["Groq"],

      allow_fallbacks: true,
    },
  }

  if (opts.maxTokens) body.max_tokens = opts.maxTokens

  const res = await fetch(OPENROUTER_URL, {
    method: "POST",

    headers: {
      "Content-Type": "application/json",

      Authorization: `Bearer ${key}`,

      "HTTP-Referer": "https://mwalimumkononi.app/",

      "X-Title": "MwalimuMkononi",
    },

    body: JSON.stringify(body),
  })

  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => "")

    throw new Error(`OpenRouter ${res.status}: ${text.slice(0, 300)}`)
  }

  const reader = res.body.getReader()

  const decoder = new TextDecoder()

  let buffer = ""

  let full = ""

  while (true) {
    const { done, value } = await reader.read()

    if (done) break

    buffer += decoder.decode(value, { stream: true })

    let nl: number

    while ((nl = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, nl).trim()

      buffer = buffer.slice(nl + 1)

      if (!line.startsWith("data:")) continue

      const payload = line.slice(5).trim()

      if (payload === "[DONE]") continue

      try {
        const j = JSON.parse(payload)

        const delta = j?.choices?.[0]?.delta?.content

        if (typeof delta === "string") {
          full += delta

          onDelta?.(delta)
        }
      } catch {
        // ignore malformed SSE lines
      }
    }
  }

  return full
}
