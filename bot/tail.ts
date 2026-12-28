// "tail" replies: plain "tail", or with a size ("tail $25"). Pure, so tests/tail.test.ts can import it.

/** Jupiter's smallest margin: $10 on Perps, $5 on YOLO (500x and up). The page checks the live one again. */
export const minTail = (leverage: number) => (leverage >= 500 ? 5 : 10);
/** The most a link fills in. Bigger sizes are typed on the page, by the person whose money it is. */
export const MAX_LINK = 1000;

/** null when it isn't a tail reply. usd is null when no size was given. "tail 25x" is leverage, not dollars, so it isn't one. */
export function readTail(text: string): { usd: number | null } | null {
  const m = text.replace(/@\w+/g, " ").trim().match(/^tail(?:\s+(?:this|it|that))?(?:\s+(?:with|for))?(?:\s*\$?\s*(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*(k)?\s*(?:usd|usdc|dollars|bucks)?)?\s*[.!]?$/i);
  if (!m) return null;
  if (!m[1]) return { usd: null };
  const usd = Number(m[1].replace(/,/g, "") + (m[2] ?? "")) * (m[3] ? 1000 : 1);
  return { usd: Math.round(usd * 100) / 100 };
}

/** The line about size and the link to send. A size that can't be used is explained, never quietly changed. */
export function tailLink(base: string, id: string, leverage: number, usd: number | null): { line: string; url: string } {
  const min = minTail(leverage), plain = `${base}/p/${id}#tail`;
  if (usd == null) return { line: "Same setup, you pick the amount:", url: plain };
  if (usd < min) return { line: `The smallest size here is $${min}, so pick the amount on the page:`, url: plain };
  if (usd > MAX_LINK) return { line: `For more than $${MAX_LINK.toLocaleString("en-US")}, type the amount on the page:`, url: plain };
  return { line: `Same setup, $${usd % 1 ? usd.toFixed(2) : usd} filled in. Nothing opens until you sign:`, url: `${base}/p/${id}?amt=${usd}#tail` };
}
