// The whole evolution family of a Pokémon (or of one of its forms) as a tree.
//
// Rule for forms: a Pokémon keeps its form number when evolving if the evolution has that form
// (Onix "Kristall" -> Stahlos "Kristall"), otherwise it becomes the base form. Evolutions with a
// targetForm lead to exactly that form (held-item evolutions, Toxel).
// Mega Evolutions follow as the last stage behind the form they belong to.
import { pokemonById, slugify } from "./data";
import { href } from "./url";

export interface EvoNode {
  species: string;
  /** 0 = base form */
  form: number;
  url: string;
  label: string;
  sprite?: string | null;
  /** how the previous stage becomes this one; several entries = several ways */
  evos: any[];
  current: boolean;
  children: EvoNode[];
}

const formData = (species: string, form: number): any =>
  form > 0 ? pokemonById.get(species)?.forms.find((f: any) => f.formNumber === form) : undefined;
const existingForm = (species: string, form: number) => (formData(species, form) ? form : 0);

interface Step { species: string; form: number; evos: any[] }

function evolutionsOf(species: string, form: number): Step[] {
  const evolutions = (formData(species, form) ?? pokemonById.get(species))?.evolutions ?? [];
  const steps: Step[] = [];
  for (const evo of evolutions) {
    // method "None" = the PBS lists the relative but this form can't evolve (Pantimos -> Pantifrost)
    if (evo.method === "None" || !pokemonById.has(evo.target)) continue;
    const targetForm = existingForm(evo.target, evo.targetForm ?? form);
    const known = steps.find((s) => s.species === evo.target && s.form === targetForm);
    if (known) known.evos.push(evo);
    else steps.push({ species: evo.target, form: targetForm, evos: [evo] });
  }
  return steps;
}

/** The previous stage. `listed` = false if its evolution data doesn't mention this form. */
function parentOf(species: string, form: number) {
  const parent = pokemonById.get(species)?.evolvesFrom;
  if (!parent || !pokemonById.has(parent)) return null;
  const sameForm = existingForm(parent, form);
  const others = pokemonById.get(parent)!.forms.filter((f: any) => f.megaBaseForms.length === 0).map((f: any) => f.formNumber);
  for (const candidate of [sameForm, 0, ...others]) {
    if (evolutionsOf(parent, candidate).some((s) => s.species === species && s.form === form)) {
      return { species: parent, form: candidate, listed: true };
    }
  }
  return { species: parent, form: sameForm, listed: false };
}

/** Mega Evolutions of one form, as further branches behind its evolutions. */
function megasOf(species: string, form: number, currentForm: number | null): EvoNode[] {
  const p = pokemonById.get(species)!;
  return p.forms.filter((m: any) => m.megaBaseForms.includes(form)).map((m: any) => {
    const name = m.formName?.text || `Form ${m.formNumber}`;
    return {
      species,
      form: m.formNumber,
      url: href(`/pokemon/${slugify(species)}/${m.formNumber}/`),
      label: name,
      sprite: m.sprite,
      evos: [m.megaStone ? { method: "MegaStone", param: m.megaStone } : { method: "MegaMove", param: m.megaMove }],
      current: m.formNumber === currentForm,
      children: [],
    };
  });
}

/** Number of stages from this node to the last one. */
export const stageCount = (node: EvoNode): number => 1 + Math.max(0, ...node.children.map(stageCount));

/** `currentForm`: the form whose page is open, if it isn't `form` itself (a Mega of `form`). */
export function evolutionLine(species: string, form = 0, currentForm = form): EvoNode {
  // Steps that only exist from the later stage's point of view (e.g. Pokusan's flavours, whose
  // pre-evolution only lists the base form): they replace the listed step to the same species.
  const unlisted = new Map<string, Step>();
  let root = { species, form };
  for (const seen = new Set([species]); ; ) {
    const parent = parentOf(root.species, root.form);
    if (!parent || seen.has(parent.species)) break;
    if (!parent.listed) unlisted.set(`${parent.species}_${parent.form}`, { ...root, evos: [] });
    seen.add(parent.species);
    root = { species: parent.species, form: parent.form };
  }

  const build = (step: Step, path: string[], sameSpeciesSiblings: boolean): EvoNode => {
    const p = pokemonById.get(step.species)!;
    const f = formData(step.species, step.form);
    const extra = unlisted.get(`${step.species}_${step.form}`);
    let next = evolutionsOf(step.species, step.form).filter((s) => !path.includes(s.species));
    if (extra) next = [...next.filter((s) => s.species !== extra.species), extra];
    const formName = f ? f.formName?.text || `Form ${step.form}` : sameSpeciesSiblings ? p.baseFormName?.text : undefined;
    return {
      species: step.species,
      form: step.form,
      url: href(f ? `/pokemon/${slugify(p.id)}/${step.form}/` : `/pokemon/${slugify(p.id)}/`),
      label: formName ? `${p.name} (${formName})` : p.name,
      sprite: f ? f.sprite : p.sprite,
      evos: step.evos,
      current: step.species === species && step.form === currentForm,
      children: [
        ...next.map((s) => build(s, [...path, step.species], next.filter((o) => o.species === s.species).length > 1)),
        ...megasOf(step.species, step.form, step.species === species ? currentForm : null),
      ],
    };
  };
  return build({ ...root, evos: [] }, [], false);
}
