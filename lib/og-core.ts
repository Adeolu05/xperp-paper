// Shared look for the share images (next/og): the site's tokens from globals.css, its two faces as
// static TTFs (satori can't read woff2 or variable fonts), and the mark. No "server-only" here so the
// node test runner can load it; app code imports it through lib/og.ts, which has the guard.
import fs from "node:fs";
import path from "node:path";

export const read = (...p: string[]) => { try { return fs.readFileSync(path.join(process.cwd(), ...p)); } catch { return null; } };

export const BG = "#030303", SURF = "#0c0c0c", LINE = "#1f1f1e", LINE2 = "#363634";
export const FG = "#f4f4f1", MUTED = "#a3a3a0";
export const UP = "#3ee07f", UP_INK = "#04210f", DOWN = "#ff5f57", DOWN_INK = "#2a0605";

/** Headline face (wordmark, coin, big numbers) and body face, as the site sets them. */
export const HEAD = "Bricolage Grotesque", BODY = "TikTok Sans";

export type OgFont = { name: string; data: Buffer; weight: 400 | 600 | 700 | 800; style: "normal" };

export function ogFonts(): OgFont[] {
  const out: OgFont[] = [];
  const add = (name: string, file: string, weight: OgFont["weight"]) => { const data = read("assets", "fonts", file); if (data) out.push({ name, data, weight, style: "normal" }); };
  add(BODY, "tiktok-sans-400.ttf", 400);
  add(BODY, "tiktok-sans-600.ttf", 600);
  add(HEAD, "bricolage-grotesque-700.ttf", 700);
  add(HEAD, "bricolage-grotesque-800.ttf", 800);
  return out;
}

/** The mark as a data URL (black tile, ivory moon); show it with a rounded-square radius. */
export function markSrc(): string | null {
  const b = read("app", "icon.png");
  return b ? `data:image/png;base64,${b.toString("base64")}` : null;
}
