import { Root } from "hast"
import { EXIT, visit } from "unist-util-visit"
import { assetsDirOf } from "../plugins/transformers/sessionAssets"
import { ProcessedContent, QuartzPluginData } from "../plugins/vfile"
import { FilePath, FullSlug, SimpleSlug, simplifySlug, slugifyFilePath } from "./path"

type ContentEntry = { type: "markdown"; content: ProcessedContent } | { type: "other" }
/** Every file of the wiki, by its path in the content folder. */
export type ContentMap = Map<FilePath, ContentEntry>
/** The changed files as they were before the change, undefined for a new one. */
export type ChangedFiles = Map<FilePath, ContentEntry | undefined>

const fileName = (slug: string) => slug.split("/").at(-1)!

function pageOf(entry: ContentEntry | undefined): QuartzPluginData | undefined {
  return entry?.type === "markdown" ? entry.content[1].data : undefined
}

/** The addresses that links to a file can lead to. */
function addresses(path: FilePath, entry: ContentEntry | undefined): Set<string> {
  return new Set(entry && [slugifyFilePath(path), ...(pageOf(entry)?.aliases ?? [])])
}

function pointsToAny(tree: Root, names: Set<string>): boolean {
  let found = false
  visit(tree, "element", ({ properties }) => {
    const target = properties["data-slug"] ?? properties.src
    if (typeof target !== "string" || !names.has(fileName(target.replace(/[?#].*/, "")))) return
    found = true
    return EXIT
  })
  return found
}

function embeds(tree: Root, slug: FullSlug): boolean {
  let found = false
  visit(tree, "element", ({ properties, children }) => {
    if (!(properties.className as string[] | undefined)?.includes?.("transclude")) return
    const [link] = children
    if (link?.type !== "element" || link.properties["data-slug"] !== slug) return
    found = true
    return EXIT
  })
  return found
}

/** The pages whose list of backlinks a change of one page alters. */
function backlinkTargets(before?: QuartzPluginData, after?: QuartzPluginData): Set<SimpleSlug> {
  const [old, current] = [new Set(before?.links), new Set(after?.links)]
  const looksSame =
    before?.frontmatter?.title === after?.frontmatter?.title &&
    before?.frontmatter?.draft === after?.frontmatter?.draft
  return looksSame ? old.symmetricDifference(current) : old.union(current)
}

const listsOtherPages = (page: QuartzPluginData) =>
  page.slug === "index" || page.frontmatter?.catalog === true

function unchangedPages(files: ContentMap, before: ChangedFiles) {
  return [...files].flatMap(([path, entry]) =>
    entry.type === "markdown" && !before.has(path)
      ? [{ path, tree: entry.content[0], data: entry.content[1].data }]
      : [],
  )
}

/**
 * The pages to parse again in watch mode although their own files did not change: the links or the
 * lists of files on them, which parsing resolves, may come out different.
 */
export function pagesToParse(files: ContentMap, before: ChangedFiles): FilePath[] {
  const names = new Set<string>()
  const cameOrWent: FilePath[] = []
  for (const [path, old] of before) {
    const current = files.get(path)
    if (!old || !current) cameOrWent.push(path)
    addresses(path, old)
      .symmetricDifference(addresses(path, current))
      .forEach((address) => names.add(fileName(address)))
  }
  if (cameOrWent.length === 0 && names.size === 0) return []

  return unchangedPages(files, before)
    .filter(({ path, tree }) => {
      const assetsDir = assetsDirOf(path)
      return (
        (assetsDir && cameOrWent.some((file) => file.startsWith(assetsDir + "/"))) ||
        pointsToAny(tree, names)
      )
    })
    .map(({ path }) => path)
}

/** The other pages to write again in watch mode, because they show something of a changed page. */
export function pagesToRender(files: ContentMap, before: ChangedFiles): FilePath[] {
  const pages = unchangedPages(files, before)
  const backlinked = new Set<SimpleSlug>()
  for (const [path, old] of before) {
    backlinkTargets(pageOf(old), pageOf(files.get(path))).forEach((slug) => backlinked.add(slug))
  }
  const dependents = new Set<FilePath>()

  // WHY: an embedded note brings along the notes embedded in it, so the queue grows as it is read
  const embedded = [...before.keys()].map((path) => slugifyFilePath(path))
  for (const slug of embedded) {
    for (const { path, tree, data } of pages) {
      if (dependents.has(path)) continue
      if (!data.links?.includes(simplifySlug(slug)) || !embeds(tree, slug)) continue
      dependents.add(path)
      embedded.push(data.slug!)
    }
  }

  for (const { path, data } of pages) {
    if (listsOtherPages(data) || backlinked.has(simplifySlug(data.slug!))) dependents.add(path)
  }
  return [...dependents]
}
