#!/bin/sh
# Makes cert.pem and key.pem for localhost, signed by a small authority of their own, ca.pem.
# The key of the authority is thrown away, so nobody can sign anything else with it.
# To avoid the warning of the browser, trust ca.pem in your system. Not for a public server.
set -e
umask 077
dir="${1:-.}"
mkdir -p "$dir"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
# openssl also writes its progress there, so it is only shown when it fails.
run() {
  openssl "$@" 2> "$tmp/log" || { cat "$tmp/log" >&2; echo "dev-cert.sh: openssl failed. It needs OpenSSL 3" >&2; exit 1; }
}
run req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -days 90 -subj "/CN=red-https local" \
  -addext "basicConstraints=critical,CA:TRUE,pathlen:0" -addext "keyUsage=critical,keyCertSign" \
  -keyout "$tmp/ca.key" -out "$dir/ca.pem"
run req -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -subj "/CN=localhost" -keyout "$dir/key.pem" -out "$tmp/csr"
printf 'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\nsubjectAltName=DNS:localhost,IP:127.0.0.1\n' > "$tmp/ext"
run x509 -req -in "$tmp/csr" -CA "$dir/ca.pem" -CAkey "$tmp/ca.key" -days 90 -extfile "$tmp/ext" -out "$dir/cert.pem"
echo "$dir: cert.pem, key.pem, ca.pem"
