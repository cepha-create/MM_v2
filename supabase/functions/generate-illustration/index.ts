// generate-illustration Edge Function
//
// Generates (or reuses) an original educational illustration for a concept and
// attaches it to a message in a specific chat.
//
// Flow:
//   1. withAuth — caller must be a signed-in, active user.
//   2. Condense the retrieved context into a short topic phrase via a cheap LLM
//      call (deepseek/deepseek-chat-v3, max ~30 tokens) — NOT a copy of source
//      text, just enough to name *what concept* is being illustrated.
//   3. cache_id = sha256("subject:grade:topic_key"). If the illustration already
//      exists in `generated_illustrations`, reuse it (no image-gen cost).
//   4. On miss: call a cheap LLM to generate an ORIGINAL labeled SVG diagram
//      (never resembling any specific textbook page), sanitize it, and store it
//      in `generated_illustrations.svg_markup`. If generation fails, the
//      function returns a clean error — no fallback model.
//   5. Optionally link the result to a message via `message_illustrations`.
//
// Cache is GLOBAL and shared across all users — one distinct concept (subject +
// grade + topic) is generated only once app-wide, which keeps image-gen cost
// flat as users scale (10k+ users still pay for ~N distinct concepts).
//
// Body:
//   { chat_id?, message_id?, context_text, subject, grade }
//
// Needs secrets: OPENROUTER_API_KEY (SUPABASE URL/keys auto-injected).

import { withAuth } from "../_shared/auth.ts";
import { jsonResponse } from "../_shared/http.ts";
import { apiError } from "../_shared/errors.ts";
import { createAdminClient } from "../_shared/supabase.ts";
import { llmChat } from "../_shared/llm.ts";
import { sanitizeSvg } from "../_shared/svg.ts";

const CONDENSE_MODEL = "meta-llama/llama-3.1-8b-instruct";
const LABEL_MODEL = CONDENSE_MODEL;
const SVG_MODEL = "openai/gpt-oss-120b";
const LABEL_MAX_TOKENS = 160;
const SVG_MAX_TOKENS = 1200;
const MAX_LABELS = 6;

async function sha256Hex(parts: string[]): Promise<string> {
  const data = new TextEncoder().encode(parts.join(":"));
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Turn retrieved text into a short, normalized concept phrase for keying. */
async function condenseToTopicKey(
  contextText: string,
  subject: string,
  grade: string,
): Promise<string> {
  const prompt =
    `In 5-8 words, name the single core concept being taught in this ` +
    `${subject} (${grade}) content. Reply with ONLY the short concept phrase, ` +
    `nothing else.\n\nPassage:\n${contextText.slice(0, 800)}`;
  const result = await llmChat(
    [{ role: "user", content: prompt }],
    { maxTokens: 30, model: CONDENSE_MODEL },
  );
  return result.trim().replace(/^["']|["']$/g, "").toLowerCase();
}

/** Produce a short, ordered list of the real terms for a numbered diagram. */
async function generateLabelList(
  topicKey: string,
  subject: string,
  grade: string,
): Promise<string[]> {
  const sys =
    `You are creating the numbered legend for an educational ${subject} (${grade}) ` +
    `diagram of "${topicKey}". List the ${MAX_LABELS} most important named parts or ` +
    `processes that a clear diagram should label, in a logical order (top-to-bottom, ` +
    `left-to-right, or process flow). Keep each label to at most three short words ` +
    `and use standard, correctly-spelled English terms.`;
  const result = await llmChat(
    [
      { role: "system", content: sys },
      {
        role: "user",
        content:
          'Reply ONLY with a JSON object: {"labels": ["...", "..."]}. ' +
          `Cap the array at ${MAX_LABELS} items, each a plain string.`,
      },
    ],
    { json: true, maxTokens: LABEL_MAX_TOKENS, model: LABEL_MODEL },
  );
  let parsed: { labels?: unknown } | null = null;
  try { parsed = JSON.parse(result); } catch { /* handled below */ }
  const raw = parsed && Array.isArray(parsed.labels) ? parsed.labels : null;
  if (!raw) return [];
  return raw
    .filter((x): x is string => typeof x === "string")
    .map((x) => x.trim().replace(/\s+/g, " "))
    .filter((x) => x.length > 0 && x.length <= 60)
    .slice(0, MAX_LABELS);
}

/** Ask a cheap LLM to produce a clean, labeled SVG diagram for a concept. */
async function generateSvgDiagram(
  topicKey: string,
  subject: string,
  grade: string,
  labels: string[],
  cacheId: string,
): Promise<string> {
  const labelLines = labels.length
    ? "Label these parts with short, bold, sans-serif <text> elements: " +
      labels.map((l, i) => (i + 1) + ". " + l).join("; ")
      + "."
    : "";
  const sys =
    "You generate clean, simple educational SVG diagrams for " + subject +
    " (" + grade + ") students. Reply with ONLY the raw SVG markup — a single " +
    "<svg> element, no markdown code fences, no surrounding explanation. " +
    "Use viewBox=\"0 0 800 600\", a white background, flat colors, flat line art, " +
    "and clear shapes/arrows that show how the parts relate. Rely on bold " +
    "Arial/sans-serif <text> labels (font-family=\"Arial, sans-serif\", " +
    "font-weight=\"bold\", fill=\"#1f2937\") that are large, correctly spelled, " +
    "and never overlap. Put label text directly beside its part, not on top of it. " +
    "Do not use scripts, foreignObject, embedded images, or external links.";
  const user =
    "Draw a diagram for: " + topicKey + "."
    + (labelLines ? " " + labelLines : "")
    + " Make sure all text is spelled correctly and readable.";

  const raw = await llmChat(
    [
      { role: "system", content: sys },
      { role: "user", content: user },
    ],
    { model: SVG_MODEL, maxTokens: SVG_MAX_TOKENS, json: false, temperature: 0.3 },
  );
  return sanitizeSvg(raw);
}

Deno.serve(
  withAuth(async ({ user, req }) => {
    let body: Record<string, unknown>;
    try { body = await req.json(); }
    catch { return apiError("bad_request", "Invalid JSON body.", 400); }
    const contextText = typeof body.context_text === "string" ? body.context_text.trim() : "";
    const subject = typeof body.subject === "string" ? body.subject : "";
    const grade = typeof body.grade === "string" ? body.grade : "";
    const chatId = typeof body.chat_id === "string" ? body.chat_id : null;
    const messageId = typeof body.message_id === "string" ? body.message_id : null;
    if (!contextText || !subject || !grade) {
      return apiError("bad_request", "context_text, subject and grade are required.", 400);
    }
    const supabase = createAdminClient();
    const url = Deno.env.get("SUPABASE_URL");
    if (!url) return apiError("internal_error", "Storage not configured.", 500);

    let topicKey: string;
    try { topicKey = await condenseToTopicKey(contextText, subject, grade); }
    catch (err) {
      console.error("generate-illustration: condense failed", err);
      topicKey = contextText.replace(/\s+/g, " ").trim().slice(0, 80).toLowerCase();
    }
    const cacheId = await sha256Hex([subject, grade, topicKey]);

    const { data: cacheHit } = await supabase
      .from("generated_illustrations")
      .select("id, img_id, labels, svg_markup")
      .eq("id", cacheId).maybeSingle();
    const hit = cacheHit as {
      id: string; img_id: string; labels?: unknown; svg_markup?: string | null;
    } | null;
    if (hit) {
      let cacheLabels: string[] = Array.isArray(hit.labels)
        ? (hit.labels as string[])
        : [];
      let svgMarkup = typeof hit.svg_markup === "string" ? hit.svg_markup : "";
      if (!svgMarkup || cacheLabels.length === 0) {
        try {
          if (cacheLabels.length === 0) cacheLabels = await generateLabelList(topicKey, subject, grade);
          if (!svgMarkup) svgMarkup = await generateSvgDiagram(topicKey, subject, grade, cacheLabels, cacheId);
          if (svgMarkup) {
            await supabase
              .from("generated_illustrations")
              .update({
                labels: cacheLabels.length ? cacheLabels : null,
                svg_markup: svgMarkup,
              })
              .eq("id", cacheId);
          }
        } catch (err) {
          console.error("generate-illustration: fill cache svg failed", err);
        }
      }
      if (messageId && chatId) {
        await supabase.from("message_illustrations").insert({
          message_id: messageId, chat_id: chatId, user_id: user.id, illustration_id: hit.id,
        }).maybeSingle();
      }
      if (!svgMarkup) return apiError("internal_error", "No diagram available.", 500);
      return jsonResponse({
        illustration_id: hit.img_id,
        svg: svgMarkup,
        cached: true,
        labels: cacheLabels,
      });
    }

    let labels: string[] = [];
    try {
      labels = await generateLabelList(topicKey, subject, grade);
    } catch (err) {
      console.error("generate-illustration: label list failed", err);
    }

    const svgMarkup = await generateSvgDiagram(topicKey, subject, grade, labels, cacheId);
    if (!svgMarkup) {
      return apiError("internal_error", "Could not generate a diagram.", 500);
    }

    const cacheRow = {
      id: cacheId, img_id: cacheId, storage_path: "", subject, grade,
      topic_key: topicKey, prompt: topicKey,
      labels: labels.length ? labels : null,
      svg_markup: svgMarkup,
    };
    const { error: insertErr } = await supabase
      .from("generated_illustrations")
      .insert(cacheRow);
    if (insertErr) {
      await supabase.from("generated_illustrations").upsert(cacheRow);
    }
    if (messageId && chatId) {
      await supabase.from("message_illustrations").insert({
        message_id: messageId, chat_id: chatId, user_id: user.id, illustration_id: cacheId,
      }).maybeSingle();
    }
    return jsonResponse({
      illustration_id: cacheId,
      svg: svgMarkup,
      cached: false,
      labels,
    });
  }),
);