import { App } from "@octokit/app";

let app: App | null = null;
export function githubApp(): App {
  if (!app) {
    const { GITHUB_APP_ID, GITHUB_APP_PRIVATE_KEY, GITHUB_WEBHOOK_SECRET, GITHUB_APP_CLIENT_ID, GITHUB_APP_CLIENT_SECRET } = process.env;
    if (!GITHUB_APP_ID || !GITHUB_APP_PRIVATE_KEY || !GITHUB_WEBHOOK_SECRET || !GITHUB_APP_CLIENT_ID || !GITHUB_APP_CLIENT_SECRET) throw new Error("GitHub App environment variables are not set");
    app = new App({
      appId: GITHUB_APP_ID,
      privateKey: GITHUB_APP_PRIVATE_KEY.replace(/\n/g, "\n"), // Vercel stores multi-line keys with escaped newlines
      webhooks: { secret: GITHUB_WEBHOOK_SECRET },
      oauth: { clientId: GITHUB_APP_CLIENT_ID, clientSecret: GITHUB_APP_CLIENT_SECRET },
    });
  }
  return app;
}
