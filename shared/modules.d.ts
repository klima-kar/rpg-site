// WHY: TypeScript 7 drops moduleResolution "node"; with "bundler" these imports of the verbatim
// upstream core/ fail through the packages' "exports" (subpaths not exported, micromorph's types
// not listed), so they are declared here from the packages' public types.
declare module "micromorph" {
  export default function micromorph(from: Node, to: Node): Promise<void>
}

declare module "remark-parse/lib" {
  export type { Root } from "mdast"
}

declare module "satori/wasm" {
  export type { FontWeight, SatoriOptions } from "satori"
}

declare module "preact/src/jsx" {
  import { JSX } from "preact"
  export { JSX as JSXInternal }
}
