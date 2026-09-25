/**
 * Shared helpers for the curriculum → RAG ingestion pipeline.
 *
 * All scripts in this pipeline are dependency-free (Node 18+ global fetch) and
 * talk to Supabase via its REST endpoints, matching the rest of scripts/.
 *
 * Env used (from scripts/.env):
 *   SUPABASE_URL                 – project REST base
 *   SUPABASE_SERVICE_ROLE_KEY    – admin client auth
 *   OPENROUTER_API_KEY           – OpenRouter (classifier + later all models)
 * (Embeds use gte-small — local "Supabase/gte-small" for ingest, matching the
 *  `Supabase.ai gte-small` the Edge Functions use at query time. No HF token.)
 */

import { loadRootEnv } from "./env.mjs";
import { llmChat, classifyModel } from "./models.mjs";
loadRootEnv(import.meta.url);

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error("Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY in scripts/.env");
  process.exit(1);
}

export const HEADERS = {
  apikey: SERVICE_KEY,
  Authorization: `Bearer ${SERVICE_KEY}`,
  "Content-Type": "application/json",
};



/** Low-level Supabase REST call with error surfacing. */
export async function supa(path, init = {}) {
  const res = await fetch(`${SUPABASE_URL}${path}`, {
    ...init,
    headers: { ...HEADERS, ...(init.headers ?? {}) },
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Supabase ${init.method ?? "GET"} ${path} -> ${res.status}: ${body}`);
  }
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

/** GET rows from a table with an optional PostgREST query filter. */
export const getRows = (table, query = "") => supa(`/rest/v1/${table}?${query}&select=*`);

/** URL-encode a value for a PostgREST filter (handles spaces in grade/subject). */
export const enc = (v) => encodeURIComponent(String(v));
/** Small sleep for rate limiting. */
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export { llmChat, classifyModel };

// ---- Local embeddings (gte-small, 384-dim) ----
// The ingestion path embeds chunks locally with @xenova/transformers (ONNX),
// using the same `Supabase/gte-small` weights and mean-pooling + normalization
// the Edge Functions use at query time (`Supabase.ai gte-small`), so the stored
// vectors and the query embeddings live in the same space. gte-small has no
// query-prefix rule (unlike bge), so documents and queries embed identically.

export const EMBED_MODEL_LOCAL = "Supabase/gte-small";

let _extractor = null;
async function getExtractor() {
  if (!_extractor) {
    // Model (Supabase/gte-small) is cached under the transformers package
    // .cache dir. Force offline so embeddings never try to hit HuggingFace
    // (which is flaky/slow in this environment) — local cache only.
    const { pipeline, env } = await import("@xenova/transformers");
    env.allowRemoteModels = false;
    env.allowLocalModels = true;
    _extractor = await pipeline("feature-extraction", EMBED_MODEL_LOCAL);
  }
  return _extractor;
}

/**
 * Embed many note-chunk bodies locally with gte-small (384-dim).
 * `isQuery` is accepted for backward-compat but gte-small needs no prefix.
 * Returns an array of number[].
 */
export async function embedLocal(texts, { isQuery = false } = {}) {
  const extractor = await getExtractor();
  const { data, dims } = await extractor(texts, { pooling: "mean", normalize: true });
  if (!Array.isArray(data)) {
    const total = data.length;
    const n = texts.length;
    const dim = dims?.[dims.length - 1] ?? total / n;
    const out = [];
    for (let i = 0; i < n; i++) out.push(Array.from(data.slice(i * dim, (i + 1) * dim)));
    return out;
  }
  // Array-of-arrays fallback.
  return Array.isArray(data[0]) ? data : [data];
}

export const EMBEDDING_DIM = 384;

/** Parse --key value args into an object (simple; no hyphen munging). */
export function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) { out[key] = next; i++; }
      else out[key] = true;
    } else if (a.startsWith("-")) {
      const key = a.slice(1);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("-")) { out[key] = next; i++; }
      else out[key] = true;
    }
  }
  return out;
}

/**
 * Split raw body text into ~450-token chunks, preferring paragraph boundaries.
 * ~1800 chars ≈ 450 tokens for English (≈4 chars/token). Small chunks let the
 * classifier pin a single sub-strand accurately; final RAG merging happens in
 * the classify step when adjacent chunks share a label.
 */
export function splitIntoChunks(text, { maxChars = 1800, overlap = 90 } = {}) {
  let paragraphs;
  // Normalize line endings, then detect the paragraph split.
  const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (normalized.includes("\n\n")) {
    // Blank-line paragraphs present: split on two+ newlines.
    paragraphs = normalized.split(/\n{2,}/);
  } else {
    // No blank lines (e.g. line-wrapped exports with single newlines). Treat each
    // non-empty line as a paragraph so we still get manageable chunk sizes.
    paragraphs = normalized.split(/\n+/);
  }
  paragraphs = paragraphs
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  const chunks = [];
  let current = "";
  for (const para of paragraphs) {
    if (current.length + para.length <= maxChars) {
      current = current ? current + "\n\n" + para : para;
    } else {
      if (current) chunks.push(current);
      current = current ? current.slice(-overlap) + "\n\n" + para : para;
    }
  }
  if (current) chunks.push(current);
  return chunks.filter((c) => c.trim().length > 0);
}

/** Strip HTML to plain text (best-effort, for fetched pages). */
export function htmlToText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<(br|hr|\/p|\/div|li|\/li|\/h[1-6])[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Best-effort PDF text extraction (no dependencies). Handles text-based PDFs
 * (streams are flate-compressed; we inflate with zlib and pull Tj/TJ text).
 * Image-only/scanned PDFs yield little text and should be flagged/OCR'd.
 */
export async function pdfToText(buf) {
  const zlib = await import("node:zlib");
  const re = /stream\r?\n([\s\S]*?)endstream/g;
  let m;
  const pieces = [];
  while ((m = re.exec(buf.toString("latin1"))) !== null) {
    const body = Buffer.from(m[1], "latin1");
    let inf;
    try { inf = zlib.inflateSync(body); }
    catch { try { inf = zlib.inflateRawSync(body); } catch { continue; } }
    pieces.push(inf.toString("latin1"));
  }
  const lines = pieces.join("\n").split(/\r?\n/);
  const out = [];
  for (const ln of lines) {
    const tjm = ln.match(/\(([^)]*)\)\s*Tj/);
    if (tjm) { out.push(tjm[1]); continue; }
    const tj = ln.match(/\[([^\]]+)\]\s*TJ/);
    if (tj) out.push([...tj[1].matchAll(/\(([^)]*)\)/g)].map((x) => x[1]).join(""));
  }
  return out
    .join("\n")
    .replace(/\\\(/g, "(").replace(/\\\)/g, ")").replace(/\\\\/g, "\\")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Best-effort DOCX text extraction (no dependencies).
 *
 * Parses the ZIP via the End-Of-Central-Directory + Central Directory records to
 * locate `word/document.xml` reliably (the naive "scan every PK\x03\x04 local
 * header" approach misfires on in-data bytes that happen to match the signature).
 * Returns the document's visible text (paragraphs & table rows -> newlines).
 */
export async function docxToText(buf) {
  const zlib = await import("node:zlib");
  const head = buf.toString("latin1", 0, 4);
  if (head !== "PK\x03\x04") return ""; // not a zip

  // ---- 1. Locate the End-Of-Central-Directory record (scan backwards) ----
  let eocd = -1;
  const eocdSig = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
  for (let i = buf.length - 22; i >= 0; i--) {
    if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x05 && buf[i + 3] === 0x06) {
      eocd = i;
      break;
    }
  }
  if (eocd === -1) return "";

  const cdCount = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);

  // ---- 2. Walk the Central Directory entries looking for word/document.xml ----
  let pos = cdOffset;
  const targetName = "word/document.xml";
  let zipDataStartOffset = -1;
  for (let n = 0; n < cdCount; n++) {
    if (buf[pos] !== 0x50 || buf[pos + 1] !== 0x4b || buf[pos + 2] !== 0x01 || buf[pos + 3] !== 0x02) break;
    const method = buf.readUInt16LE(pos + 10);
    const csize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);
    const name = buf.toString("latin1", pos + 46, pos + 46 + nameLen);

    if (name === targetName) {
      // Local header: sig(4) ver(2) flag(2) method(2) time(2) date(2) crc(4)
      // csize(4) usize(4) nameLen(2) extraLen(2) then name + extra, then data.
      const flags = buf.readUInt16LE(localOffset + 6);
      const fileNameLen = buf.readUInt16LE(localOffset + 26);
      const extraFieldLen = buf.readUInt16LE(localOffset + 28);
      zipDataStartOffset = localOffset + 30 + fileNameLen + extraFieldLen;
      const isDeflated = method === 8;
      const bit1 = (flags & 0x08) !== 0; // data descriptor after data; csize from CD is then reliable

      let data;
      const raw = buf.slice(zipDataStartOffset, zipDataStartOffset + csize);
      if (isDeflated) {
        try { data = zlib.inflateSync(raw); }
        catch { try { data = zlib.inflateRawSync(raw); } catch { data = raw; } }
      } else {
        data = raw; // stored
      }
      const xml = data.toString("utf8");

      // Map paragraph / table-row / break tags to newlines, strip the rest.
      return xml
        .replace(/<\/w:p>/gi, "\n")
        .replace(/<\/w:tr>/gi, "\n")
        .replace(/<\/w:tc>/gi, "\t")
        .replace(/<w:tab[^>]*\/>/g, "   ")
        .replace(/<w:br[^>]*\/>/g, "\n")
        .replace(/<[^>]+>/g, "")
        .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ")
        .replace(/[ \t]+/g, " ")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
    }

    pos += 46 + nameLen + extraLen + commentLen;
  }

  return ""; // document.xml not found
}