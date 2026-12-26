// Wires up the damage calculator page.
//
// Lifecycle note: this is mounted from a bundled <script>, not one of the site's usual
// `<script data-astro-rerun>` blocks. Those re-run plain JS on every ClientRouter navigation, but
// they can't import modules - and a bundled ES module can't be re-executed by re-inserting its
// tag either (the browser caches it). So the page listens for `astro:page-load` instead and
// calls mountCalculator again; everything registered here uses one AbortController so the old
// mount detaches cleanly and no listeners accumulate across navigations.
import {
  abilityName,
  calculate,
  defaultField,
  defaultSide,
  effectivenessLabel,
  EV_MAX_PER_STAT,
  EV_MAX_TOTAL,
  itemName,
  IV_MAX,
  LEVEL_MAX,
  moveList,
  natureById,
  speciesLabel,
  speciesList,
  speciesByKey,
  statsFor,
  trainerList,
  type CalcMove,
  type CalcSpecies,
  type CalcTrainer,
  type CalcTrainerPokemon,
  type FieldState,
  type SideState,
  type StatKey,
} from "../calc/index.ts";
import { STAT_KEYS } from "../calc/types.ts";
import { escapeHtml, typeBadgeHtml } from "./badge.ts";
import { createCombobox, type ComboboxHandle } from "./combobox.ts";
import { href } from "../url.ts";

const STAT_LABELS: Record<StatKey, string> = {
  hp: "LP",
  attack: "Angriff",
  defense: "Verteidigung",
  spAtk: "Sp. Angriff",
  spDef: "Sp. Verteidigung",
  speed: "Initiative",
};

// Status/weather/terrain option lists live in the .astro template - they're static, so rendering
// them at build time keeps them in the HTML for users before the script has run.

type SideKey = "enemy" | "own";
const SIDE_KEYS: SideKey[] = ["enemy", "own"];
const OTHER: Record<SideKey, SideKey> = { enemy: "own", own: "enemy" };

/** Screens protect one side, so they are kept apart from the shared field. */
type Screens = Pick<FieldState, "reflect" | "lightScreen" | "auroraVeil">;

interface SideUi {
  state: SideState;
  screens: Screens;
  moves: (CalcMove | null)[];
  speciesCombo: ComboboxHandle<CalcSpecies>;
  moveCombos: ComboboxHandle<CalcMove>[];
}

/** Move id -> index, so the "is this learnable" check in the picker is a map lookup rather than
 *  an indexOf scan per rendered row (learnsets store move indices, not ids). */
const MOVE_INDEX = new Map(moveList.map((m, i) => [m.i, i]));

function isLearnable(species: CalcSpecies, move: CalcMove): boolean {
  const idx = MOVE_INDEX.get(move.i);
  return idx !== undefined && species.l.includes(idx);
}

function spriteUrl(species: CalcSpecies): string | null {
  return species.s ? href(`/sprites/${species.s}`) : null;
}

const percent = (value: number) => value.toFixed(1).replace(".", ",");

const trainerLabel = (t: CalcTrainer) => `${t.c} ${t.n}`;

function trainerMeta(t: CalcTrainer): string {
  const levels = t.p.map((p) => p.l);
  const [min, max] = [Math.min(...levels), Math.max(...levels)];
  const names = t.p
    .map((p) => (p.mg && speciesByKey.get(p.mg)?.fl) || (speciesByKey.get(p.k)?.n ?? p.k))
    .join(", ");
  return [t.o, `Lv. ${min === max ? min : `${min}–${max}`}`, names].filter(Boolean).join(" · ");
}

function el<T extends HTMLElement>(root: HTMLElement, selector: string): T {
  const found = root.querySelector<T>(selector);
  if (!found) throw new Error(`Element fehlt: ${selector}`);
  return found;
}

export function mountCalculator(root: HTMLElement): () => void {
  const controller = new AbortController();
  const signal = controller.signal;
  root.dataset.calcMounted = "true";

  const field: FieldState = defaultField();
  const buildSide = (species: CalcSpecies): SideUi => ({
    state: defaultSide(species.k),
    screens: { reflect: false, lightScreen: false, auroraVeil: false },
    moves: [null, null, null, null],
    // Filled in immediately below, once the DOM nodes for this side are located.
    speciesCombo: null!,
    moveCombos: [],
  });
  const sides: Record<SideKey, SideUi> = {
    enemy: buildSide(speciesList[0]),
    own: buildSide(speciesList[0]),
  };
  let trainer: CalcTrainer | null = null;
  let member: CalcTrainerPokemon | null = null;
  /** Until the user enters a level, their Pokémon is as strong as the opponent. */
  let ownLevelChosen = false;

  // --- Side panels ----------------------------------------------------------------------------
  for (const which of SIDE_KEYS) {
    const panel = el<HTMLElement>(root, `[data-side="${which}"]`);
    const side = sides[which];

    // Species picker
    const speciesInput = el<HTMLInputElement>(panel, ".js-species-input");
    const speciesListEl = el<HTMLElement>(panel, ".js-species-list");
    side.speciesCombo = createCombobox<CalcSpecies>({
      input: speciesInput,
      list: speciesListEl,
      items: speciesList,
      searchText: (s) => speciesLabel(s),
      label: (s) => speciesLabel(s),
      renderRow: (s) => {
        const sprite = spriteUrl(s);
        return (
          `<span class="calc-combo-icon">${sprite ? `<img src="${sprite}" alt="" loading="lazy" width="32" height="32">` : ""}</span>` +
          `<span class="calc-combo-name">${escapeHtml(speciesLabel(s))}</span>` +
          `<span class="calc-combo-types">${s.t.map(typeBadgeHtml).join("")}</span>`
        );
      },
      onSelect: (s) => {
        // Picked by hand: this is no longer the trainer's Pokémon.
        if (which === "enemy") clearTrainer();
        side.state.species = s;
        // The previous ability usually doesn't exist on the new species - fall back to its first.
        side.state.ability = s.a[0] ?? null;
        setMoves(which, side.moves.map((m) => (m && isLearnable(s, m) ? m : null)));
        // Learnable-move prioritization depends on the species, so the move lists must re-sort.
        for (const combo of side.moveCombos) combo.refresh();
        recalculate();
      },
      signal,
    });
    side.speciesCombo.setValue(side.state.species);

    // Move pickers
    const moveSlots = [...panel.querySelectorAll<HTMLElement>(".js-move-slot")];
    moveSlots.forEach((slot, i) => {
      const input = el<HTMLInputElement>(slot, ".js-move-input");
      const listEl = el<HTMLElement>(slot, ".js-move-list");
      const combo = createCombobox<CalcMove>({
        input,
        list: listEl,
        items: moveList,
        searchText: (m) => m.n,
        label: (m) => m.n,
        renderRow: (m) => {
          const learnable = isLearnable(side.state.species, m);
          return (
            `<span class="calc-combo-types">${typeBadgeHtml(m.t)}</span>` +
            `<span class="calc-combo-name">${escapeHtml(m.n)}${learnable ? ' <span class="calc-learnable" title="Erlernbar">•</span>' : ""}</span>` +
            `<span class="calc-combo-meta">${m.p ?? "—"} / ${m.a ?? "—"}</span>`
          );
        },
        // Moves the chosen species can actually learn sort to the top, but everything stays
        // selectable (the user asked for the full list, just ordered helpfully).
        prioritize: (m) => isLearnable(side.state.species, m),
        onSelect: (m) => {
          side.moves[i] = m;
          recalculate();
        },
        signal,
        placeholderEmpty: "Keine Attacke gefunden",
      });
      side.moveCombos.push(combo);
    });

    // Simple selects and number inputs
    const bind = (selector: string, handler: (value: string) => void) => {
      const node = panel.querySelector<HTMLInputElement | HTMLSelectElement>(selector);
      if (!node) return;
      node.addEventListener(
        "change",
        () => {
          handler(node.value);
          recalculate();
        },
        { signal }
      );
      node.addEventListener("input", () => { handler(node.value); recalculate(); }, { signal });
    };

    bind(".js-level", (v) => {
      side.state.level = Math.max(1, Math.min(LEVEL_MAX, Number(v) || 1));
      if (which === "own") ownLevelChosen = true;
    });
    bind(".js-nature", (v) => {
      side.state.nature = v;
    });
    bind(".js-ability", (v) => {
      side.state.ability = v || null;
    });
    bind(".js-item", (v) => {
      side.state.item = v || null;
    });
    bind(".js-status", (v) => {
      side.state.status = v as SideState["status"];
    });
    bind(".js-hp", (v) => {
      side.state.hpFraction = Math.max(0, Math.min(100, Number(v) || 0)) / 100;
    });

    for (const key of STAT_KEYS) {
      bind(`.js-iv-${key}`, (v) => {
        side.state.ivs[key] = Math.max(0, Math.min(IV_MAX, Number(v) || 0));
      });
      bind(`.js-ev-${key}`, (v) => {
        side.state.evs[key] = Math.max(0, Math.min(EV_MAX_PER_STAT, Number(v) || 0));
      });
      if (key !== "hp") {
        bind(`.js-stage-${key}`, (v) => {
          side.state.stages[key] = Math.max(-6, Math.min(6, Number(v) || 0));
        });
      }
    }
  }

  // --- Field controls -------------------------------------------------------------------------
  const fieldPanel = el<HTMLElement>(root, ".js-field");
  const bindField = (selector: string, handler: (node: HTMLInputElement | HTMLSelectElement) => void) => {
    const node = fieldPanel.querySelector<HTMLInputElement | HTMLSelectElement>(selector);
    if (!node) return;
    node.addEventListener(
      "change",
      () => {
        handler(node);
        recalculate();
      },
      { signal }
    );
  };
  bindField(".js-weather", (n) => (field.weather = n.value as FieldState["weather"]));
  bindField(".js-terrain", (n) => (field.terrain = n.value as FieldState["terrain"]));
  bindField(".js-doubles", (n) => (field.doubles = (n as HTMLInputElement).checked));
  for (const which of SIDE_KEYS) {
    const { screens } = sides[which];
    bindField(`.js-reflect-${which}`, (n) => (screens.reflect = (n as HTMLInputElement).checked));
    bindField(`.js-lightscreen-${which}`, (n) => (screens.lightScreen = (n as HTMLInputElement).checked));
    bindField(`.js-auroraveil-${which}`, (n) => (screens.auroraVeil = (n as HTMLInputElement).checked));
  }

  const critToggle = root.querySelector<HTMLInputElement>(".js-crit");
  critToggle?.addEventListener("change", recalculate, { signal });

  // --- Trainer ---------------------------------------------------------------------------------
  const enemyPanel = el<HTMLElement>(root, '[data-side="enemy"]');
  const teamBox = el<HTMLElement>(enemyPanel, ".js-team");
  const trainerClear = el<HTMLButtonElement>(enemyPanel, ".js-trainer-clear");
  const megaRow = el<HTMLElement>(enemyPanel, ".js-mega-row");
  const megaToggle = el<HTMLInputElement>(enemyPanel, ".js-mega");
  const enemyEdit = el<HTMLDetailsElement>(enemyPanel, ".js-edit");

  const trainerCombo = createCombobox<CalcTrainer>({
    input: el<HTMLInputElement>(enemyPanel, ".js-trainer-input"),
    list: el<HTMLElement>(enemyPanel, ".js-trainer-list"),
    items: trainerList,
    searchText: (t) => `${trainerLabel(t)} ${t.o}`,
    label: trainerLabel,
    renderRow: (t) =>
      `<span class="calc-combo-icon">${t.s ? `<img src="${href(`/trainers/${t.s}`)}" alt="" loading="lazy">` : ""}</span>` +
      `<span class="calc-combo-name">${escapeHtml(trainerLabel(t))}` +
      `<small>${escapeHtml(trainerMeta(t))}</small></span>`,
    onSelect: selectTrainer,
    signal,
    placeholderEmpty: "Kein Trainer gefunden",
    maxRows: trainerList.length,
  });

  function selectTrainer(t: CalcTrainer) {
    trainer = t;
    trainerCombo.setValue(t);
    enemyEdit.open = false;
    selectMember(t.p[0]);
  }

  /** Fills the enemy panel with everything the trainer's Pokémon has in the game. */
  function selectMember(p: CalcTrainerPokemon) {
    member = p;
    const side = sides.enemy;
    const spread = (values: number | number[]) =>
      Object.fromEntries(
        STAT_KEYS.map((key, i) => [key, typeof values === "number" ? values : values[i]])
      ) as Record<StatKey, number>;
    side.state = {
      ...defaultSide(p.k),
      level: p.l,
      item: p.i,
      nature: p.w ?? "HARDY",
      ivs: spread(p.iv),
      evs: spread(p.ev),
    };
    // Trainers Mega Evolve as soon as they can, so that is the form to reckon with.
    megaToggle.checked = p.mg !== undefined;
    applyMega();
    setMoves("enemy", p.m.map((i) => moveList[i]));
    if (!ownLevelChosen) {
      sides.own.state.level = p.l;
      syncPanelInputs("own");
    }
    recalculate();
  }

  function applyMega() {
    if (!member) return;
    const { state, speciesCombo } = sides.enemy;
    const mega = megaToggle.checked && member.mg ? speciesByKey.get(member.mg) : undefined;
    state.species = mega ?? speciesByKey.get(member.k) ?? state.species;
    state.ability = mega ? (mega.a[0] ?? null) : member.a;
    speciesCombo.setValue(state.species);
    syncPanelInputs("enemy");
  }

  function clearTrainer() {
    trainer = null;
    member = null;
    trainerCombo.setValue(null);
    enemyEdit.open = true;
  }

  function renderTeam() {
    trainerClear.hidden = !trainer;
    megaRow.hidden = !member?.mg;
    teamBox.hidden = !trainer;
    // Only the pressed state changes while a team stays the same - rebuilding the buttons would
    // drop the keyboard focus from the one just used.
    const id = trainer?.i ?? "";
    if (teamBox.dataset.trainer !== id) {
      teamBox.dataset.trainer = id;
      teamBox.innerHTML = (trainer?.p ?? [])
        .map((p, i) => {
          const species = speciesByKey.get(p.k)!;
          const sprite = spriteUrl(species);
          return (
            `<button type="button" class="calc-mon" data-member="${i}">` +
            (sprite ? `<img src="${sprite}" alt="" width="64" height="64">` : "") +
            `<span class="calc-mon-name">${escapeHtml(species.n)}</span>` +
            `<span class="meta-note">Lv. ${p.l}${p.cr ? " · Crypto" : ""}</span></button>`
          );
        })
        .join("");
    }
    teamBox.querySelectorAll<HTMLElement>(".calc-mon").forEach((button, i) => {
      button.setAttribute("aria-pressed", String(trainer?.p[i] === member));
    });
  }

  teamBox.addEventListener(
    "click",
    (e) => {
      const button = (e.target as HTMLElement).closest<HTMLElement>(".calc-mon");
      if (button && trainer) selectMember(trainer.p[Number(button.dataset.member)]);
    },
    { signal }
  );
  trainerClear.addEventListener("click", () => { clearTrainer(); recalculate(); }, { signal });
  megaToggle.addEventListener("change", () => { applyMega(); recalculate(); }, { signal });

  function setMoves(which: SideKey, moves: (CalcMove | null)[]) {
    const side = sides[which];
    side.moveCombos.forEach((combo, i) => {
      side.moves[i] = moves[i] ?? null;
      combo.setValue(side.moves[i]);
      // Learnable moves sort to the top, which depends on the species.
      combo.refresh();
    });
  }

  // --- Order -----------------------------------------------------------------------------------
  const sidesBox = el<HTMLElement>(root, ".js-sides");
  el<HTMLButtonElement>(root, ".js-swap").addEventListener(
    "click",
    () => sidesBox.append(sidesBox.firstElementChild!),
    { signal }
  );

  // Pushes side.state values into every plain input/select of a panel. Only needed after a
  // programmatic change - on normal user input the DOM is already the source of truth.
  function syncPanelInputs(which: SideKey) {
    const panel = el<HTMLElement>(root, `[data-side="${which}"]`);
    const state = sides[which].state;
    const setVal = (selector: string, value: string) => {
      const node = panel.querySelector<HTMLInputElement | HTMLSelectElement>(selector);
      if (node) node.value = value;
    };
    setVal(".js-level", String(state.level));
    setVal(".js-nature", state.nature);
    setVal(".js-item", state.item ?? "");
    setVal(".js-status", state.status);
    setVal(".js-hp", String(Math.round(state.hpFraction * 100)));
    for (const key of STAT_KEYS) {
      setVal(`.js-iv-${key}`, String(state.ivs[key]));
      setVal(`.js-ev-${key}`, String(state.evs[key]));
      if (key !== "hp") setVal(`.js-stage-${key}`, String(state.stages[key]));
    }
  }

  // --- Rendering ------------------------------------------------------------------------------
  function renderSide(which: SideKey) {
    const panel = el<HTMLElement>(root, `[data-side="${which}"]`);
    const side = sides[which];
    const species = side.state.species;

    const spriteBox = el<HTMLElement>(panel, ".js-sprite");
    const sprite = spriteUrl(species);
    spriteBox.innerHTML = sprite
      ? `<img src="${sprite}" alt="${escapeHtml(species.n)}" width="96" height="96">`
      : `<div class="calc-sprite-missing" aria-hidden="true">?</div>`;

    el<HTMLElement>(panel, ".js-types").innerHTML = species.t.map(typeBadgeHtml).join("");

    // Ability list is species-specific: regular abilities plus the hidden one, marked.
    const abilitySelect = el<HTMLSelectElement>(panel, ".js-ability");
    const abilityIds = [...species.a, ...species.h];
    // Trainers can have an ability their species doesn't normally get.
    const extra = side.state.ability;
    if (extra && !abilityIds.includes(extra)) abilityIds.unshift(extra);
    abilitySelect.innerHTML =
      `<option value="">Keine</option>` +
      abilityIds
        .map((id) => {
          const suffix = species.h.includes(id) && !species.a.includes(id) ? " (versteckt)" : "";
          const sel = side.state.ability === id ? " selected" : "";
          return `<option value="${id}"${sel}>${escapeHtml(abilityName(id))}${suffix}</option>`;
        })
        .join("");

    const { level, nature, ability, item } = side.state;
    el<HTMLElement>(panel, ".js-summary").textContent = [
      `Lv. ${level}`,
      natureById(nature)?.name ?? nature,
      ability ? abilityName(ability) : "keine Fähigkeit",
      item ? itemName(item) : "kein Item",
    ].join(" · ");

    // Computed stats
    const stats = statsFor(side.state);
    const statBox = el<HTMLElement>(panel, ".js-stats");
    statBox.innerHTML = STAT_KEYS.map(
      (key) => `<div class="calc-stat"><span>${STAT_LABELS[key]}</span><strong>${stats[key]}</strong></div>`
    ).join("");

    // EV budget warning - Essentials enforces 510 total, so silently exceeding it would mislead.
    const evTotal = STAT_KEYS.reduce((sum, key) => sum + side.state.evs[key], 0);
    const evNote = el<HTMLElement>(panel, ".js-ev-total");
    evNote.textContent = `EP gesamt: ${evTotal} / ${EV_MAX_TOTAL}`;
    evNote.classList.toggle("calc-warn", evTotal > EV_MAX_TOTAL);
  }

  function recalculate() {
    renderTeam();
    for (const which of SIDE_KEYS) {
      renderSide(which);
      renderResults(which);
    }
  }

  /** The damage of one side's moves against the other side. */
  function renderResults(which: SideKey) {
    const panel = el<HTMLElement>(root, `[data-side="${which}"]`);
    const attacker = sides[which];
    const defender = sides[OTHER[which]];
    const isCrit = critToggle?.checked ?? false;
    const target = `${which === "enemy" ? "dein" : "gegnerisches"} ${defender.state.species.n}`;
    el<HTMLElement>(panel, ".js-moves-title").textContent =
      `Attacken gegen ${target} (${statsFor(defender.state).hp} LP)`;

    const unmodelled = new Set<string>();
    const assumptions = new Set<string>();
    const boxes = panel.querySelectorAll<HTMLElement>(".js-result");
    for (let i = 0; i < boxes.length; i++) {
      const move = attacker.moves[i];
      if (!move) {
        boxes[i].innerHTML = "";
        continue;
      }
      const out = calculate(attacker.state, defender.state, move, { ...field, ...defender.screens }, isCrit);
      const pct = out.percent;
      if (move.c !== "Status") {
        for (const entry of out.unmodelled) {
          const [kind, id] = entry.split(":");
          unmodelled.add(kind === "ability" ? abilityName(id) : itemName(id));
        }
        // Effects that WERE applied, but only under an assumption - shown separately from the
        // "not modelled" list, since the number does account for them.
        for (const entry of out.assumptions) {
          const idx = entry.indexOf(":");
          assumptions.add(`${abilityName(entry.slice(0, idx))}: ${entry.slice(idx + 1)}`);
        }
      }

      boxes[i].innerHTML =
        `<div class="calc-result" data-move="${escapeHtml(move.i)}">` +
          `<div class="calc-result-head">` +
          typeBadgeHtml(move.t) +
          (out.max === 0
            ? ""
            : `<span class="calc-result-range">${out.min} – ${out.max}</span>` +
              `<span class="calc-result-pct">${percent(pct[0])} – ${percent(pct[1])} %${out.hits ? " je Treffer" : ""}</span>`) +
          `<span class="calc-result-eff">${escapeHtml(out.note ?? effectivenessLabel(out.typeMod))}</span>` +
          `</div>` +
          (out.max === 0
            ? ""
            : // For multi-hit moves the per-hit figure alone badly understates the move, so the
              // full-connect total is shown alongside it.
              (out.hits
                ? `<div class="calc-result-total">Bei ${out.hits.min === out.hits.max ? out.hits.min : `${out.hits.min}–${out.hits.max}`} Treffern: ` +
                  `<strong>${out.min * out.hits.min} – ${out.max * out.hits.max}</strong> ` +
                  `(${percent((out.min * out.hits.min) / out.targetMaxHP * 100)} – ${percent((out.max * out.hits.max) / out.targetMaxHP * 100)} %)</div>`
                : "") +
              `<div class="calc-result-bar"><span style="width:${Math.min(100, pct[1])}%"></span></div>` +
              `<details class="calc-result-rolls"><summary>Mögliche Schadenswerte</summary>` +
              `<div class="calc-rolls">${out.rolls.map((r) => `<span>${r}</span>`).join("")}</div>` +
              `</details>`) +
          `</div>`;
    }

    // Both lists depend on the two Pokémon rather than on the move, so they appear once per side.
    el<HTMLElement>(panel, ".js-notes").innerHTML =
      (unmodelled.size
        ? `<p class="calc-warn calc-result-note">Noch nicht berücksichtigt: ${escapeHtml([...unmodelled].join(", "))}</p>`
        : "") +
      (assumptions.size
        ? `<p class="calc-note calc-result-note">${escapeHtml([...assumptions].join(" · "))}</p>`
        : "");
  }

  // Start with the first gym leader, so the page shows right away how it works.
  selectTrainer(trainerList.find((t) => t.i.startsWith("LEADER_")) ?? trainerList[0]);
  recalculate();

  return () => {
    controller.abort();
    delete root.dataset.calcMounted;
  };
}
