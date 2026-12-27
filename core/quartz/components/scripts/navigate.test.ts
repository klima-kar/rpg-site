import test, { after, before, beforeEach } from "node:test"
import assert from "node:assert"
import { createNavigate } from "./navigate"
import {
  arriveSlowly,
  dropConnection,
  neverAnswer,
  reply,
  startServer,
  stopHalfway,
} from "../../util/badServer"

const HTML = "text/html; charset=utf-8"
const STALL_MS = 1_000

const cacheModes = (calls: { arguments: Parameters<typeof fetch> }[]) =>
  calls.map((call) => call.arguments[1]?.cache ?? "default")

let server: Awaited<ReturnType<typeof startServer>>
let seen: string[]
let isLoading: boolean
let hasMessage: boolean
let navigate: (path: string, isBack?: boolean) => Promise<void>
let cancel: () => boolean

before(async () => {
  server = await startServer({
    "/a": [reply(200, HTML, "page a")],
    "/b": [reply(200, HTML, "page b")],
    "/hangs": [neverAnswer],
    "/hangs-once": [neverAnswer, reply(200, HTML, "page at last")],
    "/drops": [dropConnection],
    "/drops-once": [dropConnection, reply(200, HTML, "page read before")],
    "/other-site": [reply(302, HTML, "", { location: "http://127.0.0.1:1/" })],
    "/stops-halfway": [stopHalfway(HTML, "page")],
    "/slow": [arriveSlowly(HTML, "slow page", 150)],
    "/broken": [reply(503, HTML, "error page")],
    "/file": [reply(200, "application/zip", "PK")],
    "/folder": [reply(301, HTML, "", { location: "/folder/" })],
    "/folder/": [reply(200, HTML, "page folder")],
    "/alias": [reply(200, HTML, '<link rel="canonical" href="./folder/">')],
  })
})
after(() => server.stop())

beforeEach(() => {
  seen = []
  isLoading = false
  hasMessage = true
  const path = (url: URL) => url.href.replace(server.origin, "")
  const router = createNavigate(
    {
      startLoading: () => (isLoading = true),
      stopLoading: () => (isLoading = false),
      showPage: async (url, contents, isBack) => {
        seen.push(`${isBack ? "back to" : "show"} ${path(url)}: ${contents}`)
      },
      showFailure: () => {
        if (hasMessage) seen.push("message")
        return hasMessage
      },
      leave: (url, isBack) => seen.push(`${isBack ? "reload" : "leave to"} ${path(url)}`),
    },
    STALL_MS,
  )
  navigate = (target, isBack) => router.navigate(new URL(target, server.origin), isBack)
  cancel = () => router.cancel()
})

test("the last of several links wins, whatever the earlier ones were doing", async () => {
  await Promise.all(["/hangs", "/slow", "/a", "/drops", "/b"].map((path) => navigate(path)))
  assert.deepStrictEqual(seen, ["show /b: page b"])
  assert.strictEqual(isLoading, false)
})

for (const path of ["/hangs", "/drops", "/stops-halfway"]) {
  test(`${path}: the reader stays with a message and can go on`, async () => {
    await navigate(path)
    assert.strictEqual(isLoading, false)
    await navigate("/a")
    assert.deepStrictEqual(seen, ["message", "show /a: page a"])
  })
}

test("a server that answers again after a lost download gets the link, not a message", async () => {
  await navigate("/hangs-once")
  assert.deepStrictEqual(seen, ["leave to /hangs-once"])
})

test("a redirect that only the browser can follow is left to it", async () => {
  await navigate("/other-site")
  assert.deepStrictEqual(seen, ["leave to /other-site"])
})

test("the check for a connection does not trust the HTTP cache", async (t) => {
  const { mock } = t.mock.method(globalThis, "fetch")
  await navigate("/drops")
  assert.deepStrictEqual(seen, ["message"])
  assert.deepStrictEqual(cacheModes(mock.calls), ["default", "no-store"])
})

test("a page cached before the message existed leaves the link to the browser", async () => {
  hasMessage = false
  await navigate("/drops")
  assert.deepStrictEqual(seen, ["leave to /drops"])
})

test("a slow page that keeps arriving is not given up", async () => {
  await navigate("/slow")
  assert.deepStrictEqual(seen, ["show /slow: slow page"])
})

test("files and server errors are left to the browser", async () => {
  await navigate("/file")
  await navigate("/broken")
  assert.deepStrictEqual(seen, ["leave to /file", "leave to /broken"])
  assert.strictEqual(isLoading, false)
})

test("redirects end at the address of the page itself", async () => {
  await navigate("/folder#part")
  await navigate("/alias")
  assert.deepStrictEqual(seen, ["show /folder/#part: page folder", "show /folder/: page folder"])
})

test("back cancels a link, and links wait for a pending back", async () => {
  const link = navigate("/hangs")
  const back = navigate("/slow", true)
  const ignored = navigate("/b")
  await Promise.all([link, back, ignored])
  await navigate("/a")
  assert.deepStrictEqual(seen, ["back to /slow: slow page", "show /a: page a"])
})

test("a back that cannot be loaded is left to the browser, which already shows its address", async () => {
  await navigate("/drops", true)
  await navigate("/a")
  assert.deepStrictEqual(seen, ["reload /drops", "show /a: page a"])
})

test("back asks the server first and takes an old copy only when that fails", async (t) => {
  const { mock } = t.mock.method(globalThis, "fetch")
  await navigate("/a", true)
  assert.deepStrictEqual(cacheModes(mock.calls), ["default"])
  mock.resetCalls()
  await navigate("/drops-once", true)
  assert.deepStrictEqual(cacheModes(mock.calls), ["default", "only-if-cached"])
  assert.deepStrictEqual(seen, ["back to /a: page a", "back to /drops-once: page read before"])
})

test("a back overtaken by the next one is not asked for again", async (t) => {
  const { mock } = t.mock.method(globalThis, "fetch")
  await Promise.all([navigate("/hangs", true), navigate("/a", true)])
  assert.deepStrictEqual(cacheModes(mock.calls), ["default", "default"])
  assert.deepStrictEqual(seen, ["back to /a: page a"])
})

test("a jump within the page drops a pending link, but waits for a pending back", async () => {
  const link = navigate("/slow")
  assert.strictEqual(cancel(), true)
  assert.strictEqual(isLoading, false)
  await link
  const back = navigate("/slow", true)
  assert.strictEqual(cancel(), false)
  await back
  assert.deepStrictEqual(seen, ["back to /slow: slow page"])
})
