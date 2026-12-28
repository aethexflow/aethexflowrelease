// src/aethi/plan.ts
// POST /api/aethi/plan
//
// The intent parser. One model call, mechanical validation, one dispatch row.
// This is the replacement for the 5-month blocker: the model cannot contradict
// the instructions and still dispatch, because validation runs in code.

import { TASK_ENVELOPE_SCHEMA, type PlanEnvelope } from "./schema";
import { PLANNER_INSTRUCTIONS } from "./policy";
import { describeTools, TOOLS } from "./tools";
import { validatePlan } from "./validate";

export interface Env {
  DB: D1Database;          // aethexflow_admin_db
  WORKERS_AI: Ai;          // Workers AI binding
}

const DEFAULT_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

interface PlanRequest {
  user_id: string;
  device_id: string;
  goal: string;
}

export async function handlePlan(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") {
    return json({ error: "method_not_allowed" }, 405);
  }

  let body: PlanRequest;
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  const { user_id, device_id, goal } = body;
  if (!user_id || !device_id || !goal || goal.trim().length < 3) {
    return json({ error: "missing_fields", need: ["user_id", "device_id", "goal"] }, 400);
  }

  // ---- 1. The device must exist, be live, and belong to this user ----
  const device = await env.DB.prepare(
    `SELECT id FROM account_devices
      WHERE id = ? AND user_id = ? AND revoked_at IS NULL
        AND (expires_at IS NULL OR expires_at > ?)`
  ).bind(device_id, user_id, Date.now()).first<{ id: string }>();

  if (!device) {
    return json({ error: "device_not_found_or_revoked" }, 404);
  }

  // ---- 2. Only plan with tools this device actually reported ----
  const cap = await env.DB.prepare(
    `SELECT tools_json FROM aethi_capabilities WHERE device_id = ?`
  ).bind(device_id).first<{ tools_json: string }>();

  let allowedTools: string[] = [];
  try {
    const parsed = JSON.parse(cap?.tools_json ?? "[]");
    allowedTools = (Array.isArray(parsed) ? parsed : [])
      .map((t: any) => (typeof t === "string" ? t : t?.action))
      .filter((n: any): n is string => typeof n === "string" && n in TOOLS);
  } catch {
    return json({ error: "device_capabilities_unreadable" }, 422);
  }

  if (allowedTools.length === 0) {
    return json({
      error: "device_reports_no_tools",
      detail: "The device has not reported any usable tool. Fix capability reporting before planning.",
    }, 422);
  }

  // ---- 3. Policy + model come from the single policy row ----
  const policy = await env.DB.prepare(
    `SELECT planner_provider, instructions FROM aethi_workflow_policy WHERE id = 1`
  ).first<{ planner_provider: string; instructions: string }>();

  const model = policy?.planner_provider?.trim() || DEFAULT_MODEL;
  const instructions = resolveInstructions(policy?.instructions);

  // ---- 4. One model call, schema-enforced ----
  const messages = [
    { role: "system", content: instructions },
    {
      role: "user",
      content:
        `DEVICE_TOOLS:\n${describeTools(allowedTools)}\n\n` +
        `WORKSPACE_ROOT: workspace/\n\n` +
        `GOAL: ${goal.trim()}`,
    },
  ];

  let raw: any;
  try {
    raw = await env.WORKERS_AI.run(model, {
      messages,
      response_format: { type: "json_schema", schema: TASK_ENVELOPE_SCHEMA },
      temperature: 0.2,
      max_tokens: 2000,
    } as any);
  } catch (err: any) {
    const msg = String(err?.message ?? err);
    // Workers AI documents this specific failure: the model could not satisfy the schema.
    if (msg.includes("JSON Mode couldn't be met")) {
      return json({
        error: "model_could_not_satisfy_schema",
        detail: "Retry once, or ask the user to restate the goal more concretely.",
      }, 502);
    }
    return json({ error: "model_call_failed", detail: msg.slice(0, 300) }, 502);
  }

  // ---- 5. Parse. The model may still return a string. ----
  let plan: PlanEnvelope;
  try {
    plan = typeof raw === "string" ? JSON.parse(raw) : (raw?.response ?? raw);
    if (typeof plan === "string") plan = JSON.parse(plan);
  } catch {
    return json({ error: "model_returned_unparseable_output" }, 502);
  }

  // ---- 6. Mechanical validation. No model involved. ----
  const verdict = validatePlan(plan, allowedTools);

  if (!verdict.valid) {
    await audit(env, user_id, device_id, "plan_rejected", {
      reason: verdict.reason,
      step: verdict.stepIndex ?? null,
      goal,
    });
    return json({
      error: "plan_rejected",
      reason: verdict.reason,
      step: verdict.stepIndex ?? null,
    }, 422);
  }

  // ---- 7. Error envelopes are a valid answer, not a failure ----
  if (plan.error) {
    return json({
      status: plan.error,
      question: plan.question ?? null,
      reason: plan.reason ?? null,
    }, 200);
  }

  // ---- 8. Persist the plan and queue exactly one task ----
  const workflowId = crypto.randomUUID();
  const taskId = crypto.randomUUID();
  const now = Date.now();

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO aethi_workflows (id, user_id, device_id, revision, goal, steps_json, model, task_id, created_at)
       VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?)`
    ).bind(workflowId, user_id, device_id, plan.goal, JSON.stringify(plan.steps), model, taskId, now),

    env.DB.prepare(
      `INSERT INTO aethi_tasks (id, user_id, task_type, payload_json, status, created_at, updated_at)
       VALUES (?, ?, 'workflow', ?, 'queued', ?, ?)`
    ).bind(
      taskId,
      user_id,
      JSON.stringify({
        workflow_id: workflowId,
        device_id,
        steps: plan.steps,
        outputs: plan.outputs,
        verify: plan.verify,
        requires_approval: verdict.requiresApproval,
      }),
      now,
      now
    ),
  ]);

  await audit(env, user_id, device_id, "plan_dispatched", {
    workflow_id: workflowId,
    task_id: taskId,
    steps: plan.steps!.length,
    requires_approval: verdict.requiresApproval,
  });

  return json({
    status: "queued",
    workflow_id: workflowId,
    task_id: taskId,
    goal: plan.goal,
    steps: plan.steps,
    outputs: plan.outputs,
    verify: plan.verify,
    requires_approval: verdict.requiresApproval,
  }, 201);
}

/**
 * The policy row may hold either the full policy document (the same shape as the
 * video_creator recipe) or a bare prompt string. Accept both so the row can be
 * written in either format without a code change.
 */
function resolveInstructions(raw?: string): string {
  const text = raw?.trim();
  if (!text) return PLANNER_INSTRUCTIONS;
  if (text.startsWith("{")) {
    try {
      const doc = JSON.parse(text);
      const prompt = doc?.prompts?.planner;
      if (typeof prompt === "string" && prompt.trim()) return prompt;
    } catch {
      // not JSON — fall through and use the raw text
    }
  }
  return text;
}

async function audit(env: Env, userId: string, deviceId: string, action: string, detail: unknown) {
  try {
    await env.DB.prepare(
      `INSERT INTO aethi_workflow_events (id, user_id, device_id, action, detail_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).bind(crypto.randomUUID(), userId, deviceId, action, JSON.stringify(detail), Date.now()).run();
  } catch {
    // Audit must never break the request path.
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}
