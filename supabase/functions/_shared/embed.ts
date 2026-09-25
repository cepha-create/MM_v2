// Shared embedding helper for Edge Functions.
//
// Embeds text with the built-in Supabase.ai gte-small model (384-dim,
// mean-pooled + normalized). The chunk vectors in note_chunks are stored with
// the SAME model (local @xenova "Supabase/gte-small"), so query and stored
// embeddings live in the same space.
//
// Dimension is 384 to match the `vector(384)` column on note_chunks.
//
// The `Supabase.ai` runtime global is injected by the Edge Functions runtime at
// invoke. We reach it via `globalThis` and type it locally.

interface AiModelOptions {
  mean_pool?: boolean
  normalize?: boolean
}

interface AiSession {
  run(
    prompt: string,
    options?: AiModelOptions,
  ): Promise<Float32Array | number[]>
}

type AiNamespace = { ai: { Session: new (model: string) => AiSession } }

const EMBEDDING_DIM = 384
const MODEL = "gte-small"

let session: AiSession | null = null

function getAi(): AiNamespace {
  return (globalThis as unknown as Record<string, AiNamespace>)["Supabase"]
}

export async function embedText(text: string): Promise<number[]> {
  session ??= new (getAi().ai.Session)(MODEL)
  const output = await session.run(text, { mean_pool: true, normalize: true })
  const vec = Array.from(output as Float32Array | number[])
  if (vec.length !== EMBEDDING_DIM) {
    throw new Error(
      `gte-small embedding dimension ${vec.length} != ${EMBEDDING_DIM}`,
    )
  }
  const norm = Math.sqrt(vec.reduce((s, v) => s + v * v, 0)) || 1
  return vec.map((v: number) => v / norm)
}
