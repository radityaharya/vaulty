#!/usr/bin/env bash
# (https is required: Vaultwarden derives the WebAuthn "appid" from DOMAIN and Chrome rejects a non-https appid.)
# Recreates the throwaway "vw-tf" Vaultwarden (port 8081) with a fresh account, a test CA for the mock Yubico server,
# and the SMTP sink address. Run from anywhere. Needs docker and openssl.
set -euo pipefail
cd "$(dirname "$0")/.."
BASE=${VAULTY_TMP:-/tmp/vaulty}
TLS=$BASE/tls
DATA=$BASE/vw-tf-data
mkdir -p "$TLS"
if [ ! -f "$TLS/ca.pem" ]; then
  cd "$TLS"
  openssl req -x509 -newkey rsa:2048 -nodes -keyout ca-key.pem -out ca.pem -days 7 -subj "/CN=Vaulty Test CA" \
    -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,cRLSign" 2>/dev/null
  openssl req -newkey rsa:2048 -nodes -keyout key.pem -out leaf.csr -subj "/CN=localhost" 2>/dev/null
  printf "subjectAltName=DNS:localhost,IP:127.0.0.1\nbasicConstraints=CA:FALSE\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n" > ext.cnf
  openssl x509 -req -in leaf.csr -CA ca.pem -CAkey ca-key.pem -CAcreateserial -out cert.pem -days 7 -extfile ext.cnf 2>/dev/null
  cd - >/dev/null
fi
docker rm -f vw-tf >/dev/null 2>&1 || true
rm -rf "$DATA" && mkdir -p "$DATA"
docker run -d --name vw-tf --network host -v "$DATA":/data -v "$TLS/ca.pem":/tls/ca.pem:ro -e SSL_CERT_FILE=/tls/ca.pem \
  -e ROCKET_PORT=8081 -e DOMAIN=https://localhost:8081 -v "$TLS/cert.pem":/tls/cert.pem:ro -v "$TLS/key.pem":/tls/key.pem:ro -e ROCKET_TLS='{certs="/tls/cert.pem",key="/tls/key.pem"}' -e SIGNUPS_ALLOWED=true \
  -e LOGIN_RATELIMIT_SECONDS=1 -e LOGIN_RATELIMIT_MAX_BURST=1000 -e UNAUTHENTICATED_RATELIMIT_SECONDS=1 -e UNAUTHENTICATED_RATELIMIT_MAX_BURST=1000 \
  -e YUBICO_CLIENT_ID=12345 -e YUBICO_SECRET_KEY=c2VjcmV0c2VjcmV0c2VjcmV0c2U= -e YUBICO_SERVER=https://localhost:9300/wsapi/2.0/verify \
  -e SMTP_HOST=localhost -e SMTP_PORT=2525 -e SMTP_SECURITY=off -e SMTP_FROM=vw@vaulty.local -e REQUIRE_DEVICE_EMAIL=false \
  vaultwarden/server:1.38.0 >/dev/null
for _ in $(seq 1 30); do curl -skf https://localhost:8081/alive >/dev/null 2>&1 && break; sleep 1; done
bun scripts/seed-2fa.ts | head -1
