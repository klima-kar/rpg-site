declare global {
  interface Document {
    addEventListener<K extends keyof CustomEventMap>(
      type: K,
      listener: (this: Document, ev: CustomEventMap[K]) => void,
    ): void
    removeEventListener<K extends keyof CustomEventMap>(
      type: K,
      listener: (this: Document, ev: CustomEventMap[K]) => void,
    ): void
    dispatchEvent<K extends keyof CustomEventMap>(ev: CustomEventMap[K] | UIEvent): boolean
  }
  interface Window {
    fetchData: Promise<ContentIndex>
    spaNavigate(url: URL, isBack?: boolean): void
    addCleanup(fn: (...args: any[]) => void): void
  }
}

export {}
