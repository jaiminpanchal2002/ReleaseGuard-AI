import Link from "next/link";
import type { Decision } from "@/lib/engine/types";

const TONE: Record<string, string> = { GO: "border-go/60 bg-go/15 text-green-300", REVIEW: "border-warn/60 bg-warn/15 text-amber-300", NO_GO: "border-danger/60 bg-danger/15 text-red-300", INCOMPLETE: "border-line bg-panel text-slate-300" };
export const DecisionPill = ({ d }: { d: Decision | null }) => <span className={`rounded-full border px-3 py-0.5 text-xs font-semibold ${TONE[d ?? "INCOMPLETE"]}`}>{d ?? "running"}</span>;

export function Shell({ login, children }: { login?: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-6xl px-4 pb-16">
      <header className="flex items-center gap-4 py-5">
        <Link href="/app/repos" className="text-lg font-bold">Release<span className="text-accent">Guard</span> AI</Link>
        {/* Static pages served by rewrites: plain links, so Next does not prefetch them as app routes */}
        <a href="/" className="text-sm text-slate-400 hover:text-white">Presentation</a>
        <a href="/demo" className="text-sm text-slate-400 hover:text-white">Offline demo</a>
        {login && (
          <form action="/api/auth/logout" method="post" className="ml-auto flex items-center gap-3 text-sm text-slate-400">
            <span>@{login}</span><button className="rounded-md border border-line px-3 py-1 hover:text-white">Sign out</button>
          </form>
        )}
      </header>
      {children}
    </div>
  );
}
export const Card = ({ children, className = "" }: { children: React.ReactNode; className?: string }) => <section className={`rounded-2xl border border-line/60 bg-panel p-5 ${className}`}>{children}</section>;
