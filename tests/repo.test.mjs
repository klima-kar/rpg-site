import assert from "node:assert"
import fs from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import test from "node:test"

const ROOT = path.join(import.meta.dirname, "..")
const TREE = process.env.RPG_SITE_TREE ?? path.join(ROOT, ".work", "tree")
const yaml = createRequire(path.join(TREE, "package.json"))("js-yaml")
const WORKFLOWS = path.join(ROOT, ".github", "workflows")

const CALLERS =
  "the wikis' platform.yml and rpg-tools templates/new-campaign, which call wiki.yml@main"
const INPUTS_CALLERS_USE = {
  deploy: "boolean",
  refresh: "boolean",
  "extra-files": "string",
  "node-version": "string",
}
const PERMISSIONS_CALLERS_GRANT = {
  contents: ["read"],
  pages: ["read", "write"],
  "id-token": ["write"],
}

const wiki = yaml.load(fs.readFileSync(path.join(WORKFLOWS, "wiki.yml"), "utf-8"))
const inputs = wiki.on.workflow_call.inputs

test("no file is in both core/ and shared/, where one copy would never be built", () => {
  const files = (dir) =>
    fs
      .readdirSync(path.join(ROOT, dir), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => path.relative(path.join(ROOT, dir), path.join(entry.parentPath, entry.name)))
  const core = new Set(files("core"))
  assert.deepStrictEqual(
    files("shared").filter((file) => core.has(file)),
    [],
    "edit the file in core/ instead of adding a copy to shared/",
  )
})

test("wiki.yml keeps the inputs its callers pass", () => {
  for (const [name, type] of Object.entries(INPUTS_CALLERS_USE)) {
    assert.strictEqual(inputs[name]?.type, type, `input ${name}: first change ${CALLERS}`)
  }
})

test("wiki.yml asks its callers for nothing new", () => {
  for (const [name, input] of Object.entries(inputs)) {
    assert(
      !input.required && "default" in input,
      `input ${name} needs a default, or it breaks ${CALLERS}`,
    )
  }
  for (const [id, job] of Object.entries({ "(top level)": wiki, ...wiki.jobs })) {
    for (const [scope, access] of Object.entries(job.permissions ?? {})) {
      assert(
        access === "none" || PERMISSIONS_CALLERS_GRANT[scope]?.includes(access),
        `${id}: ${scope}: ${access} is not granted by ${CALLERS}`,
      )
    }
  }
})

test("the workflows use no secret besides GITHUB_TOKEN", () => {
  for (const file of fs.readdirSync(WORKFLOWS)) {
    const text = fs.readFileSync(path.join(WORKFLOWS, file), "utf-8")
    const used = [...text.matchAll(/\bsecrets(?:\.(\w+)|\s*[:[]|\))/g)].filter(
      ([, name]) => name !== "GITHUB_TOKEN",
    )
    assert.deepStrictEqual(
      used.map(([match]) => match),
      [],
      file,
    )
  }
})
