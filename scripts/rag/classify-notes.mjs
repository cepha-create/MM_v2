#!/usr/bin/env node
/**
 * Classify raw notes against the official KICD objectives using a cheap LLM
 * (DeepSeek via OpenRouter).
 *
 * For every unprocessed `raw_notes` row for a (grade, subject):
 *   1. split the body into ~450-token chunks (splitIntoChunks)
 *   2. send [chunk + the full objective list] to the LLM
 *   3. get the best-matching strand / sub-strand / objective / match score
 *   4. drop 'no' matches (< threshold), merge adjacent same-label chunks
 *   5. insert surviving chunks into `note_chunks` (embedding added later by
 *      embed-chunks.mjs) and mark the raw_notes row processed
 *
 * Tagging is by which KICD specific learning outcome the chunk helps satisfy —
 * not just by topic.
 *
 * CLI usage:
 *   node scripts/rag/classify-notes.mjs --grade "Grade 7" --subject "Integrated Science"
 *   node scripts/rag/classify-notes.mjs --grade "Grade 7" --subject "Integrated Science" --limit 5
 *
 * Programmatic usage (recommended to avoid shell quoting):
 *   import { classifySubject } from "./classify-notes.mjs";
 *   await classifySubject("Grade 7", "Integrated Science", { limit: 5 });
 *
 * Needs OPENROUTER_API_KEY in scripts/.env. Re-runnable (resumes on unprocessed
 * rows). OBJECTIVE_MATCH_MIN env var tunes the drop threshold. Override the
 * model via CLASSIFY_MODEL env var.
 */

import { parseArgs, supa, getRows, llmChat, classifyModel, splitIntoChunks, sleep, enc } from "../lib/rag.mjs";

const MIN_SCORE = Number(process.env.OBJECTIVE_MATCH_MIN) || 0.5;

/**
 * Classify all unprocessed raw_notes for a (grade, subject) against the KICD
 * objectives, writing surviving chunks into `note_chunks` and marking the raw
 * rows processed. Returns summary counts.
 */
export async function classifySubject(grade, subject, { limit = null } = {}) {
  const strands = await getRows(
    "curriculum_strands",
    `grade=eq.${qenc(grade)}&subject=eq.${qenc(subject)}&order=ordering`,
  );
  if (!strands || strands.length === 0) {
    throw new Error(`No curriculum strands for ${grade} ${subject}. Run load-maps first.`);
  }

  let rows = await getRows(
    "raw_notes",
    `grade=eq.${qenc(grade)}&subject=eq.${qenc(subject)}&is_processed=eq.false&order=fetched_at`,
  );
  if (!rows?.length) return { grade, subject, notes: 0, inserted: 0, dropped: 0 };
  if (limit) rows = rows.slice(0, limit);
  console.log(`Classifying ${rows.length} raw note(s) against ${strands.length} objective(s).`);

  const objectiveBlock = buildObjectiveBlock(strands);
  let inserted = 0, dropped = 0;

  for (const note of rows) {
    const chunks = splitIntoChunks(note.body);
    console.log(`\n— ${note.title ?? note.id} (${chunks.length} chunks) —`);

    // If this note is being re-processed (e.g. a previous run partially failed),
    // clear any chunks already tagged for it so we don't duplicate them.
    const dupFilter = `grade=eq.${qenc(grade)}&subject=eq.${qenc(subject)}&source_url=eq.${qenc(note.source_url)}${
      note.title ? `&title=eq.${qenc(note.title)}` : ""
    }`;
    await supa(`/rest/v1/note_chunks?${dupFilter}`, { method: "DELETE" });

    const labeled = [];
    let failed = 0;
    for (let i = 0; i < chunks.length; i++) {
      const result = await classifyChunk(chunks[i], objectiveBlock, i);
      if (!result) {
        // Transient classifier failure (e.g. upstream rate limit). Track it so we
        // do NOT mark the note processed — re-running will retry this chunk.
        failed++;
        continue;
      }

      if (result.match === "no" || result.score < MIN_SCORE) {
        dropped++;
        console.log(`  [drop] chunk ${i} -> ${result.reason ?? "below threshold"}`);
        continue;
      }
      labeled.push({ ...result, body: chunks[i] });
      console.log(`  [tag]  ${result.strand} / ${result.sub_strand} (${result.score.toFixed(2)})`);
      await sleep(150);
    }

    const merged = mergeChunks(labeled);
    for (const c of merged) {
      await supa("/rest/v1/note_chunks", {
        method: "POST",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({
          grade, subject,
          strand: c.strand, sub_strand: c.sub_strand, objective: c.objective,
          title: note.title, body: c.body, source_url: note.source_url,
          alignment_score: c.score, objective_match: c.match, llm_reason: c.reason,
        }),
      });
      inserted++;
    }

    // Only mark the note processed if every chunk was classified. If transient
    // failures occurred (e.g. upstream rate limit), leave is_processed=false so a
    // re-run retries the missing chunks instead of silently losing them. To avoid
    // re-inserting duplicates for already-tagged chunks, we also delete any
    // existing note_chunks rows for this raw note before re-inserting.
    if (failed === 0) {
      await supa(`/rest/v1/raw_notes?id=eq.${note.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_processed: true }),
      });
    } else {
      console.log(`  [warn] ${failed} chunk(s) failed to classify — leaving note unprocessed for retry.`);
    }
  }

  console.log(`\n  ${subject}: inserted ${inserted}, dropped ${dropped}.`);
  return { grade, subject, notes: rows.length, inserted, dropped };
}

async function classifyChunk(chunk, objectiveBlock, index) {
  const sys =
    "You align CBC notes to the official KICD curriculum. Given the list of strands/sub-strands/objectives and one note chunk, decide which objective the chunk best helps a learner meet. If it matches none, return match=no. Respond ONLY with valid JSON.";
  const user =
    `OFFICIAL OBJECTIVES:\n${objectiveBlock}\n\nNOTE CHUNK:\n"""\n${chunk}\n"""\n\n` +
    `Return JSON: {"strand": string, "sub_strand": string|null, "objective": string, "match": "yes"|"partial"|"no", "score": number 0-1, "reason": string}`;

  try {
    const content = await llmChat([
      { role: "system", content: sys },
      { role: "user", content: user },
    ], { model: classifyModel() });
    const parsed = JSON.parse(stripJsonFences(content));
    return normalize(parsed);
  } catch (err) {
    console.error(`  [warn] classifier failed on chunk ${index}: ${err.message}`);
    return null;
  }
}

function normalize(o) {
  const score = Number(o.score);
  const match = ["yes", "partial", "no"].includes(o.match) ? o.match : "partial";
  if (!o.strand) return null;
  return {
    strand: String(o.strand),
    sub_strand: o.sub_strand ? String(o.sub_strand) : null,
    objective: o.objective ? String(o.objective) : "",
    match,
    score: Number.isFinite(score) ? Math.max(0, Math.min(1, score)) : 0.5,
    reason: o.reason ? String(o.reason) : "",
  };
}

function stripJsonFences(s) {
  return s.replace(/^```(?:json)?/i, "").replace(/```\s*$/, "").trim();
}

function mergeChunks(labeled) {
  const out = [];
  for (const c of labeled) {
    const last = out[out.length - 1];
    if (last && last.strand === c.strand && last.sub_strand === c.sub_strand) {
      last.body = `${last.body}\n\n${c.body}`;
      last.score = Math.max(last.score, c.score);
      last.match = last.match === "yes" || c.match === "yes" ? "yes" : last.match;
    } else {
      out.push({ ...c });
    }
  }
  return out;
}

function buildObjectiveBlock(strands) {
  const byStrand = {};
  for (const s of strands) (byStrand[s.strand] ??= []).push(s);
  const lines = [];
  let si = 1;
  for (const [strand, subs] of Object.entries(byStrand)) {
    lines.push(`Strand ${si}: ${strand}`);
    subs.forEach((s) => {
      lines.push(`  - ${s.sub_strand ?? "(no sub-strand)"}`);
      lines.push(`      Objective: ${s.objective}`);
    });
    si++;
  }
  return lines.join("\n");
}

function quote(v) {
  return String(v).replace(/['\\]/g, "");
}
/** URL-encode (after removing quotes) for use in a filter value. */
function qenc(v) {
  return enc(quote(v));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const grade = args.grade;
  const subject = args.subject;
  const limit = args.limit ? Number(args.limit) : null;

  if (!grade || !subject) {
    console.error('Usage: node scripts/rag/classify-notes.mjs --grade "Grade 7" --subject "Subject" [--limit N]');
    process.exit(1);
  }
  const res = await classifySubject(grade, subject, { limit });
  if (res.notes === 0) {
    console.log("No unprocessed raw notes for this subject.");
    process.exit(0);
  }
  console.log(`Next: node scripts/embed-chunks.mjs --grade "${grade}" --subject "${subject}"`);
}

// Run the CLI path when executed directly.
if (process.argv[1]?.endsWith("classify-notes.mjs")) {
  main().catch((err) => { console.error(err); process.exit(1); });
}
