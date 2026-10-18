import type { Metadata } from "next";
import Link from "next/link";
import Nav from "@/components/Nav";
import { SOURCE_NAME as SRC } from "@/lib/prices";

export const metadata: Metadata = { title: "Terms | xPerp", description: "What xPerp is, what it isn't, and how fees work when real money is involved." };

const BOT = process.env.NEXT_PUBLIC_BOT_HANDLE ?? "xPerpBot";

export default function Terms() {
  return (
    <main className="wrap terms">
      <Nav />
      <h1>Terms, in plain words</h1>
      <p className="lede">Short on purpose. If something here is unclear, ask on X before you use the site.</p>

      <h2>What xPerp is</h2>
      <p>xPerp turns a tweet like <b>@{BOT} long BTC 20x tp 90k sl 75k</b> into a paper position: a simulated perpetual trade graded against real market prices from {SRC}. A paper position involves no money, no wallet and no counterparty. It exists so that calls can be checked later.</p>

      <h2>What xPerp is not</h2>
      <ul>
        <li>Not financial advice. Calls are posted by other users. A good record is not a prediction.</li>
        <li>Not a broker, exchange or custodian. xPerp never holds your funds.</li>
        <li>Not a guarantee of accuracy. Prices come from third parties and can lag, gap or be wrong; outcomes are settled by the rules on the <Link href="/#rules">home page</Link> and are final.</li>
      </ul>

      <h2>Verified and unverified calls</h2>
      <p>A call tweeted at @{BOT} is tied to the X account that posted it. A call opened on this site with a typed handle is not verified and does not count toward rankings. We may remove calls that abuse the service.</p>

      <h2>Real-money tailing (when it is switched on)</h2>
      <p>If xPerp offers a way to copy a call with real money, the trade is placed by <b>you</b>, from <b>your own wallet</b>, on a third-party venue, and you sign every transaction yourself. xPerp adds a small fee on top of the venue's fee; the amount is shown before you sign. Part of that fee is credited to the caller whose call you copied. Leveraged trading can lose your entire margin quickly; only trade what you can afford to lose, and check that it is legal where you live.</p>

      <h2>Fee share for callers</h2>
      <p>Callers earn a share of xPerp's fee on real-money tails of their calls, computed on distinct wallets and tails above a minimum size. Self-tailing, wash tails and other farming forfeit the share. Earnings and payouts are listed on the caller's page.</p>

      <h2>Data</h2>
      <p>We store the calls, their outcomes, public X handles and, for real-money tails, wallet addresses and transaction signatures. Nothing else. No passwords, no private keys, ever.</p>

      <h2>Changes</h2>
      <p>These terms may change as the product does. The date below moves when they do.</p>
      <p className="muted" style={{ fontSize: 12 }}>Last updated 18 October 2026. Source code: <a href="https://github.com/Adeolu05/xperp-paper" target="_blank" rel="noreferrer">github.com/Adeolu05/xperp-paper</a>.</p>
    </main>
  );
}
