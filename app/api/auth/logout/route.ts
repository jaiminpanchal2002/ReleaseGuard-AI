import { NextResponse } from "next/server";
import { getSession, sameOrigin } from "@/lib/auth/session";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return new Response("forbidden", { status: 403 });
  (await getSession()).destroy();
  return NextResponse.redirect(new URL("/app", process.env.APP_URL), 303);
}
