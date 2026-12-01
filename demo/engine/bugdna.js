// BugDNA: hybrid retrieval over verified defects = lexical TF-IDF similarity + module proximity + severity.
// shortcut: local TF-IDF instead of embeddings + pgvector; same interface, swap the scorer for production.
const STOP = new Set(["the", "and", "was", "for", "from", "that", "with", "when", "into", "instead", "after", "before", "same", "time", "then", "they", "this", "are", "but", "not", "kept", "alive"]);

function stem(w) {
  if (w.endsWith("eed")) return w; // exceed, proceed: the "ed" is part of the word
  for (const s of ["able", "ing", "ed", "es", "s", "e"]) {
    if (w.endsWith(s) && w.length - s.length >= 3) {
      const base = w.slice(0, -s.length);
      // capped -> cap, stopping -> stop
      return (s === "ed" || s === "ing") && /([b-df-hj-np-tv-z])\1$/.test(base) ? base.slice(0, -1) : base;
    }
  }
  return w;
}

const tokenize = (text) =>
  String(text).replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z]+/)
    .filter((w) => w.length >= 3 && !STOP.has(w)).map(stem);

function retrieve({ tokens, impact, defects, minScore = 0.35, topK = 5 }) {
  const verified = defects.filter((d) => d.verified);
  const docs = verified.map((d) => tokenize(`${d.title} ${d.description} ${d.module}`));
  const df = new Map();
  for (const doc of docs) for (const t of new Set(doc)) df.set(t, (df.get(t) || 0) + 1);
  const idf = (t) => Math.log((docs.length + 1) / ((df.get(t) || 0) + 1)) + 1;
  const vec = (toks) => {
    const v = new Map();
    for (const t of toks) v.set(t, (v.get(t) || 0) + idf(t));
    return v;
  };
  const cosine = (a, b) => {
    let dot = 0, na = 0, nb = 0;
    for (const [t, x] of a) { na += x * x; if (b.has(t)) dot += x * b.get(t); }
    for (const [, y] of b) nb += y * y;
    return dot ? dot / Math.sqrt(na * nb) : 0;
  };

  const q = vec(tokenize(tokens.join(" ")));
  const depthOf = new Map(impact.modules.map((m) => [m.module, m.depth]));
  const proximity = (mod) => (depthOf.has(mod) ? ([1, 0.7, 0.5][depthOf.get(mod)] ?? 0.3) : 0);

  // Severity is part of relevance: a matching critical defect matters more than a matching cosmetic one.
  const SEVERITY = { critical: 1, high: 0.75, medium: 0.5, low: 0.25 };
  const matches = verified.map((d, i) => {
    const lexical = cosine(q, vec(docs[i]));
    const score = +(0.5 * lexical + 0.3 * proximity(d.module) + 0.2 * (SEVERITY[d.severity] ?? 0)).toFixed(2);
    return { id: d.id, title: d.title, module: d.module, severity: d.severity, tests: d.tests, lexical: +lexical.toFixed(2), score };
  }).sort((a, b) => b.score - a.score).slice(0, topK);

  for (const m of matches) m.used = m.score >= minScore;
  return { matches, unverifiedSkipped: defects.length - verified.length };
}

module.exports = { retrieve, tokenize };
