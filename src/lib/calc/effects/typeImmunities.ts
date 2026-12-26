// Abilities that make their holder immune to one type - used by the damage calculator
// (abilities.ts) and by the "Schwächen und Resistenzen" section of the Pokémon pages.
export const TYPE_IMMUNITIES: [ability: string, type: string][] = [
  ["LEVITATE", "GROUND"],
  ["EARTHEATER", "GROUND"],
  ["VOLTABSORB", "ELECTRIC"],
  ["LIGHTNINGROD", "ELECTRIC"],
  ["MOTORDRIVE", "ELECTRIC"],
  ["WATERABSORB", "WATER"],
  ["STORMDRAIN", "WATER"],
  ["DRYSKIN", "WATER"],
  ["FLASHFIRE", "FIRE"],
  ["WELLBAKEDBODY", "FIRE"],
  ["SAPSIPPER", "GRASS"],
];
