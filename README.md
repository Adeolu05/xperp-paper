# xPerp

Paper perp positions you can share. Entry is the Pyth price (read from MagicBlock's oracle) the moment a position opens; leverage, TP and SL are signed into the link so nobody can edit a call after the fact. The link renders as a live PnL card on X (Player Card) and anywhere else that unfurls links.

Calls are tweeted at `@xPerpBot`, which calls the same API. Real trades go through Jupiter Perps from the user's own wallet: sign in with X (Privy makes a Solana wallet) or with Phantom, Solflare or Backpack.

## Run it

```bash
npm install
cp .env.example .env.local      # set POSITION_SECRET (openssl rand -base64 32)
npm run dev                     # http://localhost:3000
npm test                        # position math + tweet parser
```

Runs on Fly: three apps (web, bot, Redis), set up by `scripts/fly-setup.sh`, deploy commands at the top of each `fly.toml`.

To run your own copy under another name, on your own Fly account and X bot, use `node scripts/own-copy.mjs init`, then `check`, `setup` and `deploy`. It works in PowerShell. The bot starts in dry run and posts nothing until you set `DRY_RUN=0`.

After changing dependencies, run `npm ci` without flags before pushing: that is what the Docker image runs, and it fails when `package-lock.json` was made with `--legacy-peer-deps`.

It also runs on Railway: the `web` service builds from the root `Dockerfile`, the `bot` service from `bot/Dockerfile`, and a Redis service holds the data. On `web` set `POSITION_SECRET`, `NEXT_PUBLIC_BASE_URL` (its public URL), `PORT=8080`, `REDIS_URL=${{Redis.REDIS_URL}}` and `BOT_SECRET=${{bot.BOT_SECRET}}`. Deploy with `railway up --service web` from the repo root.

`MOCK_PRICES=1` serves fixed prices for offline dev. Never set it in production.

## What's in it

- **Terminal** (`/`): market strip with 24h change, high and low from the candles we record; searchable market picker (every MagicBlock feed with a live price); candlestick chart with 1m–1d timeframes and your draft TP/SL/liq drawn live; order ticket with leverage/margin presets, TP/SL % helpers, est. PnL at each level and risk/reward; recent-calls and your-calls tables.
- **Card** (`/p/:ref`): live 1-minute candles that keep forming from streamed ticks, PnL flash, levels bar, **Tail** button.
- **Embed** (`/embed/:ref`): the same card sized for X's player frame (zoomed candles, far levels pinned to the edges).
- **Call autopsy**: a settled call shows its best and worst point, the share of time in profit and how near it got to the target, on its page and as one line in the result reply. Worked out when the call settles and kept in `autopsy:<id>`, because 1-minute prices are deleted after 8 days.
- **Result replies**: a settled call from X waits in the `due` set until the bot has posted its result (`/api/feed?due=1`), so a visitor settling it first or a failed post no longer loses the reply.
- **Size your tail**: reply `tail $25` under a call and the link has the amount filled in (`/p/<id>?amt=25`), from Jupiter's minimum up to $1,000. It only fills the box: nothing opens until the tailer signs.
- **Track**: reply `@xPerpBot track` under anyone's trade post (under 7 days old). The bot scores that post as a call from the Pyth price in the minute it went out, settles it like any other call and replies under the "track" with the result. One call per post; the call carries `tk` (who tracked it), shows a "tracked" tag and never ranks, since the tracker picked which posts to score.
- **Tail**: `/?tail=<ref>` opens the terminal pre-filled with that call's market, side, leverage, TP and SL. The new position carries `tl` (tail of). Paper today; the same button becomes real-money copy via Hyperliquid Builder Codes later.
- **Bot** (`bot/`): `@xPerpBot` worker, see below.
- **Store** (optional): Redis (`REDIS_URL`, or Upstash over REST) for short links (`/p/aB3xZ9k`), the public feed and per-caller history. Without it everything still works with long signed links.

## Profiles and leaders

`/u/<handle>` is a caller's record: win rate, average and total return over closed calls, open positions, best and worst call, streak, every call listed. Outcomes are settled on load and persisted. `/u/<handle>/og` is its preview image. `/leaders` ranks every caller by average return (then win rate); three closed calls to be ranked. Both need the store.

## Routes

| Route | What it is |
|---|---|
| `/` | Open a paper position (form, or type it like a tweet and hit Parse) |
| `/p/:token` | Full position page. Carries the X Player Card + OG meta |
| `/embed/:token` | The card alone. This is what X loads inside the post (480×360) |
| `/og/:token` | 1200×630 preview image with PnL at render time (mobile X shows this) |
| `POST /api/positions` | Open a position, get its link. **This is the bot's endpoint** |
| `POST /api/parse` | Dry-run the tweet parser |
| `GET /api/positions/:ref` | Position + current outcome (bot polls this) |
| `PATCH /api/positions/:id` | Bot attaches tweet/reply ids, marks notified (`Authorization: Bearer BOT_SECRET`) |
| `GET /api/feed?by=&n=&open=1` | Recent calls / a caller's calls / open positions (store) |
| `GET /api/markets` | Every priced market with 24h change, high, low |
| `GET /api/profile/:handle` | Stats + calls for a caller (settles outcomes) |
| `GET /api/mids`, `GET /api/candles` | Latest prices and recorded candles |
| `GET /api/stream?coins=` | Live prices as server-sent events (the browser ticker) |
| `GET /api/price-health` | Oracle connection, feed freshness, candle store |

## Running the bot

```bash
cd bot && npm install
cp .env.example .env     # X app keys (Read+Write, user context for @xPerpBot), XPERP_BASE_URL, BOT_SECRET
npm run try "long btc 50x tp 120k sl 100k"   # no X keys needed: opens via the API, prints the reply
npm run dry              # real mentions, logs what it would post, posts nothing
npm start                # live
```

**Posting as @xPerpBot from someone else's developer account:** only the app owner needs a (paid) developer account. Put the owner's API Key/Secret in `bot/.env`, run `npm run auth`, open the printed link logged in as @xPerpBot, authorize, paste the PIN - it prints the `X_ACCESS_TOKEN`/`X_ACCESS_SECRET` for @xPerpBot.

Set the same `BOT_SECRET` in the web app's env. The bot polls mentions every `POLL_SECONDS`, opens a position per mention via the API (`src: "x"` is only accepted with the secret), replies with the card link, and replies again in-thread when TP/SL/liq hits (needs the store so it knows which positions came from X).

X API cost on the current pay-per-use plan: ≈$0.005 per mention read, ≈$0.20 per reply that contains a link. Budget roughly $0.25 per call handled.

Under the hood the bot POSTs the tweet text:

```bash
curl -X POST https://YOUR-HOST/api/positions \
  -H 'content-type: application/json' \
  -d '{
    "text": "@xPerpBot Open 50x long on btc tp 90k sl 75k",
    "by":   "coon",
    "src":  "x",
    "ref":  "https://x.com/coon/status/123",
    "margin": 100
  }'
```

Response:

```json
{
  "url": "https://YOUR-HOST/p/eyJ2Ijox….sig",
  "embedUrl": "https://YOUR-HOST/embed/eyJ2Ijox….sig",
  "position": { "c": "BTC", "s": 1, "l": 50, "e": 80000, "t": 90000, "x": 75000, "ts": 1792286387904, "by": "coon" },
  "liquidation": 78800,
  "warnings": ["Your stop (75,000.00) is past the liquidation price (78,800.00). You'd be liquidated first."]
}
```

The bot replies to the tweet with `url` (X renders the card) and echoes what it understood plus any `warnings`. A 422 means the call couldn't be parsed or the levels are on the wrong side; reply with the `error` text so the caller can fix it.

The parser understands: `long|short|buy|sell`, `50x` / `x50`, `tp|target|take profit`, `sl|stop|stop loss`, amounts like `90k`, `$1.2m`, `0.15`, coins as `btc`, `$ETH`, `on sol`, `bitcoin`.

With `OPENROUTER_API_KEY` (or `LLM_PARSER_KEY`) in the bot's env, the bot has a model (DeepSeek V4.1 Flash on OpenRouter by default, about $0.00003 a tweet) read every mention first, so casual posts work too, and sends what it read as a structured order. "I bet btc will hit 80k" has no long or short, so the side comes from the target against the live price: BTC above 80k makes it a short. Numbers the model returns must appear in the tweet. Mentions it reads as chatter or questions get no reply. If it is down or slow, the bot sends the text and the rules parser reads it. The web app never calls the model, so no AI key goes on the web service. The reader is in `lib/llmParse.ts`, so the bot needs `lib/` next to it: `bot/Dockerfile` is built from the repo root and copies it in.

## Price feeds

Every price is Pyth, read from MagicBlock's oracle: Pyth Lazer feeds written to accounts on MagicBlock's Solana rollup (program `PriCems5tHihc6UDXDjzjeawomAwBduWMGAi8ZUjppd`). Reading them is free and needs no key.

- **Server** (`lib/oracle.ts`): one websocket per process, one `programSubscribe` for all ~120 feeds. `instrumentation.ts` opens it at boot. A feed that hasn't published for 60s is not priced. If the socket is down, or connected but sending no prices for 15s, the same accounts are read with `getMultipleAccounts` over HTTP every 2s, and candles carry on from those. The subscription has no size filter and each account is checked by address, tag and layout: MagicBlock resized the accounts from 134 to 144 bytes on 17 Dec 2026, which left a size-filtered subscription silent. `/api/price-health` shows `live`, `via` (websocket or http) and how many feeds are fresh; `fresh: 0` means no prices.
- **Candles** (`lib/bars.ts`, `lib/candles.ts`): we record our own. Every tick updates a 1-minute bar in memory; changed bars are merged into Redis every 2s. 1-minute bars are kept 8 days (settlement reads these), 15-minute bars 60 days (long charts). Merges are keyed on first and last tick time, so two servers overlapping during a deploy write one correct bar. Charts start where recording started; settlement skips stretches with no data.
- **Browser** (`lib/live.ts`): one `EventSource` to `/api/stream`, which relays the server's ticks (at most 4 a second). If it can't connect it polls `/api/mids` every 2s and retries the stream after 10s. Hidden tabs disconnect. Displayed prices glide between ticks (`useTween`).
- **Market list**: `lib/mb-feeds.ts`, generated from MagicBlock's feed list by `node scripts/build-mb-feeds.mjs`. Stablecoins are skipped. Calls made before the switch may say `kPEPE`; that is read as PEPE x 1000.

## Card themes

Each position carries its theme (`th`), chosen in the ticket and signed into the link, so the preview image, X embed and live page all render the same style: `dark` (flat black; older links that say `glass` map to it) or `paper` (cream, ASCII, papertrade-style). `NEXT_PUBLIC_CARD_THEME` sets the default for positions without one; `?theme=` on an `/og/` URL overrides for testing. Adding a theme = a CSS block scoped to `.card[data-theme="…"]` plus a branch in the OG route.

`/api/mids`, `/api/markets` and `/api/candles` are cached and coalesced per instance (`lib/cache.ts`), so a viral card costs one store read per few seconds instead of one per viewer. `MAGICBLOCK_RPC_URL` / `MAGICBLOCK_WS_URL` point at another MagicBlock endpoint if needed.

## Chart

`components/PriceChart.tsx` draws on canvas, no library: price since an hour before the open, entry / TP / SL / liquidation lines, green/red fill against entry, PnL % on the right axis, open marker and exit point. The same component previews your levels on the open form (last hour of the market).

## How it works

- **Entry** = Pyth price at open time, server-side. The caller never supplies it.
- **Link** = `base64url(position) + "." + HMAC-SHA256`. Change one digit and the link stops working.
- **Outcome** is computed on view: candles since open are scanned for the first touch of TP, SL or liquidation (stop and target in the same candle → stop wins; stop beyond liquidation never fills). Then the live stream keeps checking.
- **Fees** follow Jupiter Perps (1x to 250x): 0.07% of size to open and 0.07% to close, plus hourly borrow at the rate Jupiter quoted when the call opened (`lib/borrow.ts`, stored on the call as `br`). The open fee comes out of the margin, so size = `margin × leverage / (1 + leverage × 0.0007)`.
- **PnL** = return on margin: `(side × (price − entry) / entry − open fee − close fee − borrow owed) × size / margin`, floored at −100%.
- **Liquidation** = Jupiter's: `entry × (1 ∓ (1/leverage − 0.2% − 0.07% − borrow owed))`, so it creeps toward the entry while the call is open.

## What's deliberately missing (next steps)

1. **Short IDs + database.** Tokens are ~250 chars because everything lives in the link. Add Postgres/KV, store positions, mint `/p/aB3xZ9` ids. Keep the signature so old links still verify.
2. **Caller profiles and hit rate.** `/u/coon`: every call, win rate, average return. Needs the DB.
3. **The bot.** X API mention stream → `/api/positions` → reply. Reply again when TP/SL hits (needs a worker that polls open positions).
4. **Copy with real money.** Hyperliquid Builder Codes: a "Copy" button that opens the same position in the viewer's own wallet, with copy leverage capped below the caller's.
