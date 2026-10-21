"use client";
// The hero section. It renders as plain HTML with a flat CSS sign; once the browser is idle it loads
// the WebGL scene (three.js, a separate chunk) and swaps the flat sign for the glass one.
import { useEffect, useRef, useState } from "react";

const FIELD = "#030303";

export default function SignStage({ children }: { children: React.ReactNode }) {
  const host = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [on, setOn] = useState(false);

  useEffect(() => {
    let dead = false;
    let stop: (() => void) | undefined;
    const go = async () => {
      const h = host.current, c = canvas.current;
      const slot = h?.querySelector<HTMLElement>(".sign-box");
      if (!h || !c || !slot || dead) return;
      try {
        const { start } = await import("./signScene");
        if (dead) return;
        const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
        const s = await start({ host: h, canvas: c, slot, text: "xperp", field: FIELD, reduced, onReady: () => { if (!dead) setOn(true); } });
        if (dead) s();
        else stop = s;
      } catch {
        // No WebGL (or the font didn't load): the CSS sign stays.
      }
    };
    const idle = typeof requestIdleCallback === "function" ? requestIdleCallback(go, { timeout: 1500 }) : window.setTimeout(go, 300);
    return () => {
      dead = true;
      if (typeof cancelIdleCallback === "function") cancelIdleCallback(idle);
      else clearTimeout(idle);
      stop?.();
    };
  }, []);

  return (
    <section ref={host} className={`hero${on ? " gl-on" : ""}`}>
      <canvas ref={canvas} className="hero-gl" aria-hidden="true" />
      {children}
    </section>
  );
}
