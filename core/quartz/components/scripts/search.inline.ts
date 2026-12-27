import FlexSearch, { DefaultDocumentSearchResults, FieldOptions } from "flexsearch"
import { registerEscapeHandler, removeAllChildren } from "./util"
import { FullSlug, normalizeRelativeURLs, resolveRelative } from "../../util/path"

interface Item {
  slug: FullSlug
  title: string
  content: string
  tags: string[]
  [key: string]: any
}

// Can be expanded with things like "term" in the future
type SearchType = "basic" | "tags"
let currentSearchTerm: string = ""
const encoder = (str: string): string[] => {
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

type SearchIndex = InstanceType<typeof FlexSearch.Document<Item>>
const createIndex = (fields: string[]): SearchIndex =>
  new FlexSearch.Document<Item>({
    encode: encoder,
    document: {
      id: "slug",
      tag: "tags",
      index: fields.map((field): FieldOptions<Item> => ({ field, tokenize: "forward" })),
    },
  })

const titleIndex = createIndex(["title", "tags"])
const textIndex = createIndex(["content"])
const texts: Map<FullSlug, string> = new Map()
const textStallMs = 15_000
const firstTextResultsMs = 500
const indexingSliceMs = 30

const p = new DOMParser()
const fetchContentCache: Map<FullSlug, Element[]> = new Map()
const contextWindowWords = 30
const numSearchResults = 8
const numTagResults = 5

const tokenizeTerm = (term: string) => {
  const tokens = term.split(/\s+/).filter((t) => t.trim() !== "")
  const tokenLen = tokens.length
  if (tokenLen > 1) {
    for (let i = 1; i < tokenLen; i++) {
      tokens.push(tokens.slice(0, i + 1).join(" "))
    }
  }

  return tokens.sort((a, b) => b.length - a.length) // always highlight longest terms first
}

function highlight(searchTerm: string, text: string, trim?: boolean) {
  const tokenizedTerms = tokenizeTerm(searchTerm)
  let tokenizedText = text.split(/\s+/).filter((t) => t !== "")

  let startIndex = 0
  let endIndex = tokenizedText.length - 1
  if (trim) {
    const includesCheck = (tok: string) =>
      tokenizedTerms.some((term) => tok.toLowerCase().startsWith(term.toLowerCase()))
    const occurrencesIndices = tokenizedText.map(includesCheck)

    let bestSum = 0
    let bestIndex = 0
    for (let i = 0; i < Math.max(tokenizedText.length - contextWindowWords, 0); i++) {
      const window = occurrencesIndices.slice(i, i + contextWindowWords)
      const windowSum = window.reduce((total, cur) => total + (cur ? 1 : 0), 0)
      if (windowSum >= bestSum) {
        bestSum = windowSum
        bestIndex = i
      }
    }

    startIndex = Math.max(bestIndex - contextWindowWords, 0)
    endIndex = Math.min(startIndex + 2 * contextWindowWords, tokenizedText.length - 1)
    tokenizedText = tokenizedText.slice(startIndex, endIndex)
  }

  const slice = tokenizedText
    .map((tok) => {
      // see if this tok is prefixed by any search terms
      for (const searchTok of tokenizedTerms) {
        if (tok.toLowerCase().includes(searchTok.toLowerCase())) {
          const regex = new RegExp(searchTok.toLowerCase(), "gi")
          return tok.replace(regex, `<span class="highlight">$&</span>`)
        }
      }
      return tok
    })
    .join(" ")

  return `${startIndex === 0 ? "" : "..."}${slice}${
    endIndex === tokenizedText.length - 1 ? "" : "..."
  }`
}

function highlightHTML(searchTerm: string, el: HTMLElement) {
  const p = new DOMParser()
  const tokenizedTerms = tokenizeTerm(searchTerm)
  const html = p.parseFromString(el.innerHTML, "text/html")

  const createHighlightSpan = (text: string) => {
    const span = document.createElement("span")
    span.className = "highlight"
    span.textContent = text
    return span
  }

  const highlightTextNodes = (node: Node, term: string) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const nodeText = node.nodeValue ?? ""
      const regex = new RegExp(term.toLowerCase(), "gi")
      const matches = nodeText.match(regex)
      if (!matches || matches.length === 0) return
      const spanContainer = document.createElement("span")
      let lastIndex = 0
      for (const match of matches) {
        const matchIndex = nodeText.indexOf(match, lastIndex)
        spanContainer.appendChild(document.createTextNode(nodeText.slice(lastIndex, matchIndex)))
        spanContainer.appendChild(createHighlightSpan(match))
        lastIndex = matchIndex + match.length
      }
      spanContainer.appendChild(document.createTextNode(nodeText.slice(lastIndex)))
      node.parentNode?.replaceChild(spanContainer, node)
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      if ((node as HTMLElement).classList.contains("highlight")) return
      Array.from(node.childNodes).forEach((child) => highlightTextNodes(child, term))
    }
  }

  for (const term of tokenizedTerms) {
    highlightTextNodes(html.body, term)
  }

  return html.body
}

function setupSearch(searchElement: Element, currentSlug: FullSlug) {
  const container = searchElement.querySelector(".search-container") as HTMLElement
  if (!container) return

  const sidebar = container.closest(".sidebar") as HTMLElement | null

  const searchButton = searchElement.querySelector(".search-button") as HTMLButtonElement
  if (!searchButton) return

  const searchBar = searchElement.querySelector(".search-bar") as HTMLInputElement
  if (!searchBar) return

  const searchLayout = searchElement.querySelector(".search-layout") as HTMLElement
  if (!searchLayout) return

  // WHY: a page cached before the text had its own file has no status line
  const status = searchElement.querySelector(".search-status") as HTMLElement | null
  const showStatus = (state: "loading" | "failed" | "loaded") => {
    if (status) status.textContent = status.dataset[state] ?? ""
  }

  const appendLayout = (el: HTMLElement) => {
    searchLayout.appendChild(el)
  }

  const enablePreview = searchLayout.dataset.preview === "true"
  let preview: HTMLDivElement | undefined = undefined
  let previewInner: HTMLDivElement | undefined = undefined
  const results = document.createElement("div")
  results.className = "results-container"
  appendLayout(results)

  if (enablePreview) {
    preview = document.createElement("div")
    preview.className = "preview-container"
    appendLayout(preview)
  }

  function hideSearch() {
    container.classList.remove("active")
    searchBar.value = "" // clear the input when we dismiss the search
    if (sidebar) sidebar.style.zIndex = ""
    removeAllChildren(results)
    if (preview) {
      removeAllChildren(preview)
    }
    searchLayout.classList.remove("display-results")
    searchButton.focus()
  }

  function showSearch() {
    if (sidebar) sidebar.style.zIndex = "1"
    container.classList.add("active")
    searchBar.focus()
    if (!textLoaded) showStatus("loading")
    void loadTextAndRefresh()
  }

  let onThisPage = true
  window.addCleanup(() => (onThisPage = false))

  let waitingForText = false
  async function loadTextAndRefresh() {
    if (textLoaded || waitingForText) return
    waitingForText = true
    const showFirstTextResults = setInterval(refreshIfEmpty, firstTextResultsMs)
    await loadText().catch(console.error)
    clearInterval(showFirstTextResults)
    waitingForText = false
    if (!onThisPage) return
    showStatus(textLoaded ? "loaded" : "failed")
    textLoaded ? refresh() : refreshIfEmpty()
  }

  function refresh() {
    if (onThisPage && searchLayout.classList.contains("display-results")) void search()
  }

  function refreshIfEmpty() {
    if (results.childElementCount === 0) refresh()
  }

  let currentHover: HTMLInputElement | null = null
  async function shortcutHandler(e: HTMLElementEventMap["keydown"]) {
    if (e.key === "k" && (e.ctrlKey || e.metaKey) && !e.shiftKey) {
      e.preventDefault()
      const searchBarOpen = container.classList.contains("active")
      searchBarOpen ? hideSearch() : showSearch()
      return
    } else if (e.shiftKey && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      // Hotkey to open tag search
      e.preventDefault()
      const searchBarOpen = container.classList.contains("active")
      searchBarOpen ? hideSearch() : showSearch()

      // add "#" prefix for tag search
      searchBar.value = "#"
      return
    }

    if (currentHover) {
      currentHover.classList.remove("focus")
    }

    // If search is active, then we will render the first result and display accordingly
    if (!container.classList.contains("active")) return
    if (e.key === "Enter" && !e.isComposing) {
      // If result has focus, navigate to that one, otherwise pick first result
      if (results.contains(document.activeElement)) {
        const active = document.activeElement as HTMLInputElement
        if (active.classList.contains("no-match")) return
        await displayPreview(active)
        active.click()
      } else {
        const anchor = document.getElementsByClassName("result-card")[0] as HTMLInputElement | null
        if (!anchor || anchor.classList.contains("no-match")) return
        await displayPreview(anchor)
        anchor.click()
      }
    } else if (e.key === "ArrowUp" || (e.shiftKey && e.key === "Tab")) {
      e.preventDefault()
      if (results.contains(document.activeElement)) {
        // If an element in results-container already has focus, focus previous one
        const currentResult = currentHover
          ? currentHover
          : (document.activeElement as HTMLInputElement | null)
        const prevResult = currentResult?.previousElementSibling as HTMLInputElement | null
        currentResult?.classList.remove("focus")
        prevResult?.focus()
        if (prevResult) currentHover = prevResult
        await displayPreview(prevResult)
      }
    } else if (e.key === "ArrowDown" || e.key === "Tab") {
      e.preventDefault()
      // The results should already been focused, so we need to find the next one.
      // The activeElement is the search bar, so we need to find the first result and focus it.
      if (document.activeElement === searchBar || currentHover !== null) {
        const firstResult = currentHover
          ? currentHover
          : (document.getElementsByClassName("result-card")[0] as HTMLInputElement | null)
        const secondResult = firstResult?.nextElementSibling as HTMLInputElement | null
        firstResult?.classList.remove("focus")
        secondResult?.focus()
        if (secondResult) currentHover = secondResult
        await displayPreview(secondResult)
      }
    }
  }

  const formatForDisplay = (
    data: ContentIndex,
    searchType: SearchType,
    term: string,
    slug: FullSlug,
  ) => {
    return {
      slug,
      title: searchType === "tags" ? data[slug].title : highlight(term, data[slug].title ?? ""),
      content: highlight(term, texts.get(slug) ?? "", true),
      tags: highlightTags(searchType, term.substring(1), data[slug].tags),
    }
  }

  function highlightTags(searchType: SearchType, term: string, tags: string[]) {
    if (!tags || searchType !== "tags") {
      return []
    }

    return tags
      .map((tag) => {
        if (tag.toLowerCase().includes(term.toLowerCase())) {
          return `<li><p class="match-tag">#${tag}</p></li>`
        } else {
          return `<li><p>#${tag}</p></li>`
        }
      })
      .slice(0, numTagResults)
  }

  function resolveUrl(slug: FullSlug): URL {
    return new URL(resolveRelative(currentSlug, slug), location.toString())
  }

  const resultToHTML = ({ slug, title, content, tags }: Item) => {
    const htmlTags = tags.length > 0 ? `<ul class="tags">${tags.join("")}</ul>` : ``
    const itemTile = document.createElement("a")
    itemTile.classList.add("result-card")
    itemTile.id = slug
    itemTile.href = resolveUrl(slug).toString()
    itemTile.innerHTML = `
      <h3 class="card-title">${title}</h3>
      ${htmlTags}
      <p class="card-description">${content}</p>
    `
    itemTile.addEventListener("click", (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      hideSearch()
    })

    const handler = (event: MouseEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      hideSearch()
    }

    async function onMouseEnter(ev: MouseEvent) {
      if (!ev.target) return
      const target = ev.target as HTMLInputElement
      await displayPreview(target)
    }

    itemTile.addEventListener("mouseenter", onMouseEnter)
    window.addCleanup(() => itemTile.removeEventListener("mouseenter", onMouseEnter))
    itemTile.addEventListener("click", handler)
    window.addCleanup(() => itemTile.removeEventListener("click", handler))

    return itemTile
  }

  async function displayResults(finalResults: Item[], moreToCome: boolean) {
    const focusedSlug = results.contains(document.activeElement) && document.activeElement?.id
    removeAllChildren(results)
    currentHover = null
    if (finalResults.length === 0 && !moreToCome) {
      results.innerHTML = `<a class="result-card no-match">
          <h3>No results.</h3>
          <p>Try another search term?</p>
      </a>`
    } else {
      results.append(...finalResults.map(resultToHTML))
    }

    if (finalResults.length === 0) {
      // no results, clear previous preview
      if (preview) removeAllChildren(preview)
    } else {
      // focus on first result, then also dispatch preview immediately
      const selected = [...results.children].find((card) => card.id === focusedSlug)
      currentHover = (selected ?? results.firstElementChild) as HTMLInputElement
      currentHover.classList.add("focus")
      if (focusedSlug) currentHover.focus()
      if (!selected) await displayPreview(currentHover)
    }
  }

  async function fetchContent(slug: FullSlug): Promise<Element[]> {
    if (fetchContentCache.has(slug)) {
      return fetchContentCache.get(slug) as Element[]
    }

    const targetUrl = resolveUrl(slug).toString()
    const contents = await fetch(targetUrl)
      .then((res) => res.text())
      .then((contents) => {
        if (contents === undefined) {
          throw new Error(`Could not fetch ${targetUrl}`)
        }
        const html = p.parseFromString(contents ?? "", "text/html")
        normalizeRelativeURLs(html, targetUrl)
        return [...html.getElementsByClassName("popover-hint")]
      })

    fetchContentCache.set(slug, contents)
    return contents
  }

  async function displayPreview(el: HTMLElement | null) {
    if (!searchLayout || !enablePreview || !el || !preview) return
    const slug = el.id as FullSlug
    const innerDiv = await fetchContent(slug).then((contents) =>
      contents.flatMap((el) => [...highlightHTML(currentSearchTerm, el as HTMLElement).children]),
    )
    previewInner = document.createElement("div")
    previewInner.classList.add("preview-inner")
    previewInner.append(...innerDiv)
    preview.replaceChildren(previewInner)

    // scroll to longest
    const highlights = [...preview.getElementsByClassName("highlight")].sort(
      (a, b) => b.innerHTML.length - a.innerHTML.length,
    )
    highlights[0]?.scrollIntoView({ block: "start" })
  }

  function onType() {
    void loadTextAndRefresh()
    void search()
  }

  let lastSearch = 0
  let lastShown = 0
  async function search() {
    const searchNumber = ++lastSearch
    const typed = searchBar.value
    searchLayout.classList.toggle("display-results", typed !== "")
    let searchType: SearchType = typed.startsWith("#") ? "tags" : "basic"
    let query = searchType === "tags" ? typed.substring(1).trim() : typed

    let options: { limit: number; tag?: Record<string, string> } = { limit: numSearchResults }
    const separatorIndex = query.indexOf(" ")
    if (searchType === "tags" && separatorIndex !== -1) {
      // search by title and content index and then filter by tag (implemented in flexsearch)
      const tag = query.substring(0, separatorIndex)
      // return at least 10000 documents, so it is enough to filter them by tag (implemented in flexsearch)
      options = { limit: Math.max(numSearchResults, 10000), tag: { tags: tag } }
      // set search type to basic and remove tag from term for proper highlightning and scroll
      searchType = "basic"
      query = query.substring(separatorIndex + 1).trim()
    }

    const data = await loadTitles()
    const found: DefaultDocumentSearchResults<Item>[] = await Promise.all(
      searchType === "tags"
        ? [titleIndex.searchAsync({ query, index: ["tags"], ...options })]
        : [
            titleIndex.searchAsync({ query, index: ["title"], ...options }),
            textIndex.searchAsync({ query, index: ["content"], ...options }),
          ],
    )
    if (!onThisPage || searchBar.value !== typed || searchNumber < lastShown) return
    lastShown = searchNumber
    currentSearchTerm = query

    // order titles ahead of content
    const slugs = found
      .flat()
      .flatMap(({ result }) => result.slice(0, numSearchResults) as unknown as FullSlug[])
    const finalResults = [...new Set(slugs)].map((slug) =>
      formatForDisplay(data, searchType, query, slug),
    )
    await displayResults(finalResults, searchType === "basic" && waitingForText)
  }

  document.addEventListener("keydown", shortcutHandler)
  window.addCleanup(() => document.removeEventListener("keydown", shortcutHandler))
  searchButton.addEventListener("click", showSearch)
  window.addCleanup(() => searchButton.removeEventListener("click", showSearch))
  searchBar.addEventListener("input", onType)
  window.addCleanup(() => searchBar.removeEventListener("input", onType))

  registerEscapeHandler(container, hideSearch)
}

let sliceStart = 0
async function addInSlices(index: SearchIndex, item: Item) {
  // WHY: indexing a large wiki takes seconds on a phone and must not block typing
  if (performance.now() - sliceStart > indexingSliceMs) {
    await new Promise((resolve) => setTimeout(resolve))
    sliceStart = performance.now()
  }
  index.add(item)
}

let titlesLoad: Promise<ContentIndex> | undefined
function loadTitles(): Promise<ContentIndex> {
  titlesLoad ??= fetchData.then(async (data) => {
    for (const { slug, title, tags } of Object.values(data)) {
      await addInSlices(titleIndex, { slug, title, tags, content: "" })
    }
    return data
  })
  return titlesLoad
}

let textLoaded = false
let textLoad: Promise<void> | undefined
function loadText(): Promise<void> {
  if (!textLoad) {
    const abort = new AbortController()
    textLoad = fetchText(abort)
      .then(() => {
        textLoaded = true
      })
      .finally(() => {
        abort.abort()
        textLoad = undefined
      })
  }
  return textLoad
}

async function fetchText(abort: AbortController) {
  const abortWhenStalled = async <T>(step: Promise<T>): Promise<T> => {
    const timer = setTimeout(() => abort.abort(), textStallMs)
    return step.finally(() => clearTimeout(timer))
  }

  const url = new URL("static/searchText.json", import.meta.url)
  const response = await abortWhenStalled(fetch(url, { signal: abort.signal }))
  if (!response.ok || !response.body) throw new Error(`${url}: ${response.status}`)
  const data = await loadTitles()

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let unfinishedLine = ""
  while (true) {
    const { done, value } = await abortWhenStalled(reader.read())
    if (done) break
    const lines = (unfinishedLine + decoder.decode(value, { stream: true })).split("\n")
    unfinishedLine = lines.pop()!
    for (const line of lines) {
      if (line === "[" || line === "") continue
      const [slug, content] = JSON.parse(line.replace(/,$/, "")) as [FullSlug, string]
      if (!data[slug] || texts.has(slug)) continue
      await addInSlices(textIndex, { slug, title: "", tags: data[slug].tags, content })
      texts.set(slug, content)
    }
  }
  if (unfinishedLine !== "]") throw new Error(`${url} is incomplete`)
}

document.addEventListener("nav", (e: CustomEventMap["nav"]) => {
  for (const element of document.getElementsByClassName("search")) {
    setupSearch(element, e.detail.url)
  }
})
