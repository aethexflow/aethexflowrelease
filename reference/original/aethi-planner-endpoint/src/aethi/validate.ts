// src/aethi/validate.ts
// Mechanical validation. No model call. This is what makes a contradicting plan
// impossible to dispatch — the model cannot talk its way past a failed check.

import { TOOLS, APPROVAL_REQUIRED } from "./tools";
import type { PlanEnvelope } from "./schema";

export interface ValidationResult {
  valid: boolean;
  reason?: string;
  stepIndex?: number;
  requiresApproval: boolean;
}

const MAX_STEPS = 20;
const MAX_PATH_DEPTH = 6;

/** A path is safe when it is relative, has no traversal, and no drive letter. */
function pathProblem(p: string): string | null {
  if (typeof p !== "string" || p.length === 0) return "empty path";
  if (/^[a-zA-Z]:/.test(p)) return "absolute drive path";
  if (p.startsWith("/") || p.startsWith("\\")) return "absolute path";
  if (p.includes("..")) return "parent traversal";
  if (p.startsWith("~")) return "home shortcut";
  if (p.split(/[\\/]/).filter(Boolean).length > MAX_PATH_DEPTH) return "path too deep";
  return null;
}

export function validatePlan(
  plan: PlanEnvelope,
  allowedTools: string[]
): ValidationResult {
  // Error envelopes are valid outcomes — they just do not dispatch.
  if (plan.error) {
    const known = ["unsupported", "too_large", "needs_clarification", "blocked"];
    if (!known.includes(plan.error)) {
      return { valid: false, reason: `unknown error code: ${plan.error}`, requiresApproval: false };
    }
    if (plan.error === "needs_clarification" && !plan.question) {
      return { valid: false, reason: "needs_clarification without a question", requiresApproval: false };
    }
    return { valid: true, requiresApproval: false };
  }

  if (!plan.goal || typeof plan.goal !== "string") {
    return { valid: false, reason: "missing goal", requiresApproval: false };
  }
  if (!Array.isArray(plan.steps) || plan.steps.length === 0) {
    return { valid: false, reason: "no steps", requiresApproval: false };
  }
  if (plan.steps.length > MAX_STEPS) {
    return { valid: false, reason: `too many steps: ${plan.steps.length}`, requiresApproval: false };
  }
  if (!Array.isArray(plan.outputs)) {
    return { valid: false, reason: "missing outputs array", requiresApproval: false };
  }
  if (!plan.verify || typeof plan.verify !== "string") {
    return { valid: false, reason: "missing verify field", requiresApproval: false };
  }

  let requiresApproval = false;

  for (let i = 0; i < plan.steps.length; i++) {
    const step = plan.steps[i];
    const action = step.action;

    // 1. Action must exist and be allowed on this device.
    if (!action || typeof action !== "string") {
      return { valid: false, reason: "step has no action", stepIndex: i, requiresApproval };
    }
    if (!TOOLS[action]) {
      return { valid: false, reason: `unknown action: ${action}`, stepIndex: i, requiresApproval };
    }
    if (!allowedTools.includes(action)) {
      return {
        valid: false,
        reason: `action not reported by this device: ${action}`,
        stepIndex: i,
        requiresApproval,
      };
    }

    const def = TOOLS[action];

    // 2. Exact field set — no extras, none missing.
    const given = Object.keys(step).filter((k) => k !== "action");
    const declared = Object.keys(def.fields);
    const extra = given.filter((k) => !declared.includes(k));
    const missing = def.required.filter((k) => !(k in step));
    if (extra.length) {
      return { valid: false, reason: `unexpected field(s) on ${action}: ${extra.join(", ")}`, stepIndex: i, requiresApproval };
    }
    if (missing.length) {
      return { valid: false, reason: `missing field(s) on ${action}: ${missing.join(", ")}`, stepIndex: i, requiresApproval };
    }

    // 3. Types.
    for (const [k, t] of Object.entries(def.fields)) {
      if (!(k in step)) continue;
      const v = step[k];
      if (t === "integer" && !Number.isInteger(v)) {
        return { valid: false, reason: `${action}.${k} must be an integer`, stepIndex: i, requiresApproval };
      }
      if (t === "string" && typeof v !== "string") {
        return { valid: false, reason: `${action}.${k} must be a string`, stepIndex: i, requiresApproval };
      }
    }

    // 4. No runtime references anywhere.
    for (const [k, v] of Object.entries(step)) {
      if (typeof v === "string" && v.includes("$steps")) {
        return { valid: false, reason: `runtime reference in ${action}.${k}`, stepIndex: i, requiresApproval };
      }
    }

    // 5. Path safety on every path-like field.
    for (const k of ["path", "source", "destination"]) {
      if (typeof step[k] === "string") {
        const problem = pathProblem(step[k] as string);
        if (problem) {
          return { valid: false, reason: `${action}.${k}: ${problem}`, stepIndex: i, requiresApproval };
        }
      }
    }

    // 6. URL safety.
    if (action === "open_website") {
      const url = String(step.url ?? "");
      if (!/^https:\/\//i.test(url)) {
        return { valid: false, reason: "open_website requires an https URL", stepIndex: i, requiresApproval };
      }
    }

    if (APPROVAL_REQUIRED.has(action)) requiresApproval = true;
  }

  // 7. Every output path must be safe and must actually be produced by a step.
  const produced = new Set<string>();
  for (const step of plan.steps) {
    for (const k of ["destination", "path"]) {
      const v = step[k];
      if (typeof v === "string" && TOOLS[step.action]?.writes) produced.add(v);
    }
  }
  for (const out of plan.outputs) {
    const problem = pathProblem(out);
    if (problem) {
      return { valid: false, reason: `output path: ${problem}`, requiresApproval };
    }
    if (!produced.has(out)) {
      return { valid: false, reason: `output not produced by any step: ${out}`, requiresApproval };
    }
  }

  // 8. verify must reference only declared outputs.
  for (const out of plan.outputs) {
    if (!plan.verify!.includes(out)) {
      return { valid: false, reason: `verify does not reference output: ${out}`, requiresApproval };
    }
  }

  return { valid: true, requiresApproval };
}
