import type { SimpleSlug } from "../../util/path"

export function registerEscapeHandler(outsideContainer: HTMLElement | null, cb: () => void) {
  if (!outsideContainer) return
  function click(this: HTMLElement, e: HTMLElementEventMap["click"]) {
    if (e.target !== this) return
    e.preventDefault()
    e.stopPropagation()
    cb()
  }

  function esc(e: HTMLElementEventMap["keydown"]) {
    if (!e.key.startsWith("Esc")) return
    e.preventDefault()
    cb()
  }

  outsideContainer?.addEventListener("click", click)
  window.addCleanup(() => outsideContainer?.removeEventListener("click", click))
  document.addEventListener("keydown", esc)
  window.addCleanup(() => document.removeEventListener("keydown", esc))
}

const visitedKey = "graph-visited"
export function getVisited(): Set<SimpleSlug> {
  return new Set(JSON.parse(localStorage.getItem(visitedKey) ?? "[]"))
}

export function addToVisited(slug: SimpleSlug) {
  const visited = getVisited()
  visited.add(slug)
  localStorage.setItem(visitedKey, JSON.stringify([...visited]))
}

export function removeAllChildren(node: HTMLElement) {
  while (node.firstChild) {
    node.removeChild(node.firstChild)
  }
}

// AliasRedirect emits HTML redirects which also have the link[rel="canonical"]
// containing the URL it's redirecting to.
// Extracting it here with regex is _probably_ faster than parsing the entire HTML
// with a DOMParser effectively twice (here and later in the SPA code), even if
// way less robust - we only care about our own generated redirects after all.
const canonicalRegex = /<link rel="canonical" href="([^"]*)">/

export async function fetchCanonical(url: URL, request = fetch): Promise<Response> {
  const res = await request(`${url}`)
  if (!res.headers.get("content-type")?.startsWith("text/html")) {
    return res
  }

  // reading the body can only be done once, so we need to clone the response
  // to allow the caller to read it if it's was not a redirect
  const text = await res.clone().text()
  const [_, redirect] = text.match(canonicalRegex) ?? []
  return redirect ? request(`${new URL(redirect, url)}`) : res
}

/**
 * Resolves once the web font of `family` can draw `text` or has failed; never, if its server does not answer.
 * The result is the same font under another name, because pixi keeps its measurements by name.
 */
export async function webFont(family: string, text: string) {
  const stylesheets = [...document.head.querySelectorAll<HTMLLinkElement>("link[onload]")]
  const pending = stylesheets.filter((link) => link.sheet?.media.mediaText !== "all")
  await Promise.all(
    pending.map(
      (link) =>
        new Promise((resolve) => {
          link.addEventListener("load", resolve)
          link.addEventListener("error", resolve)
        }),
    ),
  )
  await document.fonts.load(`1em ${family}`, text).catch(() => {})
  return `${family}, sans-serif`
}
