import fs from "fs"
import path from "path"
import * as yaml from "js-yaml"

export interface SiteLayout {
  sessions_dir: string
  session_assets_dir: string
  session_word: string
  campaign_context_file: string
  people_dir: string
  party_subdir: string
  factions_subdir: string
  npcs_subdir: string
  locations_dir: string
  items_dir: string
  home_sections: Record<string, { title: string; description: string }>
}

export interface SiteConfig {
  schema_version: number
  language: string
  layout: SiteLayout
  strings?: Record<string, string>
}

export const SITE_FILE = "site.json"
const STRINGS_DIR = "i18n"

function load(): SiteConfig {
  let raw: string
  try {
    raw = fs.readFileSync(SITE_FILE, "utf-8")
  } catch {
    throw new Error(`${SITE_FILE} is missing: run \`rpg-tools site sync\` in the wiki repo`)
  }
  return JSON.parse(raw) as SiteConfig
}

function stringTable(source: string, table: unknown): Record<string, string> {
  if (typeof table !== "object" || table === null || Array.isArray(table)) {
    throw new Error(`${source} is not a map of interface strings`)
  }
  for (const [key, text] of Object.entries(table)) {
    if (typeof text !== "string") {
      throw new Error(
        `${source}: interface string "${key}" is ${JSON.stringify(text) ?? typeof text}, not text`,
      )
    }
  }
  return table as Record<string, string>
}

export function loadStrings(file: string): Record<string, string> {
  if (!fs.existsSync(file)) return {}
  return stringTable(file, yaml.load(fs.readFileSync(file, "utf-8")))
}

export const site: SiteConfig = load()
export const layout: SiteLayout = site.layout

const STRINGS_FILE = path.join(STRINGS_DIR, `${site.language}.yaml`)
const strings: Record<string, string> = {
  ...loadStrings(STRINGS_FILE),
  ...(site.strings && stringTable(`"strings" in ${SITE_FILE}`, site.strings)),
}

/** An interface string (`i18n/<language>.yaml`, site.json's `strings` win), `{name}`s filled in. */
export function t(key: string, vars: Record<string, string | number> = {}): string {
  const text = strings[key]
  if (text === undefined) {
    const file = fs.existsSync(STRINGS_FILE) ? STRINGS_FILE : `${STRINGS_FILE} (no such file)`
    throw new Error(
      `no interface string "${key}" for language "${site.language}": ` +
        `neither rpg-site's ${file} nor "strings" in ${SITE_FILE} has it`,
    )
  }
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  )
}

/** The plural form of the noun `key` (`<key>_one`, `<key>_few`, `<key>_many`) for `n`. */
export function plural(n: number, key: string): string {
  if (n === 1) return t(`${key}_one`)
  if (site.language === "pl" && takesPolishFewForm(n)) return t(`${key}_few`)
  return t(`${key}_many`)
}

function takesPolishFewForm(n: number): boolean {
  const lastDigit = n % 10
  const lastTwoDigits = n % 100
  const isTeen = lastTwoDigits >= 12 && lastTwoDigits <= 14
  return lastDigit >= 2 && lastDigit <= 4 && !isTeen
}

/** The site icon in quartz/static/: the theme's icon.svg when it has one, else icon.png. */
export const ICON_FILE = fs.existsSync(path.join("quartz", "static", "icon.svg"))
  ? "icon.svg"
  : "icon.png"

export const ICON_MIME_TYPE = ICON_FILE.endsWith(".svg") ? "image/svg+xml" : "image/png"

export function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}
