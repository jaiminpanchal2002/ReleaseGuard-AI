// ImpactGraph: changed files -> owning modules -> every downstream consumer.
function impactOf(changedPaths, map) {
  const changed = [...new Set(changedPaths.map((p) => map.files[p]).filter(Boolean))];
  const unmapped = changedPaths.filter((p) => !map.files[p]);
  const depth = new Map(changed.map((m) => [m, 0]));
  const queue = [...changed];
  while (queue.length) {
    const m = queue.shift();
    for (const c of map.consumers[m] || []) {
      if (!depth.has(c)) { depth.set(c, depth.get(m) + 1); queue.push(c); }
    }
  }
  const modules = [...depth].map(([module, d]) => ({ module, depth: d, apis: map.apis[module] || [] }));
  return { changed, modules, unmapped };
}

module.exports = { impactOf };
