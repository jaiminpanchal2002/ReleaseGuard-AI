import { randomBytes } from "node:crypto";
import { getSession } from "@/lib/auth/session";

export async function GET() {
  const s = await getSession();
  s.oauthState = randomBytes(16).toString("hex");
  await s.save();
  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", process.env.GITHUB_APP_CLIENT_ID!);
  url.searchParams.set("redirect_uri", `${process.env.APP_URL}/api/auth/callback`);
  url.searchParams.set("state", s.oauthState);
  return Response.redirect(url, 302);
}
