import { Root } from "hast"
import { EXIT, visit } from "unist-util-visit"
import { assetsDirOf } from "../plugins/transformers/sessionAssets"
import { ProcessedContent, QuartzPluginData } from "../plugins/vfile"
import { FilePath, FullSlug, SimpleSlug, simplifySlug, slugifyFilePath } from "./path"

type ContentEntry = { type: "markdown"; content: ProcessedContent } | { type: "other" }
/** Every file of the wiki, by its path in the content folder. */
export type ContentMap = Map<FilePath, ContentEntry>

const fileName = (slug: string) => slug.split("/").at(-1)!

function pageOf(entry: ContentEntry | undefined): QuartzPluginData | undefined {
  return entry?.type === "markdown" ? entry.content[1].data : undefined
}

/** The names by which the shortest links find a file. */
function linkNames(path: FilePath, entry: ContentEntry | undefined): Set<string> {
  if (!entry) return new Set()
  return new Set([slugifyFilePath(path), ...(pageOf(entry)?.aliases ?? [])].map(fileName))
}

function pointsToAny(tree: Root, names: Set<string>): boolean {
  let found = false
  visit(tree, "element", ({ properties }) => {
    const target = properties["data-slug"] ?? properties.src
    if (typeof target !== "string" || !names.has(fileName(target))) return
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
  return before?.frontmatter?.title === after?.frontmatter?.title
    ? old.symmetricDifference(current)
    : old.union(current)
}

const listsOtherPages = (page: QuartzPluginData) =>
  page.slug === "index" || page.frontmatter?.catalog === true

interface DependentPages {
  /** Pages with links or lists of files that are resolved when a page is parsed. */
  parse: FilePath[]
  /** Those and the pages that show something of another page. */
  render: FilePath[]
}

/**
 * The pages to build again in watch mode although their own files did not change. `before` holds
 * each changed file as it was, undefined when it is new; `files` is the wiki after the change.
 */
export function dependentPages(
  files: ContentMap,
  before: Map<FilePath, ContentEntry | undefined>,
): DependentPages {
  const names = new Set<string>()
  const cameOrWent: FilePath[] = []
  const backlinked = new Set<SimpleSlug>()
  for (const [path, old] of before) {
    const current = files.get(path)
    if (!old !== !current) cameOrWent.push(path)
    linkNames(path, old)
      .symmetricDifference(linkNames(path, current))
      .forEach((name) => names.add(name))
    backlinkTargets(pageOf(old), pageOf(current)).forEach((slug) => backlinked.add(slug))
  }

  const pages = [...files].flatMap(([path, entry]) =>
    entry.type === "markdown"
      ? [{ path, tree: entry.content[0], data: entry.content[1].data }]
      : [],
  )
  const dependents = new Set<FilePath>()
  for (const { path, tree } of pages) {
    const assetsDir = assetsDirOf(path)
    if (
      (assetsDir && cameOrWent.some((file) => file.startsWith(assetsDir + "/"))) ||
      (names.size > 0 && pointsToAny(tree, names))
    ) {
      dependents.add(path)
    }
  }
  const unchanged = (paths: Set<FilePath>) => [...paths].filter((path) => !before.has(path))
  const parse = unchanged(dependents)

  // WHY: an embedded note brings along the notes embedded in it, so the queue grows as it is read
  const embedded = [...before.keys(), ...dependents].map((path) => slugifyFilePath(path))
  for (const slug of embedded) {
    for (const { path, tree, data } of pages) {
      if (dependents.has(path) || before.has(path)) continue
      if (!data.links?.includes(simplifySlug(slug)) || !embeds(tree, slug)) continue
      dependents.add(path)
      embedded.push(data.slug!)
    }
  }

  for (const { path, data } of pages) {
    if (listsOtherPages(data) || backlinked.has(simplifySlug(data.slug!))) dependents.add(path)
  }
  return { parse, render: unchanged(dependents) }
}
