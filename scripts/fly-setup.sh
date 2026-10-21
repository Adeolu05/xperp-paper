#!/usr/bin/env bash
# One-time Fly setup: the three apps (web, bot, Redis), their disks and their secrets.
# Secrets come from vault and the local .env and go straight to Fly; nothing is printed.
# Run once from anywhere in the repo after `fly auth login`. Deploy commands are in each fly.toml.
set -euo pipefail
cd "$(dirname "$0")/.."
ORG=${FLY_ORG:-personal}
REGION=iad

env_get() { grep -E "^$1=" .env | head -1 | cut -d= -f2-; }

for app in xperp xperp-bot xperp-redis; do fly apps create "$app" --org "$ORG"; done
fly volumes create redis_data --app xperp-redis --region "$REGION" --size 1 --yes
fly volumes create bot_state --app xperp-bot --region "$REGION" --size 1 --yes

REDIS_PASSWORD=$(openssl rand -hex 24)
BOT_SECRET=$(env_get BOT_SECRET)
fly secrets set --stage --app xperp-redis REDIS_PASSWORD="$REDIS_PASSWORD"
fly secrets set --stage --app xperp \
  REDIS_URL="redis://default:$REDIS_PASSWORD@xperp-redis.internal:6379" \
  POSITION_SECRET="$(openssl rand -hex 32)" \
  BOT_SECRET="$BOT_SECRET" \
  PRIVY_APP_SECRET="$(vault get PRIVY_APP_SECRET)" \
  SOLANA_RPC_URL="$(vault get SOLANA_RPC_URL)"
fly secrets set --stage --app xperp-bot \
  BOT_SECRET="$BOT_SECRET" \
  OPENROUTER_API_KEY="$(vault get OPENROUTER_API_KEY)" \
  X_API_KEY="$(env_get X_API_KEY)" \
  X_API_SECRET="$(env_get X_API_SECRET)" \
  X_ACCESS_TOKEN="$(env_get X_ACCESS_TOKEN)" \
  X_ACCESS_SECRET="$(env_get X_ACCESS_SECRET)"
echo "Fly apps, disks and secrets are set."
