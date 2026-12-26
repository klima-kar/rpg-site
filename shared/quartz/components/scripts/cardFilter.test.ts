import test from "node:test"
import assert from "node:assert"

test("the card counter is worded by the format the build put on it", async () => {
  const listeners: Record<string, () => void> = {}
  const input = {
    value: "",
    addEventListener: (type: string, listener: () => void) => (listeners[type] = listener),
  }
  const count = { dataset: { format: "{shown} of {total}" }, textContent: "" }
  const cards = ["ana", "mira"].map((search) => ({ dataset: { search }, hidden: false }))
  const root = {
    querySelector: (selector: string) => (selector.startsWith("input") ? input : count),
    querySelectorAll: (selector: string) => (selector.startsWith(".rpg-card") ? cards : []),
  }
  let onNav = () => {}
  Object.assign(globalThis, {
    window: { addCleanup: () => {} },
    document: {
      addEventListener: (_: string, listener: () => void) => (onNav = listener),
      querySelectorAll: () => [root],
    },
  })
  // @ts-ignore
  await import("./cardFilter.inline")
  onNav()

  input.value = "mira"
  listeners.input()
  assert.strictEqual(count.textContent, "1 of 2")

  input.value = ""
  listeners.input()
  assert.strictEqual(count.textContent, "")
})
