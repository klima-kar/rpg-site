import assert from "node:assert"
import test, { describe } from "node:test"
import { Element, Root } from "hast"
import { VFile } from "vfile"
import { QuartzPluginData } from "../plugins/vfile"
import { ContentMap, pagesToParse, pagesToRender } from "./dependents"
import { FilePath, FullSlug, simplifySlug, slugifyFilePath } from "./path"
import { layout } from "./site"

const element = (tagName: string, properties: Element["properties"], children: Element[] = []) =>
  ({ type: "element", tagName, properties, children }) as Element
const link = (slug: string) => element("a", { "data-slug": slug })
const embed = (slug: string) => element("blockquote", { className: ["transclude"] }, [link(slug)])
const image = (src: string) => element("img", { src })

function page(path: string, children: Element[] = [], data: Partial<QuartzPluginData> = {}) {
  const file = new VFile("")
  const slugs = JSON.stringify(children).matchAll(/"data-slug":"([^"]+)"/g)
  const links = [...slugs].map(([, slug]) => simplifySlug(slug as FullSlug))
  file.data = { slug: slugifyFilePath(path as FilePath), links, ...data }
  const tree: Root = { type: "root", children }
  return [path as FilePath, { type: "markdown" as const, content: [tree, file] as [Root, VFile] }]
}

const asset = (path: string) => [path as FilePath, { type: "other" as const }]
const wiki = (...files: unknown[][]) => new Map(files as [any, any][]) as ContentMap
const titled = (title: string) => ({ frontmatter: { title } }) as Partial<QuartzPluginData>

const pagesBy =
  (find: typeof pagesToParse) =>
  (old: ContentMap, current: ContentMap, ...changed: string[]) => {
    const before = new Map(changed.map((path) => [path as FilePath, old.get(path as FilePath)]))
    return find(current, before).sort()
  }
const parsed = pagesBy(pagesToParse)
const rendered = pagesBy(pagesToRender)

describe("dependent pages", () => {
  test("a changed note brings the pages that embed it, also through another note", () => {
    const files = wiki(
      page("a.md", [embed("b")]),
      page("b.md", [embed("notes/c")]),
      page("notes/c.md"),
      page("linking.md", [link("notes/c")]),
      page("loop.md", [embed("a"), embed("loop")]),
    )
    assert.deepStrictEqual(rendered(files, files, "notes/c.md"), ["a.md", "b.md", "loop.md"])
  })

  test("a note or an image that comes or goes brings the pages that name it", () => {
    const names = [
      page("a.md", [link("Inn")]),
      page("b.md", [link("places/Inn")]),
      page("c.md", [image("../Inn")]),
      page("d.md", [image("./assets/map.webp")]),
      page("e.md", [link("Innkeeper")]),
      page("f.md", [image("./assets/map.webp#east")]),
    ]
    const without = wiki(...names)
    const withInn = wiki(...names, page("places/Inn.md"))
    const withMap = wiki(...names, asset("maps/map.webp"))
    assert.deepStrictEqual(parsed(without, withInn, "places/Inn.md"), ["a.md", "b.md", "c.md"])
    assert.deepStrictEqual(parsed(withInn, without, "places/Inn.md"), ["a.md", "b.md", "c.md"])
    assert.deepStrictEqual(parsed(without, withMap, "maps/map.webp"), ["d.md", "f.md"])
    assert.deepStrictEqual(parsed(withMap, withMap, "maps/map.webp"), [])
  })

  test("a new alias brings the pages that name it", () => {
    const port = page("a.md", [link("Port")])
    const old = wiki(port, page("quay.md"))
    const current = wiki(port, page("quay.md", [], { aliases: ["Old-Town/Port" as FullSlug] }))
    assert.deepStrictEqual(parsed(old, current, "quay.md"), ["a.md"])
    assert.deepStrictEqual(parsed(current, current, "quay.md"), [])
    const moved = wiki(port, page("quay.md", [], { aliases: ["New-Town/Port" as FullSlug] }))
    assert.deepStrictEqual(parsed(current, moved, "quay.md"), ["a.md"])
  })

  test("a session's file that comes or goes brings the note of that session", () => {
    const notes = [`${layout.session_word} 1.md`, `${layout.session_word} 2.md`]
    const file = `${layout.session_assets_dir}/001/transcript.txt`
    const without = wiki(...notes.map((path) => page(path)))
    const withFile = wiki(...notes.map((path) => page(path)), asset(file))
    assert.deepStrictEqual(parsed(withFile, without, file), [notes[0]])
    assert.deepStrictEqual(parsed(without, withFile, file), [notes[0]])
    assert.deepStrictEqual(parsed(withFile, withFile, file), [])
    const unlisted = `${layout.session_assets_dir}/002/README`
    assert.deepStrictEqual(parsed(without, without, unlisted), [notes[1]])
  })

  test("links that change, or the title or draft mark of their page, bring the pages they lead to", () => {
    const targets = [page("x.md"), page("y.md"), page("z.md")]
    const old = wiki(...targets, page("a.md", [link("x"), link("y")], titled("A")))
    const moved = wiki(...targets, page("a.md", [link("y"), link("z")], titled("A")))
    const draft = { frontmatter: { title: "A", draft: true } } as Partial<QuartzPluginData>
    const hidden = wiki(...targets, page("a.md", [link("x"), link("y")], draft))
    const renamed = wiki(...targets, page("a.md", [link("x"), link("y")], titled("B")))
    assert.deepStrictEqual(rendered(old, old, "a.md"), [])
    assert.deepStrictEqual(rendered(old, moved, "a.md"), ["x.md", "z.md"])
    assert.deepStrictEqual(rendered(old, renamed, "a.md"), ["x.md", "y.md"])
    assert.deepStrictEqual(rendered(old, hidden, "a.md"), ["x.md", "y.md"])
  })

  test("the home page and the catalogs always come along, changed pages never do", () => {
    const catalog = { frontmatter: { title: "All", catalog: true } } as Partial<QuartzPluginData>
    const files = wiki(page("index.md"), page("all.md", [], catalog), page("a.md", [embed("a")]))
    assert.deepStrictEqual(rendered(files, files, "a.md"), ["all.md", "index.md"])
    assert.deepStrictEqual(rendered(files, files, "a.md", "index.md"), ["all.md"])
  })
})
