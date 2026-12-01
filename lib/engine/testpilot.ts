import type { ImpactResult, Match, RegisteredTest, SelectedTest } from "./types";

export function selectTests(impact: ImpactResult, matches: Match[], registry: RegisteredTest[]): SelectedTest[] {
  const impacted = new Set(impact.modules.map((m) => m.module));
  const guards = new Map<string, string[]>();
  for (const m of matches.filter((x) => x.used)) for (const t of m.tests) guards.set(t, [...(guards.get(t) ?? []), m.id]);
  return registry.map((t) => {
    const reasons: string[] = [];
    if (t.smoke) reasons.push("mandatory smoke");
    const mods = t.modules.filter((m) => impacted.has(m));
    if (mods.length) reasons.push(`covers ${mods.join(", ")}`);
    if (guards.has(t.id)) reasons.push(`guards ${guards.get(t.id)!.join(", ")}`);
    return { ...t, reasons, selected: reasons.length > 0 };
  });
}
