import test from "node:test"
import assert from "node:assert"
import vm from "node:vm"
import { contentIndexScript } from "./contentIndexScript"

function runIndexScript(responses: (() => Promise<Response>)[]) {
  const requested: string[] = []
  const window: Record<string, unknown> = vm.createContext({
    URL,
    AbortController,
    document: { baseURI: "https://test.example.com/wiki/folder/sub/page" },
    fetch: (url: URL, { signal }: RequestInit) => {
      requested.push(url.href)
      return Promise.race([
        responses.shift()!(),
        new Promise((_, reject) => signal!.addEventListener("abort", reject)),
      ])
    },
    setTimeout: (callback: () => void) => setTimeout(callback, 5),
  })
  vm.runInContext(contentIndexScript("../../static/contentIndex.json"), window)
  return { index: window.fetchData as Promise<unknown>, requested }
}

test("the content index is asked for again after an error, a lost connection, a cut-off file and a stall", async () => {
  const { index, requested } = runIndexScript([
    async () => new Response("", { status: 500 }),
    async () => Promise.reject(new TypeError("Failed to fetch")),
    async () => new Response('{"page": '),
    () => new Promise(() => {}),
    async () => Response.json({ page: { title: "Page" } }),
  ])
  assert.deepStrictEqual(await index, { page: { title: "Page" } })
  assert.deepStrictEqual(
    requested,
    Array(5).fill("https://test.example.com/wiki/static/contentIndex.json"),
  )
})
