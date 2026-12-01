import type { NextConfig } from "next";

const config: NextConfig = {
  async rewrites() {
    return [
      { source: "/", destination: "/presentation/index.html" },
      { source: "/media/:file", destination: "/presentation/media/:file" },
      { source: "/demo", destination: "/demo/index.html" },
    ];
  },
  // demo/engine spawns `node --test` and reads demo/ files at runtime
  outputFileTracingIncludes: { "/api/run": ["./demo/**/*"], "/api/bootstrap": ["./demo/data/**/*"], "/api/repos/[id]/setup-pr": ["./templates/**/*"] },
};
export default config;
