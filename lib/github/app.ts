import { App } from "@octokit/app";

/** Vercel stores multi-line keys with escaped newlines (backslash + n); restore real newlines. */
export function normalizePrivateKey(key: string): string {
  return key.replace(/\\n/g, "\n");
}

let app: App | null = null;
export function githubApp(): App {
  if (!app) {
    const { GITHUB_APP_ID, GITHUB_APP_PRIVATE_KEY, GITHUB_WEBHOOK_SECRET, GITHUB_APP_CLIENT_ID, GITHUB_APP_CLIENT_SECRET } = process.env;
    if (!GITHUB_APP_ID || !GITHUB_APP_PRIVATE_KEY || !GITHUB_WEBHOOK_SECRET || !GITHUB_APP_CLIENT_ID || !GITHUB_APP_CLIENT_SECRET) throw new Error("GitHub App environment variables are not set");
    app = new App({
      appId: GITHUB_APP_ID,
      privateKey: normalizePrivateKey(GITHUB_APP_PRIVATE_KEY),
      webhooks: { secret: GITHUB_WEBHOOK_SECRET },
      oauth: { clientId: GITHUB_APP_CLIENT_ID, clientSecret: GITHUB_APP_CLIENT_SECRET },
    });
  }
  return app;
}
