#!/usr/bin/env bash
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
tree=${RPG_SITE_TREE:-$ROOT/.work/tree}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

fail() {
    echo "test.sh: FAIL: $*" >&2
    exit 1
}

wiki=$tmp/wiki
"$ROOT/tests/starter-wiki.sh" "$wiki"

echo "== the starter theme builds the synthetic wiki"
"$ROOT/build.sh" "$wiki" --tree "$tree" --out "$tmp/public"
for page in index.html "01-Sessions/Session-1---The-Road.html" 02-People/Party/Ana.html 03-Locations/Harbor.html \
    static/contentIndex.json sitemap.xml; do
    [[ -s $tmp/public/$page ]] || fail "$page was not built"
done
grep -q 'Test Campaign' "$tmp/public/index.html" || fail "index.html: no site title"
grep -q 'class="ootd-card-title">Ana<' "$tmp/public/index.html" || fail "index.html: the home page lists no party card for Ana"
grep -q 'href="../02-People/Party/Ana"' "$tmp/public/01-Sessions/Session-1---The-Road.html" || fail "wikilink to Ana not resolved"
grep -q 'class="callout quote ootd-voice' "$tmp/public/01-Sessions/Session-1---The-Road.html" || fail "no QuoteBubbles speech bubble"

echo "== refuses a wiki that holds site code"
mkdir -p "$wiki/quartz/util"
echo 'export {}' >"$wiki/quartz/util/path.ts"
if "$ROOT/build.sh" "$wiki" --tree "$tree" --check-only 2>"$tmp/err"; then
    fail "a wiki with quartz/util/path.ts was accepted"
fi
grep -q 'quartz/util/path.ts' "$tmp/err" || fail "the refusal does not name the file"
"$ROOT/build.sh" "$wiki" --tree "$tree" --check-only --ignore-site-code >/dev/null

echo "== refuses a non-empty --tree that is not a build tree"
mkdir -p "$tmp/other"
touch "$tmp/other/keep"
if "$ROOT/build.sh" "$wiki" --tree "$tmp/other" --check-only 2>/dev/null; then
    fail "a foreign --tree was accepted"
fi
[[ -f $tmp/other/keep ]] || fail "a foreign --tree was cleared"

echo "== refuses an --out that holds the wiki"
if "$ROOT/build.sh" "$wiki" --tree "$tree" --out "$tmp" --check-only 2>/dev/null; then
    fail "--out above the wiki was accepted"
fi

echo "== Quartz tests (core with shared over it)"
cd "$tree"
mapfile -t tests < <(find quartz -name '*.test.ts' | LC_ALL=C sort)
[[ ${#tests[@]} -gt 0 ]] || fail "no *.test.ts in the build tree"
node_modules/.bin/tsx --test "${tests[@]}"
