#!/usr/bin/env bash
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
tree=${RPG_SITE_TREE:-$ROOT/.work/tree}
tmp=$(mktemp -d)
trees=""
export RPG_SITE_SHARED_IMAGES=
declare -A pids=()
watcher=""
stop_watcher() {
    [[ -n $watcher ]] || return 0
    kill "$watcher" 2>/dev/null || true
    wait "$watcher" 2>/dev/null || true
    watcher=""
}
stop_parts() {
    local pid
    for pid in "${pids[@]}"; do
        kill -- "-$pid" 2>/dev/null || true
    done
    wait
    rm -rf "$tmp" ${trees:+"$trees"}
}
trap stop_parts EXIT

fail() {
    echo "test.sh: FAIL: $*" >&2
    exit 1
}

edit_site_json() {
    python3 -c 'import json, sys; path = sys.argv[1]; site = json.load(open(path)); site.update(json.loads(sys.argv[2])); open(path, "w").write(json.dumps(site, ensure_ascii=False, indent=2) + "\n")' "$@"
}

images_in() {
    find "$1" -type f -printf '%f %i\n' | LC_ALL=C sort
}

part_site() {
    echo "== the starter theme builds the synthetic wiki"
    "$ROOT/build.sh" "$wiki" --tree "$tree" --out "$tmp/public"
    for page in index.html "01-Sessions/Session-1---The-Road.html" 02-People/Party/Ana.html 03-Locations/Harbor.html \
        static/contentIndex.json static/searchText.json sitemap.xml; do
        [[ -s $tmp/public/$page ]] || fail "$page was not built"
    done
    grep -qF '&amp;display=swap" media="print" fetchpriority="high" data-persist="true" ONLOAD="' "$tmp/public/index.html" ||
        fail "index.html: Google Fonts' stylesheet blocks the first paint"
    grep -q 'Test Campaign' "$tmp/public/index.html" || fail "index.html: no site title"
    grep -q 'class="rpg-card-title">Ana<' "$tmp/public/index.html" || fail "index.html: the home page lists no party card for Ana"
    grep -q 'href="../02-People/Party/Ana"' "$tmp/public/01-Sessions/Session-1---The-Road.html" || fail "wikilink to Ana not resolved"
    grep -q 'class="callout quote rpg-voice' "$tmp/public/01-Sessions/Session-1---The-Road.html" || fail "no QuoteBubbles speech bubble"
    observatory=$tmp/public/03-Locations/Observatory.html
    [[ -s $observatory ]] || fail "03-Locations/Observatory.html was not built"
    grep -qF 'The tide follows <span class="katex"><span class="katex-html"' "$observatory" ||
        fail "Observatory.html: the inline formula was not rendered by KaTeX"
    grep -qF '<span class="katex-display"><span class="katex"><span class="katex-html"' "$observatory" ||
        fail "Observatory.html: the block formula was not rendered by KaTeX"
    sed -n '/<article[ >]/,/<\/article>/p' "$observatory" >"$tmp/observatory-article"
    grep -qF 'The tide follows' "$tmp/observatory-article" || fail "Observatory.html: no article text"
    ! grep -qE 'katex-error|\$|\\frac|\\sin' "$tmp/observatory-article" || fail "Observatory.html: a formula was left as TeX source"
    grep -qF '/katex.min.css" media="print" fetchpriority="high" ONLOAD="' "$tmp/observatory-article" ||
        fail "Observatory.html: the article does not carry a non-blocking stylesheet of its formulas (popovers and SPA navigation need it there)"
    grep -qF '#mermaid-container' "$tmp/public/index.css" || fail "index.css: no styles of the Mermaid diagrams"
    ! grep -qE '#mermaid-container *\{|sourceMappingURL' "$tmp/public/03-Locations/Harbor.html" ||
        fail "Harbor.html: carries the styles of the Mermaid diagrams, which belong in index.css"
    ! grep -qF 'cdn.jsdelivr.net' "$tmp/public/03-Locations/Harbor.html" || fail "Harbor.html: a page without formulas loads KaTeX"

    theatre=$tmp/public/03-Locations/Theatre.html
    for lazy in image.webm wikilink.webm song.mp3 programme.pdf youtube.com/embed/aaaaaaaaaaa raw.webm; do
        grep -oE '<(video|audio|iframe)[^>]*>' "$theatre" | grep -F "$lazy" | grep -qF 'loading="lazy"' ||
            fail "Theatre.html: $lazy is fetched before the reader comes near it"
    done
    grep -qE '<video[^>]* loading="lazy"[^>]*><source[^>]*source\.webm' "$theatre" || fail "Theatre.html: a <video> with <source> is not lazy"
    for own in eager.webm background.mp3; do
        grep -oE '<(video|audio)[^>]*>' "$theatre" | grep -F "$own" | grep -qvF 'loading=' ||
            fail "Theatre.html: $own should load the way its author wrote it"
    done

    echo "== the graph's renderer is a file of its own, addressed by its content"
    graph_hash=$(sha256sum "$tmp/public/graph.js" | cut -c1-8)
    grep -qF "graph.js?v=$graph_hash" "$tmp/public/postscript.js" || fail "postscript.js does not load this graph.js"
    (($(stat -c %s "$tmp/public/postscript.js") < 250000)) || fail "postscript.js holds the graph's renderer again"

    echo "== the repo's own contracts (layers, wiki.yml's callers, secrets)"
    RPG_SITE_TREE=$tree node --test "$ROOT/tests/repo.test.mjs"

    echo "== the text of the notes is in searchText.json, one note per line, and not in contentIndex.json"
    grep -q '^\["03-Locations/Observatory",".*The tide follows' "$tmp/public/static/searchText.json" ||
        fail "searchText.json: no line with the text of Observatory"
    grep -qF '"03-Locations/Observatory":{' "$tmp/public/static/contentIndex.json" || fail "contentIndex.json: no Observatory"
    ! grep -qF 'The tide follows' "$tmp/public/static/contentIndex.json" || fail "contentIndex.json holds the text of a note"

    echo "== interface strings come from i18n/<language>.yaml, site.json's strings override single keys"
    grep -qF '>Latest session<' "$tmp/public/index.html" || fail "index.html: no string from i18n/en.yaml"
    cp -r "$wiki" "$tmp/override-wiki"
    edit_site_json "$tmp/override-wiki/site.json" '{"strings": {"latest_session": "Newest chapter"}}'
    mkdir -p "$tmp/override-wiki/quartz/static"
    cp "$ROOT/tests/icon.svg" "$tmp/override-wiki/quartz/static/icon.svg"
    "$ROOT/build.sh" "$tmp/override-wiki" --tree "$tree" --no-check --out "$tmp/override" >/dev/null
    grep -qF '>Newest chapter<' "$tmp/override/index.html" || fail "index.html: the override from site.json is not used"
    grep -qF '>Read the recap →<' "$tmp/override/index.html" || fail "index.html: an override hid the other strings"

    echo "== the theme's icon.svg is drawn in the link-preview images"
    icon_centre=$(cd "$tree" && node -e '
    require("sharp")(process.argv[1]).extract({ left: 68, top: 68, width: 1, height: 1 }).removeAlpha().raw()
      .toBuffer().then((pixel) => console.log(pixel.join(" ")))
    ' "$tmp/override/03-Locations/Harbor-og-image.webp")
    read -r red green blue <<<"$icon_centre"
    ((red > 190 && green > 130 && green < 190 && blue < 100)) ||
        fail "Harbor-og-image.webp: the icon's centre is rgb($icon_centre), not the gold of tests/icon.svg"

    echo "== the link-preview image keeps its footer (date, reading time) inside the frame"
    footer_ink=$(cd "$tree" && node -e '
    require("sharp")(process.argv[1]).removeAlpha().greyscale().raw().toBuffer({ resolveWithObject: true }).then(({ data, info }) => {
      const background = data[5 * info.width + 5]
      let ink = 0
      for (let y = 550; y < 600; y++)
        for (let x = 40; x < 500; x++) if (Math.abs(data[y * info.width + x] - background) > 40) ink++
      console.log(ink)
    })
    ' "$tmp/override/03-Locations/Harbor-og-image.webp")
    ((footer_ink > 500)) ||
        fail "Harbor-og-image.webp: no date and reading time at the bottom ($footer_ink dark pixels), the layout overflows the image"
}

part_pages() {
    echo "== the card counter, yes/no metadata, the failed-navigation message and the empty search are in the wiki's language"
    cp -r "$wiki" "$tmp/words-wiki"
    sed -i '/Component.Graph()/d' "$tmp/words-wiki/quartz.layout.ts"
    printf -- '---\ncatalog: true\nalive: true\nretired: false\n---\n' >"$tmp/words-wiki/content/02-People/Everyone.md"
    for words in 'en|{shown} of {total}|Yes|No|No connection,|No results.' \
        'pl|{shown} z {total}|Tak|Nie|Brak połączenia,|Brak wyników.'; do
        IFS='|' read -r language counter yes no failed nothing <<<"$words"
        edit_site_json "$tmp/words-wiki/site.json" "{\"language\": \"$language\"}"
        "$ROOT/build.sh" "$tmp/words-wiki" --tree "$tree" --no-check --out "$tmp/words-$language" >/dev/null
        for want in "data-format=\"$counter\"" "class=\"field-value\">$yes<" "class=\"field-value\">$no<" \
            "class=\"navigation-failed\" role=\"alert\" hidden>$failed" "data-no-results=\"$nothing\""; do
            grep -qF -- "$want" "$tmp/words-$language/02-People/Everyone.html" || fail "Everyone.html ($language): no $want"
        done
    done

    echo "== a wiki without the graph gets no renderer"
    [[ -s $tmp/words-en/postscript.js && ! -e $tmp/words-en/graph.js ]] || fail "graph.js in a wiki without the graph"

    echo "== a string in neither i18n/ nor site.json fails the build and names both"
    cp -r "$wiki" "$tmp/xx-wiki"
    edit_site_json "$tmp/xx-wiki/site.json" '{"language": "xx"}'
    if "$ROOT/build.sh" "$tmp/xx-wiki" --tree "$tree" --no-check --out "$tmp/xx" >"$tmp/out" 2>&1; then
        fail "a wiki in a language without strings was built"
    fi
    grep -qE 'no interface string "[a-z_]+" for language "xx": neither rpg-site.s i18n/xx.yaml \(no such file\) nor "strings" in site.json has it' "$tmp/out" ||
        fail "the build error does not name the string, i18n/xx.yaml and site.json: $(tail -5 "$tmp/out")"

    echo "== a string in site.json that is not text fails the build"
    cp -r "$wiki" "$tmp/null-wiki"
    edit_site_json "$tmp/null-wiki/site.json" '{"strings": {"latest_session": null}}'
    if "$ROOT/build.sh" "$tmp/null-wiki" --tree "$tree" --no-check --out "$tmp/null" >"$tmp/out" 2>&1; then
        fail "a wiki with a null string in site.json was built"
    fi
    grep -qF '"strings" in site.json: interface string "latest_session" is null, not text' "$tmp/out" ||
        fail "the build error does not name the string that is not text: $(tail -5 "$tmp/out")"

    echo "== a folder page built from the note named like the folder knows its own address; fonts served by the wiki are woff2"
    cp -r "$wiki" "$tmp/twin-wiki"
    mkdir "$tmp/twin-wiki/content/03-Locations/Cave"
    echo 'A cave.' >"$tmp/twin-wiki/content/03-Locations/Cave.md"
    echo 'A lake.' >"$tmp/twin-wiki/content/03-Locations/Cave/Lake.md"
    sed -i -e 's/cdnCaching: true/cdnCaching: false/' -e 's/typography: {/&title: "Cinzel",/' "$tmp/twin-wiki/quartz.config.ts"
    "$ROOT/build.sh" "$tmp/twin-wiki" --tree "$tree" --no-check --out "$tmp/twin" >/dev/null
    for want in 'href="../../static/icon.png"' 'content="https://test.example.com/03-Locations/Cave/index"' \
        'content="https://test.example.com/03-Locations/Cave-og-image.webp"'; do
        grep -qF "$want" "$tmp/twin/03-Locations/Cave/index.html" || fail "03-Locations/Cave/index.html: no $want"
    done
    [[ -s $tmp/twin/03-Locations/Cave-og-image.webp ]] || fail "03-Locations/Cave-og-image.webp was not built"
    fonts=$(find "$tmp/twin/static/fonts" -type f -printf '%f\n')
    [[ -n $fonts && -z $(grep -v '\.woff2$' <<<"$fonts") ]] || fail "static/fonts holds other files than woff2: $fonts"
    grep -qF 'https://test.example.com/static/fonts/' "$tmp/twin/index.css" || fail "index.css does not use the wiki's own fonts"
    ! grep -qF 'fonts.gstatic.com' "$tmp/twin/index.css" || fail "index.css still loads fonts from Google"
}

part_history() {
    echo "== a page's date is its last commit's, merges aside; a file's own when it was never committed"
    cp -r "$wiki" "$tmp/git-wiki"
    commit() {
        GIT_AUTHOR_DATE=$1 GIT_COMMITTER_DATE=$1 git -C "$tmp/git-wiki" -c user.name=test -c user.email=test@example.com "${@:2}"
    }
    git init -q -b main "$tmp/git-wiki"
    "$ROOT/build.sh" "$tmp/git-wiki" --tree "$tree" --no-check --out "$tmp/git" >/dev/null 2>&1 ||
        fail "a wiki in a repository without commits was not built"
    git -C "$tmp/git-wiki" add .
    commit 2020-01-01T12:00:00Z commit -qm all
    git -C "$tmp/git-wiki" switch -qc side
    echo 'High tide.' >>"$tmp/git-wiki/content/03-Locations/Harbor.md"
    commit 2021-02-02T12:00:00Z commit -qam harbor
    git -C "$tmp/git-wiki" switch -q main
    commit 2022-03-03T12:00:00Z merge -q --no-ff -m merge side
    echo 'New.' >"$tmp/git-wiki/content/03-Locations/Żuraw [1].md"
    touch -d 2023-04-04T12:00:00Z "$tmp/git-wiki/content/03-Locations/Żuraw [1].md"
    expect_date() {
        grep -qF "<time datetime=\"$2T12:00:00.000Z\"" "$tmp/git/03-Locations/$1.html" || fail "$1.html: the page's date is not $2"
    }
    "$ROOT/build.sh" "$tmp/git-wiki" --tree "$tree" --no-check --out "$tmp/git" >/dev/null
    expect_date Observatory 2020-01-01
    expect_date Harbor 2021-02-02
    expect_date 'Żuraw-[1]' 2023-04-04
    git -C "$tmp/git-wiki" add .
    commit 2024-05-05T12:00:00Z commit -qm crane
    "$ROOT/build.sh" "$tmp/git-wiki" --tree "$tree" --no-check --out "$tmp/git" >/dev/null
    expect_date 'Żuraw-[1]' 2024-05-05

    echo "== links find aliases and permalinks in a build with several threads, and in a rebuild of a changed page, which skips ignored notes"
    cp -r "$wiki" "$tmp/alias-wiki"
    echo 'Ignored.md' >"$tmp/alias-wiki/content/.gitignore"
    printf -- '---\naliases: [Old Town/Port]\npermalink: atlas/pier\n---\nA quay.\n' >"$tmp/alias-wiki/content/03-Locations/Quay.md"
    echo '[[Port]] [[pier]]' >"$tmp/alias-wiki/content/03-Locations/Map.md"
    printf '![[Harbor]]\n\n[[Cellar]]\n' >"$tmp/alias-wiki/content/03-Locations/Guide.md"
    mkdir "$tmp/alias-wiki/content/03-Locations/Guide"
    echo 'North.' >"$tmp/alias-wiki/content/03-Locations/Guide/Route.md"
    session_files=$tmp/alias-wiki/content/assets/sessions/001
    mkdir -p "$session_files"
    echo 'We sailed.' >"$session_files/transcript.txt"
    "$ROOT/build.sh" "$tmp/alias-wiki" --tree "$tree" --no-check --out "$tmp/alias" -- --concurrency 2 --watch >"$tmp/watch.log" 2>&1 &
    watcher=$!
    wait_for_log() {
        local try
        for try in {1..240}; do
            ! grep -qF "$1" "$tmp/watch.log" || return 0
            kill -0 "$watcher" 2>/dev/null || break
            # WHY: Quartz does not say when it starts watching, and never reports a page written before that
            [[ -z ${2:-} ]] || ((try % 4)) || grep -qF 'Detected change' "$tmp/watch.log" || touch "${@:2}"
            sleep 0.5
        done
        fail "no \"$1\" from the watching build: $(tail -5 "$tmp/watch.log")"
    }
    expect_links() {
        local page=$1 want
        shift
        for want in "$@"; do
            grep -qF "href=\"../$want\" class=\"internal\"" "$tmp/alias/03-Locations/$page.html" || fail "$page.html: no link to $want"
        done
    }
    wait_for_log 'Done processing'
    expect_links Map Old-Town/Port atlas/pier
    ignored=$tmp/alias-wiki/content/03-Locations/Ignored.md
    echo 'Hidden.' >"$ignored"
    inn=$tmp/alias-wiki/content/03-Locations/Inn.md
    echo '[[Inn]] [[Port]] [[pier]]' >"$inn"
    wait_for_log 'Done rebuilding' "$ignored" "$inn"
    [[ ! -e $tmp/alias/03-Locations/Ignored.html ]] || fail "Ignored.html: a rebuild published a note that the wiki's .gitignore excludes"
    expect_links Inn 03-Locations/Inn Old-Town/Port atlas/pier

    echo "== a deleted file does not stop the rebuilds after it, and each rebuild parses only what changed since the one before"
    wait_until() {
        local try
        for try in {1..240}; do
            ! "$@" || return 0
            kill -0 "$watcher" 2>/dev/null || break
            sleep 0.5
        done
        fail "the watching build did not get to \"$*\": $(tail -5 "$tmp/watch.log")"
    }
    echo 'Tide table' | tee "$tmp/alias-wiki/content/tides.txt" >"$tmp/alias-wiki/content/uncopied.txt"
    wait_until test -s "$tmp/alias/tides.txt" -a -s "$tmp/alias/uncopied.txt"
    rm "$tmp/alias/uncopied.txt" "$tmp/alias-wiki/content/tides.txt" "$tmp/alias-wiki/content/uncopied.txt"
    wait_until test ! -e "$tmp/alias/tides.txt"
    echo 'A long quay.' >>"$tmp/alias-wiki/content/03-Locations/Quay.md"
    wait_until grep -qF 'A long quay.' "$tmp/alias/03-Locations/Quay.html"
    ! grep -oE 'Parsed [0-9]+' "$tmp/watch.log" | tail -n +2 | grep -vE ' [01]$' ||
        fail "a rebuild after a change to one page parsed others too"

    echo "== a rebuild also refreshes the pages that depend on the changed file"
    locations=$tmp/alias/03-Locations
    echo 'Fresh paint.' >>"$tmp/alias-wiki/content/03-Locations/Harbor.md"
    wait_until grep -qF 'Fresh paint.' "$locations/Guide.html"
    wait_until grep -qF 'Fresh paint.' "$locations/Guide/index.html"
    ! grep -qF 'href="../03-Locations/Cellar"' "$locations/Guide.html" || fail "Guide.html: a link to a note that does not exist yet"
    echo 'Dark.' >"$tmp/alias-wiki/content/03-Locations/Cellar.md"
    wait_until grep -qF 'href="../03-Locations/Cellar"' "$locations/Guide.html"
    wait_until grep -qF 'class="rpg-card-title">Cellar<' "$locations/index.html"
    session="$tmp/alias/01-Sessions/Session-1---The-Road.html"
    grep -qF 'sessions/001/transcript.txt' "$session" || fail "the session's page does not list its transcript"
    rm "$session_files/transcript.txt"
    lists_no_transcript() {
        local html
        html=$(<"$session")
        [[ $html == *'</html>'* && $html != *'sessions/001/transcript.txt'* ]]
    }
    wait_until lists_no_transcript
    stop_watcher
}

part_images() {
    echo "== every smaller copy a page names in srcset exists, also for a transcluded note and a file name with a comma"
    cp -r "$wiki" "$tmp/image-wiki"
    mkdir -p "$tmp/image-wiki/content/assets"
    picture=$tmp/image-wiki/content/assets/"Zatoka, świt.webp"
    (cd "$tree" && node -e '
    require("sharp")({ create: { width: 1000, height: 600, channels: 3, background: "#a40" } }).toFile(process.argv[1])
    ' "$picture")
    printf '![[assets/Zatoka, świt.webp]]\n\nA bay.\n' >"$tmp/image-wiki/content/03-Locations/Bay.md"
    printf 'We sailed.\n\n![[Bay]]\n' >"$tmp/image-wiki/content/01-Sessions/Voyage.md"
    "$ROOT/build.sh" "$tmp/image-wiki" --tree "$tree" --no-check --out "$tmp/image" >/dev/null
    python3 - "$tmp/image" 03-Locations/Bay.html 03-Locations/index.html 01-Sessions/Voyage.html <<'EOF' || fail "srcset does not match the built files"
import html, pathlib, re, sys, urllib.parse
root = pathlib.Path(sys.argv[1])
for page in sys.argv[2:]:
    sets = re.findall(r'srcset="([^"]+)"', (root / page).read_text())
    named = [html.unescape(candidate).split(" ")[0] for value in sets for candidate in value.split(", ")]
    if len(named) != 3:
        sys.exit(f"{page}: expected one image in three sizes, got {named}")
    for url in named:
        path = urllib.parse.unquote(urllib.parse.urljoin(f"https://site/{page}", url).removeprefix("https://site/"))
        if not (root / path).is_file():
            sys.exit(f"{page}: {path} was not built")
EOF

    echo "== a rebuild encodes only the images that changed, makes the same files and forgets the images it no longer needs"
    kept=$tree/node_modules/.rpg-site-images
    expect_encoded() {
        local want=$1 out=$2 got
        images_in "$kept" >"$tmp/kept-before"
        "$ROOT/build.sh" "$tmp/image-wiki" --tree "$tree" --no-check --out "$out" >/dev/null
        images_in "$kept" >"$tmp/kept-after"
        got="$(comm -13 "$tmp/kept-before" "$tmp/kept-after" | wc -l) new, $(comm -23 "$tmp/kept-before" "$tmp/kept-after" | wc -l) dropped"
        [[ $got == "$want" ]] || fail "kept images after building $out: $got, expected $want"
    }
    expect_encoded '0 new, 0 dropped' "$tmp/image-again"
    python3 "$ROOT/compare-builds.py" "$tmp/image" "$tmp/image-again" || fail "a rebuild made other files"
    sed -i 's/^title: .*/title: Quiet Harbor/' "$tmp/image-wiki/content/03-Locations/Harbor.md"
    expect_encoded '1 new, 1 dropped' "$tmp/image-title"
    (cd "$tree" && node -e '
    require("sharp")({ create: { width: 1000, height: 600, channels: 3, background: "#04a" } }).toFile(process.argv[1])
    ' "$picture")
    expect_encoded '2 new, 2 dropped' "$tmp/image-picture"
    rm -rf "$kept"
    touch "$kept"
    "$ROOT/build.sh" "$tmp/image-wiki" --tree "$tree" --no-check --out "$tmp/image-unkept" >/dev/null 2>&1 || fail "no build without a place to keep images"
    rm "$kept"
    python3 "$ROOT/compare-builds.py" "$tmp/image-picture" "$tmp/image-unkept" || fail "a build that cannot keep images made other files"
}

part_shared() {
    echo "== a new tree takes the images other trees with the same code made, whole ones only, and old ones are deleted"
    # WHY: next to the tree, because hard links do not reach another filesystem
    local cache=$tree.cache/rpg-site kept=$tree/node_modules/.rpg-site-images shared
    "$ROOT/build.sh" "$wiki" --tree "$tree" --no-check --out "$tmp/alone" >/dev/null
    mkdir -p "$cache/images/old"
    cp "${XDG_CACHE_HOME:-$HOME/.cache}"/rpg-site/emojimap-*.json "$cache/"
    touch -d '40 days ago' "$cache/images/old/image"
    build_in_new_tree() {
        rm -rf "$kept"
        env -u RPG_SITE_SHARED_IMAGES XDG_CACHE_HOME="$tree.cache" \
            "$ROOT/build.sh" "$wiki" --tree "$tree" --no-check --out "$1" >/dev/null
        python3 "$ROOT/compare-builds.py" "$tmp/alone" "$1" || fail "a build with shared images made other files"
    }
    build_in_new_tree "$tmp/first"
    [[ ! -e $cache/images/old/image ]] || fail "an image no tree took for 40 days was kept"
    images_in "$cache/images" >"$tmp/shared-first"
    [[ -s $tmp/shared-first ]] || fail "no shared images"
    find "$cache/images" -type f -exec touch -d '20 days ago' {} +
    build_in_new_tree "$tmp/second"
    [[ -z $(find "$cache/images" -type f -mtime +1) ]] || fail "taking a shared image did not renew its date"
    diff "$tmp/shared-first" <(images_in "$cache/images") || fail "a new tree encoded images that were shared"
    diff "$tmp/shared-first" <(images_in "$kept") || fail "a new tree did not take the shared images"
    shared=$(find "$cache/images" -type f | LC_ALL=C sort | head -1)
    rm "$shared"
    echo damaged >"$shared"
    build_in_new_tree "$tmp/damaged"
    ! grep -qax damaged "$shared" || fail "a damaged shared image was not replaced"
}

part_refusals() {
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

    expect_refusal() {
        local status=$1 want=$2
        shift 2
        local got=0
        "$ROOT/build.sh" "$@" >/dev/null 2>"$tmp/err" || got=$?
        [[ $got == "$status" ]] || fail "build.sh $*: exit $got, expected $status"
        grep -qF -- "$want" "$tmp/err" || fail "build.sh $*: expected \"$want\", got: $(cat "$tmp/err")"
    }

    echo "== refuses an --out that would empty the wiki, the tree or rpg-site"
    real_wiki=$(realpath "$wiki")
    real_tree=$(realpath "$tree")
    real_root=$(realpath "$ROOT")
    expect_refusal 1 "would delete $real_wiki " "$wiki" --tree "$tree" --out "$tmp" --check-only
    expect_refusal 1 "would delete $real_wiki " "$wiki" --tree "$tree" --out / --check-only
    expect_refusal 1 "would delete $real_wiki " "$wiki" --tree "$tree" --out "$wiki/content/.." --check-only
    expect_refusal 1 "--out $real_root would delete" "$wiki" --tree "$tree" --out "$ROOT" --check-only
    expect_refusal 1 "is inside $real_wiki " "$wiki" --tree "$tree" --out "$wiki/content" --check-only
    expect_refusal 1 "is inside $real_tree " "$wiki" --tree "$tree" --out "$tree/node_modules" --check-only
    expect_refusal 1 "is inside $real_root " "$wiki" --tree "$tree" --out "$ROOT/core" --check-only
    (cd "$wiki/content" && expect_refusal 1 "--out $real_wiki/content is inside $real_wiki " "$wiki" --tree "$tree" --out . --check-only)
    (cd "$wiki/content" && expect_refusal 1 "--out $real_wiki would delete $real_wiki " "$wiki" --tree "$tree" --out .. --check-only)

    echo "== --out or --tree without a value, or --check-only with --no-check, is a usage error"
    expect_refusal 2 "Usage: build.sh" "$wiki" --tree "$tree" --out
    expect_refusal 2 "Usage: build.sh" "$wiki" --tree "$tree" --check-only --no-check
    expect_refusal 2 "Usage: build.sh" "$wiki" --tree

    echo "== compare.sh: a checkout is compared with the commit it branched from, commits and uncommitted changes included"
    local site=$tree.repo
    mkdir "$site"
    tar -C "$ROOT" --exclude=node_modules -cf - build.sh compare.sh compare-builds.py UPSTREAM .prettierrc core shared i18n |
        tar -x -C "$site"
    in_site() { git -C "$site" -c user.name=test -c user.email=test@example.com "$@"; }
    commit_words() {
        sed -i "s/^latest_session: .*/latest_session: $1/" "$site/i18n/en.yaml"
        in_site commit -qam "$1"
    }
    git init -q -b main "$site"
    in_site add .
    in_site commit -qm base
    in_site branch topic
    commit_words 'Words of main'
    in_site switch -q topic
    expect_compare() {
        local got=0
        RPG_SITE_TREE=$tree "$site/compare.sh" "$tmp/wiki-to-compare" main >"$tmp/compare.log" 2>&1 || got=$?
        [[ $got == "$1" ]] || fail "compare.sh: exit $got, expected $1: $(tail -5 "$tmp/compare.log")"
    }
    "$ROOT/tests/starter-wiki.sh" "$tmp/wiki-to-compare"
    expect_compare 0
    commit_words 'Words of the branch'
    expect_compare 1
    grep -qF 'DIFFERENT index.html' "$tmp/compare.log" || fail "compare.sh does not name the page that changed"
    rm "$site/i18n/en.yaml"
    expect_compare 3
    grep -qF 'after: the build failed' "$tmp/compare.log" || fail "compare.sh does not say which build failed"

    cd "$tree"
    echo "== our declaration files have no type errors (build.sh's tsc skips every .d.ts)"
    # WHY: a declaration of ours that contradicts the DOM's is reported in TypeScript's own lib.dom.d.ts
    local output errors
    output=$(node_modules/.bin/tsc --noEmit --skipLibCheck false) || [[ -n $output ]] || fail "tsc failed without naming an error"
    errors=$(grep -vP '^(\s|$|node_modules/(?!@typescript/))' <<<"$output") || [[ $? == 1 ]]
    [[ -z $errors ]] || fail "type errors in the declaration files: $errors"

    echo "== Quartz tests (core with shared over it)"
    mapfile -t tests < <(find quartz -name '*.test.ts' | LC_ALL=C sort)
    [[ ${#tests[@]} -gt 0 ]] || fail "no *.test.ts in the build tree"
    node_modules/.bin/tsx --test "${tests[@]}"
}

PARTS=(pages site history refusals images shared)
shard=${1:-1/1}

run_part() {
    SECONDS=0
    trap 'stop_watcher; echo "($part: $SECONDS s)"' EXIT
    tmp=$tmp/$1 tree=$trees/$1
    mkdir "$tmp"
    cp -r "$wiki" "$tmp/wiki"
    wiki=$tmp/wiki
    # WHY: build.sh empties the tree on every build, so builds that run at once need a tree each
    mkdir "$tree"
    cp -al "$installed/." "$tree/"
    "part_$1"
}

[[ $# -le 1 && $shard =~ ^[1-9][0-9]*/[1-9][0-9]*$ ]] || for part in "$@"; do
    [[ " ${PARTS[*]} " == *" $part "* ]] || fail "usage: test.sh [SHARD/SHARDS | PART...], parts: ${PARTS[*]}"
done

echo "== the checks gate of platform.yml"
python3 "$ROOT/tests/checks_test.py"

wiki=$tmp/starter
"$ROOT/tests/starter-wiki.sh" "$wiki"

echo "== install the build tree"
"$ROOT/build.sh" "$wiki" --tree "$tree" --no-check --out "$tmp/installed"

installed=$(realpath "$tree")
trees=$(mktemp -d "$installed.parts.XXXXXX")
# WHY: with job control each part is a process group, which stop_parts can kill together with its builds
set -m
for i in "${!PARTS[@]}"; do
    part=${PARTS[i]}
    if [[ $shard == */* ]]; then
        ((i % ${shard#*/} == ${shard%/*} - 1)) || continue
    else
        [[ " $* " == *" $part "* ]] || continue
    fi
    (run_part "$part") >"$tmp/$part.log" 2>&1 &
    pids[$part]=$!
done
set +m
((${#pids[@]} > 0)) || fail "no tests in shard $shard"
failed=()
for part in "${!pids[@]}"; do
    wait "${pids[$part]}" || failed+=("$part")
    echo "=== $part"
    cat "$tmp/$part.log"
done
((${#failed[@]} == 0)) || fail "${failed[*]}"
