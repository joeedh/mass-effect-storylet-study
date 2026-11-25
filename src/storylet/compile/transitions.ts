/**
 * Change sets that change transitions: a game transition named with the writes that change.
 *
 *     transitions:
 *       me3.trans.2125:
 *         effects: ['me3.bool.22014 = true']
 *
 * - Each effect writes one raw plot ref of the transition's game. If the game's transition
 *   has an element whose own target is that variable, the effect replaces it in place
 *   (a substate keeps its parent and siblings); otherwise it is appended, after the game's
 *   elements. Elements no effect touches are kept as the game has them.
 * - Forms: `x = true|false` (bool), `x = n`, `x += n`, `x -= n` (int, float), and
 *   `x = argument`, `x += argument` (int): the element takes the caller's argument.
 * - Refused: a target the game's transition writes twice, a target a substate of the
 *   transition implies (its parent or a sibling), an effect equal to the game's element,
 *   and two effects on one target.
 * - Only transitions defined in the base game's map can be changed. The mod ships a copy of
 *   the package that holds it (`BASE_MAP`, docs/modding.md).
 */
import type { GameData, TransitionElement, Usage } from '../../meplot/gamedata.ts';
import type { Game } from '../../meplot/plotstate.ts';
import { ExprError, parseEffect } from '../expr.ts';
import type { Content } from '../model.ts';
import { KNOWN_DIFFERENCES, checkBindings } from './effects.ts';
import type { NodeReport } from './effects.ts';
import { CompileError } from './tree.ts';
import type { PlotType } from './tree.ts';

/**
 * Each game's base transition map: the package that holds it, and where the changed copy
 * goes, as tested in game.
 * - `dlc`: in the DLC mod's own CookedPCConsole (LE3, tested 2026-11-19; LE1, through the
 *   autoloader, 2026-11-20). A copy in the base folder isn't loaded in LE1.
 * - `basegame`: over the base game's file (LE2, 2026-11-19). A DLC copy is ignored.
 */
export const BASE_MAP: Readonly<Record<Game, { package: string; route: 'dlc' | 'basegame' }>> = {
  le1: { package: 'BIOC_Materials.pcc', route: 'dlc' },
  le2: { package: 'Startup_INT.pcc', route: 'basegame' },
  le3: { package: 'SFXGameInfoSP_SF.pcc', route: 'dlc' },
};

/** One effect of a transition change, in the game's terms. */
export interface TransitionEffect {
  readonly src: string;
  readonly type: PlotType;
  readonly id: number;
  /** `-= n` is stored as `+= -n`, as the game does. */
  readonly op: '=' | '+=';
  readonly value: boolean | number | 'argument';
}

export interface TransitionChange {
  readonly ref: string;
  readonly id: number;
  readonly effects: readonly TransitionEffect[];
}

const TRANSITION_REF = /^(me[123])\.trans\.(\d+)$/;
const PLOT_REF = /^(me[123])\.(bool|int|float)\.(\d+)$/;

/** Parse a change set's `transitions:` mapping. */
export function parseTransitionChanges(raw: unknown, where: string): TransitionChange[] {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new CompileError(`${where}: transitions must be a mapping of transition refs`);
  }
  const out: TransitionChange[] = [];
  for (const [ref, spec] of Object.entries(raw as Record<string, unknown>)) {
    const m = TRANSITION_REF.exec(ref);
    if (m === null) throw new CompileError(`${where}: ${ref} is not a ref like me3.trans.2125`);
    const at = `${where}: ${ref}`;
    if (typeof spec !== 'object' || spec === null || Array.isArray(spec)) {
      throw new CompileError(`${at} must be a mapping with effects:`);
    }
    const s = spec as Record<string, unknown>;
    for (const key of Object.keys(s)) {
      if (key !== 'effects') throw new CompileError(`${at}: unknown key ${key}`);
    }
    const list = s.effects;
    if (!Array.isArray(list) || list.length === 0) {
      throw new CompileError(
        `${at}: effects must be a non-empty list; a change must change something`,
      );
    }
    const effects = list.map((e: unknown) => {
      if (typeof e !== 'string') throw new CompileError(`${at}: effects must be strings`);
      return parseTransitionEffect(e, m[1]!, at);
    });
    const seen = new Set<string>();
    for (const e of effects) {
      const key = `${e.type}.${e.id}`;
      if (seen.has(key)) throw new CompileError(`${at}: two effects on ${m[1]!}.${key}`);
      seen.add(key);
    }
    out.push({ ref, id: Number(m[2]), effects });
  }
  return out;
}

export function parseTransitionEffect(src: string, prefix: string, at: string): TransitionEffect {
  let e;
  try {
    e = parseEffect(src);
  } catch (err) {
    if (!(err instanceof ExprError)) throw err;
    throw new CompileError(`${at}: ${err.message}`);
  }
  const bad = (why: string): CompileError => new CompileError(`${at}: ${src}: ${why}`);
  const m = PLOT_REF.exec(e.target);
  if (m === null) {
    throw bad(
      "the target must be a raw plot ref like me3.bool.19769 (content and story vars aren't accepted)",
    );
  }
  if (m[1] !== prefix) throw bad(`the target isn't a ${prefix} variable`);
  const type = m[2] as PlotType;
  const id = Number(m[3]);

  let value: boolean | number | 'argument';
  const x = e.expr;
  if (x.op === 'name' && x.name === 'argument') value = 'argument';
  else if (x.op === 'lit' && (typeof x.value === 'boolean' || typeof x.value === 'number')) {
    value = x.value;
  } else if (x.op === 'neg' && x.arg.op === 'lit' && typeof x.arg.value === 'number') {
    value = -x.arg.value;
  } else throw bad('the value must be a constant or argument');

  if (type === 'bool') {
    if (e.op !== '=') throw bad(`a bool can only be set with =`);
    if (value === 'argument') {
      throw bad("a bool can't take the argument; no game has one that does");
    }
    if (typeof value !== 'boolean') throw bad('a bool must be set to true or false');
    return { src, type, id, op: '=', value };
  }
  if (typeof value === 'boolean') throw bad(`a ${type} must be set to a number`);
  if (value === 'argument') {
    if (type !== 'int') throw bad('only an int can take the argument');
    if (e.op === '-=') throw bad('-= argument has no game form; use += argument');
    return { src, type, id, op: e.op, value };
  }
  if (type === 'int' && !Number.isInteger(value)) throw bad('an int must be set to a whole number');
  return { src, type, id, op: e.op === '=' ? '=' : '+=', value: e.op === '-=' ? -value : value };
}

/** An element of the tool's input: the game's element `keep`, or one written new. */
export type ElementInput = { readonly keep: number } | TransitionElement;

export interface Caller {
  readonly context: string;
  readonly file: string;
  readonly argument: number | null;
}

export interface CompiledTransition {
  readonly ref: string;
  readonly id: number;
  /** The tool's input for this event (`override-transitions`). */
  readonly input: readonly ElementInput[];
  /** The changed definition, in transitions.json's form. */
  readonly elements: readonly TransitionElement[];
  readonly callers: readonly Caller[];
  /** Nodes bound to the transition, checked against the changed definition. */
  readonly after: readonly NodeReport[];
}

/** The variable an element writes itself, as `type.id`, or null. */
function ownTarget(e: TransitionElement): string | null {
  if (typeof e.id !== 'number') return null;
  if (e.type === 'bool' || e.type === 'substate') return `bool.${e.id}`;
  if (e.type === 'int' || e.type === 'float') return `${e.type}.${e.id}`;
  return null;
}

/** The bools a transition's substates write as a side effect: parents and siblings. */
function impliedTargets(elements: readonly TransitionElement[]): Set<string> {
  const out = new Set<string>();
  for (const e of elements) {
    if (e.type !== 'substate') continue;
    if (typeof e.parent === 'number' && e.parent >= 0) out.add(`bool.${e.parent}`);
    for (const s of Array.isArray(e.siblings) ? (e.siblings as unknown[]) : []) {
      if (typeof s === 'number') out.add(`bool.${s}`);
    }
  }
  return out;
}

/** The element for an effect; `game` is the game's element it replaces, if any. */
export function elementFor(
  e: TransitionEffect,
  game: TransitionElement | undefined,
): TransitionElement {
  if (game?.type === 'substate') {
    return { ...game, value: e.value, useParam: false };
  }
  const useParam = e.value === 'argument';
  const value = useParam ? 0 : e.value;
  if (e.type === 'bool') return { type: 'bool', id: e.id, value, useParam: false };
  return { type: e.type, id: e.id, value, useParam, increment: e.op === '+=' };
}

/** Whether two elements write the same thing (flags missing count as false). */
function sameElement(a: TransitionElement, b: TransitionElement): boolean {
  const f = (e: TransitionElement, k: string): unknown => e[k] ?? false;
  return ['type', 'id', 'value', 'useParam', 'increment', 'parent', 'parentOr'].every(
    (k) => f(a, k) === f(b, k),
  );
}

/**
 * Compile a change set's transitions against the game's definitions. `force` allows a
 * transition whose bound content differs from the game's.
 */
export function compileTransitions(
  changes: readonly TransitionChange[],
  game: Game,
  force: boolean,
  content: Content,
  canonical: (ref: string) => string,
  data: GameData | null,
): CompiledTransition[] {
  if (changes.length === 0) return [];
  if (data === null) {
    throw new CompileError(`changing transitions needs the ${game} game export (docs/gamedata.md)`);
  }
  const exports = new Map([[game, data]]);
  const bound = (reports: readonly NodeReport[], ref: string): NodeReport[] =>
    reports
      .map((r) => ({ ...r, bindings: r.bindings.filter((b) => b.transition === ref) }))
      .filter((r) => r.bindings.length > 0);
  const before = checkBindings(content, canonical, exports);

  const compiled: {
    change: TransitionChange;
    input: ElementInput[];
    elements: TransitionElement[];
  }[] = [];
  for (const c of changes) {
    const at = c.ref;
    const def = data.transition(c.id);
    if (def === undefined) throw new CompileError(`${at}: ${game} has no transition ${c.id}`);
    const base = `CookedPCConsole/${BASE_MAP[game].package}`;
    if (def.file !== base) {
      throw new CompileError(
        `${at} is defined in ${def.file}, not the base game's ${base}; only base-game transitions can be changed`,
      );
    }
    if (!force) {
      const differs = bound(before, c.ref).flatMap((r) =>
        r.bindings
          .filter((b) => !KNOWN_DIFFERENCES.has(`${b.node} ${b.transition}`))
          .filter((b) => (b.elements ?? []).some((e) => e.verdict === 'different'))
          .map((b) => b.node),
      );
      if (differs.length > 0) {
        throw new CompileError(
          `${at}: the content bound to it differs from the game's (${differs.join(', ')}; meplot lifted); set force: true to compile over it`,
        );
      }
    }

    const theirs = def.elements;
    const implied = impliedTargets(theirs);
    const input: ElementInput[] = theirs.map((_, i) => ({ keep: i }));
    const elements: TransitionElement[] = [...theirs];
    const appended: TransitionElement[] = [];
    for (const e of c.effects) {
      const key = `${e.type}.${e.id}`;
      const bad = (why: string): CompileError => new CompileError(`${at}: ${e.src}: ${why}`);
      const matches = theirs.flatMap((t, i) => (ownTarget(t) === key ? [i] : []));
      if (matches.length > 1) {
        throw bad(
          `the game's transition writes ${key} ${matches.length} times, so which to change is ambiguous`,
        );
      }
      if (implied.has(key)) {
        throw bad(
          `a substate of the transition also writes ${key}, so the order of the writes would decide the result`,
        );
      }
      const i = matches[0];
      const mine = elementFor(e, i === undefined ? undefined : theirs[i]);
      if (i === undefined) {
        appended.push(mine);
        continue;
      }
      if (sameElement(mine, theirs[i]!)) {
        throw bad("the game's transition already writes exactly this");
      }
      input[i] = mine;
      elements[i] = mine;
    }
    input.push(...appended);
    elements.push(...appended);
    compiled.push({ change: c, input, elements });
  }

  const overrides = new Map(compiled.map((x) => [x.change.id, x.elements]));
  const after = checkBindings(content, canonical, exports, { game, elements: overrides });
  return compiled.map(({ change, input, elements }) => ({
    ref: change.ref,
    id : change.id,
    input,
    elements,
    callers: callersOf(data, change.id),
    after  : bound(after, change.ref),
  }));
}

function callersOf(data: GameData, id: number): Caller[] {
  return data
    .usages('transition', id)
    .filter((u: Usage) => u.used && u.how === 'executed')
    .map((u) => ({
      context : u.context,
      file    : u.file,
      argument: typeof u.argument === 'number' ? u.argument : null,
    }));
}
