// Order of the results in the homepage search (Pagefind).
//
// Pagefind favours short pages, so a form or an attack could come before the Pokémon's own page.
// Detail pages therefore carry a search-only metadata field with their name:
//   <div data-pagefind-meta="hauptseite[data-suchname]" data-suchname={name}>
// and a match in such a field adds to the score according to these weights.
// Result: the Pokémon itself, then its forms.
//
// Hyphens: Pagefind scores a part of a hyphenated word about four times as high as a whole word
// ("Piepi" in "Mimigma (Piepi-Form)" beat Piepi itself). The fields therefore hold the names with
// spaces instead (searchName), the search box does the same with the search term, and the visible
// title doesn't count - every page has its title in the field "suchtitel" (Layout.astro).
const fieldWeights = {
  /** title of every page */
  suchtitel: 5,
  /** the page about the thing itself: Pokémon, move, ability */
  hauptseite: 10,
  /** page of a Pokémon form */
  formseite: 4,
};

/** Name for the search-only fields and for the search term: "Ho-Oh" -> "Ho Oh" */
export const searchName = (name: string) => name.replace(/(?<=[\p{L}\d])-(?=[\p{L}\d])/gu, " ");

/** names of the search-only fields, not meant to be displayed */
export const searchFields = Object.keys(fieldWeights);

/** PagefindUI's `ranking` option */
export const searchRanking = {
  // Exact words count more than words that merely start with the search term (Mew before Mewtu)
  termSimilarity: 3,
  metaWeights: { title: 0, ...fieldWeights },
};
