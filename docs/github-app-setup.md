# Setting up ReleaseGuard (one-time)

## 1. Create the GitHub App
1. Go to https://github.com/settings/apps/new (or your organisation's Settings → Developer settings → GitHub Apps → New).
2. Fill in:
   - **GitHub App name:** `ReleaseGuard AI` (must be unique; note the slug in the URL afterwards)
   - **Homepage URL:** `https://release-guard-ai.vercel.app/app`
   - **Callback URL:** `https://release-guard-ai.vercel.app/api/auth/callback`
   - Tick **Request user authorization (OAuth) during installation**
   - **Webhook URL:** `https://release-guard-ai.vercel.app/api/github/webhook`
   - **Webhook secret:** a long random string (save it)
3. **Repository permissions:** Actions: Read and write · Checks: Read and write · Contents: Read and write · Issues: Read-only · Metadata: Read-only · Pull requests: Read and write · Workflows: Read and write
4. **Subscribe to events:** Pull request · Workflow run (Installation events are sent automatically)
5. **Where can this app be installed:** Only on this account (for the demo)
6. Create, then on the app page: **Generate a new client secret** (save it) and **Generate a private key** (downloads a `.pem`).

## 2. Add the database
Vercel → project → Storage → Create → Neon Postgres → connect to the project. `DATABASE_URL` is added automatically.
Then locally: `vercel env pull .env` and `npm run db:migrate` (drizzle-kit reads `.env`). Do not commit `.env`; it holds secrets and is git-ignored.

## 3. Environment variables (Vercel → Settings → Environment Variables)
| Name | Value |
|---|---|
| GITHUB_APP_ID | App ID from the app page |
| GITHUB_APP_SLUG | the app's URL slug, e.g. `releaseguard-ai` |
| GITHUB_APP_CLIENT_ID | Client ID |
| GITHUB_APP_CLIENT_SECRET | the client secret |
| GITHUB_APP_PRIVATE_KEY | contents of the `.pem` file |
| GITHUB_WEBHOOK_SECRET | the webhook secret |
| SESSION_SECRET | 32+ random characters |
| CRON_SECRET | random string (Vercel sends it to the timeout cron; `vercel.json` runs it daily, which Hobby allows; on Pro you can change the schedule to `*/10 * * * *`) |
| APP_URL | `https://release-guard-ai.vercel.app` |

Redeploy after saving.

## 4. Demo repository
```powershell
node scripts/make-demo-repo.mjs ..\primeshop-demo
```
Push it as `primeshop-demo` on your account, install the ReleaseGuard app on it (if you were already signed in to ReleaseGuard, sign out and sign in again so the repo list refreshes), sign in at `/app`, upload `defects.csv` and verify the defects. Then create two branches from `main`, apply `primeshop-pr-142.diff` and `primeshop-pr-143.diff` (`git apply`), push, and open a pull request for each.

Pull requests must target the default branch (`main`). ReleaseGuard runs the workflow from the default branch, not from the pull request, so `.github/workflows/releaseguard.yml` and `.releaseguard.yml` must be merged to `main` first. The demo repository's `main` already contains both files, so push `main` before opening the pull requests.

Expected verdicts (checked by `tests/smoke/demo-verdicts.test.ts`, which runs the real pipeline on the built demo repo):

| Pull request | Decision | Risk | Why |
|---|---|---|---|
| #142 (`primeshop-pr-142.diff`) | NO_GO | 67 | Critical test `refunds-never-exceed-charge` fails (a refund of 90.00 exceeds the 36.00 captured charge). `checkout-total-never-negative` also fails twice (total -30; per-item discount 60 exceeds subtotal 50). 8 of 10 selected tests pass. |
| #143 (`primeshop-pr-143.diff`) | GO | 20 | All 10 selected tests pass, including the critical refund test. The closest past defect (BUG-207) scores 0.61. |
