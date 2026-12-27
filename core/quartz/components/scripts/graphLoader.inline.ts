import { addToVisited, registerEscapeHandler } from "./util"
import { FullSlug, getFullSlug, simplifySlug } from "../../util/path"

declare const GRAPH_RENDERER: string
type Renderer = typeof import("./graph.lazy")

const downloadTimeout = 20_000
let downloads = 0
let renderer: Promise<Renderer> | undefined

function loadRenderer(): Promise<Renderer> {
  if (renderer) return renderer

  const url = new URL(GRAPH_RENDERER, import.meta.url)
  // WHY: a browser may repeat the result of a failed or hanging import() of the same address
  if (downloads++ > 0) url.searchParams.set("retry", String(downloads))

  const download: Promise<Renderer> = import(url.href)
  const timeout = new Promise<never>((_, reject) => {
    setTimeout(() => reject(new Error("The graph takes too long to download")), downloadTimeout)
  })
  renderer = Promise.race([download, timeout])
  renderer.catch(() => (renderer = undefined))
  download.then(
    () => (renderer = download),
    () => {},
  )
  return renderer
}

async function renderGraph(container: HTMLElement, slug: FullSlug, signal: AbortSignal) {
  const { renderGraph } = await loadRenderer()
  if (!signal.aborted) await renderGraph(container, slug, signal)
}

let localGraphs = new AbortController()
let globalGraphs = new AbortController()

document.addEventListener("nav", (e: CustomEventMap["nav"]) => {
  const slug = e.detail.url
  addToVisited(simplifySlug(slug))

  function renderLocalGraphs() {
    localGraphs.abort()
    localGraphs = new AbortController()
    const { signal } = localGraphs
    const observer = new IntersectionObserver(
      (entries) => {
        for (const { isIntersecting, target } of entries) {
          if (!isIntersecting) continue
          observer.unobserve(target)
          renderGraph(target as HTMLElement, slug, signal).catch(console.error)
        }
      },
      { rootMargin: "100%" },
    )
    signal.addEventListener("abort", () => observer.disconnect())
    for (const container of document.getElementsByClassName("graph-container")) {
      observer.observe(container)
    }
  }

  renderLocalGraphs()
  document.addEventListener("themechange", renderLocalGraphs)

  const containers = [...document.getElementsByClassName("global-graph-outer")] as HTMLElement[]
  function renderGlobalGraph() {
    globalGraphs.abort()
    globalGraphs = new AbortController()
    const { signal } = globalGraphs
    const slug = getFullSlug(window)
    for (const container of containers) {
      container.classList.add("active")
      const sidebar = container.closest(".sidebar") as HTMLElement
      if (sidebar) {
        sidebar.style.zIndex = "1"
      }

      const graphContainer = container.querySelector(".global-graph-container") as HTMLElement
      registerEscapeHandler(container, hideGlobalGraph)
      if (graphContainer) {
        renderGraph(graphContainer, slug, signal).catch((err) => {
          console.error(err)
          if (!signal.aborted) hideGlobalGraph()
        })
      }
    }
  }

  function hideGlobalGraph() {
    globalGraphs.abort()
    for (const container of containers) {
      container.classList.remove("active")
      const sidebar = container.closest(".sidebar") as HTMLElement
      if (sidebar) {
        sidebar.style.zIndex = ""
      }
    }
  }

  function shortcutHandler(e: HTMLElementEventMap["keydown"]) {
    if (e.key === "g" && (e.ctrlKey || e.metaKey) && !e.shiftKey) {
      e.preventDefault()
      const anyGlobalGraphOpen = containers.some((container) =>
        container.classList.contains("active"),
      )
      anyGlobalGraphOpen ? hideGlobalGraph() : renderGlobalGraph()
    }
  }

  const containerIcons = document.getElementsByClassName("global-graph-icon")
  Array.from(containerIcons).forEach((icon) => {
    icon.addEventListener("click", renderGlobalGraph)
    window.addCleanup(() => icon.removeEventListener("click", renderGlobalGraph))
  })

  document.addEventListener("keydown", shortcutHandler)
  window.addCleanup(() => {
    document.removeEventListener("themechange", renderLocalGraphs)
    document.removeEventListener("keydown", shortcutHandler)
    localGraphs.abort()
    globalGraphs.abort()
  })
})
