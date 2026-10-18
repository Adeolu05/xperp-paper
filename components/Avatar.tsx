"use client";
// X avatar for a handle. Initials show until the image has actually loaded; on failure they stay.
import { useState } from "react";

export default function Avatar({ handle, size = 60 }: { handle: string; size?: number }) {
  const [state, setState] = useState<"loading" | "ok" | "failed">("loading");
  const initials = handle.slice(0, 2).toUpperCase();
  return (
    <div className="avatar" style={{ width: size, height: size, fontSize: size * 0.33 }} aria-hidden="true">
      <span className="avatar-init">{initials}</span>
      {state !== "failed" && (
        <img
          src={`https://unavatar.io/x/${encodeURIComponent(handle)}?fallback=false`}
          alt=""
          style={{ opacity: state === "ok" ? 1 : 0 }}
          onLoad={() => setState("ok")}
          onError={() => setState("failed")}
        />
      )}
    </div>
  );
}
