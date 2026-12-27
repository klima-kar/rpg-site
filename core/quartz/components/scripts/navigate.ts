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
  let latest: symbol | undefined
  let download: AbortController | undefined
  let isTraversing = false

  function load(url: URL, init?: RequestInit, limitMs = stallMs): Promise<Response> {
    const attempt = (download = new AbortController())
    const inTime = <T>(step: Promise<T>) => {
      const limit = setTimeout(() => attempt.abort(), limitMs)
      return step.finally(() => clearTimeout(limit))
    }
    return fetchCanonical(url, async (target) => {
      const res = await inTime(fetch(target, { ...init, signal: attempt.signal }))
      const body = isHtml(res) ? res.clone().body?.getReader() : undefined
      while (body && !(await inTime(body.read())).done);
      return res
    })
  }

  /** Drops a pending link; returns false when the reader has to wait for a pending back/forward. */
  function cancel(isBack: boolean = false): boolean {
    // WHY: during a back/forward download the address is no longer of the page on screen, so its links resolve wrong
    if (isTraversing && !isBack) return false
    latest = undefined
    download?.abort()
    view.stopLoading()
    return true
  }

  async function navigate(url: URL, isBack: boolean = false) {
    if (!cancel(isBack)) return
    isTraversing = isBack
    const current = (latest = Symbol())

    view.startLoading()
    try {
      const res = await load(url).catch((e) => {
        if (!isBack || current !== latest) throw e
        return load(url, { cache: "only-if-cached", mode: "same-origin" })
      })
      const contents = isHtml(res) && res.status < 500 ? await res.text() : undefined
      if (current !== latest) return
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
      if (current !== latest) return
      console.error(e)
      // WHY: fetch also fails on a redirect to another site, which only the browser itself can follow;
      // a redirect remembered in the HTTP cache says nothing about the connection
      const canLeave =
        isBack ||
        (await load(url, { redirect: "manual", cache: "no-store" }, stallMs / 3).then(
          () => true,
          () => false,
        ))
      if (current !== latest) return
      if (canLeave || !view.showFailure()) view.leave(url, isBack)
    } finally {
      if (current === latest) {
        isTraversing = false
        view.stopLoading()
      }
    }
  }

  return { navigate, cancel }
}
