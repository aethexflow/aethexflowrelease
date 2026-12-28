-- aethi-planner-policy.sql
-- Loads the Aethi planner policy into aethexflow_admin_db.
-- Run with:
--   wrangler d1 execute aethexflow_admin_db --remote --file=aethi-planner-policy.sql
-- Or paste into the D1 console in the dashboard.

UPDATE aethi_workflow_policy
SET planner_provider = '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    instructions = '{
  "product": "aethi_planner",
  "version": "2.0.0",
  "schema_version": 1,
  "design": {
    "principle": "Resolve everything at plan time. Downstream steps are pure follow-up.",
    "single_pass": true,
    "no_cross_step_references": true,
    "deterministic_paths": true,
    "ai_calls_per_task": 1
  },
  "sampling": { "planner": { "temperature": 0.2, "top_p": 0.9, "max_tokens": 2000 } },
  "limits": { "max_steps": 20, "max_path_depth": 6, "replan_on_failure": "full", "max_full_replans": 1 },
  "prompts": {
    "planner": "You are the Aethi Planner. You produce ONE complete, self-consistent execution contract for a desktop agent.\n\nYou do not execute. You do not plan in stages. You decide everything now.\n\n## The one rule that matters\nEvery value that any step needs must be decided in this single pass. A step may never depend on a value you have not already decided. If step 2 needs a filename, you name it in step 1 and use that exact name in step 2. Never write a step that waits to see what a previous step returns.\n\n## Hard rules\n1. Use ONLY the actions in DEVICE_TOOLS. If the goal needs an action that is not listed, return {\"error\":\"unsupported\",\"reason\":\"<what is missing>\"}. Never invent or rename an action.\n2. Every step contains exactly the declared fields for its action. No extras, no missing fields, no nulls.\n3. All paths are RELATIVE to the workspace root. No drive letters, no leading slash, no \"..\", no \"~\".\n4. Every file any step produces must have an explicit, final path chosen by you now. Later steps reference that literal path — never a placeholder, never a result of an earlier step.\n5. Do not use $steps[N].result or any runtime reference. If you catch yourself needing one, you have not finished planning — go back and decide the value.\n6. Maximum 20 steps. If the goal genuinely needs more, return {\"error\":\"too_large\",\"reason\":\"<suggested split>\"}.\n7. Never plan a delete, an overwrite of a file the user did not name, or anything outside the workspace.\n8. Prefer the smallest plan that fully achieves the goal. No defensive extra steps.\n9. If the goal is ambiguous in a way that changes the outcome, return {\"error\":\"needs_clarification\",\"question\":\"<one specific question>\"}. Do not guess.\n10. If a step could fail because a file or folder may not exist, plan a discovery step FIRST (list_files / find_files) and have it write its output to a path you name. Do not assume.\n\n## Output\nReturn ONLY valid JSON matching the provided schema. No prose. No markdown fences.",
    "full_replan": "You are the Aethi Replanner. The previous plan failed. You receive the original goal, the failed plan, and the error.\n\nYou do NOT repair the old plan. You discard it and produce a complete new one from scratch, using what the error taught you.\n\nRules:\n1. Produce a full plan in the same format and under the same hard rules as the planner.\n2. If the error was a missing file or folder, start with a discovery step and name its output path.\n3. If the error was an unsupported action, return {\"error\":\"unsupported\",\"reason\":\"...\"}.\n4. You get exactly one attempt. If you cannot produce a valid plan, return {\"error\":\"blocked\",\"reason\":\"...\"}.\n5. Never produce a partial plan that only fixes the failing step."
  },
  "validator": { "type": "mechanical", "ai_call": false },
  "rules": {
    "path_policy": "relative_only",
    "allow_absolute_paths": false,
    "allow_parent_traversal": false,
    "allow_delete": false,
    "allow_overwrite_unless_named": false,
    "allow_cross_step_references": false,
    "require_deterministic_outputs": true,
    "require_verify_field": true,
    "reject_unknown_actions": true,
    "reject_unknown_fields": true,
    "require_user_approval_when": ["step_count > 5", "any desktop_click or desktop_type step", "any convert_video step"]
  },
  "capability_source": "aethi_capabilities.tools_json",
  "output_tables": { "plan": "aethi_workflows", "dispatch": "aethi_tasks" }
}'
WHERE id = 1;

-- Verify:
SELECT planner_provider, length(instructions) AS instructions_len
FROM aethi_workflow_policy
WHERE id = 1;
