const MIN_ADVANCE_MS = 30 * 60_000;
/** Should the caller persist this settlement-scan watermark? Keeps store writes to one every half hour per open call. */
export const shouldPersistScan = (prev: number | undefined, next: number, ts: number) => next - (prev ?? ts) >= MIN_ADVANCE_MS;
