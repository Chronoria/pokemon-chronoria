// How the game turns a trainers.txt entry into a real Pokémon (GameData::Trainer#to_trainer).
// No imports on purpose: used by the trainer pages and by data-import/exportCalcData.ts.

/** Pokemon#ability_id: 0/1 = regular abilities, 2+ = hidden ones. A slot the species doesn't have
 *  falls back to its first ability; a missing AbilityIndex counts as 0. */
export function trainerAbility(
  species: { abilities: string[]; hiddenAbilities: string[] },
  tp: { ability: string | null; abilityIndex: number | null }
): string | null {
  if (tp.ability) return tp.ability;
  const index = tp.abilityIndex ?? 0;
  const hidden = index >= 2 ? species.hiddenAbilities[index - 2] : undefined;
  return hidden ?? species.abilities[index] ?? species.abilities[0] ?? null;
}

/** IVs without an IV line: half the level, at most 31. */
export const defaultTrainerIv = (level: number) => Math.min(Math.floor(level / 2), 31);
/** EVs without an EV line: 1.5x the level, at most 510 / 6 = 85. */
export const defaultTrainerEv = (level: number) => Math.min(Math.floor((level * 3) / 2), 85);
