export function parsePrUrl(input: string): { fullName: string; prNumber: number } | null {
  try {
    const u = new URL(input.trim());
    const m = u.hostname === "github.com" ? u.pathname.match(/^\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)/) : null;
    return m ? { fullName: `${m[1]}/${m[2]}`, prNumber: Number(m[3]) } : null;
  } catch { return null; }
}
