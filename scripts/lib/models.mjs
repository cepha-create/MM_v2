// Model routing + LLM client.
//
// All chat/completion calls route through OpenRouter (OPENROUTER_API_KEY) so we
// have a single provider for every model we use — DeepSeek for classification
// today, and later Gemini/GPT for answer generation. Embeddings run LOCALLY via
// gte-small (@xenova/transformers, "Supabase/gte-small"); query-time embedding
// uses `Supabase.ai gte-small` (built into the Edge Function runtime), so the
// stored and query vectors share one space.
//
// Env used (from scripts/.env):
//   OPENROUTER_API_KEY   – OpenRouter (all chat/completion models)
//
// Model routing: `resolveModel(role)` maps a logical role to an OpenRouter model
// id. Future roles (answer, companion) plug in here without touching callers.

export const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";

/** Logical role -> OpenRouter model id. */
export const MODEL_ROLES = {
  classify: "deepseek/deepseek-chat-v3",
  // Future: answer generation, etc.
};

export function resolveModel(role, override) {
  return override ?? MODEL_ROLES[role];
}

/** Resolve the model id used for a classify call. */
export function classifyModel() {
  return process.env.CLASSIFY_MODEL ?? resolveModel("classify");
}

/**
 * LLM chat completion via OpenRouter (OpenAI-compatible). `model` should come
 * from `resolveModel`/`classifyModel`. Returns the assistant content string.
 */
export async function llmChat(messages, { model, temperature = 0, json = true } = {}) {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error("Missing OPENROUTER_API_KEY in scripts/.env");
  const body = { model, messages, temperature, stream: false };
  if (json) body.response_format = { type: "json_object" };

  const res = await fetch(OPENROUTER_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${key}`,
      "HTTP-Referer": "https://mwalimumkononi.app/", // attribution, optional
      "X-Title": "MwalimuMkononi",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const bodyText = await res.text();
    throw new Error(`OpenRouter chat failed -> ${res.status}: ${bodyText}`);
  }
  const data = await res.json();
  return data.choices?.[0]?.message?.content ?? "";
}