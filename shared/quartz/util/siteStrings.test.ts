import test, { describe } from "node:test"
import assert from "node:assert"
import fs from "fs"
import os from "os"
import path from "path"
import { loadStrings } from "./site"
import { DEFAULT_NOUN, SECTION_NOUNS } from "../components/rpg/data"
import { CATEGORY_ORDER, KNOWN_FILES } from "../plugins/transformers/sessionAssets"

const STRINGS_DIR = "i18n"
const CODE_DIR = "quartz"
const STRINGS_MODULE = path.join(CODE_DIR, "util", "site.ts")
const PLURAL_FORMS = ["one", "few", "many"]

const KEYS_BY_PREFIX: Record<string, string[]> = {
  asset_: [...CATEGORY_ORDER, ...Object.values(KNOWN_FILES).map((file) => file.label)].map(
    (name) => `asset_${name}`,
  ),
}
const NOUNS_BY_CALL: Record<string, string[]> = {
  sectionNoun: [...Object.values(SECTION_NOUNS), DEFAULT_NOUN],
}
const T_CALL = /t\(\s*(?:"([a-z0-9_]+)"|`([a-z0-9_]+)\$\{[\w.]+\}`)\s*[,)]/y
const PLURAL_CALL = /plural\([^,()]*,\s*(?:"([a-z0-9_]+)"|(\w+)\(\w*\))\s*\)/y

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.name.startsWith(".")) return []
    if (entry.isDirectory()) return sourceFiles(full)
    if (full === STRINGS_MODULE) return []
    return /\.tsx?$/.test(entry.name) && !entry.name.endsWith(".test.ts") ? [full] : []
  })
}

interface CodeScan {
  keys: Set<string>
  unchecked: string[]
}

function keysUsedByTheCode(): CodeScan {
  const code = sourceFiles(CODE_DIR)
    .map((file) => fs.readFileSync(file, "utf-8"))
    .join("\n")
  const keys = new Set<string>()
  const unchecked: string[] = []

  const callSnippet = (index: number) => code.slice(index, code.indexOf("\n", index))

  for (const { index } of code.matchAll(/(?<![\w.$])t\(/g)) {
    T_CALL.lastIndex = index
    const [, key, prefix] = T_CALL.exec(code) ?? []
    const found = key ? [key] : prefix ? KEYS_BY_PREFIX[prefix] : undefined
    if (found) found.forEach((k) => keys.add(k))
    else unchecked.push(callSnippet(index))
  }

  for (const { index } of code.matchAll(/(?<![\w.$])plural\(/g)) {
    PLURAL_CALL.lastIndex = index
    const [, noun, nounFunction] = PLURAL_CALL.exec(code) ?? []
    const nouns = noun ? [noun] : nounFunction ? NOUNS_BY_CALL[nounFunction] : undefined
    if (!nouns) {
      unchecked.push(callSnippet(index))
      continue
    }
    for (const n of nouns) for (const form of PLURAL_FORMS) keys.add(`${n}_${form}`)
  }
  return { keys, unchecked }
}

function languages(): Map<string, Record<string, string>> {
  const tables = new Map<string, Record<string, string>>()
  for (const file of fs.readdirSync(STRINGS_DIR).filter((name) => name.endsWith(".yaml"))) {
    tables.set(path.basename(file, ".yaml"), loadStrings(path.join(STRINGS_DIR, file)))
  }
  return tables
}

describe("i18n/ covers the shared code", () => {
  const tables = languages()
  const { keys, unchecked } = keysUsedByTheCode()

  test("the scan finds the shared code's keys", () => {
    assert(tables.has("en") && tables.has("pl"), "i18n/en.yaml and i18n/pl.yaml")
    for (const key of ["session_label", "entry_few", "item_many", "asset_quotes", "asset_other"]) {
      assert(keys.has(key), `${key} not in: ${[...keys].join(" ")}`)
    }
  })

  test("every t() and plural() call names its key in a way the scan can check", () => {
    assert.deepStrictEqual(unchecked, [])
  })

  test("every language has the same keys", () => {
    const en = Object.keys(tables.get("en")!)
    for (const [language, table] of tables) {
      const missing = en.filter((key) => !Object.hasOwn(table, key))
      const extra = Object.keys(table).filter((key) => !en.includes(key))
      assert.deepStrictEqual(
        { missing, extra },
        { missing: [], extra: [] },
        `i18n/${language}.yaml`,
      )
    }
  })

  test("every key the code uses is in every language", () => {
    for (const [language, table] of tables) {
      const missing = [...keys].filter((key) => !Object.hasOwn(table, key))
      assert.deepStrictEqual(
        missing,
        [],
        `i18n/${language}.yaml lacks strings the shared code uses`,
      )
    }
  })
})

describe("loadStrings", () => {
  function load(yamlText: string): Record<string, string> {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "site-strings-"))
    try {
      const file = path.join(dir, "xx.yaml")
      fs.writeFileSync(file, yamlText)
      return loadStrings(file)
    } finally {
      fs.rmSync(dir, { recursive: true })
    }
  }

  test("reads a map of texts, empty text included", () => {
    assert.deepStrictEqual(load('read_recap: Read →\nsuffix: ""\n'), {
      read_recap: "Read →",
      suffix: "",
    })
  })

  test("rejects an empty entry instead of the text null", () => {
    assert.throws(() => load("read_recap: Read →\nmetadata:\n"), /"metadata" is null, not text/)
  })

  test("rejects a nested map instead of the text [object Object]", () => {
    assert.throws(
      () => load("read_recap: Read →\nasset:\n  quotes: Quotes\n"),
      /"asset" is \{"quotes":"Quotes"\}, not text/,
    )
  })
})
