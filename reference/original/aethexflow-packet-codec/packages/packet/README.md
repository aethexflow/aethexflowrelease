# Text Packet — file ↔ text round-trip

The model only ever sees text. This package is the boundary that converts files to
text going in, and text back to files coming out — **byte-exact**.

```
file bytes ──► packet (text) ──► model ──► edited rows ──► packet ──► file bytes
```

## Why lossless is the whole problem

A naive "read the file as a string, send it, write it back" corrupts files. Every one
of these will silently break a round-trip:

| What | What breaks |
|---|---|
| UTF-8 BOM | BOM stripped, file differs on the first byte |
| UTF-16LE/BE | Decoded as UTF-8, becomes garbage |
| CRLF line endings | Normalized to LF, every line changes in git |
| No trailing newline | A newline gets added |
| Binary content | Mangled by text decoding |

So every packet carries the metadata needed to reverse it exactly:

```json
"meta": {
  "name": "src/index.ts",
  "encoding": "utf-8",
  "bom": false,
  "eol": "lf",
  "final_newline": true
}
```

`packetToText()` reads that metadata and rebuilds the original bytes.

## Text files

Each line becomes one row:

```
PACKET aethexflow.packet v1
kind: table
name: src/index.ts
encoding: utf-8
bom: false
eol: lf
final_newline: true
columns: line | text
---
1 | import { handlePlan } from "./aethi/plan";
2 | 
3 | export default {
```

The `line` column is what makes edits addressable. The model never rewrites the whole
file — it returns only changed rows:

```ts
applyEdits(packet, [
  { line: 3, text: "export default {" },
  { line: 12, text: null },        // delete line 12
  { line: 99, text: "// appended" } // insert at the end
])
```

That is the token saving. A 2000-line file with 3 edits costs 3 rows, not 2000.

## Binary files

Base64, chunked at 48 KB, with a SHA-256 per chunk and one for the whole file:

```
columns: chunk | bytes | sha256 | data
```

`packetToBinary()` verifies every chunk checksum. If the model corrupted a base64
string, you get a hard error instead of a silently broken file. **Never skip that
check** — base64 is exactly the kind of content a model will "helpfully" fix.

## Zips

A zip becomes a manifest plus one packet per entry:

```ts
const { manifest, entries } = await zipToPackets("build.zip", zipBytes);
// manifest.kind === "zip_manifest", columns: entry | bytes | type
// entries: Map<path, Packet>  — text entries as line packets, binary as blob packets

const rebuilt = await packetsToZip(manifest, entries);
```

The model reads the manifest first and asks for individual entries only when it needs
them. A 500-file zip never enters the context window whole.

## Size budget

`fit(packet)` caps a packet at 256 KB and 5000 rows, setting `truncated: true` and
`total_rows` when it cuts. Always call it before sending a packet to a model.

## API

| Function | Direction |
|---|---|
| `textToPacket(name, bytes)` | file → text packet |
| `packetToText(packet)` | text packet → file |
| `binaryToPacket(name, bytes)` | binary → base64 packet |
| `packetToBinary(packet)` | base64 packet → binary |
| `zipToPackets(archive, bytes)` | zip → manifest + entries |
| `packetsToZip(manifest, entries)` | manifest + entries → zip |
| `applyEdits(packet, edits)` | model edits → updated packet |
| `fit(packet)` | enforce size budget |
| `validate(packet)` | structural checks |
| `encode` / `decode` | packet object ↔ packet text |

## Install

```bash
npm i fflate
```

`fflate` is the only dependency. It works in Workers and handles both zip read and
write.

## Test it before trusting it

The round-trip is only proven by a test. Write one:

```ts
const original = new Uint8Array(await file.arrayBuffer());
const back = packetToText(textToPacket("x.ts", original)).bytes;
assert(equalBytes(original, back));   // must pass for every file you care about
```

Run it against: a CRLF file, a file with a BOM, a UTF-16 file, a file with no trailing
newline, and a PNG. If all five pass, the codec is sound.

## Wiring into the admin panel

The "Structured file packets" panel in `aethexflow-next-admin` currently has no
backend. It should:

1. On upload → `textToPacket` or `binaryToPacket` → store the packet text in R2
2. Show the packet text in the panel (that is the "2D" view)
3. On model call → `fit()` then send
4. On model response → `applyEdits()` → `packetToText()` → offer download

The packet text in R2 is also your audit trail: you can see exactly what the model was
given and what it changed.
