/**
 * Step 6b's report: for a storylet, choice or outcome bound to transitions, every check the
 * game makes before those transitions run (src/meplot/gates.ts), and how far the content
 * has it (docs/plans/2026-11-20-gating.md).
 *
 * Each check is one of:
 * - `lifted`: a content condition with that ref exists. A gating change is compiled by
 *   changing it (step 5's route). The row says whether this node's own `requires` or
 *   `when` names it.
 * - `not lifted`: the plot database's path and code, and the `meplot bind` command that
 *   lifts it.
 * - `scene state`: a conditional whose code reads the scene or the player's skills
 *   (`Speaker.InParty`, `Player.CharmCheck`), or no plot variable at all. The content's
 *   expressions can't say that, so it isn't offered for lifting.
 * - `bool`: a direct bool check, bound to a content var or not. Not compilable: changing
 *   it means editing the conversation or Kismet package.
 * - `entry order`: an earlier conversation entry's check that must fail. Not compilable.
 * - `branch`: a Kismet condition on something other than plot state. Not compilable.
 *
 * Term-by-term matching against `requires` isn't attempted: `requires` summarises gates
 * from several levels and paths.
 */
import type { Catalog } from '../../meplot/catalog.ts';
import { capped, meaning, showCheck, showStop } from '../../meplot/gates.ts';
import type { Check, GateFinder } from '../../meplot/gates.ts';
import { names } from '../expr.ts';
import type { Content } from '../model.ts';

export type GateStatus =
  'lifted' | 'not lifted' | 'scene state' | 'bool' | 'entry order' | 'compare' | 'branch';

export interface GateRow {
  /** The game prefix of the transition whose gate this is (`me3`). */
  readonly game: string;
  readonly check: Check;
  readonly status: GateStatus;
  /** On every path of every caller, or only some. */
  readonly everywhere: boolean;
  /** The content condition (lifted) or var (bound bool). */
  readonly name: string | null;
  /** For a lifted condition: whether this node's requires or when names it. */
  readonly usedHere: boolean;
  /** For a conditional not lifted: the plot database's path and code. */
  readonly path: string | null;
  readonly code: string | null;
}

export interface NodeGates {
  readonly node: string;
  readonly transitions: readonly string[];
  readonly callers: number;
  readonly capped: boolean;
  readonly rows: readonly GateRow[];
  /** Where paths stop, each kind once. */
  readonly stops: readonly string[];
}

interface BoundNode {
  readonly transitions: readonly string[];
  readonly expr: Parameters<typeof names>[0];
}

/** Whether conditional code reads the scene (`Speaker.`, `Player.`) or no plot variable. */
function readsScene(code: string): boolean {
  return /(^|[^\w.])[A-Z]\w*\./.test(code) || !/\bme[123]\./.test(code);
}

/** A storylet, choice (`storylet.choice`) or outcome by id, or null. */
export function findNode(content: Content, id: string): BoundNode | null {
  const s = content.storylets.get(id);
  if (s !== undefined) return { transitions: s.transitions, expr: s.requires };
  const at = id.lastIndexOf('.');
  const parent = content.storylets.get(id.slice(0, at));
  const leaf = id.slice(at + 1);
  const c = parent?.choices.find((x) => x.id === leaf);
  if (c !== undefined) return { transitions: c.transitions, expr: c.requires };
  const o = parent?.outcomes.find((x) => x.id === leaf);
  return o === undefined ? null : { transitions: o.transitions, expr: o.when };
}

/** Every storylet, choice and outcome id bound to transitions, in content order. */
export function boundNodes(content: Content): string[] {
  return [...content.storylets.values()].flatMap((s) => [
    ...(s.transitions.length > 0 ? [s.id] : []),
    ...[...s.choices, ...s.outcomes]
      .filter((x) => x.transitions.length > 0)
      .map((x) => `${s.id}.${x.id}`),
  ]);
}

/** One line per bound node: its checks counted by status, and its lifting command. */
export function gatingSummary(all: readonly NodeGates[]): string {
  const lines = [`gates of ${all.length} bound nodes (meplot gates <id> for one in full):`];
  for (const g of all) {
    const by = new Map<GateStatus, number>();
    for (const r of g.rows) by.set(r.status, (by.get(r.status) ?? 0) + 1);
    const counts = [...by].map(([k, n]) => `${n} ${k}`).join(', ') || 'no checks found';
    lines.push(`  ${g.node}: ${counts}${g.capped ? ' (some paths cut)' : ''}`);
    const lift = liftingCommand(g);
    if (lift !== null) lines.push(`    ${lift}`);
  }
  return lines.join('\n');
}

/** The gate rows of one bound node. `finderFor` gives the finder of a ref's game. */
export function nodeGates(
  content: Content,
  cat: Catalog,
  finderFor: (prefix: string) => GateFinder,
  id: string,
): NodeGates | null {
  const node = findNode(content, id);
  if (node === null) return null;
  const used = new Set(names(node.expr));
  const condByRef = new Map(
    [...content.conditions.values()].filter((c) => c.ref !== null).map((c) => [c.ref!, c.name]),
  );
  const counts = new Map<string, { game: string; check: Check; n: number }>();
  const stops = new Set<string>();
  let paths = 0;
  let callers = 0;
  let cut = false;
  for (const t of node.transitions) {
    const [prefix, , n] = t.split('.');
    const gate = finderFor(prefix!).transition(Number(n));
    callers += gate.callers.length;
    for (const c of gate.callers) {
      if (capped(c.paths)) cut = true;
      for (const p of c.paths) {
        // A path with a limit stop had its upstream part cut: its checks are still real,
        // and a check it lacks can only show as "some paths", never wrongly as "every".
        paths++;
        for (const s of p.stops) {
          if (s.k === 'limit') cut = true;
          else stops.add(showStop(s).replace(/ \(.*$/, ''));
        }
        for (const x of new Map(p.checks.map((c) => [meaning(c), c])).values()) {
          const k = `${prefix!}|${meaning(x)}`;
          const hit = counts.get(k);
          if (hit === undefined) counts.set(k, { game: prefix!, check: x, n: 1 });
          else hit.n++;
        }
      }
    }
  }
  const rows = [...counts.values()].map(({ game: prefix, check, n }): GateRow => {
    const base = {
      game: prefix,
      check,
      everywhere: n === paths,
      usedHere  : false,
      path      : null,
      code      : null,
    };
    if (check.k === 'conditional' || check.k === 'bool') {
      if (check.order === true) return { ...base, status: 'entry order', name: null };
    }
    if (check.k === 'conditional') {
      const ref = `${prefix}.cond.${check.id}`;
      const name = condByRef.get(ref) ?? null;
      if (name !== null) return { ...base, status: 'lifted', name, usedHere: used.has(name) };
      const el = cat.get(ref);
      const code = el === undefined ? null : cat.conditionCode(el);
      return {
        ...base,
        status: code !== null && readsScene(code) ? 'scene state' : 'not lifted',
        name  : null,
        path  : el === undefined ? null : `${el.db}:${el.path}`,
        code,
      };
    }
    if (check.k === 'bool') {
      const ref = cat.canonical(`${prefix}.bool.${check.id}`);
      return { ...base, status: 'bool', name: content.byRef.get(ref)?.name ?? null };
    }
    return { ...base, status: check.k, name: null };
  });
  const order: GateStatus[] = [
    'lifted',
    'not lifted',
    'bool',
    'compare',
    'scene state',
    'entry order',
    'branch',
  ];
  rows.sort(
    (a, b) =>
      order.indexOf(a.status) - order.indexOf(b.status) ||
      Number(b.everywhere) - Number(a.everywhere) ||
      showCheck(a.check).localeCompare(showCheck(b.check)),
  );
  return {
    node       : id,
    transitions: node.transitions,
    callers,
    capped: cut,
    rows,
    stops: [...stops].sort(),
  };
}

/** The report of one node's gate rows. */
export function nodeGatesReport(g: NodeGates): string {
  const lines = [
    `${g.node}: ${g.transitions.join(', ') || 'no transitions'}; ${g.callers} caller${g.callers === 1 ? '' : 's'}${g.capped ? ' (some paths cut)' : ''}`,
  ];
  if (g.rows.length === 0) lines.push('  no checks found');
  for (const r of g.rows) {
    const where = r.everywhere ? 'every path' : 'some paths';
    const what = showCheck(r.check);
    let detail: string;
    switch (r.status) {
      case 'lifted':
        detail = `lifted as ${r.name}${r.usedHere ? ', in this node' : ''}`;
        break;
      case 'not lifted':
        detail = `not lifted: ${r.path ?? '?'} := ${r.code ?? '?'}`;
        break;
      case 'scene state':
        detail = `reads the scene: ${r.code ?? '?'}`;
        break;
      case 'bool':
        detail = `bool check${r.name === null ? '' : ` of ${r.name}`}, not compilable`;
        break;
      case 'entry order':
        detail = 'an earlier entry that must fail, not compilable';
        break;
      case 'compare':
        detail = 'a Kismet compare on plot state, not compilable';
        break;
      default:
        detail = 'not a plot check, not compilable';
    }
    lines.push(`  ${where.padEnd(10)}  ${what.padEnd(28)}  ${detail}`);
  }
  if (g.stops.length > 0) lines.push(`  stops: ${g.stops.join('; ')}`);
  const lift = liftingCommand(g);
  if (lift !== null) lines.push(`  to lift the conditionals on every path: ${lift}`);
  return lines.join('\n');
}

/**
 * The `meplot bind` command that prints `conditions:` entries for a node's conditionals
 * that are on every path and not lifted, or null when there are none. Names are drawn
 * from the plot database path's last segment; rename them to fit the content.
 */
export function liftingCommand(g: NodeGates): string | null {
  const pairs = g.rows.flatMap((r) => {
    if (r.status !== 'not lifted' || !r.everywhere || r.check.k !== 'conditional') return [];
    const leaf = (r.path ?? `cond_${r.check.id}`).split('.').pop()!;
    const name = `${r.game}.${leaf.replace(/[^A-Za-z0-9]+/g, '_').toLowerCase()}`;
    return [`${name}=${r.game}.cond.${r.check.id}`];
  });
  return pairs.length === 0 ? null : `pnpm meplot bind ${[...new Set(pairs)].join(' ')}`;
}
