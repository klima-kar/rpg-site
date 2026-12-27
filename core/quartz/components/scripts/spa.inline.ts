import micromorph from "micromorph"
import { FullSlug, RelativeURL, getFullSlug, normalizeRelativeURLs } from "../../util/path"
import { fetchCanonical } from "./util"

const NODE_TYPE_ELEMENT = 1
let announcer = document.createElement("route-announcer")
const isElement = (target: EventTarget | null): target is Element =>
  (target as Node)?.nodeType === NODE_TYPE_ELEMENT
const isLocalUrl = (href: string) => {
  try {
    const url = new URL(href)
    if (window.location.origin === url.origin) {
      return true
    }
  } catch (e) {}
  return false
}

const isSamePage = (url: URL): boolean => {
  const sameOrigin = url.origin === window.location.origin
  const samePath = url.pathname === window.shownUrl.pathname
  return sameOrigin && samePath
}

const getOpts = ({ target }: Event): { url: URL; scroll?: boolean } | undefined => {
  if (!isElement(target)) return
  if (target.attributes.getNamedItem("target")?.value === "_blank") return
  const a = target.closest("a")
  if (!a) return
  if ("routerIgnore" in a.dataset) return
  const { href } = a
  if (!isLocalUrl(href)) return
  // WHY: until a back/forward download ends, the address, and with it a.href, is not of the page on screen
  const url = new URL(a.getAttribute("href") ?? href, window.shownUrl)
  return { url, scroll: "routerNoscroll" in a.dataset ? false : undefined }
}

function notifyNav(url: FullSlug) {
  const index = fetchData
  let isShown = true
  window.addCleanup(() => (isShown = false))
  // WHY: a script still waiting for the index of a page already left would draw into the next page as well
  window.fetchData = new Promise((resolve) =>
    index.then(
      (data) => isShown && resolve(data),
      () => {},
    ),
  )
  const event: CustomEventMap["nav"] = new CustomEvent("nav", { detail: { url } })
  document.dispatchEvent(event)
  window.fetchData = index
}

const cleanupFns: Set<(...args: any[]) => void> = new Set()
window.addCleanup = (fn) => cleanupFns.add(fn)

function startLoading() {
  document.querySelector(".navigation-failed")?.setAttribute("hidden", "")
  const loadingBar = document.createElement("div")
  loadingBar.className = "navigation-progress"
  loadingBar.style.width = "0"
  if (!document.body.contains(loadingBar)) {
    document.body.appendChild(loadingBar)
  }

  setTimeout(() => {
    loadingBar.style.width = "80%"
  }, 100)
}

function stopLoading() {
  document.querySelector(".navigation-progress")?.remove()
}

const responseLimitMs = 15_000
let navigation: AbortController | undefined
let shownEntry = -1
let shownScroll: number | undefined

function cancelNavigation() {
  navigation?.abort()
  navigation = undefined
  stopLoading()
}

function pushEntry(url: URL) {
  history.pushState({ entry: (history.state?.entry ?? shownEntry) + 1 }, "", url)
}

function markShown() {
  window.shownUrl = new URL(window.location.href)
  shownScroll = undefined
  shownEntry = history.state?.entry ?? shownEntry + 1
  history.replaceState({ entry: shownEntry }, "")
}

function stayOnShownPage() {
  stopLoading()
  const message = document.querySelector(".navigation-failed")
  message?.removeAttribute("hidden")
  // WHY: hiding and showing it within one frame does not restart the fade-out
  message?.getAnimations().forEach((animation) => (animation.currentTime = 0))
  const distance = shownEntry - history.state?.entry
  if (!distance) return
  // WHY: the browser has begun a smooth scroll to the place saved for the page that did not load
  const top = shownScroll
  const scrollBack = () => window.scrollTo({ top, behavior: "instant" })
  window.addEventListener("popstate", () => requestAnimationFrame(scrollBack), { once: true })
  history.go(distance)
}

let p: DOMParser
async function downloadPage(url: URL, request: typeof fetch) {
  const res = await fetchCanonical(url, request)
  // WHY: GitHub Pages redirects folder pages to a trailing slash; keep it so relative links resolve
  const finalUrl = new URL(res.url)
  if (finalUrl.origin === url.origin && finalUrl.pathname !== url.pathname) {
    url = new URL(finalUrl.pathname + url.search + url.hash, url.origin)
  }
  const isHtml = res.headers.get("content-type")?.startsWith("text/html")
  if (!isHtml || res.status >= 500) return
  return { url, contents: await res.text() }
}

async function showPage(url: URL, contents: string, isBack: boolean) {
  p = p || new DOMParser()
  const event: CustomEventMap["prenav"] = new CustomEvent("prenav", { detail: {} })
  document.dispatchEvent(event)

  cleanupFns.forEach((fn) => fn())
  cleanupFns.clear()

  const html = p.parseFromString(contents, "text/html")
  normalizeRelativeURLs(html, url)

  let title = html.querySelector("title")?.textContent
  if (title) {
    document.title = title
  } else {
    const h1 = document.querySelector("h1")
    title = h1?.innerText ?? h1?.textContent ?? url.pathname
  }
  if (announcer.textContent !== title) {
    announcer.textContent = title
  }
  announcer.dataset.persist = ""
  html.body.appendChild(announcer)

  await micromorph(document.body, html.body)

  if (!isBack) {
    if (url.hash) {
      const el = document.getElementById(decodeURIComponent(url.hash.substring(1)))
      el?.scrollIntoView()
    } else {
      window.scrollTo({ top: 0 })
    }
  }

  const elementsToRemove = document.head.querySelectorAll(":not([data-persist])")
  elementsToRemove.forEach((el) => el.remove())
  const elementsToAdd = html.head.querySelectorAll(":not([data-persist])")
  elementsToAdd.forEach((el) => document.head.appendChild(el))

  // WHY: the URL changes only now, after the morph, so relative addresses resolve against the new page.
  if (!isBack) {
    pushEntry(url)
  }
  markShown()

  notifyNav(getFullSlug(window))
  delete announcer.dataset.persist
}

function loadWithoutRouter(url: URL, isBack: boolean) {
  stopLoading()
  if (isBack) {
    window.location.reload()
  } else {
    window.location.assign(url)
  }
}

async function navigate(url: URL, isBack: boolean = false) {
  cancelNavigation()
  const current = (navigation = new AbortController())
  const request: typeof fetch = (target, init) => {
    const limit = setTimeout(() => current.abort(), responseLimitMs)
    return fetch(target, { ...init, signal: current.signal }).finally(() => clearTimeout(limit))
  }
  startLoading()
  try {
    const page = await downloadPage(url, request)
    if (current !== navigation) return
    if (page) {
      await showPage(page.url, page.contents, isBack)
    } else {
      loadWithoutRouter(url, isBack)
    }
  } catch (e) {
    if (current !== navigation) return
    console.error(e)
    // WHY: fetch also fails on a redirect to another site, which only the browser itself can follow
    const isReachable = await request(url, { redirect: "manual" }).then(
      () => true,
      () => false,
    )
    if (current !== navigation) return
    if (isReachable) {
      loadWithoutRouter(url, isBack)
    } else {
      stayOnShownPage()
    }
  }
}

window.spaNavigate = navigate

function createRouter() {
  if (typeof window !== "undefined") {
    window.addEventListener("click", async (event) => {
      const { url } = getOpts(event) ?? {}
      if (!url || event.ctrlKey || event.metaKey) return
      event.preventDefault()

      if (isSamePage(url) && url.hash) {
        cancelNavigation()
        const el = document.getElementById(decodeURIComponent(url.hash.substring(1)))
        el?.scrollIntoView()
        pushEntry(url)
        markShown()
        return
      }

      navigate(url, false)
    })

    window.addEventListener("popstate", () => {
      const url = new URL(window.location.toString())
      if (isSamePage(url)) {
        cancelNavigation()
        markShown()
        return
      }

      shownScroll ??= window.scrollY
      navigate(url, true)
    })
  }

  return new (class Router {
    go(pathname: RelativeURL) {
      const url = new URL(pathname, window.location.toString())
      return navigate(url, false)
    }

    back() {
      return window.history.back()
    }

    forward() {
      return window.history.forward()
    }
  })()
}

markShown()
createRouter()
notifyNav(getFullSlug(window))

if (!customElements.get("route-announcer")) {
  const attrs = {
    "aria-live": "assertive",
    "aria-atomic": "true",
    style:
      "position: absolute; left: 0; top: 0; clip: rect(0 0 0 0); clip-path: inset(50%); overflow: hidden; white-space: nowrap; width: 1px; height: 1px",
  }

  customElements.define(
    "route-announcer",
    class RouteAnnouncer extends HTMLElement {
      constructor() {
        super()
      }
      connectedCallback() {
        for (const [key, value] of Object.entries(attrs)) {
          this.setAttribute(key, value)
        }
      }
    },
  )
}
