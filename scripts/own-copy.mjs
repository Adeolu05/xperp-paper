// Runs your own copy of xPerp on your own Fly account: web app, bot and Redis, under names you pick.
// Works in PowerShell, Git Bash and Linux. Needs flyctl, and `fly auth login` first.
//
//   node scripts/own-copy.mjs init       writes .env.own.local (never committed) for you to fill in
//   node scripts/own-copy.mjs check      says what is missing, and writes the three fly.own.toml files
//   node scripts/own-copy.mjs setup      creates the Fly apps, their disks and their secrets (once)
//   node scripts/own-copy.mjs deploy     deploys redis, then web, then bot (or name one: deploy bot)
//
// The bot starts with DRY_RUN=1: it logs what it would post and posts nothing. Set DRY_RUN=0 when happy.
// Secrets go to Fly over stdin, so they never show in the terminal, its history or the process list.
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ENV_FILE = path.join(root, ".env.own.local");
const at = (p) => path.join(root, p);

const TEMPLATE = `# Your own copy of xPerp. This file stays on your computer: git ignores it.
# Name for the Fly apps: <APP_NAME>, <APP_NAME>-bot, <APP_NAME>-redis. Must be free across all of Fly.
APP_NAME=
# Fly organization to put them in.
FLY_ORG=personal
# Public address. Leave empty for https://<APP_NAME>.fly.dev until you have a domain.
BASE_URL=
# X handle of your bot, without the @.
BOT_HANDLE=

# X developer app keys, and the access token of the bot account (cd bot, then npm run auth).
X_API_KEY=
X_API_SECRET=
X_ACCESS_TOKEN=
X_ACCESS_SECRET=
# 1 = log what the bot would post, post nothing.
DRY_RUN=1

# Optional: the AI reader for casual posts.
OPENROUTER_API_KEY=

# Optional: real-money tails. Leave REAL_TAIL=0 until your own Privy app and RPC are in place.
REAL_TAIL=0
PRIVY_APP_ID=
PRIVY_APP_SECRET=
SOLANA_RPC_URL=
PUBLIC_SOLANA_RPC_URL=

# Filled in by "check". Changing POSITION_SECRET later breaks every card link already shared.
POSITION_SECRET=
BOT_SECRET=
REDIS_PASSWORD=
`;

const fail = (m) => { console.error(`x ${m}`); process.exit(1); };

export function parseEnv(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^(["'])(.*)\1$/, "$2");
  }
  return out;
}

/** What stops this config from running, in words. Empty when it is ready. */
export function problems(c) {
  const p = [];
  if (!/^[a-z][a-z0-9-]{1,40}[a-z0-9]$/.test(c.APP_NAME ?? "")) p.push("APP_NAME: lowercase letters, numbers and dashes, 3 to 42 characters.");
  if (["xperp", "xperp-paper"].includes(c.APP_NAME)) p.push("APP_NAME: xperp is the original's name, pick your own.");
  if (c.BASE_URL && !/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}$/.test(c.BASE_URL)) p.push("BASE_URL: https:// and the domain only, no path or slash at the end.");
  if (!/^\w{1,15}$/.test(c.BOT_HANDLE ?? "")) p.push("BOT_HANDLE: the X handle of your bot, without the @.");
  for (const k of ["X_API_KEY", "X_API_SECRET", "X_ACCESS_TOKEN", "X_ACCESS_SECRET"]) if (!c[k]) p.push(`${k} is empty.`);
  if (!["0", "1"].includes(c.DRY_RUN)) p.push("DRY_RUN: 0 or 1.");
  if (c.REAL_TAIL === "1") for (const k of ["PRIVY_APP_ID", "PRIVY_APP_SECRET", "SOLANA_RPC_URL"]) if (!c[k]) p.push(`${k} is needed when REAL_TAIL=1.`);
  return p;
}

/** The three Fly configs, made from the committed ones with this copy's names. */
export function configs(c, read) {
  const url = c.BASE_URL || `https://${c.APP_NAME}.fly.dev`;
  const set = (toml, from, to) => { if (!toml.includes(from)) throw new Error(`fly.toml changed, can't find: ${from}`); return toml.replace(from, () => to); };
  let web = read("fly.toml");
  web = set(web, 'app = "xperp"', `app = "${c.APP_NAME}"`);
  web = set(web, 'NEXT_PUBLIC_BASE_URL = "https://xperp.app"', `NEXT_PUBLIC_BASE_URL = "${url}"`);
  web = set(web, 'NEXT_PUBLIC_BOT_HANDLE = "xPerpBot"', `NEXT_PUBLIC_BOT_HANDLE = "${c.BOT_HANDLE}"`);
  const real = [`NEXT_PUBLIC_REAL_TAIL = "${c.REAL_TAIL === "1" ? "1" : "0"}"`];
  if (c.REAL_TAIL === "1") {
    real.push(`NEXT_PUBLIC_PRIVY_APP_ID = "${c.PRIVY_APP_ID}"`);
    if (c.PUBLIC_SOLANA_RPC_URL) real.push(`NEXT_PUBLIC_SOLANA_RPC_URL = "${c.PUBLIC_SOLANA_RPC_URL}"`);
  }
  web = set(web, 'NEXT_PUBLIC_REAL_TAIL = "1"', real.join("\n  "));
  let bot = read("bot/fly.toml");
  bot = set(bot, 'app = "xperp-bot"', `app = "${c.APP_NAME}-bot"`);
  bot = set(bot, 'XPERP_BASE_URL = "https://xperp.app"', `XPERP_BASE_URL = "${url}"`);
  bot = set(bot, 'DRY_RUN = "0"', `DRY_RUN = "${c.DRY_RUN}"`);
  const redis = set(read("redis/fly.toml"), 'app = "xperp-redis"', `app = "${c.APP_NAME}-redis"`);
  return { "fly.own.toml": web, "bot/fly.own.toml": bot, "redis/fly.own.toml": redis };
}

/** Secrets per app. Redis is reached on Fly's private network by its app name. */
export function secrets(c) {
  const some = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v));
  return {
    [`${c.APP_NAME}-redis`]: { REDIS_PASSWORD: c.REDIS_PASSWORD },
    [c.APP_NAME]: some({
      REDIS_URL: `redis://default:${c.REDIS_PASSWORD}@${c.APP_NAME}-redis.internal:6379`,
      POSITION_SECRET: c.POSITION_SECRET, BOT_SECRET: c.BOT_SECRET,
      ...(c.REAL_TAIL === "1" ? { PRIVY_APP_SECRET: c.PRIVY_APP_SECRET, SOLANA_RPC_URL: c.SOLANA_RPC_URL } : {}),
    }),
    [`${c.APP_NAME}-bot`]: some({
      BOT_SECRET: c.BOT_SECRET, OPENROUTER_API_KEY: c.OPENROUTER_API_KEY,
      X_API_KEY: c.X_API_KEY, X_API_SECRET: c.X_API_SECRET, X_ACCESS_TOKEN: c.X_ACCESS_TOKEN, X_ACCESS_SECRET: c.X_ACCESS_SECRET,
    }),
  };
}

function fly(args, { input, cwd = root, ok = false } = {}) {
  console.log(`> fly ${args.join(" ")}`);
  const r = spawnSync("flyctl", args, { cwd, input, stdio: [input == null ? "inherit" : "pipe", "inherit", "inherit"] });
  if (r.error) fail("flyctl isn't installed or isn't on PATH. See https://fly.io/docs/flyctl/install/");
  if (r.status !== 0 && !ok) fail(`that command failed (exit ${r.status}). Fix it and run this again.`);
  return r.status === 0;
}

function load() {
  if (!fs.existsSync(ENV_FILE)) fail("no .env.own.local yet. Run: node scripts/own-copy.mjs init");
  let text = fs.readFileSync(ENV_FILE, "utf8");
  // Made once and kept: a new POSITION_SECRET would break shared links, a new password would lock out Redis.
  for (const k of ["POSITION_SECRET", "BOT_SECRET", "REDIS_PASSWORD"]) {
    if (parseEnv(text)[k]) continue;
    const line = `${k}=${randomBytes(24).toString("hex")}`;
    text = new RegExp(`^${k}=.*$`, "m").test(text) ? text.replace(new RegExp(`^${k}=.*$`, "m"), line) : `${text.trimEnd()}\n${line}\n`;
    fs.writeFileSync(ENV_FILE, text, { mode: 0o600 });
  }
  const c = parseEnv(text);
  const bad = problems(c);
  if (bad.length) fail(`fix these in .env.own.local:\n  - ${bad.join("\n  - ")}`);
  for (const [f, toml] of Object.entries(configs(c, (p) => fs.readFileSync(at(p), "utf8")))) fs.writeFileSync(at(f), toml);
  return c;
}

function main() {
  const [cmd, only] = process.argv.slice(2);
  if (cmd === "init") {
    if (fs.existsSync(ENV_FILE)) fail(".env.own.local is already there. Edit it, or delete it to start again.");
    fs.writeFileSync(ENV_FILE, TEMPLATE, { mode: 0o600 });
    console.log("Wrote .env.own.local. Fill it in, then run: node scripts/own-copy.mjs check");
    return;
  }
  if (!["check", "setup", "deploy"].includes(cmd)) fail("use init, check, setup or deploy (see the top of this file).");
  const c = load();
  const app = c.APP_NAME, region = "iad"; // next to MagicBlock's oracle
  console.log(`Ready: ${app}, ${app}-bot, ${app}-redis at ${c.BASE_URL || `https://${app}.fly.dev`}. Bot @${c.BOT_HANDLE}, ${c.DRY_RUN === "1" ? "dry run (posts nothing)" : "LIVE (posts on X)"}. Real money ${c.REAL_TAIL === "1" ? "ON" : "off"}.`);
  if (cmd === "setup") {
    for (const a of [app, `${app}-bot`, `${app}-redis`]) fly(["apps", "create", a, "--org", c.FLY_ORG || "personal"]);
    fly(["volumes", "create", "redis_data", "--app", `${app}-redis`, "--region", region, "--size", "1", "--yes"]);
    fly(["volumes", "create", "bot_state", "--app", `${app}-bot`, "--region", region, "--size", "1", "--yes"]);
  }
  if (cmd === "setup" || cmd === "deploy") {
    for (const [a, kv] of Object.entries(secrets(c))) fly(["secrets", "import", "--stage", "--app", a], { input: Object.entries(kv).map(([k, v]) => `${k}=${v}\n`).join("") });
  }
  if (cmd === "deploy") {
    const steps = {
      redis: () => fly(["deploy", "--config", "fly.own.toml", "--ha=false"], { cwd: at("redis") }),
      web: () => fly(["deploy", ".", "--config", "fly.own.toml", "--ha=false"]),
      bot: () => fly(["deploy", ".", "--config", "bot/fly.own.toml", "--dockerfile", "bot/Dockerfile", "--ha=false"]),
    };
    if (only && !steps[only]) fail("deploy redis, web or bot.");
    for (const s of only ? [only] : Object.keys(steps)) steps[s]();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
