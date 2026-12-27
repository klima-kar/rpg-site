import assert from "node:assert"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import test, { beforeEach } from "node:test"
import { dropUnusedImages, keptImage } from "./keptImages"

const STORE = "node_modules/.rpg-site-images"
const cwd = process.cwd()
let encoded = 0
const encode = async () => Buffer.from(`image ${++encoded}`)
const image = async (...inputs: string[]) => String(await keptImage(inputs, encode))

beforeEach((t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kept-images-"))
  process.chdir(dir)
  encoded = 0
  ;(t as test.TestContext).after(() => {
    process.chdir(cwd)
    fs.rmSync(dir, { recursive: true })
  })
})

test("an image is encoded again only for other inputs or by another encoder", async () => {
  assert.strictEqual(await image("a", "b"), "image 1")
  assert.strictEqual(await image("a", "b"), "image 1")
  assert.strictEqual(await image("ab"), "image 2")
  const quality = (await keptImage(["a", "b"], async () => Buffer.from("quality 70"))).toString()
  assert.strictEqual(quality, "quality 70")
  const other = (await keptImage(["a", "b"], async () => Buffer.from("quality 71"))).toString()
  assert.strictEqual(other, "quality 71")
})

test("a damaged or unreadable image is encoded again and replaced", async () => {
  await image("a")
  const [name] = fs.readdirSync(STORE)
  const file = path.join(STORE, name)
  const whole = fs.readFileSync(file)
  const wrongEnd = Buffer.concat([whole.subarray(0, -1), Buffer.from("?")])
  const damage = [whole.subarray(0, -1), whole.subarray(0, 10), "", wrongEnd]
  for (const [i, entry] of damage.entries()) {
    fs.writeFileSync(file, entry)
    assert.strictEqual(await image("a"), `image ${i + 2}`)
    assert.strictEqual(await image("a"), `image ${i + 2}`)
  }
})

test("an encoder's error is passed on and nothing is kept", async () => {
  const fail = () => Promise.reject(new Error("not an image"))
  await assert.rejects(keptImage(["bad"], fail), /not an image/)
  assert(!fs.existsSync(STORE))
})

test("images this process has not used and the leftovers of a killed one are dropped", async () => {
  await dropUnusedImages()
  await image("a")
  const names = fs.readdirSync(STORE)
  fs.writeFileSync(path.join(STORE, "0".repeat(64)), "old")
  fs.writeFileSync(path.join(STORE, `${names[0]}.1.part`), "half")
  await dropUnusedImages()
  assert.deepStrictEqual(fs.readdirSync(STORE), names)
})

test("without a place to keep them, images are encoded every time with one warning", async (t) => {
  const warn = t.mock.method(console, "warn", () => {})
  fs.writeFileSync("node_modules", "a file")
  assert.strictEqual(await image("a"), "image 1")
  assert.strictEqual(await image("a"), "image 2")
  await dropUnusedImages()
  assert.strictEqual(warn.mock.callCount(), 1)
})
