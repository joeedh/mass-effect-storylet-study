/**
 * Where the game gates a transition: the checks it makes before each caller runs it, found
 * by walking the conversation and Kismet graphs backwards (docs/plans/2026-11-20-gating.md).
 *
 * - Conversations: every path from a start to the line. An entry is the first of its list
 *   whose check passes, so its gate includes the failure of the checked entries listed
 *   before it (an unchecked one before it makes it unreachable from that list). A reply is
 *   offered when its own check passes.
 * - Kismet: backwards through output links, into a parent sequence through its inputs (and
 *   the sequence references that use it), out of a child sequence through its finish ops,
 *   up to an event. `PMCheckConditional` and `PMCheckState` add their check, with the
 *   polarity of the output taken. Conditions and switches on StoryManager variables add a
 *   compare, which isn't compilable; other conditions and switches add an opaque branch.
 *   Every other op passes through.
 * - Into a conversation: from the Kismet ops that start it. The transitions run on that
 *   path set variables, and a start entry's check that reads only those variables is
 *   decided (LE1's `Dialog.SelectLine`, 3649, sets int 36, which 1060 compares).
 * - After a conversation's line: a `BioSeqEvt_ConvNode` continues into the line's gate.
 * - Other events stop the walk and are named: remote events, level loads, triggers, use.
 *   Only loaded copies count, and `SEQ_DEBUG` sequences are skipped.
 *
 * - A Kismet compare reads its variables through external links (to the parent sequence's
 *   link of that name) and named variables (the package's variables of that name). A bool
 *   compare on one plot bool is that bool's check; a compare on other plot variables is a
 *   `compare`; one on nothing plot-related is an opaque `branch`.
 *
 * Paths are tidied at every object (`tidy`): repeated checks merged, contradictory paths
 * dropped, a path whose checks include another's dropped, and at most MAX_PATHS kept, the
 * rest standing as one path with a `limit` stop and the checks they share.
 *
 * A cycle is cut where it closes. A walk cut short that way is memoized only once the
 * walk it closed on is done; until then it is reused inside that walk only, so a node's
 * paths don't depend on which node was asked about first, but inside one walk a route
 * through a cycle can still be missed.
 */
import { parseGameText } from '../storylet/compile/lifted.ts';
import { usesArgument } from '../storylet/compile/tree.ts';
import type { IdMap, PlotType, Tree } from '../storylet/compile/tree.ts';
import type { GameData } from './gamedata.ts';
import { graphsOf } from './graphs.ts';
import type { Conversation, ConvLine, Graphs, KismetObject, KismetPackage, Ref } from './graphs.ts';

export interface Site {
  readonly file: string;
  readonly node: string;
  readonly line?: 'entry' | 'reply';
  readonly index?: number;
}

/** One check on a path, with the result the path needs. */
export type Check =
  | {
      readonly k: 'conditional';
      readonly id: number;
      readonly argument: number | null;
      readonly holds: boolean;
      readonly site: Site;
      /** Set when the check comes from an entry's place in its list (an earlier entry's failure). */
      readonly order?: true;
    }
  | {
      readonly k: 'bool';
      readonly id: number;
      readonly holds: boolean;
      readonly site: Site;
      readonly order?: true;
    }
  | {
      /** A Kismet condition or switch on plot variables: not a conditional, not compilable. */
      readonly k: 'compare';
      readonly class: string;
      readonly vars: readonly string[];
      readonly output: string;
      readonly site: Site;
    }
  | {
      /** A Kismet condition or switch the finder can't read. */
      readonly k: 'branch';
      readonly class: string;
      readonly output: string;
      readonly site: Site;
    };

/** Where a path stops without reaching more checks. */
export interface Stop {
  readonly k: 'event' | 'remote event' | 'no start' | 'limit';
  readonly what: string;
  readonly site?: Site;
}

/** A transition a Kismet path runs, for deciding start checks. */
interface Run {
  readonly id: number;
  readonly argument: number | null;
}

export interface Path {
  readonly checks: readonly Check[];
  readonly stops: readonly Stop[];
  readonly runs: readonly Run[];
}

export interface CallerGate {
  readonly site: Site;
  readonly context: 'kismet' | 'conversation';
  readonly paths: readonly Path[];
  /** Checks on every path. */
  readonly necessary: readonly Check[];
}

export interface TransitionGate {
  readonly id: number;
  readonly callers: readonly CallerGate[];
  /** Callers in loaded copies that the graphs don't hold. */
  readonly missing: readonly Site[];
}

/** A variable a gate's check reads, a transition that sets it, and that transition's gate. */
export interface Hop {
  readonly check: Check;
  readonly reads: string;
  readonly setter: number;
  readonly gate: TransitionGate;
  /** Setters of the same variable not listed. */
  readonly more: number;
}

const FINDERS = new WeakMap<GameData, GateFinder>();

/** One finder per export, so its memo is shared between callers. */
export function gateFinderOf(data: GameData): GateFinder {
  let f = FINDERS.get(data);
  if (f === undefined) {
    f = new GateFinder(data);
    FINDERS.set(data, f);
  }
  return f;
}

/** Paths kept per object; beyond this, a path ending in a `limit` stop says so. */
const MAX_PATHS = 48;

const DEBUG = /seq_debug/i;

export function checkKey(c: Check): string {
  const at = `${c.site.file}|${c.site.node}|${c.site.line ?? ''}|${c.site.index ?? ''}`;
  switch (c.k) {
    case 'conditional':
      return `cond ${c.id}(${c.argument ?? ''})=${c.holds} @${at}`;
    case 'bool':
      return `bool ${c.id}=${c.holds} @${at}`;
    case 'compare':
    case 'branch':
      return `${c.k} ${c.class}.${c.output} @${at}`;
  }
}

function merge(a: Path, b: Path): Path {
  return {
    checks: [...a.checks, ...b.checks],
    stops : [...a.stops, ...b.stops],
    runs  : [...a.runs, ...b.runs],
  };
}

const EMPTY: Path = { checks: [], stops: [], runs: [] };

/** What a check tests, wherever it sits: two checks with one meaning are one condition. */
export function meaning(c: Check): string {
  switch (c.k) {
    case 'conditional':
      return `cond ${c.id}(${c.argument ?? ''})=${c.holds}`;
    case 'bool':
      return `bool ${c.id}=${c.holds}`;
    case 'compare':
      return `compare ${c.class}(${c.vars.join(',')})=${c.output}`;
    case 'branch':
      return `branch ${c.class}=${c.output}@${c.site.file}|${c.site.node}`;
  }
}

/** The opposite of a conditional or bool check's meaning, for spotting contradictions. */
function opposite(c: Check): string | null {
  if (c.k === 'conditional') return `cond ${c.id}(${c.argument ?? ''})=${!c.holds}`;
  if (c.k === 'bool') return `bool ${c.id}=${!c.holds}`;
  return null;
}

/**
 * Tidy a set of paths: one copy of each check per path, contradictory paths dropped,
 * paths with the same checks and runs merged, a path whose checks include another's
 * dropped (it adds nothing to the OR), and at most MAX_PATHS kept. The last one kept then
 * stands for the rest, with the checks they all share. A path dropped or merged gives its
 * stops to the path that stays, so every start is still listed.
 */
export function tidy(paths: readonly Path[]): Path[] {
  const seen = new Map<string, number>();
  const tidy: { path: Path; keys: Set<string>; runs: string }[] = [];
  for (const p of paths) {
    const keys = new Set<string>();
    const checks: Check[] = [];
    let impossible = false;
    for (const c of p.checks) {
      const k = meaning(c);
      if (keys.has(k)) continue;
      const o = opposite(c);
      if (o !== null && keys.has(o)) impossible = true;
      keys.add(k);
      checks.push(c);
    }
    if (impossible) continue;
    const runs = p.runs.map((r) => `${r.id}(${r.argument ?? ''})`).join(',');
    const key = `${[...keys].sort().join('&')}|${runs}`;
    const at = seen.get(key);
    if (at !== undefined) {
      // A repeat reached from somewhere else: keep where it starts, or that route is lost.
      const t = tidy[at]!;
      tidy[at] = { ...t, path: { ...t.path, stops: mergeStops(t.path.stops, p.stops) } };
      continue;
    }
    seen.set(key, tidy.length);
    tidy.push({ path: { ...p, checks }, keys, runs });
  }
  tidy.sort((a, b) => a.keys.size - b.keys.size);
  const kept: typeof tidy = [];
  for (const t of tidy) {
    const by = kept.findIndex(
      (k) =>
        k.runs === t.runs && k.keys.size <= t.keys.size && [...k.keys].every((x) => t.keys.has(x)),
    );
    if (by < 0) {
      kept.push(t);
      continue;
    }
    // It adds nothing to the OR, but where it starts is still a start.
    const k = kept[by]!;
    kept[by] = { ...k, path: { ...k.path, stops: mergeStops(k.path.stops, t.path.stops) } };
  }
  const out = kept.map((t) => t.path);
  if (out.length <= MAX_PATHS) return out;
  const head = out.slice(0, MAX_PATHS - 1);
  const cut = kept.slice(MAX_PATHS - 1);
  head.push({
    checks: cut[0]!.path.checks.filter((c) => cut.every((t) => t.keys.has(meaning(c)))),
    stops: cut.reduce<Stop[]>(
      (s, t) => mergeStops(s, t.path.stops),
      [{ k: 'limit', what: `${cut.length} more paths` }],
    ),
    runs  : [],
  });
  return head;
}

/** Two paths' stops, without repeats. */
function mergeStops(a: readonly Stop[], b: readonly Stop[]): Stop[] {
  const key = (s: Stop): string => `${s.k}|${s.what}|${s.site?.file ?? ''}|${s.site?.node ?? ''}`;
  const have = new Set(a.map(key));
  return [...a, ...b.filter((s) => !have.has(key(s)))];
}

/** Raw plot ids as refs (`me1.int.36`), so game code parses without the catalog. */
function rawIds(data: GameData): IdMap {
  const prefix = `me${data.game.slice(2)}`;
  return {
    game: prefix,
    ref : (type: PlotType, id: number) => `${prefix}.${type}.${id}`,
    id  : (ref: string) => Number(ref.split('.')[2]),
  };
}

type Value = boolean | number | undefined;

function evalTree(
  t: Tree,
  vars: ReadonlyMap<string, number | boolean>,
  argument: number | null,
): Value {
  switch (t.k) {
    case 'var':
      return vars.get(t.ref.slice(t.ref.indexOf('.') + 1));
    case 'arg':
      return argument ?? undefined;
    case 'lit':
      return t.value;
    case 'not': {
      const v = evalTree(t.arg, vars, argument);
      return v === undefined ? undefined : typeof v === 'number' ? v === 0 : !v;
    }
    case 'bin': {
      const l = evalTree(t.left, vars, argument);
      const r = evalTree(t.right, vars, argument);
      if (t.op === '&&') {
        return l === false || r === false
          ? false
          : l === undefined || r === undefined
            ? undefined
            : true;
      }
      if (t.op === '||') {
        return l === true || r === true
          ? true
          : l === undefined || r === undefined
            ? undefined
            : false;
      }
      if (l === undefined || r === undefined) return undefined;
      const a = Number(l);
      const b = Number(r);
      switch (t.op) {
        case '==':
          return a === b;
        case '!=':
          return a !== b;
        case '<':
          return a < b;
        case '<=':
          return a <= b;
        case '>':
          return a > b;
        case '>=':
          return a >= b;
        case '+':
          return a + b;
        case '*':
          return a * b;
      }
    }
  }
  return undefined;
}

export class GateFinder {
  readonly data: GameData;
  readonly graphs: Graphs;
  readonly #ids: IdMap;
  readonly #kismetMemo = new Map<string, Path[]>();
  readonly #lineMemo = new Map<string, Path[]>();
  /** The walks in progress, each with its depth on the stack. */
  readonly #active = new Map<string, number>();
  /** The shallowest walk in progress that a cycle has come back to, in this subtree. */
  #cycleTo = Infinity;
  /** Cut-short results, reused only until the outermost walk is done. */
  readonly #partial = new Map<string, Path[]>();
  readonly #trees = new Map<number, Tree | null>();

  constructor(data: GameData, graphs: Graphs = graphsOf(data)) {
    this.data = data;
    this.graphs = graphs;
    this.#ids = rawIds(data);
  }

  /** The gate of each caller of a transition, in loaded copies. */
  transition(id: number): TransitionGate {
    const callers: CallerGate[] = [];
    const missing: Site[] = [];
    for (const u of this.data.usages('transition', id)) {
      if (u.how !== 'executed' || !u.used || u.node === null || DEBUG.test(u.node)) continue;
      const site: Site = {
        file: u.file,
        node: u.node,
        ...(u.line === 'entry' || u.line === 'reply' ? { line: u.line } : {}),
        ...(u.index === null ? {} : { index: u.index }),
      };
      let paths: Path[] | undefined;
      if (u.context === 'kismet') {
        const pkg = this.graphs.kismet(u.file);
        const op = pkg?.find(u.node.slice(u.node.indexOf('.') + 1));
        if (pkg !== undefined && op !== undefined) paths = this.#into(pkg, op);
      } else if (
        u.context === 'conversation' &&
        site.line !== undefined &&
        site.index !== undefined
      ) {
        const conv = this.graphs.conversation(u.node);
        if (conv !== undefined) paths = this.#line(conv, site.line, site.index);
      } else {
        continue;
      }
      if (paths === undefined) {
        missing.push(site);
        continue;
      }
      callers.push({
        site,
        context: u.context === 'kismet' ? 'kismet' : 'conversation',
        paths,
        necessary: necessary(paths),
      });
    }
    return { id, callers, missing };
  }

  /** The plot variables a check reads (`bool.5331`): a bool itself, or a conditional's body's. */
  reads(c: Check): string[] {
    if (c.k === 'bool') return [`bool.${c.id}`];
    if (c.k !== 'conditional') return [];
    const t = this.#tree(c.id);
    if (t === null) return [];
    const out = new Set<string>();
    const walk = (x: Tree): void => {
      if (x.k === 'var') out.add(x.ref.slice(x.ref.indexOf('.') + 1));
      else if (x.k === 'not') walk(x.arg);
      else if (x.k === 'bin') {
        walk(x.left);
        walk(x.right);
      }
    };
    walk(t);
    return [...out];
  }

  /**
   * One hop back through plot state: for each variable the gate's checks read, the
   * transitions that set it, with their own gates. Earlier-entry checks are left out (they
   * read selector variables that many transitions set), and so is the transition itself.
   * `only` narrows the checks hopped from.
   */
  hop(gate: TransitionGate, maxSetters = 6, only?: (c: Check) => boolean): Hop[] {
    const seen = new Set<string>();
    const out: Hop[] = [];
    for (const c of gate.callers.flatMap((x) => x.paths.flatMap((p) => p.checks))) {
      if ((c.k !== 'conditional' && c.k !== 'bool') || c.order === true) continue;
      if (only !== undefined && !only(c)) continue;
      for (const v of this.reads(c)) {
        const key = `${c.k}.${c.id}|${v}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const [kind, id] = v.split('.') as [string, string];
        const setters = [
          ...new Set(
            this.data
              .usages(kind as 'bool' | 'int' | 'float', Number(id))
              .filter(
                (u) => u.how === 'set' && u.context === 'transition' && u.used && u.owner !== null,
              )
              .map((u) => u.owner!),
          ),
        ].filter((t) => t !== gate.id);
        for (const t of setters.slice(0, maxSetters)) {
          out.push({
            check : c,
            reads : v,
            setter: t,
            gate  : this.transition(t),
            more  : Math.max(0, setters.length - maxSetters),
          });
        }
      }
    }
    return out;
  }

  // ---- Kismet

  /** Every path that arrives at object `i` (before it runs). */
  #into(pkg: KismetPackage, i: number): Path[] {
    return this.#walk(this.#kismetMemo, `k ${pkg.file}#${i}`, () => {
      if (DEBUG.test(pkg.path(i))) return [];
      const o = pkg.objects[i]!;
      if (isEvent(o)) return tidy(this.#origin(pkg, i, o));
      return tidy(pkg.incoming(i).flatMap((l) => this.#via(pkg, l.from, l.out)));
    });
  }

  /**
   * A memoized walk. A walk that comes back to one still in progress gets no paths from
   * it, so a result cut short that way is only memoized once the walk it came back to is
   * done: memoized earlier, a later caller from elsewhere would get the cut-short paths.
   */
  #walk(memo: Map<string, Path[]>, key: string, compute: () => Path[]): Path[] {
    const hit = memo.get(key) ?? this.#partial.get(key);
    if (hit !== undefined) return hit;
    const at = this.#active.get(key);
    if (at !== undefined) {
      this.#cycleTo = Math.min(this.#cycleTo, at);
      return [];
    }
    const depth = this.#active.size;
    const outer = this.#cycleTo;
    this.#active.set(key, depth);
    this.#cycleTo = Infinity;
    let out: Path[];
    try {
      out = compute();
    } finally {
      this.#active.delete(key);
    }
    const low = this.#cycleTo;
    this.#cycleTo = Math.min(outer, low);
    if (low >= depth) memo.set(key, out);
    else this.#partial.set(key, out);
    if (depth === 0) this.#partial.clear();
    return out;
  }

  /** Paths that leave object `from` by its output `out`. */
  #via(pkg: KismetPackage, from: number, out: string): Path[] {
    const o = pkg.objects[from]!;
    // Out of a child sequence: from its finish ops with that label. A label left at its
    // default isn't exported.
    if (o.class === 'Sequence' || o.class === 'SequenceReference') {
      const inner = o.class === 'SequenceReference' ? o.props?.oSequenceReference : from;
      if (typeof inner !== 'number') return [];
      return pkg.objects.flatMap((x, j) =>
        x.class === 'SeqAct_FinishSequence' &&
        x.parent === inner &&
        (x.props?.OutputLabel ?? 'Out') === out
          ? this.#into(pkg, j)
          : [],
      );
    }
    const step = this.#step(pkg, from, o, out);
    return this.#into(pkg, from).map((p) => merge(p, step));
  }

  /** What leaving `o` by `out` adds to a path. */
  #step(pkg: KismetPackage, i: number, o: KismetObject, out: string): Path {
    const site: Site = { file: pkg.file, node: pkg.node(i) };
    const index = o.props?.m_nIndex;
    const holds = out === 'True' ? true : out === 'False' ? false : null;
    if (o.class === 'BioSeqAct_PMCheckConditional' && typeof index === 'number' && holds !== null) {
      return {
        ...EMPTY,
        checks: [
          {
            k       : 'conditional',
            id      : index,
            argument: this.#argFor(index, this.#param(pkg, o)),
            holds,
            site,
          },
        ],
      };
    }
    if (o.class === 'BioSeqAct_PMCheckState' && typeof index === 'number' && holds !== null) {
      return { ...EMPTY, checks: [{ k: 'bool', id: index, holds, site }] };
    }
    if (o.class === 'BioSeqAct_PMExecuteTransition' && typeof index === 'number') {
      return { ...EMPTY, runs: [{ id: index, argument: this.#param(pkg, o) }] };
    }
    if (/^(Bio|SFX)?SeqCond_|Switch/.test(o.class) && (o.out?.length ?? 0) > 1) {
      const links = (o.vars ?? []).map((v) => v.refs.flatMap((r) => this.#resolve(pkg, r, 0)));
      const vars = links.flat();
      const plot = vars.filter((v) => /^(bool|int|float)\./.test(v));
      // A bool compare on one plot bool is that bool's check.
      if (
        o.class === 'SeqCond_CompareBool' &&
        vars.length === 1 &&
        plot.length === 1 &&
        holds !== null
      ) {
        return {
          ...EMPTY,
          checks: [{ k: 'bool', id: Number(plot[0]!.split('.')[1]), holds, site }],
        };
      }
      return {
        ...EMPTY,
        checks: [
          plot.length > 0
            ? { k: 'compare', class: o.class, vars, output: out, site }
            : { k: 'branch', class: o.class, output: out, site },
        ],
      };
    }
    return EMPTY;
  }

  /**
   * What a variable link holds: plot variables as `bool.12`, literals as their value, and
   * `?` for anything else. External variables are followed to the parent sequence's link,
   * and named ones to the variables of that name in the package.
   */
  #resolve(pkg: KismetPackage, r: Ref, depth: number): string[] {
    if (typeof r !== 'number' || depth > 8) return ['?'];
    const x = pkg.objects[r];
    if (x === undefined) return ['?'];
    const kind = x.class.match(/^BioSeqVar_StoryManager(Bool|Int|Float|StateId)$/)?.[1];
    const id = x.props?.m_nIndex;
    if (kind !== undefined && typeof id === 'number') {
      return [`${kind === 'StateId' ? 'bool' : kind.toLowerCase()}.${id}`];
    }
    if (x.class === 'SeqVar_Int' || x.class === 'SeqVar_Float') {
      return [String(x.props?.IntValue ?? x.props?.FloatValue ?? 0)];
    }
    if (x.class === 'SeqVar_Bool') {
      return [String(x.props?.bValue === 1 || x.props?.bValue === true)];
    }
    if (x.class === 'SeqVar_Name') return [`'${String(x.props?.NameValue ?? '')}'`];
    if (x.class === 'SeqVar_External' && x.parent !== undefined) {
      const label = x.props?.VariableLabel;
      const users = [x.parent, ...this.#referencesTo(pkg, x.parent)];
      const found = users.flatMap((u) =>
        (pkg.objects[u]!.vars ?? [])
          .filter((v) => v.name === label)
          .flatMap((v) => v.refs.flatMap((y) => this.#resolve(pkg, y, depth + 1))),
      );
      return found.length > 0 ? [...new Set(found)] : ['?'];
    }
    if (x.class === 'SeqVar_Named' || x.class === 'SeqVar_ScopedNamed') {
      const name = x.props?.FindVarName;
      const found = pkg.objects.flatMap((y, j) =>
        j !== r &&
        typeof name === 'string' &&
        y.props?.VarName === name &&
        !y.class.startsWith('SeqVar_Named') &&
        y.class !== 'SeqVar_ScopedNamed'
          ? this.#resolve(pkg, j, depth + 1)
          : [],
      );
      return found.length > 0 ? [...new Set(found)] : ['?'];
    }
    return ['?'];
  }

  /**
   * A plot op's argument: a literal int on its `Param` link, else its `Param` property,
   * which defaults to 0 when absent. Null when the link holds something not literal.
   */
  #param(pkg: KismetPackage, o: KismetObject): number | null {
    const refs = o.vars?.find((v) => v.name === 'Param')?.refs ?? [];
    if (refs.length > 0) {
      const x = typeof refs[0] === 'number' ? pkg.objects[refs[0]] : undefined;
      const v = x?.class === 'SeqVar_Int' ? (x.props?.IntValue ?? 0) : undefined;
      return refs.length === 1 && typeof v === 'number' ? v : null;
    }
    const p = o.props?.Param;
    return typeof p === 'number' ? p : 0;
  }

  /** The sequence references that run sequence `seq`. */
  #referencesTo(pkg: KismetPackage, seq: number): number[] {
    return pkg.objects.flatMap((x, j) =>
      x.class === 'SequenceReference' && x.props?.oSequenceReference === seq ? [j] : [],
    );
  }

  /** The paths that make an event fire. */
  #origin(pkg: KismetPackage, i: number, o: KismetObject): Path[] {
    const site: Site = { file: pkg.file, node: pkg.node(i) };
    if (o.class === 'SeqEvent_SequenceActivated' && o.parent !== undefined) {
      const seq = o.parent;
      const label = o.props?.InputLabel ?? 'In';
      const s = pkg.objects[seq]!;
      const input = (s.in ?? []).findIndex((n) => n === label);
      const users = [seq, ...this.#referencesTo(pkg, seq)];
      const paths = users.flatMap((u) =>
        pkg
          .incoming(u)
          .filter((l) => input < 0 || l.input === input)
          .flatMap((l) => this.#via(pkg, l.from, l.out)),
      );
      if (paths.length > 0) return paths;
      return [
        {
          ...EMPTY,
          stops: [
            { k: 'event', what: `sequence ${pkg.path(seq)} started with nothing linked`, site },
          ],
        },
      ];
    }
    if (o.class === 'BioSeqEvt_ConvNode') {
      const nodeId = o.props?.m_nNodeID;
      const conv = this.#conversationOfSequence(pkg, o);
      if (conv !== undefined && typeof nodeId === 'number') {
        for (const kind of ['entry', 'reply'] as const) {
          const lines = kind === 'entry' ? conv.entries : conv.replies;
          const line = lines.find((l) => l.exportId === nodeId);
          if (line !== undefined) return this.#line(conv, kind, line.index);
        }
      }
      return [
        {
          ...EMPTY,
          stops: [
            { k: 'event', what: `conversation event ${String(nodeId)} with no line found`, site },
          ],
        },
      ];
    }
    if (o.class === 'SeqEvent_RemoteEvent') {
      return [
        { ...EMPTY, stops: [{ k: 'remote event', what: String(o.props?.EventName ?? '?'), site }] },
      ];
    }
    return [{ ...EMPTY, stops: [{ k: 'event', what: o.class, site }] }];
  }

  #conversationOfSequence(pkg: KismetPackage, o: KismetObject): Conversation | undefined {
    for (let p = o.parent; p !== undefined; p = pkg.objects[p]!.parent) {
      const seqPath = pkg.path(p).toLowerCase();
      const conv = this.graphs.conversations.find(
        (c) =>
          c.sequence?.toLowerCase() === seqPath &&
          c.copies.some((x) => x.file.toLowerCase() === pkg.file.toLowerCase()),
      );
      if (conv !== undefined) return conv;
    }
    return undefined;
  }

  // ---- Conversations

  /** Every path to a conversation line, from the Kismet that starts the conversation. */
  #line(conv: Conversation, kind: 'entry' | 'reply', index: number): Path[] {
    return this.#walk(this.#lineMemo, `c ${conv.path}|${kind}|${index}`, () =>
      tidy(this.#lineFrom(conv, kind, index)),
    );
  }

  #lineFrom(conv: Conversation, kind: 'entry' | 'reply', index: number): Path[] {
    const site = (k: 'entry' | 'reply', i: number): Site => ({
      file : conv.copies[0]!.file,
      node : `${conv.copies[0]!.package}.${conv.path}`,
      line : k,
      index: i,
    });
    const own = (k: 'entry' | 'reply', i: number, order = false): Check[] => {
      const l = (k === 'entry' ? conv.entries : conv.replies)[i];
      if (l?.check === undefined) return [];
      const c = lineCheck(l, site(k, i), !order, order);
      return [c.k === 'conditional' ? { ...c, argument: this.#argFor(c.id, c.argument) } : c];
    };
    const paths: Path[] = [];
    if (kind === 'reply') {
      conv.entries.forEach((e, i) => {
        if (!e.next.includes(index)) return;
        for (const p of this.#line(conv, 'entry', i)) {
          paths.push(merge(p, { ...EMPTY, checks: own('reply', index) }));
        }
      });
    } else {
      // An entry chosen from a list: the checked entries before it must fail.
      const chosen = (list: readonly number[]): Check[][] =>
        list.flatMap((e, pos) => {
          if (e !== index) return [];
          const before = list.slice(0, pos);
          if (before.some((b) => conv.entries[b]?.check === undefined)) return [];
          return [[...before.flatMap((b) => own('entry', b, true)), ...own('entry', index)]];
        });
      for (const checks of chosen(conv.starts)) {
        for (const p of this.#starts(conv)) {
          const decided = this.#decide(checks, p.runs);
          if (decided !== null) paths.push(merge(p, { ...EMPTY, checks: decided }));
        }
      }
      conv.replies.forEach((r, i) => {
        for (const checks of chosen(r.next)) {
          for (const p of this.#line(conv, 'reply', i)) paths.push(merge(p, { ...EMPTY, checks }));
        }
      });
    }
    return paths;
  }

  /** The paths that start a conversation: its Kismet starts, or a stop. */
  #starts(conv: Conversation): Path[] {
    const starts = this.graphs
      .startsOf(conv)
      .filter((s) => s.pkg.used && !DEBUG.test(s.pkg.path(s.op)));
    if (starts.length === 0) {
      return [
        {
          ...EMPTY,
          stops: [
            {
              k   : 'no start',
              what: `no Kismet starts ${conv.path} (a pawn, placeable or the engine may)`,
            },
          ],
        },
      ];
    }
    return starts.flatMap((s) => this.#into(s.pkg, s.op));
  }

  /**
   * Start-entry checks, decided where they read only variables the start path set.
   * Null if one is decided against the path.
   */
  #decide(checks: readonly Check[], runs: readonly Run[]): Check[] | null {
    if (runs.length === 0) return [...checks];
    const vars = this.#values(runs);
    const kept: Check[] = [];
    for (const c of checks) {
      if (c.k !== 'bool' && c.k !== 'conditional') {
        kept.push(c);
        continue;
      }
      const t = c.k === 'conditional' ? this.#tree(c.id) : null;
      const v: Value =
        c.k === 'bool'
          ? vars.get(`bool.${c.id}`)
          : t === null
            ? undefined
            : evalTree(t, vars, c.argument);
      if (v === undefined) kept.push(c);
      else if ((typeof v === 'number' ? v !== 0 : v) !== c.holds) return null;
    }
    return kept;
  }

  /** The variables a sequence of transitions sets to known values. */
  #values(runs: readonly Run[]): Map<string, number | boolean> {
    const vars = new Map<string, number | boolean>();
    for (const r of runs) {
      for (const e of this.data.transition(r.id)?.elements ?? []) {
        if (typeof e.id !== 'number') continue;
        const type = e.type === 'substate' ? 'bool' : e.type;
        if (type !== 'bool' && type !== 'int' && type !== 'float') continue;
        const key = `${type}.${e.id}`;
        const value =
          e.useParam === true
            ? (r.argument ?? undefined)
            : (e.value as number | boolean | undefined);
        if (e.increment === true || value === undefined) vars.delete(key);
        else vars.set(key, value);
      }
    }
    return vars;
  }

  /** A conditional's argument, or null when its code doesn't read one. */
  #argFor(id: number, argument: number | null): number | null {
    const t = this.#tree(id);
    return t !== null && !usesArgument(t) ? null : argument;
  }

  #tree(id: number): Tree | null {
    if (this.#trees.has(id)) return this.#trees.get(id)!;
    const def = this.data.conditional(id);
    let t: Tree | null = null;
    if (typeof def?.text === 'string') {
      try {
        t = parseGameText(this.data.game, def.text, this.#ids);
      } catch {
        t = null;
      }
    }
    this.#trees.set(id, t);
    return t;
  }
}

function lineCheck(l: ConvLine, site: Site, holds: boolean, order: boolean): Check {
  const c = l.check!;
  const extra = order ? { order: true as const } : {};
  if (c.kind === 'bool') {
    return { k: 'bool', id: c.id, holds: holds === (c.value ?? true), site, ...extra };
  }
  return { k: 'conditional', id: c.id, argument: c.argument ?? null, holds, site, ...extra };
}

function isEvent(o: KismetObject): boolean {
  return /^(Bio|SFX)?Seq(Event|Evt)_/.test(o.class);
}

/** The checks on every path. */
export function necessary(paths: readonly Path[]): Check[] {
  if (paths.length === 0) return [];
  let common = new Map(paths[0]!.checks.map((c) => [meaning(c), c]));
  for (const p of paths.slice(1)) {
    const keys = new Set(p.checks.map(meaning));
    common = new Map([...common].filter(([k]) => keys.has(k)));
  }
  return [...common.values()];
}

/** Whether a set of paths was cut at MAX_PATHS. */
export function capped(paths: readonly Path[]): boolean {
  return paths.some((p) => p.stops.some((s) => s.k === 'limit'));
}

/** A check in one line: `conditional 9001(1) true`, `bool 12 false`. */
export function showCheck(c: Check): string {
  switch (c.k) {
    case 'conditional':
      return `${c.holds ? '' : '!'}cond ${c.id}${c.argument === null || c.argument === -1 ? '' : `(${c.argument})`}${c.order === true ? ' [earlier entry]' : ''}`;
    case 'bool':
      return `${c.holds ? '' : '!'}bool ${c.id}${c.order === true ? ' [earlier entry]' : ''}`;
    case 'compare':
      return `${c.class}(${c.vars.join(', ')}) -> ${c.output}`;
    case 'branch':
      return `${c.class} -> ${c.output}`;
  }
}

export function showStop(s: Stop): string {
  return `${s.k}: ${s.what}`;
}

/** Callers whose paths read the same, grouped: copies of a conversation give one group. */
function groups(callers: readonly CallerGate[]): { sites: Site[]; gate: CallerGate }[] {
  const out = new Map<string, { sites: Site[]; gate: CallerGate }>();
  for (const c of callers) {
    const key = c.paths
      .map((p) => `${p.checks.map(showCheck).join('&')}|${p.stops.map(showStop).join(';')}`)
      .join('\n');
    const g = out.get(key);
    if (g === undefined) out.set(key, { sites: [c.site], gate: c });
    else g.sites.push(c.site);
  }
  return [...out.values()];
}

function showSite(s: Site): string {
  return s.line === undefined ? s.node : `${s.node}, ${s.line} ${s.index}`;
}

function showGate(gate: TransitionGate, indent: string, maxPaths: number): string[] {
  const lines: string[] = [];
  for (const { sites, gate: c } of groups(gate.callers)) {
    lines.push(`${indent}${c.context}: ${sites.map(showSite).join('; ')}`);
    const label = capped(c.paths) ? 'every listed path (more were cut)' : 'every path';
    lines.push(`${indent}  ${label}: ${c.necessary.map(showCheck).join(' & ') || '(nothing)'}`);
    for (const p of c.paths.slice(0, maxPaths)) {
      const stops = p.stops.length === 0 ? '' : `  [${p.stops.map(showStop).join('; ')}]`;
      lines.push(`${indent}  - ${p.checks.map(showCheck).join(' & ') || '(no checks)'}${stops}`);
    }
    if (c.paths.length > maxPaths) {
      lines.push(`${indent}  (${c.paths.length - maxPaths} more paths)`);
    }
  }
  for (const m of gate.missing) lines.push(`${indent}not in the graphs: ${showSite(m)}`);
  return lines;
}

/** `meplot gates` for one transition: each caller's gate, then one hop back. */
export function gatesReport(finder: GateFinder, ref: string, id: number): string {
  const gate = finder.transition(id);
  const lines = [
    `${ref}: ${gate.callers.length} caller${gate.callers.length === 1 ? '' : 's'} in loaded copies`,
  ];
  lines.push(...showGate(gate, '  ', 8));
  const hops = finder.hop(gate);
  if (hops.length > 0) {
    lines.push('', 'One hop back, through the variables those checks read:');
    const prefix = `me${finder.data.game.slice(2)}`;
    let last = '';
    for (const h of hops) {
      const head = `  ${showCheck(h.check)} reads ${h.reads}${h.more > 0 ? ` (${h.more} more setters not shown)` : ''}:`;
      if (head !== last) lines.push(head);
      last = head;
      lines.push(
        `    set by ${prefix}.trans.${h.setter}${h.gate.callers.length === 0 ? ', which nothing calls' : ''}`,
      );
      lines.push(...showGate(h.gate, '      ', 3));
    }
  }
  return lines.join('\n');
}
