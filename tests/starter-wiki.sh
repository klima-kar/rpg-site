#!/usr/bin/env bash
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
out=${1:?usage: tests/starter-wiki.sh OUT_DIR (the synthetic wiki with the starter theme)}
[[ ! -e $out || -z $(ls -A "$out") ]] || { echo "starter-wiki.sh: $out is not empty" >&2; exit 1; }
mkdir -p "$out"
cp -r "$ROOT/tests/wiki/." "$out/"
cp -r "$ROOT/theme/." "$out/"
sed -i -e 's/@@NAME@@/Test Campaign/' -e 's/@@LOCALE@@/en-US/' -e 's/@@BASE_HOST@@/test.example.com/' \
    -e 's/@@HOME_PARTY@@/Party/' -e 's/@@HOME_SECTIONS@@/Sections/' \
    "$out/quartz.config.ts" "$out/quartz.layout.ts"
if grep -n '@@' "$out/quartz.config.ts" "$out/quartz.layout.ts"; then
    echo "starter-wiki.sh: theme placeholders left unfilled (fill a new one here and in rpg-tools new-campaign)" >&2
    exit 1
fi
