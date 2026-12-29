// "Shiny" button below the picture on the Pokémon and form pages (components/SpeciesPicture.astro):
// swaps the pictures for the shiny ones and back, without leaving the page.
document.addEventListener("click", (e) => {
  const button = (e.target as Element | null)?.closest?.<HTMLButtonElement>(".shiny-toggle");
  if (!button) return;
  const shiny = button.getAttribute("aria-pressed") !== "true";
  button.setAttribute("aria-pressed", String(shiny));

  for (const img of button.closest("[data-shiny-scope]")!.querySelectorAll<HTMLImageElement>("img")) {
    img.dataset.normalSrc ??= img.getAttribute("src")!;
    img.dataset.normalAlt ??= img.alt;
    const { normalSrc, normalAlt, shinySrc } = img.dataset;
    // a few female pictures have no shiny version - leave those out rather than show the normal one
    if (!shinySrc) {
      img.closest("figure")!.hidden = shiny;
      continue;
    }
    img.src = shiny ? shinySrc : normalSrc!;
    img.alt = shiny ? `${normalAlt} – Shiny` : normalAlt!;
  }
});
