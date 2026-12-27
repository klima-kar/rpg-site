export const contentIndexScript = (path: string) => `var fetchData = (async (url) => {
  for (let wait = 2000; ; wait = Math.min(wait * 2, 30000)) {
    const abort = new AbortController()
    const inTime = (step) => {
      const limit = setTimeout(() => abort.abort(), 30000)
      return step.finally(() => clearTimeout(limit))
    }
    try {
      const response = await inTime(fetch(url, { signal: abort.signal }))
      if (response.status === 404) break
      if (response.ok) {
        const body = response.clone().body.getReader()
        while (!(await inTime(body.read())).done);
        return await response.json()
      }
    } catch {}
    await new Promise((retry) => setTimeout(retry, wait))
  }
  throw new Error(url + " is missing")
})(new URL("${path}", document.baseURI))`
