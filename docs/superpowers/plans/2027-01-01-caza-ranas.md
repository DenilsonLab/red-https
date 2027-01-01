# Caza de ranas Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** A multiplayer 2D frog hunt built from separate, reusable Blood projects.

**Architecture:** `red-sync` is a library: one thread, one poll loop, rooms generic over a `Game` trait. `caza-ranas` implements `Game`, and compiles the same rules to WebAssembly for the browser, drawn with `redraw`. `red-https` serves the page.

**Tech Stack:** Blood 0.0.29, `http` (`Duplex`, frames), `tls` + `tls.awslc`, `redraw` v0.5.0, Playwright for checks.

**Spec:** `docs/superpowers/specs/2027-01-01-caza-ranas-design.md`

## Global Constraints
- 2 to 8 players, 4-letter codes, 90 s, 1 s net, green 1, gold 3, 10 s to come back.
- TLS 1.3 only, AWS-LC. Loopback by default.
- Nothing a client sends may trap the server: a trap ends the whole process. Parse with checked reads.
- Code in English, page in Spanish, READMEs in both.

## Review Focus
- Garbage, truncated or oversized frames: that connection closes, the others go on.
- A client sending inputs faster than 30/s: no extra speed.
- A phone that vanishes without closing TCP: noticed in seconds, then 10 s to return.
- Resuming with a wrong token, or while the old connection still looks alive: refused, and taken over.
- A slow reader: its queue is bounded, and it never delays the others.

## Wire protocol (binary WebSocket messages)
| From | Byte 0 | Rest |
|---|---|---|
| client | 1 create | name |
| client | 2 join | code(4) name |
| client | 3 resume | code(4) token(16) |
| client | 4 input | game bytes |
| client | 5 leave | |
| server | 17 welcome | slot u8, code(4), token(16) |
| server | 18 state | game bytes |
| server | 19 refused | reason u8: 1 no room, 2 full, 3 bad name, 4 expired, 5 server full |

### Task 1: red-sync, encrypted WebSocket
**Files:** `red-sync/red_sync/{package,wire,server}.blood`, `wire_tests.blood`, `examples/echo`
**Produces:** `wire.parse_upgrade(rx) -> Upgrade`, `wire.take_message(mut rx, mut msg) -> Take`, `serve<G: Game>(config)`
- [ ] Tests: RFC 6455 sample key; missing or wrong headers refused; foreign Origin refused; masked, fragmented, oversized, unmasked and truncated frames.
- [ ] Implement, then prove `ws://` and `wss://` from Node and Chromium.
- [ ] Commit

### Task 2: red-sync, rooms
**Files:** `game.blood`, `hub.blood`, `hub_tests.blood`, `js/red-sync.js`
**Produces:** `trait Game { fresh, join, leave, input, tick, write }`, `Hub<G>`
- [ ] Tests: create gives a 4-letter code; join by code; ninth player refused; names cleaned; resume inside and after 10 s; wrong token; takeover; empty rooms removed; two rooms don't mix.
- [ ] Implement. Browser client with automatic resume. Commit, tag v0.1.0

### Task 3: caza-ranas, rules
**Files:** `caza-ranas/rules/{package,pond,wire}.blood` and tests
**Produces:** `Pond`, `Pond.step`, `walk(mut Hunter, dx, dy)`, `Pond.write(slot, out)`, `View.read(bytes)`
- [ ] Tests: needs 2 to start; 90 s then results; green 1, gold 3; net reloads in 30 ticks; no extra speed from flooding; frogs flee and stay in the pond; write/read round trip; `read` survives any bytes.
- [ ] Implement, commit

### Task 4: caza-ranas, client, page and server program
**Files:** `client/`, `server/`, `web/`, `build.sh`
- [ ] Tests: prediction equals server position after the same inputs; drawing never leaves the canvas.
- [ ] Implement, look at it in Chromium at desktop and phone size, commit

### Task 5: red-https
**Files:** `red_https/{package,main,files,site}.blood` and tests, `scripts/dev-cert.sh`
- [ ] Tests: types, ETag and 304, gzip chosen by Accept-Encoding, HEAD, 405, 404, hidden files and links skipped, traversal is 404.
- [ ] Implement with one thread per core, commit

### Task 6: everything together
- [ ] Three browsers over HTTPS: room, hunt, results, a cut connection that comes back.
- [ ] Hostile clients while a match runs. Load numbers for both servers.
- [ ] Final review, READMEs, push
