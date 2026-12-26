import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
// @ts-expect-error: a plain .mjs script without types
import { configs, parseEnv, problems, secrets } from "../scripts/own-copy.mjs";

const read = (p: string) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const base = { APP_NAME: "mycopy", FLY_ORG: "personal", BASE_URL: "", BOT_HANDLE: "MyBot", X_API_KEY: "a", X_API_SECRET: "b", X_ACCESS_TOKEN: "c", X_ACCESS_SECRET: "d", DRY_RUN: "1", REAL_TAIL: "0", POSITION_SECRET: "p", BOT_SECRET: "s", REDIS_PASSWORD: "r" };

test("own copy: nothing of the original's names is left in the Fly settings", () => {
  for (const [file, toml] of Object.entries(configs(base, read) as Record<string, string>)) {
    const live = toml.split(/\r?\n/).map((l) => l.replace(/(^|\s)#.*$/, "")).join("\n");
    assert.doesNotMatch(live, /xperp\.app|xPerpBot|"xperp/, file);
  }
  assert.match(configs(base, read)["fly.own.toml"], /NEXT_PUBLIC_REAL_TAIL = "0"/);
  assert.match(configs(base, read)["bot/fly.own.toml"], /DRY_RUN = "1"/);
});

test("own copy: secrets never land in the Fly settings, and Redis uses this copy's name", () => {
  const c = { ...base, REAL_TAIL: "1", PRIVY_APP_ID: "pid", PRIVY_APP_SECRET: "PRIVSECRET", SOLANA_RPC_URL: "https://rpc/SECRETKEY", POSITION_SECRET: "POSSECRET", REDIS_PASSWORD: "REDSECRET", BOT_SECRET: "BOTSECRET", X_API_SECRET: "XSECRET" };
  const all = Object.values(configs(c, read)).join("\n");
  for (const s of ["PRIVSECRET", "SECRETKEY", "POSSECRET", "REDSECRET", "BOTSECRET", "XSECRET"]) assert.ok(!all.includes(s), s);
  assert.equal(secrets(c).mycopy.REDIS_URL, "redis://default:REDSECRET@mycopy-redis.internal:6379");
  assert.equal(secrets(base).mycopy.PRIVY_APP_SECRET, undefined);
});

test("own copy: bad settings are explained", () => {
  assert.deepEqual(problems(base), []);
  assert.ok(problems({ ...base, APP_NAME: "xperp" }).length);
  assert.ok(problems({ ...base, APP_NAME: "My Copy" }).length);
  assert.ok(problems({ ...base, BASE_URL: "https://x.com/path" }).length);
  assert.equal(problems({ ...base, REAL_TAIL: "1" }).length, 3);
  assert.equal(parseEnv('A="x=y"\r\nB= z \n# C=1').A, "x=y");
});
