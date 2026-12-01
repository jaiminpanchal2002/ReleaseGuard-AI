import { getSession, sameOrigin } from "@/lib/auth/session";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return new Response("forbidden", { status: 403 });
  (await getSession()).destroy();
  return Response.redirect(new URL("/app", process.env.APP_URL), 303);
}
