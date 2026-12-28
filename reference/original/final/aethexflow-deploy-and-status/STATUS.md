# AethexFlow — Status

**Updated:** 2026-12-28 · Run `deploy.cmd` to finish the SQL steps.

---

## ✅ DONE — live right now

| # | What | Where | How to verify |
|---|---|---|---|
| 1 | **Observability on 12 Workers** (logs + traces) | Cloudflare | Dashboard → Worker → Logs |
| 2 | **Planner policy loaded** | `aethi_workflow_policy` | `SELECT planner_provider, length(instructions)` → model + ~3827 bytes |
| 3 | **Device sync Worker** | `aethexflow-device-sync` | Cron `*/5 * * * *` |
| 4 | **4 devices mirrored** into the admin panel | `aethexflow-production.devices` | Admin panel → Devices |
| 5 | **Stuck approval cleared** | `cc_pending` | Admin panel no longer shows "1 pending" |

---

## ⏳ REMAINING — needs your action

### A. Run `deploy.cmd` (5 minutes)
Creates `afx_model_tuning` with 5 roles seeded with the full infrastructure brief.
**This is the only thing blocking the "stop re-explaining to the model" goal.**

### B. Planner endpoint into `aethexflow-gateway` (1 hour)
Code is ready in `aethi-planner-policy-sql\src\aethi\` — **use this folder, its `plan.ts` is the newest** (7748 bytes, has the policy-format fix).

Copy `src\aethi\` into your gateway project, add the route, `npx wrangler deploy`.

### C. Capability reporting in Aethi (1 day) — **THE REAL BLOCKER**
Devices report only desktop tools. **Zero devices report any of the 13 file tools.**

| Device | Tools reported |
|---|---|
| `dev_b0826207` | 6 desktop tools |
| `dev_320f26ba` (live) | 1 (`open_website`) |
| others | 1 |

Until Aethi reports `make_folder`, `write_text`, `list_files`, `convert_video` etc., the planner can only plan desktop clicks. `aethi_tasks` will stay at 0.

### D. Packet codec into `aethexflow-next-admin` (4 hours)
Ready in `aethexflow-packet-codec\packages\packet\`. `npm i fflate`, copy the folder, wire the "Structured file packets" panel.

### E. UI basics dataset into Aethi (2 hours)
`aethi-ui-basics-dataset\aethi-ui-basics.schema.json` ships with the desktop bot, not a Worker.

### F. Backup Worker (2 hours)
`aethexflow-backup` code exists but was not deployed — needs an R2 bucket and an API token you create.

### G. Git snapshot (2 hours) — **do this first if you do nothing else**
Run `aethexflow-infrastructure-dump\dump-aethexflow.sh`, commit everything.

### H. Design replacement (pending)
Waiting on 3 answers: which surface, what direction, Hydrogen or Next.js.

---

## Folder cleanup

You have 6 duplicate files. These are safe to delete:

| Delete | Keep |
|---|---|
| `aethi-planner-policy-sql\aethi-planner-policy.sql` | `aethexflow-infrastructure-dump\aethi-planner-policy.sql` |
| `aethi-planner-policy-sql\src\aethi\policy.ts` | `aethi-planner-endpoint\src\aethi\policy.ts` |
| `aethi-planner-policy-sql\src\aethi\schema.ts` | `aethi-planner-endpoint\src\aethi\schema.ts` |
| `aethi-planner-policy-sql\src\aethi\tools.ts` | `aethi-planner-endpoint\src\aethi\tools.ts` |
| `aethi-planner-policy-sql\src\aethi\validate.ts` | `aethi-planner-endpoint\src\aethi\validate.ts` |
| `aethi-planner-policy-sql\src\aethi\README.md` | `aethi-planner-endpoint\src\aethi\README.md` |

**Exception:** keep `aethi-planner-policy-sql\src\aethi\plan.ts` — it is the **newest** version (7748 bytes). The one in `aethi-planner-endpoint` is older (7107 bytes).

`aethi-planner-policy-v2\` is reference only — the SQL version supersedes it.

---

## The one-line version

> Run `deploy.cmd`, then fix capability reporting in Aethi. Everything else is secondary.
