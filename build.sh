#!/usr/bin/env bash
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
THEME_REQUIRED=(quartz.config.ts quartz.layout.ts site.json quartz/components/styles/theme.scss)
THEME_OPTIONAL_FILES=(quartz/styles/custom.scss)
THEME_OPTIONAL_DIRS=(quartz/static)
EMOJIMAP=quartz/util/emojimap.json
TREE_MARK=.rpg-site-tree

usage() {
    cat <<'EOF'
Usage: build.sh WIKI [--out DIR] [--tree DIR] [--check-only | --no-check] [--ignore-site-code] [-- QUARTZ_ARGS...]

Builds a campaign wiki with this repo's Quartz: core/, then shared/ and i18n/, then the wiki's
theme (quartz.config.ts, quartz.layout.ts, site.json, quartz/components/styles/theme.scss,
quartz/styles/custom.scss, quartz/static/), with the content from WIKI/content.

  --out DIR      output folder (default: WIKI/public)
  --tree DIR     build tree with its node_modules, reused between runs; must be empty or an
                 earlier build tree (default: $RPG_SITE_TREE or .work/tree in this repo)
  --check-only   lay out the tree, install, typecheck and format-check the theme; no build
  --no-check     build without the typecheck and the format check (a rebuild of code they already passed)
  --ignore-site-code
                 warn about, instead of refusing, a wiki that still holds a synced copy of the
                 site code (only its theme is used either way)
  QUARTZ_ARGS    passed to `quartz build` (e.g. --serve --port 8080)

Encoded images are shared by all build trees through ~/.cache/rpg-site/images
(RPG_SITE_SHARED_IMAGES names another folder, empty turns it off).
EOF
}

die() {
    echo "build.sh: $*" >&2
    exit 1
}

wiki="" out="" tree="${RPG_SITE_TREE:-$ROOT/.work/tree}" check_only=false check=true ignore_site_code=false quartz_args=()
while [[ $# -gt 0 ]]; do
    case $1 in
        --out) [[ $# -ge 2 ]] || { usage >&2; exit 2; }; out=$2; shift 2 ;;
        --tree) [[ $# -ge 2 ]] || { usage >&2; exit 2; }; tree=$2; shift 2 ;;
        --check-only) check_only=true; shift ;;
        --no-check) check=false; shift ;;
        --ignore-site-code) ignore_site_code=true; shift ;;
        -h | --help) usage; exit 0 ;;
        --) shift; quartz_args=("$@"); break ;;
        -*) usage >&2; exit 2 ;;
        *) [[ -z $wiki ]] || { usage >&2; exit 2; }; wiki=$1; shift ;;
    esac
done
[[ -n $wiki ]] || { usage >&2; exit 2; }
[[ $check_only == false || $check == true ]] || { usage >&2; exit 2; }
[[ -d $wiki/content ]] || die "$wiki/content is missing"
wiki=$(cd "$wiki" && pwd)
out=${out:-$wiki/public}
mkdir -p "$tree"
tree=$(cd "$tree" && pwd)
out=$(realpath -m -- "$out")

upstream_field() { sed -n "s/^$1: *//p" "$ROOT/UPSTREAM"; }

is_within() {
    [[ $2 == / || $1 == "$2" || $1 == "$2"/* ]]
}

check_out() {
    local dir protected=()
    for dir in "$wiki" "$tree" "$ROOT"; do
        protected+=("$(realpath -m -- "$dir")")
    done
    for dir in "${protected[@]}"; do
        if is_within "$dir" "$out"; then
            die "--out $out would delete $dir (quartz build empties it)"
        fi
    done
    [[ $out != "${protected[0]}/public" ]] || return 0
    for dir in "${protected[@]}"; do
        if is_within "$out" "$dir"; then
            die "--out $out is inside $dir (quartz build empties it)"
        fi
    done
}

check_tree() {
    case "$wiki/" in "$tree/"*) die "--tree $tree holds the wiki" ;; esac
    case "$ROOT/" in "$tree/"*) die "--tree $tree holds rpg-site" ;; esac
    case "$tree/" in "$wiki/content/"*) die "--tree $tree is inside the wiki's content" ;; esac
    if [[ ! -f $tree/$TREE_MARK && -n $(ls -A "$tree") ]]; then
        die "--tree $tree is not empty and not a build tree"
    fi
}

check_theme() {
    local rel
    for rel in "${THEME_REQUIRED[@]}"; do
        [[ -f $wiki/$rel ]] || die "$wiki/$rel is missing: the wiki's theme must provide it"
    done
}

check_no_site_code() {
    [[ -d $wiki/quartz ]] || return 0
    local stray
    stray=$(cd "$wiki" && find quartz -type f \
        -not -path '*/.quartz-cache/*' -not -path '*/node_modules/*' \
        -not -path 'quartz/static/*' \
        -not -path quartz/styles/custom.scss \
        -not -path quartz/components/styles/theme.scss | LC_ALL=C sort)
    [[ -n $stray ]] || return 0
    if [[ $ignore_site_code == true ]]; then
        echo "build.sh: ignoring $(wc -l <<<"$stray") files of site code in the wiki (only its theme is used)" >&2
        return 0
    fi
    die "the wiki holds site code, which belongs in rpg-site (delete it or move it here):
$stray"
}

theme_files() {
    local rel dir
    for rel in "${THEME_REQUIRED[@]}" "${THEME_OPTIONAL_FILES[@]}"; do
        [[ ! -f $wiki/$rel ]] || echo "$rel"
    done
    for dir in "${THEME_OPTIONAL_DIRS[@]}"; do
        [[ ! -d $wiki/$dir ]] || (cd "$wiki" && find "$dir" -type f | LC_ALL=C sort)
    done
}

clear_tree() {
    find "$tree" -mindepth 1 -maxdepth 1 "$@" -exec rm -rf {} +
    touch "$tree/$TREE_MARK"
}

install_deps() {
    local lock_sha stamp=$tree/node_modules/.rpg-site-lock
    lock_sha=$(sha256sum "$ROOT/core/package-lock.json" | cut -d' ' -f1)
    if [[ -d $tree/node_modules && $(cat "$stamp" 2>/dev/null) == "$lock_sha" ]]; then
        echo "dependencies: up to date"
        return
    fi
    clear_tree
    cp "$ROOT/core/package.json" "$ROOT/core/package-lock.json" "$tree/"
    (cd "$tree" && npm ci --no-audit --no-fund --loglevel=error)
    echo "$lock_sha" >"$stamp"
}

keep_fonts() {
    local fonts
    fonts=node_modules/.rpg-site-fonts/$(sha256sum "$tree/quartz/util/og.tsx" | cut -d' ' -f1)
    mkdir -p "$tree/$fonts" "$tree/quartz/.quartz-cache"
    ln -s "../../$fonts" "$tree/quartz/.quartz-cache/fonts"
}

emojimap() {
    local pin sha cache part
    pin=$(upstream_field commit)
    sha=$(upstream_field emojimap-sha256)
    cache=${XDG_CACHE_HOME:-$HOME/.cache}/rpg-site/emojimap-$pin.json
    if [[ ! -f $cache ]] || ! echo "$sha  $cache" | sha256sum --quiet -c - 2>/dev/null; then
        part=$cache.part.$$
        mkdir -p "$(dirname "$cache")"
        curl -fsSL --retry 7 --retry-all-errors --retry-max-time 120 --connect-timeout 10 --speed-time 15 -o "$part" \
            "https://raw.githubusercontent.com/jackyzha0/quartz/$pin/$EMOJIMAP"
        if ! echo "$sha  $part" | sha256sum --quiet -c -; then
            rm -f "$part"
            die "$EMOJIMAP from upstream $pin: sha256 mismatch"
        fi
        mv "$part" "$cache"
    fi
    cp "$cache" "$tree/$EMOJIMAP"
}

share_images() {
    local store code
    if [[ -z ${RPG_SITE_SHARED_IMAGES+set} ]]; then
        store=${XDG_CACHE_HOME:-$HOME/.cache}/rpg-site/images
        # WHY: an image's key does not cover all the code that makes it, so only trees with the same code share
        code=$(cd "$ROOT" && { echo build.sh; echo core/package-lock.json; grep -rl keptImage core/quartz shared; } |
            LC_ALL=C sort | xargs sha256sum | sha256sum | cut -c1-16)
        [[ ! -d $store ]] || find "$store" -mindepth 1 -mtime +30 \( -type f -o -empty \) -delete || true
        RPG_SITE_SHARED_IMAGES=$store/$code
    fi
    [[ -z $RPG_SITE_SHARED_IMAGES ]] || RPG_SITE_SHARED_IMAGES=$(realpath -m -- "$RPG_SITE_SHARED_IMAGES")
    export RPG_SITE_SHARED_IMAGES
}

lay_out_tree() {
    local rel
    clear_tree -not -name node_modules
    tar -C "$ROOT/core" --exclude=./node_modules -cf - . | tar -C "$tree" -xf -
    cp -r "$ROOT/shared/." "$tree/"
    cp -r "$ROOT/i18n" "$tree/i18n"
    for rel in "${theme[@]}"; do
        mkdir -p "$tree/$(dirname "$rel")"
        cp "$wiki/$rel" "$tree/$rel"
    done
    emojimap
    keep_fonts
}

check_tree
check_out
check_theme
check_no_site_code
mapfile -t theme < <(theme_files)
mapfile -t formatted < <(printf '%s\n' "${theme[@]}" | grep -E '\.(ts|tsx|scss|json)$')
install_deps
lay_out_tree
if [[ $check == true ]]; then
    echo "typecheck"
    (cd "$tree" && node_modules/.bin/tsc --noEmit)
    echo "format check: the wiki's theme"
    (cd "$tree" && node_modules/.bin/prettier --config "$ROOT/.prettierrc" --check "${formatted[@]}")
fi
if [[ $check_only == true ]]; then
    exit 0
fi
mkdir -p "$(dirname "$out")"
share_images
cd "$tree"
exec node quartz/bootstrap-cli.mjs build -d "$wiki/content" -o "$out" "${quartz_args[@]}"
