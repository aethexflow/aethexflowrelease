# Aethi Planner Endpoint

`POST /api/aethi/plan` — the intent parser. One model call, mechanical validation, one dispatch row.

This replaces the failure mode you hit for 5 months: the model cannot contradict the instructions and still dispatch, because validation runs in code, not in the model.

## Files

| File | Job |
|---|---|
| `tools.ts` | The 16-tool catalog. Only source of truth for what a plan may contain. |
| `schema.ts` | JSON Schema handed to Workers AI JSON Mode. Stops prose output. |
| `policy.ts` | Planner instructions (fallback if the policy row is empty). |
| `validate.ts` | Mechanical validator. No model. This is the enforcement layer. |
| `plan.ts` | The handler. |

## Wiring

In `aethexflow-gateway` (it already has the `DB` → `aethexflow_admin_db` and Workers AI bindings):

```ts
import { handlePlan } from "./aethi/plan";

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(request.url);
    if (url.pathname === "/api/aethi/plan") {
      return handlePlan(request, env);
    }
    // ... existing routing
  },
};
```

Then point the **"Run on Aethi"** button at it:

```ts
await fetch("/api/aethi/plan", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ user_id, device_id, goal: composerText }),
});
```

## What it does, in order

1. Device must exist, be live, not revoked, not expired, and belong to the user.
2. Reads `aethi_capabilities.tools_json` — **only those tools can appear in the plan.**
3. Reads `aethi_workflow_policy` for model + instructions.
4. One Workers AI call with `response_format: { type: "json_schema", schema }`.
5. Handles `JSON Mode couldn't be met` explicitly (documented Workers AI failure).
6. Mechanical validation — 8 checks, no model.
7. Error envelopes (`unsupported`, `needs_clarification`, `too_large`, `blocked`) return 200, not a failure.
8. Writes `aethi_workflows` + `aethi_tasks` in one batch. Exactly one task per plan.
9. Writes an audit event either way.

## The 8 validation checks

1. Action exists in the catalog
2. Action was reported by **this device**
3. No unexpected fields
4. No missing required fields
5. Field types correct
6. No `$steps[N].result` runtime references
7. Every path relative, no `..`, no drive letter, no leading slash
8. Every declared output is actually produced by a step, and `verify` references it

Check 6 is the one that kills the infinite loop. Check 8 is the one that makes "complete" a checkable fact instead of a vibe.

## Verify these column names before deploying

I read the schemas from the live database, but confirm before you ship:

- `aethi_capabilities` — assumed `device_id`, `tools_json`
- `aethi_workflows` — `id, user_id, device_id, revision, goal, steps_json, model, task_id, created_at`
- `aethi_tasks` — `id, user_id, task_type, payload_json, status, result_json, created_at, updated_at`
- `aethi_workflow_events` — assumed `id, user_id, device_id, action, detail_json, created_at`
- `account_devices` — `id, user_id, revoked_at, expires_at`

If `aethi_workflow_events` has different columns, the audit helper fails silently by design — it will not break the request.

## The blocker this does NOT fix

`dev_320f26ba…` reports only `open_website`. With that catalog the endpoint will correctly return:

```json
{ "error": "device_reports_no_tools" }
```

or reject any plan that needs another action. **Fix capability reporting in Aethi first** — it must report all 13 `LocalExecutor.action` tools plus the 3 desktop actions at enrollment.

## Model choice

Default is `@cf/meta/llama-3.3-70b-instruct-fp8-fast` (JSON Mode supported).

Alternatives with JSON Mode: `@cf/meta/llama-3.1-8b-instruct`, `@cf/deepseek-ai/deepseek-r1-distill-qwen-32b`, `@hf/nousresearch/hermes-2-pro-mistral-7b`, `@cf/moonshotai/kimi-k2.5`.

Override by setting `aethi_workflow_policy.planner_provider`. No code change needed.

## Cost

- 1 Workers AI call per plan
- 2 D1 writes per plan (batch)
- 1 audit write
- Zero model calls during execution

JSON Mode does not support streaming. If you need streaming in the UI, stream the chat text separately from the structured plan.
