import type { ImpactResult, ModuleMap } from "./types";

export function impactOf(changedPaths: string[], map: ModuleMap): ImpactResult {
  const changed = [...new Set(changedPaths.map((p) => map.files(p)).filter((m): m is string => !!m))];
  const unmapped = changedPaths.filter((p) => !map.files(p));
  const depth = new Map(changed.map((m) => [m, 0]));
  const queue = [...changed];
  while (queue.length) {
    const m = queue.shift()!;
    for (const c of map.consumers[m] ?? []) if (!depth.has(c)) { depth.set(c, depth.get(m)! + 1); queue.push(c); }
  }
  return { changed, modules: [...depth].map(([module, d]) => ({ module, depth: d, apis: map.apis?.[module] ?? [] })), unmapped };
}
