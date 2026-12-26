// Order of the results in the homepage search (Pagefind).
//
// Pagefind favours short pages, so the shiny page (20 words) always came before the Pokémon's own
// page (200 words). Detail pages therefore carry a search-only metadata field with their name:
//   <div data-pagefind-meta="hauptseite[data-suchname]" data-suchname={name}>
// and a match in such a field adds to the score according to these weights.
// Result: the Pokémon itself, its forms, the shiny page, the shiny forms.
const fieldWeights = {
  /** the page about the thing itself: Pokémon, move, ability */
  hauptseite: 5,
  /** page of a Pokémon form */
  formseite: 3,
  /** shiny page, name + "Shiny", so that "Toxel Shiny" finds it first */
  shinyseite: 1.5,
};

/** names of the search-only fields, not meant to be displayed */
export const searchFields = Object.keys(fieldWeights);

/** PagefindUI's `ranking` option */
export const searchRanking = {
  // Exact words count more than words that merely start with the search term (Mew before Mewtu)
  termSimilarity: 3,
  // title: Pagefind's own default, has to be repeated when setting other weights
  metaWeights: { title: 5, ...fieldWeights },
};
