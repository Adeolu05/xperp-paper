# Running @xPerpBot 24/7

The bot is one long-running Node process. It keeps no important state: positions live in the
web app, and `state.json` only remembers the last mention it saw. Any small container host works.

## Railway (recommended, ~$5/month)

1. railway.app → New Project → Deploy from GitHub repo → `Adeolu05/xperp-paper`.
2. Leave **Root Directory** empty (the repo root): the image needs `lib/` for the AI reader.
3. Variables → `RAILWAY_DOCKERFILE_PATH=bot/Dockerfile`, every line from `bot/.env` (X_API_KEY,
   X_API_SECRET, X_ACCESS_TOKEN, X_ACCESS_SECRET, XPERP_BASE_URL, BOT_SECRET, POLL_SECONDS,
   OUTCOME_CHECK_SECONDS), `OPENROUTER_API_KEY` for the AI reader, and `DRY_RUN=1` for the first deploy.
4. Optional but recommended: Volumes → add a volume mounted at `/data`, then add the variable
   `STATE_DIR=/data`. Without it a redeploy forgets the last-seen mention; the bot then skips the
   backlog and starts from the newest mention, so nothing old gets replied to twice.
5. Deploy. Logs should show `running as @xPerpBot → https://xperp-paper.vercel.app (DRY RUN)` and
   `AI reader on (...)`. From the CLI instead: `railway up --service bot` from the repo root.
6. Tweet a test call at the bot, watch `WOULD POST` appear in the logs, then set `DRY_RUN=0`
   and redeploy. No public port is needed; ignore any "no domain" notice.

## Render

Blueprint: New → Background Worker → repo `Adeolu05/xperp-paper`, Root Directory empty,
Dockerfile path `bot/Dockerfile`, Runtime Docker. Same variables as above. Background workers need the paid instance type.

## Locally for now

`cd bot && npm run dry` (then `npm start` once replies look right). Keep the laptop awake; the
bot only sees mentions while it is running, and catches up on the ones it missed when it restarts
with a saved `state.json`.
