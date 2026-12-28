// src/aethi/schema.ts
// JSON Schema handed to Workers AI JSON Mode.
// Keep this flat and permissive — the mechanical validator in validate.ts is what
// actually enforces per-action field rules. The schema's job is to stop the model
// from returning prose.

export const TASK_ENVELOPE_SCHEMA = {
  type: "object",
  properties: {
    goal: { type: "string", description: "Restated goal, one line." },
    outputs: {
      type: "array",
      description: "Every file this plan produces, with its final relative path.",
      items: { type: "string" },
    },
    steps: {
      type: "array",
      description: "Ordered execution steps. Each step is one action.",
      items: {
        type: "object",
        properties: {
          action: { type: "string", description: "Action name from DEVICE_TOOLS." },
          path: { type: "string" },
          source: { type: "string" },
          destination: { type: "string" },
          text: { type: "string" },
          pattern: { type: "string" },
          url: { type: "string" },
          height: { type: "integer" },
          max_pixels: { type: "integer" },
          x: { type: "integer" },
          y: { type: "integer" },
        },
        required: ["action"],
      },
    },
    verify: {
      type: "string",
      description: "How the final output is checked, using only paths listed in outputs.",
    },
    // Error shape — same schema, so JSON Mode never has to switch modes.
    error: { type: "string", description: "unsupported | too_large | needs_clarification | blocked" },
    reason: { type: "string" },
    question: { type: "string" },
  },
  required: ["goal"],
} as const;

export interface PlanStep {
  action: string;
  [key: string]: string | number;
}

export interface PlanEnvelope {
  goal: string;
  outputs?: string[];
  steps?: PlanStep[];
  verify?: string;
  error?: string;
  reason?: string;
  question?: string;
}
