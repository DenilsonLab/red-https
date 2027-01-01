# Guide to red-https

**English** · [Español](GUIDE.es.md)

From an empty folder to a site on the internet. The commands were run on Linux.

1. [Serve your own site](#1-serve-your-own-site)
2. [Trust the local certificate](#2-trust-the-local-certificate)
3. [Allow what your page needs](#3-allow-what-your-page-needs)
4. [Use it from your own program](#4-use-it-from-your-own-program)
5. [Put it on the internet](#5-put-it-on-the-internet)

## 1. Serve your own site

You need Blood 0.0.29, `clang`, `curl` and OpenSSL 3. If you don't have Blood, this installs it in your home folder on Linux x86-64, after checking the download:

```bash
mkdir -p ~/.local/blood ~/.local/bin && cd "$(mktemp -d)"
curl -fsSLO https://github.com/anomalyco/blood/releases/download/v0.0.29/blood-0.0.29-linux-x86_64.tar.gz
curl -fsSLO https://github.com/anomalyco/blood/releases/download/v0.0.29/SHA256SUMS.txt
sha256sum -c --ignore-missing SHA256SUMS.txt && tar xzf blood-0.0.29-linux-x86_64.tar.gz -C ~/.local/blood
ln -sf ~/.local/blood/blood ~/.local/bin/blood
```

If `blood --version` isn't found, add `~/.local/bin` to your `PATH`.

Now build the server. The first time it downloads AWS-LC, the library for the encryption:

```bash
git clone https://github.com/DenilsonLab/red-https.git
cd red-https
blood build red_https_cli.main --release -o out/red-https
```

Make a certificate for this computer, and start with the example page:

```bash
scripts/dev-cert.sh out/cert
out/red-https --root public --cert out/cert/cert.pem --key out/cert/key.pem
```

Open <https://localhost:8443>. The browser warns about the certificate, which is the next step. Stop the server with Ctrl+C.

To serve your site, change `--root` to its folder. Keep these in mind:

- The files are read at the start. After a change, restart.
- `/` is `index.html`, and `/docs/` is `docs/index.html`. If there is a `404.html`, it is the page for what doesn't exist.
- Hidden files and links aren't served.
- Keep the certificate out of that folder. The server refuses to start if it finds a private key in it.

## 2. Trust the local certificate

`dev-cert.sh` makes a small authority, signs your certificate with it, and throws its key away. If your system trusts `out/cert/ca.pem`, the warning goes away.

| Where | How |
|---|---|
| Debian, Ubuntu | `sudo cp out/cert/ca.pem /usr/local/share/ca-certificates/red-https-local.crt && sudo update-ca-certificates` |
| Chrome, Chromium on Linux | `certutil -d sql:$HOME/.pki/nssdb -A -t C,, -n "red-https local" -i out/cert/ca.pem` (package `libnss3-tools`) |
| macOS | `security add-trusted-cert -r trustRoot -k ~/Library/Keychains/login.keychain-db out/cert/ca.pem` |
| Windows | `certutil -addstore -user Root out\cert\ca.pem` |
| Firefox | Settings, Certificates, View Certificates, Authorities, Import |

Only the first two were tried for this guide. On Linux, Chrome doesn't look at the list of the system, and that is why it has its own row.

The certificate lasts 90 days. When you run `dev-cert.sh` again it makes another authority: remove the old one and trust the new one.

To check it without a browser:

```bash
curl -sSI --cacert out/cert/ca.pem https://localhost:8443/
```

## 3. Allow what your page needs

By default a page can only load files of its own site. Inline scripts and styles, `data:` images, WebAssembly and other servers are blocked. This is the content security policy, and it limits the harm if someone manages to put code in your page.

If something doesn't work, open the console of the browser. It names what was blocked and the rule that did it. First see if you can avoid the exception: move inline code to a `.js` or `.css` file, and copy fonts and libraries to your folder.

For the rest, `--csp` takes a whole new policy. This one is the original plus WebAssembly and a WebSocket server:

```bash
out/red-https --root public --cert out/cert/cert.pem --key out/cert/key.pem --csp "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' wss://localhost:9443; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
```

| To allow | Write |
|---|---|
| WebAssembly | `script-src 'self' 'wasm-unsafe-eval'` |
| A WebSocket server or another API | `connect-src 'self' wss://example.com:9443 https://api.example.com` |
| Images inside the page | `img-src 'self' data:` |
| Inline styles | `style-src 'self' 'unsafe-inline'` |

Keep the last four rules of the example. Not all of them follow `default-src`, so without them you lose protections, such as the one that stops other sites from framing yours.

red-https only serves files. The WebSocket server is another program, and it also needs a certificate that the browser trusts.

## 4. Use it from your own program

red-https is also a Blood library: your program can add files that it makes itself. You need access to the repository, and a workspace like this:

```text
workspace.blood
app/package.blood
app/main.blood
public/index.html
cert/cert.pem, cert/key.pem
```

`workspace.blood` gives permissions to the libraries that red-https uses:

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

`app/package.blood` asks for an exact commit of `main`, with its full hash:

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

`app/main.blood` serves the folder and one more file:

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
            red_https.serve(site, red_https.Config { cert: move cert, key: move key, threads: 4 }) catch {
                red_https.Failed.Port => fail Stop { why: "the port is in use" },
                red_https.Failed.Certificate => fail Stop { why: "the certificate and the key don't go together" },
                red_https.Failed.Network => fail Stop { why: "the network failed" },
            }
        }
        0
    } catch {
        Stop { why } => { std.sys.Stdio.eprintln("app: $why"); 1 },
    }
}
```

Lock the dependencies from the folder of the package, and build from the root:

```bash
(cd app && blood pkg lock)
blood check
blood build app.main --release -o app.bin
./app.bin
```

Keep `package.lock` in git. `serve` doesn't return until the process gets Ctrl+C or SIGTERM.

## 5. Put it on the internet

Put [Caddy](https://caddyserver.com) in front. It gets and renews the real certificate, redirects from `http://`, and adds HTTP/2, HTTP/3 and IPv6. red-https stays behind, reachable only from the same machine, so **don't use `--public`**.

You need a domain that points to the machine, ports 80 and 443 open, and Caddy 2.10 or later.

Start red-https as in the first step, with your site. Then give Caddy a copy of `ca.pem` that it can read, because `dev-cert.sh` makes its files readable only by you:

```bash
sudo install -m 644 out/cert/ca.pem /etc/caddy/red-https-ca.pem
```

`/etc/caddy/Caddyfile`, with your domain:

```caddyfile
example.com {
	header Strict-Transport-Security "max-age=31536000"
	reverse_proxy https://localhost:8443 {
		transport http {
			tls_trust_pool file /etc/caddy/red-https-ca.pem
		}
	}
}
```

The `header` line tells browsers to always use HTTPS with your domain, for a year. Leave it out until everything works.

```bash
caddy validate --config /etc/caddy/Caddyfile
sudo caddy reload --force --config /etc/caddy/Caddyfile
curl -sSI https://example.com/
```

Three things to look after:

- **Restarts.** Run red-https as a service of your system, so that it starts again with the machine. To publish changes, restart it. Meanwhile Caddy answers `502` for a moment.
- **The local certificate lasts 90 days**, also here, between Caddy and red-https. Before that, run `dev-cert.sh`, restart red-https, copy `ca.pem` again and reload Caddy with `--force`. Without `--force` Caddy sees the same configuration, keeps the old authority and answers `502`.
- **One computer can take every connection**, of Caddy or of red-https, and say nothing. On Linux, the firewall can give each address at most 64. Save this as `limits.nft`, and load it with `sudo nft -f limits.nft`, also after each restart of the machine:

```text
table inet web
delete table inet web
table inet web {
    set visitors { type ipv4_addr; size 65535; flags dynamic; }
    chain arrivals {
        type filter hook input priority filter; policy accept;
        tcp dport { 80, 443 } ct state new add @visitors { ip saddr ct count over 64 } reject with tcp reset
    }
}
```

For nginx in place of Caddy, and services of systemd that start again by themselves, [red-frog](https://github.com/DenilsonLab/red-frog/tree/main/deploy) has files that were tried with red-https.

If a page of yours uses a WebSocket, its address in `--csp` must be the public one, such as `wss://example.com:9443`.
