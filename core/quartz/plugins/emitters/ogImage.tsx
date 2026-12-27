import { QuartzEmitterPlugin } from "../types"
import { i18n } from "../../i18n"
import { unescapeHTML } from "../../util/escape"
import {
  FilePath,
  FullSlug,
  getFileExtension,
  isAbsoluteURL,
  joinSegments,
  QUARTZ,
  slugifyFilePath,
} from "../../util/path"
import { coverImage } from "../../components/rpg/data"
import { ICON_FILE, ICON_MIME_TYPE } from "../../util/site"
import { ImageOptions, SocialImageOptions, defaultImage, getSatoriFonts } from "../../util/og"
import sharp from "sharp"
import satori, { SatoriOptions } from "satori"
import { loadEmoji, getIconCode } from "../../util/emoji"
import { Readable } from "stream"
import { write } from "./helpers"
import { BuildCtx } from "../../util/ctx"
import { QuartzPluginData } from "../vfile"
import fs from "node:fs/promises"
import { cloneElement } from "preact"
import { styleText } from "util"

const defaultOptions: SocialImageOptions = {
  colorScheme: "lightMode",
  width: 1200,
  height: 630,
  imageStructure: defaultImage,
  excludeRoot: false,
}

// WHY: sharp and all file access share libuv's four threads, so more images at once hold up the asset copies.
const CONCURRENCY = 4

async function generateSocialImage(
  { cfg, description, fonts, title, fileData }: ImageOptions,
  userOpts: SocialImageOptions,
): Promise<Readable> {
  const { width, height } = userOpts
  const iconPath = joinSegments(QUARTZ, "static", ICON_FILE)
  let iconBase64: string | undefined = undefined
  try {
    const iconData = await fs.readFile(iconPath)
    iconBase64 = `data:${ICON_MIME_TYPE};base64,${iconData.toString("base64")}`
  } catch (err) {
    console.warn(styleText("yellow", `Warning: Could not find icon at ${iconPath}`))
  }

  const structure = userOpts.imageStructure({
    cfg,
    userOpts,
    title,
    description,
    fonts,
    fileData,
    iconBase64,
  })
  // WHY: satori 0.64 lays boxes out as content-box, so a root of width/height 100% with
  // padding (upstream defaultImage) overflows the image and pushes its edges out of frame.
  const imageComponent = cloneElement(structure, {
    style: { boxSizing: "border-box", ...structure.props.style },
  })

  const svg = await satori(imageComponent, {
    width,
    height,
    fonts,
    loadAdditionalAsset: async (languageCode: string, segment: string) => {
      if (languageCode === "emoji") {
        return await loadEmoji(getIconCode(segment))
      }

      return languageCode
    },
  })

  return sharp(Buffer.from(svg)).webp({ quality: 40, effort: 2 })
}

async function processOgImage(
  ctx: BuildCtx,
  fileData: QuartzPluginData,
  fonts: SatoriOptions["fonts"],
  fullOptions: SocialImageOptions,
) {
  const cfg = ctx.cfg.configuration
  const slug = fileData.slug!
  const titleSuffix = cfg.pageTitleSuffix ?? ""
  const title =
    (fileData.frontmatter?.title ?? i18n(cfg.locale).propertyDefaults.title) + titleSuffix
  const description =
    fileData.frontmatter?.socialDescription ??
    fileData.frontmatter?.description ??
    unescapeHTML(fileData.description?.trim() ?? i18n(cfg.locale).propertyDefaults.description)

  const stream = await generateSocialImage(
    {
      title,
      description,
      fonts,
      cfg,
      fileData,
    },
    fullOptions,
  )

  return write({
    ctx,
    content: stream,
    slug: `${slug}-og-image` as FullSlug,
    ext: ".webp",
  })
}

export const CustomOgImagesEmitterName = "CustomOgImages"
export const CustomOgImages: QuartzEmitterPlugin<Partial<SocialImageOptions>> = (userOpts) => {
  const fullOptions = { ...defaultOptions, ...userOpts }

  return {
    name: CustomOgImagesEmitterName,
    getQuartzComponents() {
      return []
    },
    async *emit(ctx, content, _resources) {
      const cfg = ctx.cfg.configuration
      const headerFont = cfg.theme.typography.header
      const bodyFont = cfg.theme.typography.body
      const fonts = await getSatoriFonts(headerFont, bodyFont)

      const pages = content.map(([_tree, vfile]) => vfile.data).filter((page) => !coverImage(page))
      const queue = pages.values()
      const render = async () => {
        const written: FilePath[] = []
        for (const page of queue) {
          written.push(await processOgImage(ctx, page, fonts, fullOptions))
        }
        return written
      }
      yield* (await Promise.all(Array.from({ length: CONCURRENCY }, render))).flat()
    },
    async *partialEmit(ctx, _content, _resources, changeEvents) {
      const cfg = ctx.cfg.configuration
      const headerFont = cfg.theme.typography.header
      const bodyFont = cfg.theme.typography.body
      const fonts = await getSatoriFonts(headerFont, bodyFont)

      for (const changeEvent of changeEvents) {
        if (!changeEvent.file) continue
        if (coverImage(changeEvent.file.data)) continue
        if (changeEvent.type === "add" || changeEvent.type === "change") {
          yield processOgImage(ctx, changeEvent.file.data, fonts, fullOptions)
        }
      }
    },
    externalResources: (ctx) => {
      if (!ctx.cfg.configuration.baseUrl) {
        return {}
      }

      const baseUrl = ctx.cfg.configuration.baseUrl
      return {
        additionalHead: [
          (pageData) => {
            const sourceFile = pageData.relativePath
            const cover = coverImage(pageData)
            const userDefinedOgImagePath = cover
              ? isAbsoluteURL(cover)
                ? cover
                : `https://${baseUrl}/${slugifyFilePath(cover as FilePath)}`
              : undefined

            const generatedOgImagePath = sourceFile
              ? `https://${baseUrl}/${slugifyFilePath(sourceFile)}-og-image.webp`
              : `https://${baseUrl}/static/og-image.png`

            const ogImagePath = userDefinedOgImagePath ?? generatedOgImagePath
            const extension = userDefinedOgImagePath
              ? getFileExtension(userDefinedOgImagePath)
              : getFileExtension(generatedOgImagePath)
            const ogImageMimeType = `image/${extension ?? "png"}`

            return (
              <>
                <meta property="og:image" content={ogImagePath} />
                <meta property="og:image:url" content={ogImagePath} />
                <meta name="twitter:image" content={ogImagePath} />
                <meta property="og:image:type" content={ogImageMimeType} />
                <meta property="og:image:width" content={fullOptions.width.toString()} />
                <meta property="og:image:height" content={fullOptions.height.toString()} />
              </>
            )
          },
        ],
      }
    },
  }
}
