# ReleaseGuard AI: Know What Breaks Before You Release

Team **Quality Mavericks**: Jaimin, Alok, Prit, Vrunda.

This project holds two things on one site:

| URL | What it is |
|---|---|
| `/` | Interactive presentation (arrow keys or space to move, **F** fullscreen, **O** overview) |
| `/demo` | Working demo: analyses a PrimeShop pull request, runs real regression tests and returns GO / NO_GO |
| `/app` | The real product: sign in with GitHub, connect repos, ReleaseGuard checks on every pull request |

A PDF copy of the slides is in `public/presentation/ReleaseGuard-AI-Presentation.pdf`.

The presentation shows a **Live demo ↗** button whenever the demo API is running next to it. Slide 15 plays a narrated walkthrough video (`public/presentation/media/releaseguard-walkthrough.mp4`).

## Real product setup

One-time setup (GitHub App, Neon database, environment variables) is in [docs/github-app-setup.md](docs/github-app-setup.md). Design: [docs/superpowers/specs/2026-12-01-releaseguard-real-app-design.md](docs/superpowers/specs/2026-12-01-releaseguard-real-app-design.md).

The ReleaseGuard workflow runs from the default branch and reads `.releaseguard.yml` from it. PRs with 3000+ changed files end INCOMPLETE. Jest repos need `JEST_JUNIT_ADD_FILE_ATTRIBUTE=true`; the generated starter sets it.

## Run locally

Requires Node.js 20 or newer.

```powershell
cd "D:\ReleaseGuard AI"
npm install
npm run dev     # http://localhost:4000
```

Open http://localhost:4000 for the presentation and http://localhost:4000/demo for the demo.

## Deploy to Vercel

This is a Next.js app. Vercel detects the framework and runs `npm run build`; no extra settings are needed. `vercel.json` only holds the cron schedule for the timeout sweep. It runs daily (`0 3 * * *`) because Vercel Hobby only allows daily crons; every verified webhook delivery also runs the sweep. On Vercel Pro you can set it to `*/10 * * * *`.

```powershell
npm i -g vercel
vercel login
cd "D:\ReleaseGuard AI"
vercel          # first run: answer the prompts, keep the root directory
vercel --prod   # publish the production URL
```

Or push the folder to GitHub and import the repository in the Vercel dashboard with the defaults.

### How the demo runs on Vercel

- `/`, `/media/*` and `/demo` are static files under `public/`, mapped by the rewrites in `next.config.ts`.
- The demo API is `app/api/bootstrap` and `app/api/run`. `app/api/run` streams each pipeline stage as server-sent events; one run takes about 8 seconds, mostly deliberate pacing so an audience can follow.
- Each run builds the candidate app in the OS temp folder and runs the registered tests with `node --test` in a child process. The release report is sent with the final event.
- `outputFileTracingIncludes` in `next.config.ts` bundles `demo/` into the functions, and `maxDuration` allows up to 60 seconds per run.

## Tests

```powershell
npm test                    # app tests (vitest)
npm run test:demo-engine    # demo engine unit + integration tests
npm run test:primeshop      # PrimeShop regression suite on the baseline
```

## Layout

```
app/            Next.js App Router (API routes for the demo)
public/         Static presentation (/), media and demo UI (/demo)
demo/           Engine, PrimeShop app, tests, data, demo UI  (see demo/README.md)
video/          HyperFrames project for the walkthrough video (node build.cjs, then npm run check / npm run render)
vercel.json     Cron schedule (timeout sweep for stale analyses)
```

## Walkthrough video

Built with [HyperFrames](https://github.com/heygen-com/hyperframes) in `video/`. `build.cjs` generates `index.html` from the narration timeline in `video/data/`; the soundtrack (Windows offline voice + synthesized pad) is `video/assets/soundtrack.wav`, built by `node audio.cjs <voice-dir>`. To rebuild:

```powershell
cd video
node build.cjs
npm run check
npx hyperframes@0.10.4 render -o renders/releaseguard-walkthrough.mp4 --crf 26
```

Then copy the render to `public/presentation/media/`.

## Known limitations

Demo: see [demo/README.md](demo/README.md#known-limitations). The deployment config was tested with the local server, which uses the same handlers, but not yet on Vercel itself.

Real product (v1):
- No LLM layer. Defect search is TF-IDF, with no embeddings.
- Performance risk is not measured.
- GitHub only.
- Function detection is line-based.
- **Test evidence comes from the PR's own code.** The workflow and config are trusted (default branch), but the test files and `npm ci` run from the PR head. A same-repo PR that edits a critical test could make it pass. Mitigations: require review on test changes (CODEOWNERS), and the planned next step of running registered test files from the default branch.
- Timeouts are swept once a day by Vercel cron (Hobby plan) and on every webhook delivery, so a stuck analysis can stay "testing" until the next delivery.
- The ReleaseGuard workflow runs from the default branch and reads `.releaseguard.yml` from it.
- PRs with 3000+ changed files end INCOMPLETE.
- Jest repos need `JEST_JUNIT_ADD_FILE_ATTRIBUTE=true` (the generated starter sets it).
- Verdicts protect against honest mistakes, not a malicious PR author: the tests run the PR's own code, which can change its own tests or their output. Only `workflow_dispatch` runs of the ReleaseGuard workflow on the default branch are accepted.
- On Vercel Hobby the timeout cron runs once a day; stale analyses are also expired whenever a webhook arrives.
- Pull requests from forks are not tested automatically; they end INCOMPLETE until a maintainer pastes the PR link in ReleaseGuard to start the analysis.
- Dashboard access is per repository: you see the repos GitHub lists for you at sign-in. After installing the app on more repos, or gaining access to one, sign out and in again.
