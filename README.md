# rpg-site: the shared Quartz site of the campaign wikis

Every campaign wiki is a [Quartz](https://quartz.jzhao.xyz/) v4 site. This repo holds the Quartz code
and the shared components; a wiki holds only its content, its theme and `site.json`, and builds and
deploys itself by calling [`wiki.yml`](.github/workflows/wiki.yml) from here. Nothing is copied into
the wikis, so a change here reaches every wiki on its next build.

## The three layers

| Layer | Where | Owner |
|---|---|---|
| **Core** | `core/`: upstream Quartz v4 at the commit in `UPSTREAM` with this repo's own edits (`quartz/`, `tsconfig.json`, `globals.d.ts`, `index.d.ts`), `package.json` for its dependencies (ranges bumped for security) and the one `package-lock.json` every wiki builds with (see `UPSTREAM`) | rpg-site |
| **Shared** | `shared/`: files added to core or replacing core files (they win over `core/`) | rpg-site |
| **Theme** | in the wiki repo: `quartz.config.ts` (title, locale, base URL, fonts, colours, plugins), `quartz.layout.ts` (which components go where, the home page's headings and closing text, tile covers), `quartz/styles/custom.scss` (extra tokens), `quartz/components/styles/theme.scss` (the cards, home page and folder pages), `quartz/static/` icons and images, banner and covers in `content/` | the wiki |

`build.sh` lays them out in that order in a build tree and refuses a wiki with any other file under
`quartz/` (site code belongs here). Core's `quartz/static/icon.png`, `og-image.png` and
`quartz/styles/custom.scss` are the defaults a theme may replace.

The shared layer:

- generic fixes to core: file-relative image links (`util/path.ts`, with tests), the GitHub Pages
  trailing slash on SPA navigation (`components/scripts/spa.inline.ts`), link-preview images from the
  page's own cover or first image (`plugins/emitters/ogImage.tsx`), the theme's `icon.svg` when it has
  one (`Head.tsx`, `favicon.ts`, `ogImage.tsx`), and the exports (`components/index.ts`,
  `plugins/transformers/index.ts`)
- transformers: `SessionAssets` (a session's package files listed under the Metadane table),
  `OgImageExtractor` (a page's first image), `QuoteBubbles` (`> [!quote] Speaker` as speech bubbles
  with the speaker's portrait)
- components: `FrontmatterTable`, `HomePage` (structure), `pages/CardFolderContent` (card folder
  pages, sessions grouped by story arc), `RelatedPeople`, `PeopleCatalog`, the helpers in
  `components/rpg/` and the card filter `scripts/cardFilter.inline.ts`
- `util/site.ts`: reads `site.json` and the interface strings

**`site.json`** (wiki root, written by `rpg-tools site sync` from the campaign manifest): the
campaign's language and the layout's folder names (sessions, people, party, factions, NPCs, locations,
items, session assets, the session word, the campaign context file, `home_sections`). The interface
strings come from `i18n/<language>.yaml` here (`build.sh` copies `i18n/` into the build tree); an
optional `strings` map in `site.json` overrides single keys. A string in neither fails the build. The
shared code takes folder names, labels and the words its regexes look for from there; a new `t()` key
or `plural()` noun goes into every `i18n/*.yaml` (`util/siteStrings.test.ts` checks it).

The components mark their HTML with `rpg-` CSS classes and `data-rpg-*` attributes, which the theme
scss styles. Still campaign-specific in the shared code (changing them changes a wiki's built site):
the Polish "N z M" count in `cardFilter.inline.ts`, FrontmatterTable's "Yes"/"No", the
`placeholder.webp` convention, and the content conventions the helpers parse (italic lead lines,
`also_in`/`group`/`expand`/`people`/`catalog` frontmatter, arc headings
`### Name: subtitle (Sesje 1-10)` in the campaign context file).

## Building a wiki

```bash
./build.sh ../<wiki>                     # → ../<wiki>/public
./build.sh ../<wiki> --out /tmp/site     # another output folder
./build.sh ../<wiki> --check-only        # install, typecheck, format-check the theme; no build
./build.sh ../<wiki> -- --serve          # Quartz's dev server on :8080
```

`build.sh` lays out the build tree (`.work/tree`, or `--tree DIR` / `$RPG_SITE_TREE`), runs `npm ci`
from `core/package-lock.json` (again only when the lock changed), copies Quartz's emoji map from
upstream at the pinned commit (checked against its sha256, cached in `~/.cache/rpg-site`), runs
`tsc --noEmit` and `prettier --check` on the theme, then
`quartz build -d <wiki>/content`. Page dates still come from the wiki's git history.

Locally the code runs in containers: `platform test` runs `test.sh`, `platform up` previews the
synthetic wiki in `tests/wiki` with the starter theme (`WIKI=../<wiki> platform up` previews another
wiki).

## A wiki's workflow

A wiki repo has one workflow, `.github/workflows/platform.yml`:

```yaml
name: platform
on:
  pull_request:
  push:
    branches: [main] # replace with the wiki's default branch (OotD: master)
  schedule:
    - cron: "17 3 * * *"
  workflow_dispatch:
permissions: {}
concurrency:
  group: wiki-${{ github.event_name == 'pull_request' && github.ref || 'pages' }}
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}
jobs:
  wiki:
    uses: klima-kar/rpg-site/.github/workflows/wiki.yml@main
    with:
      refresh: ${{ github.event_name == 'schedule' }}
    permissions:
      contents: read
      pages: write
      id-token: write
```

- Pull requests: build (typecheck, theme format check, Quartz build) and the
  [platform-ci](https://github.com/klima-kar/platform-ci) guards; nothing is deployed.
- Push to the default branch, `workflow_dispatch`, schedule: build and deploy to the wiki's GitHub
  Pages (`actions/deploy-pages`; Pages source "GitHub Actions"). A failed build leaves the live site
  as it was.
- `refresh: true` (the nightly run) skips build and deploy when the live site's
  `rpg-site-version.json` names this rpg-site commit and this wiki commit, so a change here reaches
  the wikis overnight, or at once with "Run workflow". In a public repo GitHub disables a workflow
  with `schedule` after 60 days without activity, with no failed run to see: a dormant wiki stops
  refreshing. Fix: "Enable workflow" in the Actions tab, then "Run workflow" (a commit in time
  prevents it).
- `extra-files`: files at the wiki's root copied verbatim to the site root after the build (OotD:
  `battle.html`; Quartz would publish a `.html` file in `content/` without its extension), separated
  by spaces or newlines.
- rpg-site is checked out at the commit the caller's `@main` resolved to (`job.workflow_sha`). No
  token besides `GITHUB_TOKEN`.

## CI of this repo

`platform.yml`: `test.sh` (the starter theme builds the synthetic wiki, its strings from `i18n/` with
an override from `site.json`, a string in neither fails the build, `build.sh` refuses site code
in a wiki, a foreign `--tree` and an `--out` that would empty the wiki, the tree or this repo, Quartz's
own tests on core with shared over it) and the platform-ci guards. On a pull request, job `wiki` runs
`wiki.yml` without deploying on the synthetic wiki (`starter-wiki: true`) and job `wiki-version`
checks that it resolved this repo and commit; job `wikis` builds every public wiki listed in
[`.github/wikis.json`](.github/wikis.json) (`name`, `repository`, `ref`, optional `extra-files`; one line
per wiki, checked by job `wiki-list`) with the base branch and with the pull request and puts
`compare-builds.py`'s result, headed by the wiki's name, in the job summary (a warning when they differ).

## A new campaign

`theme/` is the starter theme `rpg-tools new-campaign` gives a new wiki: `quartz.config.ts` and
`quartz.layout.ts` with `@@NAME@@`, `@@LOCALE@@`, `@@BASE_HOST@@`, `@@HOME_PARTY@@`,
`@@HOME_SECTIONS@@` to fill, and the two scss files. A public wiki joins the build comparison with one
line in `.github/wikis.json`.

## Bumping upstream Quartz

1. In a clone of `jackyzha0/quartz` (branch `v4`): `git diff <old>..<new> --stat -- quartz package.json`.
   Keep the ranges and `overrides` listed in `UPSTREAM` when they are newer than upstream's.
2. Save this repo's edits to `core/`: `mkdir old && git -C <quartz clone> archive <old> quartz | tar -C old -xf -`,
   then `diff -ru old/quartz core/quartz > core.patch`. Replace `core/` with the new commit's files:
   `git archive <new> quartz tsconfig.json globals.d.ts index.d.ts package.json | tar -C core -xf -`
   after `rm -r core/*` (keep `core/package-lock.json`), then `rm core/quartz/util/emojimap.json`;
   refresh the lock in `core/` (`npm install`), update `UPSTREAM` (commit and `emojimap-sha256`).
3. Re-apply the saved edits to `core/`. For every upstream change to a file that `shared/` replaces
   (`git diff <old>..<new> --name-only` against `find shared -type f`), apply it to the `shared/` copy.
4. The pull request's `wikis` job shows what the bump changes in each listed wiki's built site.

## Comparing builds

```bash
python3 compare-builds.py /tmp/before /tmp/after
```

Every file must be byte-identical except Quartz's Explorer DOM ids (`explorer-N`, numbered by a
per-worker counter, so they differ between any two builds), which it renumbers per page before
comparing. Quartz also writes the build tree's absolute path into the source maps of inline CSS, so
compare builds made in the same folder (`--tree`); `wiki.yml` builds in the workspace, where the
wikis built before.
