/**
 * `meplot lifted`: each lifted condition's code against the code the game runs, from a
 * game data export (docs/gamedata.md). Also lists the game's other conditionals that repeat
 * a lifted condition's terms, as LE2's 739 repeats 738's. A change to the lifted one
 * usually has to change those too.
 */
import type { Catalog } from '../../meplot/catalog.ts';
import type { GameData } from '../../meplot/gamedata.ts';
import type { Game } from '../../meplot/plotstate.ts';
import type { Content } from '../model.ts';
import { compare, normalForm, normalize } from './equiv.ts';
import type { Verdict } from './equiv.ts';
import * as le3 from './le3.ts';
import { CompileError, catalogIdMap, fromExpr } from './tree.ts';
import type { IdMap, Tree } from './tree.ts';
import * as unreal from './unreal.ts';

/**
 * Lifted conditions known to differ from the game, with the reason. A difference not
 * listed here fails `meplot lifted`.
 */
export const KNOWN_DIFFERENCES: ReadonlyMap<string, string> = new Map();

export interface LiftedRow {
  readonly name: string;
  readonly ref: string;
  readonly game: Game;
  readonly verdict: Verdict | 'no export' | 'not in game' | 'error' | 'mod';
  readonly detail: string;
  /** Other conditionals in the game whose code contains this one's terms. */
  readonly copies: readonly number[];
  readonly known: boolean;
}

/** Parse a game definition's text in its game's dialect. */
export function parseGameText(game: Game, text: string, ids: IdMap): Tree {
  return game === 'le3' ? le3.parse(text, ids) : unreal.parseFunction(text, ids).body;
}

const gameOf = (ref: string): Game => `le${ref.slice(2, 3)}` as Game;

function conjuncts(t: Tree): string[] {
  const n = normalize(t);
  const flat = (x: Tree): Tree[] =>
    x.k === 'bin' && x.op === '&&' ? [...flat(x.left), ...flat(x.right)] : [x];
  return flat(n).map((x) => normalForm(x));
}

function disjuncts(t: Tree): Tree[] {
  const n = normalize(t);
  return n.k === 'bin' && n.op === '||' ? [...disjuncts(n.left), ...disjuncts(n.right)] : [n];
}

/** Every lifted condition, compared with its game's definition where there is an export. */
export function checkLifted(
  content: Content,
  catalog: Catalog,
  exports: ReadonlyMap<Game, GameData>,
): LiftedRow[] {
  const parsedCache = new Map<Game, Map<number, Tree>>();
  const parsedGame = (game: Game, data: GameData): Map<number, Tree> => {
    let m = parsedCache.get(game);
    if (m !== undefined) return m;
    m = new Map();
    const ids = catalogIdMap(catalog, `me${game.slice(2)}`);
    for (const c of data.conditionals) {
      if (!c.wins || c.text === null) continue;
      try {
        m.set(c.id, parseGameText(game, c.text, ids));
      } catch (e) {
        if (!(e instanceof CompileError)) throw e;
      }
    }
    parsedCache.set(game, m);
    return m;
  };

  const rows: LiftedRow[] = [];
  for (const cond of [...content.conditions.values()].filter((c) => c.ref !== null)) {
    const ref = cond.ref!;
    const game = gameOf(ref);
    const id = Number(ref.split('.')[2]);
    const known = KNOWN_DIFFERENCES.has(ref);
    const row = (verdict: LiftedRow['verdict'], detail: string, copies: number[] = []): void => {
      rows.push({ name: cond.name, ref, game, verdict, detail, copies, known });
    };

    let mine: Tree;
    try {
      mine = fromExpr(cond.code, (r) => catalog.canonical(r));
    } catch (e) {
      if (!(e instanceof CompileError)) throw e;
      row('error', `content code: ${e.message}`);
      continue;
    }
    if (catalog.get(ref)?.mod === true) {
      row('mod', 'owned by the mod: no game definition to compare with');
      continue;
    }
    const data = exports.get(game);
    if (data === undefined) {
      row('no export', `no ${game} export; not compared`);
      continue;
    }
    const def = data.conditional(id);
    if ((def?.text ?? null) === null) {
      row('not in game', `${game} has no definition of ${id}`);
      continue;
    }
    const parsed = parsedGame(game, data);
    const theirs = parsed.get(id);
    if (theirs === undefined) {
      row('error', `${game}'s code for ${id} is outside the subset`);
      continue;
    }
    const cmp = compare(mine, theirs);
    const detail = [
      cmp.counterexample === undefined ? '' : `differs at ${cmp.counterexample}`,
      cmp.note ?? '',
      cmp.kindMismatch ? 'literal kinds differ (int/float)' : '',
      known ? `known: ${KNOWN_DIFFERENCES.get(ref)!}` : '',
    ]
      .filter(Boolean)
      .join('; ');

    // Copies: another conditional with an alternative containing every term of this one.
    const mineTerms = conjuncts(theirs);
    const copies: number[] = [];
    if (mineTerms.length >= 2) {
      for (const [otherId, other] of parsed) {
        if (otherId === id) continue;
        if (
          disjuncts(other).some((alt) => {
            const terms = new Set(conjuncts(alt));
            return mineTerms.every((t) => terms.has(t));
          })
        ) {
          copies.push(otherId);
        }
      }
    }
    row(cmp.verdict, detail, copies);
  }
  return rows.sort((a, b) => a.ref.localeCompare(b.ref, 'en', { numeric: true }));
}

/** Whether the rows hold a difference or error that isn't listed as known. */
export function liftedFails(rows: readonly LiftedRow[]): boolean {
  return rows.some(
    (r) =>
      (r.verdict === 'different' || r.verdict === 'error' || r.verdict === 'not in game') &&
      !r.known,
  );
}

export function liftedReport(rows: readonly LiftedRow[]): string {
  const out: string[] = [];
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.verdict, (counts.get(r.verdict) ?? 0) + 1);
  out.push(
    `${rows.length} lifted conditions: ` + [...counts].map(([v, n]) => `${n} ${v}`).join(', '),
  );
  for (const r of rows) {
    const copies =
      r.copies.length === 0
        ? ''
        : `  repeated in: ${r.copies.map((c) => `${r.ref.slice(0, 3)}.cond.${c}`).join(', ')}`;
    const detail = r.detail === '' ? '' : `  (${r.detail})`;
    out.push(`  ${r.verdict.padEnd(11)} ${r.ref.padEnd(14)} ${r.name}${detail}${copies}`);
  }
  return out.join('\n');
}

/**
 * Every lifted condition emitted from the content's own code, per game, as input for
 * `GameDataExport compile`. That checks the content's code compiles in each game, and
 * which of it gives the game's exact bytes (where the content keeps the game's term order).
 */
export function contentEmissions(
  content: Content,
  catalog: Catalog,
): Map<Game, { id: number; text: string }[]> {
  const out = new Map<Game, { id: number; text: string }[]>();
  for (const cond of content.conditions.values()) {
    if (cond.ref === null) continue;
    const game = gameOf(cond.ref);
    const id = Number(cond.ref.split('.')[2]);
    const ids = catalogIdMap(catalog, cond.ref.slice(0, 3));
    const tree = fromExpr(cond.code, (r) => catalog.canonical(r));
    const text =
      game === 'le3' ? le3.emitConditional(tree, ids) : unreal.emitFunction(id, tree, ids);
    const list = out.get(game) ?? [];
    list.push({ id, text });
    out.set(game, list);
  }
  return out;
}
