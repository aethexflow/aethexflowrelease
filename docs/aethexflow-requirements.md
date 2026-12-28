# AethexFlow Platform — Requirements Specification

**Version:** 1.0 · **Date:** 2026-12-28 · **Owner:** AethexFlow

---

## 1. System Overview

AethexFlow is an **AI-driven on-device automation platform**. The user talks to the website's AI; the AI compiles that into a structured task; a desktop bot on the user's machine executes it.

There are **two separate command channels** sharing one brain architecture:

| Channel | Who talks | Who executes | Trust level |
|---|---|---|---|
| **Public channel** | End user → site AI | **Aethi Desktop Bot** (user's PC) | Untrusted user input |
| **Owner channel** | Owner → admin panel AI | **Owner Agent** (owner's PC) | Trusted, approval-gated |

> **Design decision required:** Aethi and the Owner Agent can be the same codebase with two modes (`mode: "consumer"` / `mode: "owner"`). Recommended — one installer, one update pipeline, one codebase. The difference is the **tool catalog** and the **approval policy**, not the transport.

---

## 2. Actors

1. **End User** — visits `aethexflow.online`, downloads Aethi, tells the site AI what to do
2. **Aethi Desktop Bot** — on-device agent on the end user's Windows machine
3. **Owner** — you; controls the platform via admin panel and Android app
4. **Owner Agent** — on-device agent on the owner's machine(s)
5. **Site AI** — the intent compiler running on Workers AI
6. **Control Center** — `aethexflow-next-admin`, the brain

---

## 3. Component A — Public Site (`aethexflow.online`)

### A1. Intent Compiler (the critical piece)
The site AI must **not** produce prose. It must produce a **structured task envelope** validated against a schema.

```json
{
  "task_id": "uuid-v4",
  "intent": "compress_videos",
  "summary": "Compress all MP4s in Downloads to 720p",
  "steps": [
    {
      "tool": "file_ops",
      "args": { "op": "list", "path": "C:\\Users\\me\\Downloads", "glob": "*.mp4" }
    },
    {
      "tool": "media_transcode",
      "args": { "inputs": "$steps[0].result", "preset": "720p" }
    }
  ],
  "requires_approval": true,
  "timeout_s": 600,
  "risk": "medium"
}
```

**Requirements:**
- [ ] AI output constrained to JSON schema (Workers AI JSON mode / function calling)
- [ ] Every tool name validated against a server-side allowlist
- [ ] Every arg validated against the tool's own schema — **reject unknown keys**
- [ ] `risk` computed **server-side**, never by the AI
- [ ] Task envelope **signed** (HMAC) before dispatch — the bot rejects unsigned envelopes
- [ ] If AI cannot produce a valid envelope → ask the user to clarify, never guess

### A2. Task Lifecycle
- [ ] `POST /api/task` → creates task, returns `task_id`
- [ ] `GET /api/task/:id/stream` → SSE/WebSocket progress to the browser
- [ ] `POST /api/task/:id/cancel`
- [ ] Task states: `queued → dispatched → running → awaiting_approval → done | failed | cancelled | expired`
- [ ] Idempotency key on create — double-submit must not run twice

### A3. Download & Versioning
- [ ] Download page serves the latest Aethi installer from R2
- [ ] Installer is **code-signed** (Authenticode) — unsigned exe triggers SmartScreen and users abandon
- [ ] `GET /api/agent/latest` → `{ version, url, sha256, min_supported }`
- [ ] Bot refuses to run if `version < min_supported` (forces security updates)

### A4. Accounts
- [ ] User signup/login (email + password or OAuth)
- [ ] Session tokens for the site
- [ ] Per-user task history
- [ ] Per-user device list (a user may have 1–3 machines)

---

## 4. Component B — Aethi Desktop Bot (Consumer)

### B1. Platform
- [ ] **C# .NET 8**, self-contained single-file publish → one `.exe`, no runtime install
- [ ] Tray icon with **visible state**: idle / connected / executing / paused
- [ ] Runs as a **user-level process**, not a Windows service (needs desktop access for GUI automation)
- [ ] Auto-update via signed manifest + SHA-256 check

### B2. Pairing
- [ ] First run shows a 6-digit code or a deep link from the site
- [ ] Code exchanged for `device_id` + long-lived `device_token`
- [ ] Token stored in **Windows DPAPI** (never plaintext, never in the registry)
- [ ] User can see and revoke paired devices from the site

### B3. Transport
- [ ] **Outbound-only** WSS connection. No inbound port, no firewall rule, no port forwarding
- [ ] Connects to a Cloudflare Durable Object per device
- [ ] Exponential backoff reconnect (1s → 60s cap)
- [ ] Heartbeat every 30s → updates `last_seen_at`
- [ ] Offline queue: tasks received while disconnected are queued locally, executed on reconnect (unless expired)

### B4. Tool Catalog (consumer — deliberately narrow)

| Tool | Purpose | Default |
|---|---|---|
| `env_scan` | Read-only: OS, drives, installed runtimes | allowed |
| `file_ops` | List / copy / move / zip / unzip within user-approved folders | allowed |
| `media_transcode` | ffmpeg wrapper, preset-only (no raw args) | allowed |
| `gui_ocr` | Screenshot + OCR + read UI text | allowed |
| `browser_automation` | Playwright-driven browser tasks | allowed |
| `shell_python` | Arbitrary shell / Python | **BLOCKED — owner mode only** |

> **Hard rule:** `shell_python` must never be reachable from the public channel. The public channel is untrusted user text; exposing a shell to it is remote code execution by prompt injection.

### B5. Permission Model
- [ ] First use of each tool → explicit consent dialog, remembered per tool
- [ ] Folder-scoped permissions: `file_ops` only touches folders the user granted
- [ ] Every task shows a **plain-language preview** before execution: "This will compress 47 files in Downloads"
- [ ] `requires_approval: true` → bot shows a local Allow/Deny dialog, waits for the human
- [ ] Global **panic stop**: hotkey + tray button kills the running task immediately

### B6. Safety
- [ ] Reject any envelope whose HMAC does not verify
- [ ] Reject any tool not in the local catalog
- [ ] Reject any arg not in the tool's schema
- [ ] Rate limit: max N tasks/minute per device
- [ ] Local audit log (SQLite) the **user can read** — full transparency
- [ ] Never read clipboard, keystrokes, or screen outside an active, approved task

### B7. Results
- [ ] Stream stdout/progress back over the same WSS
- [ ] Upload artifacts (output files, screenshots) to R2 with a short-lived presigned URL
- [ ] Report exit code + structured error on failure

---

## 5. Component C — Control Center (`aethexflow-next-admin`)

Already built: AI agent loop, `cc_pending` approvals, `cc_audit`, `tools_registry`, `devices`, `pairing_codes`.

### C1. Missing — Fleet View
- [ ] All paired devices: online/offline, last seen, OS, version, current task
- [ ] Device health: CPU, RAM, disk free, uptime
- [ ] Revoke device (one click) → agent stops within 5s
- [ ] Force update device

### C2. Missing — Worker Fleet
- [ ] All 20 Workers: version, last deploy, routes, cron, error count
- [ ] Rollback to previous version
- [ ] Observability on/off per Worker
- [ ] Cron pause/resume

### C3. Missing — Task Console
- [ ] Live task feed across all devices
- [ ] Approve/deny queue (extend `cc_pending` to cover device tasks)
- [ ] Replay a failed task
- [ ] Per-device and per-user task history

### C4. Missing — License Overview
- [ ] Read-only view of `aethexflow-licenses`: active / expired / revoked counts
- [ ] Per-product breakdown (10 products in `af_product_catalog`)
- [ ] Revoke a license, generate activation code
- [ ] **Verification endpoint stays in `aethexflow-license-api` — do not merge**

### C5. Missing — Observability
- [ ] **Enable Workers Logs + Traces on `aethexflow-next-admin`** (currently OFF — you cannot debug a control center with no logs)
- [ ] Alert on: device offline > 10 min, task failure rate > 20%, Worker error spike

---

## 6. Component D — Owner Android App

- [ ] Pair via `pairing_codes` (schema already exists)
- [ ] Dashboard: device fleet, task feed, pending approvals
- [ ] Push notification on approval request (FCM — Cloudflare has no push service)
- [ ] Approve/deny from the phone
- [ ] Biometric unlock
- [ ] **Not on Play Store** — internal app sharing or signed APK only
- [ ] Certificate pinning

---

## 7. Component E — Licensing (`aethexflow-license-api`)

**Scope: verify paid Windows software registration. Nothing else. Stays separate.**

- [ ] `POST /v1/verify` → `{ key, hwid, product, version }` → `{ valid, plan, expires_at, remaining, sig }`
- [ ] Response **signed** — the client verifies the signature, never trusts a bare `valid: true`
- [ ] Rate limit per IP and per key (WAF custom rules — 15 available on this account)
- [ ] Keep raw keys out of storage (already correct: `key_hash` only)
- [ ] Keep `consume_idempotency` replay protection (already correct)

---

## 8. Non-Functional Requirements

### Security
- [ ] All task envelopes HMAC-signed; bots reject unsigned
- [ ] Device tokens rotatable; revoke is instant
- [ ] Installer + updates Authenticode-signed
- [ ] No secrets in the desktop binary — bot authenticates with a device token, nothing else
- [ ] Public channel cannot reach `shell_python` under any circumstance

### Privacy
- [ ] Bot shows exactly what it is doing, always
- [ ] User-readable local audit log
- [ ] No telemetry beyond device health, unless the user opts in
- [ ] Data retention policy documented on the site

### Reliability
- [ ] Reconnect with backoff
- [ ] Idempotent task execution
- [ ] Task expiry (a task queued for 24h does not run)

### Observability
- [ ] Workers Logs enabled on every Worker that matters
- [ ] Structured JSON logs with `task_id` and `device_id` correlation
- [ ] Error budget: task failure rate visible on the dashboard

---

## 9. Cloudflare Capability Assessment

**Verdict: Cloudflare can do this. The primitives exist and are on your current free plan.**

| Need | Cloudflare primitive | Available |
|---|---|---|
| Intent compiler | Workers AI (`WORKERS_AI` binding already on `aethexflow-api`) | ✅ |
| Real-time command channel | Durable Objects + WebSocket (SQLite-backed) | ✅ free plan |
| Task/device state | D1 (`aethexflow-production`, 46 tables) | ✅ |
| Installer + artifact hosting | R2 | ✅ |
| API surface | Workers + custom domains | ✅ |
| Push to Android | FCM from a Worker (Cloudflare has no push service) | ✅ |
| Rate limiting | WAF custom rules (15 available) | ✅ |

### Free-plan limits that actually matter here

| Limit | Free | Impact on this design |
|---|---|---|
| 100,000 requests/day | shared | Signaling only — the heavy work runs on the device. Fine. |
| CPU 10 ms/invocation | — | Fine for signaling; do not run transcoding in a Worker. |
| 50 external subrequests/request | — | Keep task dispatch to 1–2 calls. Fine. |
| 5 cron triggers/account | 3 used | Use **one** cron on the admin Worker that loops, not one per Worker. |
| Durable Object throughput | free tier | ⚠️ **Verify with a spike** before committing |
| WebSocket message limits | — | ⚠️ **Verify with a spike** before committing |

### What I could not verify without building it
- Durable Object free-tier throughput under many concurrent device connections
- Whether long-lived WSS connections stay within free-tier duration accounting

**Recommendation:** build a 2-day spike — one DO, one fake bot, 10 simulated devices, measure. If it holds, proceed on free. If not, Workers Paid is $5/month and removes the question entirely.

---

## 10. Build Order

| # | Deliverable | Why first |
|---|---|---|
| 1 | Pairing + heartbeat endpoints in control center | Unblocks both bots; `devices` is empty today |
| 2 | Task envelope schema + HMAC signing | Everything else depends on this contract |
| 3 | Aethi bot — transport + `env_scan` only | Prove the channel end-to-end with the safest tool |
| 4 | Durable Object command channel | Real-time push replaces polling |
| 5 | Intent compiler on the site | Turns user speech into valid envelopes |
| 6 | Remaining tools, one at a time | Each tool is a security decision |
| 7 | Owner Android app | Remote control on top of a working channel |
| 8 | Fleet + Worker views in the panel | "See everything" |

---

## 11. Open Questions

1. **One bot or two?** Aethi (consumer) and Owner Agent as one codebase with two modes — recommended — or two separate binaries?
2. **Free users?** Does the public channel require a paid plan, or is Aethi free for everyone? This changes rate limiting and abuse handling completely.
3. **Which tools ship in v1?** Recommend `env_scan` + `file_ops` only. Every additional tool is attack surface.
4. **Windows only, or macOS later?** Affects the GUI automation layer choice.
