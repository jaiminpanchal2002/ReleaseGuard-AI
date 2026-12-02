# ReleaseGuard AI: real product (v1) design

Status: approved in brainstorming, awaiting spec review
Date: 2026-12-01
Authors: Quality Mavericks (Jaimin, Alok, Prit, Vrunda), drafted with Claude

## 1. Goal

Turn the ReleaseGuard demo into a working product, about 75% of the full vision: a team signs in with GitHub, connects repositories, and every pull request gets an evidence-based **GO / REVIEW / NO_GO / INCOMPLETE** decision built from the real diff, the team's verified defect history, and real test results from the team's own CI.

The existing presentation (`/`) and offline demo (`/demo`) stay unchanged. The product lives at `/app`.

## 2. Decisions made

| Topic | Decision | Why |
|---|---|---|
| Where tests run | In the user's own GitHub Actions, via a ReleaseGuard workflow ReleaseGuard triggers | No untrusted code runs on ReleaseGuard; free; works on Vercel |
| Database | Neon Postgres added through Vercel Storage | Postgres per original spec, pgvector later, env vars auto-wired |
| Repo knowledge | `.releaseguard.yml` committed in each repo | Versioned and reviewed like code; language-agnostic |
| Defect sources | Closed GitHub issues labelled `bug`, plus CSV/JSON upload; human verification required | Zero effort for GitHub users, Jira exports still possible |
| Stack | Next.js (App Router) + TypeScript + Tailwind on Vercel, Octokit, Drizzle ORM + Neon, signed-cookie sessions | Matches original frontend spec; Vercel-native; reuses engine |
| Deployment | One Next.js app at the repo root serving `/`, `/demo`, `/app` | One URL for the event |

## 3. User journey

1. Visit `/app`, click **Sign in with GitHub** (GitHub App user authorization). ReleaseGuard stores GitHub user id, login, name, avatar. No passwords; user access tokens are used only during the OAuth callback to read identity and installations, then discarded.
2. **Connect repositories**: redirect to the GitHub App installation page; the user picks repos. The `installation` / `installation_repositories` webhooks record them.
3. **Repo setup page** shows status of two files on the default branch:
   - `.releaseguard.yml` (missing / invalid with errors / valid)
   - `.github/workflows/releaseguard.yml` (missing / present)
   If missing, ReleaseGuard generates starters (modules from top-level source folders, tests from detected test files) and offers **Open setup PR**, which creates a branch and a PR adding both files.
4. **Defects page**: import closed issues labelled `bug` (title, body, labels → module/severity guesses the user can edit); upload CSV/JSON; mark each defect verified (records who and when). Only verified defects are used by BugDNA.
5. **Automatic analysis** on `pull_request` opened / synchronize / reopened against the default branch.
6. **Manual analysis**: paste a PR URL from a connected repo.
7. **Analysis page** shows each stage as it completes, the decision with reasons, test evidence, risk breakdown, and **Download report** (Markdown and JSON).

## 4. Architecture and data flow

Two short, webhook-driven phases; no long-running server or queue.

**Phase A — analyse and dispatch** (trigger: `pull_request` webhook or manual request)
1. Verify webhook signature; skip if the delivery id was already processed.
2. Create or reuse the `analyses` row for (repo, PR, head SHA); mark older analyses of the same PR as `superseded`.
3. Create check run **ReleaseGuard** (status `in_progress`) on the head SHA.
4. Load `.releaseguard.yml` from the **default branch** (never from the PR) and validate it.
5. Fetch PR files and patches (GitHub API, paginated; diff text assembled from patches).
6. Run engine stages: ChangeIQ → ImpactGraph (config) → BugDNA (verified defects from DB) → TestPilot (config registry). Persist each stage's output.
7. Dispatch the ReleaseGuard workflow (`workflow_dispatch`) on the **default branch** (so the trusted workflow and config run, never the PR's copy) with inputs: `analysis_id`, `head_sha`, `tests` (space-separated test file paths, all taken from the config registry).
8. State becomes `testing`.

**Phase B — decide** (trigger: `workflow_run` completed webhook for the ReleaseGuard workflow)
1. Match the run to the analysis via `analysis_id` in the run name (the head SHA is passed as an input and checked out by the workflow; the run itself is on the default branch). Accept only `workflow_dispatch` runs whose head branch is the default branch and that were created after the analysis (re)started.
2. Download the `releaseguard-results` artifact; parse JUnit XML.
3. Map test cases to registered tests by file path; compute outcomes.
4. RiskIQ + ReleaseGate (existing policy rules); persist; complete the check run:
   - GO → `success`, REVIEW → `neutral`, NO_GO → `failure`, INCOMPLETE → `action_required`
   - summary Markdown with reasons, evidence table, risk breakdown, link to the analysis page.

**Timeout job**: Vercel cron (daily on Hobby, every 10 minutes on Pro) plus a sweep after every verified webhook delivery marks analyses in `testing` for more than 30 minutes as INCOMPLETE ("no test results received") and completes their check runs.

## 5. Components

| Unit | Responsibility | Depends on |
|---|---|---|
| `lib/engine/` | Existing pure engine (ChangeIQ, ImpactGraph, BugDNA, TestPilot, RiskIQ/ReleaseGate), ported to TypeScript, inputs passed in (no file reads) | nothing |
| `lib/config/` | Parse and validate `.releaseguard.yml` (zod schema); generate starter config | `yaml`, `zod` |
| `lib/junit/` | Parse JUnit XML into `{file, name, status, durationMs, message}` cases | `fast-xml-parser` |
| `lib/github/` | GitHub App auth, installation tokens, PR files, contents, workflow dispatch, artifact download, check runs, setup PR, issue import | `@octokit/app`, `@octokit/webhooks` |
| `lib/db/` | Drizzle schema and queries, all repo access scoped by the user's visible repos (`user_repos`) | `drizzle-orm`, `@neondatabase/serverless` |
| `lib/pipeline/` | Phase A and Phase B orchestration and state transitions | the units above |
| `app/api/github/webhook` | Verify signature, de-duplicate, route events to pipeline | `lib/github`, `lib/pipeline` |
| `app/api/auth/*` | GitHub sign-in start/callback, sign-out | `iron-session` |
| `app/api/cron/timeouts` | Timeout job (cron secret protected) | `lib/pipeline` |
| `app/app/*` | Dashboard pages: repos, repo setup, analysis, defects | `lib/db` |
| `public/` + `/demo` | Existing presentation and offline demo, moved as-is | — |
| `templates/releaseguard-workflow.yml` | Workflow committed into user repos | — |

## 6. `.releaseguard.yml` (v1 schema)

```yaml
version: 1
test_command: "npx jest {tests} --ci --reporters=default --reporters=jest-junit"
junit_path: "junit.xml"
modules:
  checkout: { paths: ["src/checkout/**"], consumers: [payments, orders, inventory] }
  payments: { paths: ["src/payments/**"], consumers: [refunds] }
tests:
  - { file: "tests/smoke/checkout.test.js", modules: [checkout], smoke: true, critical: true }
  - { file: "tests/refunds/never-exceed-charge.test.js", modules: [refunds], critical: true }
policy:
  weights: { tests: 30, change: 25, history: 20, coverage: 15, performance: 10 }
  bands: { review: 40, no_go: 65 }
```

Rules: `{tests}` is replaced by the selected file paths inside the workflow; test file paths must exist in the registry and match `^[\w./-]+$`; unknown keys are errors; a missing `policy` uses the defaults above.

## 7. ReleaseGuard workflow (in the user's repo)

`workflow_dispatch` with inputs `analysis_id`, `head_sha`, `tests`. Steps: checkout `head_sha`; set up the project (the generated starter detects Node or Python; teams may edit); run `test_command` with `{tests}` substituted; always upload `junit_path` as artifact `releaseguard-results`. `run-name: releaseguard-${{ inputs.analysis_id }}`. Default `timeout-minutes: 20`. The workflow never receives secrets from ReleaseGuard.

## 8. Data model (Neon)

- `users(id, github_id unique, login, name, avatar_url, created_at)`
- `installations(id, github_installation_id unique, account_login, created_at)`
- `user_installations(user_id, installation_id)` — filled at sign-in from the user's accessible installations
- `user_repos(user_id, repo_id)` — filled at sign-in from the repos GitHub lists for the user in each installation; dashboard access is per repo
- `repos(id, installation_id, github_repo_id unique, full_name, default_branch, updated_at)` (setup status is read live from GitHub on the repo page instead of being stored, so it can never go stale)
- `analyses(id uuid, repo_id, pr_number, head_sha, trigger, state, stages jsonb, decision, risk, check_run_id, workflow_run_id, error, created_at, decided_at)`; unique (repo_id, pr_number, head_sha)
- `defects(id, repo_id, source, external_ref, title, description, module, severity, tests text[], verified_by, verified_at, created_at)`
- `webhook_deliveries(delivery_id primary key, event, received_at)`

States: `analysing → testing → decided`, or `incomplete`, or `superseded`.

## 9. Security

- Sessions: signed, HTTP-only, `SameSite=Lax` cookies (iron-session); CSRF protection on state-changing form posts via SameSite plus origin check.
- Authorization: every dashboard and API query filters repos through `user_repos` (the repos GitHub says the signed-in user can see, refreshed at each sign-in).
- Webhooks: HMAC SHA-256 signature verification (`X-Hub-Signature-256`); duplicate deliveries ignored.
- Least-privilege GitHub App permissions: Contents read & write (write only for the setup PR branch), Pull requests read & write, Checks read & write, Actions read & write, Workflows read & write (the setup PR adds a workflow file), Issues read, Metadata read. Dashboard access per repo requires push, maintain or admin rights on it; read-only collaborators get none. Events: `installation`, `installation_repositories`, `pull_request`, `workflow_run`.
- Secrets only in Vercel env: `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, `GITHUB_WEBHOOK_SECRET`, `SESSION_SECRET`, `DATABASE_URL`, `CRON_SECRET`.
- Config read from the default branch so a PR cannot weaken its own gate.
- Only registry-declared test paths are passed to the workflow; no free-form command or AI output reaches CI.
- Uploaded CSV/JSON validated with zod; size limit 2 MB.

## 10. Failure handling

| Failure | Outcome |
|---|---|
| Config missing or invalid | INCOMPLETE, check run links to the setup page |
| Workflow file missing / dispatch fails | INCOMPLETE ("could not start tests") |
| No results within 30 minutes | INCOMPLETE ("no test results received") |
| Artifact missing or JUnit unparseable | INCOMPLETE |
| Any critical test fails | NO_GO regardless of score |
| New commit pushed mid-analysis | Previous analysis `superseded`; new analysis for the new SHA |
| GitHub API error / rate limit | One retry; then INCOMPLETE with the error recorded |

A GO is impossible unless every selected test has a parsed result and no critical test failed (unit-tested).

## 11. Demo repository

`primeshop-demo` (on the user's GitHub, created only with the user's approval): PrimeShop baseline, its 13 tests with a JUnit reporter, `.releaseguard.yml`, the workflow, verified defect seeds (imported via CSV). Two real PRs: the defective change (expected NO_GO) and the fix (expected GO).

## 12. Testing

- Unit: engine port parity (same results as the current JS engine on PR #142/#143), config schema, JUnit parser, diff assembly from GitHub patches, webhook signature and de-duplication, gate rules including "no GO without full evidence", state transitions.
- Integration: Phase A and Phase B against recorded GitHub API fixtures and a test database (no network).
- End-to-end: one real run on `primeshop-demo` (both PRs) before declaring v1 done.

## 13. Out of scope for v1

LLM layer (diff summaries, defect metadata extraction, suggested scenarios), embeddings/pgvector retrieval, PerfWatch/JMeter and the Baseline11 adapter, Jira API import, GitLab/Bitbucket, policy editor UI, organisation-level settings, billing.

## 14. Setup the user must do

1. Create the GitHub App from a prepared manifest link (pre-filled permissions, events, URLs); download the private key.
2. Add Neon Postgres in the Vercel project's Storage tab.
3. Add the remaining environment variables in Vercel.
4. Approve creation of `primeshop-demo` and its two PRs.
