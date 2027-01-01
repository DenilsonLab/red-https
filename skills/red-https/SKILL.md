---
name: red-https
description: Use when a project needs to serve a folder of static files (HTML, CSS, JavaScript, WebAssembly) over HTTPS with red-https, on this computer or behind a proxy; when a Blood program uses red_https as a library; or when red-https won't start, the browser doesn't trust its certificate, or its content security policy blocks a page.
---

# red-https

Static files over HTTPS: everything in memory, TLS 1.3 only, strict headers. It is a program with a command line and also a Blood library. Checked on Linux x86-64 with Blood 0.0.29.

## Build and run

Needs Blood 0.0.29, `clang`, and `curl` with network access the first time (it downloads AWS-LC). OpenSSL 3 is only for the local certificate. The repository is private, so git needs access to it.

```bash
git clone https://github.com/DenilsonLab/red-https.git && cd red-https
blood build red_https_cli.main --release -o out/red-https
scripts/dev-cert.sh out/cert
out/red-https --root public --cert out/cert/cert.pem --key out/cert/key.pem
```

The binary doesn't need the repository or Blood: run it from any project with its own `--root`.

| Option | Default | |
|---|---|---|
| `--root FOLDER` | required | Read once at the start. Restart after any change |
| `--cert FILE`, `--key FILE` | required | PEM. The certificate can be a chain |
| `--port PORT` | 8443 | |
| `--csp POLICY` | only the site itself | Replaces the whole policy, it doesn't add to it |
| `--threads N` | 0, one per core | At most 64 |
| `--public` | off | Listens on every IPv4 interface and sends HSTS for a year. Without it, only `127.0.0.1` |

HSTS applies to the host on every port, and browsers remember it: don't use `--public` for work on `localhost`.

## Local certificate

`scripts/dev-cert.sh FOLDER` writes `cert.pem`, `key.pem` and `ca.pem`, for `localhost` and `127.0.0.1`, valid for 90 days. Each run makes a new authority, so the new `ca.pem` has to be trusted again. Keep the folder outside `--root` and out of git.

Don't turn verification off. Pass the authority to the client: `--cacert out/cert/ca.pem` in curl, `NODE_EXTRA_CA_CERTS=out/cert/ca.pem` in Node. For Chromium on Linux, `certutil -d sql:$HOME/.pki/nssdb -A -t C,, -n "red-https local" -i out/cert/ca.pem`; that changes the user's system, so ask first.

## Content security policy

By default a page can't use inline scripts or styles, `data:` images, WebAssembly, other sites or a WebSocket on another port. Move inline code to files first. If the page still needs more, start from this, which keeps the protections that `default-src` doesn't cover, and add only what the browser console says is blocked:

```bash
out/red-https --root public --cert out/cert/cert.pem --key out/cert/key.pem --csp "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' wss://localhost:9443; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
```

`script-src` there allows WebAssembly, and `connect-src` a WebSocket server. For `data:` images add `img-src 'self' data:`. The WebSocket address must be `wss://`, and its certificate must be trusted too. red-https doesn't serve WebSockets itself. The other headers can't be changed: there is no `Cross-Origin-Embedder-Policy`, so `crossOriginIsolated` is false and WebAssembly threads don't work.

## As a Blood library

Three files of a project `app`. To update, change `rev`: a full commit hash of `main` (a short one is refused, and there are no tags). First `workspace.blood`, the only place for grants:

```blood
Workspace {
    members: ["app"]
    grants: [
        Grant { via: ["red_https", "http"], source: .Blood, caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
        Grant { via: ["red_https", "http", "schedule"], source: .Blood, caps: [.Clock] }
        Grant { via: ["red_https", "http", "tls.io"], source: .Blood, caps: [.Fs, .Net] }
    ]
}
```

`app/package.blood`:

```blood
Package {
    name: "app"
    entry: "app.main"
    caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler, .Stdio]
    deps: [
        Dep {
            name: "red_https"
            source: .Git { url: "https://github.com/DenilsonLab/red-https.git", rev: "2f90bcb140fe53829f6d0a25c7e9663b8a878e8a", path: "red_https" }
            caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler]
        }
        Dep { name: "tls", source: .Blood, caps: [.Fs] }
        Dep { name: "tls.awslc", source: .Blood, caps: [.Fs, .Random], allow_ffi: true }
    ]
}
```

`app/main.blood` (only `main` can provide `tls.awslc.Sys`):

```blood
namespace app

priv struct Stop { why: str }

fn main() -> u8 needs { std.sys.Clock, std.sys.Fs, std.sys.Net, std.sys.Poll, std.sys.Random, std.sys.Signals, std.sys.Stdio } {
    try {
        let site = red_https.Site.load("public") catch { u => fail Stop { why: u.why() } }
        // A file made by the program, next to those of the folder.
        site.add("/version.json", std.bytes.of_str("{\"version\": 1}")) catch { u => fail Stop { why: u.why() } }
        let cert = std.sys.Fs.read("cert/cert.pem") catch { _ => fail Stop { why: "can't read cert/cert.pem" } }
        let key = std.sys.Fs.read("cert/key.pem") catch { _ => fail Stop { why: "can't read cert/key.pem" } }
        provide { tls.awslc.Sys, tls.awslc.Live, std.tasks.PoolTasks } {
            red_https.serve(site, red_https.Config { cert: move cert, key: move key, threads: 4 }) catch { _ => fail Stop { why: "can't serve: check the port, the certificate and the key" } }
        }
        0
    } catch {
        Stop { why } => { std.sys.Stdio.eprintln("app: $why"); 1 },
    }
}
```

```bash
(cd app && blood pkg lock)   # inside the member folder; commit package.lock
blood check
blood build app.main --release -o app.bin
```

`Site.load` and `Site.new` also take `csp` and `strict` (HSTS). `Config` also has `port` (8443), `public`, `threads` (1 here, not one per core) and `connections` (4096). `serve` fails with `Failed.Port`, `Failed.Certificate` or `Failed.Network`, and blocks until SIGTERM or SIGINT, which it handles itself, and finishes the answers on their way.

## Check that it works

The line `red-https: N files…` comes before the port opens, so it doesn't prove that the server is ready. Ask for a page:

```bash
curl -sSI --retry 5 --retry-connrefused --cacert out/cert/ca.pem https://localhost:8443/
```

Expect `200` and the `Content-Security-Policy` header. Then open the page in a browser and read its console: curl doesn't see what the policy blocks.

## Errors

| Message or symptom | Cause |
|---|---|
| `can't listen on port N: is it in use?` | Another process has it, or ports under 1024 need privileges |
| `the certificate or the key isn't valid, or they don't go together` | Files of two different runs, or not PEM |
| `PATH holds a private key` | A file in `--root` contains `PRIVATE KEY-----`, even as an example in a text |
| `PATH is larger than 16 MiB`, `the folder has no files to serve` | It refuses to start. Hidden files and links don't count as files |
| `dev-cert.sh: openssl failed` | The reason is in the lines above it. It needs OpenSSL 3 |
| `could not start clang`, `failed to download native archive` | The build needs `clang`, and `curl` with network |
| curl `Empty reply from server`, `alert protocol version` | `http://` instead of `https://`; a client without TLS 1.3 |
| 404 for a file that exists | Added after the start, hidden (`.well-known` too), a link, or different capitals |
| A file downloads instead of opening | Its extension isn't in `kind_of`, in `red_https/site.blood`: it goes as `application/octet-stream` |
| `needs blood pkg lock`, `exceeds package 'app' own caps ceiling` | Lock again inside the member folder; the `caps` of `app` must include all those of the `Dep` |
| `needs std.os.Libc` at `red_https.main` | A `rev` from before the program had its own package. Use the one above, or `blood check app/` |

## Limits

- Only `GET` and `HEAD`, HTTP/1.1 and IPv4. No byte ranges, so video can't seek. No redirect from `http://`.
- No fallback to `index.html`: an unknown path is a 404, with `/404.html` if the site has one. So routes of a single-page app need `#`, or a file each.
- No uploads, no API, no folder listings. 16 MiB per file, 32 folders deep, 4,096 connections. Nothing limits the connections of one visitor: that goes in the proxy or the firewall, and the guide has both.
- A `GET` of more than 64 KiB, after compressing, goes in pieces: `Transfer-Encoding: chunked`, no `Content-Length`, and the connection closes at the end. `HEAD` does say the length. A browser doesn't show how much of a download is left.
- Blood and its TLS layer aren't audited. For a public site put a proxy in front: see [the guide](https://github.com/DenilsonLab/red-https/blob/main/docs/GUIDE.md#5-put-it-on-the-internet).
