# Aethi Planner Policy v2 — the "resolve it all up front" design

## The lesson this encodes

Splitting a job into independent stages — research here, script there, assets somewhere else — creates an infinite loop. Each stage re-derives what the previous stage already knew, and the three never match.

The fix is not better coordination between stages. The fix is **one planning pass that resolves everything**, so every downstream step is pure follow-up.

Your video creator proved it: when the research stage also shortlisted the clip links **and their exact start/end timestamps**, the download and assembly stages stopped guessing. They just followed. Tokens dropped, execution hit 100%.

## How that maps to Aethi

| Video creator | Aethi planner |
|---|---|
| Research decides title + script + clip URLs + timestamps | Planner decides every action, every path, every parameter |
| Download follows timestamps | Device executes steps literally |
| Assembly follows the script | No step waits to see what a previous step returned |
| No stage re-derives anything | No `$steps[N].result` anywhere |

**The single rule:** a step may never depend on a value the planner has not already decided. If step 2 needs a filename, step 1 names it and step 2 uses that literal name.

`$steps[N].result` is the loop. Ban it and the loop cannot form.

## What changed from v1

| v1 (wrong) | v2 (right) |
|---|---|
| planner → validator → replanner, three AI stages | one planner call, mechanical validator |
| `$steps[N].result` allowed | banned outright |
| paths discovered at runtime | every output path decided at plan time |
| replanner repairs the old plan | full replan from scratch, once, or stop |
| validator was a model | validator is code |

## Cost

- **1 AI call per task.** The planning call gets a big token budget (2000) because that is where all the thinking happens.
- **Execution asks the model nothing.** Device runs steps literally.
- **2 calls only if** the plan is rejected once, or a full replan is needed.

## Wiring checklist

- [ ] `aethi_workflow_policy` row filled: `planner_provider` + `instructions`
- [ ] `POST /api/aethi/plan` — reads device `tools_json`, one model call, mechanical validation, writes `aethi_workflows` + `aethi_tasks`
- [ ] "Run on Aethi" calls that endpoint
- [ ] Device polls `aethi_tasks` where `status='queued'`
- [ ] Device writes `result_json`, `status='done'|'failed'`
- [ ] On failure: one full replan, then stop

## The blocker that still stands

`dev_320f26ba…` reports only `open_website` in `aethi_capabilities.tools_json`.

No planner policy can work around that. The device must report its full tool catalog at enrollment — all 13 `LocalExecutor.action` tools plus the 3 desktop actions. Until it does, the planner will correctly return `{"error":"unsupported"}` for anything beyond opening a website.

**Fix capability reporting first. Then load this policy.**
