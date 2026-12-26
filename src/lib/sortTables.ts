// Click-to-sort for every table whose header row comes from components/SortHead.astro.
//
// Clicking a heading cycles: first direction -> opposite direction -> original order. Cells
// without a value ("–") always stay at the end. Rows with equal values keep their original order.

type Direction = "ascending" | "descending";

interface TableState {
  /** all rows below the header in their original order */
  rows: HTMLTableRowElement[];
  /** heading the page itself marked as sorted, restored together with the original order */
  initialHeading: Element | null;
}

const states = new WeakMap<HTMLTableElement, TableState>();
const collator = new Intl.Collator("de", { numeric: true, sensitivity: "base" });

function stateOf(table: HTMLTableElement, head: HTMLTableRowElement): TableState {
  let state = states.get(table);
  if (!state) {
    state = {
      rows: [...table.rows].filter((row) => row !== head),
      initialHeading: head.querySelector("th[aria-sort]"),
    };
    states.set(table, state);
  }
  return state;
}

/** Location tables show a place once for several rows (rowspan). Rows can only be reordered if
 *  each has all its cells, so the shared cell is repeated in every row while sorted. */
function splitSharedCells(rows: HTMLTableRowElement[]) {
  rows.forEach((row, i) => {
    for (const cell of [...row.cells]) {
      const span = cell.rowSpan;
      if (span <= 1) continue;
      const column = cell.cellIndex;
      cell.rowSpan = 1;
      cell.dataset.span = String(span);
      for (const other of rows.slice(i + 1, i + span)) {
        const copy = cell.cloneNode(true) as HTMLTableCellElement;
        delete copy.dataset.span;
        copy.dataset.copy = "";
        other.insertBefore(copy, other.cells[column] ?? null);
      }
    }
  });
}

function joinSharedCells(rows: HTMLTableRowElement[]) {
  for (const row of rows) {
    for (const cell of [...row.cells]) {
      if (cell.dataset.copy !== undefined) cell.remove();
      else if (cell.dataset.span) {
        cell.rowSpan = Number(cell.dataset.span);
        delete cell.dataset.span;
      }
    }
  }
}

function cellText(row: HTMLTableRowElement, column: number): string {
  const cell = row.cells[column];
  return (cell?.dataset.sort ?? cell?.textContent ?? "").trim().replace(/\s+/g, " ");
}

/** "12–15" -> [12, 15], "2,5 %" -> [2.5], "Route 1" -> null */
function numbersOf(text: string): number[] | null {
  if (!/^[<>~≈]?\s*\d/.test(text)) return null;
  const numbers = [...text.matchAll(/\d+(?:[.,]\d+)?/g)].map((m) => Number(m[0].replace(",", ".")));
  // "< 0,1 %" belongs below an exact "0,1 %"
  return text.startsWith("<") ? numbers.map((n) => n / 2) : numbers;
}

function sortRows(rows: HTMLTableRowElement[], column: number, direction: Direction): HTMLTableRowElement[] {
  const entries = rows.map((row) => {
    const text = cellText(row, column);
    return { row, text, empty: text === "" || text === "–" || text === "-", numbers: numbersOf(text) };
  });
  // Only a column that is numeric throughout is compared by number ("10%-Form" is just a name)
  const numeric = entries.every((e) => e.empty || e.numbers);
  const sign = direction === "ascending" ? 1 : -1;
  return entries
    .sort((a, b) => {
      if (a.empty || b.empty) return Number(a.empty) - Number(b.empty);
      if (!numeric) return sign * collator.compare(a.text, b.text);
      const [a1, a2 = a1] = a.numbers!;
      const [b1, b2 = b1] = b.numbers!;
      return sign * (a1 - b1 || a2 - b2);
    })
    .map((e) => e.row);
}

function onHeadingClick(button: HTMLButtonElement) {
  const heading = button.closest("th")!;
  const head = heading.closest("tr")!;
  const table = heading.closest("table")!;
  const { rows, initialHeading } = stateOf(table, head);

  const first = button.dataset.first as Direction;
  const current = heading.getAttribute("aria-sort") as Direction | null;
  // The heading that was sorted from the start already shows its first direction
  const next: Direction | null = current === null ? first : current === first ? (first === "ascending" ? "descending" : "ascending") : null;

  for (const th of head.cells) th.removeAttribute("aria-sort");
  joinSharedCells(rows);
  if (next === null) {
    initialHeading?.setAttribute("aria-sort", "ascending");
    head.parentElement!.append(...rows);
    return;
  }
  heading.setAttribute("aria-sort", next);
  splitSharedCells(rows);
  head.parentElement!.append(...sortRows(rows, heading.cellIndex, next));
}

document.addEventListener("click", (e) => {
  const button = (e.target as Element | null)?.closest?.<HTMLButtonElement>(".sort-btn");
  if (button) onHeadingClick(button);
});
