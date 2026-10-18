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

Deploy to Vercel as-is. Set `POSITION_SECRET` and `NEXT_PUBLIC_BASE_URL` (your public URL) in the project env.

`MOCK_PRICES=1` serves fixed prices for offline dev. Never set it in production.

## Routes

| Route | What it is |
|---|---|
| `/` | Open a paper position (form, or type it like a tweet and hit Parse) |
| `/p/:token` | Full position page. Carries the X Player Card + OG meta |
| `/embed/:token` | The card alone. This is what X loads inside the post (480×360) |
| `/og/:token` | 1200×630 preview image with PnL at render time (mobile X shows this) |
| `POST /api/positions` | Open a position, get its link. **This is the bot's endpoint** |
| `POST /api/parse` | Dry-run the tweet parser |
| `GET /api/mids`, `GET /api/candles` | Hyperliquid proxies used by the card |

## Hooking up the bot (step 2)

When `@xPerpBot` sees a mention, POST the tweet text:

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

## Price feed / RPC

Hyperliquid's public API is free and keyless (`api.hyperliquid.xyz`, REST + websocket). To point at your own node or a dedicated provider, set `HL_API_URL` and `NEXT_PUBLIC_HL_WS_URL` in env. Nothing else changes.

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
