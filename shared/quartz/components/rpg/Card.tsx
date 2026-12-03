interface CardProps {
  href: string
  title: string
  image?: string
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
          <img src={image} alt="" loading="lazy" decoding="async" />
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
