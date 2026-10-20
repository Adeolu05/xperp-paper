# xPerp Paper

Paper perp positions you can share. Entry is taken from Hyperliquid the moment a position opens; leverage, TP and SL are signed into the link so nobody can edit a call after the fact. The link renders as a live PnL card on X (Player Card) and anywhere else that unfurls links.

No database, no wallets, no real money. This is step 1. Step 2 is the `@xPerpBot` X bot, which calls the same API.

## Run it

```bash
npm install
cp .env.example .env.local      # set POSITION_SECRET (openssl rand -base64 32)
npm run dev                     # http://localhost:3000
npm test                        # position math + tweet parser
```

Runs on Railway: the `web` service builds from the root `Dockerfile`, the `bot` service from `bot/Dockerfile`, and a Redis service holds the data. On `web` set `POSITION_SECRET`, `NEXT_PUBLIC_BASE_URL` (its public URL), `PORT=8080`, `REDIS_URL=${{Redis.REDIS_URL}}` and `BOT_SECRET=${{bot.BOT_SECRET}}`. Deploy with `railway up --service web` from the repo root.

`MOCK_PRICES=1` serves fixed prices for offline dev. Never set it in production.

## What's in it

- **Terminal** (`/`): market strip with real 24h change, volume, open interest and funding from Hyperliquid; searchable market picker (every HL perp); candlestick chart with 1m–1d timeframes and your draft TP/SL/liq drawn live; order ticket with leverage/margin presets, TP/SL % helpers, est. PnL at each level and risk/reward; recent-calls and your-calls tables.
- **Card** (`/p/:ref`): live 1-minute candles that keep forming from websocket ticks, PnL flash, levels bar, **Tail** button.
- **Embed** (`/embed/:ref`): the same card sized for X's player frame (zoomed candles, far levels pinned to the edges).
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
| `GET /api/markets` | 24h stats for all perps |
| `GET /api/profile/:handle` | Stats + calls for a caller (settles outcomes) |
| `GET /api/mids`, `GET /api/candles` | Hyperliquid proxies used by the card |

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

Live prices come from one shared feed in the browser (`lib/live.ts`), in this order:

1. **Hyperliquid websocket** (`allMids`): per-viewer connection, sub-second ticks. Source of truth for entry, PnL and outcomes, so paper matches what a real tail on the venue would see.
2. **Pyth Hermes stream** (SSE, ~400ms): comes up automatically if Hyperliquid doesn't deliver within 4s or drops. Free public endpoint; set `NEXT_PUBLIC_PYTH_HERMES_URL` / `PYTH_HERMES_URL` for a paid or dedicated one. Symbols map to Pyth feed ids via `/api/pyth-feeds` (cached 1h).
3. **Polling** our own `/api/mids` every 3s as a last resort.

**Prices come from Pyth by default**: entries (Hermes latest price), outcomes and charts (Benchmarks 1-minute candles), closes, share images and the live ticker (Hermes stream, with polling of `/api/mids` as fallback). Hyperliquid is only used for market metadata: which perps exist, max leverage, 24h volume; markets without a Pyth feed are hidden. Set `PRICE_SOURCE=hl` and `NEXT_PUBLIC_PRICE_SOURCE=hl` to switch everything back to Hyperliquid. Displayed prices glide between ticks (`useTween`).

## Card themes

Each position carries its theme (`th`), chosen in the ticket and signed into the link, so the preview image, X embed and live page all render the same style: `dark` (flat black; older links that say `glass` map to it) or `paper` (cream, ASCII, papertrade-style). `NEXT_PUBLIC_CARD_THEME` sets the default for positions without one; `?theme=` on an `/og/` URL overrides for testing. Adding a theme = a CSS block scoped to `.card[data-theme="…"]` plus a branch in the OG route.

Server calls to Hyperliquid (`/api/mids`, `/api/markets`, `/api/candles`) are cached and coalesced per instance (`lib/cache.ts`), so a viral card costs one upstream request per few seconds instead of one per viewer. `HL_API_URL` / `NEXT_PUBLIC_HL_WS_URL` point at your own node if you ever need one.

## Chart

`components/PriceChart.tsx` draws on canvas, no library: price since an hour before the open, entry / TP / SL / liquidation lines, green/red fill against entry, PnL % on the right axis, open marker and exit point. The same component previews your levels on the open form (last hour of the market).

## How it works

- **Entry** = Hyperliquid mid price at open time, server-side. The caller never supplies it.
- **Link** = `base64url(position) + "." + HMAC-SHA256`. Change one digit and the link stops working.
- **Outcome** is computed on view: candles since open are scanned for the first touch of TP, SL or liquidation (stop and target in the same candle → stop wins; stop beyond liquidation never fills). Then the live websocket keeps checking.
- **PnL** = return on margin: `side × (price − entry) / entry × leverage`, floored at −100%.
- **Liquidation** = `entry × (1 ∓ 1/leverage ± 0.5% maintenance)`. A paper estimate, not any venue's exact formula.

## What's deliberately missing (next steps)

1. **Short IDs + database.** Tokens are ~250 chars because everything lives in the link. Add Postgres/KV, store positions, mint `/p/aB3xZ9` ids. Keep the signature so old links still verify.
2. **Caller profiles and hit rate.** `/u/coon`: every call, win rate, average return. Needs the DB.
3. **The bot.** X API mention stream → `/api/positions` → reply. Reply again when TP/SL hits (needs a worker that polls open positions).
4. **Copy with real money.** Hyperliquid Builder Codes: a "Copy" button that opens the same position in the viewer's own wallet, with copy leverage capped below the caller's.
5. **Markets list.** `lib/hl.ts` has 8 hard-coded tickers for the UI; the API accepts any Hyperliquid perp.
