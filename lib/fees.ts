// Pure fee maths for real-money tails. No server imports, so it is unit-testable.
export const CALLER_SHARE = Number(process.env.CALLER_SHARE ?? 0.5);
export const MIN_TAIL_USD = Number(process.env.MIN_TAIL_USD ?? 10);

/** Split one fill between the caller and xPerp. Dust tails earn the caller nothing. */
export function splitFee(sizeUsd: number, feeUsd: number, share = CALLER_SHARE, min = MIN_TAIL_USD): { caller: number; xperp: number; eligible: boolean } {
  const eligible = sizeUsd >= min && feeUsd > 0;
  const caller = eligible ? round(feeUsd * share) : 0;
  return { caller, xperp: round(feeUsd - caller), eligible };
}
const round = (n: number) => Math.round(n * 1e6) / 1e6;
