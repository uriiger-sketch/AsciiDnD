#!/usr/bin/env bash
# Renders the same twelve scenes every time, for comparing looks: tour shots and game moments.
#   scripts/gallery.sh <out-dir> [width] [height]
set -u
out=${1:-shots/gallery}; w=${2:-1280}; h=${3:-720}
mkdir -p "$out"
cd "$(dirname "$0")/.."
for s in sundown ride main camp falls storm noon tipis dust moon; do
  node scripts/shot.cjs "$out/$s.png" "shot=$s&ui=0" "$w" "$h" 3 1 2>&1 | grep -E '"err"|pageerror|ERROR' | sed "s/^/$s: /"
done
node scripts/stage.cjs 8 "$out/fight-noon.png" "$w" "$h" 4 2>&1 | tail -1 | sed 's/^/stage 8: /'
node scripts/stage.cjs 16 "$out/fight-boss.png" "$w" "$h" 10 "" 3 2>&1 | tail -1 | sed 's/^/stage 16: /'
