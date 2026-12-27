import { Components, Jsx, toJsxRuntime } from "hast-util-to-jsx-runtime"
import { Element, Node, Root } from "hast"
import { EXIT, visit } from "unist-util-visit"
import { Fragment, jsx, jsxs } from "preact/jsx-runtime"
import { trace } from "./trace"
import { type FilePath } from "./path"
import { katexStylesheet } from "../plugins/transformers/latex"

const customComponents: Components = {
  table: (props) => (
    <div class="table-container">
      <table {...props} />
    </div>
  ),
}

// WHY: popovers, search previews and SPA navigation take a page's body without its head, so a page
// with formulas carries their stylesheet in the body.
function withMathStylesheet(root: Root): Root {
  let hasMath = false
  visit(root, "element", ({ properties }: Element) => {
    const classes = properties?.className
    hasMath = Array.isArray(classes) && classes.includes("katex")
    return hasMath ? EXIT : undefined
  })
  if (!hasMath) return root

  const stylesheet: Element = {
    type: "element",
    tagName: "link",
    properties: { rel: ["stylesheet"], href: katexStylesheet },
    children: [],
  }
  return { ...root, children: [stylesheet, ...root.children] }
}

export function htmlToJsx(fp: FilePath, tree: Node) {
  try {
    return toJsxRuntime(withMathStylesheet(tree as Root), {
      Fragment,
      jsx: jsx as Jsx,
      jsxs: jsxs as Jsx,
      elementAttributeNameCase: "html",
      components: customComponents,
    })
  } catch (e) {
    trace(`Failed to parse Markdown in \`${fp}\` into JSX`, e as Error)
  }
}
