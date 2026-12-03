import test, { describe } from "node:test"
import assert from "node:assert"
import fs from "fs"
import path from "path"
import yaml from "js-yaml"

const STRINGS_DIR = "i18n"
const CODE_DIR = "quartz"

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.name.startsWith(".")) return []
    if (entry.isDirectory()) return sourceFiles(full)
    return /\.tsx?$/.test(entry.name) && !entry.name.endsWith(".test.ts") ? [full] : []
  })
}

function keysUsedByTheCode(): { keys: Set<string>; prefixes: Set<string> } {
  const code = sourceFiles(CODE_DIR)
    .map((file) => fs.readFileSync(file, "utf-8"))
    .join("\n")
  const keys = new Set([...code.matchAll(/\bt\(\s*"([a-z_]+)"/g)].map((m) => m[1]))
  for (const [, noun] of code.matchAll(/\bplural\([^()]*"([a-z]+)"\)/g)) {
    for (const form of ["one", "few", "many"]) keys.add(`${noun}_${form}`)
  }
  const prefixes = new Set([...code.matchAll(/\bt\(\s*`([a-z_]+)\$\{/g)].map((m) => m[1]))
  return { keys, prefixes }
}

function languages(): Map<string, Set<string>> {
  const tables = new Map<string, Set<string>>()
  for (const file of fs.readdirSync(STRINGS_DIR).filter((name) => name.endsWith(".yaml"))) {
    const table = yaml.load(fs.readFileSync(path.join(STRINGS_DIR, file), "utf-8")) as object
    tables.set(path.basename(file, ".yaml"), new Set(Object.keys(table)))
  }
  return tables
}

describe("i18n/ covers the shared code", () => {
  const tables = languages()
  const { keys, prefixes } = keysUsedByTheCode()

  test("the scan finds the shared code's keys", () => {
    assert(tables.has("en") && tables.has("pl"), "i18n/en.yaml and i18n/pl.yaml")
    assert(keys.has("session_label") && keys.has("entry_few"), [...keys].join(" "))
    assert(prefixes.has("asset_"), [...prefixes].join(" "))
  })

  test("every language has the same keys", () => {
    const en = tables.get("en")!
    for (const [language, table] of tables) {
      const missing = [...en].filter((key) => !table.has(key))
      const extra = [...table].filter((key) => !en.has(key))
      assert.deepStrictEqual(
        { missing, extra },
        { missing: [], extra: [] },
        `i18n/${language}.yaml`,
      )
    }
  })

  test("every key the code uses is in every language", () => {
    for (const [language, table] of tables) {
      const missing = [...keys].filter((key) => !table.has(key))
      const prefixesMissing = [...prefixes].filter(
        (prefix) => ![...table].some((key) => key.startsWith(prefix)),
      )
      assert.deepStrictEqual(
        [...missing, ...prefixesMissing],
        [],
        `i18n/${language}.yaml lacks strings the shared code uses`,
      )
    }
  })
})
