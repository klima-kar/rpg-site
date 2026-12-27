import test from "node:test"
import assert from "node:assert"
import { findNotes, toWords } from "./noteSearch"

const find = (query: string, texts: string[], limit = 8) => findNotes(query, texts, toWords, limit)
const wordAt = (position: number, name: string) => {
  const words = Array(90).fill("filler")
  words[position] = "harbor"
  return [...words, name].join(" ")
}

test("a query word matches the start of a word, in any letter case", () => {
  const texts = ["Żółta łódź", "Pod żółtym", "Nieżółty", "zolta"]
  assert.deepStrictEqual(find("ŻÓŁT", texts), ["Żółta łódź", "Pod żółtym"])
  assert.deepStrictEqual(find("(o", ["port (old)", "port o"]), ["port (old)"])
  assert.deepStrictEqual(find("界", ["hello世界", "hello"]), ["hello世界"])
})

test("every query word has to match, in any order", () => {
  const texts = ["the old harbor", "the old mill", "a harbor older than the town"]
  assert.deepStrictEqual(find("harbor old", texts), [texts[0], texts[2]])
  assert.deepStrictEqual(find("harbor zebra", texts), [])
})

test("notes with the word earlier come first, nearly equal ones keep their order", () => {
  const [late, early, almostAsEarly] = [wordAt(80, "a"), wordAt(14, "b"), wordAt(13, "c")]
  assert.deepStrictEqual(find("harbor", [late, early, almostAsEarly]), [early, almostAsEarly, late])
  assert.deepStrictEqual(find("harbor", [late, early, almostAsEarly], 1), [early])
})

test("an empty query finds nothing", () => {
  assert.deepStrictEqual(find("  ", ["harbor"]), [])
})
