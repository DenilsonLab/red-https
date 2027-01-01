# red-https

**English** · [Español](README.es.md)

A server of static files over HTTPS, written in [Blood](https://blood-lang.org). Give it a folder and a certificate, and it serves the HTML, CSS, JavaScript, images and WebAssembly in it.

## Try it

You need Blood 0.0.29, `clang` and `curl`. OpenSSL is only for the local certificate.

```bash
blood build red_https_cli.main --release -o out/red-https
scripts/dev-cert.sh out/cert
out/red-https --root public --cert out/cert/cert.pem --key out/cert/key.pem
```

Open <https://localhost:8443>. The browser warns about the certificate until you trust `out/cert/ca.pem` in your system.

| Option | What it does |
|---|---|
| `--root FOLDER` | The folder to serve. Restart to pick up changes |
| `--cert FILE`, `--key FILE` | Certificate chain and private key, in PEM |
| `--port PORT` | 8443 if you don't say otherwise |
| `--csp POLICY` | Another content security policy |
| `--threads N` | One per core if you don't say otherwise |
| `--public` | Listen to other computers, and tell browsers to always use HTTPS with this host |

The [guide](docs/GUIDE.md) goes step by step: your own site, the certificate, what your page needs, and putting it on the internet. For AI agents there is a [skill](skills/red-https/SKILL.md), and [AGENTS.md](AGENTS.md) to change this repository.

## What it does

- **Fast.** The files are read once, and text is compressed once. Browsers that already have a file get a `304`.
- **Only what you put there.** It serves the files it loaded at the start, so no path in a request touches the disk. It skips hidden files and links, and it refuses to start if the folder holds a private key.
- **TLS 1.3 only**, with AWS-LC. Only `GET` and `HEAD`.
- **Strict by default.** Pages can only load what their own site serves, with nothing inline. To allow WebAssembly and a WebSocket server, for example: `--csp "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' wss://example.com:9443; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"`. It replaces the whole policy, so keep the last four rules: the [guide](docs/GUIDE.md#3-allow-what-your-page-needs) explains it.
- **Limits.** 16 MiB per file, 16 KiB of request headers, 15 seconds to send a request and 4,096 connections. A file over 64 KiB goes in pieces, so a slow download doesn't hold a copy of it.

## Speed

On 4 cores, with 64 connections and the load generator on the same machine. nginx 1.24 with the same files, TLS 1.3 and already compressed files:

| | red-https | nginx |
|---|---|---|
| A script of 11 KB, 4 KB compressed, requests per second | 128,000 | 147,000 |
| A file of 1 MB, requests per second | 1,650 | 3,900 |
| New connections per second | 3,400 | 3,000 |

A file over 64 KiB closes its connection at the end, so the next one starts with a new one: that is the difference with the file of 1 MB. New connections are measured without session resumption, which nginx has and red-https doesn't.

## What it doesn't do

HTTP/2, IPv6, byte ranges (video needs them), and redirects from `http://`. It doesn't limit the connections of each visitor either: the [guide](docs/GUIDE.md#5-put-it-on-the-internet) says how to.

AWS-LC is audited, but Blood and its TLS layer are young and aren't. Blood itself advises putting Caddy or nginx in front for a public site.

## Use it from your own program

```blood
let site = red_https.Site.load("public")?
red_https.serve(site, red_https.Config { cert: move cert, key: move key, threads: 4 })?
```

[`main.blood`](red_https_cli/main.blood) is a complete example, and the [guide](docs/GUIDE.md#4-use-it-from-your-own-program) has what another project needs to use it.

## Tests

```bash
blood test red_https/
```

```bash
tests/net.sh
```

The second one makes real connections: whole and compressed files, broken requests, noise, slow clients and the memory they take, 500 at once, and a stop during a download. It needs Node.

## License

[MIT](LICENSE).
