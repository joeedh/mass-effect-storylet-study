/**
 * `storylet experiment`: a change set's condition changes, compared run by run with the
 * unchanged content (docs/compiling.md, "Experiments").
 *
 * Run i of both contents uses its own `PyRandom(seed + i)`, so a pair of runs stays
 * identical until the change first matters. Differences are counted from discordant pairs.
 *
 * `outcomes` samples coverage-guided: each option's weight falls with how often it has been
 * taken, so its weights adapt across runs, and would adapt to the change. Here the weights
 * are frozen instead. A warm-up of guided runs on the unchanged content counts each option,
 * and both contents then use those counts' weights unchanged, so they are sampled alike. A
 * uniform policy is the alternative; it seldom reaches outcomes that need many choices to
 * line up, such as peace on Rannoch.
 *
 * An overlay's new storylets, and new scenes still in the base content (`conversations:`,
 * `emails:`), run in both contents, so every run is offered the same options and pairs stay
 * together. The base drops their writes to the game (`overlayBaseline`, `withoutGameWrites`):
 * what is measured is what those writes change. Options only the changed content has take
 * their warm-up counts from the changed content (`newOptions`, `withNewOptions`).
 */
import { Engine, coverage } from './engine.ts';
import type { Option, Policy, State } from './engine.ts';
import { parse } from './expr.ts';
import type { Effect } from './expr.ts';
import type { Content, Storylet } from './model.ts';
import { makeCondition } from './model.ts';
import { isModRef } from './modids.ts';
import * as py from './pycompat.ts';
import type { Value } from './pycompat.ts';
import { PyRandom } from './pyrandom.ts';

export interface ConditionChange {
  readonly name: string;
  /** New code in the content's expression language; null leaves the condition as it is. */
  readonly code: string | null;
}

/** A copy of the content with the changed conditions' code replaced. */
export function withConditions(content: Content, changes: readonly ConditionChange[]): Content {
  const out = content.filtered(() => true);
  for (const c of changes) {
    if (c.code === null) continue;
    const decl = out.conditions.get(c.name);
    if (decl === undefined) throw new Error(`unknown condition ${c.name}`);
    out.conditions.set(c.name, makeCondition({ ...decl, code: parse(c.code) }));
  }
  return out;
}

/**
 * A copy of the content in which the storylets `ids` keep only their writes to mod-owned
 * variables, in their effects, choices and outcomes. Returns the copy and the effects
 * dropped, as `storylet: effect` lines.
 */
export function withoutGameWrites(
  content: Content,
  ids: readonly string[],
): { content: Content; dropped: string[] } {
  return keepingWrites(content, ids, (ref) => isModRef(content, ref));
}

/**
 * A copy of the content in which the storylets `ids` keep only the writes to variables
 * whose ref `keep` accepts. Returns the copy and the effects dropped.
 */
function keepingWrites(
  content: Content,
  ids: readonly string[],
  keepRef: (ref: string) => boolean,
): { content: Content; dropped: string[] } {
  const out = content.filtered(() => true);
  const dropped: string[] = [];
  for (const id of ids) {
    const st = out.storylets.get(id);
    if (st === undefined) throw new Error(`unknown storylet ${id}`);
    const keep = (where: string, effects: readonly Effect[]): Effect[] =>
      effects.filter((e) => {
        const ref = content.vars.get(e.target)?.ref;
        const kept = ref !== undefined && keepRef(ref);
        if (!kept) dropped.push(`${where}: ${e.src}`);
        return kept;
      });
    const own = st.effects.length - st.traitEffects;
    const effects = keep(id, st.effects.slice(0, own));
    const traits = keep(id, st.effects.slice(own));
    const copy: Storylet = {
      ...st,
      effects     : [...effects, ...traits],
      traitEffects: traits.length,
      choices     : st.choices.map((c) => ({ ...c, effects: keep(`${id}/${c.id}`, c.effects) })),
      outcomes: st.outcomes.map((o, i) => ({
        ...o,
        effects: keep(`${id} outcome ${i + 1}`, o.effects),
      })),
    };
    out.storylets.set(id, copy);
  }
  return { content: out, dropped };
}

/**
 * The experiment's baseline for an overlay (`docs/plans/2026-11-25-overlays.md`): the base
 * content plus the overlay's new declarations and storylets, so that both sides are offered
 * the same new options. The new storylets keep only their writes to variables the overlay
 * declares that are mod-owned or `story.*`, so a chain of them runs alike on both sides;
 * their other writes are dropped. Edited and removed storylets are as the base has them.
 */
export function overlayBaseline(
  base: Content,
  merged: Content,
): { content: Content; added: string[]; dropped: string[] } {
  const out = base.filtered(() => true);
  const declared = new Set<string>();
  for (const [name, v] of merged.vars) {
    if (base.vars.has(name)) continue;
    out.vars.set(name, v);
    if (!out.byRef.has(v.ref)) out.byRef.set(v.ref, v);
    declared.add(v.ref);
  }
  for (const [name, c] of merged.conditions) {
    if (!base.conditions.has(name)) out.conditions.set(name, c);
  }
  const added: string[] = [];
  for (const [id, st] of merged.storylets) {
    if (base.storylets.has(id)) continue;
    out.storylets.set(id, st);
    added.push(id);
  }
  const { content, dropped } = keepingWrites(
    out,
    added,
    (ref) => declared.has(ref) && (ref.startsWith('story.') || isModRef(out, ref)),
  );
  return { content, added, dropped };
}

/**
 * The options the changed content offers that the baseline's storylets don't have: a
 * choice an overlay adds, or a storylet only the changed side has. Keyed as `Counts`.
 */
export function newOptions(baseline: Content, changed: Content): Set<string> {
  const out = new Set<string>();
  for (const [id, st] of changed.storylets) {
    const b = baseline.storylets.get(id);
    if (b === undefined) {
      if (!st.choices.length) out.add(countKey(id, null));
      for (const c of st.choices) out.add(countKey(id, c.id));
      continue;
    }
    const have = new Set(b.choices.map((c) => c.id));
    for (const c of st.choices) if (!have.has(c.id)) out.add(countKey(id, c.id));
  }
  return out;
}

/**
 * The warm-up's counts, completed: `counts` from the baseline, and, for each option only
 * the changed side has, its count from a warm-up on the changed side (`changedCounts`).
 */
export function withNewOptions(
  counts: Counts,
  changedCounts: Counts,
  fresh: ReadonlySet<string>,
): Counts {
  const out = new Map(counts);
  for (const k of fresh) out.set(k, changedCounts.get(k) ?? 0);
  return out;
}

/** One run's end state and what fired in it. */
export interface Run {
  readonly final: State;
  readonly fired: ReadonlySet<string>;
  /** `storylet/choice` for each choice taken. */
  readonly chosen: ReadonlySet<string>;
  readonly steps: string;
}

/** How many times each (storylet, choice) was taken, keyed as `coverage()` keys it. */
export type Counts = ReadonlyMap<string, number>;

const countKey = (sid: string, cid: string | null): string => JSON.stringify([sid, cid]);

/** Option counts from `runs` coverage-guided runs of `engine`, for frozen weights. */
export function warmUp(engine: Engine, start: State, runs: number, seed: number): Counts {
  const counts = new Map<string, number>();
  for (const t of coverage(engine, runs, seed, [start]).traces) {
    for (const s of t.steps) {
      const k = countKey(s.storylet, s.choice);
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
  }
  return counts;
}

/** The guided sampler's weights, frozen at `counts`; null counts mean uniform. */
function policyFor(rng: PyRandom, counts: Counts | null): Policy | undefined {
  if (counts === null) return undefined;
  return (_state, opts: readonly Option[]) =>
    rng.weightedChoice(
      opts,
      opts.map(([st, cid]) => 1.0 / (1 + (counts.get(countKey(st.id, cid)) ?? 0)) ** 2),
    );
}

function runOnce(engine: Engine, start: State, seed: number, counts: Counts | null): Run {
  const rng = new PyRandom(seed);
  const t = engine.run(start, rng, undefined, policyFor(rng, counts));
  return {
    final : t.final,
    fired : new Set(t.steps.map((s) => s.storylet)),
    chosen: new Set(
      t.steps.filter((s) => s.choice !== null).map((s) => `${s.storylet}/${s.choice}`),
    ),
    steps : t.steps.map((s) => `${s.storylet}/${s.choice ?? ''}`).join(' '),
  };
}

export interface Pair {
  readonly base: Run;
  readonly changed: Run;
}

/**
 * `runs` paired runs; `start` gives each engine's starting state. `counts` freezes the
 * guided weights (`warmUp`); null samples uniformly.
 */
export function pairedRuns(
  base: Engine,
  changed: Engine,
  start: (engine: Engine) => State,
  runs: number,
  seed: number,
  counts: Counts | null = null,
): Pair[] {
  const [b0, c0] = [start(base), start(changed)];
  const out: Pair[] = [];
  for (let i = 0; i < runs; i++) {
    out.push({
      base   : runOnce(base, b0, seed + i, counts),
      changed: runOnce(changed, c0, seed + i, counts),
    });
  }
  return out;
}

/** A paired comparison of one yes/no property over the runs. */
export interface Paired {
  readonly n: number;
  readonly base: number;
  readonly changed: number;
  /** Pairs where it held in the base run only. */
  readonly lost: number;
  /** Pairs where it held in the changed run only. */
  readonly gained: number;
  /** Changed minus base, as a proportion of the runs, and its interval. */
  readonly diff: number;
  readonly low: number;
  readonly high: number;
}

/** The paired difference in proportions, with a normal-approximation interval at `z`. */
export function paired(pairs: readonly (readonly [boolean, boolean])[], z = 1.96): Paired {
  const n = pairs.length;
  let base = 0;
  let changed = 0;
  let lost = 0;
  let gained = 0;
  for (const [b, c] of pairs) {
    if (b) base++;
    if (c) changed++;
    if (b && !c) lost++;
    if (c && !b) gained++;
  }
  if (n === 0) return { n, base, changed, lost, gained, diff: 0, low: 0, high: 0 };
  const diff = (gained - lost) / n;
  const variance = Math.max(0, (gained + lost) / n - diff * diff) / n;
  const half = z * Math.sqrt(variance);
  // The normal approximation is rough for a few pairs; at least keep it within what's possible.
  const low = Math.max(diff - half, -base / n);
  const high = Math.min(diff + half, (n - base) / n);
  return { n, base, changed, lost, gained, diff, low, high };
}

/**
 * The standard normal quantile (Acklam's rational approximation, relative error under
 * 1.2e-9), for the Bonferroni threshold over many storylets.
 */
export function normalQuantile(p: number): number {
  if (!(p > 0 && p < 1)) throw new RangeError(`quantile of ${p}`);
  const a = [
    -39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716,
    2.506628277459239,
  ];
  const b = [
    -54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972,
    -13.28068155288572,
  ];
  const c = [
    -0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734,
    4.374664141464968, 2.938163982698783,
  ];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const tail = (q: number): number =>
    (((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!) /
    ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1);
  if (p < 0.02425) return tail(Math.sqrt(-2 * Math.log(p)));
  if (p > 1 - 0.02425) return -tail(Math.sqrt(-2 * Math.log(1 - p)));
  const q = p - 0.5;
  const r = q * q;
  return (
    ((((((a[0]! * r + a[1]!) * r + a[2]!) * r + a[3]!) * r + a[4]!) * r + a[5]!) * q) /
    (((((b[0]! * r + b[1]!) * r + b[2]!) * r + b[3]!) * r + b[4]!) * r + 1)
  );
}

/** One expression's values in both contents. */
export interface Table {
  readonly label: string;
  readonly rows: readonly { readonly value: string; readonly stats: Paired }[];
}

/** A storylet or choice whose firing differs. */
export interface NodeDiff {
  readonly id: string;
  readonly stats: Paired;
}

export interface Experiment {
  readonly runs: number;
  /** Pairs whose two runs took different steps. */
  readonly differed: number;
  /** The `--within` expression and how many pairs it kept, or null. */
  readonly within: { readonly expr: string; readonly kept: number } | null;
  readonly tables: readonly Table[];
  /** Nodes whose discordant pairs pass the Bonferroni-adjusted threshold. */
  readonly nodes: readonly NodeDiff[];
  /** How many nodes were tested, and the threshold's z. */
  readonly tested: number;
  readonly zNodes: number;
  /** Nodes that fired in one content's runs and never in the other's. */
  readonly onlyBase: readonly NodeDiff[];
  readonly onlyChanged: readonly NodeDiff[];
}

/** Python's `Counter` key: `true`, `1` and `1.0` count as the same value. */
function key(v: Value): string {
  return typeof v === 'string' ? `s:${v}` : `n:${Number(v)}`;
}

/** Compare the paired runs on each expression and on every storylet and choice. */
export function compare(
  base: Engine,
  changed: Engine,
  allPairs: readonly Pair[],
  exprs: readonly (readonly [string, string])[],
  within: string | null = null,
): Experiment {
  let pairs = allPairs;
  if (within !== null) {
    const node = parse(within);
    pairs = allPairs.filter((p) => py.truthy(base.eval(node, p.base.final)));
  }
  const tables = exprs.map(([label, src]): Table => {
    const node = parse(src);
    const values = pairs.map((p): [Value, Value] => [
      base.eval(node, p.base.final),
      changed.eval(node, p.changed.final),
    ]);
    const shown = new Map<string, Value>();
    for (const v of values.flat()) if (!shown.has(key(v))) shown.set(key(v), v);
    const rows = [...shown].map(([k, v]) => ({
      value: py.str(v),
      stats: paired(values.map(([b, c]) => [key(b) === k, key(c) === k])),
    }));
    rows.sort((x, y) => y.stats.base + y.stats.changed - (x.stats.base + x.stats.changed));
    return { label, rows };
  });

  const ids = new Set<string>();
  for (const p of pairs) {
    for (const r of [p.base, p.changed]) for (const x of [...r.fired, ...r.chosen]) ids.add(x);
  }
  const has = (r: Run, id: string): boolean => (id.includes('/') ? r.chosen : r.fired).has(id);
  const all = [...ids].sort().map((id) => ({
    id,
    stats: paired(pairs.map((p) => [has(p.base, id), has(p.changed, id)])),
  }));
  const tested = all.filter((x) => x.stats.lost + x.stats.gained > 0);
  const zNodes = tested.length === 0 ? 0 : normalQuantile(1 - 0.05 / (2 * tested.length));
  const nodes = tested.filter(
    (x) =>
      Math.abs(x.stats.gained - x.stats.lost) / Math.sqrt(x.stats.gained + x.stats.lost) > zNodes,
  );
  return {
    runs    : pairs.length,
    differed: pairs.filter((p) => p.base.steps !== p.changed.steps).length,
    within  : within === null ? null : { expr: within, kept: pairs.length },
    tables,
    nodes,
    tested: tested.length,
    zNodes,
    onlyBase   : all.filter((x) => x.stats.base > 0 && x.stats.changed === 0),
    onlyChanged: all.filter((x) => x.stats.changed > 0 && x.stats.base === 0),
  };
}

const pct = (x: number, n: number): string => `${py.fixed((100 * x) / Math.max(n, 1), 1)}%`;
const pts = (x: number): string => `${x >= 0 ? '+' : ''}${py.fixed(100 * x, 1)}`;

/** The report `storylet experiment` prints. */
export function experimentReport(e: Experiment, allRuns: number): string {
  const lines: string[] = [];
  lines.push(
    e.within === null
      ? `${e.runs} paired runs; ${e.differed} took different steps`
      : `${e.runs} of ${allRuns} paired runs where ${e.within.expr} held in the baseline; ${e.differed} took different steps`,
  );
  for (const t of e.tables) {
    lines.push('', `${t.label}:`);
    lines.push(
      `  ${'value'.padEnd(14)} ${'base'.padStart(7)} ${'changed'.padStart(8)}  change (95%)            lost/gained`,
    );
    for (const { value, stats: s } of t.rows) {
      const change =
        s.lost + s.gained === 0 ? '0' : `${pts(s.diff)} pts (${pts(s.low)} to ${pts(s.high)})  `;
      lines.push(
        `  ${value.padEnd(14)} ${pct(s.base, s.n).padStart(7)} ${pct(s.changed, s.n).padStart(8)}  ${change.padEnd(24)}${s.lost + s.gained === 0 ? '' : `${s.lost}/${s.gained}`}`,
      );
    }
  }
  lines.push('');
  if (e.tested === 0) lines.push('storylets and choices: none fired differently');
  else {
    lines.push(
      `storylets and choices firing differently, past a Bonferroni threshold over ${e.tested} (z ${py.fixed(e.zNodes, 2)}):`,
    );
    if (e.nodes.length === 0) lines.push('  none');
    for (const n of e.nodes) {
      lines.push(
        `  ${n.id.padEnd(48)} ${pct(n.stats.base, n.stats.n).padStart(7)} -> ${pct(n.stats.changed, n.stats.n).padStart(7)}  lost/gained ${n.stats.lost}/${n.stats.gained}`,
      );
    }
  }
  const only = (what: string, xs: readonly NodeDiff[], count: (s: Paired) => number): void => {
    if (xs.length === 0) return;
    lines.push(`${what} (never fired in the other's ${e.runs} runs):`);
    for (const x of xs) {
      lines.push(`  ${x.id}  ${count(x.stats)} run${count(x.stats) === 1 ? '' : 's'}`);
    }
  };
  only('fired only in the baseline', e.onlyBase, (s) => s.base);
  only('fired only with the change', e.onlyChanged, (s) => s.changed);
  return lines.join('\n');
}
