import { githubPort } from "@/lib/github/client";
import { dbStore } from "@/lib/db/queries";
import type { Deps } from "./ports";

/** The real GitHub + Neon wiring used by every route that runs the pipeline. */
export const liveDeps = (): Deps => ({ gh: githubPort, store: dbStore, appUrl: process.env.APP_URL!, now: () => new Date() });
