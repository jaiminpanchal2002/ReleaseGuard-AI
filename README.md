# ReleaseGuard AI: Know What Breaks Before You Release

Team **Quality Mavericks**: Jaimin, Alok, Prit, Vrunda.

This project holds two things on one site:

| URL | What it is |
|---|---|
| `/` | Interactive presentation (arrow keys or space to move, **F** fullscreen, **O** overview) |
| `/demo` | Working demo: analyses a PrimeShop pull request, runs real regression tests and returns GO / NO_GO |

A PDF copy of the slides is in `presentation/ReleaseGuard-AI-Presentation.pdf`.

The presentation shows a **Live demo ↗** button whenever the demo API is running next to it. Slide 15 plays a narrated walkthrough video (`public/presentation/media/releaseguard-walkthrough.mp4`).

## Run locally

Requires Node.js 20 or newer.

```powershell
cd "D:\ReleaseGuard AI"
npm install
npm run dev     # http://localhost:4000
```

Open http://localhost:4000 for the presentation and http://localhost:4000/demo for the demo.

## Deploy to Vercel

The repository is ready for Vercel with no build step. `vercel.json` routes `/` and `/demo`, and `api/` holds two serverless functions.

**Option A: Vercel CLI**

```powershell
npm i -g vercel
vercel login
cd "D:\ReleaseGuard AI"
vercel          # first run: answer the prompts (framework "Other", no build command, keep the root directory)
vercel --prod   # publish the production URL
```

**Option B: GitHub + Vercel dashboard**

1. Push this folder to a GitHub repository.
2. In Vercel, choose **Add New → Project** and import the repository.
3. Keep the defaults: Framework preset *Other*, no build command, root directory `./`.
4. Click **Deploy**.

After deploying, open `https://<your-project>.vercel.app/` for the presentation and `/demo` for the live demo. Run both pull requests once to warm up the functions before you go on stage.

### How the demo runs on Vercel

- `api/run.js` streams each pipeline stage as server-sent events. One run takes about 8 seconds, mostly deliberate pacing so an audience can follow.
- Each run builds the candidate app in `/tmp` (the only writable folder on Vercel) and runs the registered tests with `node --test` in a child process.
- The release report is sent with the final event, so the download works even though serverless instances don't share disk.
- `vercel.json` bundles `demo/engine`, `data`, `scenarios`, `primeshop` and `tests` into the functions and allows up to 60 seconds per run.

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
vercel.json     Routes and function settings
```

## Walkthrough video

Built with [HyperFrames](https://github.com/heygen-com/hyperframes) in `video/`. `build.cjs` generates `index.html` from the narration timeline in `video/data/`; the soundtrack (Windows offline voice + synthesized pad) is `video/assets/soundtrack.wav`, built by `node audio.cjs <voice-dir>`. To rebuild:

```powershell
cd video
node build.cjs
npm run check
npx hyperframes@0.10.4 render -o renders/releaseguard-walkthrough.mp4 --crf 26
```

Then copy the render to `presentation/media/`.

## Known limitations

See [demo/README.md](demo/README.md#known-limitations). The deployment config was tested with the local server, which uses the same handlers, but not yet on Vercel itself.
