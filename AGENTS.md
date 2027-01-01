# Working on red-https

To use the server in another project, read [skills/red-https/SKILL.md](skills/red-https/SKILL.md). This file is for changing it.

## Folders

| Path | What is there |
|---|---|
| `red_https/site.blood` | The files in memory and the answer to each request |
| `red_https/server.blood` | Threads, TLS, limits and stopping |
| `red_https_cli/main.blood` | The command line, in a package of its own |
| `red_https/site_tests.blood` | Tests without network |
| `tests/net.sh`, `tests/net.mjs` | Tests with real connections |
| `scripts/dev-cert.sh` | Local certificate |
| `public/` | Example page |
| `docs/`, `skills/` | Guide and skill, in both languages |

`docs/superpowers/` is the plan of a game that uses this server. What the server does today is in the code and the guide, not there.

## Checks

Blood 0.0.29, `clang`, Node and OpenSSL 3. Both must pass before a commit:

```bash
blood test red_https/   # 11 tests
tests/net.sh            # builds, then 15 checks; uses port 8499
```

To learn Blood: `blood guide`, `blood map --sig 'http.*'`, `blood show http.Config`.

## Rules

- Code, comments, tests, commits and everything on screen are in English. Spanish is only for the `.es.md` documents.
- A change to an option, a limit, a message or a default also changes `README.md`, `docs/GUIDE.md`, `skills/red-https/SKILL.md` and their `.es.md`.
- Short and plain, in code and in documents. A comment says why, not what.
- No path in a request may touch the disk. A new way in needs a test that tries to get out of the folder.
- Every wait on a connection has an end, and every size has a limit.
- The strict policy is the default. Exceptions are options.
- Never commit certificates or keys. `out/` and `*.pem` are ignored.
- The speed figures in the README were measured. Measure again or leave them.
- Grants go only in the root `workspace.blood`. After changing `deps`, run `blood pkg lock` inside the folder of that package, and commit `package.lock`.
- Only `main` can provide `tls.awslc.Sys`. The library asks for `tls.Tls` and leaves the choice to its caller. So `red_https` has no `main`: Blood refuses one that provides the TLS in a fetched package, and a plain `blood check` would fail in the projects that use it.
- `Site`, `Config`, `Failed`, `Unfit`, `OfSite` and `serve` are used by other projects, which ask for a full commit hash of `main`.
