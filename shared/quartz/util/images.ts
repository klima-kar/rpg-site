import fs from "fs"
import path from "path"
import { Root } from "hast"
import sharp from "sharp"
import { visit } from "unist-util-visit"
import { BuildCtx } from "./ctx"
import { digest, keptImage } from "./keptImages"
import { FilePath, FullSlug, isAbsoluteURL, slugifyFilePath } from "./path"

interface ImageSize {
  width: number
  height: number
}
/** The size of every image that can have smaller copies, by its path on the site. */
export type Images = Map<string, ImageSize>

/** An image as a page names it; `size` and `srcset` only when the image has smaller copies. */
export interface PageImage {
  src: string
  srcset?: string
  size?: ImageSize
}

const RASTER = /\.(webp|png|jpe?g)$/i
// WHY: base.scss and variables.scss make a note's column at most 850px wide
const COPY_WIDTHS = [480, 850]
const MIN_SHRINK = 1.05
const MAX_NAME_BYTES = 255
// WHY: sharp and fs share libuv's 4 threads; one stays free for the pages written meanwhile
const ENCODERS = 3

/** The smaller copies a page names for an image. */
export function copyWidths(image: ImageSize | undefined): number[] {
  return image ? COPY_WIDTHS.filter((width) => image.width >= width * MIN_SHRINK) : []
}

// WHY: libvips caches files by path, so an image changed in watch mode would keep its old copies
sharp.cache(false)

const copyPath = (image: string, width: number) => `${image}.${width}.webp`

const canNameCopies = (slug: string) =>
  Buffer.byteLength(copyPath(path.basename(slug), Math.max(...COPY_WIDTHS))) <= MAX_NAME_BYTES

/** Adds the sizes of `files` to `images`, leaving out the images that get no smaller copies. */
export async function readImages(
  contentDir: string,
  files: FilePath[],
  images: Images = new Map(),
): Promise<Images> {
  await Promise.all(
    files
      .filter((file) => RASTER.test(file))
      .map(async (file) => {
        const slug = slugifyFilePath(file)
        images.delete(slug)
        const source = path.join(contentDir, file)
        if (!canNameCopies(slug)) return
        try {
          const { autoOrient, format, pages = 1 } = await sharp(source).metadata()
          // WHY: sharp reads an animated png as a still one; only its acTL chunk tells
          const moves = format === "png" && (await fs.promises.readFile(source)).includes("acTL")
          if (pages === 1 && !moves) images.set(slug, autoOrient)
        } catch (error) {
          if (fs.existsSync(source)) console.warn(`No smaller copies of ${file}: ${error}`)
        }
      }),
  )
  return images
}

async function writeCopiesOf(source: string, dest: string, widths: number[]): Promise<void> {
  const original = await fs.promises.readFile(source)
  const originalDigest = digest(original)
  await fs.promises.mkdir(path.dirname(dest), { recursive: true })
  for (const width of widths) {
    const copy = await keptImage([originalDigest, width], () =>
      sharp(original)
        .autoOrient()
        .resize({ width, withoutEnlargement: true })
        .webp({ quality: 70 })
        .toBuffer(),
    ).catch((error) => {
      console.warn(`Cannot resize ${source}, using the original: ${error}`)
      // WHY: pages already name this copy, and a browser does not fall back from srcset to src
      return original
    })
    await fs.promises.writeFile(copyPath(dest, width), copy)
  }
}

/** Writes the smaller copies of `files`, by default those the pages name. */
export async function writeCopies(
  { argv, images }: BuildCtx,
  files: FilePath[],
  widthsOf = (slug: string) => copyWidths(images?.get(slug)),
): Promise<void> {
  const jobs = files.flatMap((file) => {
    const slug = slugifyFilePath(file)
    const widths = widthsOf(slug)
    return widths.length > 0 ? [{ file, slug, widths }] : []
  })
  const encoder = async () => {
    for (let job = jobs.pop(); job; job = jobs.pop()) {
      const source = path.join(argv.directory, job.file)
      await writeCopiesOf(source, path.join(argv.output, job.slug), job.widths)
    }
  }
  await Promise.all(Array.from({ length: ENCODERS }, encoder))
}

/** After a change in watch mode: pages not rendered again may still name any copy of the image. */
export async function rewriteCopies(ctx: BuildCtx, file: FilePath): Promise<void> {
  if (!RASTER.test(file) || !canNameCopies(slugifyFilePath(file))) return
  await writeCopies(ctx, [file], () => COPY_WIDTHS)
}

export async function deleteCopies({ argv }: BuildCtx, file: FilePath): Promise<void> {
  if (!canNameCopies(slugifyFilePath(file))) return
  for (const width of COPY_WIDTHS) {
    const copy = path.join(argv.output, copyPath(slugifyFilePath(file), width))
    await fs.promises.rm(copy, { force: true })
  }
}

function findImage(images: Images | undefined, page: FullSlug, src: string): ImageSize | undefined {
  if (isAbsoluteURL(src)) return undefined
  try {
    const { pathname } = new URL(src, "https://site/" + page)
    return images?.get(decodeURIComponent(pathname.slice(1)))
  } catch {
    return undefined
  }
}

const encodeCandidate = (src: string) =>
  encodeURI(src).replaceAll("%25", "%").replaceAll(",", "%2C")

function srcsetOf(src: string, image: ImageSize): string | undefined {
  const widths = copyWidths(image)
  if (widths.length === 0) return undefined
  const url = encodeCandidate(src.replace(/[?#].*/, ""))
  return [
    ...widths.map((width) => `${copyPath(url, width)} ${width}w`),
    `${url} ${image.width}w`,
  ].join(", ")
}

/**
 * How wide a box is drawn: `phone.vw` on screens up to `phone.upTo` px, else about `px`. An image
 * that covers a box of `coverRatio` (width / height) and is wider than it is drawn wider still.
 */
export interface Box {
  px: number
  phone: { upTo: number; vw: number }
  coverRatio?: number
}

// WHY: browsers take the first copy that is at least as wide as asked, so a phone that asks for a
// little more than the larger copy (414 px wide at 2x, 440 px at 3x) would load the original
const PHONE_MAX_VW = 96
const DENSE_PHONE = "(max-width: 450px) and (min-resolution: 2.5dppx)"
const DENSE_PHONE_MAX_VW = 60

function sizesOf(box: Box, image: ImageSize): string {
  const zoom = box.coverRatio ? Math.max(1, image.width / image.height / box.coverRatio) : 1
  const vw = Math.min(Math.round(box.phone.vw * zoom), PHONE_MAX_VW)
  return [
    `${DENSE_PHONE} ${Math.min(vw, DENSE_PHONE_MAX_VW)}vw`,
    `(max-width: ${box.phone.upTo}px) ${vw}vw`,
    `${Math.round(box.px * zoom)}px`,
  ].join(", ")
}

/** The image at `src`, relative to `page`. */
export function pageImage(images: Images | undefined, page: FullSlug, src: string): PageImage {
  const size = findImage(images, page, src)
  const srcset = size && srcsetOf(src, size)
  return srcset ? { src, srcset, size } : { src }
}

/** The `<img>` attributes that let a browser pick the smallest copy that fills `box`. */
export function imgAttrs({ src, srcset, size }: PageImage, box: Box) {
  return size ? { src, srcset, sizes: sizesOf(box, size) } : { src }
}

const NOTE_COLUMN: Box = { px: 850, phone: { upTo: 800, vw: 92 } }
const WIDE_COLUMN: Box = { ...NOTE_COLUMN, px: 1170 }

const isUnset = (value: unknown) => value === undefined || value === "auto"

/**
 * The images of a note's body: the first one loads at once, the others when scrolled to, each in the
 * smallest copy that fills the column. An image whose size the author set keeps its attributes.
 */
export function prepareBodyImages(
  tree: Root,
  images: Images | undefined,
  page: FullSlug,
  isCatalog = false,
): void {
  // WHY: the theme's custom.scss gives these pages no right column
  const column = isCatalog || page.endsWith("/index") ? WIDE_COLUMN : NOTE_COLUMN
  // WHY: the home page hides its note and shows the note's image in the hero
  let first = page !== "index"
  visit(tree, "element", ({ tagName, properties }) => {
    if (tagName !== "img" || typeof properties.src !== "string") return
    if (first && properties.loading !== "lazy") {
      first = false
      properties.fetchPriority = "high"
    } else {
      properties.loading = "lazy"
      properties.decoding = "async"
    }

    const image = findImage(images, page, properties.src)
    if (!image || properties.srcSet) return
    const hasBox = properties.sizes !== undefined
    if (!hasBox) {
      if (!isUnset(properties.width) || !isUnset(properties.height) || properties.style) return
      properties.width = image.width
      properties.height = image.height
      properties["data-natural-size"] = ""
    }
    const srcset = srcsetOf(properties.src, image)
    if (!srcset) return
    properties.srcSet = srcset
    properties.sizes ??= sizesOf(column, image)
  })
}
