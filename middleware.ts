import { NextResponse, type NextRequest } from "next/server";

// Cheap gate: pages also call requireUser(), which validates the sealed cookie.
export function middleware(req: NextRequest) {
  if (!req.cookies.has("rg_session")) return NextResponse.redirect(new URL("/app", req.url));
  return NextResponse.next();
}
export const config = { matcher: ["/app/repos/:path*", "/app/analyses/:path*"] };
