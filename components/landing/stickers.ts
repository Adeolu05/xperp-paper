// The stickers that fall behind the sign: perp positions, drawn once into one atlas canvas (no image
// files to load besides the coin logos the site already ships). Each sticker sits in a square cell.
// Every one is a call the bot would take: SOL/BTC/ETH up to 250x or 500-1000x, JUP and ZEC 20x, the rest 100x.
export const CELL = 256;
const COLS = 4;
const FONT = '"Bricolage Grotesque", "TikTok Sans", Arial, sans-serif';
const UP = "#3ee07f";
const UP_INK = "#04210f";
const DOWN = "#ff5f57";
const DOWN_INK = "#2a0605";
const INK = "#030303";
const PAPER = "#f4f4f1";
const YELLOW = "#f1e64a";
const ORANGE = "#f7931a";

type Ctx = CanvasRenderingContext2D;
type Logos = Record<string, HTMLImageElement | null>;

// Die-cut look: a white border around the shape, then the shape.
function cut(c: Ctx, path: () => void, fill: string, border = 9) {
  path();
  c.lineJoin = "round";
  c.lineWidth = border * 2;
  c.strokeStyle = "#ffffff";
  c.stroke();
  c.fillStyle = fill;
  c.fill();
}

const rect = (c: Ctx, w: number, h: number, r: number) => () => { c.beginPath(); c.roundRect(-w / 2, -h / 2, w, h, r); };
const circle = (c: Ctx, r: number) => () => { c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); };
const burst = (c: Ctx, outer: number, inner: number, n = 14) => () => {
  c.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 ? inner : outer;
    const a = (i / (n * 2)) * Math.PI * 2 - Math.PI / 2;
    c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  c.closePath();
};

// Text centred on (x, y), shrunk until it fits maxW.
function text(c: Ctx, s: string, color: string, size: number, maxW: number, x = 0, y = 0, weight = 800) {
  let px = size;
  c.font = `${weight} ${px}px ${FONT}`;
  while (px > 10 && c.measureText(s).width > maxW) c.font = `${weight} ${(px -= 1)}px ${FONT}`;
  c.fillStyle = color;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText(s, x, y + px * 0.05);
}

function logo(c: Ctx, img: HTMLImageElement | null, x: number, y: number, r: number) {
  if (!img) return;
  c.save();
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.clip();
  c.drawImage(img, x - r, y - r, r * 2, r * 2);
  c.restore();
}

// A pill: coin logo on the left, the call on the right.
const pill = (coin: string, label: string, fill: string, ink: string) => (c: Ctx, l: Logos) => {
  cut(c, rect(c, 224, 88, 44), fill);
  logo(c, l[coin], -68, 0, 30);
  text(c, label, ink, 46, 130, 30, 0);
};

// Two lines: side on top, coin and leverage below.
const block = (side: string, rest: string, fill: string, ink: string, w = 214, h = 136) => (c: Ctx) => {
  cut(c, rect(c, w, h, 22), fill);
  text(c, side, ink, 50, w - 36, 0, -26);
  text(c, rest, ink, 44, w - 36, 0, 28, 800);
};

function load(src: string): Promise<HTMLImageElement | null> {
  return new Promise((res) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => res(null);
    img.src = src;
  });
}

export async function drawStickers(): Promise<{ canvas: HTMLCanvasElement; count: number }> {
  await document.fonts?.load(`800 48px ${FONT}`).catch(() => {});
  const coins = ["SOL", "BTC", "ETH", "JUP", "DOGE"];
  const imgs = await Promise.all(coins.map((s) => load(`/coins/${s}.svg`)));
  const logos: Logos = Object.fromEntries(coins.map((s, i) => [s, imgs[i]]));

  const draws: ((c: Ctx, l: Logos) => void)[] = [
    pill("SOL", "1000x", INK, UP),
    (c) => { cut(c, rect(c, 216, 92, 18), DOWN); text(c, "SHORT 50x", DOWN_INK, 46, 184); },
    pill("BTC", "500x", ORANGE, "#ffffff"),
    (c) => { cut(c, burst(c, 116, 94), UP); text(c, "LONG", UP_INK, 44, 140, 0, -20); text(c, "250x", UP_INK, 50, 150, 0, 24); },
    pill("ETH", "1000x", PAPER, INK),
    block("SHORT", "BTC 20x", INK, DOWN),
    block("LONG", "SOL 100x", UP, UP_INK),
    (c) => { cut(c, circle(c, 100), YELLOW); text(c, "1000x", INK, 64, 170); },
    (c, l) => { cut(c, circle(c, 96), PAPER); logo(c, l.JUP, 0, -30, 32); text(c, "JUP 20x", INK, 38, 160, 0, 34); },
    block("SHORT", "ETH 250x", DOWN, DOWN_INK),
    pill("DOGE", "100x", PAPER, INK),
    (c) => { cut(c, rect(c, 222, 96, 48), INK); text(c, "LONG 20x", UP, 46, 184); },
  ];

  const rows = Math.ceil(draws.length / COLS);
  const canvas = document.createElement("canvas");
  canvas.width = COLS * CELL;
  canvas.height = rows * CELL;
  const c = canvas.getContext("2d")!;
  draws.forEach((draw, i) => {
    c.save();
    c.translate((i % COLS) * CELL + CELL / 2, Math.floor(i / COLS) * CELL + CELL / 2);
    draw(c, logos);
    c.restore();
  });
  return { canvas, count: draws.length };
}

/** uv rectangle (x, y, w, h) of sticker i in the atlas, y up. */
export function cellRect(i: number, count: number): [number, number, number, number] {
  const rows = Math.ceil(count / COLS);
  const col = i % COLS;
  const row = Math.floor(i / COLS);
  return [col / COLS, 1 - (row + 1) / rows, 1 / COLS, 1 / rows];
}
