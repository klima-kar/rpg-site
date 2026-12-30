import test from "node:test"
import assert from "node:assert"
import remarkParse from "remark-parse"
import remarkRehype from "remark-rehype"
import { toHtml } from "hast-util-to-html"
import { PluggableList, unified } from "unified"
import { BuildCtx } from "../../util/ctx"
import { SyntaxHighlighting } from "./syntax"

const highlight = async (markdown: string) => {
  const plugins = SyntaxHighlighting().htmlPlugins!({} as BuildCtx) as PluggableList
  const processor = unified().use(remarkParse).use(remarkRehype).use(plugins)
  return toHtml(await processor.run(processor.parse(markdown)))
}

test("a slow machine colours code the same as a fast one", async (t) => {
  const markdown = '```python\nprint("tide")\n```\n\nInline `len("tide"){:python}`.\n'
  const fast = await highlight(markdown)
  assert.equal(fast.match(/>"tide"</g)?.length, 2, "the block and the inline code are coloured")

  let now = Date.now()
  t.mock.method(Date, "now", () => (now += 60_000))
  assert.equal(await highlight(markdown), fast)
})
