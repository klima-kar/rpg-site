import { QuartzConfig } from "./quartz/cfg"
import * as Plugin from "./quartz/plugins"
import * as Component from "./quartz/components"

const config: QuartzConfig = {
  configuration: {
    pageTitle: "@@NAME@@",
    pageTitleSuffix: "",
    enableSPA: true,
    enablePopovers: true,
    analytics: null,
    locale: "@@LOCALE@@",
    baseUrl: "@@BASE_HOST@@",
    ignorePatterns: [
      "templates",
      ".obsidian",
      "assets/sessions/*/draft*",
      "assets/sessions/*/validation_report*",
      "assets/sessions/*/details.json",
      "assets/sessions/*/manifest.json",
      "assets/sessions/*/recording_start.txt",
    ],
    defaultDateType: "modified",
    theme: {
      fontOrigin: "googleFonts",
      cdnCaching: true,
      typography: {
        header: { name: "Cinzel", weights: [500, 700] },
        body: { name: "Alegreya Sans", weights: [400, 500, 700], includeItalic: true },
        code: "IBM Plex Mono",
      },
      colors: {
        lightMode: {
          light: "#f4f2ee",
          lightgray: "#dcd8cf",
          gray: "#8c877e",
          darkgray: "#3b3833",
          dark: "#24221e",
          secondary: "#35607a",
          tertiary: "#8a5a2b",
          highlight: "rgba(138, 90, 43, 0.10)",
          textHighlight: "#e9c57c88",
        },
        darkMode: {
          light: "#141618",
          lightgray: "#2c3135",
          gray: "#7f878c",
          darkgray: "#d5d1c8",
          dark: "#ebe6dc",
          secondary: "#7fb0cc",
          tertiary: "#cf9a5c",
          highlight: "rgba(207, 154, 92, 0.10)",
          textHighlight: "#a4772f88",
        },
      },
    },
  },
  plugins: {
    transformers: [
      Plugin.FrontMatter(),
      Plugin.OgImageExtractor(),
      Plugin.SessionAssets(),
      Plugin.CreatedModifiedDate({
        priority: ["frontmatter", "git", "filesystem"],
      }),
      Plugin.SyntaxHighlighting({
        theme: {
          light: "github-light",
          dark: "github-dark",
        },
        keepBackground: false,
      }),
      Plugin.ObsidianFlavoredMarkdown({ enableInHtmlEmbed: false }),
      // WHY: QuoteBubbles must run after OFM, which turns [!quote] into the callouts it restyles
      Plugin.QuoteBubbles(),
      Plugin.GitHubFlavoredMarkdown(),
      Plugin.TableOfContents(),
      Plugin.CrawlLinks({ markdownLinkResolution: "shortest" }),
      Plugin.Description(),
      Plugin.Latex({ renderEngine: "katex" }),
    ],
    filters: [Plugin.RemoveDrafts()],
    emitters: [
      Plugin.AliasRedirects(),
      Plugin.ComponentResources(),
      Plugin.ContentPage(),
      Plugin.FolderPage({ pageBody: Component.CardFolderContent() }),
      Plugin.TagPage(),
      Plugin.ContentIndex({
        enableSiteMap: true,
        enableRSS: true,
      }),
      Plugin.Assets(),
      Plugin.Static(),
      Plugin.Favicon(),
      Plugin.NotFoundPage(),
      Plugin.CustomOgImages(),
    ],
  },
}

export default config
