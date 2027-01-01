#!/bin/sh
# Builds the server and checks it with real connections. Needs Node and OpenSSL.
set -e
cd "$(dirname "$0")/.."
mkdir -p out
blood build red_https_cli.main --release -o out/red-https
tmp="$(mktemp -d)"
trap 'kill "$pid" 2>/dev/null || true; rm -rf "$tmp"' EXIT
mkdir -p "$tmp/site/.git"
cp public/index.html "$tmp/site/"
echo SECRET > "$tmp/secret.txt"
echo SECRET > "$tmp/site/.env"
echo SECRET > "$tmp/site/.git/config"
ln -s ../secret.txt "$tmp/site/link.txt"
ln -s /etc "$tmp/site/linked"
echo hello > "$tmp/site/café.txt"
head -c 9000 /dev/urandom > "$tmp/site/pic.png"
head -c 65536 /dev/urandom > "$tmp/site/edge.png"
head -c 65537 /dev/urandom > "$tmp/site/over.png"
head -c 9000000 /dev/urandom > "$tmp/site/big.bin"
i=0; while [ $i -lt 400 ]; do echo "export const n$i = $i;"; i=$((i + 1)); done > "$tmp/site/app.js"
scripts/dev-cert.sh "$tmp/cert" > /dev/null
mkdir "$tmp/bin"
printf '#!/bin/sh\necho "a broken openssl" >&2\nexit 1\n' > "$tmp/bin/openssl"
chmod +x "$tmp/bin/openssl"
if why="$(PATH="$tmp/bin:$PATH" scripts/dev-cert.sh "$tmp/none" 2>&1)"; then echo "FAIL dev-cert.sh hides that openssl failed"; exit 1; fi
case "$why" in *"a broken openssl"*) echo "pass dev-cert.sh says why it fails" ;; *) echo "FAIL dev-cert.sh doesn't say why it fails"; exit 1 ;; esac
out/red-https --root "$tmp/site" --cert "$tmp/cert/cert.pem" --key "$tmp/cert/key.pem" --port 8499 &
pid=$!
sleep 0.5
node tests/net.mjs 8499 "$tmp/site" "$tmp/cert/ca.pem" "$pid"
wait "$pid"
echo "it stopped cleanly"
