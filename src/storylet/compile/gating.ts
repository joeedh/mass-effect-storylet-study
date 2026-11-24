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
import type { GameData } from '../../meplot/gamedata.ts';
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
  only?: ReadonlySet<string>,
): NodeGates | null {
  const node = findNode(content, id);
  if (node === null) return null;
  const transitions = node.transitions.filter((t) => only?.has(t) ?? true);
  const used = new Set(names(node.expr));
  const condByRef = new Map(
    [...content.conditions.values()].filter((c) => c.ref !== null).map((c) => [c.ref!, c.name]),
  );
  const counts = new Map<string, { game: string; check: Check; n: number }>();
  const stops = new Set<string>();
  let paths = 0;
  let callers = 0;
  let cut = false;
  for (const t of transitions) {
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
    node: id,
    transitions,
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
  // Opaque branches at different sites read the same; one line each, with a count.
  const shown = new Map<string, number>();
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
    const line = `  ${where.padEnd(10)}  ${what.padEnd(28)}  ${detail}`;
    shown.set(line, (shown.get(line) ?? 0) + 1);
  }
  for (const [line, n] of shown) lines.push(n === 1 ? line : `${line} (${n} sites)`);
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

/** Where a changed conditional takes effect, for `storylet compile` (plan step 7). */
export interface Reach {
  /** Loaded, non-debug places the game checks it. */
  readonly lines: number;
  readonly conversations: number;
  readonly kismet: number;
  readonly packages: readonly string[];
  /** Bound nodes whose gate checks it, or null when the export has no graphs. */
  readonly gates: readonly ReachGate[] | null;
  /** Hops not followed because their setter is general-purpose (see SETTER_CALLERS). */
  readonly general: number;
  /**
   * Bound nodes left out because every transition they bind is general-purpose: a node
   * bound to the game's paragon award would otherwise count as gated by every
   * conversation that awards paragon.
   */
  readonly generalNodes: readonly string[];
}

/**
 * A transition with more callers than this is general-purpose (LE1's 3649 records every
 * dialogue choice, from 147 places; LE3's paragon award runs from 24), so its gate says
 * nothing about one node. It applies to the node's own transitions and to hops.
 */
export const SETTER_CALLERS = 20;

export interface ReachGate {
  readonly node: string;
  /** The check passes when the conditional is true, or when it is false. */
  readonly holds: boolean;
  readonly everywhere: boolean;
  /** An earlier conversation entry's check, which must fail. */
  readonly order: boolean;
  readonly usedHere: boolean;
  /**
   * Null when the node's own gate checks it. Otherwise the one hop through which it does:
   * the node's gate reads a variable that a transition gated on this conditional sets.
   */
  readonly via: string | null;
}

/**
 * Where conditional `id` of the export's game is checked, and the bound nodes whose gate
 * checks it. `finder` is null when the export has no graphs.
 */
export function conditionReach(
  content: Content,
  cat: Catalog,
  data: GameData,
  finder: GateFinder | null,
  id: number,
  setterCallers = SETTER_CALLERS,
): Reach {
  const sites = data
    .usages('conditional', id)
    .filter((u) => u.how === 'checked' && u.used && !/seq_debug/i.test(u.node ?? ''));
  const conv = sites.filter((u) => u.context === 'conversation');
  const prefix = `me${data.game.slice(2)}`;
  let gates: ReachGate[] | null = null;
  const general = new Set<number>();
  const generalNodes: string[] = [];
  if (finder !== null) {
    gates = [];
    const mine = boundNodes(content).filter((n) =>
      findNode(content, n)!.transitions.every((t) => t.startsWith(`${prefix}.`)),
    );
    const isIt = (c: Check): boolean => c.k === 'conditional' && c.id === id;
    for (const n of mine) {
      let direct = false;
      const specific = findNode(content, n)!.transitions.filter(
        (t) => finder.transition(Number(t.split('.')[2])).callers.length <= setterCallers,
      );
      if (specific.length === 0) {
        generalNodes.push(n);
        continue;
      }
      const rows = nodeGates(content, cat, () => finder, n, new Set(specific))!.rows;
      // Hop only from checks on every path: one on some paths can't be said to gate the
      // node, and hopping from all of them costs minutes on the suicide mission.
      const every = new Set(rows.filter((r) => r.everywhere).map((r) => meaning(r.check)));
      for (const r of rows) {
        if (r.check.k !== 'conditional' || !isIt(r.check)) continue;
        direct = true;
        gates.push({
          node      : n,
          holds     : r.check.holds,
          everywhere: r.everywhere,
          order     : r.check.order === true,
          usedHere  : r.usedHere,
          via       : null,
        });
      }
      if (direct) continue;
      const seen = new Set<string>();
      for (const t of specific) {
        const gate = finder.transition(Number(t.split('.')[2]));
        for (const h of finder.hop(gate, 6, (c) => every.has(meaning(c)))) {
          if (h.gate.callers.length > setterCallers) {
            general.add(h.setter);
            continue;
          }
          const paths = h.gate.callers.flatMap((c) => c.paths);
          const hit = paths.flatMap((p) => p.checks).find(isIt);
          if (hit === undefined || hit.k !== 'conditional') continue;
          const via = `${showCheck(h.check)} reads ${h.reads}, set by ${prefix}.trans.${h.setter}`;
          if (seen.has(via)) continue;
          seen.add(via);
          gates.push({
            node      : n,
            holds     : hit.holds,
            everywhere: paths.every((p) => p.checks.some((c) => meaning(c) === meaning(hit))),
            order     : hit.order === true,
            usedHere  : false,
            via,
          });
        }
      }
    }
  }
  return {
    lines        : conv.length,
    // A conversation by its path, without the package: LE1 ships the same one in several.
    conversations: new Set(conv.map((u) => (u.node ?? '').slice((u.node ?? '').indexOf('.') + 1)))
      .size,
    kismet       : sites.filter((u) => u.context === 'kismet').length,
    packages     : [...new Set(sites.map((u) => u.file.split('/').pop()!))].sort(),
    gates,
    general: general.size,
    generalNodes,
  };
}

const plural = (n: number, what: string): string => `${n} ${what}${n === 1 ? '' : 's'}`;

/**
 * A changed conditional's reach, indented under its `changed` line. `repeats` are the
 * game's conditionals that repeat its terms inline; those in `changing` are changed by the
 * same change set.
 */
export function reachReport(
  r: Reach,
  prefix: string,
  repeats: readonly number[],
  changing: ReadonlySet<number>,
): string {
  const parts = [
    ...(r.lines > 0
      ? [`${plural(r.lines, 'conversation line')} (${plural(r.conversations, 'conversation')})`]
      : []),
    ...(r.kismet > 0 ? [plural(r.kismet, 'Kismet node')] : []),
  ];
  const lines = [
    r.lines + r.kismet === 0
      ? '  checked nowhere in the loaded game'
      : `  checked at ${plural(r.lines + r.kismet, 'place')} in ${plural(r.packages.length, 'package')}: ${parts.join(', ')}`,
  ];
  if (r.packages.length > 0) lines.push(`    ${r.packages.join(', ')}`);
  if (r.gates === null) lines.push('  gates of bound nodes: unknown (the export has no graphs)');
  else if (r.gates.length === 0) lines.push('  gates no bound node');
  else {
    lines.push('  gates these bound nodes:');
    for (const g of r.gates) {
      const how = g.order ? 'an earlier entry, must fail' : g.holds ? 'must hold' : 'must fail';
      lines.push(
        `    ${g.node}: ${how}, ${g.everywhere ? 'every path' : 'some paths'}${g.usedHere ? ', named in its requires' : ''}${g.via === null ? '' : `, one hop back (${g.via})`}`,
      );
    }
  }
  if (r.general > 0) {
    lines.push(
      `  not followed: hops through ${plural(r.general, 'general-purpose setter')} (more than ${SETTER_CALLERS} callers each)`,
    );
  }
  if (r.generalNodes.length > 0) {
    lines.push(
      `  not followed: ${plural(r.generalNodes.length, 'bound node')} whose transitions are all general-purpose: ${r.generalNodes.join(', ')}`,
    );
  }
  const show = (ids: readonly number[]): string => ids.map((c) => `${prefix}.cond.${c}`).join(', ');
  const also = repeats.filter((c) => changing.has(c));
  const left = repeats.filter((c) => !changing.has(c));
  if (left.length > 0) {
    lines.push(`  repeated inline in: ${show(left)}, which this mod leaves unchanged`);
  }
  if (also.length > 0) {
    lines.push(`  repeated inline in: ${show(also)}, which this mod changes too`);
  }
  return lines.join('\n');
}
