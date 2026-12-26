// The game stores accuracy 0 for moves that skip the accuracy check, i.e. can't miss.
// A "0" would read like "never hits", so those show a dash (and sort to the end like any dash).
export function accuracyLabel(accuracy: number | null | undefined): string {
  return accuracy ? String(accuracy) : "–";
}
