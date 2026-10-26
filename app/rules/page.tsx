import type { Metadata } from "next";
import Nav from "@/components/Nav";
import { SOURCE_NAME as SRC } from "@/lib/prices";

export const metadata: Metadata = { title: "Rules | xPerp", description: "How every xPerp call is graded: entry, targets, liquidation, settlement, fees." };

const BOT = process.env.NEXT_PUBLIC_BOT_HANDLE ?? "xPerpBot";

export default function Rules() {
  const rows: [string, React.ReactNode][] = [
    ["Prices", `${SRC} price feeds, read from MagicBlock's oracle`],
    ["Entry", "the price at the second you call it, never editable"],
    ["Targets", "tp 3x or tp 200%: +200% on margin. sl 50%: -50%. A plain number is a price"],
    ["Liquidation", "1 ÷ leverage against you, less 0.27% and the borrow owed. 20x opens at -4.73% and creeps closer by the hour"],
    ["500x and up", "Jupiter YOLO: busts at exactly 1 ÷ leverage, wins follow its payout curve"],
    ["Settlement", `every ${SRC} update counts. Touch target: win. Touch stop: out`],
    ["Same minute", "target and stop both touched: stop wins"],
    ["Gaps", "price jumped past a level: fills at the open"],
    ["Stop past liq", "never fills, the liquidation does"],
    ["Close early", <>reply &quot;@{BOT} close&quot; or tap Close</>],
    ["Tail", "real money on Jupiter from your wallet, same setup, you pick the amount"],
    ["Tail on X", "reply \"tail\" under any call for the link"],
    ["Expiry", "nothing hit in 7 days: settles at market"],
    ["Return", "% of margin after fees. 20x and a 5% move: +95.9%. Floor -100%"],
    ["Fees", "Jupiter Perps' own, up to 250x: 0.07% of size to open, 0.07% to close, and hourly borrow at the rate Jupiter quoted when you called. The open fee comes out of the margin, so $100 at 10x is $993.05 of size. 500x and up: YOLO's 2% win fee and 0.002% close fee. Calls opened before fees came in paid none"],
    ["Ranked", "only calls tweeted at the bot"],
  ];
  return (
    <main className="wrap rules-page">
      <Nav />
      <h1>The rules, in full</h1>
      <p className="lede">Every call on the site is graded the same way, yours included. The code is <a href="https://github.com/Adeolu05/xperp-paper" target="_blank" rel="noreferrer">open</a>.</p>
      <div className="receipt">
        <div className="rc-head">
          <span className="rc-brand">xPerp</span>
          <strong className="rc-title">Graded the same way, every time</strong>
        </div>
        <dl>
          {rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        </dl>
        <div className="rc-total"><span>Hidden rules</span><b>0</b></div>
        <p className="rc-foot">Paper positions. Not advice, not custody, not a broker.</p>
      </div>
    </main>
  );
}
