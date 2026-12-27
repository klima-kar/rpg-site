import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "./types"
import style from "./styles/theme.scss"
import { Card } from "./rpg/Card"
import {
  coverImage,
  coverOnPage,
  excerpt,
  heroTagline,
  isSessionPage,
  pageTitle,
  sectionNoun,
  sessionInfo,
} from "./rpg/data"
import { FullSlug, resolveRelative } from "../util/path"
import { Box, imgAttrs } from "../util/images"
import { layout, plural, t } from "../util/site"
import { QuartzPluginData } from "../plugins/vfile"

// WHY: theme.scss sizes these pictures (`.rpg-hero`, `.rpg-latest-media`)
const HERO_BOX: Box = { px: 1170, phone: { upTo: 800, vw: 92 } }
const LATEST_BOX: Box = { px: 700, phone: { upTo: 800, vw: 92 } }

export interface HomePageOptions {
  sections: string[]
  covers: Record<string, string>
  partyTitle: string
  sectionsTitle: string
  footerHtml: string
}

function isPage(file: QuartzPluginData, prefix: string): boolean {
  return !!file.slug?.startsWith(prefix) && !file.slug.endsWith("index")
}

export default ((opts?: Partial<HomePageOptions>) => {
  const options: HomePageOptions = {
    sections: Object.keys(layout.home_sections ?? {}).length
      ? Object.keys(layout.home_sections)
      : [layout.sessions_dir, layout.people_dir, layout.locations_dir, layout.items_dir],
    covers: {},
    partyTitle: t("home_party"),
    sectionsTitle: t("home_sections"),
    footerHtml: "",
    ...opts,
  }
  const partyFolder = `${layout.people_dir}/${layout.party_subdir}/`

  const HomePage: QuartzComponent = ({ fileData, allFiles, ctx, cfg }: QuartzComponentProps) => {
    const slug = fileData.slug as FullSlug
    const href = (target: string) => resolveRelative(slug, target as FullSlug)
    const img = (file: QuartzPluginData | undefined) => {
      const cover = coverImage(file)
      return cover ? coverOnPage(ctx, slug, cover) : undefined
    }
    const count = (folder: string) => allFiles.filter((f) => isPage(f, folder + "/")).length

    const sessions = allFiles
      .filter(isSessionPage)
      .flatMap((file) => {
        const info = sessionInfo(file)
        return info ? [{ file, info }] : []
      })
      .sort((a, b) => b.info.number - a.info.number)
    const latest = sessions[0]
    const firstDate = sessions.at(-1)?.info.date
    const people = count(layout.people_dir)
    const places = count(layout.locations_dir)

    const party = allFiles
      .filter((f) => isPage(f, partyFolder))
      .sort((a, b) => pageTitle(a).localeCompare(pageTitle(b), cfg.locale))

    const banner = img(fileData)
    const latestImage = img(latest?.file)

    return (
      <div class="rpg-home">
        <header class="rpg-hero">
          {banner && (
            <img class="rpg-hero-art" {...imgAttrs(banner, HERO_BOX)} alt="" fetchpriority="high" />
          )}
          <div class="rpg-hero-text">
            <h1 class="rpg-metal">{cfg.pageTitle}</h1>
            <p class="rpg-hero-stats">
              <span>
                <b>{sessions.length}</b> {plural(sessions.length, "session")}
              </span>
              <span>
                <b>{people}</b> {plural(people, "person")}
              </span>
              <span>
                <b>{places}</b> {plural(places, "place")}
              </span>
              {firstDate && latest?.info.date && (
                <span>
                  {firstDate} – {latest.info.date}
                </span>
              )}
            </p>
          </div>
        </header>

        {latest && (
          <section class="rpg-section">
            <h2 class="rpg-label">{t("latest_session")}</h2>
            <a class="rpg-latest" href={href(latest.file.slug!)}>
              <div class="rpg-latest-media">
                {latestImage && <img {...imgAttrs(latestImage, LATEST_BOX)} alt="" />}
              </div>
              <div class="rpg-latest-text">
                <span class="rpg-kicker">
                  {t("session_label", { n: latest.info.number })}
                  {latest.info.date && ` · ${latest.info.date}`}
                </span>
                <h3>{latest.info.title}</h3>
                <p>{excerpt(ctx, latest.file)}</p>
                <span class="rpg-more">{t("read_recap")}</span>
              </div>
            </a>
          </section>
        )}

        {party.length > 0 && (
          <section class="rpg-section">
            <h2 class="rpg-label">{options.partyTitle}</h2>
            <div class="rpg-grid rpg-grid-heroes">
              {party.map((hero) => (
                <Card
                  href={href(hero.slug!)}
                  title={pageTitle(hero).split(" ")[0]}
                  image={img(hero)}
                  meta={heroTagline(ctx, hero)}
                  class="rpg-card-portrait"
                />
              ))}
            </div>
          </section>
        )}

        <section class="rpg-section">
          <h2 class="rpg-label">{options.sectionsTitle}</h2>
          <div class="rpg-grid rpg-grid-sections">
            {options.sections.flatMap((section) => {
              const file = allFiles.find((f) => f.slug === `${section}/index` || f.slug === section)
              if (!file) return []
              const isFolder = file.slug!.endsWith("/index")
              const text = isFolder ? undefined : layout.home_sections?.[section]
              const cover = options.covers[section]
              const n = isFolder ? count(section) : 0
              return [
                <Card
                  href={href(file.slug!)}
                  title={text?.title || pageTitle(file)}
                  image={cover ? coverOnPage(ctx, slug, cover) : img(file)}
                  kicker={n > 0 ? `${n} ${plural(n, sectionNoun(section))}` : undefined}
                  meta={text?.description || (file.frontmatter?.description as string | undefined)}
                  class="rpg-card-square"
                />,
              ]
            })}
          </div>
        </section>

        {options.footerHtml && (
          <p class="rpg-repo" dangerouslySetInnerHTML={{ __html: options.footerHtml }} />
        )}
      </div>
    )
  }

  HomePage.css = style
  return HomePage
}) satisfies QuartzComponentConstructor
