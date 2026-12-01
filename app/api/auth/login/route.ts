import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";

export async function GET() {
  if (!process.env.GITHUB_APP_CLIENT_ID || !process.env.GITHUB_APP_ID || !process.env.APP_URL) {
    return new Response("Sign-in is not configured", { status: 500 });
  }
  const s = await getSession();
  s.oauthState = randomBytes(16).toString("hex");
  await s.save();
  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", process.env.GITHUB_APP_CLIENT_ID);
  url.searchParams.set("redirect_uri", new URL("/api/auth/callback", process.env.APP_URL).toString());
  url.searchParams.set("state", s.oauthState);
  return NextResponse.redirect(url, 302);
}
