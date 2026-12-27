import { fetchCanonical } from "./util"

interface View {
  startLoading(): void
  stopLoading(): void
  showPage(url: URL, contents: string, isBack: boolean): Promise<void>
  /** Returns false when the page has no place for the message. */
  showFailure(): boolean
  /** Hands the address over to the browser. */
  leave(url: URL, isBack: boolean): void
}

const isHtml = (res: Response) => res.headers.get("content-type")?.startsWith("text/html")

/** The last call wins; a download with no progress for `stallMs` fails. */
export function createNavigate(view: View, stallMs = 15_000) {
  let download: AbortController | undefined
  let isTraversing = false

  return async function navigate(url: URL, isBack: boolean = false) {
    // WHY: during a back/forward download the address is no longer of the page on screen, so its links resolve wrong
    if (isTraversing && !isBack) return
    isTraversing = isBack
    download?.abort()
    const current = (download = new AbortController())

    const inTime = <T>(step: Promise<T>) => {
      const limit = setTimeout(() => current.abort(), stallMs)
      return step.finally(() => clearTimeout(limit))
    }
    const request = async (target: RequestInfo | URL, init?: RequestInit) => {
      const res = await inTime(fetch(target, { ...init, signal: current.signal }))
      const body = isHtml(res) ? res.clone().body?.getReader() : undefined
      while (body && !(await inTime(body.read())).done);
      return res
    }

    view.startLoading()
    try {
      const res = await fetchCanonical(url, (target) =>
        request(target, { cache: isBack ? "force-cache" : "default" }),
      )
      const contents = isHtml(res) && res.status < 500 ? await res.text() : undefined
      if (current !== download) return
      // WHY: GitHub Pages redirects folder pages to a trailing slash; keep it so relative links resolve
      const finalUrl = new URL(res.url)
      if (finalUrl.origin === url.origin && finalUrl.pathname !== url.pathname) {
        url = new URL(finalUrl.pathname + url.search + url.hash, url.origin)
      }
      if (contents) {
        await view.showPage(url, contents, isBack)
      } else {
        view.leave(url, isBack)
      }
    } catch (e) {
      if (current !== download) return
      console.error(e)
      // WHY: fetch also fails on a redirect to another site, which only the browser itself can follow
      const canLeave =
        isBack ||
        (await request(url, { redirect: "manual" }).then(
          () => true,
          () => false,
        ))
      if (current !== download) return
      if (canLeave || !view.showFailure()) view.leave(url, isBack)
    } finally {
      if (current === download) {
        isTraversing = false
        view.stopLoading()
      }
    }
  }
}
