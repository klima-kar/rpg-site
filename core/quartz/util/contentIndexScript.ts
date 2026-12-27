export const contentIndexScript = (path: string) => `var fetchData = (async (url) => {
  for (let attempt = 1; ; attempt++) {
    const abort = new AbortController()
    setTimeout(() => abort.abort(), attempt * 30000)
    try {
      const response = await fetch(url, { signal: abort.signal })
      if (response.ok) return await response.json()
    } catch {}
    await new Promise((retry) => setTimeout(retry, Math.min(attempt * 2000, 30000)))
  }
})(new URL("${path}", document.baseURI))`
