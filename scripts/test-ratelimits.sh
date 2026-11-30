#!/usr/bin/env bash
# Author:      0xWulf
# Description: Rate-limit tests for Stocky (security audit AUTHN-001): the
#              1791072012_rate_limits migration enables PocketBase's request
#              limits, so password sign-in from one address must start
#              answering 429 after 10 attempts, the password-reset request
#              endpoint after 5, and superuser-authenticated traffic must
#              stay exempt. Run via scripts/test-api.sh (throwaway instance).
# Modified:    2026-11-30
set -euo pipefail

B=${PB_URL:-http://127.0.0.1:8091}
# these tests hammer auth endpoints: never point them at a real instance
case "$B" in
  http://127.0.0.1:* | http://localhost:*) ;;
  *) echo "refusing to run against $B (loopback only)" >&2; exit 2 ;;
esac
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
pass=0
fail=0

req() {
  local m=$1 p=$2 tok=$3 body=${4:-}
  local out
  out=$(mktemp "$TMP/body.XXXXXX")
  local args=(-s -o "$out" -w '%{http_code}' -X "$m" "$B$p")
  [ -n "$tok" ] && args+=(-H "Authorization: $tok")
  [ -n "$body" ] && args+=(-H 'Content-Type: application/json' -d "$body")
  local code
  code=$(curl "${args[@]}")
  echo "$code $(cat "$out")"
  rm -f "$out"
}
code() { cut -d' ' -f1 <<<"$1"; }
json() { cut -d' ' -f2- <<<"$1"; }
check() {
  local name=$1 want=$2 res=$3 c
  c=$(code "$res")
  if [[ $c =~ ^($want)$ ]]; then
    pass=$((pass + 1)); printf 'PASS  %-62s %s\n' "$name" "$c"
  else
    fail=$((fail + 1)); printf 'FAIL  %-62s %s (want %s) %s\n' "$name" "$c" "$want" "$(json "$res" | head -c 300)"
  fi
}

# --- sign-in rate limit (*:auth, 10 per minute per address) -------------------
check 'bad login answers 400 (throttle not yet armed)' 400 \
  "$(req POST /api/collections/users/auth-with-password '' '{"identity":"nobody@test.local","password":"wrong-pass"}')"
for i in $(seq 1 10); do
  req POST /api/collections/users/auth-with-password '' '{"identity":"nobody@test.local","password":"wrong-pass"}' >/dev/null
done
check '11th bad login is throttled (429)' 429 \
  "$(req POST /api/collections/users/auth-with-password '' '{"identity":"nobody@test.local","password":"wrong-pass"}')"

# --- password-reset request limit (*:requestPasswordReset, 5 per minute) -----
for i in $(seq 1 5); do
  req POST /api/collections/users/request-password-reset '' '{"email":"nobody@test.local"}' >/dev/null
done
check '6th password-reset request is throttled (429)' 429 \
  "$(req POST /api/collections/users/request-password-reset '' '{"email":"nobody@test.local"}')"

# --- superuser traffic: authed requests exempt, sign-in throttled ------------
SU=$(req POST /api/collections/_superusers/auth-with-password '' '{"identity":"su@test.local","password":"SuperPass123"}')
check 'superuser sign-in 200 (own bucket)' 200 "$SU"
TOKEN=$(json "$SU" | jq -r .token)
for i in $(seq 1 15); do
  req GET /api/collections/users/records "Authorization: $TOKEN" >/dev/null
done
check '15 authed superuser requests stay 200 (skipRateLimit)' 200 \
  "$(req GET /api/collections/users/records "Authorization: $TOKEN")"
for i in $(seq 1 9); do
  req POST /api/collections/_superusers/auth-with-password '' '{"identity":"su@test.local","password":"SuperPass123"}' >/dev/null
done
check 'superuser sign-in itself throttled after 10 attempts (429)' 429 \
  "$(req POST /api/collections/_superusers/auth-with-password '' '{"identity":"su@test.local","password":"SuperPass123"}')"

echo "rate-limit tests: passed: $pass  failed: $fail"
[ "$fail" -eq 0 ]
