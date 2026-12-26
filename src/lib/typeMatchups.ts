// Weaknesses and resistances of a Pokémon, from the same types.txt data as the homepage's type
// chart. Crypto (SHADOW) is left out: it hits everything super effectively (see TypeChart.astro),
// so listing it on every page would say nothing about the Pokémon.
import { types, typeNameById, abilityById } from "./data";
import { TYPE_IMMUNITIES } from "./calc/effects/typeImmunities";

const attackingTypes = types.filter((t) => t.id !== "QMARKS" && t.id !== "SHADOW");
const typeById = new Map(types.map((t) => [t.id, t]));

function multiplier(attacking: string, defending: string[]): number {
  let mod = 1;
  for (const id of defending) {
    const type = typeById.get(id);
    if (!type) continue;
    if (type.immunities.includes(attacking)) mod *= 0;
    else if (type.weaknesses.includes(attacking)) mod *= 2;
    else if (type.resistances.includes(attacking)) mod *= 0.5;
  }
  return mod;
}

const GROUPS: { mod: number; factor: string; label: string }[] = [
  { mod: 4, factor: "4×", label: "Sehr schwach gegen" },
  { mod: 2, factor: "2×", label: "Schwach gegen" },
  { mod: 0.5, factor: "½×", label: "Resistent gegen" },
  { mod: 0.25, factor: "¼×", label: "Sehr resistent gegen" },
  { mod: 0, factor: "0×", label: "Immun gegen" },
];

export function matchupGroups(defending: string[]) {
  return GROUPS.map((g) => ({
    ...g,
    types: attackingTypes.filter((t) => multiplier(t.id, defending) === g.mod).map((t) => t.id),
  })).filter((g) => g.types.length > 0);
}

/** Other abilities that change what a type does to the holder, same source as
 *  calc/effects/abilities.ts */
const TYPE_CHANGES: Record<string, string> = {
  THICKFAT: "Feuer- und Eis-Attacken richten nur halben Schaden an",
  HEATPROOF: "Feuer-Attacken richten nur halben Schaden an",
  WATERBUBBLE: "Feuer-Attacken richten nur halben Schaden an",
  PURIFYINGSALT: "Geist-Attacken richten nur halben Schaden an",
  DRYSKIN: "Feuer-Attacken richten 25 % mehr Schaden an",
  FLUFFY: "Feuer-Attacken richten doppelten Schaden an",
  FILTER: "sehr effektive Attacken richten 25 % weniger Schaden an",
  SOLIDROCK: "sehr effektive Attacken richten 25 % weniger Schaden an",
  PRISMARMOR: "sehr effektive Attacken richten 25 % weniger Schaden an",
  WONDERGUARD: "nur sehr effektive Attacken richten Schaden an",
};

/** One sentence per ability of the Pokémon that changes the table above. */
export function abilityNotes(defending: string[], abilities: string[]) {
  return [...new Set(abilities)].flatMap((id) => {
    const immune = TYPE_IMMUNITIES.filter(([a, type]) => a === id && multiplier(type, defending) !== 0);
    const parts = immune.map(([, type]) => `immun gegen ${typeNameById.get(type)}`);
    if (TYPE_CHANGES[id]) parts.push(TYPE_CHANGES[id]);
    return parts.length > 0 ? [{ id, name: abilityById.get(id)?.name ?? id, text: parts.join(", ") }] : [];
  });
}
