// Jupiter YOLO (jup.ag/yolo): 500x to 1,000x on SOL, BTC and ETH, collateral in JupUSD.
// YOLO has no public API. These calls go to yolo-api.jup.ag, the backend of Jupiter's own YOLO app, which can
// change or block them at any time. An open or close is three calls: build returns a transaction for the owner
// to sign, execute hands the signed transaction to Jupiter's trade service (it adds the second signature and
// sends it), and requests/<txid> says whether it landed. The API sends no CORS header, so only our server calls
// it; the browser comes through /api/real/yolo. Nothing here holds a key or can sign.
import { YOLO_COINS, type YoloCoin } from "./markets.ts";

const API = "https://yolo-api.jup.ag";
export const YOLO_PROGRAM_ID = "yoLovHV5eT4DNPMG2Bu1NLmq8nVygEAPrNT1Rx6vWFA";
// transactionVersion 0 builds a v0 transaction with a lookup table, which embedded wallets sign. The API's
// other option, 1, builds the newer v1 format. Both checked against the live API on 2026-10-21.
const TX_VERSION = 0;
const USD = 1_000_000; // margin, notional and PnL: 6 decimals
const PRICE = 1e12; // prices: 12 decimals

// Market accounts: PDA ["market", asset mint] of the YOLO program (the /users rows name the market by this address).
const MARKET_BY_PDA: Record<string, YoloCoin> = {
  Ew8sRjpuBttpmhSUeaAn4dLAegWnz55AuafVcGuojCPS: "SOL",
  BXQQo2VTJV2upjdA6qFMGBY3uMyTMnRmaZjPCB5ZVmr7: "BTC",
  "96E5JtQRH3BEmQ9vx2Y2cWLe7bq3ZqjCSeJuNeziniAQ": "ETH",
};

export class YoloApiError extends Error {
  code: string;
  status: number;
  constructor(code: string, status: number) {
    super(`yolo ${status} ${code}`);
    this.code = code;
    this.status = status;
  }
}

/** What to tell the user for an error code. Codes seen so far: insufficient_balance, invalid_request, position_closed. */
export function yoloErrorText(code: string): string {
  if (code === "insufficient_balance") return "Not enough JupUSD for the margin, or not enough SOL for fees.";
  if (code === "position_closed") return "That position is already closed.";
  if (code === "invalid_request") return "Jupiter rejected the request.";
  return `Jupiter YOLO answered: ${code}.`;
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(API + path, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(body === undefined ? 10_000 : 20_000),
  });
  const json = (await res.json().catch(() => null)) as (T & { error?: unknown }) | null;
  if (!res.ok) throw new YoloApiError(typeof json?.error === "string" ? json.error : `http_${res.status}`, res.status);
  if (!json || typeof json !== "object") throw new YoloApiError("bad_body", res.status);
  return json;
}

export interface House { paused: boolean; minMarginUsd: number }
export async function house(): Promise<House> {
  const j = await call<{ paused: boolean; minMargin: string }>("/markets");
  return { paused: j.paused, minMarginUsd: Number(j.minMargin) / USD };
}

export interface YoloPosition {
  address: string; // the position account, which a close names
  id: string; // positionId, as build returns it
  coin: YoloCoin;
  side: 1 | -1;
  marginUsd: number;
  sizeUsd: number;
  leverage: number;
  entry: number;
  openedAt: number; // ms
}

export interface Owner { positions: YoloPosition[]; queuedUsd: number }

/** Open positions of an owner, and any profit the House still owes them (paid first in, first out). */
export async function ownerState(owner: string): Promise<Owner> {
  const j = await call<{ queued: string; positions: { address: string; id: string; market: string; isLong: boolean; margin: string; notional: string; entryPrice: string; updateTime: string }[] }>(`/users/${owner}`);
  const positions: YoloPosition[] = [];
  for (const p of j.positions) {
    const coin = MARKET_BY_PDA[p.market];
    if (!coin) continue;
    const marginUsd = Number(p.margin) / USD;
    const sizeUsd = Number(p.notional) / USD;
    positions.push({
      address: p.address, id: p.id, coin, side: p.isLong ? 1 : -1, marginUsd, sizeUsd,
      leverage: Math.round(sizeUsd / marginUsd), entry: Number(p.entryPrice) / PRICE, openedAt: Number(p.updateTime) * 1000,
    });
  }
  return { positions, queuedUsd: Number(j.queued) / USD };
}

/** Size of a position by its id: open ones from /users, closed or liquidated ones from /history. */
export async function positionSize(owner: string, positionId: string): Promise<number | null> {
  const open = (await ownerState(owner)).positions.find((p) => p.id === positionId);
  if (open) return open.sizeUsd;
  const closed = await call<{ positionId: string; notional: string }[]>(`/history/${owner}/positions?limit=25`);
  const row = closed.find((p) => p.positionId === positionId);
  return row ? Number(row.notional) / USD : null;
}

export interface Built { tx: string; buildToken: string; positionId: string | null }

export async function buildOpen(owner: string, coin: YoloCoin, side: 1 | -1, leverage: number, marginUsd: number): Promise<Built> {
  if (!YOLO_COINS.includes(coin)) throw new YoloApiError("unknown_market", 422);
  const margin = String(Math.round(marginUsd * USD));
  const j = await call<{ serializedTxBase64: string; buildToken: string; positionId?: string | null }>("/transactions/build", {
    action: "open", owner, market: coin, leverage, long: side === 1, margin, transactionVersion: TX_VERSION,
  });
  return { tx: j.serializedTxBase64, buildToken: j.buildToken, positionId: j.positionId ?? null };
}

export async function buildClose(owner: string, coin: YoloCoin, position: string): Promise<Built> {
  const j = await call<{ serializedTxBase64: string; buildToken: string }>("/transactions/build", {
    action: "close", owner, market: coin, position, transactionVersion: TX_VERSION,
  });
  return { tx: j.serializedTxBase64, buildToken: j.buildToken, positionId: null };
}

export type RequestStatus = "Processing" | "Completed" | "Failed";
export interface RequestState { txid: string; status: RequestStatus; error: string | null }

const toState = (j: { txid: string; status: RequestStatus; error?: string | null }): RequestState => ({ txid: j.txid, status: j.status, error: j.error ?? null });

/**
 * Send the signed transaction and wait until it leaves Processing. Jupiter drops a trade that hasn't confirmed
 * in 20 seconds, so after 25 seconds the last state seen comes back, Processing included.
 */
export async function executeAndWait(signedTxBase64: string, buildToken: string): Promise<RequestState> {
  let state = toState(await call("/transactions/execute", { serializedTxBase64: signedTxBase64, buildToken }));
  const start = Date.now();
  while (state.status === "Processing" && Date.now() - start < 25_000) {
    await new Promise((r) => setTimeout(r, 700));
    state = await call<Parameters<typeof toState>[0]>(`/requests/${encodeURIComponent(state.txid)}`).then(toState).catch(() => state);
  }
  return state;
}
