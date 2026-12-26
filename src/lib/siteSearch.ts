// Pagefind search box: in the header's search dialog (every page) and on the homepage.
import { href } from "./url";
import { searchFields, searchName, searchRanking } from "./searchRanking";

let library: Promise<void> | null = null;

/** Loads pagefind-ui.js once, on first use. (Its stylesheet is linked in Layout.astro, because the
 *  ClientRouter drops <head> elements that the next page doesn't have.) */
function loadLibrary(): Promise<void> {
  library ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = href("/pagefind/pagefind-ui.js");
    script.onload = () => resolve();
    script.onerror = () => {
      library = null; // allow another try
      reject(new Error("Suche konnte nicht geladen werden"));
    };
    document.head.append(script);
  });
  return library;
}

/** Builds the search box inside `box` unless that has already happened. */
export async function mountSearch(box: HTMLElement): Promise<void> {
  await loadLibrary();
  if (!box.isConnected || box.childElementCount > 0) return; // navigated away, or already built
  new (window as any).PagefindUI({
    element: box,
    bundlePath: href("/pagefind/"),
    showSubResults: false,
    resetStyles: false,
    ranking: searchRanking,
    processTerm: searchName,
    // the search-only fields would otherwise be listed as tags below each result
    processResult: (result: any) => {
      for (const field of searchFields) delete result.meta[field];
      return result;
    },
  });
}
