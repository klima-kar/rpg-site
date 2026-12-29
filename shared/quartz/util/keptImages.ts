import { createHash, randomUUID } from "crypto"
import fs from "fs"
import path from "path"
import sharp from "sharp"

// WHY: build.sh clears the build tree except node_modules, and clears that when package-lock.json changes
const STORE = path.join("node_modules", ".rpg-site-images")
// WHY: a new build tree has none of its own; build.sh names the folder and deletes what no new tree took for long
const SHARED = process.env.RPG_SITE_SHARED_IMAGES
const CHECKSUM_BYTES = 32

const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest()
export const digest = (data: string | Uint8Array) => sha256(data).toString("hex")

const VERSIONS = digest(
  JSON.stringify([process.versions, sharp.versions, fs.readFileSync("package-lock.json", "utf-8")]),
)
const used = new Set<string>()
let warned = false

async function read(file: string): Promise<Buffer | undefined> {
  const entry = await fs.promises.readFile(file).catch(() => undefined)
  const image = entry?.subarray(CHECKSUM_BYTES)
  return image && sha256(image).equals(entry!.subarray(0, CHECKSUM_BYTES)) ? image : undefined
}

async function write(file: string, image: Buffer): Promise<void> {
  const part = `${file}.${randomUUID()}.part`
  try {
    await fs.promises.mkdir(STORE, { recursive: true })
    await fs.promises.writeFile(part, Buffer.concat([sha256(image), image]))
    await fs.promises.rename(part, file)
  } catch (error) {
    await fs.promises.rm(part, { force: true }).catch(() => {})
    if (!warned) console.warn(`The next build will encode images again, cannot keep them: ${error}`)
    warned = true
  }
}

async function link(from: string, to: string): Promise<void> {
  const part = `${to}.${randomUUID()}.part`
  try {
    await fs.promises.mkdir(path.dirname(to), { recursive: true })
    await fs.promises.link(from, part).catch(() => fs.promises.copyFile(from, part))
    await fs.promises.rename(part, to)
  } catch {
  } finally {
    // WHY: rename leaves `part` when both names are already links to one file
    await fs.promises.rm(part, { force: true }).catch(() => {})
  }
}

async function takeShared(key: string): Promise<Buffer | undefined> {
  if (!SHARED) return undefined
  const file = path.join(SHARED, key)
  const image = await read(file)
  if (!image) return undefined
  const now = new Date()
  await fs.promises.utimes(file, now, now).catch(() => {})
  await link(file, path.join(STORE, key))
  return image
}

/**
 * The image `encode` makes, taken from an earlier build when that one had equal `inputs` and an
 * `encode` with the same source.
 */
export async function keptImage(
  inputs: (string | number)[],
  // WHY: only its own source is in the key, so whatever it uses from outside must be in `inputs`
  encode: () => Promise<Buffer>,
): Promise<Buffer> {
  const key = digest(JSON.stringify([VERSIONS, String(encode), ...inputs]))
  used.add(key)
  const file = path.join(STORE, key)
  const kept = (await read(file)) ?? (await takeShared(key))
  if (kept) return kept
  const image = await encode()
  await write(file, image)
  if (SHARED) await link(file, path.join(SHARED, key))
  return image
}

/** Deletes the kept images this process has not used; only a full build uses all it needs. */
export async function dropUnusedImages(): Promise<void> {
  const names = await fs.promises.readdir(STORE).catch(() => [])
  for (const name of names) {
    if (used.has(name)) continue
    await fs.promises.rm(path.join(STORE, name), { recursive: true, force: true }).catch(() => {})
  }
}
