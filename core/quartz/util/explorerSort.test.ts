import test from "node:test"
import assert from "node:assert"
import { explorerSort } from "./explorerSort"
import { FileTrieNode } from "./fileTrie"

const words =
  "a|A|ą|Ą|c|ć|e|ę|l|ł|Ł|n|ń|o|ó|s|ś|z|ź|ż|Żbik|zbik|Łódź|lodz|resume|résumé|The|Session|session |-|_| |'|(|#|1|2|02|10|100|1.5|IV|".split(
    "|",
  )

function nodes(count: number) {
  let seed = 1
  const random = (limit: number) => (seed = (seed * 48271) % 2147483647) % limit
  return Array.from({ length: count }, () => {
    const displayName = Array.from({ length: 1 + random(4) }, () => words[random(words.length)])
    return { displayName: displayName.join(""), isFolder: random(5) === 0 } as FileTrieNode
  })
}

test("the serialised explorer sort keeps folders first and the localeCompare order", () => {
  const serialised: typeof explorerSort = new Function("return " + explorerSort.toString())()
  const input = nodes(5000)
  const expected = [...input].sort(
    (a, b) =>
      Number(b.isFolder) - Number(a.isFolder) ||
      a.displayName.localeCompare(b.displayName, undefined, {
        numeric: true,
        sensitivity: "base",
      }),
  )

  assert.deepStrictEqual([...input].sort(serialised), expected)
})
