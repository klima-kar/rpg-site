import test from "node:test"
import assert from "node:assert"
import vm from "node:vm"
import { contentIndexScript } from "./contentIndexScript"
import {
  arriveSlowly,
  dropConnection,
  neverAnswer,
  reply,
  startServer,
  stopHalfway,
} from "./badServer"

const JSON_TYPE = "application/json"
const FILE = "/wiki/static/contentIndex.json"
const index = { page: 1 }
const text = JSON.stringify(index)

async function loadIndex(answers: Parameters<typeof startServer>[0][string]) {
  const server = await startServer({ [FILE]: answers })
  const window: Record<string, unknown> = vm.createContext({
    URL,
    AbortController,
    document: { baseURI: `${server.origin}/wiki/folder/sub/page` },
    fetch,
    setTimeout: (callback: () => void, ms: number) => setTimeout(callback, ms / 100),
    clearTimeout,
  })
  vm.runInContext(contentIndexScript("../../static/contentIndex.json"), window)
  const loaded = window.fetchData as Promise<unknown>
  await loaded.catch(() => {})
  server.stop()
  return { loaded, requests: server.requested.length }
}

test("the content index is asked for again until it has arrived in full", async () => {
  const { loaded, requests } = await loadIndex([
    reply(500, "text/plain"),
    dropConnection,
    neverAnswer,
    stopHalfway(JSON_TYPE, text),
    reply(200, JSON_TYPE, "not json"),
    reply(200, JSON_TYPE, text),
  ])
  assert.deepStrictEqual(await loaded, index)
  assert.strictEqual(requests, 6)
})

test("a content index that arrives slowly is not asked for a second time", async () => {
  const { loaded, requests } = await loadIndex([arriveSlowly(JSON_TYPE, text, 60)])
  assert.deepStrictEqual(await loaded, index)
  assert.strictEqual(requests, 1)
})

test("a wiki without a content index is asked for it once", async () => {
  const { loaded, requests } = await loadIndex([reply(404, "text/html")])
  await assert.rejects(loaded, /contentIndex\.json is missing/)
  assert.strictEqual(requests, 1)
})
