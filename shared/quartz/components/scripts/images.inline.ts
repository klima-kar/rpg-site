// WHY: a pinch zoom never makes the browser pick a larger candidate of a srcset
function showOriginalsWhenZoomed() {
  if ((window.visualViewport?.scale ?? 1) <= 1.2) return
  document.querySelectorAll("img[srcset]").forEach((img) => img.removeAttribute("srcset"))
}
window.visualViewport?.addEventListener("resize", showOriginalsWhenZoomed)
document.addEventListener("nav", showOriginalsWhenZoomed)

// WHY: browsers print a lazy image that has not been loaded yet as an empty space
window.addEventListener("beforeprint", () => {
  document
    .querySelectorAll<HTMLImageElement>('img[loading="lazy"]')
    .forEach((img) => (img.loading = "eager"))
})
