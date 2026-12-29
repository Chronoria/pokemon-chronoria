// Buttons of the /fundorte/ pages: choose an area, choose a method, step through the map pictures.
// One click handler on the document, so it also works for the copy in the pop-up of the Pokémon
// pages (components/FundortDialog.astro).
document.addEventListener("click", (e) => {
  const button = (e.target as Element | null)?.closest?.<HTMLButtonElement>(".fundort-tabs button, .fundort-map-nav button");
  if (!button) return;

  const step = Number(button.dataset.step ?? 0);
  if (step) {
    const viewer = button.closest("[data-map-viewer]")!;
    const maps = [...viewer.querySelectorAll<HTMLElement>(":scope > a")];
    const next = (maps.findIndex((m) => !m.hidden) + step + maps.length) % maps.length;
    maps.forEach((m, i) => (m.hidden = i !== next));
    viewer.querySelector("[data-map-number]")!.textContent = String(next + 1);
    return;
  }

  for (const other of button.parentElement!.querySelectorAll("button")) {
    const active = other === button;
    other.setAttribute("aria-pressed", String(active));
    const panel = document.getElementById(other.getAttribute("aria-controls")!);
    if (panel) panel.hidden = !active;
  }
});
