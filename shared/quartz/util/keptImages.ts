import { createHash, randomUUID } from "crypto"
import fs from "fs"
import path from "path"
import sharp from "sharp"

// WHY: build.sh clears the build tree except node_modules, and clears that when package-lock.json changes
const STORE = path.join("node_modules", ".rpg-site-images")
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
  const kept = await read(file)
  if (kept) return kept
  const image = await encode()
  await write(file, image)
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
