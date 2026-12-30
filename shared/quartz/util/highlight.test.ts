import test from "node:test"
import assert from "node:assert"
import { highlight, splitAtMatches } from "./highlight"

test("characters with a meaning in regular expressions are searched for as they are", () => {
  assert.strictEqual(
    highlight("(old", "the (old anchor)"),
    'the <span class="highlight">(old</span> anchor)',
  )
  for (const term of ["[", "\\", "a+b", "c*", "$", "?"]) {
    assert.deepStrictEqual(splitAtMatches(`x${term}y`, term), ["x", term, "y"])
  }
})

test("text shows as it was written, not as HTML", () => {
  assert.strictEqual(
    highlight("rock", "<b>Rock</b> & roll"),
    '&lt;b&gt;<span class="highlight">Rock</span>&lt;/b&gt; &amp; roll',
  )
})

test("a match never cuts an escaped character in half", () => {
  assert.strictEqual(highlight("amp", "AT&T amp"), 'AT&amp;T <span class="highlight">amp</span>')
})
