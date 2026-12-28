# Aethi ↔ Site — Secure Connection Requirements

**Goal:** the site and Aethi work together exactly as seamlessly as they do now, but a
stolen token, a cloned device, or a third party can never drive a user's machine.

**Non-goal:** changing the user experience. Enrollment stays one-time. No re-login on
launch. No extra clicks.

---

## 1. Threat model — what this defends against

| # | Threat | Today | Required |
|---|---|---|---|
| T1 | Token stolen from disk → attacker controls the device | Possible | Blocked |
| T2 | Token copied to a second machine → two devices, one identity | Possible | Blocked |
| T3 | Attacker replays a captured command | Possible | Blocked |
| T4 | Attacker injects a command into the channel (MITM) | Blocked by TLS only | Blocked cryptographically |
| T5 | Someone else's site/app talks to Aethi | Possible | Blocked |
| T6 | Account takeover → attacker drives the user's device | Possible | Blocked (device key required) |
| T7 | Revoked device keeps working until token expires | Possible | Blocked (instant) |
| T8 | Fake device enrolls and receives user commands | Possible | Blocked |

**The core change:** today the token is a bearer secret — whoever holds it, wins.
Required: the token is not enough. The device must also **prove it holds a private key
that never leaves the machine.**

---

## 2. Requirements

### R1 — Device keypair
- [ ] Aethi generates an **Ed25519** keypair on first run.
- [ ] The private key is stored in **Windows DPAPI** (per-user scope), never in a file, never in the registry, never in memory longer than needed.
- [ ] The public key is sent to the site at enrollment and stored in `account_devices.public_key`.
- [ ] The private key is **never** transmitted, logged, or backed up.

### R2 — Enrollment
- [ ] Enrollment requires a **user session** (the user must be logged in on the site).
- [ ] The site issues a one-time pairing code bound to `user_id`, valid **5 minutes**, single use.
- [ ] Aethi exchanges `{ pairing_code, hardware_hash, public_key }` for `{ device_id, refresh_token }`.
- [ ] The pairing code is deleted on first use. A second attempt with the same code returns `409`.
- [ ] `hardware_hash` is computed from stable machine identifiers and is **not** the sole identity — it is a signal, not a credential.

### R3 — Two-token model
- [ ] **Access token**: JWT, 15-minute lifetime, contains `device_id`, `user_id`, `token_version`.
- [ ] **Refresh token**: opaque, 30-day lifetime, stored hashed (`token_hash`) in the database.
- [ ] Access tokens are held **in memory only**. Never written to disk.
- [ ] Refresh tokens are stored in DPAPI.
- [ ] Refresh tokens **rotate on every use**: the old one is invalidated, a new one issued. Reuse of an old refresh token → revoke the whole device and alert the user.

### R4 — Every request is signed
- [ ] Every request from Aethi carries `X-Device-Id`, `X-Timestamp`, `X-Nonce`, `X-Signature`.
- [ ] `X-Signature` = Ed25519 signature over `method + path + timestamp + nonce + sha256(body)` using the device private key.
- [ ] The site verifies the signature against `account_devices.public_key` **before** parsing the body.
- [ ] Timestamp must be within **60 seconds** of server time.
- [ ] Nonce must be unused. Store used nonces for 120 seconds; a repeat → `401`.

### R5 — Every command is signed
- [ ] The site signs each task envelope with the **site's** Ed25519 private key (held as a Worker secret).
- [ ] Aethi verifies the signature against the site public key **pinned in the binary** before executing any step.
- [ ] A command older than **60 seconds** is rejected.
- [ ] A command with a `task_id` already executed is rejected (idempotency, already in `aethi_tasks`).
- [ ] Aethi refuses any command whose `device_id` does not match its own.

### R6 — Transport
- [ ] WSS only, outbound from the device. No inbound listener, ever.
- [ ] **Certificate pinning**: Aethi pins the site's leaf certificate SPKI hash. On mismatch → refuse to connect and show a clear error. Never silently fall back.
- [ ] Tokens are **never** placed in a URL query string or a path segment.
- [ ] No token in logs, no token in error reports.

### R7 — Instant revocation
- [ ] `account_devices.revoked_at` set → every request from that device returns `401` within **5 seconds**.
- [ ] Revocation invalidates the refresh token and bumps `token_version`.
- [ ] The device receives a `revoked` push and stops, clears its tokens, and shows "this device was removed".
- [ ] The user can revoke from the site and from the admin panel.

### R8 — Clone detection
- [ ] A refresh token used from a different `hardware_hash` → revoke immediately.
- [ ] The same `device_id` signing from two IPs within 60 seconds → flag and alert.
- [ ] A new device enrolling with a `hardware_hash` that already has an active device under the same user → require explicit confirmation, do not silently create a second identity.

### R9 — Authorization on every call
- [ ] Every request checks `device.user_id === session.user_id`. No exceptions.
- [ ] A device can only read its own `aethi_tasks`. Never another device's.
- [ ] A user can only see their own devices, tasks, and workflows.
- [ ] Admin endpoints require the owner role, separately from device auth.

### R10 — Rate limits
- [ ] Enrollment: 5 per user per hour.
- [ ] Refresh: 10 per device per hour.
- [ ] Task creation: 60 per device per hour.
- [ ] Any limit hit → `429` with `Retry-After`. Log it.

### R11 — What stays seamless
- [ ] Enrollment happens **once**. After that, Aethi starts silently.
- [ ] Access tokens refresh in the background. The user never sees it.
- [ ] If the network drops, Aethi reconnects with backoff and resumes. No user action.
- [ ] Offline grace: a device may run already-approved, already-received tasks for up to **24 hours** without a connection. It may not accept new commands offline.
- [ ] No re-login on launch, ever. If the refresh token is valid, the user sees nothing.

### R12 — Audit
- [ ] Every enrollment, refresh, revocation, signature failure, and nonce replay is written to `aethi_workflow_events`.
- [ ] Signature failures are logged with `device_id`, IP, and timestamp — and never with the token.
- [ ] The user can see their own device list and revoke any of them.

---

## 3. Flows

### Enrollment (once)
```
Aethi                          Site                          D1
  |  generate Ed25519 keypair    |                             |
  |  user clicks "Connect"       |                             |
  |----------------------------->| create pairing_code (5 min) |
  |                              |---------------------------->|
  |  POST /api/aethi/enroll      |                             |
  |  { code, hw_hash, pubkey }   |                             |
  |----------------------------->| verify code, single use     |
  |                              | insert account_devices      |
  |                              |---------------------------->|
  |  { device_id, refresh_token }|                             |
  |<-----------------------------|                             |
  |  store refresh in DPAPI      |                             |
```

### Every request after that
```
Aethi                                    Site
  |  access_token (memory)                 |
  |  X-Device-Id, X-Timestamp, X-Nonce     |
  |  X-Signature (Ed25519 over request)    |
  |--------------------------------------->| verify signature vs public_key
  |                                        | check timestamp ±60s
  |                                        | check nonce unused
  |                                        | check user_id matches
  |                                        | check not revoked
  |<---------------------------------------| 200 / 401
```

### Command delivery
```
Site                                     Aethi
  |  task envelope + Ed25519 signature     |
  |--------------------------------------->| verify vs pinned site pubkey
  |                                        | check device_id matches
  |                                        | check age < 60s
  |                                        | check task_id not already run
  |                                        | execute steps
  |<---------------------------------------| result + device signature
```

---

## 4. Schema changes

### `account_devices` — add
```sql
ALTER TABLE account_devices ADD COLUMN public_key TEXT;        -- Ed25519, base64
ALTER TABLE account_devices ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE account_devices ADD COLUMN last_ip TEXT;
ALTER TABLE account_devices ADD COLUMN last_seen_at INTEGER;
ALTER TABLE account_devices ADD COLUMN agent_version TEXT;
```

### New table — short-lived sessions
```sql
CREATE TABLE aethi_device_sessions (
  id            TEXT PRIMARY KEY,
  device_id     TEXT NOT NULL REFERENCES account_devices(id),
  token_hash    TEXT NOT NULL UNIQUE,
  issued_at     INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL,
  used_at       INTEGER,
  ip            TEXT
);
CREATE INDEX idx_sessions_device ON aethi_device_sessions(device_id);
```

### New table — replay protection
```sql
CREATE TABLE aethi_nonces (
  nonce      TEXT PRIMARY KEY,
  device_id  TEXT NOT NULL,
  seen_at    INTEGER NOT NULL
);
CREATE INDEX idx_nonces_seen ON aethi_nonces(seen_at);
```

### `aethi_tasks` — add
```sql
ALTER TABLE aethi_tasks ADD COLUMN signature TEXT;      -- site signature over the envelope
ALTER TABLE aethi_tasks ADD COLUMN expires_at INTEGER;  -- reject after 60s
ALTER TABLE aethi_tasks ADD COLUMN result_signature TEXT; -- device signature over the result
```

---

## 5. Acceptance tests

The connection is secure when all of these pass:

| # | Test | Expected |
|---|---|---|
| 1 | Copy the refresh token to another machine and use it | `401`, device revoked, user alerted |
| 2 | Replay a captured request with the same nonce | `401` |
| 3 | Replay a captured request with a timestamp 5 minutes old | `401` |
| 4 | Send a request with a valid token but no signature | `401` |
| 5 | Send a request signed with a different keypair | `401` |
| 6 | Revoke the device, then send a request 5 seconds later | `401` |
| 7 | Send a command signed by an unknown key | Device refuses, logs, does not execute |
| 8 | Send a command with a `device_id` belonging to another device | Device refuses |
| 9 | Send the same `task_id` twice | Second is rejected, not re-executed |
| 10 | Connect with a certificate that does not match the pin | Device refuses, shows error, does not fall back |
| 11 | Enroll with an expired pairing code | `410` |
| 12 | Enroll twice with the same pairing code | Second returns `409` |
| 13 | Normal use: launch Aethi, run a task | Works with zero user interaction |

**Test 13 is the one that must never regress.** Every other test is worthless if the
seamless experience breaks.

---

## 6. What NOT to do

1. **Do not use `hardware_hash` as the credential.** It is a signal for clone detection, not an identity. It can be spoofed.
2. **Do not put the token in a URL.** Query strings end up in logs, proxies, and browser history.
3. **Do not store the access token on disk.** Memory only.
4. **Do not skip signature verification for "internal" calls.** There are no internal calls.
5. **Do not add a fallback when certificate pinning fails.** A pin that can be bypassed is not a pin.
6. **Do not let a revoked device finish its current task.** Stop immediately.
7. **Do not log tokens, ever** — not even truncated, not even hashed, in error paths.

---

## 7. Build order

| # | Step | Why |
|---|---|---|
| 1 | Schema changes (section 4) | Everything else needs the columns |
| 2 | Device keypair + DPAPI storage | The root of all the security |
| 3 | Signed requests (R4) | Blocks T1, T2, T3, T4 |
| 4 | Two-token model + rotation (R3) | Blocks T1, T7 |
| 5 | Signed commands (R5) | Blocks T3, T4, T5 |
| 6 | Instant revocation (R7) | Blocks T7 |
| 7 | Certificate pinning (R6) | Blocks T4 |
| 8 | Clone detection (R8) | Blocks T2 |
| 9 | Rate limits (R10) | Blocks abuse |
| 10 | Audit (R12) | Makes the rest provable |

Steps 1–5 deliver most of the security. Steps 6–10 close the edges.

---

## 8. The one-paragraph version

Today the token is a password: whoever holds it, wins. The requirement is to make the
token insufficient on its own — the device must prove possession of a private key that
never leaves the machine, every request and every command must be signed and
time-bounded, refresh tokens must rotate, and revocation must be instant. None of that
changes what the user sees: enroll once, then it just works.
