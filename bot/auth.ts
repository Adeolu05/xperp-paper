// One-off: let a DIFFERENT X account (e.g. @xPerpBot) authorize this app, so the bot
// posts as that account while the app itself stays on the developer's account.
//
//   cd bot && npm run auth
//
// Needs X_API_KEY + X_API_SECRET in bot/.env (the app owner's consumer keys).
// Prints a link → open it in a browser logged in as the account that should post →
// X shows a 7-digit PIN → paste it here → copy the two printed lines into bot/.env.
//
// The app's "User authentication settings" must have OAuth 1.0a turned on with
// "Read and write" permissions (same requirement as the normal access token).

import { TwitterApi } from "twitter-api-v2";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
loadEnv(path.join(here, ".env"));
loadEnv(path.join(here, "..", ".env")); // keys kept in the repo root .env work too; bot/.env wins

const appKey = process.env.X_API_KEY;
const appSecret = process.env.X_API_SECRET;
if (!appKey || !appSecret) {
  console.error("Put X_API_KEY and X_API_SECRET in bot/.env first (the app's Consumer Keys).");
  process.exit(1);
}

const client = new TwitterApi({ appKey, appSecret });
let link: Awaited<ReturnType<typeof client.generateAuthLink>>;
try {
  link = await client.generateAuthLink("oob", { linkMode: "authorize" });
} catch (e) {
  const err = e as Error & { code?: number; data?: unknown };
  console.error("Couldn't start authorization:", err.code ?? "", err.message);
  if (err.code === 401 || err.code === 403) console.error("API Key/Secret look wrong, or the app has no OAuth 1.0a 'User authentication settings' yet.");
  else console.error("Is this machine online? api.x.com must be reachable.");
  process.exit(1);
}

console.log("\n1. Open this link in a browser where you are logged in as the account that should post:\n");
console.log("   " + link.url + "\n");
console.log("2. Click Authorize app. X shows a PIN.\n");

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const pin = (await rl.question("3. Paste the PIN here: ")).trim();
rl.close();

try {
  const tmp = new TwitterApi({ appKey, appSecret, accessToken: link.oauth_token, accessSecret: link.oauth_token_secret });
  const { accessToken, accessSecret, screenName } = await tmp.login(pin);
  console.log(`\nAuthorized as @${screenName}. Put these two lines in bot/.env (replace the old ones):\n`);
  console.log(`X_ACCESS_TOKEN=${accessToken}`);
  console.log(`X_ACCESS_SECRET=${accessSecret}\n`);
} catch (e) {
  console.error("\nAuthorization failed:", (e as Error).message);
  console.error("Check the PIN, and that the app has OAuth 1.0a enabled with Read and write permissions.");
  process.exit(1);
}

function loadEnv(file: string) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
