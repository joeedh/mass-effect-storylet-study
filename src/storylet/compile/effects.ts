/**
 * Bound transitions: a storylet, choice or outcome names the game transitions its effects
 * mirror (`transitions: [me3.trans.2125]`), and this checks each one against the game's
 * state event map, from a game data export (docs/gamedata.md).
 *
 * Each element of the transition, with substates and consequences expanded into the writes
 * they make, is compared with the node's own effects (trait effects excluded):
 *
 * - same: an effect writes the target with the same operator and value;
 * - different: an effect writes it otherwise. An error unless listed in KNOWN_DIFFERENCES;
 * - game also does: no effect writes it. Listed, because storylets compress scenes;
 * - depends on the caller: a `useParam` element, whose value is the caller's argument.
 *   Resolved when every conversation caller passes the same argument and no Kismet node
 *   calls it (Kismet arguments aren't exported);
 * - not comparable: the effect's value is an expression, not a constant;
 * - not modelled: `function` and `local*` elements.
 *
 * The node's observed effects that no bound transition writes are reported as unbound.
 */
import type { GameData, TransitionElement } from '../../meplot/gamedata.ts';
import type { Game } from '../../meplot/plotstate.ts';
import type { Effect, Node } from '../expr.ts';
import type { Content, Storylet } from '../model.ts';
import { ownEffects } from '../model.ts';

/** Bound transitions known to differ from the content, with the reason. */
export const KNOWN_DIFFERENCES: ReadonlyMap<string, string> = new Map();

export type ElementVerdict =
  | 'same'
  | 'different'
  | 'game also does'
  | 'depends on the caller'
  | 'not comparable'
  | 'not modelled';

/** One write a transition makes, after expanding substates and consequences. */
export interface GameWrite {
  /** The canonical ref written, or null for elements that write no plot variable. */
  readonly ref: string | null;
  readonly op: '=' | '+=';
  /** The constant written, or null when the caller's argument is used. */
  readonly value: boolean | number | null;
  /** How the write arises: `bool`, `substate`, `substate sibling`, `substate parent`, ... */
  readonly from: string;
  /** For elements that aren't writes, the element. */
  readonly element?: TransitionElement;
}

export interface ElementRow {
  readonly write: GameWrite;
  readonly verdict: ElementVerdict;
  readonly effect: string | null;
  readonly detail: string;
}

export interface BindingRow {
  /** `storylet`, `storylet/choice` or `storylet/outcome`. */
  readonly node: string;
  readonly transition: string;
  readonly game: Game;
  /** Null when there is no export, or the transition isn't in it. */
  readonly elements: readonly ElementRow[] | null;
  readonly problem: string | null;
  readonly known: boolean;
}

export interface NodeReport {
  readonly node: string;
  readonly bindings: readonly BindingRow[];
  /** The node's observed effects that no bound transition writes. */
  readonly unbound: readonly string[];
}

const gameOf = (ref: string): Game => `le${ref.slice(2, 3)}` as Game;
const prefixOf = (game: Game): string => `me${game.slice(2)}`;

/** Transition definitions to use instead of the game's, by id: a change set's, compiled. */
export type TransitionOverrides = ReadonlyMap<number, readonly TransitionElement[]>;

/** The writes a transition makes, following consequences into the transitions they run. */
export function gameWrites(
  data: GameData,
  id: number,
  canonical: (ref: string) => string,
  seen: ReadonlySet<number> = new Set(),
  overrides: TransitionOverrides = new Map(),
): GameWrite[] | null {
  const elements = overrides.get(id) ?? data.transition(id)?.elements;
  if (elements === undefined) return null;
  const prefix = prefixOf(data.game);
  const ref = (type: string, n: unknown): string => canonical(`${prefix}.${type}.${String(n)}`);
  const out: GameWrite[] = [];
  for (const e of elements) {
    const useParam = e.useParam === true;
    const constant = (v: unknown): boolean | number | null =>
      useParam ? null : typeof v === 'boolean' || typeof v === 'number' ? v : null;
    switch (e.type) {
      case 'bool':
        out.push({ ref: ref('bool', e.id), op: '=', value: constant(e.value), from: 'bool' });
        break;
      case 'int':
      case 'float':
        out.push({
          ref  : ref(e.type, e.id),
          op   : e.increment === true ? '+=' : '=',
          value: constant(e.value),
          from : e.type,
        });
        break;
      case 'substate': {
        const value = constant(e.value);
        out.push({ ref: ref('bool', e.id), op: '=', value, from: 'substate' });
        // Under an OR parent, setting a substate clears its siblings and sets the parent. An AND
        // parent's children don't clear each other: it could never be true if they did, and
        // LE1's galaxy map reads one (SP109's Killed_Crimelords, 5881). The native code isn't
        // exported, so this is inferred; see docs/debugging.md.
        if (value === true && e.parentOr === true) {
          for (const s of Array.isArray(e.siblings) ? e.siblings : []) {
            out.push({ ref: ref('bool', s), op: '=', value: false, from: 'substate sibling' });
          }
          if (typeof e.parent === 'number' && e.parent >= 0) {
            out.push({ ref: ref('bool', e.parent), op: '=', value: true, from: 'substate parent' });
          }
        }
        break;
      }
      case 'consequence': {
        const next = typeof e.id === 'number' ? e.id : -1;
        if (seen.has(next) || next === id) break;
        const inner = gameWrites(data, next, canonical, new Set([...seen, id]), overrides);
        if (inner !== null) {
          out.push(...inner.map((w) => ({ ...w, from: `${w.from} via ${next}` })));
        }
        break;
      }
      default:
        out.push({ ref: null, op: '=', value: null, from: e.type, element: e });
    }
  }
  return out;
}

/** The constant an effect writes, if its value is one. */
function constantOf(n: Node): boolean | number | null {
  if (n.op === 'lit') {
    return typeof n.value === 'boolean' || typeof n.value === 'number' ? n.value : null;
  }
  if (n.op === 'neg' && n.arg.op === 'lit' && typeof n.arg.value === 'number') return -n.arg.value;
  return null;
}

/** An effect as the game would write it: `-= n` is `+= -n`. */
function effectWrite(e: Effect): { op: '=' | '+='; value: boolean | number | null } {
  const v = constantOf(e.expr);
  if (e.op === '-=') return { op: '+=', value: typeof v === 'number' ? -v : null };
  return { op: e.op, value: v };
}

/** The conversation callers' argument, when they all agree and nothing else calls it. */
function callerArgument(data: GameData, id: number): number | null {
  const callers = data.usages('transition', id).filter((u) => u.used && u.how === 'executed');
  if (callers.length === 0 || callers.some((u) => u.context !== 'conversation')) return null;
  const args = new Set(callers.map((u) => u.argument));
  const [only] = [...args];
  return args.size === 1 && typeof only === 'number' && only !== -1 ? only : null;
}

function compareWrite(
  w: GameWrite,
  effects: readonly { e: Effect; ref: string }[],
  argument: number | null,
): ElementRow {
  if (w.ref === null) return { write: w, verdict: 'not modelled', effect: null, detail: w.from };
  const matches = effects.filter((x) => x.ref === w.ref);
  if (matches.length === 0) {
    return { write: w, verdict: 'game also does', effect: null, detail: '' };
  }
  const m = matches[0]!;
  const mine = effectWrite(m.e);
  if (mine.value === null) {
    return {
      write  : w,
      verdict: 'not comparable',
      effect : m.e.src,
      detail : 'the effect writes an expression',
    };
  }
  let value = w.value;
  if (value === null) {
    if (argument === null) {
      return {
        write  : w,
        verdict: 'depends on the caller',
        effect : m.e.src,
        detail : 'uses the caller’s argument',
      };
    }
    value = w.ref.includes('.bool.') ? argument !== 0 : argument;
  }
  const same = mine.op === w.op && Number(mine.value) === Number(value);
  return {
    write  : w,
    verdict: same ? 'same' : 'different',
    effect : m.e.src,
    detail : same ? '' : `the game writes ${w.op} ${String(value)}`,
  };
}

/** The nodes of a storylet that can carry transitions, with their own effects. */
function nodesOf(
  st: Storylet,
): { node: string; effects: readonly Effect[]; transitions: readonly string[] }[] {
  return [
    { node: st.id, effects: ownEffects(st), transitions: st.transitions },
    ...st.choices.map((c) => ({
      node       : `${st.id}/${c.id}`,
      effects    : c.effects,
      transitions: c.transitions,
    })),
    ...st.outcomes.map((o) => ({
      node       : `${st.id}/${o.id}`,
      effects    : o.effects,
      transitions: o.transitions,
    })),
  ];
}

/**
 * Every node with bound transitions, checked against the exports it has. `overrides`
 * replaces some of one game's definitions, to check the content against a change set.
 */
export function checkBindings(
  content: Content,
  canonical: (ref: string) => string,
  exports: ReadonlyMap<Game, GameData>,
  overrides: { readonly game: Game; readonly elements: TransitionOverrides } | null = null,
): NodeReport[] {
  const refOf = (e: Effect): string => canonical(content.vars.get(e.target)?.ref ?? e.target);
  const out: NodeReport[] = [];
  for (const st of content.storylets.values()) {
    for (const n of nodesOf(st)) {
      if (n.transitions.length === 0) continue;
      const effects = n.effects.map((e) => ({ e, ref: refOf(e) }));
      const written = new Set<string>();
      const bindings: BindingRow[] = n.transitions.map((t) => {
        const game = gameOf(t);
        const known = KNOWN_DIFFERENCES.has(`${n.node} ${t}`);
        const row = (elements: ElementRow[] | null, problem: string | null): BindingRow => ({
          node      : n.node,
          transition: t,
          game,
          elements,
          problem,
          known,
        });
        const data = exports.get(game);
        if (data === undefined) return row(null, `no ${game} export; not compared`);
        const id = Number(t.split('.')[2]);
        const writes = gameWrites(
          data,
          id,
          canonical,
          new Set(),
          overrides?.game === game ? overrides.elements : new Map(),
        );
        if (writes === null) return row(null, `${game} has no transition ${id}`);
        for (const w of writes) if (w.ref !== null) written.add(w.ref);
        const argument = callerArgument(data, id);
        return row(
          writes.map((w) => compareWrite(w, effects, argument)),
          null,
        );
      });
      // Unbound: observed effects (a real plot variable) that no bound transition writes.
      // Without an export nothing is known to be written, so nothing is reported.
      const compared = bindings.every((b) => b.elements !== null);
      const unbound = compared
        ? effects
            .filter((x) => !x.ref.startsWith('story.') && !written.has(x.ref))
            .map((x) => x.e.src)
        : [];
      out.push({ node: n.node, bindings, unbound });
    }
  }
  return out;
}

/** Whether the reports hold a difference, or a missing transition, not listed as known. */
export function bindingsFail(reports: readonly NodeReport[]): boolean {
  return reports.some((r) =>
    r.bindings.some(
      (b) =>
        !b.known &&
        ((b.problem !== null && !b.problem.startsWith('no ')) ||
          (b.elements ?? []).some((e) => e.verdict === 'different')),
    ),
  );
}

export function bindingsReport(reports: readonly NodeReport[]): string {
  const lines: string[] = [];
  const counts = new Map<string, number>();
  for (const r of reports) {
    for (const b of r.bindings) {
      for (const e of b.elements ?? []) counts.set(e.verdict, (counts.get(e.verdict) ?? 0) + 1);
    }
  }
  const n = reports.reduce((k, r) => k + r.bindings.length, 0);
  lines.push(
    `${n} bound transition${n === 1 ? '' : 's'} on ${reports.length} node${reports.length === 1 ? '' : 's'}` +
      (counts.size === 0 ? '' : `: ${[...counts].map(([v, c]) => `${c} ${v}`).join(', ')}`),
  );
  for (const r of reports) {
    for (const b of r.bindings) {
      lines.push(
        `  ${b.node}  ${b.transition}${b.known ? `  (known: ${KNOWN_DIFFERENCES.get(`${b.node} ${b.transition}`)!})` : ''}`,
      );
      if (b.problem !== null) lines.push(`    ${b.problem}`);
      for (const e of b.elements ?? []) {
        const what =
          e.write.ref === null
            ? e.detail
            : `${e.write.ref} ${e.write.op} ${e.write.value === null ? 'argument' : String(e.write.value)}`;
        const from =
          e.write.from === 'bool' || e.write.from === 'int' || e.write.from === 'float'
            ? ''
            : ` [${e.write.from}]`;
        const mine = e.effect === null ? '' : `  <- ${e.effect}`;
        const why = e.detail === '' || e.write.ref === null ? '' : `  (${e.detail})`;
        lines.push(`    ${e.verdict.padEnd(21)} ${what}${from}${mine}${why}`);
      }
    }
    for (const u of r.unbound) lines.push(`    unbound               ${u}`);
  }
  return lines.join('\n');
}

// --- suggestions ------------------------------------------------------------------------

/** An observed effect of a node, and the transitions that make the same write. */
export interface EffectCandidates {
  readonly effect: string;
  readonly ref: string;
  readonly candidates: readonly string[];
  /** Candidates with no exported caller, which the game may never run. */
  readonly uncalled: readonly string[];
}

export interface NodeSuggestion {
  readonly node: string;
  readonly game: Game;
  /** The node's own observed, constant effects that no bound transition writes yet. */
  readonly effects: readonly EffectCandidates[];
  /** A small set of transitions that together make every effect that has a candidate. */
  readonly cover: readonly string[];
}

const writeKey = (ref: string, op: string, value: boolean | number): string =>
  `${ref} ${op} ${Number(value)}`;

/** Transitions by the write they make, with caller arguments resolved where possible. */
function writeIndex(
  data: GameData,
  canonical: (ref: string) => string,
): { index: Map<string, string[]>; uncalled: Set<string> } {
  const index = new Map<string, string[]>();
  const uncalled = new Set<string>();
  const prefix = prefixOf(data.game);
  for (const id of data.transitionIds()) {
    if (data.transition(id)?.used !== true) continue;
    const writes = gameWrites(data, id, canonical) ?? [];
    let argument: number | null | undefined;
    const keys = new Set<string>();
    for (const w of writes) {
      if (w.ref === null) continue;
      let value = w.value;
      if (value === null) {
        argument ??= callerArgument(data, id);
        if (argument === null) continue;
        value = w.ref.includes('.bool.') ? argument !== 0 : argument;
      }
      keys.add(writeKey(w.ref, w.op, value));
    }
    const callers = data.usages('transition', id).filter((u) => u.used && u.how === 'executed');
    if (keys.size > 0 && callers.length === 0) uncalled.add(`${prefix}.trans.${id}`);
    for (const k of keys) {
      const list = index.get(k);
      if (list === undefined) index.set(k, [`${prefix}.trans.${id}`]);
      else list.push(`${prefix}.trans.${id}`);
    }
  }
  return { index, uncalled };
}

/** Greedy: the transition making the most uncovered effects, until none is left. */
function cover(effects: readonly EffectCandidates[]): string[] {
  const left = new Set(effects.filter((e) => e.candidates.length > 0).map((e) => e.effect));
  const out: string[] = [];
  while (left.size > 0) {
    const counts = new Map<string, number>();
    for (const e of effects) {
      if (!left.has(e.effect)) continue;
      for (const t of e.candidates) counts.set(t, (counts.get(t) ?? 0) + 1);
    }
    const [best] = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    out.push(best![0]);
    for (const e of effects) if (e.candidates.includes(best![0])) left.delete(e.effect);
  }
  return out;
}

/** For each node with observed effects not yet bound, the transitions that make them. */
export function suggestTransitions(
  content: Content,
  canonical: (ref: string) => string,
  exports: ReadonlyMap<Game, GameData>,
): NodeSuggestion[] {
  const indexes = new Map([...exports].map(([g, d]) => [g, writeIndex(d, canonical)]));
  const refOf = (e: Effect): string => canonical(content.vars.get(e.target)?.ref ?? e.target);
  const out: NodeSuggestion[] = [];
  for (const st of content.storylets.values()) {
    const game = `le${st.game.slice(2)}` as Game;
    const found = indexes.get(game);
    if (found === undefined) continue;
    const { index, uncalled } = found;
    const data = exports.get(game)!;
    for (const n of nodesOf(st)) {
      const written = new Set<string>();
      for (const t of n.transitions) {
        for (const w of gameWrites(data, Number(t.split('.')[2]), canonical) ?? []) {
          if (w.ref !== null) written.add(w.ref);
        }
      }
      const effects: EffectCandidates[] = [];
      for (const e of n.effects) {
        const ref = refOf(e);
        if (ref.startsWith('story.') || written.has(ref)) continue;
        const w = effectWrite(e);
        if (w.value === null) continue;
        const candidates = index.get(writeKey(ref, w.op, w.value)) ?? [];
        effects.push({
          effect: e.src,
          ref,
          candidates,
          uncalled: candidates.filter((t) => uncalled.has(t)),
        });
      }
      if (effects.length > 0) out.push({ node: n.node, game, effects, cover: cover(effects) });
    }
  }
  return out;
}

/** Whether one transition makes every one of the node's effects. */
export const madeByOne = (n: NodeSuggestion): boolean =>
  n.cover.length === 1 && n.effects.every((e) => e.candidates.length > 0);

/** ... no other transition makes any of them, and something calls it. */
export const onlyCandidate = (n: NodeSuggestion): boolean =>
  madeByOne(n) && n.effects.every((e) => e.candidates.length === 1 && e.uncalled.length === 0);

export function suggestionsReport(nodes: readonly NodeSuggestion[], listed: number): string {
  const all = (n: NodeSuggestion): boolean => n.effects.every((e) => e.candidates.length > 0);
  const one = nodes.filter(madeByOne).length;
  const single = nodes.filter(onlyCandidate).length;
  const several = nodes.filter((n) => n.cover.length > 1 && all(n)).length;
  const none = nodes.filter((n) => n.cover.length === 0).length;
  const partly = nodes.length - one - several - none;
  const lines = [
    `${nodes.length} nodes with observed effects not yet bound:`,
    `  ${one} made by one transition (${single} with no other candidate, and called)`,
    `  ${several} made by several, ${partly} partly, ${none} by none`,
  ];
  for (const n of nodes.slice(0, listed)) {
    lines.push(`  ${n.node}${n.cover.length === 0 ? '' : `  cover: ${n.cover.join(' ')}`}`);
    for (const e of n.effects) {
      const mark = (t: string): string => (e.uncalled.includes(t) ? `${t} (uncalled)` : t);
      const shown = e.candidates.slice(0, 6).map(mark).join(' ');
      const more = e.candidates.length > 6 ? ` and ${e.candidates.length - 6} more` : '';
      lines.push(`    ${e.effect}  <- ${e.candidates.length === 0 ? 'none' : shown + more}`);
    }
  }
  if (nodes.length > listed) lines.push(`  ... and ${nodes.length - listed} more nodes`);
  return lines.join('\n');
}

// --- lifting ----------------------------------------------------------------------------

export interface Lifted {
  readonly node: string;
  readonly source: string;
  readonly transitions: readonly string[];
  /** The node's own effects, with each one the transition writes in the game's form. */
  readonly effects: readonly string[];
  /** Refs the lifted effects write that no content var binds (need `vars:` entries). */
  readonly needVars: readonly string[];
  /** Writes left out, and why. */
  readonly skipped: readonly string[];
}

function formatWrite(name: string, op: '=' | '+=', value: boolean | number): string {
  if (op === '+=' && typeof value === 'number' && value < 0) return `${name} -= ${-value}`;
  return `${name} ${op} ${String(value)}`;
}

/**
 * The YAML for binding a node to a transition. The node's effects that the transition
 * writes are replaced by the game's write, never duplicated; with `all`, the transition's
 * other writes are appended too.
 */
export function liftTransition(
  content: Content,
  canonical: (ref: string) => string,
  data: GameData,
  nodeId: string,
  transition: string,
  all: boolean,
): Lifted {
  const sid = nodeId.split('/')[0]!;
  const st = content.storylets.get(sid);
  if (st === undefined) throw new Error(`no storylet ${sid}`);
  const n = nodesOf(st).find((x) => x.node === nodeId);
  if (n === undefined) {
    throw new Error(`${sid} has no choice or outcome ${nodeId.slice(sid.length + 1)}`);
  }
  if (`le${st.game.slice(2)}` !== data.game) {
    throw new Error(`${transition} isn't a ${st.game} transition`);
  }
  const id = Number(transition.split('.')[2]);
  const writes = gameWrites(data, id, canonical);
  if (writes === null) throw new Error(`${data.game} has no transition ${id}`);

  const nameOf = new Map<string, string>();
  for (const [name, v] of content.vars) {
    if (v.ref !== null && !nameOf.has(canonical(v.ref))) nameOf.set(canonical(v.ref), name);
  }
  const argument = callerArgument(data, id);
  const skipped: string[] = [];
  // The game's last write to each ref is the one that stands.
  const last = new Map<string, { op: '=' | '+='; value: boolean | number }>();
  for (const w of writes) {
    if (w.ref === null) {
      skipped.push(`${w.from} element: not modelled`);
      continue;
    }
    let value = w.value;
    if (value === null) {
      if (argument === null) {
        skipped.push(`${w.ref}: written from the caller's argument, which isn't known`);
        continue;
      }
      value = w.ref.includes('.bool.') ? argument !== 0 : argument;
    }
    last.set(w.ref, { op: w.op, value });
  }
  const refOf = (e: Effect): string => canonical(content.vars.get(e.target)?.ref ?? e.target);
  const effects: string[] = [];
  const used = new Set<string>();
  for (const e of n.effects) {
    const ref = refOf(e);
    const w = last.get(ref);
    if (w === undefined) {
      effects.push(e.src);
      continue;
    }
    if (!used.has(ref)) effects.push(formatWrite(e.target, w.op, w.value));
    used.add(ref);
  }
  const needVars: string[] = [];
  for (const [ref, w] of last) {
    if (used.has(ref)) continue;
    if (!all) {
      skipped.push(`${formatWrite(ref, w.op, w.value)}: not modelled by the node (--all adds it)`);
      continue;
    }
    const name = nameOf.get(ref);
    if (name === undefined) needVars.push(ref);
    effects.push(formatWrite(name ?? ref, w.op, w.value));
  }
  const transitions = n.transitions.includes(transition)
    ? n.transitions
    : [...n.transitions, transition];
  return { node: nodeId, source: st.source, transitions, effects, needVars, skipped };
}

export function liftedYaml(l: Lifted): string {
  const quote = (s: string): string => `'${s.replaceAll("'", "''")}'`;
  const lines = [
    `# ${l.node} (${l.source})`,
    `transitions: [${l.transitions.join(', ')}]`,
    `effects: [${l.effects.map(quote).join(', ')}]`,
  ];
  for (const r of l.needVars) lines.push(`# needs a var for ${r} (meplot bind NAME=${r})`);
  for (const s of l.skipped) lines.push(`# left out: ${s}`);
  return lines.join('\n');
}
