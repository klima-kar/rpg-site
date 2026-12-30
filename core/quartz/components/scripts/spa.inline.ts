import micromorph from "micromorph"
import { FullSlug, RelativeURL, getFullSlug, normalizeRelativeURLs } from "../../util/path"
import { createNavigate } from "./navigate"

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
  const samePath = url.pathname === window.location.pathname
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
  return { url: new URL(href), scroll: "routerNoscroll" in a.dataset ? false : undefined }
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

function showFailure(): boolean {
  const message = document.querySelector(".navigation-failed")
  message?.removeAttribute("hidden")
  // WHY: hiding and showing it within one frame does not restart the fade-out
  message?.getAnimations().forEach((animation) => (animation.currentTime = 0))
  return message !== null
}

function leave(url: URL, isBack: boolean) {
  if (isBack) {
    window.location.reload()
  } else {
    window.location.assign(url)
  }
}

// WHY: on Back the browser restores the place before the page is downloaded, in the document of the page being left
let scrollTimer: number | undefined
let savedScroll: number | undefined
let isReturning = false
function saveScroll() {
  clearTimeout(scrollTimer)
  history.replaceState({ ...history.state, scrollY: window.scrollY }, "")
}

let p: DOMParser
async function showPage(url: URL, contents: string, isBack: boolean) {
  p = p || new DOMParser()
  if (!isBack) saveScroll()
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
  } else {
    if (savedScroll !== undefined) window.scrollTo({ top: savedScroll, behavior: "instant" })
    isReturning = false
  }

  const elementsToRemove = document.head.querySelectorAll(":not([data-persist])")
  elementsToRemove.forEach((el) => el.remove())
  const elementsToAdd = html.head.querySelectorAll(":not([data-persist])")
  // WHY: a page opened before a deploy has no persistent font links. It takes the <noscript> copy,
  // which is a real element in a parsed document; a page that has the links must not load them twice.
  const loaded = new Set([...document.head.querySelectorAll("link")].map((link) => link.href))
  elementsToAdd.forEach((el) => {
    if (!loaded.has((el as HTMLLinkElement).href)) document.head.appendChild(el)
  })

  // WHY: the URL changes only now, after the morph, so relative addresses resolve against the new page.
  if (!isBack) {
    history.pushState({}, "", url)
  }

  notifyNav(getFullSlug(window))
  delete announcer.dataset.persist
}

const { navigate, cancel } = createNavigate({
  startLoading,
  stopLoading,
  showPage,
  showFailure,
  leave,
})
window.spaNavigate = navigate

function createRouter() {
  if (typeof window !== "undefined") {
    window.addEventListener("click", async (event) => {
      const { url } = getOpts(event) ?? {}
      if (!url || event.ctrlKey || event.metaKey) return
      event.preventDefault()

      if (isSamePage(url) && url.hash) {
        if (!cancel()) return
        saveScroll()
        const el = document.getElementById(decodeURIComponent(url.hash.substring(1)))
        el?.scrollIntoView()
        history.pushState({}, "", url)
        return
      }

      navigate(url, false)
    })

    window.addEventListener("scroll", () => {
      clearTimeout(scrollTimer)
      if (isReturning) return
      scrollTimer = window.setTimeout(saveScroll, 200)
    })

    window.addEventListener("popstate", (event) => {
      clearTimeout(scrollTimer)
      savedScroll = history.state?.scrollY
      isReturning = true
      const { url } = getOpts(event) ?? {}
      if (window.location.hash && window.location.pathname === url?.pathname) return
      navigate(new URL(window.location.toString()), true)
      return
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
