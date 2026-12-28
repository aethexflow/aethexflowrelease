# AethexFlow 1.0.0 — bug sweep and verification report (this pass)

This note documents what was actually checked and fixed in this pass, on top of the
history already recorded further down this file from the v5.3 package. Nothing below
is simulated — every result came from actually running the command shown.

## What was asked
"Check once for anything missing or any bug, and fix it."

## What was found and fixed

| # | File | Bug | Fix |
|---|------|-----|-----|
| 1 | `src/utils/firestoreSanitize.ts` | `sanitizeWorkflowGraphForFirestore` mapped every node/edge with no cap, so the stated "40 nodes / 80 edges" Firestore limit was never enforced (a saved workflow could silently exceed Firestore's per-document size rules). The existing unit test was already failing on this (`45 !== 40`). | Added `.slice(0, 40)` / `.slice(0, 80)` before mapping, via named constants `MAX_WORKFLOW_NODES` / `MAX_WORKFLOW_EDGES`. |
| 2 | `src/utils/workflowDag.ts` | `defaultToolRunner` (the fallback `executeWorkflowGraph` uses when no custom runner is supplied — e.g. in tests or a server-side dry run) only implemented `data-formatter`. Every other tool, including `pdf-compressor` and `crypto-vault` used in the built-in "Smart Document & Security Triage" preset, threw `This node requires a real execution adapter`, so a default TRUE-branch run reported `status: 'error'` instead of `'executed'`. The existing unit test was already failing on this. | Added two *real* handlers, not fabricated ones: `crypto-vault` now computes a genuine SHA-256 digest of the context via `globalThis.crypto.subtle` (works in both Node 19+ and the browser); `pdf-compressor` now does a real `pdf-lib` repack when `context.pdfBase64` is actually present, and otherwise honestly reports "recorded metadata only" instead of inventing a compressed size. `image-converter`/`background-remover`/`video-studio`/the bot tools still correctly throw — they genuinely need the browser UI's live adapters, so no fake success was added for them. |
| 3 | `eslint.config.mjs` (repo root) | Dead config left over from the already-removed Firebase setup: it imported `@firebase/eslint-plugin-security-rules`, a package not listed in `package.json`, and tried to lint a `firestore.rules` file that no longer exists outside `reference/original/`. Running `eslint .` crashed immediately with `ERR_MODULE_NOT_FOUND`. Not referenced by any npm script (`lint` = `tsc --noEmit`), so it never blocked the pipeline, but it was stale and broken. | Removed the file — nothing in the build/test pipeline referenced it. |

## Full verification actually run just now (in this sandbox, outbound access to the real npm registry worked this time)

```
$ npm install --no-audit --no-fund
added 276 packages                                                        → PASS

$ npx tsc --noEmit
(no output, exit 0)                                                       → PASS

$ npx vite build && node sitemap-gen.js
✓ 2310 modules transformed, built in ~6s, dist/ produced                  → PASS

$ npm test        (node --test test/*.test.mjs — Worker contract tests)
tests 3, pass 3, fail 0                                                   → PASS

$ npx tsx --test src/server/*.test.ts src/utils/*.test.ts  (app unit tests)
tests 38, pass 38, fail 0   (was 36 pass / 2 fail before the fixes above) → PASS

$ node --check worker/*.mjs   (all 15 files)
all PASS                                                                  → PASS

$ python3 -m unittest discover -s test -p "test_*.py"
Ran 3 tests, OK                                                           → PASS

$ npm audit --omit=dev
found 0 vulnerabilities                                                  → PASS
```

## Still not verified here (flagged honestly, not swept under the rug)
- Live Cloudflare staging deploy, real Google OAuth consent, a real GitHub token, real
  Gemini/model billing, and the signed Windows Aethi release manifest are **NOT_RUN** —
  this sandbox has no Cloudflare account, OAuth client, or R2/D1 binding to test against.
  That matches what README.md already tells the owner to do before public launch.
- Manual browser click-through QA of the UI is **NOT_RUN** — only the automated build,
  type-check and test suites were exercised.

---

## Everything below this line is the original v5.3 report, kept for history

# AethexFlow 5.3 — performance correction and release gate report

Baseline: v5.2 Recovery. Website-only; no desktop rewrite or source removal from existing operational website areas.

| Requested work | Implemented | Verification / limitation |
|---|---|---|
| Universal structured packets | Worker packet normalization, code blocks, CSV parser, XLSX browser schema, ZIP tree/readable previews, authenticated R2/D1 chunk references and range access, bounded provider extraction | Worker contract test passes (code/CSV/ref/range/isolation); actual browser file parsing and provider OCR not run. Large unextractable data remains ref, not a fake transcription. |
| JSON inspector + slash | Chat request/response inspector, copy, /help, /status, /json, /clear, /aethi, /youtube | Source implementation; UI build blocked. /clear starts a new thread rather than deleting history. |
| Live search + timestamp | Default grounding, URL context, verified-source labels, YouTube API metadata, publisher chapters, explicit uploaded SRT/VTT cue times | Mock provider grounding and chapter/caption timestamps passed. Actual external retrieval/grounding not live tested; no exact timestamps if unavailable. |
| Services | GitHub fine-grained read-only token adapter, Google OAuth2+PKCE, Drive metadata, Gmail/Calendar, YouTube channel stats and thumbnail dimension audit, Browser Companion and file/media tools | GitHub mocked adapter and account separation passed. Real Google OAuth consent/account access and real GitHub not verified. Browser Companion is URL/pasted text, not a browser extension. |
| Release download and trust | Header release lookup + static original Aethi Python fallback, Privacy/Terms/Security/Contact, public status, D1 contact inbox | Worker route/contact tests passed; pages need owner legal review and browser smoke test. No EXE published here. |
| Controls and policies | D1 thread compaction, atomic budget ledger, async AI/media jobs and cancel, D1 migration of model tuning/planner policy, structured owner settings and policy editor, prune/challenge routes | Local Worker test passed including isolation, queue/cancel, budget refusal, policy read, challenge proof and replay denial. Request-credit caps are not exact dollar caps; cancellation may not stop incurred costs. D1 emulator is SQLite, not Cloudflare runtime. |
| Worker blockers | 60k peppered password version with backwards-compatible legacy, removed 240s timeout/in-memory atob and hardcoded API revision, async job polling + configurable model fallback, structured admin settings | Worker syntax/contract test passes. Paid CPU and provider model support still require staging. Some media transports return synchronously within the bounded cron request; browser remains asynchronous. |
| UX and bloat | Guest access to existing browser tools, friendly API error wrappers, real services cards, one-click download, inactive Firebase applet and duplicate spec SQL / folders removed | Source implementation, frontend build and first-click interaction not verified. Unique historical files maintained, no intentional active-feature trim. |
| Aethi | Desktop directory and public Python file unchanged | Byte comparison exit 0. New challenge route not added to desktop; existing signed polling remains compatible. |

## Actual execution
See VERIFICATION.txt, including raw command outputs and exits.
- Worker contract suites: **3 passed, 0 failed**, including SQLite-based migrations/request lifecycle and mocked provider flows.
- Worker JavaScript syntax: **14/14 passed**.
- Aethi desktop and public Python file: identical to v5.2.
- npm install: **failed, exit 1**, HTTP 403 on registry access.
- tsc --noEmit: **not executed, exit 127** (compiler unavailable because install failed).
- vite build: **not executed, exit 127** (Vite unavailable).
- Live deployment, actual generation, real identity-provider accounts, public domain, visual UI and Cloudflare CPU: **not verified**.

## Release decision
Source candidate is packaged, but **NO-GO for representing it as production-certified** until valid dependencies install, type checking/build pass, browser QA, Cloudflare staging and authenticated real-provider checks pass. No credentials or deployment bindings were invented. The owner's existing gateway and Aethi desktop are not modified.
