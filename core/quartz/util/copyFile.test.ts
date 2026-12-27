import test, { describe } from "node:test"
import assert from "node:assert"
import fs from "fs"
import os from "os"
import path from "path"
import { copyFile } from "./copyFile"

describe("copyFile", () => {
  const inTempDir = async (run: (at: (name: string) => string) => Promise<void>) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "copy-file-"))
    try {
      await run((name) => path.join(dir, name))
    } finally {
      fs.rmSync(dir, { recursive: true })
    }
  }

  test("creates a new file", () =>
    inTempDir(async (at) => {
      fs.writeFileSync(at("src"), "new")
      await copyFile(at("src"), at("dest"))
      assert.strictEqual(fs.readFileSync(at("dest"), "utf8"), "new")
    }))

  test("replaces an existing, longer file", () =>
    inTempDir(async (at) => {
      fs.writeFileSync(at("src"), "new")
      fs.writeFileSync(at("dest"), "old and longer")
      await copyFile(at("src"), at("dest"))
      assert.strictEqual(fs.readFileSync(at("dest"), "utf8"), "new")
    }))

  test("keeps the existing file when the source is gone", () =>
    inTempDir(async (at) => {
      fs.writeFileSync(at("dest"), "old")
      await assert.rejects(copyFile(at("src"), at("dest")), { code: "ENOENT" })
      assert.strictEqual(fs.readFileSync(at("dest"), "utf8"), "old")
    }))
})
