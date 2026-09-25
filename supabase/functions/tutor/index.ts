// tutor Edge Function — the autonomous learning-mode backend.
//
// Persists each conversation as a `chat` plus ordered `messages`, scoped to the
// authenticated user (RLS). Given a message (and an optional existing chat), it:
//   1. Loads or creates the chat for the user (uses subject/grade from the chat).
//   2. Persists the user's message.
//   3. Plans the turn (intent + next step + retrieval + needs_illustration).
//   4. Retrieves relevant note_chunks via `match_notes` when the plan requires it.
//   5. Generates a CBC-grounded reply (or a short casual reply).
//   6. Persists the assistant message.
//   7. Auto-titles the chat on its first assistant turn.
//   8. Signals whether the frontend should generate an illustration afterward.
//
// Body:
//   { "message": "What is photosynthesis?", "chat_id": null-or-uuid, "subject": "Integrated Science", "grade": "Grade 7" }
//
// Returns:
//   { reply, chat_id, message_id, subject, grade, sources, suggestions, illustration_pending }
//
// Needs secrets: OPENROUTER_API_KEY.

import { withAuth } from "../_shared/auth.ts"
import { apiError } from "../_shared/errors.ts"
import { createAdminClient } from "../_shared/supabase.ts"
import { embedText } from "../_shared/embed.ts"
import { llmChat, llmStream, parseLlmJson } from "../_shared/llm.ts"
import {
  PLAN_PROMPT,
  TUTOR_PROMPT,
  CASUAL_PROMPT,
} from "../_shared/tutor-prompts.ts"
import { corsHeaders } from "../_shared/http.ts"
import { matchGrade, matchSubject } from "../_shared/subjects.ts"

const HISTORY_LIMIT = 10 // messages (user + assistant) kept in LLM context
const MAX_CONTEXT_CHARS = 6000
const MIN_RETRIEVAL_SIMILARITY = 0.6
const DEFAULT_PLANNER_MODEL = "meta-llama/llama-3.1-8b-instruct"
const RETRIEVAL_STOP_WORDS = new Set([
  "what",
  "is",
  "are",
  "the",
  "a",
  "an",
  "of",
  "in",
  "to",
  "and",
  "or",
  "for",
  "how",
  "do",
  "does",
  "why",
  "explain",
  "define",
  "tell",
  "me",
  "about",
  "please",
  "example",
  "examples",
  "topic",
  "topics",
  "standard",
  "standards",
  "under",
  "one",
  "grade",
  "subject",
  "class",
])
// Subjects taught purely from the KICD strand/objective map (no note chunks).
const OBJECTIVES_ONLY = new Set(["mathematics"])

interface TutorBody {
  message: string
  chat_id?: string | null
  subject?: string | null
  grade?: string | null
}

interface PlanResult {
  intent: "academic" | "casual" | "out_of_bounds"
  plan: string
  needs_retrieval: boolean
  search_query: string
  suggestions: string[]
  needs_illustration: boolean
}

interface RetrievedChunk {
  id: string
  grade: string | null
  subject: string | null
  strand: string
  sub_strand: string | null
  objective: string
  title: string | null
  body: string
  similarity: number
  alignment_score?: number | null
  source_url?: string | null
  source_name?: string | null
}

function isTutorBody(v: unknown): v is TutorBody {
  if (typeof v !== "object" || v === null) return false
  const b = v as Record<string, unknown>
  return typeof b.message === "string" && b.message.trim().length > 0
}

function isDirectMathematicsQuestion(message: string): boolean {
  const normalized = message.toLowerCase().normalize("NFKC")
  const vocabulary =
    /\b(math|mathematics|algebra|arithmetic|equation|inequality|fraction|decimal|percentage|ratio|proportion|geometry|perimeter|area|volume|angle|triangle|circle|probability|statistics|mean|median|mode|range|sequence|factori[sz]e|bodmas|hcf|lcm)\b/
  const expression =
    /\d.*(?:[+\-*/=<>^×÷]|\b(?:of|times|divided by)\b).*\d/i

  return vocabulary.test(normalized) || expression.test(normalized)
}

function isKiswahiliQuestion(message: string): boolean {
  const normalized = message.toLowerCase().normalize("NFKC")
  const highConfidenceTerms = [
    "kiswahili",
    "swahili",
    "vitenzi",
    "viwakilishi",
    "vivumishi",
    "nomino",
    "sentensi",
    "sarufi",
    "maana",
    "eleza",
    "tafadhali",
    "kwa nini",
    "ni nini",
  ]
  const matches = highConfidenceTerms.filter((term) =>
    term.includes(" ")
      ? normalized.includes(term)
      : new RegExp(`\\b${term}\\b`).test(normalized),
  )
  return matches.length >= 1
}

function topicTerms(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .map((term) =>
      term.endsWith("s") && term.length > 4 ? term.slice(0, -1) : term,
    )
    .filter((term) => term.length > 2 && !RETRIEVAL_STOP_WORDS.has(term))
}

function hasTopicOverlap(question: string, chunk: RetrievedChunk): boolean {
  const terms = topicTerms(question)

  if (terms.length === 0) return false

  const haystack = [
    chunk.title,
    chunk.strand,
    chunk.sub_strand,
    chunk.objective,
    chunk.body,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase()

  return terms.some((term) => haystack.includes(term))
}

function hasAnyTopicOverlap(
  message: string,
  query: string,
  chunk: RetrievedChunk,
): boolean {
  return hasTopicOverlap(message, chunk) || hasTopicOverlap(query, chunk)
}

function studentTopicMetadataScore(
  message: string,
  chunk: RetrievedChunk,
): number {
  const terms = new Set(topicTerms(message))
  if (terms.size === 0) return 0

  const fieldScore = (value: string | null | undefined, weight: number) => {
    const labels = new Set(topicTerms(value ?? ""))
    return [...terms].some((term) => labels.has(term)) ? weight : 0
  }

  return (
    fieldScore(chunk.title, 4) +
    fieldScore(chunk.sub_strand, 3) +
    fieldScore(chunk.strand, 2)
  )
}

function hasStudentTopicInCurriculum(
  message: string,
  chunk: RetrievedChunk,
): boolean {
  return studentTopicMetadataScore(message, chunk) >= 2
}

/**
 * Bonus for chunks whose actual grade/subject match an explicitly named
 * grade/subject in the student's words. This stops a semantically-close-but-
 * wrong chunk (e.g. Pre-Technical) from beating the correct subject chunk
 * purely because it shares a metadata word.
 */
function explicitGradeSubjectScore(
  message: string,
  chunk: RetrievedChunk,
): number {
  let score = 0
  const grade = matchGrade(message)
  const subject = matchSubject(message)
  if (grade && chunk.grade === grade) score += 10
  if (subject && chunk.subject?.toLowerCase() === subject.toLowerCase()) score += 14
  return score
}

/**
 * When the student names a grade and/or subject, narrow the candidate pool to
 * chunks that actually belong to it. If a filter yields nothing, fall back to
 * the broader set so retrieval never comes up completely empty.
 */
function preferExplicitFilter(
  candidates: RetrievedChunk[],
  message: string,
): RetrievedChunk[] {
  const subject = matchSubject(message)
  if (subject) {
    const matching = candidates.filter(
      (c) => c.subject?.toLowerCase() === subject.toLowerCase(),
    )
    if (matching.length > 0) candidates = matching
  }
  const grade = matchGrade(message)
  if (grade) {
    const matching = candidates.filter((c) => c.grade === grade)
    if (matching.length > 0) candidates = matching
  }
  return candidates
}

function bestStudentTopicMetadataScore(
  message: string,
  query: string,
  chunk: RetrievedChunk,
): number {
  return (
    Math.max(
      studentTopicMetadataScore(message, chunk),
      studentTopicMetadataScore(query, chunk),
    ) + explicitGradeSubjectScore(message, chunk)
  )
}

const FALLBACK_PLAN: PlanResult = {
  intent: "academic",
  plan: "explain",
  needs_retrieval: true,
  search_query: "",
  suggestions: [],
  needs_illustration: false,
}

Deno.serve(
  withAuth(async ({ user, profile, req }) => {
    let body: Record<string, unknown>
    try {
      body = await req.json()
    } catch {
      return apiError("bad_request", "Invalid JSON body.", 400)
    }
    if (!isTutorBody(body)) {
      return apiError("bad_request", "A non-empty 'message' is required.", 400)
    }

    const supabase = createAdminClient()
    const message = body.message.trim()
    const requestedChatId =
      typeof body.chat_id === "string" ? body.chat_id : null

    // ---- 1. Resolve or create the chat --------------------------------
    let chatId = requestedChatId
    let subject: string
    let grade: string
    let isFirstTurn = false

    if (requestedChatId) {
      const { data: chat } = await supabase
        .from("chats")
        .select("id, title, subject, grade")
        .eq("id", requestedChatId)
        .eq("user_id", user.id)
        .maybeSingle()
      if (!chat) {
        return apiError("not_found", "Chat not found.", 404)
      }
      subject = chat.subject
      grade = chat.grade
      isFirstTurn = chat.title === "New chat"
    } else {
      subject =
        typeof body.subject === "string" && body.subject.trim()
          ? body.subject.trim()
          : ""
      grade =
        typeof body.grade === "string" && body.grade.trim()
          ? body.grade.trim()
          : profile.grade
      const { data: created, error: createErr } = await supabase
        .from("chats")
        .insert({ user_id: user.id, title: "New chat", subject, grade })
        .select("id")
        .single()
      if (createErr || !created) {
        console.error("tutor: create chat failed", createErr)
        return apiError("internal_error", "Could not start a chat.", 500)
      }
      chatId = created.id
      isFirstTurn = true
    }

    // ---- 2. Persist the user message ----------------------------------
    const { data: userMsg, error: msgErr } = await supabase
      .from("messages")
      .insert({
        chat_id: chatId,
        user_id: user.id,
        role: "user",
        text: message,
      })
      .select("id")
      .single()
    if (msgErr || !userMsg) {
      console.error("tutor: save user message failed", msgErr)
      return apiError("internal_error", "Could not save your message.", 500)
    }

    // ---- 3. Load recent history for context ----------------------------
    // Fetch the most recent N messages (desc) then reverse to chronological.
    const { data: recentDesc, error: histErr } = await supabase
      .from("messages")
      .select("role, text")
      .eq("chat_id", chatId)
      .order("created_at", { ascending: false })
      .limit(HISTORY_LIMIT)
    if (histErr) {
      console.error("tutor: load history failed", histErr)
    }
    const history = ((recentDesc ?? []) as {
      role: string
      text: string
    }[]).reverse()
    const historyStr = history.map((m) => `${m.role}: ${m.text}`).join("\n")
    // ---- 4. Plan the turn ----------------------------------------------
    let plan: PlanResult = {
      ...FALLBACK_PLAN,
      search_query: message.slice(0, 60),
    }
    try {
      let raw: string | null = null
      // Retry once: Groq/OpenRouter occasionally 502 on JSON-mode plans.
      for (let attempt = 0; attempt < 2 && raw === null; attempt++) {
        try {
          raw = await llmChat(
            [
              { role: "system", content: PLAN_PROMPT },
              {
                role: "user",
                content: `History:\n${historyStr || "(no prior conversation)"}\n\nStudent: ${message}`,
              },
            ],
            // Some OpenRouter reasoning models fail provider-side JSON
            // validation when a short token budget cuts off their reasoning.
            // The prompt still requires JSON, and parseLlmJson validates it.
            {
              model:
                Deno.env.get("PLANNER_MODEL") ?? DEFAULT_PLANNER_MODEL,
              maxTokens: 600,
              temperature: 0,
            },
          )
        } catch (err) {
          console.error(`tutor: plan attempt ${attempt + 1} failed`, err)
        }
      }
      const parsed = raw ? parseLlmJson<PlanResult>(raw) : null
      if (
        parsed &&
        (parsed.intent === "academic" ||
          parsed.intent === "casual" ||
          parsed.intent === "out_of_bounds") &&
        typeof parsed.needs_retrieval === "boolean"
      ) {
        plan = {
          intent:
            parsed.intent === "casual" || parsed.intent === "out_of_bounds"
              ? parsed.intent
              : "academic",
          plan: parsed.plan ?? "explain",
          needs_retrieval: Boolean(parsed.needs_retrieval),
          search_query:
            typeof parsed.search_query === "string"
              ? parsed.search_query
              : message.slice(0, 60),
          suggestions: Array.isArray(parsed.suggestions)
            ? parsed.suggestions
            : [],
          needs_illustration: Boolean(parsed.needs_illustration),
        }
      }
    } catch (err) {
      console.error("tutor: plan failed", err)
      // Fall through with the default academic plan.
    }

    const objectivesOnly =
      OBJECTIVES_ONLY.has(subject.toLowerCase().trim()) ||
      isDirectMathematicsQuestion(message)
    // Language is selected per turn. A chat's stored subject is useful for the
    // first selected Kiswahili prompt, but must not make later subjects (such
    // as Pre-Technical) inherit Kiswahili.
    const isKiswahiliTurn =
      isKiswahiliQuestion(message) ||
      (isFirstTurn && /\b(kiswahili|swahili)\b/i.test(subject))
    let context = objectivesOnly
      ? "Teach from the CBC Mathematics strand/sub-strand/objective map. Provide the method, worked examples, and grade-appropriate notation. No textbook excerpt is provided."
      : "No textbook reference available."
    let sources: RetrievedChunk[] = []
    // Only one footer is ever shown — the single best vector match.
    let footerSource: RetrievedChunk | null = null

    // Retrieval is topic-driven and broad when no subject/grade is specified.
    // Only accepted matches become context or attribution.
    const wantRetrieval =
      !objectivesOnly &&
      plan.intent === "academic" &&
      Boolean(plan.search_query || message)

    if (wantRetrieval) {
      const query = (plan.search_query || message).slice(0, 120)
      const encodeForLike = (t: string) =>
        t.replace(/[%_]/g, " ").replace(/\s+/g, " ").trim()

      const toChunks = (data: unknown): RetrievedChunk[] =>
        Array.isArray(data) ? data as RetrievedChunk[] : []

      // A) Vector search, when available (HF embed may fail -> caught).
      // Global search: no p_subject filter, and p_grade null means "all".
      try {
        const embedding = await embedText(query)
        const { data, error } = await supabase.rpc("match_notes", {
          p_grade: null,
          p_subject: null,
          p_question_embedding: embedding,
          p_strand: null,
          p_sub_strand: null,
          p_min_score: 0,
          p_limit: 50,
        })
        if (error) {
          console.error("tutor: match_notes failed", error)
        } else {
          const contextCandidates = preferExplicitFilter(
            toChunks(data).filter(
              (chunk) =>
                (chunk.similarity ?? 0) >= MIN_RETRIEVAL_SIMILARITY &&
                hasAnyTopicOverlap(message, query, chunk),
            ),
            message,
          ).sort(
            (left, right) =>
              bestStudentTopicMetadataScore(message, query, right) -
                bestStudentTopicMetadataScore(message, query, left) ||
              (right.similarity ?? 0) - (left.similarity ?? 0),
          )
          sources = contextCandidates
          // Footer = the single best-ranked match (its real grade/subject).
          if (contextCandidates.length > 0) {
            footerSource = contextCandidates[0]
          }
        }
      } catch (err) {
        console.error("tutor: embed/vector retrieval failed", err)
      }

      // B) Keyword fallback — lexical match that needs no embedding service.
      if (footerSource === null) {
        const stop = new Set([
          "what",
          "is",
          "are",
          "the",
          "explain",
          "me",
          "how",
          "do",
          "does",
          "why",
          "of",
          "in",
          "to",
          "a",
          "an",
          "and",
          "or",
          "about",
          "grade",
          "subject",
          "class",
        ])
        const terms = [
          ...new Set([...topicTerms(message), ...topicTerms(query)]),
        ].filter((term) => !stop.has(term)).slice(0, 8)
        if (terms.length > 0) {
          const { data, error } = await supabase
            .from("note_chunks")
            .select(
              "id, grade, subject, strand, sub_strand, objective, title, body, source_url, source_name, alignment_score",
            )
            .limit(50)
            .or(
              terms
                .map((t) => `title.ilike.%${encodeForLike(t)}%`)
                .join(",") +
                "," +
                terms
                  .map((t) => `objective.ilike.%${encodeForLike(t)}%`)
                  .join(",") +
                "," +
                terms.map((t) => `body.ilike.%${encodeForLike(t)}%`).join(",") +
                "," +
                terms
                  .map((t) => `strand.ilike.%${encodeForLike(t)}%`)
                  .join(",") +
                "," +
                terms
                  .map((t) => `sub_strand.ilike.%${encodeForLike(t)}%`)
                  .join(","),
            )
          if (error) {
            console.error("tutor: keyword search failed", error)
          } else {
            const contextCandidates = preferExplicitFilter(
              toChunks(data)
                .map((chunk) => ({
                  ...chunk,
                  similarity: chunk.similarity ?? 1,
                }))
                .filter((chunk) =>
                  hasAnyTopicOverlap(message, query, chunk),
                ),
              message,
            ).sort(
              (left, right) =>
                bestStudentTopicMetadataScore(message, query, right) -
                  bestStudentTopicMetadataScore(message, query, left) ||
                (right.alignment_score ?? 0) - (left.alignment_score ?? 0),
            )
            sources = contextCandidates
            if (contextCandidates.length > 0) {
              footerSource = contextCandidates[0]
            }
          }
        }
      }

      if (sources.length > 0) {
        context = sources
          .map(
            (c) =>
              `[${c.grade || "?"} · ${c.subject || "?"} · ${c.strand}${
                c.sub_strand ? " · " + c.sub_strand : ""
              }]\n${c.body}`,
          )
          .join("\n\n")
          .slice(0, MAX_CONTEXT_CHARS)
      }
    }

    // ---- 5+6+7. Stream the reply (SSE) and persist it ------------------------
    const isCasual =
      !objectivesOnly &&
      (plan.intent === "casual" || plan.intent === "out_of_bounds")
    const languageInstruction = isKiswahiliTurn
      ? "\nLANGUAGE MODE: Respond entirely in Kiswahili. Translate headings, explanations, examples, and follow-up suggestions into Kiswahili. Do not mix English sentences into the response. Keep mathematical expressions in LaTeX when needed."
      : "\nLANGUAGE MODE: Respond entirely in English for this turn. Do not continue a previous Kiswahili response when the current student message is in English or asks about another subject."
    const objectivesOnlyInstruction = objectivesOnly
      ? "\nMATHEMATICS MODE: Answer directly from the mathematics objective map and your school-level knowledge. Do not say that matching material, textbook material, notes, or references are unavailable. Show the method and final answer clearly."
      : ""
    const streamMessages = isCasual
      ? [
          { role: "system", content: CASUAL_PROMPT + languageInstruction },
          {
            role: "user",
            content: `History: ${historyStr || "No prior conversation."}\nUser says: ${message}`,
          },
        ]
      : [
          {
            role: "system",
            content:
              TUTOR_PROMPT + objectivesOnlyInstruction + languageInstruction,
          },
          {
            role: "user",
            content:
              `History:\n${historyStr || "(no prior conversation)"}\n\n` +
              `Retrieved textbook material (may span subjects/grades):\n${context}\n\n` +
              `Plan: ${plan.plan}\n\nStudent question: ${message}`,
          },
        ]

    const sourceList = footerSource
      ? [
          {
            grade: footerSource.grade,
            subject: footerSource.subject,
            strand: footerSource.strand,
            sub_strand: footerSource.sub_strand,
            objective: footerSource.objective,
            source_url: footerSource.source_url ?? null,
            source_name: footerSource.source_name ?? null,
            similarity:
              footerSource.similarity ?? footerSource.alignment_score ?? 0,
          },
        ]
      : []
    const sourceLabel = sourceList[0]
      ? [
          sourceList[0].grade,
          sourceList[0].subject,
          sourceList[0].strand,
          sourceList[0].sub_strand,
        ]
          .filter((value): value is string => Boolean(value?.trim()))
          .join(" · ")
      : null
    const suggestionList = isKiswahiliTurn
      ? ["Toa mfano", "Eleza kwa urahisi zaidi", "Onyesha mchoro"]
      : Array.isArray(plan.suggestions)
        ? plan.suggestions.slice(0, 3)
        : []
    const encoder = new TextEncoder()

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (obj: unknown) => {
          controller.enqueue(
            encoder.encode("data: " + JSON.stringify(obj) + "\n\n"),
          )
        }

        // 1) Emit metadata immediately so the UI can show sources/typing right away.
        send({
          type: "meta",
          chat_id: chatId,
          subject,
          grade,
          sources: sourceList,
          suggestions: suggestionList,
          illustration_pending: Boolean(
            plan.needs_illustration &&
              (footerSource !== null || objectivesOnly),
          ),
          context_available: Boolean(
            context && context !== "No textbook reference available.",
          ),
        })

        let replyFull = ""
        try {
          await llmStream(streamMessages, { maxTokens: 2000 }, (delta) => {
            replyFull += delta
            send({ type: "delta", delta })
          })
        } catch (err) {
          console.error("tutor: stream failed", err)
          send({ type: "error", message: "Could not generate a response." })
          try {
            controller.close()
          } catch {
            /* noop */
          }
          return
        }

        // 2) Persist the assistant message.
        let asstId: string | null = null
        const { data: asstMsg, error: asstErr } = await supabase
          .from("messages")
          .insert({
            chat_id: chatId,
            user_id: user.id,
            role: "assistant",
            text: replyFull,
            sources: sourceList,
            suggestions: suggestionList,
          })
          .select("id")
          .single()
        if (asstErr || !asstMsg) {
          console.error("tutor: save assistant message failed", asstErr)
        } else {
          asstId = asstMsg.id
        }

        // 3) Bump chat updated_at + auto-title on first turn (deterministic, fast).
        const chatUpdate = {
          updated_at: new Date().toISOString(),
        }
        if (isFirstTurn) {
          const title = message
            .trim()
            .split(/\s+/)
            .slice(0, 6)
            .join(" ")
            .replace(/[?.,!;:]+$/, "")
          const finalTitle = (title.length ? title : "New chat").slice(0, 60)
          await supabase
            .from("chats")
            .update({ title: finalTitle, ...chatUpdate })
            .eq("id", chatId)
            .eq("user_id", user.id)
        } else {
          await supabase
            .from("chats")
            .update(chatUpdate)
            .eq("id", chatId)
            .eq("user_id", user.id)
        }
        if (sourceLabel) {
          await supabase
            .from("chats")
            .update({
              subject: sourceList[0].subject ?? "",
              strand: sourceList[0].strand,
              sub_strand: sourceList[0].sub_strand,
              source_label: sourceLabel,
            })
            .eq("id", chatId)
            .eq("user_id", user.id)
        }

        // 4) Done event (drives the frontend to call generate-illustration if needed).
        send({ type: "done", message_id: asstId, reply: replyFull })
        controller.close()
      },
    })

    return new Response(stream, {
      headers: {
        ...corsHeaders,
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      },
    })
  }),
)
