function fold(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ł/g, "l")
}

const w = window as Window & { __rpgFilter?: boolean }
if (!w.__rpgFilter) {
  w.__rpgFilter = true
  document.addEventListener("nav", bindFilters)
}

function bindFilters() {
  for (const root of document.querySelectorAll<HTMLElement>("[data-rpg-filter]")) {
    const input = root.querySelector<HTMLInputElement>("input.rpg-filter-input")
    const count = root.querySelector<HTMLElement>(".rpg-filter-count")
    const chips = [...root.querySelectorAll<HTMLButtonElement>("button.rpg-chip[data-tag]")]
    const cards = [...root.querySelectorAll<HTMLElement>(".rpg-card[data-search]")]
    const sections = [...root.querySelectorAll<HTMLElement>("[data-rpg-section]")]
    let activeTag: string | null = null

    const apply = () => {
      const words = fold(input?.value ?? "")
        .split(/\s+/)
        .filter(Boolean)
      let shown = 0
      for (const card of cards) {
        const search = card.dataset.search ?? ""
        const tags = (card.dataset.tags ?? "").split("|")
        const match =
          words.every((w) => search.includes(w)) && (!activeTag || tags.includes(activeTag))
        card.hidden = !match
        if (match) shown++
      }
      for (const section of sections) {
        section.hidden = !section.querySelector(".rpg-card:not([hidden])")
      }
      for (const chip of chips) {
        chip.setAttribute("aria-pressed", String(chip.dataset.tag === activeTag))
      }
      if (count) {
        const text = count.dataset
          .format!.replaceAll("{shown}", String(shown))
          .replaceAll("{total}", String(cards.length))
        count.textContent = words.length || activeTag ? text : ""
      }
    }

    const onInput = () => apply()
    input?.addEventListener("input", onInput)
    window.addCleanup(() => input?.removeEventListener("input", onInput))

    for (const chip of chips) {
      const onClick = () => {
        activeTag = activeTag === chip.dataset.tag ? null : (chip.dataset.tag ?? null)
        apply()
      }
      chip.addEventListener("click", onClick)
      window.addCleanup(() => chip.removeEventListener("click", onClick))
    }
  }
}
