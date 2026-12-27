import { Components, Jsx, toJsxRuntime } from "hast-util-to-jsx-runtime"
import { Element, Node, Root } from "hast"
import { EXIT, visit } from "unist-util-visit"
import { Fragment, jsx, jsxs } from "preact/jsx-runtime"
import { trace } from "./trace"
import { type FilePath } from "./path"
import { NonBlockingStylesheet } from "./resources"
import { katexStylesheet } from "../plugins/transformers/latex"

const customComponents: Components = {
  table: (props) => (
    <div class="table-container">
      <table {...props} />
    </div>
  ),
}

function hasMath(tree: Node) {
  let found = false
  visit(tree, "element", ({ properties }: Element) => {
    const classes = properties?.className
    found = Array.isArray(classes) && classes.includes("katex")
    return found ? EXIT : undefined
  })
  return found
}

export function htmlToJsx(fp: FilePath, tree: Node) {
  try {
    const content = toJsxRuntime(tree as Root, {
      Fragment,
      jsx: jsx as Jsx,
      jsxs: jsxs as Jsx,
      elementAttributeNameCase: "html",
      components: customComponents,
    })
    if (!hasMath(tree)) return content

    // WHY: popovers, search previews and SPA navigation take a page's body without its head, so a
    // page with formulas carries their stylesheet in the body.
    return (
      <>
        <NonBlockingStylesheet href={katexStylesheet} />
        {content}
      </>
    )
  } catch (e) {
    trace(`Failed to parse Markdown in \`${fp}\` into JSX`, e as Error)
  }
}
