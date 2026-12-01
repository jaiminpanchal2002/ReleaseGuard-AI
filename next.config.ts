import type { NextConfig } from "next";

const config: NextConfig = {
  // Old URLs from before the move to public/ (shared links keep working).
  async redirects() {
    return [
      { source: "/presentation/ReleaseGuard-AI-Presentation.html", destination: "/", permanent: true },
      { source: "/demo/ui/index.html", destination: "/demo", permanent: true },
    ];
  },
  async rewrites() {
    return [
      { source: "/", destination: "/presentation/index.html" },
      { source: "/media/:file", destination: "/presentation/media/:file" },
      { source: "/demo", destination: "/demo/index.html" },
    ];
  },
  // demo/engine spawns `node --test` and reads demo/ files at runtime
  outputFileTracingIncludes: { "/api/run": ["./demo/**/*"], "/api/bootstrap": ["./demo/data/**/*"], "/api/repos/*/setup-pr": ["./templates/**/*"] },
};
export default config;
