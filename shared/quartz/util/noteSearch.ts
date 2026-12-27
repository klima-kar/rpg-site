export const encoder = (str: string): string[] => {
  const tokens: string[] = []
  let bufferStart = -1
  let bufferEnd = -1
  const lower = str.toLowerCase()

  let i = 0
  for (const char of lower) {
    const code = char.codePointAt(0)!

    const isCJK =
      (code >= 0x3040 && code <= 0x309f) ||
      (code >= 0x30a0 && code <= 0x30ff) ||
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0xac00 && code <= 0xd7af) ||
      (code >= 0x20000 && code <= 0x2a6df)

    const isWhitespace = code === 32 || code === 9 || code === 10 || code === 13

    if (isCJK) {
      if (bufferStart !== -1) {
        tokens.push(lower.slice(bufferStart, bufferEnd))
        bufferStart = -1
      }
      tokens.push(char)
    } else if (isWhitespace) {
      if (bufferStart !== -1) {
        tokens.push(lower.slice(bufferStart, bufferEnd))
        bufferStart = -1
      }
    } else {
      if (bufferStart === -1) bufferStart = i
      bufferEnd = i + char.length
    }

    i += char.length
  }

  if (bufferStart !== -1) {
    tokens.push(lower.slice(bufferStart))
  }

  return tokens
}

export interface Words {
  text: string
  count: number
}

export const toWords = (str: string): Words => {
  const tokens = encoder(str)
  return { text: ` ${tokens.join(" ")}`, count: tokens.length }
}

const textParts = 9

function rankOf(terms: string[], { text, count }: Words): number | undefined {
  let worstRank = 0
  for (const [termIndex, term] of terms.entries()) {
    const start = text.indexOf(` ${term}`)
    if (start === -1) return undefined
    let wordsBefore = 0
    for (let at = 0; at < start; at++) if (text[at] === " ") wordsBefore++
    const part =
      wordsBefore === 0 || count <= textParts
        ? wordsBefore
        : Math.floor(((textParts - 1) / count) * wordsBefore + 1)
    worstRank = Math.max(worstRank, part * terms.length + termIndex)
  }
  return worstRank
}

/**
 * Finds the notes where each word of the query starts some word. Notes that have all of them near the beginning come
 * first; the place counts in ninths of the text, and notes equal in that keep their order.
 */
export function findNotes<Note>(
  query: string,
  notes: Note[],
  wordsOf: (note: Note) => Words | undefined,
  limit: number,
): Note[] {
  const terms = [...new Set(encoder(query))]
  if (terms.length === 0) return []
  return notes
    .flatMap((note) => {
      const words = wordsOf(note)
      const rank = words && rankOf(terms, words)
      return rank === undefined ? [] : [{ note, rank }]
    })
    .sort((a, b) => a.rank - b.rank)
    .slice(0, limit)
    .map(({ note }) => note)
}
