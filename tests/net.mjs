// Real connections against a running server. tests/net.sh starts it.
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import tls from "node:tls";
import zlib from "node:zlib";
import assert from "node:assert/strict";

const [port, root, caFile, pid] = [Number(process.argv[2]), process.argv[3], process.argv[4], Number(process.argv[5])];
const ca = fs.readFileSync(caFile);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const open = (options = {}) => new Promise((ok, no) => {
  const s = tls.connect({ host: "127.0.0.1", port, servername: "localhost", ca, ...options }, () => ok(s));
  s.once("error", no);
});
// Everything the server sends until it closes.
const all = (s, ms = 8000) => new Promise((ok, no) => {
  const parts = [];
  const t = setTimeout(() => no(Error("still open")), ms);
  s.on("data", (d) => parts.push(d));
  const end = () => { clearTimeout(t); ok(Buffer.concat(parts)); };
  s.on("end", end); s.on("close", end); s.on("error", end);
});
const split = (raw) => {
  const at = raw.indexOf("\r\n\r\n");
  const [first, ...lines] = raw.subarray(0, at).toString("latin1").split("\r\n");
  return { status: Number(first.split(" ")[1]), headers: Object.fromEntries(lines.map((l) => [l.slice(0, l.indexOf(":")).toLowerCase(), l.slice(l.indexOf(":") + 2)])), body: raw.subarray(at + 4) };
};
/** The body, without the lengths of its pieces if it came in pieces. */
const whole = (r) => {
  if (r.headers["transfer-encoding"] !== "chunked") return r.body;
  const parts = [];
  for (let at = 0; ;) {
    const end = r.body.indexOf("\r\n", at), n = parseInt(r.body.subarray(at, end).toString("latin1"), 16);
    assert.ok(end > 0 && n >= 0, "the body was cut");
    if (n === 0) return Buffer.concat(parts);
    parts.push(r.body.subarray(end + 2, end + 2 + n));
    at = end + 2 + n + 2;
  }
};
const memory = () => Number(/VmRSS:\s+(\d+)/.exec(fs.readFileSync(`/proc/${pid}/status`, "utf8"))[1]) / 1024;
const ask = async (target, { method = "GET", headers = {} } = {}) => {
  const s = await open();
  const more = Object.entries(headers).map(([k, v]) => `${k}: ${v}\r\n`).join("");
  s.write(`${method} ${target} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n${more}\r\n`);
  return split(await all(s));
};
const sha = (b) => createHash("sha256").update(b).digest("hex");

const tests = {
  async "every file arrives whole"() {
    for (const f of ["index.html", "app.js", "pic.png", "edge.png", "over.png", "big.bin", "café.txt"]) {
      const r = await ask("/" + encodeURIComponent(f));
      assert.equal(r.status, 200, f);
      assert.equal(sha(whole(r)), sha(fs.readFileSync(path.join(root, f))), f);
    }
  },
  async "compressed, it is the same file"() {
    const r = await ask("/app.js", { headers: { "Accept-Encoding": "gzip" } });
    assert.equal(r.headers["content-encoding"], "gzip");
    assert.equal(sha(zlib.gunzipSync(r.body)), sha(fs.readFileSync(path.join(root, "app.js"))));
  },
  async "hidden files and links aren't there"() {
    for (const t of ["/.env", "/.git/config", "/link.txt", "/linked/hostname", "/../secret.txt", "/%2e%2e/secret.txt", "/..%5csecret.txt"]) {
      const r = await ask(t);
      assert.ok([400, 404].includes(r.status), `${t}: ${r.status}`);
      assert.ok(!r.body.includes("SECRET"), t);
    }
  },
  async "HEAD, 304 and 405"() {
    const head = await ask("/big.bin", { method: "HEAD" });
    assert.deepEqual([head.status, head.body.length, Number(head.headers["content-length"])], [200, 0, fs.statSync(path.join(root, "big.bin")).size]);
    const same = await ask("/app.js", { headers: { "If-None-Match": (await ask("/app.js")).headers.etag } });
    assert.deepEqual([same.status, same.body.length], [304, 0]);
    for (const method of ["POST", "PUT", "DELETE", "PATCH", "OPTIONS", "TRACE"]) assert.equal((await ask("/", { method })).status, 405, method);
  },
  async "many requests in one connection"() {
    const s = await open();
    const got = all(s);
    for (let i = 0; i < 200; i++) s.write("GET /app.js HTTP/1.1\r\nHost: localhost\r\n\r\n");
    s.write("GET /app.js HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n");
    assert.equal((await got).toString("latin1").split("HTTP/1.1 200 OK").length - 1, 201);
  },
  async "only TLS 1.3"() {
    await assert.rejects(open({ maxVersion: "TLSv1.2" }));
    const s = await open();
    assert.equal(s.getProtocol(), "TLSv1.3");
    s.destroy();
    const plain = net.connect(port, "127.0.0.1");
    plain.write("GET / HTTP/1.1\r\nHost: localhost\r\n\r\n");
    assert.ok(!(await all(plain)).includes("HTTP/1.1 200"));
  },
  async "broken requests are refused"() {
    const bad = {
      "two lengths": "GET / HTTP/1.1\r\nHost: a\r\nContent-Length: 0\r\nContent-Length: 5\r\n\r\n",
      "length and chunks": "POST / HTTP/1.1\r\nHost: a\r\nContent-Length: 5\r\nTransfer-Encoding: chunked\r\n\r\n0\r\n\r\n",
      "no host": "GET / HTTP/1.1\r\n\r\n",
      "a space before the colon": "GET / HTTP/1.1\r\nHost : a\r\n\r\n",
      "a body": "POST / HTTP/1.1\r\nHost: a\r\nContent-Length: 5\r\n\r\nhello",
      "a huge header": `GET / HTTP/1.1\r\nHost: a\r\nX: ${"x".repeat(40_000)}\r\n\r\n`,
      "a huge path": `GET /${"x".repeat(40_000)} HTTP/1.1\r\nHost: a\r\n\r\n`,
      "many headers": `GET / HTTP/1.1\r\nHost: a\r\n${"X: y\r\n".repeat(500)}\r\n`,
    };
    for (const [name, text] of Object.entries(bad)) {
      const s = await open();
      s.write(text);
      const r = split(await all(s));
      assert.ok(r.status >= 400 && r.status < 500, `${name}: ${r.status}`);
    }
  },
  async "noise doesn't bring it down"() {
    for (let i = 0; i < 60; i++) {
      const s = i % 2 ? await open() : net.connect(port, "127.0.0.1");
      s.on("error", () => {});
      s.write(randomBytes(1 + Math.floor(Math.random() * 3000)));
      if (i % 3 === 0) s.destroy(); else setTimeout(() => s.destroy(), 300);
    }
    await sleep(400);
    assert.equal((await ask("/")).status, 200);
  },
  async "slow and silent connections are closed"() {
    const silent = await open(), dripping = await open(), mute = net.connect(port, "127.0.0.1");
    const drip = setInterval(() => dripping.writable && dripping.write("X"), 1000);
    dripping.write("GET / HTTP/1.1\r\nHost: localhost\r\nX: ");
    const t = Date.now();
    await Promise.all([all(silent, 20_000), all(dripping, 20_000), all(mute, 20_000)]);
    clearInterval(drip);
    assert.ok(Date.now() - t > 8000);
  },
  async "others don't wait for a reader that stops"() {
    const slow = await Promise.all(Array.from({ length: 20 }, () => open()));
    for (const s of slow) { s.on("error", () => {}); s.pause(); s.write("GET /big.bin HTTP/1.1\r\nHost: localhost\r\n\r\n"); }
    const t = Date.now();
    for (let i = 0; i < 20; i++) assert.equal((await ask("/")).status, 200);
    assert.ok(Date.now() - t < 2000, `${Date.now() - t} ms`);
    for (const s of slow) s.destroy();
  },
  async "a reader that stops doesn't keep a copy of the file"() {
    const before = memory();
    const slow = await Promise.all(Array.from({ length: 100 }, () => open()));
    for (const s of slow) { s.on("error", () => {}); s.pause(); s.write("GET /big.bin HTTP/1.1\r\nHost: localhost\r\n\r\n"); }
    await sleep(1500);
    const more = memory() - before;
    for (const s of slow) s.destroy();
    assert.ok(more < 100, `${Math.round(more)} MiB for 100 readers of 9 MB`);
  },
  async "asking for many files without reading them doesn't fill the memory"() {
    const before = memory();
    const slow = await Promise.all(Array.from({ length: 50 }, () => open()));
    for (const s of slow) { s.on("error", () => {}); s.pause(); s.write("GET /app.js HTTP/1.1\r\nHost: localhost\r\n\r\n".repeat(2000)); }
    await sleep(1500);
    const more = memory() - before;
    for (const s of slow) s.destroy();
    assert.ok(more < 100, `${Math.round(more)} MiB for 50 connections`);
  },
  async "500 at once"() {
    const all500 = await Promise.all(Array.from({ length: 500 }, () => ask("/app.js")));
    assert.ok(all500.every((r) => r.status === 200));
  },
};

let failed = 0;
// The one that waits for the time limits goes with the rest, in parallel.
const waits = "slow and silent connections are closed";
const run = async (name) => {
  try { await tests[name](); console.log("pass", name); } catch (e) { failed++; console.log("FAIL", name, "\n ", e.message); }
};
const long = run(waits);
for (const name of Object.keys(tests)) if (name !== waits) await run(name);
await long;

// A download on its way finishes when the server stops.
{
  const s = await open();
  const got = all(s, 10_000);
  s.write("GET /big.bin HTTP/1.1\r\nHost: localhost\r\n\r\n");
  s.pause();
  await sleep(100);
  process.kill(pid, "SIGTERM");
  await sleep(200);
  s.resume();
  const size = whole(split(await got)).length;
  if (size === fs.statSync(path.join(root, "big.bin")).size) console.log("pass it finishes the answers on their way before stopping");
  else { failed++; console.log("FAIL a download was cut when stopping:", size); }
}
process.exit(failed ? 1 : 0);
