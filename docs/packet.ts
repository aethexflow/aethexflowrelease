// packages/packet/packet.ts
// Text Packet v1 — a two-dimensional text format for files, zips, blobs and tables.
//
// Why: an AI pipeline needs to read and write structured payloads as text. JSON is
// verbose and token-expensive for tabular data. A packet is a header block plus a
// fixed column set plus rows — compact, diffable, and validatable.
//
// Text form:
//
//   PACKET aethexflow.packet v1
//   kind: file_tree
//   root: workspace/
//   generated_at: 2026-12-28T02:00:00Z
//   columns: path | type | bytes | sha256 | mode
//   ---
//   src/ | dir |  |  | 755
//   src/index.ts | file | 4210 | a1b2c3d4 | 644
//
// The object form is the JSON Schema in packet-schema.json.

export type PacketKind = "file_tree" | "zip_manifest" | "blob" | "table" | "diff";
export type Cell = string | number | boolean | null;

export interface Packet {
  packet: "aethexflow.packet";
  version: 1;
  kind: PacketKind;
  meta?: Record<string, string | number | boolean>;
  columns: string[];
  rows: Cell[][];
  truncated?: boolean;
  total_rows?: number;
  sha256?: string;
}

const MAGIC = "PACKET aethexflow.packet v1";
const SEPARATOR = "---";
const CELL_SEP = " | ";
const MAX_ROWS = 5000;
const MAX_BYTES = 256 * 1024;

/** Encode a packet to its canonical text form. */
export function encode(p: Packet): string {
  if (p.rows.some((r) => r.length !== p.columns.length)) {
    throw new Error("every row must have exactly columns.length cells");
  }

  const head: string[] = [MAGIC, `kind: ${p.kind}`];
  for (const [k, v] of Object.entries(p.meta ?? {})) {
    head.push(`${k}: ${String(v)}`);
  }
  head.push(`columns: ${p.columns.join(CELL_SEP)}`);

  const body = p.rows.map((row) =>
    row.map((c) => (c === null || c === undefined ? "" : escapeCell(String(c)))).join(CELL_SEP)
  );

  return [...head, SEPARATOR, ...body].join("\n");
}

/** Decode the canonical text form back to a packet. */
export function decode(text: string): Packet {
  const lines = text.split(/\r?\n/);
  if (lines[0]?.trim() !== MAGIC) throw new Error("not a packet v1");

  const meta: Record<string, string> = {};
  let columns: string[] = [];
  let i = 1;

  for (; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === SEPARATOR) { i++; break; }
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim();
    if (key === "kind") meta.kind = value;
    else if (key === "columns") columns = value.split(CELL_SEP).map((c) => c.trim());
    else meta[key] = value;
  }

  const rows: Cell[][] = [];
  for (; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    rows.push(line.split(CELL_SEP).map((c) => unescapeCell(c.trim())));
  }

  const { kind, ...rest } = meta;
  return {
    packet: "aethexflow.packet",
    version: 1,
    kind: (kind as PacketKind) ?? "table",
    meta: rest,
    columns,
    rows,
  };
}

/** Enforce the size budget. Returns a packet that is safe to send through a model. */
export function fit(p: Packet, maxBytes = MAX_BYTES): Packet {
  const total = p.rows.length;
  let rows = p.rows.slice(0, MAX_ROWS);

  let out: Packet = { ...p, rows, total_rows: total, truncated: rows.length < total };

  // Trim until it fits. Drop 10% at a time — cheap and converges fast.
  while (encode(out).length > maxBytes && out.rows.length > 1) {
    const keep = Math.max(1, Math.floor(out.rows.length * 0.9));
    out = { ...out, rows: out.rows.slice(0, keep), truncated: true };
  }

  return out;
}

/** Build a file_tree packet from a flat list of entries. */
export function fileTree(
  root: string,
  entries: Array<{ path: string; type: "file" | "dir"; bytes?: number; sha256?: string; mode?: string }>
): Packet {
  return {
    packet: "aethexflow.packet",
    version: 1,
    kind: "file_tree",
    meta: { root, generated_at: new Date().toISOString() },
    columns: ["path", "type", "bytes", "sha256", "mode"],
    rows: entries.map((e) => [
      e.path,
      e.type,
      e.bytes ?? null,
      e.sha256 ?? null,
      e.mode ?? (e.type === "dir" ? "755" : "644"),
    ]),
    truncated: false,
    total_rows: entries.length,
  };
}

/** Build a zip_manifest packet from archive entries. */
export function zipManifest(
  archive: string,
  entries: Array<{ entry: string; bytes: number; crc32: string; method?: string }>
): Packet {
  return {
    packet: "aethexflow.packet",
    version: 1,
    kind: "zip_manifest",
    meta: { archive, generated_at: new Date().toISOString() },
    columns: ["entry", "bytes", "crc32", "method"],
    rows: entries.map((e) => [e.entry, e.bytes, e.crc32, e.method ?? "deflate"]),
    truncated: false,
    total_rows: entries.length,
  };
}

/** Build a diff packet. */
export function diff(
  changes: Array<{ change: "add" | "modify" | "delete"; path: string; bytes?: number }>
): Packet {
  return {
    packet: "aethexflow.packet",
    version: 1,
    kind: "diff",
    meta: { generated_at: new Date().toISOString() },
    columns: ["change", "path", "bytes"],
    rows: changes.map((c) => [c.change, c.path, c.bytes ?? null]),
    truncated: false,
    total_rows: changes.length,
  };
}

/** Minimal structural validation. Returns a list of problems, empty when valid. */
export function validate(p: Packet): string[] {
  const problems: string[] = [];
  if (p.packet !== "aethexflow.packet") problems.push("packet must be aethexflow.packet");
  if (p.version !== 1) problems.push("version must be 1");
  if (!p.columns?.length) problems.push("columns must not be empty");
  if (p.columns.length > 16) problems.push("at most 16 columns");
  for (const c of p.columns) {
    if (!/^[a-z][a-z0-9_]{0,31}$/.test(c)) problems.push(`bad column name: ${c}`);
  }
  p.rows.forEach((r, i) => {
    if (r.length !== p.columns.length) {
      problems.push(`row ${i}: ${r.length} cells, expected ${p.columns.length}`);
    }
  });
  if (p.kind === "file_tree" && !p.columns.includes("path")) problems.push("file_tree needs a path column");
  if (p.kind === "zip_manifest" && !p.columns.includes("entry")) problems.push("zip_manifest needs an entry column");
  if (p.kind === "zip_manifest" && !p.meta?.archive) problems.push("zip_manifest needs meta.archive");
  if (p.kind === "blob" && !p.meta?.encoding) problems.push("blob needs meta.encoding");
  if (p.kind === "diff" && !p.columns.includes("change")) problems.push("diff needs a change column");
  return problems;
}

// Cells may contain the separator, so escape it.
function escapeCell(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/\|/g, "\\|");
}
function unescapeCell(s: string): string {
  return s.replace(/\\\|/g, "|").replace(/\\\\/g, "\\");
}
