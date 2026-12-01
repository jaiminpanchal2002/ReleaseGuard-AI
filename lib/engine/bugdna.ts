import type { Defect, ImpactResult, Match } from "./types";

const STOP = new Set(["the", "and", "was", "for", "from", "that", "with", "when", "into", "instead", "after", "before", "same", "time", "then", "they", "this", "are", "but", "not", "kept", "alive"]);
const SEVERITY = { critical: 1, high: 0.75, medium: 0.5, low: 0.25 } as const;

export function stem(w: string): string {
  if (w.endsWith("eed")) return w;
  for (const s of ["able", "ing", "ed", "es", "s", "e"]) {
    if (w.endsWith(s) && w.length - s.length >= 3) {
      const base = w.slice(0, -s.length);
      return (s === "ed" || s === "ing") && /([b-df-hj-np-tv-z])\1$/.test(base) ? base.slice(0, -1) : base;
    }
  }
  return w;
}

export const tokenize = (text: string) =>
  String(text).replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 3 && !STOP.has(w)).map(stem);

export function retrieve({ tokens, impact, defects, minScore = 0.4, topK = 5 }: { tokens: string[]; impact: ImpactResult; defects: Defect[]; minScore?: number; topK?: number }) {
  const verified = defects.filter((d) => d.verified);
  const docs = verified.map((d) => tokenize(`${d.title} ${d.description} ${d.module}`));
  const df = new Map<string, number>();
  for (const doc of docs) for (const t of new Set(doc)) df.set(t, (df.get(t) ?? 0) + 1);
  const idf = (t: string) => Math.log((docs.length + 1) / ((df.get(t) ?? 0) + 1)) + 1;
  const vec = (toks: string[]) => { const v = new Map<string, number>(); for (const t of toks) v.set(t, (v.get(t) ?? 0) + idf(t)); return v; };
  const cosine = (a: Map<string, number>, b: Map<string, number>) => {
    let dot = 0, na = 0, nb = 0;
    for (const [t, x] of a) { na += x * x; if (b.has(t)) dot += x * b.get(t)!; }
    for (const [, y] of b) nb += y * y;
    return dot ? dot / Math.sqrt(na * nb) : 0;
  };
  const q = vec(tokenize(tokens.join(" ")));
  const depthOf = new Map(impact.modules.map((m) => [m.module, m.depth]));
  const proximity = (mod: string) => (depthOf.has(mod) ? ([1, 0.7, 0.5][depthOf.get(mod)!] ?? 0.3) : 0);
  const matches: Match[] = verified.map((d, i) => {
    const lexical = cosine(q, vec(docs[i]));
    const score = +(0.5 * lexical + 0.3 * proximity(d.module) + 0.2 * SEVERITY[d.severity]).toFixed(2);
    return { id: d.id, title: d.title, module: d.module, severity: d.severity, tests: d.tests, lexical: +lexical.toFixed(2), score, used: false };
  }).sort((a, b) => b.score - a.score).slice(0, topK);
  for (const m of matches) m.used = m.score >= minScore;
  return { matches, unverifiedSkipped: defects.length - verified.length };
}
