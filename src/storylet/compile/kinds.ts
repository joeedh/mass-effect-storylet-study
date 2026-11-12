/**
 * What each condition and effect in the content corresponds to in the game (parent plan:
 * docs/plans/2026-11-10-in-game-storylets.md, "What maps onto the game"):
 *
 * - lifted: a named condition with `ref: meN.cond.N`, BioWare's conditional verbatim;
 * - observed: an effect on a plot variable the storylet's game holds, which the game writes
 *   somewhere;
 * - authored: `requires`, `when`, `limit`, and named conditions without a ref, which
 *   summarize the game's gating;
 * - simulation-only: effects on `story.*` or on variables the game doesn't hold, and
 *   expressions whose every input is `story.*` or another game's variable.
 *
 * An item is mixed when its kind isn't simulation-only but some inputs are. Inputs from
 * `seen()`/`chose()` are history: real ordering, which the game enforces some other way.
 * Everything is derived from the loaded content; stand-ins that only the prose explains are
 * flagged `checkNotes` instead (see docs/compiling.md).
 */
import { show } from '../expr.ts';
import type { Effect, Node } from '../expr.ts';
import { GAME_INDEX, ownEffects } from '../model.ts';
import type { Content, Storylet } from '../model.ts';
import { analyze, conditionGame, showViolation } from './analyze.ts';
import type { Analysis, Holds } from './analyze.ts';

export type Kind = 'lifted' | 'observed' | 'authored' | 'simulation-only';
export const KINDS: readonly Kind[] = ['lifted', 'observed', 'authored', 'simulation-only'];

export type Position = 'condition' | 'derived' | 'requires' | 'when' | 'limit' | 'effect';

export interface Item {
  /** The storylet the item belongs to; null for named conditions. */
  readonly storylet: string | null;
  /** The storylet, `storylet/choice`, `storylet/outcome`, or the condition's name. */
  readonly where: string;
  readonly position: Position;
  /** The game it would be compiled for. */
  readonly game: string | null;
  /** An effect's source, or the expression in canonical form. */
  readonly text: string;
  readonly kind: Kind;
  /** Not simulation-only itself, but reads simulation-only inputs. */
  readonly mixed: boolean;
  readonly fromTrait: boolean;
  /** A `doc`, `notes` or trait explains it: it may be a stand-in the rules can't see. */
  readonly checkNotes: boolean;
  /** A `requires`/`when` that is exactly one lifted condition. */
  readonly gate: string | null;
  /** For an effect, its right-hand side. */
  readonly analysis: Analysis;
  /** For an effect, its target's ref. */
  readonly target: string | null;
}

function simulated(a: Analysis): number {
  return a.story.size + a.crossGame.size;
}

/** Every input is `story.*` or another game's variable. */
function onlySimulated(a: Analysis): boolean {
  return simulated(a) > 0 && a.plot.size + a.lifted.size + a.history.size === 0;
}

function storyletGame(st: Storylet): string | null {
  return GAME_INDEX.has(st.game) ? st.game : null;
}

/** The lifted condition a `requires` consists of, if that is all it is. */
function gateOf(content: Content, node: Node): string | null {
  const name = node.op === 'name' ? node.name : node.op === 'call' ? node.fn : null;
  if (name === null) return null;
  const cond = content.conditions.get(name);
  return cond !== undefined && cond.ref !== null ? cond.name : null;
}

export function classify(content: Content, holds: Holds): Item[] {
  const items: Item[] = [];

  for (const cond of content.conditions.values()) {
    const game = conditionGame(cond);
    const a = analyze(content, cond.code, {
      game,
      holds,
      expect: cond.numeric ? 'number' : 'bool',
      param : cond.takesArgument,
    });
    const kind: Kind =
      cond.ref !== null ? 'lifted' : onlySimulated(a) ? 'simulation-only' : 'authored';
    items.push({
      storylet: null,
      where   : cond.name,
      position: cond.numeric ? 'derived' : 'condition',
      game,
      text: show(cond.code),
      kind,
      mixed     : kind !== 'simulation-only' && simulated(a) > 0,
      fromTrait : false,
      checkNotes: cond.doc !== '',
      gate      : null,
      analysis  : a,
      target    : null,
    });
  }

  for (const st of content.storylets.values()) {
    const game = storyletGame(st);
    const notes = st.notes !== '';
    const self = { id: st.id, repeatable: st.repeatable };

    const condition = (where: string, position: Position, node: Node): void => {
      if (node.op === 'lit') return;
      const a = analyze(content, node, {
        game,
        holds,
        expect: position === 'limit' ? 'number' : 'bool',
        ...(position === 'requires' && where === st.id ? { self } : {}),
      });
      const kind: Kind = onlySimulated(a) ? 'simulation-only' : 'authored';
      items.push({
        storylet: st.id,
        where,
        position,
        game,
        text: show(node),
        kind,
        mixed     : kind !== 'simulation-only' && simulated(a) > 0,
        fromTrait : false,
        checkNotes: notes,
        gate      : position === 'limit' ? null : gateOf(content, node),
        analysis  : a,
        target    : null,
      });
    };

    const effects = (where: string, effs: readonly Effect[], fromTrait: boolean): void => {
      for (const e of effs) {
        const ref = content.vars.get(e.target)?.ref ?? e.target;
        const a = analyze(content, e.expr, { game, holds });
        const held = !ref.startsWith('story.') && (game === null || holds(ref, game));
        const kind: Kind = held ? 'observed' : 'simulation-only';
        items.push({
          storylet: st.id,
          where,
          position: 'effect',
          game,
          text: e.src,
          kind,
          mixed: held && simulated(a) > 0,
          fromTrait,
          checkNotes: notes || fromTrait,
          gate      : null,
          analysis  : a,
          target    : ref,
        });
      }
    };

    condition(st.id, 'requires', st.requires);
    const own = ownEffects(st);
    effects(st.id, own, false);
    effects(st.id, st.effects.slice(own.length), true);
    for (const c of st.choices) {
      condition(`${st.id}/${c.id}`, 'requires', c.requires);
      effects(`${st.id}/${c.id}`, c.effects, false);
    }
    if (st.limit !== null) condition(st.id, 'limit', st.limit);
    for (const o of st.outcomes) {
      condition(`${st.id}/${o.id}`, 'when', o.when);
      effects(`${st.id}/${o.id}`, o.effects, false);
    }
  }
  return items;
}

// --- the report -----------------------------------------------------------------------------

export function kindLabel(item: Item): string {
  return item.mixed ? `${item.kind} + simulation-only` : item.kind;
}

/** Whether the subset question applies: conditions, not effects. */
function isCondition(item: Item): boolean {
  return item.position !== 'effect';
}

function inputs(item: Item): string {
  const a = item.analysis;
  const parts: string[] = [];
  const list = (label: string, xs: ReadonlySet<string>): void => {
    if (xs.size) parts.push(`${label}: ${[...xs].sort().join(', ')}`);
  };
  list('story', a.story);
  list('cross-game', a.crossGame);
  list('history', a.history);
  if (item.gate === null) list('lifted', a.lifted);
  return parts.join('; ');
}

function subsetNote(item: Item): string {
  if (!isCondition(item)) return '';
  const v = item.analysis.violations;
  if (!v.length) return 'compilable';
  const others = new Set(v.map((x) => x.reason)).size - 1;
  return `not compilable: ${showViolation(v[0]!)}${others > 0 ? ` (+${others} other reasons)` : ''}`;
}

function line(item: Item, width: number): string {
  const what = item.gate !== null ? `lifted gate ${item.gate}` : item.text;
  const short = what.length > width ? `${what.slice(0, width - 3)}...` : what;
  const loc =
    item.storylet === null || item.where === item.storylet
      ? ''
      : ` [${item.where.slice(item.storylet.length + 1)}]`;
  const extra = [inputs(item), subsetNote(item)].filter((s) => s !== '').join('; ');
  return `  ${item.position.padEnd(9)} ${kindLabel(item).padEnd(27)} ${short}${loc}${extra ? `\n${' '.repeat(40)}${extra}` : ''}`;
}

/** Counts by kind (mixed counted separately) and game. */
export function counts(items: readonly Item[]): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>();
  for (const it of items) {
    const row = `${kindLabel(it)} ${isCondition(it) ? 'conditions' : 'effects'}`;
    let m = out.get(row);
    if (m === undefined) out.set(row, (m = new Map<string, number>()));
    const col = it.game ?? 'none';
    m.set(col, (m.get(col) ?? 0) + 1);
  }
  return out;
}

export interface ReportOptions {
  readonly verbose: boolean;
  /** How the report decided which game holds a variable. */
  readonly holdsSource: string;
}

export function kindsText(content: Content, items: readonly Item[], o: ReportOptions): string {
  const out: string[] = [];
  const cols = ['me1', 'me2', 'me3', 'none'];
  out.push(`Kinds of conditions and effects (held variables: ${o.holdsSource})`, '');
  out.push(`${''.padEnd(44)}${cols.map((c) => c.padStart(6)).join('')}${'total'.padStart(7)}`);
  const table = counts(items);
  const rows = [...table.keys()].sort((a, b) => {
    const ka = KINDS.findIndex((k) => a.startsWith(k));
    const kb = KINDS.findIndex((k) => b.startsWith(k));
    return ka - kb || a.localeCompare(b);
  });
  for (const row of rows) {
    const m = table.get(row)!;
    const total = [...m.values()].reduce((s, n) => s + n, 0);
    out.push(
      `${row.padEnd(44)}${cols.map((c) => String(m.get(c) ?? '').padStart(6)).join('')}${String(total).padStart(7)}`,
    );
  }

  out.push('', '== named conditions and derived values ==');
  for (const it of items) {
    if (it.storylet !== null) continue;
    out.push(`${it.where}${it.checkNotes ? '  (check doc)' : ''}`, line(it, 70));
  }

  const byStorylet = new Map<string, Item[]>();
  for (const it of items) {
    if (it.storylet === null) continue;
    const list = byStorylet.get(it.storylet);
    if (list === undefined) byStorylet.set(it.storylet, [it]);
    else list.push(it);
  }
  for (const st of content.storylets.values()) {
    const list = byStorylet.get(st.id) ?? [];
    out.push(
      '',
      `${st.id}  (${st.game || 'campaign'}, ${st.source})${st.notes ? '  check notes' : ''}`,
    );
    for (const it of list) if (!it.fromTrait || o.verbose) out.push(line(it, 70));
    const fromTraits = list.filter((it) => it.fromTrait);
    if (fromTraits.length && !o.verbose) {
      const n = new Map<string, number>();
      for (const it of fromTraits) n.set(kindLabel(it), (n.get(kindLabel(it)) ?? 0) + 1);
      const summary = [...n].map(([k, v]) => `${v} ${k}`).join(', ');
      out.push(
        `  traits    ${st.traits.join(', ')}: ${fromTraits.length} effects (${summary}); check the trait docs`,
      );
    }
  }
  return out.join('\n') + '\n';
}

/** The report as JSON: plain objects, sets as sorted arrays. */
export function kindsJson(items: readonly Item[]): unknown[] {
  const arr = (s: ReadonlySet<string>): string[] => [...s].sort();
  return items.map((it) => ({
    ...it,
    analysis: {
      plot      : arr(it.analysis.plot),
      crossGame : arr(it.analysis.crossGame),
      story     : arr(it.analysis.story),
      history   : arr(it.analysis.history),
      lifted    : arr(it.analysis.lifted),
      type      : it.analysis.type,
      violations: it.analysis.violations.map(showViolation),
    },
  }));
}
