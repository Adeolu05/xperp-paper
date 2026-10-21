import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import SignStage from "@/components/landing/SignStage";
import HeroMenu from "@/components/landing/HeroMenu";
import Hud from "@/components/landing/Hud";
import TryIt from "@/components/landing/TryIt";
import HowItWorks from "@/components/landing/HowItWorks";
import { SOURCE_NAME as SRC } from "@/lib/prices";
import { realReady } from "@/lib/realflags";

export const dynamic = "force-dynamic";
const BOT = process.env.NEXT_PUBLIC_BOT_HANDLE ?? "xPerpBot";
// Title, description and share image come from the layout defaults.
export const metadata: Metadata = {};

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function Landing({ searchParams }: Props) {
  // Old cards linked Tail/Fade to the root. Keep those buttons working.
  const q = await searchParams;
  if (q.tail || q.fade) redirect(`/trade?${q.tail ? `tail=${encodeURIComponent(String(q.tail))}` : `fade=${encodeURIComponent(String(q.fade))}`}`);

  return (
    <main className="land">
      <SignStage>
        {/* The grid: these mark where the vertical hairlines fall. The WebGL field draws them from here. */}
        <div className="hero-lines" aria-hidden="true"><i data-gx /><i data-gx /><i data-gx /><i data-gx /><i data-gx /></div>
        <HeroMenu />
        <div className="hero-top mono" data-gy>
          <p className="hero-facts">Perp calls on X<br />{SRC} prices, tick by tick<br />{realReady() ? "Sign in with X or a Solana wallet" : "Tweet a call, no sign-up"}</p>
          <p className="hero-blurb">Tweet a long or short at @{BOT}. It opens the call at the live price and replies with a card that stays live in the post.</p>
        </div>
        <div className="hero-sign" data-gy>
          <div className="sign-slot">
            <div className="sign-box">
              <div className="sign-art" role="img" aria-label="xperp"><span className="sign-word" aria-hidden="true">xperp</span></div>
              <a className="sign-by" href="https://mooner.family" target="_blank" rel="noreferrer">Powered by <b>Mooner</b></a>
            </div>
          </div>
        </div>
        <div className="hero-foot" data-gy>
          <div className="hero-say">
            <h1>Tweet your conviction. Let everyone watch it play out.</h1>
            <p className="hero-links"><Link className="btn" href="/trade">Open a call</Link><a className="btn ghost" href="#how">How it works</a></p>
          </div>
          <TryIt />
        </div>
        <Hud />
      </SignStage>

      <HowItWorks src={SRC} />

      <footer className="foot mono">
        <span>xPerp. Calls graded on {SRC} prices. Not advice, not custody, not a broker.</span>
        <span><Link href="/rules">Rules</Link> · <Link href="/terms">Terms</Link> · <a href="https://github.com/Adeolu05/xperp-paper" target="_blank" rel="noreferrer">Source</a></span>
      </footer>
    </main>
  );
}
