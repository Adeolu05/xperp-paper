#!/bin/sh
# Draw PnL card art with Codex's image tool: one image per prompt file, saved as <out>/<name>.png.
#   scripts/pnl-art/gen.sh <out-dir> moon-win-1 moon-liq-2 ...   (no names: all of them)
# Needs the codex CLI signed in. Then crop them into assets/pnl with: node scripts/pnl-art/build.mjs <out-dir>
set -e
here=$(cd "$(dirname "$0")" && pwd)
out=${1:?usage: gen.sh <out-dir> [name...]}; shift
mkdir -p "$out"
[ $# -gt 0 ] || set -- moon-win-1 moon-win-2 moon-win-3 moon-win-4 moon-win-5 moon-loss-1 moon-loss-2 moon-loss-3 moon-liq-1 moon-liq-2
for n in "$@"; do
  # stdin closed, or codex waits for more prompt on it. Every piece draws MOONER from the reference picture.
  codex exec --skip-git-repo-check -s read-only "$(cat "$here/$n.txt")" -i "$here/mooner.jpg" < /dev/null > "$out/$n.log" 2>&1 || true
  sid=$(grep -m1 "session id:" "$out/$n.log" | awk '{print $3}')
  f=$(ls ~/.codex/generated_images/"$sid"/*.png 2>/dev/null | head -1)
  if [ -n "$f" ]; then cp "$f" "$out/$n.png"; echo "$n ok"; else echo "$n failed, see $out/$n.log"; fi
done
