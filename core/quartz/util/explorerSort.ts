import { FileTrieNode } from "./fileTrie"

// WHY: the Explorer sends this function to the browser as source text, so it can use neither imports nor module variables
export function explorerSort(a: FileTrieNode, b: FileTrieNode): number {
  if (a.isFolder !== b.isFolder) {
    return a.isFolder ? -1 : 1
  }

  const cache = globalThis as { explorerCollator?: Intl.Collator }
  cache.explorerCollator ??= new Intl.Collator(undefined, { numeric: true, sensitivity: "base" })
  return cache.explorerCollator.compare(a.displayName, b.displayName)
}
