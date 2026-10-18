"use client";
// X avatar for a handle, falling back to initials when there isn't one.
import { useState } from "react";

export default function Avatar({ handle, size = 60 }: { handle: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  const initials = handle.slice(0, 2).toUpperCase();
  return (
    <div className="avatar" style={{ width: size, height: size, fontSize: size * 0.33 }} aria-hidden="true">
      {failed ? initials : <img src={`https://unavatar.io/x/${encodeURIComponent(handle)}?fallback=false`} alt="" onError={() => setFailed(true)} />}
    </div>
  );
}
