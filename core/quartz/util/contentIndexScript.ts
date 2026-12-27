export const contentIndexScript = (path: string) => `var fetchData = (async (url) => {
  for (let wait = 2000; ; wait = Math.min(wait * 2, 30000)) {
    const abort = new AbortController()
    const limit = setTimeout(() => abort.abort(), 30000)
    const response = await fetch(url, { signal: abort.signal }).catch(() => {})
    clearTimeout(limit)
    if (response?.status === 404) throw new Error(url + " is missing")
    const index = response?.ok && (await response.json().catch(() => {}))
    if (index) return index
    await new Promise((retry) => setTimeout(retry, wait))
  }
})(new URL("${path}", document.baseURI))`
