#!/bin/sh
# Builds the server and checks it with real connections. Needs Node and OpenSSL.
set -e
cd "$(dirname "$0")/.."
mkdir -p out
blood build red_https.main --release -o out/red-https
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
head -c 9000000 /dev/urandom > "$tmp/site/big.bin"
i=0; while [ $i -lt 400 ]; do echo "export const n$i = $i;"; i=$((i + 1)); done > "$tmp/site/app.js"
scripts/dev-cert.sh "$tmp/cert" > /dev/null
out/red-https --root "$tmp/site" --cert "$tmp/cert/cert.pem" --key "$tmp/cert/key.pem" --port 8499 &
pid=$!
sleep 0.5
node tests/net.mjs 8499 "$tmp/site" "$tmp/cert/ca.pem" "$pid"
wait "$pid"
echo "it stopped cleanly"
