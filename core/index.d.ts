declare module "*.scss" {
  const content: string
  export = content
}

// WHY: micromorph's package.json has "exports" without types, so TypeScript does not find its index.d.ts
declare module "micromorph" {
  export default function micromorph(from: Node, to: Node): Promise<void>
}

// dom custom event
interface CustomEventMap {
  prenav: CustomEvent<{}>
  nav: CustomEvent<{ url: import("./quartz/util/path").FullSlug }>
  themechange: CustomEvent<{ theme: "light" | "dark" }>
  readermodechange: CustomEvent<{ mode: "on" | "off" }>
}

type ContentIndex = Record<
  import("./quartz/util/path").FullSlug,
  import("./quartz/plugins/emitters/contentIndex").ContentDetails
>
declare const fetchData: Promise<ContentIndex>
