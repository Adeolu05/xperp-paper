// ASCII rendering helpers for the "paper" theme (papertrade.xyz style).
// Everything is plain text laid out in a monospace grid, so it survives any renderer.

/** Density ramp, light → dark, as papertrade uses: dots, dashes, equals, pluses, x, hash. */
const RAMP = " .:-=+x#";

/**
 * Background field: a smooth noise/wave texture quantised to the ramp. Deterministic per seed
 * so the same call always gets the same backdrop. Returns `rows` strings of `cols` chars.
 */
export function asciiField(cols: number, rows: number, seed: number, tone: number): string[] {
  const out: string[] = [];
  const s = (seed % 1000) / 1000;
  for (let y = 0; y < rows; y++) {
    let line = "";
    for (let x = 0; x < cols; x++) {
      const u = x / cols, v = y / rows;
      // Two overlapping diagonal waves + a rising ridge toward the top-right (like papertrade's mountain).
      const w1 = Math.sin((u * 6 + v * 3 + s * 6.28) * 1.7);
      const w2 = Math.sin((u * 11 - v * 5 + s * 3.1) * 0.9);
      const ridge = Math.max(0, 1 - Math.abs((1 - v) - (u * 0.9 + 0.05)) * 3.2);
      let d = 0.42 + 0.22 * w1 + 0.14 * w2 + 0.5 * ridge * tone;
      d = Math.min(1, Math.max(0, d));
      const idx = Math.min(RAMP.length - 1, Math.floor(d * d * (RAMP.length - 1) + 0.0001));
      line += RAMP[idx];
    }
    out.push(line);
  }
  return out;
}

/**
 * ASCII line chart of a series. `cols` × `rows` grid. Draws the line with box characters and
 * fills under it with a light texture; marks the entry row with "-" and the last point with "●".
 */
export function asciiChart(vals: number[], cols: number, rows: number, entry: number): string[] {
  const grid: string[][] = Array.from({ length: rows }, () => Array(cols).fill(" "));
  if (vals.length < 2) return grid.map((r) => r.join(""));
  const lo = Math.min(...vals, entry), hi = Math.max(...vals, entry);
  const span = hi - lo || Math.abs(entry) * 0.001 || 1;
  const Y = (v: number) => Math.round((rows - 1) - ((v - lo) / span) * (rows - 1));
  const pts: number[] = [];
  for (let x = 0; x < cols; x++) {
    const i = (x / (cols - 1)) * (vals.length - 1);
    const a = Math.floor(i), b = Math.min(vals.length - 1, a + 1), t = i - a;
    pts.push(Y(vals[a] * (1 - t) + vals[b] * t));
  }
  const yE = Y(entry);
  for (let x = 0; x < cols; x++) grid[yE][x] = "-";
  for (let x = 0; x < cols; x++) {
    const y = pts[x];
    for (let yy = y + 1; yy < rows; yy++) if (grid[yy][x] !== "-") grid[yy][x] = (x + yy) % 2 ? ":" : ".";
    const prev = x > 0 ? pts[x - 1] : y;
    if (prev === y) grid[y][x] = "_";
    else if (prev > y) { for (let yy = y; yy <= prev; yy++) grid[yy][x] = yy === y ? "/" : "|"; grid[y][x] = "/"; }
    else { for (let yy = prev; yy <= y; yy++) grid[yy][x] = yy === y ? "\\" : "|"; grid[y][x] = "\\"; }
  }
  grid[pts[cols - 1]][cols - 1] = "@";
  return grid.map((r) => r.join(""));
}

/** Big-letter PnL figure in a 5-row ASCII font (0-9 . % + −). */
const GLYPHS: Record<string, string[]> = {
  "0": ["#####", "#   #", "#   #", "#   #", "#####"],
  "1": ["  ## ", "   # ", "   # ", "   # ", "  ###"],
  "2": ["#####", "    #", "#####", "#    ", "#####"],
  "3": ["#####", "    #", " ####", "    #", "#####"],
  "4": ["#   #", "#   #", "#####", "    #", "    #"],
  "5": ["#####", "#    ", "#####", "    #", "#####"],
  "6": ["#####", "#    ", "#####", "#   #", "#####"],
  "7": ["#####", "    #", "   # ", "  #  ", "  #  "],
  "8": ["#####", "#   #", "#####", "#   #", "#####"],
  "9": ["#####", "#   #", "#####", "    #", "#####"],
  ".": ["     ", "     ", "     ", "     ", "  #  "],
  "%": ["##  #", "   # ", "  #  ", " #   ", "#  ##"],
  "+": ["     ", "  #  ", "#####", "  #  ", "     "],
  "−": ["     ", "     ", "#####", "     ", "     "],
  "-": ["     ", "     ", "#####", "     ", "     "],
  " ": ["  ", "  ", "  ", "  ", "  "],
};
export function asciiBig(text: string): string[] {
  const rows = ["", "", "", "", ""];
  for (const ch of text) {
    const g = GLYPHS[ch] ?? GLYPHS[" "];
    for (let i = 0; i < 5; i++) rows[i] += g[i] + " ";
  }
  return rows;
}
