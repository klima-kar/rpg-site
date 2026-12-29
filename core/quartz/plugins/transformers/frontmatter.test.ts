import test, { describe } from "node:test"
import assert from "node:assert"
import { VFile } from "vfile"
import { BuildCtx } from "../../util/ctx"
import { FrontMatter } from "./frontmatter"

function read(yamlText: string) {
  const ctx = { cfg: { configuration: { locale: "en-US" } }, allSlugs: [] } as unknown as BuildCtx
  const [, plugin] = FrontMatter().markdownPlugins!(ctx) as [unknown, () => Function]
  const file = new VFile({ path: "Note.md", value: `---\n${yamlText}\n---\ntext\n` })
  plugin()(undefined, file)
  return file.data.frontmatter!
}

describe("FrontMatter", () => {
  test("reads an empty property as no value", () => {
    const data = read("title:\ntags:\naliases: ~\ncssclasses:\ncreated:\nstatus:")
    assert.strictEqual(data.title, "Note")
    assert.strictEqual(data.tags, null)
    assert.strictEqual(data.aliases, null)
    assert.strictEqual(data.cssclasses, null)
    assert.strictEqual(data.created, null)
    assert.strictEqual(data.status, null)
  })

  test("keeps a date as the text its author wrote", () => {
    assert.strictEqual(read("created: 2024-01-02").created, "2024-01-02")
  })

  test("reads booleans and numbers in the spellings of YAML 1.2", () => {
    const data = read("draft: True\nlevel: 007\nyear: +12\nanswer: yes")
    assert.strictEqual(data.draft, true)
    assert.strictEqual(data.level, 7)
    assert.strictEqual(data.year, 12)
    assert.strictEqual(data.answer, "yes")
  })

  test("reads a note whose template placeholders were never filled in", () => {
    const data = read("title: {{title}}\ntags: [npc]")
    assert.strictEqual(data.title, "[object Object]")
    assert.deepStrictEqual(data.tags, ["npc"])
  })

  test("reads a frontmatter with only comments as an empty one", () => {
    assert.strictEqual(read("# tags: npc\n#").title, "Note")
  })

  test("rejects a second YAML document instead of dropping it", () => {
    assert.throws(() => read("a: 1\n...\nb: 2"), /single document/)
  })
})
