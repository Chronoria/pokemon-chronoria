// Reads the FORMS table from the "Shared Mega" script of the Chronoria Form Fixes plugin: in the
// PBS files a Mega form names exactly one base form (UnmegaForm), but with this script a second
// form can use the same Mega Evolution (e.g. Riffex Tief-Form shares the Hoch-Form's Mega).
// The file is copied by syncData.ts.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SOURCE_FILE = join(import.meta.dirname, "source", "Plugins", "shared_mega.rb");

export interface SharedMegaRule {
  species: string; // species id
  form: number; // form without a Mega of its own
  partnerForm: number; // form (UnmegaForm) whose Mega it uses
}

export function parseSharedMegas(): SharedMegaRule[] {
  if (!existsSync(SOURCE_FILE)) return [];
  const text = readFileSync(SOURCE_FILE, "utf8");
  const table = text.match(/FORMS\s*=\s*\{([\s\S]*?)\n\s*\}/);
  if (!table) {
    console.warn("[Geteilte Megas] FORMS nicht gefunden");
    return [];
  }
  const rules: SharedMegaRule[] = [];
  for (const m of table[1].matchAll(/^\s*:(\w+)\s*=>\s*\{([^}]*)\}/gm)) {
    for (const pair of m[2].matchAll(/(\d+)\s*=>\s*(\d+)/g)) {
      rules.push({ species: m[1], form: Number(pair[1]), partnerForm: Number(pair[2]) });
    }
  }
  return rules;
}
