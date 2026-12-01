# ReleaseGuard AI: working demo

A small, real version of the ReleaseGuard pipeline running against **PrimeShop**, a demo shop with synthetic data and a fake payment gateway. Nothing here is mocked. The diff is parsed, applied to the app, and the selected tests actually run. The decision comes from those results.

## Run it

From the project root (`D:\ReleaseGuard AI`), run `npm start` and open http://localhost:4000/demo. See the root [README](../README.md) for Vercel deployment.

## Demo script (about 2 minutes)

1. **PR #142 "Allow quantity-based coupons"** is selected. Click **Run ReleaseGuard**.
2. Walk the audience through the cards as they appear:
   - **ChangeIQ** shows the diff and flags that the `Math.min` cap was removed and that `refundable` changed.
   - **ImpactGraph** shows that Checkout feeds Payments, Orders, Inventory and Refunds.
   - **BugDNA** recalls BUG-207 (negative totals, 0.68) and BUG-311 (refund larger than the charge, 0.54).
   - **TestPilot** selects 10 of the 13 registered tests and gives the reason for each.
   - **Execution** streams real results. `refunds-never-exceed-charge` fails: *refund 90.00 exceeds captured charge 36.00*.
   - **RiskIQ** scores 67 out of 100. **ReleaseGate** returns **NO_GO** because a critical test failed.
3. Select **PR #143**, the corrected version, and run it. All tests pass and the result is **GO**.
4. Click **Download report** to show the evidence trail.

## How it works

```
scenarios/pr-14x.diff ─► ChangeIQ ─► ImpactGraph ─► BugDNA ─► TestPilot ─► build candidate ─► node:test runner ─► RiskIQ ─► ReleaseGate
                          (diff)     (modules.json) (defects.json) (tests.json)  (baseline + diff)   (isolated process)   (policy.json)
```

| Path | What it is |
|---|---|
| `engine/index.js` | `runRelease(scenarioId, { onStage })`, the single entry point |
| `engine/changeiq.js` | Unified diff parser, changed functions and risk signals |
| `engine/impact.js` | Downstream module traversal |
| `engine/bugdna.js` | Hybrid retrieval over verified defects (TF-IDF, module proximity and severity) |
| `engine/testpilot.js` | Deterministic test selection (smoke, module and defect maps) |
| `engine/execute.js` | Applies the diff to a copy of the baseline and runs registered tests only |
| `engine/decide.js` | Weighted risk score and gate policy |
| `primeshop/baseline/` | The PrimeShop app (auth, products, cart, checkout, payments, orders, inventory, refunds) |
| `tests/primeshop/` | 13 regression tests for PrimeShop |
| `tests/engine/` | Unit and integration tests for the engine |
| `data/` | Module map, defect history, test registry, policy, scenarios |
| `../api/` | HTTP handlers used by both the local server and Vercel |

## Tests

Run from the project root:

```powershell
npm test                # engine unit + integration tests (includes both scenarios end to end)
npm run test:primeshop  # PrimeShop regression suite against the baseline
```

## Safety rules the demo follows

- Tests run through a fixed command (`node --test` with registered files only). No shell, and no text from the diff reaches the command line.
- Diff paths are validated, and each candidate is built in its own folder under the system temp directory, together with that run's evidence.
- Runs have a per-test timeout and an overall timeout. A timeout or a failed build gives **INCOMPLETE**, never GO.
- A failed critical test always gives **NO_GO**, whatever the score.
- Unverified defects are excluded from retrieval.

## Known limitations

- BugDNA uses local TF-IDF (plus module proximity and severity) instead of an LLM, embeddings and pgvector. The interface is the same, so the scorer can be swapped later.
- Function detection is line-based, not a real AST.
- The two pull requests are bundled diffs, not live GitHub pull requests or webhooks.
- PerfWatch is not connected, so performance risk is always 0. The UI says so.
- Tests run in a child process with a reduced environment. That is not a container sandbox.
