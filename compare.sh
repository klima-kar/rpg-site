#!/usr/bin/env bash
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

usage() {
    cat <<'EOF'
Usage: compare.sh WIKI [REF]

Builds WIKI with this checkout, uncommitted changes included, and with the commit it branched from
REF at (default: origin/main), both at once, and compares the two sites with compare-builds.py.
Exit 0: identical, 1: different, 2: usage, 3: a build failed.

The sites stay in .work/compare/before and .work/compare/after. The build trees stay too, so the next
comparison installs and encodes only what changed.
EOF
}

die() {
    echo "compare.sh: $1" >&2
    exit "$2"
}

[[ $# -ge 1 && $# -le 2 && $1 != -* ]] || { usage >&2; exit 2; }
[[ -d $1/content ]] || die "$1/content is missing" 2
wiki=$(cd "$1" && pwd)
base=$(git -C "$ROOT" merge-base "${2:-origin/main}" HEAD) || die "no common commit with ${2:-origin/main}" 2
work=$ROOT/.work/compare
mkdir -p "$work"
exec 9>"$work/lock"
flock -n 9 || die "another comparison is running in $work" 2

rm -rf "$work/base" "$work/new"
mkdir "$work/base" "$work/new"
git -C "$ROOT" archive "$base" | tar -x -C "$work/base"
# WHY: build.sh refuses to write a site inside the rpg-site it runs from
tar -C "$ROOT" --exclude=node_modules -cf - build.sh UPSTREAM .prettierrc core shared i18n | tar -x -C "$work/new"

# WHY: an image's key does not cover all the code that makes it, so a tree never keeps images over a change of that code
tree_of() {
    local code
    code=$(cd "$1" && { echo build.sh; echo core/package-lock.json; grep -rl keptImage core/quartz shared || true; } |
        LC_ALL=C sort | xargs sha256sum | sha256sum | cut -c1-16)
    echo "$work/tree-$2-$code"
}
before=$(tree_of "$work/base" before) after=$(tree_of "$work/new" after)
for tree in "$work"/tree-*; do
    [[ $tree == "$before" || $tree == "$after" ]] || rm -rf "$tree"
done
# WHY: hard links save the installation; build.sh replaces files, never writes into them, and installs again for another lock file
usual=${RPG_SITE_TREE:-$ROOT/.work/tree}
for tree in "$before" "$after"; do
    [[ ! -d $tree && -f $usual/.rpg-site-tree && -d $usual/node_modules ]] || continue
    cp -al "$usual" "$tree" 2>/dev/null || rm -rf "$tree"
    rm -rf "$tree/node_modules/.rpg-site-images"
done

# WHY: a folder named by the caller would be shared by both sides, whatever code made its images
[[ -z ${RPG_SITE_SHARED_IMAGES:-} ]] || unset RPG_SITE_SHARED_IMAGES

build() {
    "$1/build.sh" "$wiki" --tree "$2" --out "$work/$3" --ignore-site-code --no-check >"$work/$3.log" 2>&1
}
echo "building $wiki with ${base:0:7} and with this checkout"
build "$work/base" "$before" before &
failed=()
build "$work/new" "$after" after || failed+=(after)
wait $! || failed+=(before)
if ((${#failed[@]} > 0)); then
    for side in "${failed[@]}"; do
        echo "== $side: the build failed, the end of $work/$side.log"
        tail -20 "$work/$side.log"
    done
    exit 3
fi
python3 "$ROOT/compare-builds.py" "$work/before" "$work/after"
