// packages/packet/codec.ts
// File <-> text <-> file round-trip.
//
// The model only ever sees text. This module is the boundary:
//
//   file bytes ──► packet (text) ──► model ──► edited text ──► packet ──► file bytes
//
// The hard requirement is LOSSLESS. A file that goes through this and comes back
// must be byte-identical, or the model's edits corrupt it. That means preserving:
//   - encoding (UTF-8, UTF-16LE/BE) and BOM
//   - line endings (CRLF vs LF vs CR)
//   - whether the file ended with a newline
//   - binary content, via base64 with per-chunk checksums
//
// Zip handling uses fflate (works in Workers):  npm i fflate

import { unzipSync, zipSync } from "fflate";
import type { Packet, Cell } from "./packet";
import { encode, decode, validate } from "./packet";

const CHUNK_BYTES = 48 * 1024; // base64 stays under typical per-cell limits

// ---------------------------------------------------------------- text files

export interface TextMeta {
  name: string;
  encoding: "utf-8" | "utf-16le" | "utf-16be";
  bom: boolean;
  eol: "\n" | "\r\n" | "\r";
  final_newline: boolean;
}

/** Detect encoding, BOM and line endings so the round-trip is exact. */
export function detectTextMeta(name: string, bytes: Uint8Array): TextMeta {
  let encoding: TextMeta["encoding"] = "utf-8";
  let bom = false;
  let offset = 0;

  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    bom = true; offset = 3; encoding = "utf-8";
  } else if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    bom = true; offset = 2; encoding = "utf-16le";
  } else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    bom = true; offset = 2; encoding = "utf-16be";
  }

  const body = bytes.subarray(offset);
  const text =
    encoding === "utf-16le" ? new TextDecoder("utf-16le").decode(body)
    : encoding === "utf-16be" ? new TextDecoder("utf-16be").decode(body)
    : new TextDecoder("utf-8").decode(body);

  const crlf = (text.match(/\r\n/g) ?? []).length;
  const lf = (text.match(/(?<!\r)\n/g) ?? []).length;
  const cr = (text.match(/\r(?!\n)/g) ?? []).length;
  const eol: TextMeta["eol"] = crlf >= lf && crlf >= cr ? "\r\n" : cr > lf ? "\r" : "\n";

  return { name, encoding, bom, eol, final_newline: /[\r\n]$/.test(text) };
}

/** A text file becomes a packet where each row is one line. */
export function textToPacket(name: string, bytes: Uint8Array): Packet {
  const meta = detectTextMeta(name, bytes);
  const offset = meta.bom ? (meta.encoding === "utf-8" ? 3 : 2) : 0;
  const body = bytes.subarray(offset);
  const text =
    meta.encoding === "utf-16le" ? new TextDecoder("utf-16le").decode(body)
    : meta.encoding === "utf-16be" ? new TextDecoder("utf-16be").decode(body)
    : new TextDecoder("utf-8").decode(body);

  // Split on the detected EOL, drop the trailing empty element the final newline creates.
  const lines = text.split(meta.eol);
  if (meta.final_newline && lines[lines.length - 1] === "") lines.pop();

  return {
    packet: "aethexflow.packet",
    version: 1,
    kind: "table",
    meta: {
      name,
      encoding: meta.encoding,
      bom: meta.bom,
      eol: meta.eol === "\r\n" ? "crlf" : meta.eol === "\r" ? "cr" : "lf",
      final_newline: meta.final_newline,
      lines: lines.length,
    },
    columns: ["line", "text"],
    rows: lines.map((l, i) => [i + 1, l]),
    truncated: false,
    total_rows: lines.length,
  };
}

/** Rebuild the exact original text file from a packet. */
export function packetToText(p: Packet): { name: string; bytes: Uint8Array } {
  const name = String(p.meta?.name ?? "file.txt");
  const encoding = String(p.meta?.encoding ?? "utf-8") as TextMeta["encoding"];
  const bom = p.meta?.bom === true || p.meta?.bom === "true";
  const eolMeta = String(p.meta?.eol ?? "lf");
  const eol = eolMeta === "crlf" ? "\r\n" : eolMeta === "cr" ? "\r" : "\n";
  const finalNewline = p.meta?.final_newline === true || p.meta?.final_newline === "true";

  // Rows are [line, text] — sort by the line number so edits that reorder rows still work.
  const lines = [...p.rows]
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map((r) => String(r[1] ?? ""));

  let text = lines.join(eol);
  if (finalNewline) text += eol;

  const body =
    encoding === "utf-16le" ? new TextEncoder().encode(text) // see note below
    : new TextEncoder().encode(text);

  // TextEncoder only emits UTF-8. For UTF-16 we encode manually.
  const encoded = encoding === "utf-8" ? body : encodeUtf16(text, encoding);

  if (!bom) return { name, bytes: encoded };

  const prefix =
    encoding === "utf-8" ? new Uint8Array([0xef, 0xbb, 0xbf])
    : encoding === "utf-16le" ? new Uint8Array([0xff, 0xfe])
    : new Uint8Array([0xfe, 0xff]);

  const out = new Uint8Array(prefix.length + encoded.length);
  out.set(prefix, 0);
  out.set(encoded, prefix.length);
  return { name, bytes: out };
}

function encodeUtf16(text: string, encoding: "utf-16le" | "utf-16be"): Uint8Array {
  const out = new Uint8Array(text.length * 2);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    const lo = code & 0xff;
    const hi = (code >> 8) & 0xff;
    out[i * 2] = encoding === "utf-16le" ? lo : hi;
    out[i * 2 + 1] = encoding === "utf-16le" ? hi : lo;
  }
  return out;
}

// -------------------------------------------------------------- binary files

/** A binary file becomes a packet of base64 chunks with per-chunk checksums. */
export async function binaryToPacket(name: string, bytes: Uint8Array): Promise<Packet> {
  const rows: Cell[][] = [];
  const total = Math.ceil(bytes.length / CHUNK_BYTES) || 1;

  for (let i = 0; i < total; i++) {
    const chunk = bytes.subarray(i * CHUNK_BYTES, (i + 1) * CHUNK_BYTES);
    rows.push([i, chunk.length, await sha256Hex(chunk), toBase64(chunk)]);
  }

  return {
    packet: "aethexflow.packet",
    version: 1,
    kind: "blob",
    meta: {
      name,
      encoding: "base64",
      bytes: bytes.length,
      chunks: total,
      sha256: await sha256Hex(bytes),
    },
    columns: ["chunk", "bytes", "sha256", "data"],
    rows,
    truncated: false,
    total_rows: total,
  };
}

/** Rebuild binary bytes from a blob packet, verifying every chunk. */
export async function packetToBinary(p: Packet): Promise<{ name: string; bytes: Uint8Array }> {
  const name = String(p.meta?.name ?? "file.bin");
  const chunks = [...p.rows].sort((a, b) => Number(a[0]) - Number(b[0]));

  const parts: Uint8Array[] = [];
  for (const row of chunks) {
    const expected = String(row[2] ?? "");
    const bytes = fromBase64(String(row[3] ?? ""));
    if (expected && (await sha256Hex(bytes)) !== expected) {
      throw new Error(`chunk ${row[0]} failed checksum — the model corrupted it`);
    }
    parts.push(bytes);
  }

  const total = parts.reduce((n, b) => n + b.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }

  const expectedTotal = Number(p.meta?.sha256 ? -1 : -1);
  void expectedTotal;
  const want = p.meta?.sha256 ? String(p.meta.sha256) : "";
  if (want && (await sha256Hex(out)) !== want) {
    throw new Error("whole-file checksum failed — the model changed content");
  }

  return { name, bytes: out };
}

// ----------------------------------------------------------------------- zip

/**
 * A zip becomes a manifest packet plus one content packet per entry.
 * The manifest is what the model reads first; content packets are fetched on demand.
 */
export async function zipToPackets(archive: string, zipBytes: Uint8Array): Promise<{
  manifest: Packet;
  entries: Map<string, Packet>;
}> {
  const files = unzipSync(zipBytes);
  const entries = new Map<string, Packet>();
  const rows: Cell[][] = [];

  for (const [path, data] of Object.entries(files)) {
    if (path.endsWith("/")) continue;
    const isText = looksTextual(data);
    const pkt = isText
      ? textToPacket(path, data)
      : await binaryToPacket(path, data);
    entries.set(path, pkt);
    rows.push([path, data.length, isText ? "text" : "binary"]);
  }

  return {
    manifest: {
      packet: "aethexflow.packet",
      version: 1,
      kind: "zip_manifest",
      meta: { archive, generated_at: new Date().toISOString(), entries: rows.length },
      columns: ["entry", "bytes", "type"],
      rows,
      truncated: false,
      total_rows: rows.length,
    },
    entries,
  };
}

/** Rebuild a zip from a manifest plus edited content packets. */
export async function packetsToZip(
  manifest: Packet,
  entries: Map<string, Packet>
): Promise<Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  for (const row of manifest.rows) {
    const path = String(row[0]);
    const pkt = entries.get(path);
    if (!pkt) continue;
    files[path] = pkt.kind === "blob"
      ? (await packetToBinary(pkt)).bytes
      : packetToText(pkt).bytes;
  }
  return zipSync(files, { level: 6 });
}

// --------------------------------------------------------------------- edits

export interface RowEdit {
  line: number;
  text: string | null; // null = delete the line
}

/**
 * Apply the model's edits to a text packet.
 * The model returns only changed rows — never the whole file. That is what keeps
 * token cost down and makes the edit auditable.
 */
export function applyEdits(p: Packet, edits: RowEdit[]): Packet {
  const byLine = new Map<number, string | null>();
  for (const e of edits) byLine.set(e.line, e.text);

  const rows: Cell[][] = [];
  for (const row of p.rows) {
    const line = Number(row[0]);
    if (byLine.has(line)) {
      const replacement = byLine.get(line);
      if (replacement === null) continue; // deleted
      rows.push([line, replacement]);
    } else {
      rows.push(row);
    }
  }

  // Insertions: edits with a line number beyond the current max.
  const maxLine = p.rows.reduce((m, r) => Math.max(m, Number(r[0])), 0);
  for (const [line, text] of byLine) {
    if (line > maxLine && text !== null) rows.push([line, text]);
  }

  rows.sort((a, b) => Number(a[0]) - Number(b[0]));
  return { ...p, rows, total_rows: rows.length };
}

// ------------------------------------------------------------------- helpers

function looksTextual(bytes: Uint8Array): boolean {
  const sample = bytes.subarray(0, 1024);
  for (const b of sample) {
    if (b === 0) return false; // NUL byte — treat as binary
  }
  return true;
}

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

function fromBase64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export { encode, decode, validate };
