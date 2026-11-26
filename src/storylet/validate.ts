/** Static and dynamic checks for storylet content, optionally against the extracted plot catalog. */
import type { Catalog } from '../meplot/catalog.ts';
import { catalogHolds, prefixHolds } from './compile/analyze.ts';
import { checkMarked } from './compile/marks.ts';
import { Engine, coverage } from './engine.ts';
import { ExprError, FUNCTIONS, calls, idArg, names, parse, show } from './expr.ts';
import type { Effect, Node } from './expr.ts';
import { IN_PARTY_PATH, ownEffects, variantsOf } from './model.ts';
import type { Content, ConversationScene, ConversationStep, Storylet } from './model.ts';
import * as py from './pycompat.ts';
import { modRangeErrors, registerModIds } from './modids.ts';
import { sceneCheck } from './scenecheck.ts';

export class Report {
  readonly errors: string[];
  readonly warnings: string[] = [];
  readonly info: string[] = [];

  constructor(errors: readonly string[] = []) {
    this.errors = [...errors];
  }

  get ok(): boolean {
    return this.errors.length === 0;
  }
}

type Expr =
  | { readonly where: string; readonly kind: 'read'; readonly node: Node }
  | { readonly where: string; readonly kind: 'write'; readonly effect: Effect };

/** Every expression in the content: reads, and the effects that write. */
function* iterExprs(content: Content): Generator<Expr> {
  const effects = function* (where: string, effs: readonly Effect[]): Generator<Expr> {
    for (const e of effs) {
      yield { where, kind: 'read', node: e.expr };
      yield { where, kind: 'write', effect: e };
    }
  };
  for (const st of content.storylets.values()) {
    yield { where: st.id, kind: 'read', node: st.requires };
    yield* effects(st.id, st.effects);
    for (const c of st.choices) {
      const w = `${st.id}/${c.id}`;
      yield { where: w, kind: 'read', node: c.requires };
      yield* effects(w, c.effects);
    }
    if (st.limit !== null) yield { where: st.id, kind: 'read', node: st.limit };
    for (const o of st.outcomes) {
      const w = `${st.id}/${o.id}`;
      yield { where: w, kind: 'read', node: o.when };
      yield* effects(w, o.effects);
    }
  }
}

/** `engine.refOf(name)[0]`, or undefined for a name that isn't a variable. */
function tryRef(engine: Engine, name: string): string | undefined {
  try {
    return engine.refOf(name)[0];
  } catch (e) {
    if (!(e instanceof ExprError)) throw e;
    return undefined;
  }
}

function addTo(m: Map<string, Set<string>>, key: string, value: string): void {
  let s = m.get(key);
  if (s === undefined) m.set(key, (s = new Set()));
  s.add(value);
}

/** ref -> ids of the storylets (or storylet/choice) that read / write it. */
export function readsWrites(
  content: Content,
  engine: Engine,
): [Map<string, Set<string>>, Map<string, Set<string>>] {
  const reads = new Map<string, Set<string>>();
  const writes = new Map<string, Set<string>>();
  for (const x of iterExprs(content)) {
    if (x.kind === 'write') {
      const ref = tryRef(engine, x.effect.target);
      if (ref !== undefined) addTo(writes, ref, x.where);
      continue;
    }
    for (const name of engine.expandNames(x.node)) {
      const ref = tryRef(engine, name);
      if (ref !== undefined) addTo(reads, ref, x.where);
    }
  }
  return [reads, writes];
}

/**
 * (where, message, isError) for choice `requires` that read a variable the same storylet's
 * effects write. Choices are offered before the storylet's effects apply, so such a choice sees
 * the old value. An error when the storylet writes the variable itself; info when only its traits
 * do (shared counters such as morality or mission count).
 */
export function* choiceReadsOwnEffects(
  content: Content,
  engine: Engine,
): Generator<readonly [string, string, boolean]> {
  for (const st of content.storylets.values()) {
    if (!st.choices.length) continue;
    const own = new Set(ownEffects(st).map((e) => engine.refOf(e.target)[0]));
    const fromTraits = new Set(
      st.effects
        .slice(ownEffects(st).length)
        .map((e) => engine.refOf(e.target)[0])
        .filter((r) => !own.has(r)),
    );
    const label = (refs: Iterable<string>): string =>
      py.repr([...refs].map((x) => content.byRef.get(x)?.name ?? x).sort());
    for (const c of st.choices) {
      const read = new Set<string>();
      for (const name of engine.expandNames(c.requires)) {
        const ref = tryRef(engine, name);
        if (ref !== undefined) read.add(ref);
      }
      const hitOwn = [...read].filter((r) => own.has(r));
      const hitTraits = [...read].filter((r) => fromTraits.has(r));
      if (hitOwn.length) {
        yield [
          `${st.id}/${c.id}`,
          `requires reads ${label(hitOwn)}, which ${st.id}'s own effects write; choices are offered before effects apply, so it sees the old value`,
          true,
        ];
      } else if (hitTraits.length) {
        yield [
          `${st.id}/${c.id}`,
          `requires reads ${label(hitTraits)}, which this storylet's traits also write; it sees the value from before this storylet`,
          false,
        ];
      }
    }
  }
}

export interface ValidateOptions {
  /** Check bindings against the plot databases. */
  readonly catalog?: Catalog | null;
  /** Simulated playthroughs (0 skips simulation). */
  readonly runs?: number;
  readonly seed?: number;
  /** Conditions marked for compiling, which must be in the compilable subset (compile/marks.ts). */
  readonly compile?: readonly string[];
}

export function validate(content: Content, opts: ValidateOptions = {}): Report {
  const catalog = opts.catalog ?? null;
  const simRuns = opts.runs ?? 300;
  const seed = opts.seed ?? 0;
  const r = new Report(content.errors);
  r.warnings.push(...content.warnings);
  const engine = new Engine(content);
  const ids = new Set(content.storylets.keys());

  // names, special forms
  for (const x of iterExprs(content)) {
    if (x.kind === 'write') {
      try {
        engine.refOf(x.effect.target);
      } catch (e) {
        if (!(e instanceof ExprError)) throw e;
        r.errors.push(`${x.where}: effect target: ${e.message}`);
      }
      continue;
    }
    const { where, node } = x;
    for (const name of names(node)) {
      const cond = content.conditions.get(name);
      if (cond !== undefined) {
        if (cond.takesArgument) {
          r.errors.push(`${where}: condition ${name} takes an argument; call it as ${name}(...)`);
        }
        continue;
      }
      try {
        engine.refOf(name);
      } catch (e) {
        if (!(e instanceof ExprError)) throw e;
        r.errors.push(`${where}: ${e.message}`);
      }
    }
    for (const call of calls(node)) {
      const cond = content.conditions.get(call.fn);
      if (cond !== undefined) {
        if (!cond.takesArgument || call.args.length !== 1) {
          r.errors.push(`${where}: ${call.fn}(...) is not a one-argument condition`);
        }
        continue;
      }
      if (call.fn === 'total') {
        const tag = call.args[0];
        if (call.args.length !== 1 || tag?.op !== 'lit' || !engine.tagged(idArg(tag)).length) {
          r.errors.push(`${where}: total() takes one string tag carried by at least one var`);
        }
        continue;
      }
      if (call.fn !== 'seen' && call.fn !== 'chose') {
        if (!FUNCTIONS.has(call.fn)) r.errors.push(`${where}: unknown function ${call.fn}()`);
        continue;
      }
      const args = call.args.map(idArg);
      if (!args.length || args.some((a) => a === undefined)) {
        r.errors.push(`${where}: ${call.fn}() takes storylet ids`);
        continue;
      }
      const [first, ...rest] = args as string[];
      if (!ids.has(first!)) {
        r.errors.push(`${where}: ${call.fn}() unknown storylet ${py.repr(first)}`);
      } else if (call.fn === 'chose') {
        const st = content.storylets.get(first!)!;
        const known = new Set([...st.choices.map((c) => c.id), ...st.outcomes.map((o) => o.id)]);
        if (rest.length !== 1 || !known.has(rest[0]!)) {
          r.errors.push(`${where}: chose() unknown choice ${py.repr(rest)} of ${first}`);
        }
      } else {
        for (const a of rest) {
          if (!ids.has(a)) r.errors.push(`${where}: seen() unknown storylet ${py.repr(a)}`);
        }
      }
    }
  }

  // condition bodies
  for (const cond of content.conditions.values()) {
    for (const name of names(cond.code)) {
      if (name === 'argument' || content.conditions.has(name)) continue;
      try {
        engine.refOf(name);
      } catch (e) {
        if (!(e instanceof ExprError)) throw e;
        r.errors.push(`${cond.source}: condition ${cond.name}: ${e.message}`);
      }
    }
  }

  // choice requires are evaluated before the storylet's own effects apply (see docs/debugging.md)
  if (!r.errors.length) {
    for (const [where, msg, isError] of choiceReadsOwnEffects(content, engine)) {
      (isError ? r.errors : r.info).push(`${where}: ${msg}`);
    }
  }

  r.errors.push(...followOnErrors(content));

  // scenes: an email is sent once, and only LE3's are compiled
  for (const st of content.storylets.values()) {
    if (st.scene === null) continue;
    const at = `${st.source}:${st.id}`;
    if ('email' in st.scene) {
      if (st.repeatable) {
        r.errors.push(`${at}: an email is sent once, so its storylet can't repeat`);
      }
      if (st.game !== 'me3') r.errors.push(`${at}: emails compile to LE3 only`);
      continue;
    }
    // A conversation plays once, when the player starts it, and each wheel choice is one of
    // the storylet's choices.
    if (st.repeatable) {
      r.errors.push(`${at}: a conversation plays once, so its storylet can't repeat`);
    }
    if (st.game !== 'me2' && st.game !== 'me3') {
      r.errors.push(`${at}: conversation scenes are for ME2 and ME3`);
    }
    for (const sp of st.scene.conversation.speakers) {
      if (sp.binding === 'party') r.errors.push(...partyErrors(content, st, sp.target!, at));
    }
    if (st.trigger !== 'player' && st.continues === null) {
      r.errors.push(`${at}: a conversation's storylet needs trigger: player`);
    }
    // Every path takes exactly one choice: each choice's reply ends the conversation, and
    // each investigate reply, which is no choice, comes back to the wheel.
    const choices = st.choices.map((c) => c.id).sort();
    const sceneReplies = st.scene.conversation.replies;
    const replies = sceneReplies.filter((rp) => !rp.investigate).map((rp) => rp.key);
    replies.sort();
    if (choices.join(',') !== replies.join(',')) {
      r.errors.push(
        `${at}: the conversation's replies (${replies.join(', ')}) must be the storylet's choices (${choices.join(', ')})`,
      );
    }
    for (const rp of sceneReplies) {
      if (rp.investigate && choices.includes(rp.key)) {
        r.errors.push(
          `${at}: reply ${rp.key} is an investigate reply, which is no choice, so it can't be keyed by the choice ${rp.key}`,
        );
      }
    }
    if (st.outcomes.length) {
      r.errors.push(`${at}: a conversation's storylet has choices, not outcomes`);
    }
    // The game starts the conversation whenever its conditional holds, and the engine fires
    // the storylet only while a choice is available; they agree when one always is.
    if (st.choices.length && st.choices.every((c) => !isAlways(c.requires))) {
      r.errors.push(
        `${at}: the game plays a conversation whenever its conditional holds, so one of its choices must have no requires`,
      );
    }
    r.errors.push(...checkErrors(content, st, at));
  }

  // catalog binding
  if (catalog !== null) {
    registerModIds(catalog, content);
    r.errors.push(...modRangeErrors(catalog, content));
    for (const cond of content.conditions.values()) {
      if (cond.ref === null || cond.ref === '') continue;
      const el = catalog.get(cond.ref);
      if (el === undefined || el.kind !== 'cond') {
        r.errors.push(
          `${cond.source}: condition ${cond.name}: ${cond.ref} is not a plot-database conditional`,
        );
        continue;
      }
      // A mod's own conditional: no database code to compare with.
      if (el.mod) continue;
      if (
        cond.path !== null &&
        cond.path !== '' &&
        !catalog.resolvePath(cond.path).some((h) => h.ref === cond.ref)
      ) {
        r.errors.push(
          `${cond.source}: condition ${cond.name}: path ${cond.path} does not resolve to ${cond.ref}`,
        );
      }
      let dbCode: Node;
      try {
        const code = catalog.conditionCode(el);
        dbCode = parse(py.nonEmpty(code) ? code : 'false');
      } catch (e) {
        if (!(e instanceof ExprError)) throw e;
        r.errors.push(
          `${cond.source}: condition ${cond.name}: database code for ${cond.ref} not liftable: ${e.message}`,
        );
        continue;
      }
      if (show(dbCode) !== show(cond.code)) {
        r.errors.push(
          `${cond.source}: condition ${cond.name}: code differs from ${cond.ref} in database:\n    content: ${show(cond.code)}\n    database: ${show(dbCode)}`,
        );
      }
    }
    for (const decl of content.vars.values()) {
      if (decl.ref.startsWith('story.')) continue;
      const el = catalog.get(decl.ref);
      if (el === undefined) {
        r.errors.push(`${decl.source}: var ${decl.name}: ${decl.ref} not in plot database`);
        continue;
      }
      if (el.canonical !== el.ref) {
        r.errors.push(
          `${decl.source}: var ${decl.name}: ${decl.ref} is an alias; bind ${el.canonical}`,
        );
      }
      if (decl.path !== null && decl.path !== '') {
        const hits = catalog.resolvePath(decl.path);
        if (!hits.some((h) => h.canonical === decl.ref)) {
          const to = hits.length ? py.repr(hits.map((h) => h.ref)) : 'nothing';
          r.errors.push(
            `${decl.source}: var ${decl.name}: path ${decl.path} does not resolve to ${decl.ref} (resolves to ${to}; ${decl.ref} is ${el.db}:${el.path})`,
          );
        }
      } else if (!el.mod) {
        r.warnings.push(
          `${decl.source}: var ${decl.name}: no path given (${decl.ref} is ${el.db}:${el.path})`,
        );
      }
    }
    for (const st of content.storylets.values()) {
      const nodes = [
        { where: st.id, refs: st.transitions },
        ...st.choices.map((c) => ({ where: `${st.id}/${c.id}`, refs: c.transitions })),
        ...st.outcomes.map((o) => ({ where: `${st.id}/${o.id}`, refs: o.transitions })),
      ];
      for (const n of nodes) {
        for (const ref of n.refs) {
          if (catalog.get(ref)?.kind !== 'trans') {
            r.errors.push(`${st.source}:${n.where}: ${ref} is not a plot-database transition`);
          }
        }
      }
      for (const ev of st.evidence) {
        const ok = ev.includes(':')
          ? catalog.resolvePath(ev).length > 0
          : catalog.get(ev) !== undefined;
        if (!ok) {
          r.errors.push(
            `${st.source}:${st.id}: evidence ${py.repr(ev)} not found in plot database`,
          );
        }
      }
    }
  }

  // conditions marked for compiling
  const holds = catalog === null ? prefixHolds : catalogHolds(catalog);
  r.errors.push(...checkMarked(content, holds, opts.compile ?? []));

  // dataflow
  const [reads, writes] = readsWrites(content, engine);
  for (const [ref, readers] of py.sortedBy(reads, ([k]) => [k])) {
    const decl = content.byRef.get(ref);
    if (!writes.has(ref) && !(decl !== undefined && decl.default !== null)) {
      r.warnings.push(
        `${ref} (${decl?.name ?? '?'}) is read by ${py.repr([...readers].sort().slice(0, 3))} but never written`,
      );
    }
  }
  for (const [name, decl] of content.vars) {
    if (!reads.has(decl.ref) && !writes.has(decl.ref)) {
      r.info.push(`var ${name} is declared but unused`);
    }
  }
  for (const [ref] of py.sortedBy(writes, ([k]) => [k])) {
    if (!reads.has(ref)) {
      r.info.push(`${content.byRef.get(ref)?.name ?? ref} is written but never read (record-only)`);
    }
  }

  // dynamic reachability
  if (simRuns && !r.errors.length) {
    const { fired, chosen, traces } = coverage(engine, simRuns, seed);
    for (const st of content.storylets.values()) {
      if (!fired.has(st.id)) {
        r.warnings.push(`${st.id}: never fired in ${simRuns} simulated playthroughs`);
      }
      for (const c of st.choices) {
        if (fired.has(st.id) && !chosen.has([st.id, c.id])) {
          r.warnings.push(`${st.id}/${c.id}: never chosen in ${simRuns} simulated playthroughs`);
        }
      }
      for (const o of st.outcomes) {
        if (fired.has(st.id) && !chosen.has([st.id, o.id])) {
          r.info.push(
            `${st.id}/${o.id}: outcome never resolved in ${simRuns} simulated playthroughs`,
          );
        }
      }
    }
    const preempted = new Set(traces.flatMap((t) => [...t.preempted]));
    for (const sid of [...preempted].sort()) {
      r.warnings.push(
        `${sid}: auto storylet was available, never fired, then became unavailable (pre-empted by another auto beat; give it a higher priority?)`,
      );
    }
    const ties = new Set<string>();
    const tieGroups: (readonly string[])[] = [];
    for (const t of traces) {
      for (const tied of t.ties) {
        const k = JSON.stringify(tied);
        if (!ties.has(k)) (ties.add(k), tieGroups.push(tied));
      }
    }
    for (const tied of py.sortedBy(tieGroups, (t) => t)) {
      r.info.push(
        `auto storylets tied at equal priority, so file order decided which fired first: ${tied.join(', ')}`,
      );
    }
    const stuck = traces.filter((t) => t.stuck).length;
    if (stuck) {
      r.warnings.push(`${stuck} simulated playthroughs hit the step limit (repeatable loop?)`);
    }
    const lengths = traces.map((t) => t.steps.length).sort((a, b) => a - b);
    r.info.push(
      `simulated ${simRuns} playthroughs: ${fired.size}/${content.storylets.size} storylets fired; ` +
        `length min/median/max = ${lengths[0]}/${lengths[Math.floor(lengths.length / 2)]}/${lengths.at(-1)}`,
    );
  }
  return r;
}

/** The conjuncts of an expression, through the named conditions it requires. */
const isAlways = (n: Node): boolean => n.op === 'lit' && n.value === true;

/**
 * Follow-ons (`continues:`) fire straight after their parent's choice. The engine makes them
 * available while that choice has been made and they haven't fired, and fires them first;
 * these rules make that "straight after": nothing can hold one back, and nothing repeats.
 * A follow-on of a conversation's choice is the same conversation's next part.
 */
function followOnErrors(content: Content): string[] {
  const out: string[] = [];
  const byParent = new Map<string, string>();
  for (const st of content.storylets.values()) {
    if (st.continues === null) continue;
    const at = `${st.source}:${st.id}`;
    const { storylet: pid, choice } = st.continues;
    const parent = content.storylets.get(pid);
    if (parent === undefined) {
      out.push(`${at}: continues ${pid}, which isn't a storylet`);
      continue;
    }
    if (!parent.choices.some((c) => c.id === choice)) {
      out.push(`${at}: continues ${pid}/${choice}, but ${pid} has no choice ${choice}`);
      continue;
    }
    const key = `${pid}/${choice}`;
    const other = byParent.get(key);
    if (other !== undefined) out.push(`${at}: ${other} already continues ${key}`);
    byParent.set(key, st.id);
    if (parent.game !== st.game) {
      out.push(`${at}: a follow-on is in its parent's game (${pid} is ${parent.game})`);
    }
    if (parent.repeatable || st.repeatable) {
      out.push(`${at}: a follow-on and its parent fire once, so neither may repeat`);
    }
    if (!isAlways(st.requires)) {
      out.push(`${at}: a follow-on has no requires (its traits add some)`);
    }
    if (st.choices.length && st.choices.every((c) => !isAlways(c.requires))) {
      out.push(
        `${at}: a follow-on fires straight after its parent's choice, so one of its choices must have no requires`,
      );
    }
    if (st.outcomes.length) out.push(`${at}: a follow-on has choices, not outcomes`);
    // No cycle: the chain of parents must end.
    const chain = new Set([st.id]);
    for (let p = parent; p.continues !== null;) {
      if (chain.has(p.id)) {
        out.push(`${at}: its chain of continues: comes back to ${p.id}`);
        break;
      }
      chain.add(p.id);
      const next = content.storylets.get(p.continues.storylet);
      if (next === undefined) break;
      p = next;
    }
    out.push(...stitchErrors(parent, st, at));
  }
  return out;
}

/** A conversation's follow-on is its next part: the same owner and speakers, no start. */
function stitchErrors(parent: Storylet, st: Storylet, at: string): string[] {
  const conv = (s: Storylet): ConversationScene | null =>
    s.scene !== null && 'conversation' in s.scene ? s.scene.conversation : null;
  const mine = conv(st);
  const theirs = conv(parent);
  if (mine === null && theirs === null) return [];
  if (mine === null || theirs === null) {
    return [`${at}: a follow-on has a conversation exactly when the storylet it continues does`];
  }
  const out: string[] = [];
  if (
    mine.with !== theirs.with ||
    JSON.stringify(mine.speakers) !== JSON.stringify(theirs.speakers)
  ) {
    out.push(`${at}: a conversation's follow-on has its parent's with: and speakers:`);
  }
  if (ownEffects(st).length) {
    out.push(
      `${at}: a conversation's follow-on has no start to write effects of its own; give them to ${parent.id}'s choice`,
    );
  }
  return out;
}

/**
 * A conversation's checks, each of which the game makes on a node, so each must lower to one
 * bool or one conditional (`scenecheck.ts`): every line's `if:`, every investigate reply's,
 * and every choice's `requires`, which its reply checks.
 */
function checkErrors(content: Content, st: Storylet, at: string): string[] {
  if (st.scene === null || !('conversation' in st.scene)) return [];
  const scene = st.scene.conversation;
  const out: string[] = [];
  const check = (n: Node | null, what: string): void => {
    if (n === null) return;
    const c = sceneCheck(content, st.game, n);
    if (typeof c === 'string') out.push(`${at}: ${what} ${c}`);
  };
  const steps = (ss: readonly ConversationStep[], where: string): void => {
    ss.forEach((s, i) => {
      for (const [j, l] of variantsOf(s).entries()) {
        const variant = 'oneOf' in s ? ` variant ${j + 1}` : '';
        check(l.if, `${where}line ${i + 1}${variant}'s if:`);
      }
    });
  };
  steps(scene.lines, '');
  for (const rp of scene.replies) {
    steps(rp.then, `reply ${rp.key}: then: `);
    check(rp.if, `reply ${rp.key}'s if:`);
  }
  for (const c of st.choices) {
    if (!isAlways(c.requires)) check(c.requires, `choice ${c.id}'s requires, its reply's check:`);
  }
  return out;
}

function conjunctsOf(n: Node, content: Content, seen = new Set<string>()): Node[] {
  if (n.op === '&&') {
    return [...conjunctsOf(n.left, content, seen), ...conjunctsOf(n.right, content, seen)];
  }
  if (n.op === 'name' && !seen.has(n.name)) {
    const c = content.conditions.get(n.name);
    if (c !== undefined) return conjunctsOf(c.code, content, new Set([...seen, n.name]));
  }
  return [n];
}

/**
 * A `party:` speaker: its variable is the storylet's game's in-party bool, and the storylet
 * requires it, since a speaker who isn't there may end the conversation.
 */
function partyErrors(content: Content, st: Storylet, target: string, at: string): string[] {
  const v = content.vars.get(target);
  const path = v?.path ?? '';
  if (
    v === undefined ||
    v.type !== 'bool' ||
    !IN_PARTY_PATH.test(path) ||
    !path.startsWith(`${st.game}:`)
  ) {
    return [
      `${at}: party: ${target} must be a ${st.game} bool bound to Utility.Henchmen.In_Party.<name>`,
    ];
  }
  const required = conjunctsOf(st.requires, content).some(
    (c) => c.op === 'name' && c.name === target,
  );
  return required
    ? []
    : [`${at}: party: ${target} must be one of the storylet's requires, joined with &&`];
}
