import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getIronSession, type IronSession } from "iron-session";

export interface SessionData { userId?: number; login?: string; avatarUrl?: string; oauthState?: string }

export async function getSession(): Promise<IronSession<SessionData>> {
  const password = process.env.SESSION_SECRET;
  if (!password || password.length < 32) throw new Error("SESSION_SECRET must be set and at least 32 characters");
  return getIronSession<SessionData>(await cookies(), {
    password,
    cookieName: "rg_session",
    cookieOptions: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 24 * 7 },
  });
}

export async function requireUser(): Promise<{ userId: number; login: string }> {
  const s = await getSession();
  if (!s.userId || !s.login) redirect("/app");
  return { userId: s.userId, login: s.login };
}

export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  return !!origin && origin === new URL(process.env.APP_URL!).origin;
}
