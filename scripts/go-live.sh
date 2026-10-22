#!/usr/bin/env bash
# Puts the web app on the Privy app and Solana RPC in vault, with a fresh BOT_SECRET on both Fly apps.
# Checks first and stops before touching Fly if the Privy app blocks login or the RPC is over quota.
# Secrets come from vault (and .env for the X keys) and go straight to Fly; nothing is printed.
#   scripts/go-live.sh --check     only the checks
#   scripts/go-live.sh             checks, secrets, deploy web, restart the bot, then watch the live site
#   scripts/go-live.sh --x-keys    the same, and the bot also gets X_API_KEY/SECRET, X_ACCESS_TOKEN/SECRET from .env
set -euo pipefail
cd "$(dirname "$0")/.."
SITE=https://xperp.app
MODE=${1:-}

env_get() { grep -E "^$1=" .env | head -1 | cut -d= -f2-; }
fail() { echo "✗ $1" >&2; exit 1; }
ok() { echo "✓ $1"; }

for k in PRIVY_APP_ID PRIVY_APP_SECRET SOLANA_RPC_URL; do [ -n "$(vault get "$k" 2>/dev/null)" ] || fail "vault has no $k"; done
APP_ID=$(vault get PRIVY_APP_ID)
CLIENT="react-auth:$(grep -m1 '"version"' node_modules/@privy-io/react-auth/package.json | cut -d'"' -f4)"

privy() { curl -s -X POST "https://auth.privy.io/api/v1/$1" -H "privy-app-id: $APP_ID" -H "privy-client: $CLIENT" -H "Origin: $SITE" -H "content-type: application/json" -d "$2"; }
r=$(privy siws/init '{"address":"11111111111111111111111111111111"}')
case "$r" in *disallowed_login_method*|*invalid_origin*|*invalid_app*) fail "Privy app $APP_ID blocks Solana wallet login from $SITE: $(echo "$r" | cut -c1-120)";; esac
ok "Privy $APP_ID: Solana wallet login allowed"
r=$(privy oauth/init '{"provider":"twitter","redirect_to":"'"$SITE"'/","code_challenge":"x","state_code":"y"}')
case "$r" in *disallowed_login_method*|*invalid_origin*|*invalid_app*) fail "Privy app $APP_ID blocks X login from $SITE: $(echo "$r" | cut -c1-120)";; esac
ok "Privy $APP_ID: X login allowed"
code=$(printf 'authorization: Basic %s\n' "$(printf '%s:%s' "$APP_ID" "$(vault get PRIVY_APP_SECRET)" | base64 | tr -d '\n')" |
  curl -s -o /dev/null -w '%{http_code}' -H @- -H "privy-app-id: $APP_ID" "https://api.privy.io/v1/users?limit=1")
[ "$code" = 200 ] || fail "vault PRIVY_APP_SECRET doesn't belong to Privy app $APP_ID (HTTP $code)"
ok "vault PRIVY_APP_SECRET matches $APP_ID"

code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$(vault get SOLANA_RPC_URL)" -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"getBalance","params":["11111111111111111111111111111111"]}')
[ "$code" = 200 ] || fail "vault SOLANA_RPC_URL answers HTTP $code (429 = rate limit or monthly cap)"
ok "vault SOLANA_RPC_URL answers"

if [ "$MODE" = --x-keys ]; then
  for k in X_API_KEY X_API_SECRET X_ACCESS_TOKEN X_ACCESS_SECRET; do [ -n "$(env_get "$k")" ] || fail ".env has no $k"; done
  ok ".env has the four X keys"
fi
[ "$MODE" = --check ] && exit 0

BOT_SECRET=$(openssl rand -hex 24)
fly secrets set --stage --app xperp \
  PRIVY_APP_SECRET="$(vault get PRIVY_APP_SECRET)" \
  SOLANA_RPC_URL="$(vault get SOLANA_RPC_URL)" \
  BOT_SECRET="$BOT_SECRET"
fly deploy --ha=false --yes --build-arg NEXT_PUBLIC_PRIVY_APP_ID="$APP_ID"
if [ "$MODE" = --x-keys ]; then
  fly secrets set --app xperp-bot BOT_SECRET="$BOT_SECRET" \
    X_API_KEY="$(env_get X_API_KEY)" X_API_SECRET="$(env_get X_API_SECRET)" \
    X_ACCESS_TOKEN="$(env_get X_ACCESS_TOKEN)" X_ACCESS_SECRET="$(env_get X_ACCESS_SECRET)"
else
  fly secrets set --app xperp-bot BOT_SECRET="$BOT_SECRET"
fi
unset BOT_SECRET

for _ in $(seq 1 30); do
  h=$(curl -s "$SITE/api/price-health" || true)
  if echo "$h" | grep -q '"live":true' && echo "$h" | grep -q '"health":{"ok":true'; then ok "$SITE: prices live, server RPC answers"; exit 0; fi
  sleep 3
done
fail "$SITE/api/price-health didn't show live prices and a working RPC within 90 s"
