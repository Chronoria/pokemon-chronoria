// Orchestrates all parsers, builds cross-reference indices between the categories, and
// writes the clean, ready-to-render JSON that the Astro pages consume.
//
// Usage: node data-import/buildData.ts

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadTranslationContext } from "./translationContext.ts";
import { parsePokemon } from "./parsePokemon.ts";
import { parseMoves } from "./parseMoves.ts";
import { parseAbilities } from "./parseAbilities.ts";
import { parseItems } from "./parseItems.ts";
import { parseTrainers } from "./parseTrainers.ts";
import { parseEncounters } from "./parseEncounters.ts";
import { parseRaids, mergeExtraEncounters } from "./parseRaids.ts";
import { parseRoaming } from "./parseRoaming.ts";
import { hasEncounterShare } from "../src/lib/encounterMethods.ts";
import { parseTypes } from "./parseTypes.ts";
import { parseMedals } from "./parseMedals.ts";
import { parseMapLocations } from "./parseMapLocations.ts";
import { parseShadowMoves, parseShadowPokemon } from "./parseShadowPokemon.ts";
import { parseRegionalEvolutions } from "./parseRegionalEvolutions.ts";
import { parseSharedMegas } from "./parseSharedMegas.ts";
import { NATURES } from "../src/lib/calc/natures.ts";
import { CATEGORY_IDS, isItemEvolutionMethod } from "./itemCategoryRules.ts";
import { buildCalcData } from "./exportCalcData.ts";
import { exportItemListXlsx } from "./exportItemList.ts";
import { exportPokemonListXlsx } from "./exportPokemonList.ts";
import { exportEncounterListXlsx } from "./exportEncounterList.ts";
import { exportFishingListXlsx } from "./exportFishingList.ts";
import { exportTrainerListXlsx } from "./exportTrainerList.ts";
import { exportTrainerPokemonListXlsx } from "./exportTrainerPokemonList.ts";
import { resolveEncounterTarget } from "./resolveEncounterTarget.ts";
import type { EncounterRef } from "./dataModel.ts";

const OUT_DIR = join(import.meta.dirname, "..", "src", "data");

function writeJson(name: string, data: unknown) {
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(join(OUT_DIR, `${name}.json`), JSON.stringify(data));
}

/** Toxel's nature decides which Riffex it becomes (core script "getFormOnCreation" rule, and
 *  [002] Chrono Toxel.rb for the Chrono forms): these natures lead to the Tief-Form, all others
 *  to the Hoch-Form. */
const LOW_KEY_NATURES = ["LONELY", "BOLD", "RELAXED", "TIMID", "SERIOUS", "MODEST", "MILD", "QUIET", "BASHFUL", "CALM", "GENTLE", "CAREFUL"];
const AMPED_NATURES = NATURES.map((n) => n.id).filter((id) => !LOW_KEY_NATURES.includes(id));

async function main() {
  console.log("Lade Übersetzungen...");
  const ctx = loadTranslationContext();

  console.log("Parse Pokémon, Attacken, Fähigkeiten, Items, Trainer, Fundorte, Medaillen...");
  const pokemon = parsePokemon(ctx);
  const moves = parseMoves(ctx);
  const abilities = parseAbilities(ctx);
  const items = parseItems(ctx);
  const trainers = parseTrainers(ctx);
  const encounters = parseEncounters();
  // Raid dens (event scripts) and roaming Pokémon (core Settings) become extra encounter tables,
  // so pages and Excel files list them like any other wild encounter.
  const raidTables = mergeExtraEncounters(encounters, parseRaids());
  const roamingTables = mergeExtraEncounters(encounters, parseRoaming());
  const types = parseTypes(ctx);
  const medals = parseMedals();
  const mapLocations = parseMapLocations();
  const shadowGaugeById = parseShadowPokemon();

  console.log("Baue Querverweise...");
  const pokemonById = new Map(pokemon.map((p) => [p.id, p]));
  const moveById = new Map(moves.map((m) => [m.id, m]));
  const abilityById = new Map(abilities.map((a) => [a.id, a]));
  const trainerById = new Map(trainers.map((t) => [t.id, t]));
  const itemById = new Map(items.map((i) => [i.id, i]));

  // Held-item regional evolutions (Chronoria Regional Evolutions plugin): each of the
  // pre-evolution's normal evolutions gets a copy that leads to the regional form instead.
  // A new array is assigned (not pushed into) because forms without their own Evolutions line
  // share the base species' array, and the plugin leaves other forms (e.g. Spitzohr-Pikachu)
  // alone.
  for (const rule of parseRegionalEvolutions()) {
    const pre = pokemonById.get(rule.preEvolution);
    if (!pre) {
      console.warn(`[Regionale Entwicklungen] Unbekannte Spezies: ${rule.preEvolution}`);
      continue;
    }
    const extra = pre.evolutions
      .filter((evo) => evo.targetForm === undefined)
      .filter((evo) => pokemonById.get(evo.target)?.forms.some((f) => f.formNumber === rule.form))
      .map((evo) => ({ ...evo, targetForm: rule.form, heldItem: rule.heldItem }));
    if (extra.length === 0) {
      console.warn(`[Regionale Entwicklungen] ${rule.preEvolution}: keine Entwicklung mit Form ${rule.form} gefunden`);
      continue;
    }
    pre.evolutions = [...pre.evolutions, ...extra];
  }

  // Toxel -> Riffex: Hoch- or Tief-Form, depending on the nature. The Chrono forms 2/3 of Toxel
  // keep their form number, so they only need the matching natures.
  const toxel = pokemonById.get("TOXEL");
  if (toxel) {
    toxel.evolutions = toxel.evolutions.flatMap((evo) => [
      { ...evo, natures: AMPED_NATURES },
      { ...evo, targetForm: 1, natures: LOW_KEY_NATURES },
    ]);
    for (const f of toxel.forms) {
      f.evolutions = f.evolutions.map((evo) => ({ ...evo, natures: f.formNumber === 3 ? LOW_KEY_NATURES : AMPED_NATURES }));
    }
  }

  // Forms that share another form's Mega Evolution (Chronoria Form Fixes plugin)
  for (const rule of parseSharedMegas()) {
    const megas = pokemonById.get(rule.species)?.forms.filter((f) => f.megaStone && f.unmegaForm === rule.partnerForm) ?? [];
    if (megas.length === 0) console.warn(`[Geteilte Megas] ${rule.species}: kein Mega für Form ${rule.partnerForm} gefunden`);
    // Maskagato: Form 1 is only planned so far (see the plugin), nothing to link to yet
    if (rule.form > 0 && !pokemonById.get(rule.species)?.forms.some((f) => f.formNumber === rule.form)) continue;
    for (const mega of megas) mega.megaBaseForms.push(rule.form);
  }

  // evolvesFrom
  for (const p of pokemon) {
    for (const evo of p.evolutions) {
      const target = pokemonById.get(evo.target);
      if (target) target.evolvesFrom = p.id;
    }
  }

  // Crypto-Meter (shadow_pokemon.txt) -> pokemon.cryptoMeter
  for (const [speciesId, gaugeSize] of shadowGaugeById) {
    const species = pokemonById.get(speciesId);
    if (species) species.cryptoMeter = gaugeSize;
    else console.warn(`[Crypto-Meter] Unbekannte Spezies-ID in shadow_pokemon.txt: ${speciesId}`);
  }

  // move <-> pokemon (level-up, tutor/egg)
  for (const p of pokemon) {
    for (const lm of p.levelMoves) {
      moveById.get(lm.move)?.learnedByLevelUp.push(p.id);
    }
    for (const moveId of [...p.tutorMoves, ...p.eggMoves]) {
      moveById.get(moveId)?.learnedByTutorOrEgg.push(p.id);
    }
  }

  // ability <-> pokemon
  for (const p of pokemon) {
    for (const abilityId of [...p.abilities, ...p.hiddenAbilities]) {
      abilityById.get(abilityId)?.pokemonWithAbility.push(p.id);
    }
  }

  // item categories: "Entwicklungs-Items" needs every item id consumed by an item-based
  // evolution method across all species (not available yet when parseItems.ts ran) - added here
  // as its own pass, then "Sonstige Kampf-Items" catches whatever Pocket-1 item still has no
  // category at all once that's done, so it only ever catches genuinely uncategorized items
  // instead of also grabbing evolution items that happen to lack any of the other tags.
  //
  // Forms carry their own `evolutions` array, distinct from the base species' (e.g. Galar-
  // Flegmon evolves via Reife Galarnuss/Galarnusskranz, items its base species never mentions) -
  // missing this pass silently dropped exactly those two items until it was caught by manually
  // cross-checking every item-conditioned evolution against items.json.
  const evolutionItemIds = new Set<string>();
  for (const p of pokemon) {
    for (const evo of p.evolutions) {
      if (isItemEvolutionMethod(evo.method) && evo.param) evolutionItemIds.add(evo.param);
      if (evo.heldItem) evolutionItemIds.add(evo.heldItem);
    }
    for (const f of p.forms) {
      for (const evo of f.evolutions) {
        if (isItemEvolutionMethod(evo.method) && evo.param) evolutionItemIds.add(evo.param);
      }
    }
  }
  for (const itemId of evolutionItemIds) {
    itemById.get(itemId)?.categories.push(CATEGORY_IDS.ENTWICKLUNG);
  }
  for (const item of items) {
    if (item.pocket === 1 && item.categories.length === 0) item.categories.push(CATEGORY_IDS.SONSTIGE_KAMPF_ITEMS);
  }

  // encounters -> pokemon.foundIn / form.foundIn
  let unresolvedEncounterSpecies = 0;
  for (const location of encounters) {
    for (const table of location.tables) {
      const totalWeight = table.slots.reduce((sum, s) => sum + s.chance, 0);
      for (const slot of table.slots) {
        const target = resolveEncounterTarget(slot.species, pokemonById);
        if (!target) {
          unresolvedEncounterSpecies++;
          continue;
        }
        const ref: EncounterRef = {
          mapId: location.mapId,
          locationName: location.locationName,
          method: table.method,
          minLevel: slot.minLevel,
          maxLevel: slot.maxLevel,
          chance: !hasEncounterShare(table.method)
            ? undefined
            : totalWeight > 0 ? Math.round((slot.chance / totalWeight) * 1000) / 10 : 0,
        };
        const species = pokemonById.get(target.speciesId)!;
        if (target.formNumber === null) {
          species.foundIn.push(ref);
        } else {
          species.forms.find((f) => f.formNumber === target.formNumber)!.foundIn.push(ref);
        }
      }
    }
  }
  if (unresolvedEncounterSpecies > 0) {
    console.warn(`[Fundorte] ${unresolvedEncounterSpecies} Encounter-Einträge ohne passendes Pokémon übersprungen.`);
  }

  // map-event dump -> trainer.locations / item.locations
  for (const [trainerId, refs] of mapLocations.trainerLocations) {
    // "TYPE-Name-*": the event picks a version at random, so every version is placed there.
    if (trainerId.endsWith("-*")) {
      const base = trainerId.slice(0, -2);
      for (const t of trainers) {
        if (t.id === base || (t.id.startsWith(`${base}-`) && /^\d+$/.test(t.id.slice(base.length + 1)))) t.locations.push(...refs);
      }
      continue;
    }
    const trainer = trainerById.get(trainerId);
    if (trainer) trainer.locations.push(...refs);
  }
  for (const [itemId, refs] of mapLocations.itemLocations) {
    const item = itemById.get(itemId);
    if (item) item.locations.push(...refs);
  }

  // Headbutt-tree (Rüttelbaum) item drops: this pool lives in Ruby plugin code (game project's
  // Plugins/Custom Headbutt Chance/*.rb, ITEM_POOL constant), not any PBS/event-dump text, so
  // parseMapLocations.ts has no way to see it. Added by hand instead - keep this list in sync
  // with the plugin's ITEM_POOL if it's ever changed there. Not tied to a single map (any of the
  // game's Headbutt trees can drop these), hence the synthetic "HEADBUTT" location.
  // NOTE: the HYPERxxxBERRY "recipe berries" that used to be mixed into this pool have been
  // removed from the game entirely (and the recipes.txt entries that needed them reworked), so
  // the pool is back to just the 10 ordinary status-cure/Sitrus/Lum berries.
  const HEADBUTT_ITEM_POOL = [
    "CHERIBERRY", "CHESTOBERRY", "PECHABERRY", "RAWSTBERRY", "ASPEARBERRY",
    "ORANBERRY", "LEPPABERRY", "PERSIMBERRY", "SITRUSBERRY", "LUMBERRY",
  ];
  for (const itemId of HEADBUTT_ITEM_POOL) {
    const item = itemById.get(itemId);
    if (item) item.locations.push({ mapId: "HEADBUTT", locationName: "Rüttelbaum", source: "headbutt" });
    else console.warn(`[Rüttelbaum-Item-Pool] Unbekannte Item-ID: ${itemId}`);
  }

  console.log("Schreibe JSON-Dateien...");
  writeJson("pokemon", pokemon);
  writeJson("moves", moves);
  writeJson("abilities", abilities);
  writeJson("items", items);
  writeJson("trainers", trainers);
  writeJson("encounters", encounters);
  writeJson("types", types);
  writeJson("medals", medals);
  // Slim client-side payload for the damage calculator - see exportCalcData.ts for why it's a
  // separate projection rather than a reuse of the files above.
  const calcData = buildCalcData(pokemon, moves, abilities, items, types, trainers, parseShadowMoves());
  writeJson("calc", calcData);
  console.log(
    `calc.json: ${calcData.p.length} Pokémon-Einträge (inkl. Formen), ${calcData.m.length} Attacken, ` +
      `${calcData.it.length} tragbare Items, ${(Buffer.byteLength(JSON.stringify(calcData)) / 1024).toFixed(0)} KB.`
  );
  writeJson("meta", {
    generatedAt: new Date().toISOString(),
    counts: {
      pokemon: pokemon.length,
      moves: moves.length,
      abilities: abilities.length,
      items: items.length,
      trainers: trainers.length,
      locations: encounters.length,
      medals: medals.length,
    },
    translationFallbacks: {
      pokemonName: pokemon.filter((p) => p.nameFallback).length,
      pokedex: pokemon.filter((p) => p.pokedex.fallback).length,
      category: pokemon.filter((p) => p.category.fallback).length,
      moveName: moves.filter((m) => m.nameFallback).length,
      moveDescription: moves.filter((m) => m.description.fallback).length,
      abilityName: abilities.filter((a) => a.nameFallback).length,
      itemName: items.filter((i) => i.nameFallback).length,
      trainerTypeName: trainers.filter((t) => t.trainerTypeName.fallback).length,
    },
  });

  const xlsxResult = await xlsxOrSkip("Item-Uebersicht.xlsx", () => exportItemListXlsx(items, pokemon));
  if (xlsxResult) console.log(
    `Item-Uebersicht.xlsx aktualisiert: ${xlsxResult.available} erhältlich, ${xlsxResult.unavailable} noch nicht platziert, ` +
      `${xlsxResult.prices} mit Preisvorschlag, ${xlsxResult.byPocket} in der Tasche-Übersicht.`
  );

  const pokemonXlsxResult = await xlsxOrSkip("Pokemon-Uebersicht.xlsx", () => exportPokemonListXlsx(pokemon, items, moves, abilities));
  if (pokemonXlsxResult) console.log(
    `Pokemon-Uebersicht.xlsx aktualisiert: ${pokemonXlsxResult.used} verwendet (davon ${pokemonXlsxResult.evolutionOnly} nur über Entwicklung), ` +
      `${pokemonXlsxResult.unused} noch nicht verwendet, ` +
      `${pokemonXlsxResult.megaDone} von ${pokemonXlsxResult.megaTotal} Mega-Entwicklungen und ` +
      `${pokemonXlsxResult.battleDone} von ${pokemonXlsxResult.battleTotal} Kampfformen erledigt.`
  );

  const encounterXlsxResult = await xlsxOrSkip("Routen-Uebersicht.xlsx", () => exportEncounterListXlsx(encounters, pokemon));
  if (encounterXlsxResult) console.log(
    `Routen-Uebersicht.xlsx aktualisiert: ${encounterXlsxResult.locations} Routen, ${encounterXlsxResult.rows} Encounter-Einträge, ` +
      `${encounterXlsxResult.bstEntries} Pokémon in der BST-Rangliste.`
  );

  const fishingXlsxResult = await xlsxOrSkip("Angel-Uebersicht.xlsx", () => exportFishingListXlsx(encounters, pokemon));
  if (fishingXlsxResult) console.log(
    `Angel-Uebersicht.xlsx aktualisiert: ${fishingXlsxResult.rodsWithData} von ${fishingXlsxResult.rods} Angeln mit ` +
      `Fangdaten, ${fishingXlsxResult.species} angelbare Pokémon.`
  );
  if (fishingXlsxResult && fishingXlsxResult.missingGeneration.length > 0) {
    console.warn(
      `  [Angeln] ohne Generationsangabe und daher nicht auf dem Generationen-Blatt: ` +
        fishingXlsxResult.missingGeneration.join(", ")
    );
  }

  const trainerXlsxResult = await xlsxOrSkip("Trainer-Uebersicht.xlsx", () => exportTrainerListXlsx(trainers));
  if (trainerXlsxResult) console.log(
    `Trainer-Uebersicht.xlsx aktualisiert: ${trainerXlsxResult.rows} Auftritte von ` +
      `${trainerXlsxResult.distinct} Trainern auf ${trainerXlsxResult.maps} Karten.`
  );
  if (trainerXlsxResult) console.log(
    `  [Trainerklassen] ${trainerXlsxResult.unusedTypes.total} von ${trainerXlsxResult.typesTotal} nicht auf einer Karte: ` +
      `${trainerXlsxResult.unusedTypes.ready} mit beiden Sprites einsatzbereit, ` +
      `${trainerXlsxResult.unusedTypes.dataOnly} davon sogar mit fertigem Team, ` +
      `${trainerXlsxResult.unusedTypes.noSprites} ganz ohne Grafik.`
  );
  const trainerPokemonXlsxResult = await xlsxOrSkip("Trainer-Pokemon-Uebersicht.xlsx", () =>
    exportTrainerPokemonListXlsx(pokemon, trainers)
  );
  if (trainerPokemonXlsxResult) console.log(
    `Trainer-Pokemon-Uebersicht.xlsx aktualisiert: ${trainerPokemonXlsxResult.used} Pokémon/Formen in Trainer-Teams, ` +
      `${trainerPokemonXlsxResult.unused} noch unbenutzt, ${trainerPokemonXlsxResult.unplaced} nicht platzierte Trainer.`
  );
  if (trainerXlsxResult && trainerXlsxResult.missingPbs > 0) {
    console.warn(`  [Trainer] ${trainerXlsxResult.missingPbs} Kampf/Kaempfe ohne Eintrag in trainers.txt - siehe Blatt "Ohne PBS-Eintrag".`);
  }

  console.log(`Fertig: ${pokemon.length} Pokémon, ${moves.length} Attacken, ${abilities.length} Fähigkeiten, ` +
    `${items.length} Items, ${trainers.length} Trainer, ${encounters.length} Orte, ${medals.length} Medaillen, ` +
    `${raidTables} Raid-Höhlen, ${roamingTables} Roaming-Tabellen.`);
}

// An Excel export fails with EBUSY/EPERM while its file is open in Excel. That must not abort
// the build (the wiki JSON is already written by then) or block the other Excel files.
async function xlsxOrSkip<T>(file: string, run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code !== "EBUSY" && code !== "EPERM") throw err;
    console.warn(`  [Excel] ${file} ist geöffnet und wurde NICHT aktualisiert. Datei schließen und erneut bauen.`);
    return null;
  }
}

await main();
