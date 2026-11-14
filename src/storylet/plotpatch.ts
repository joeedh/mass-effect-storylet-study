/**
 * A simulated career's plot variables as a patch for one game's save (see
 * `src/meplot/plotstate.ts`): the values the career wrote, at the local ids that game uses.
 */
import type { Catalog } from '../meplot/catalog.ts';
import { dbOf, emptyTable, setValue } from '../meplot/plotstate.ts';
import type { Game, PlotState, PlotTable, PlotType } from '../meplot/plotstate.ts';
import type { Engine, State } from './engine.ts';
import { isVarType } from './model.ts';
import type { VarType } from './model.ts';
import * as py from './pycompat.ts';

export interface Skipped {
  /** The storylet variable's name, or the ref when no variable is declared for it. */
  readonly name: string;
  readonly ref: string;
  readonly reason: string;
}

export interface CareerPatch {
  readonly state: PlotState;
  /**
   * Written variables left out of the patch, except those `only` excludes. `story.*` variables
   * are only counted.
   */
  readonly skipped: Skipped[];
  readonly story: number;
}

export interface PatchOptions {
  /** Also write ME1 variables to the save's ME1 record (LE2 and LE3 only). */
  readonly me1Record?: boolean;
  /**
   * Only variables whose name or ref matches. Trait amounts (paragon, reputation) and stand-ins
   * are the model's, so a patch that includes them overwrites the save's real values.
   */
  readonly only?: RegExp;
  readonly source?: string;
}

function plotType(kind: string | undefined): PlotType | null {
  return kind === 'bool' || kind === 'int' || kind === 'float' ? kind : null;
}

/**
 * The patch for `game`: each variable in `written` that the game holds, with its value in
 * `final`. Variables the career only read are left out, so the patch changes nothing a baseline
 * save already has unless the career wrote it.
 */
export function careerPatch(
  engine: Engine,
  catalog: Catalog,
  final: State,
  written: ReadonlySet<string>,
  game: Game,
  opts: PatchOptions = {},
): CareerPatch {
  if (opts.me1Record === true && game === 'le1') {
    throw new Error('an LE1 save has no ME1 record');
  }
  const main = emptyTable();
  const me1: PlotTable | undefined = opts.me1Record === true ? emptyTable() : undefined;
  const skipped: Skipped[] = [];
  let story = 0;
  const values = final.asMap();
  const db = dbOf(game);
  for (const ref of [...written].sort()) {
    if (ref.startsWith('story.')) {
      story++;
      continue;
    }
    const decl = engine.content.byRef.get(ref);
    const name = decl?.name ?? ref;
    if (opts.only !== undefined && !opts.only.test(name) && !opts.only.test(ref)) continue;
    const kind = ref.split('.')[1];
    const vtype: VarType = decl?.type ?? (isVarType(kind) ? kind : 'bool');
    const type = plotType(kind);
    if (type === null) {
      skipped.push({ name, ref, reason: `${kind ?? '?'} is not a plot variable type` });
      continue;
    }
    if (vtype === 'enum') {
      skipped.push({ name, ref, reason: "an enum; the game's plot state has no strings" });
      continue;
    }
    const v = values.get(ref) ?? engine.default(ref, vtype);
    const value = type === 'bool' ? py.truthy(v) : type === 'int' ? py.toInt(v) : py.toFloat(v);
    const local = catalog.localId(ref, db);
    let placed = false;
    if (local !== undefined) {
      const localType = plotType(local.ref.split('.')[1]);
      if (localType === null) {
        skipped.push({ name, ref, reason: `${local.ref} is not a plot variable` });
        continue;
      }
      setValue(main, localType, local.plotId, value);
      placed = true;
    }
    if (me1 !== undefined && ref.startsWith('me1.')) {
      setValue(me1, type, Number(ref.split('.')[2]), value);
      placed = true;
    }
    if (!placed) {
      const why =
        catalog.get(ref) === undefined
          ? `${ref} is not in the plot database`
          : `${game.toUpperCase()} holds no copy of it${ref.startsWith('me1.') && game !== 'le1' ? ' (try --me1-record)' : ''}`;
      skipped.push({ name, ref, reason: why });
    }
  }
  return {
    state: {
      game,
      complete: false,
      ...(opts.source === undefined ? {} : { source: opts.source }),
      main,
      ...(me1 === undefined ? {} : { me1Record: me1 }),
    },
    skipped,
    story,
  };
}
