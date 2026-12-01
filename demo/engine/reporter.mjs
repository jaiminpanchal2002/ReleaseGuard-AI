// node:test reporter that emits one JSON line per finished top-level test.
export default async function* jsonLines(source) {
  for await (const e of source) {
    if (e.type !== "test:pass" && e.type !== "test:fail") continue;
    if (e.data.nesting !== 0 || e.data.details?.type === "suite") continue;
    const err = e.data.details?.error;
    yield JSON.stringify({
      status: e.type === "test:pass" ? "pass" : "fail",
      name: e.data.name,
      file: e.data.file,
      ms: Math.round(e.data.details?.duration_ms ?? 0),
      error: err ? String(err.cause?.message ?? err.message).split("\n")[0] : undefined,
    }) + "\n";
  }
}
