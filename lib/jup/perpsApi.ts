// Jupiter Perps through Jupiter's own Perps API (perps-api.jup.ag/v2, the API behind jup.ag/perps and Jupiter's
// CLI). An open or close is two calls: positions/increase or positions/decrease builds a transaction for the owner
// to sign, and transaction/execute takes it back signed (Jupiter adds its two signatures and sends it). An open can
// carry a target and a stop, which Jupiter's keepers execute. Token amounts are atomic units and USD values are
// micro-USD strings. Checked against the live API on 2026-10-22: SOL, ETH and BTC, more than 1.1x and up to 250x,
// $10 smallest margin for a new position, USDC or SOL in. No key needed; the browser comes through /api/real/perps.
import { JUP_COINS, type YoloCoin } from "./markets.ts";

const API = "https://perps-api.jup.ag/v2";
export const PERPS_PROGRAM_ID = "PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu";
export const PERPS_MIN_MARGIN = 10;
export const PERPS_MAX_LEVERAGE = 250;
const SLIPPAGE_BPS = "200";
const USD = 1_000_000;

export type PerpsCoin = YoloCoin;
export type PerpsPay = "USDC" | "SOL";

export class PerpsApiError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

/** What to tell the user. Jupiter's own messages are plain English, so most pass through. */
export function perpsErrorText(e: PerpsApiError): string {
  if (e.code === "insufficient_funds") return "Not enough in the wallet for this margin plus fees. Add USDC or SOL, or lower the margin.";
  if (e.code === "internal_server_error" || e.code.startsWith("http_")) return "Jupiter couldn't build this trade. Check the wallet holds the margin and some SOL, then try again.";
  return e.message.endsWith(".") ? e.message : `${e.message}.`;
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(API + path, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  const json = (await res.json().catch(() => null)) as (T & { code?: unknown; message?: unknown }) | null;
  if (!res.ok) {
    const code = typeof json?.code === "string" ? json.code : `http_${res.status}`;
    throw new PerpsApiError(code, typeof json?.message === "string" ? json.message : code, res.status);
  }
  if (!json || typeof json !== "object") throw new PerpsApiError("bad_body", "Jupiter sent an empty answer", res.status);
  return json;
}

const usd = (s: string | null | undefined) => (s ? Number(s) / USD : 0);

export interface PerpsPosition {
  address: string; // positionPubkey, which a close names
  coin: PerpsCoin;
  side: 1 | -1;
  sizeUsd: number;
  marginUsd: number;
  leverage: number;
  entry: number;
  mark: number;
  liq: number;
  pnlUsd: number; // after Jupiter's open, close and borrow fees
  pnlPct: number;
  tp: number | null;
  sl: number | null;
  openedAt: number; // ms
}

interface RawPosition {
  asset: string; positionPubkey: string; side: string; leverage: string; sizeUsd: string; collateralUsd: string;
  entryPriceUsd: string; markPriceUsd: string; liquidationPriceUsd: string; pnlAfterFeesUsd: string; pnlAfterFeesPct: string;
  createdTime: number; tpslRequests?: { requestType: string; triggerPriceUsd: string }[];
}

export async function perpsPositions(wallet: string): Promise<PerpsPosition[]> {
  const j = await call<{ dataList: RawPosition[] }>(`/positions?walletAddress=${encodeURIComponent(wallet)}`);
  const out: PerpsPosition[] = [];
  for (const p of j.dataList ?? []) {
    if (!(JUP_COINS as readonly string[]).includes(p.asset)) continue;
    const trigger = (t: string) => p.tpslRequests?.find((r) => r.requestType === t)?.triggerPriceUsd;
    const tp = trigger("tp");
    const sl = trigger("sl");
    out.push({
      address: p.positionPubkey, coin: p.asset as PerpsCoin, side: p.side === "long" ? 1 : -1,
      sizeUsd: usd(p.sizeUsd), marginUsd: usd(p.collateralUsd), leverage: Number(p.leverage),
      entry: usd(p.entryPriceUsd), mark: usd(p.markPriceUsd), liq: usd(p.liquidationPriceUsd),
      pnlUsd: usd(p.pnlAfterFeesUsd), pnlPct: Number(p.pnlAfterFeesPct),
      tp: tp ? usd(tp) : null, sl: sl ? usd(sl) : null, openedAt: p.createdTime * 1000,
    });
  }
  return out;
}

export interface PerpsBuilt {
  tx: string; // base64, for the owner to sign
  position: string;
  sizeUsd: number; // size this transaction adds (open) or removes (close)
  feeUsd: number; // Jupiter's open or close fee, price impact included
  entry: number | null; // open: average fill price Jupiter quotes
  liq: number | null; // open: liquidation price of the position after it
  receiveUsd: number | null; // close: what comes back to the wallet
  solNeeded: number; // network fee plus account rent, in SOL
}

interface TxMetadata { transactionFeeLamports: string; accountRentLamports: string }
const solNeeded = (m: TxMetadata) => (Number(m.transactionFeeLamports) + Number(m.accountRentLamports)) / 1e9;

export interface OpenArgs {
  wallet: string; coin: PerpsCoin; side: 1 | -1; leverage: number;
  pay: PerpsPay; amount: bigint; // atomic units of `pay`: USDC has 6 decimals, SOL 9
  tp?: number | null; sl?: number | null;
}

export async function buildPerpsOpen(a: OpenArgs): Promise<PerpsBuilt> {
  const tpsl = [
    ...(a.tp ? [{ receiveToken: "USDC", triggerPrice: String(Math.round(a.tp * USD)), requestType: "tp" }] : []),
    ...(a.sl ? [{ receiveToken: "USDC", triggerPrice: String(Math.round(a.sl * USD)), requestType: "sl" }] : []),
  ];
  const j = await call<{
    positionPubkey: string; serializedTxBase64: string; txMetadata: TxMetadata;
    quote: { averagePriceUsd: string; liquidationPriceUsd: string; openFeeUsd: string; priceImpactFeeUsd: string; sizeUsdDelta: string };
  }>("/positions/increase", {
    asset: a.coin, inputToken: a.pay, inputTokenAmount: a.amount.toString(), side: a.side === 1 ? "long" : "short",
    maxSlippageBps: SLIPPAGE_BPS, leverage: String(a.leverage), walletAddress: a.wallet, ...(tpsl.length ? { tpsl } : {}),
  });
  return {
    tx: j.serializedTxBase64, position: j.positionPubkey, sizeUsd: usd(j.quote.sizeUsdDelta),
    feeUsd: usd(j.quote.openFeeUsd) + usd(j.quote.priceImpactFeeUsd),
    entry: usd(j.quote.averagePriceUsd), liq: usd(j.quote.liquidationPriceUsd), receiveUsd: null, solNeeded: solNeeded(j.txMetadata),
  };
}

export async function buildPerpsClose(position: string): Promise<PerpsBuilt> {
  const j = await call<{
    positionPubkey: string; serializedTxBase64: string; txMetadata: TxMetadata;
    quote: { closeFeeUsd: string; priceImpactFeeUsd: string; sizeUsdDelta: string; transferAmountUsd: string };
  }>("/positions/decrease", { positionPubkey: position, receiveToken: "USDC", entirePosition: true, maxSlippageBps: SLIPPAGE_BPS });
  return {
    tx: j.serializedTxBase64, position: j.positionPubkey, sizeUsd: usd(j.quote.sizeUsdDelta),
    feeUsd: usd(j.quote.closeFeeUsd) + usd(j.quote.priceImpactFeeUsd),
    entry: null, liq: null, receiveUsd: usd(j.quote.transferAmountUsd), solNeeded: solNeeded(j.txMetadata),
  };
}

export type PerpsAction = "increase-position" | "decrease-position";

/** Hand the owner-signed transaction to Jupiter, which co-signs and sends it. Returns the signature. */
export async function executePerps(action: PerpsAction, signedTxBase64: string): Promise<string> {
  const j = await call<{ txid: string }>("/transaction/execute", { action, serializedTxBase64: signedTxBase64 });
  return j.txid;
}
