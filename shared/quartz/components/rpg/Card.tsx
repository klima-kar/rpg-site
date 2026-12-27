import { Box, imgAttrs, PageImage } from "../../util/images"

// WHY: theme.scss sizes the grids and the pictures (`.rpg-grid`, `.rpg-card-media`)
const PAGE_BOX: Box = { px: 240, phone: { upTo: 450, vw: 92 }, coverRatio: 4 / 3 }
const BOXES: Record<string, Box> = {
  "rpg-card-wide": { px: 300, phone: { upTo: 550, vw: 92 }, coverRatio: 16 / 10 },
  "rpg-card-square": { px: 280, phone: { upTo: 800, vw: 47 }, coverRatio: 1 },
  "rpg-card-portrait": { px: 220, phone: { upTo: 800, vw: 40 }, coverRatio: 3 / 4 },
}

interface CardProps {
  href: string
  title: string
  image?: PageImage
  kicker?: string
  meta?: string
  class?: string
  search?: string
  tags?: string[]
}

export function Card({
  href,
  title,
  image,
  kicker,
  meta,
  class: extraClass,
  search,
  tags,
}: CardProps) {
  // WHY: a plain <a> (no Quartz `internal` class) keeps SPA navigation but opens no popover preview on hover.
  return (
    <a
      href={href}
      class={["rpg-card", image ? undefined : "rpg-card-plain", extraClass]
        .filter(Boolean)
        .join(" ")}
      data-search={search}
      data-tags={tags?.join("|")}
    >
      <div class="rpg-card-media">
        {image ? (
          <img
            {...imgAttrs(image, BOXES[extraClass ?? ""] ?? PAGE_BOX)}
            alt=""
            loading="lazy"
            decoding="async"
          />
        ) : (
          <span class="rpg-card-monogram" aria-hidden="true">
            {title.trim().charAt(0)}
          </span>
        )}
      </div>
      <div class="rpg-card-text">
        {kicker && <span class="rpg-card-kicker">{kicker}</span>}
        <span class="rpg-card-title">{title}</span>
        {meta && <span class="rpg-card-meta">{meta}</span>}
      </div>
    </a>
  )
}
