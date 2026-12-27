import assert from "node:assert"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import test, { describe } from "node:test"
import { crc32 } from "node:zlib"
import { Element, Properties, Root } from "hast"
import sharp from "sharp"
import { BuildCtx } from "./ctx"
import {
  deleteCopies,
  Images,
  imgAttrs,
  pageImage,
  prepareBodyImages,
  readImages,
  rewriteCopies,
  writeCopies,
} from "./images"
import { FilePath, FullSlug } from "./path"

const PAGE = "01-Notes/A" as FullSlug
const images: Images = new Map([
  ["assets/big.webp", { width: 1600, height: 900 }],
  ["assets/medium.webp", { width: 800, height: 600 }],
  ["assets/small.webp", { width: 400, height: 400 }],
  ["assets/Łódź,-nocą.webp", { width: 1000, height: 1000 }],
])

describe("pageImage", () => {
  test("names the copies that are clearly smaller than the image, then the image", () => {
    assert.strictEqual(
      pageImage(images, PAGE, "../assets/big.webp").srcset,
      "../assets/big.webp.480.webp 480w, ../assets/big.webp.850.webp 850w, ../assets/big.webp 1600w",
    )
    assert.strictEqual(
      pageImage(images, PAGE, "../assets/medium.webp").srcset,
      "../assets/medium.webp.480.webp 480w, ../assets/medium.webp 800w",
    )
  })

  test("names the copies of an image with a fragment or a query", () => {
    const { srcset } = pageImage(images, PAGE, "../assets/big.webp")
    for (const src of ["../assets/big.webp#center", "../assets/big.webp?v=1#center"]) {
      assert.deepStrictEqual(pageImage(images, PAGE, src).srcset, srcset)
      assert.strictEqual(pageImage(images, PAGE, src).src, src)
    }
  })

  test("leaves small, unknown and external images alone", () => {
    for (const src of [
      "../assets/small.webp",
      "../assets/map.svg",
      "https://example.com/big.webp",
    ]) {
      assert.deepStrictEqual(pageImage(images, PAGE, src), { src })
    }
  })

  test("encodes what would break a srcset, also in a src that is encoded already", () => {
    for (const src of ["../assets/Łódź,-nocą.webp", encodeURI("../assets/Łódź,-nocą.webp")]) {
      const { srcset } = pageImage(images, PAGE, src)
      assert.match(
        srcset!,
        /^\.\.\/assets\/%C5%81%C3%B3d%C5%BA%2C-noc%C4%85\.webp\.480\.webp 480w, /,
      )
    }
  })
})

test("sizes grow for an image wider than the box it covers, but not on a dense phone", () => {
  const box = { px: 200, phone: { upTo: 800, vw: 45 }, coverRatio: 1 }
  assert.strictEqual(
    imgAttrs({ src: "a", srcset: "b", size: { width: 1600, height: 800 } }, box).sizes,
    "(max-width: 450px) and (min-resolution: 2.5dppx) 60vw, (max-width: 800px) 90vw, 400px",
  )
})

describe("prepareBodyImages", () => {
  const prepare = (page: FullSlug, ...all: Properties[]) => {
    const children = all.map((properties): Element => ({
      type: "element",
      tagName: "img",
      properties,
      children: [],
    }))
    prepareBodyImages({ type: "root", children } as Root, images, page)
    return children.map((child) => child.properties)
  }

  test("loads the first image at once and the others when scrolled to", () => {
    const [first, second] = prepare(PAGE, { src: "../a.svg" }, { src: "../b.svg" })
    assert.deepStrictEqual(first, { src: "../a.svg", fetchPriority: "high" })
    assert.deepStrictEqual(second, { src: "../b.svg", loading: "lazy", decoding: "async" })
    assert.strictEqual(prepare("index" as FullSlug, { src: "./a.svg" })[0].loading, "lazy")
  })

  test("reserves the image's own size, unless the author set one", () => {
    const [auto, sized] = prepare(
      PAGE,
      { src: "../assets/big.webp", width: "auto", height: "auto" },
      { src: "../assets/big.webp", width: "300", height: "auto" },
    )
    assert.deepStrictEqual([auto.width, auto.height, auto["data-natural-size"]], [1600, 900, ""])
    assert.deepStrictEqual(sized, {
      src: "../assets/big.webp",
      width: "300",
      height: "auto",
      loading: "lazy",
      decoding: "async",
    })
  })

  test("asks for a wider image where the note has no right column", () => {
    const image = { src: "../assets/big.webp" }
    assert.match(String(prepare(PAGE, { ...image })[0].sizes), / 850px$/)
    assert.match(String(prepare("01-Notes/index" as FullSlug, { ...image })[0].sizes), / 1170px$/)
  })
})

test("copies are written for still images only and follow a changed image", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "images-"))
  t.after(() => fs.rmSync(dir, { recursive: true }))
  const directory = path.join(dir, "in")
  const output = path.join(dir, "out")
  fs.mkdirSync(path.join(directory, "my pictures"), { recursive: true })

  const picture = (width: number, height: number, background = "#a40") =>
    sharp({ create: { width, height, channels: 3, background } })
  const longName = `${"ż".repeat(122)}.webp`
  const files = [
    "my pictures/a b.png",
    "turned.jpg",
    "small.webp",
    "moving.webp",
    "broken.webp",
    "cut.jpg",
    "moving.png",
    longName,
  ] as FilePath[]
  await picture(1000, 500).toFile(path.join(directory, files[0]))
  await picture(900, 600).withMetadata({ orientation: 6 }).toFile(path.join(directory, files[1]))
  await picture(300, 300).toFile(path.join(directory, files[2]))
  const frames = await Promise.all(
    ["#a40", "#04a"].map((colour) => picture(1000, 500, colour).png().toBuffer()),
  )
  await sharp(frames, { join: { animated: true } }).toFile(path.join(directory, files[3]))
  fs.writeFileSync(path.join(directory, files[4]), "not an image")
  const whole = await picture(1000, 500).jpeg().toBuffer()
  fs.writeFileSync(path.join(directory, files[5]), whole.subarray(0, whole.length / 2))

  const still = await picture(1000, 500).png().toBuffer()
  const signatureAndHeader = 33
  const animation = Buffer.concat([Buffer.from([0, 0, 0, 8]), Buffer.from("acTL"), Buffer.alloc(8)])
  const checksum = Buffer.alloc(4)
  checksum.writeUInt32BE(crc32(animation.subarray(4)))
  fs.writeFileSync(
    path.join(directory, files[6]),
    Buffer.concat([
      still.subarray(0, signatureAndHeader),
      animation,
      checksum,
      still.subarray(signatureAndHeader),
    ]),
  )

  await picture(1000, 500).toFile(path.join(directory, longName))

  const warn = t.mock.method(console, "warn", () => {})
  const ctx = {
    argv: { directory, output },
    images: await readImages(directory, files),
  } as unknown as BuildCtx
  await writeCopies(ctx, files)
  const warnings = warn.mock.calls.map((call) => String(call.arguments[0])).sort()
  assert.strictEqual(warnings.length, 3)
  assert.match(warnings[0], /^Cannot resize .*cut\.jpg, using the original/)
  assert.match(warnings[1], /^Cannot resize .*cut\.jpg, using the original/)
  assert.match(warnings[2], /^No smaller copies of broken\.webp/)

  const written = () =>
    (fs.readdirSync(output, { recursive: true }) as string[]).filter((name) => /\.\w+$/.test(name))
  const width = async (name: string) => (await sharp(path.join(output, name)).metadata()).width
  assert.deepStrictEqual(written().sort(), [
    "cut.jpg.480.webp",
    "cut.jpg.850.webp",
    "my-pictures/a-b.png.480.webp",
    "my-pictures/a-b.png.850.webp",
    "turned.jpg.480.webp",
  ])
  assert.strictEqual(await width("my-pictures/a-b.png.850.webp"), 850)
  assert(
    fs
      .readFileSync(path.join(output, "cut.jpg.850.webp"))
      .equals(whole.subarray(0, whole.length / 2)),
  )

  await picture(300, 300).toFile(path.join(directory, "new.png"))
  fs.renameSync(path.join(directory, "new.png"), path.join(directory, files[0]))
  await rewriteCopies(ctx, files[0])
  assert.strictEqual(await width("my-pictures/a-b.png.850.webp"), 300)
  await deleteCopies(ctx, files[0])
  await rewriteCopies(ctx, longName as FilePath)
  await deleteCopies(ctx, longName as FilePath)
  assert(!written().some((name) => name.startsWith("my-pictures")))
})
