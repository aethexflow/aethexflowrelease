// src/aethi/tools.ts
// The device tool catalog. This is the ONLY source of truth for what a plan may contain.
// Mirrors aethi_recipes where symbol = 'LocalExecutor.action', plus the desktop actions
// reported in aethi_capabilities.tools_json.

export type FieldType = "string" | "integer";

export interface ToolDef {
  fields: Record<string, FieldType>;
  required: string[];
  risk: "low" | "medium" | "high";
  writes?: boolean;
}

export const TOOLS: Record<string, ToolDef> = {
  // ---- LocalExecutor actions (13) ----
  make_folder:  { fields: { path: "string" }, required: ["path"], risk: "low", writes: true },
  write_text:   { fields: { path: "string", text: "string" }, required: ["path", "text"], risk: "medium", writes: true },
  read_text:    { fields: { path: "string" }, required: ["path"], risk: "low" },
  list_files:   { fields: { path: "string" }, required: ["path"], risk: "low" },
  find_files:   { fields: { pattern: "string" }, required: ["pattern"], risk: "low" },
  file_info:    { fields: { path: "string" }, required: ["path"], risk: "low" },
  hash_file:    { fields: { path: "string" }, required: ["path"], risk: "low" },
  copy_file:    { fields: { source: "string", destination: "string" }, required: ["source", "destination"], risk: "medium", writes: true },
  zip_folder:   { fields: { source: "string", destination: "string" }, required: ["source", "destination"], risk: "medium", writes: true },
  extract_zip:  { fields: { source: "string", destination: "string" }, required: ["source", "destination"], risk: "medium", writes: true },
  format_json:  { fields: { source: "string", destination: "string" }, required: ["source", "destination"], risk: "low", writes: true },
  resize_image: { fields: { source: "string", destination: "string", max_pixels: "integer" }, required: ["source", "destination", "max_pixels"], risk: "low", writes: true },
  convert_video:{ fields: { source: "string", destination: "string", height: "integer" }, required: ["source", "destination", "height"], risk: "medium", writes: true },

  // ---- Desktop actions (3) ----
  open_website:  { fields: { url: "string" }, required: ["url"], risk: "low" },
  desktop_click: { fields: { x: "integer", y: "integer" }, required: ["x", "y"], risk: "high" },
  desktop_type:  { fields: { text: "string" }, required: ["text"], risk: "high" },
};

/** Actions that must never be planned without explicit user approval. */
export const APPROVAL_REQUIRED = new Set(["desktop_click", "desktop_type", "convert_video"]);

/** Build the DEVICE_TOOLS block injected into the prompt. */
export function describeTools(allowed: string[]): string {
  const lines: string[] = [];
  for (const name of allowed) {
    const t = TOOLS[name];
    if (!t) continue;
    const fields = Object.entries(t.fields)
      .map(([k, v]) => `${k}:${v}${t.required.includes(k) ? "" : "?"}`)
      .join(", ");
    lines.push(`- ${name}(${fields})`);
  }
  return lines.join("\n");
}
