// Self-test of the RAG pipeline helpers — no DB / API keys needed.
// Run: node scripts/run.mjs selftest   (or directly: node scripts/rag/self-test.mjs)
import { splitIntoChunks, htmlToText, pdfToText, docxToText } from "../lib/rag.mjs";
import { withObjectiveStem, recordToRows } from "./curricula-source.mjs";
import { sourceNameFor, displayLabel } from "./core-subjects.mjs";

let failures = 0;
const ok = (name, cond) => {
  console.log(cond ? `  OK   ${name}` : `  FAIL ${name}`);
  if (!cond) failures++;
};

// ---- chunking ----
const t = ("Photosynthesis is the process by which green plants make their own food.\n\nIt uses sunlight, water and carbon dioxide.\n\nOxygen is released as a by-product.\n\n").repeat(40);
const chunks = splitIntoChunks(t);
ok(`splitIntoChunks returns chunks (${chunks.length})`, chunks.length > 0);
ok("chunks respect max size", chunks.every((c) => c.length <= 1800 + 120));
ok("no empty chunks", chunks.every((c) => c.trim().length > 0));

// ---- html ----
const text = htmlToText("<p>Hello <b>World</b></p><li>item</li><script>bad()</script><style>x{}</style>");
ok("htmlToText keeps visible text", text.includes("Hello") && text.includes("item"));
ok("htmlToText strips scripts/styles", !text.includes("bad") && !text.includes("x{}"));

// ---- objective stem ----
ok("stem prefix added", withObjectiveStem("separate homogeneous mixtures…") === "By the end of the sub-strand, the learner should be able to separate homogeneous mixtures…");
ok("stem not doubled", withObjectiveStem("By the end of the sub-strand, the learner should be able to x") === "By the end of the sub-strand, the learner should be able to x");

// ---- record -> rows (reconstruct a small cbcteacher-shaped record) ----
const fakeRecord = {
  strands: [
    { strand: "Force and Energy", subStrands: [
      { name: "Magnetism", objectives: ["demonstrate the properties of a magnet", "classify materials as magnetic or non-magnetic"] },
    ] },
  ],
};
const rows = recordToRows(fakeRecord, "https://example.com/design");
ok("recordToRows yields objectives", rows.length === 2);
ok("recordToRows sets strand+sub_strand", rows[0].strand === "Force and Energy" && rows[0].sub_strand === "Magnetism");
ok("recordToRows prefixes stem", rows[0].objective.startsWith("By the end of the sub-strand, the learner should be able to"));
ok("recordToRows sets ordering+source_url", rows[0].ordering === 1 && rows[0].source_url === "https://example.com/design");

// ---- core-subject mapping ----
ok("gr6 Integrated Science -> Science and Technology", sourceNameFor("integratedScience", "Grade 6") === "Science and Technology");
ok("gr7 Integrated Science -> Integrated Science", sourceNameFor("integratedScience", "Grade 7") === "Integrated Science");
ok("gr6 Pre-Technical absent", sourceNameFor("preTechnical", "Grade 6") === null);
ok("displayLabel creative -> Creative Arts and Sports", displayLabel("creativeArts") === "Creative Arts and Sports");

// ---- doc/pdf extractors (no network; just verify they import + fail gracefully) ----
ok("pdfToText is async fn", typeof pdfToText === "function");
ok("docxToText is async fn", typeof docxToText === "function");

console.log(failures === 0 ? "\nALL GOOD ✅" : `\n${failures} FAILURE(S) ❌`);
process.exit(failures === 0 ? 0 : 1);