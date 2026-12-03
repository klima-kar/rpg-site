import { PageLayout, SharedLayout } from "./quartz/cfg"
import * as Component from "./quartz/components"
import { QuartzComponentProps } from "./quartz/components/types"

const isHome = (page: QuartzComponentProps) => page.fileData.slug === "index"
const notHome = (page: QuartzComponentProps) => !isHome(page)

const homePage = Component.HomePage({
  covers: {},
  partyTitle: "@@HOME_PARTY@@",
  sectionsTitle: "@@HOME_SECTIONS@@",
  footerHtml: "",
})

export const sharedPageComponents: SharedLayout = {
  head: Component.Head(),
  header: [],
  afterBody: [Component.RelatedPeople(), Component.PeopleCatalog(), Component.FrontmatterTable()],
  footer: Component.Footer({
    links: {},
  }),
}

export const defaultContentPageLayout: PageLayout = {
  beforeBody: [
    Component.ConditionalRender({
      component: Component.Breadcrumbs(),
      condition: (page) => !isHome(page),
    }),
    Component.ConditionalRender({ component: Component.ArticleTitle(), condition: notHome }),
    Component.ConditionalRender({ component: Component.ContentMeta(), condition: notHome }),
    Component.TagList(),
    Component.ConditionalRender({ component: homePage, condition: isHome }),
  ],
  left: [
    Component.PageTitle(),
    Component.MobileOnly(Component.Spacer()),
    Component.Flex({
      components: [
        {
          Component: Component.Search(),
          grow: true,
        },
        { Component: Component.Darkmode() },
        { Component: Component.ReaderMode() },
      ],
    }),
    Component.Explorer({
      filterFn: (node) => !["tags", "assets"].includes(node.slugSegment),
    }),
  ],
  right: [
    Component.ConditionalRender({ component: Component.Graph(), condition: notHome }),
    Component.ConditionalRender({
      component: Component.DesktopOnly(Component.TableOfContents()),
      condition: notHome,
    }),
    Component.ConditionalRender({ component: Component.Backlinks(), condition: notHome }),
  ],
}

export const defaultListPageLayout: PageLayout = {
  beforeBody: [Component.Breadcrumbs(), Component.ArticleTitle(), Component.ContentMeta()],
  left: [
    Component.PageTitle(),
    Component.MobileOnly(Component.Spacer()),
    Component.Flex({
      components: [
        {
          Component: Component.Search(),
          grow: true,
        },
        { Component: Component.Darkmode() },
      ],
    }),
    Component.Explorer({
      filterFn: (node) => !["tags", "assets"].includes(node.slugSegment),
    }),
  ],
  right: [],
}
