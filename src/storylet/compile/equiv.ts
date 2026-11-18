/**
 * Whether two conditionals mean the same thing: a lifted condition's code against the code
 * the game runs.
 *
 * 1. Structurally: both trees are normalized (`x == true` to `x`, `x == false` and `!` on a
 *    comparison folded, literals on the right, `&&`, `||`, `+` and `*` flattened and
 *    sorted) and compared. Equal trees mean equal conditionals.
 * 2. Otherwise by evaluation over the variables both read, with `argument` as an int:
 *    every bool assignment, and each number at the literals it is compared with and one
 *    either side. When every comparison is between a variable and a literal and nothing
 *    had to be sampled, agreement everywhere is a proof. Otherwise it is only evidence,
 *    and the result says "unproven".
 */
import { evaluate } from '../expr.ts';
import { CMP_OPS, toExpr } from './tree.ts';
import type { CmpOp, Tree } from './tree.ts';

export type Verdict = 'same' | 'equivalent' | 'unproven' | 'different';

export interface Comparison {
  readonly verdict: Verdict;
  /** For `different`: a state where the two disagree, as `ref=value` pairs. */
  readonly counterexample?: string;
  /** Literals whose int/float kind differs between the two trees, though the values match. */
  readonly kindMismatch: boolean;
  readonly note?: string;
}

const MIRROR: Readonly<Record<CmpOp, CmpOp>> = {
  '==': '==',
  '!=': '!=',
  '<' : '>',
  '>' : '<',
  '<=': '>=',
  '>=': '<=',
};
const NEGATE: Readonly<Record<CmpOp, CmpOp>> = {
  '==': '!=',
  '!=': '==',
  '<' : '>=',
  '>=': '<',
  '>' : '<=',
  '<=': '>',
};

const isLit = (t: Tree): t is Extract<Tree, { k: 'lit' }> => t.k === 'lit';

/** A normalized tree, printed. `withKinds` keeps the int/float kind of literals. */
export function normalForm(t: Tree, withKinds = false): string {
  const show = (n: Tree): string => {
    switch (n.k) {
      case 'var':
        return n.ref;
      case 'arg':
        return 'argument';
      case 'lit':
        if (n.type === 'bool') return String(n.value);
        return withKinds
          ? `${n.type === 'float' ? 'f' : 'i'}${Number(n.value)}`
          : String(Number(n.value));
      case 'not':
        return `!(${show(n.arg)})`;
      case 'bin': {
        if (n.op === '&&' || n.op === '||' || n.op === '+' || n.op === '*') {
          const parts = flatten(n, n.op).map(show).sort();
          return `(${parts.join(` ${n.op} `)})`;
        }
        return `(${show(n.left)} ${n.op} ${show(n.right)})`;
      }
    }
  };
  return show(normalize(t));
}

function flatten(t: Tree, op: string): Tree[] {
  return t.k === 'bin' && t.op === op ? [...flatten(t.left, op), ...flatten(t.right, op)] : [t];
}

/** Fold bool comparisons and negations, and put literals on the right. */
export function normalize(t: Tree): Tree {
  switch (t.k) {
    case 'not': {
      const a = normalize(t.arg);
      if (a.k === 'not') return a.arg;
      if (a.k === 'bin' && CMP_OPS.has(a.op)) return { ...a, op: NEGATE[a.op as CmpOp] };
      if (isLit(a) && a.type === 'bool') return { ...a, value: a.value !== true };
      return { k: 'not', arg: a };
    }
    case 'bin': {
      let l = normalize(t.left);
      let r = normalize(t.right);
      if (!CMP_OPS.has(t.op)) return { k: 'bin', op: t.op, left: l, right: r };
      let op = t.op as CmpOp;
      if (isLit(l) && !isLit(r)) {
        [l, r] = [r, l];
        op = MIRROR[op];
      }
      if (isLit(r) && r.type === 'bool' && (op === '==' || op === '!=')) {
        const positive = (op === '==') === r.value;
        return positive ? l : normalize({ k: 'not', arg: l });
      }
      return { k: 'bin', op, left: l, right: r };
    }
    default:
      return t;
  }
}

type Leaf = { readonly name: string; readonly type: 'bool' | 'number' };

function leaves(t: Tree, out: Map<string, Leaf>): void {
  if (t.k === 'var') out.set(t.ref, { name: t.ref, type: t.type === 'bool' ? 'bool' : 'number' });
  else if (t.k === 'arg') out.set('argument', { name: 'argument', type: 'number' });
  else if (t.k === 'not') leaves(t.arg, out);
  else if (t.k === 'bin') {
    leaves(t.left, out);
    leaves(t.right, out);
  }
}

/**
 * Candidate values for each number, from the literals it is compared with. Returns
 * whether every comparison is a number against a literal, which makes the candidates
 * complete.
 */
function numberCandidates(t: Tree, out: Map<string, Set<number>>): boolean {
  if (t.k === 'not') return numberCandidates(t.arg, out);
  if (t.k !== 'bin') return true;
  const sub = numberCandidates(t.left, out) && numberCandidates(t.right, out);
  if (!CMP_OPS.has(t.op)) return t.op === '&&' || t.op === '||' ? sub : false;
  const name = (n: Tree): string | null =>
    n.k === 'var' ? n.ref : n.k === 'arg' ? 'argument' : null;
  const [l, r] = [t.left, t.right];
  const pair: [string | null, Extract<Tree, { k: 'lit' }>] | null = isLit(r)
    ? [name(l), r]
    : isLit(l)
      ? [name(r), l]
      : null;
  if (pair === null || pair[0] === null) return false;
  const [n, litNode] = pair;
  if (litNode.type === 'bool') return sub;
  const v = Number(litNode.value);
  const set = out.get(n) ?? new Set<number>();
  for (const x of [v - 1, v, v + 1]) set.add(x);
  out.set(n, set);
  return sub;
}

const EXHAUSTIVE_LIMIT = 1 << 16;
const SAMPLES = 20000;

/** Compare two conditionals. */
export function compare(a: Tree, b: Tree): Comparison {
  const kindMismatch =
    normalForm(a) === normalForm(b) && normalForm(a, true) !== normalForm(b, true);
  if (normalForm(a) === normalForm(b)) return { verdict: 'same', kindMismatch };

  const vars = new Map<string, Leaf>();
  leaves(a, vars);
  leaves(b, vars);
  const cands = new Map<string, Set<number>>();
  const completeA = numberCandidates(a, cands);
  const completeB = numberCandidates(b, cands);

  const domains: [string, readonly (boolean | number)[]][] = [...vars.values()].map((leaf) => {
    if (leaf.type === 'bool') return [leaf.name, [false, true]];
    const c = cands.get(leaf.name) ?? new Set<number>();
    c.add(0);
    return [leaf.name, [...c].sort((x, y) => x - y)];
  });
  const total = domains.reduce((n, [, d]) => n * d.length, 1);
  const exhaustive = total <= EXHAUSTIVE_LIMIT;

  const ea = toExpr(a);
  const eb = toExpr(b);
  const check = (state: Map<string, boolean | number>): string | null => {
    const env = (n: string): boolean | number => {
      const v = state.get(n);
      if (v === undefined) throw new Error(`no value for ${n}`);
      return v;
    };
    const ra = Boolean(evaluate(ea, env));
    const rb = Boolean(evaluate(eb, env));
    return ra === rb ? null : [...state].map(([k, v]) => `${k}=${String(v)}`).join(' ');
  };

  let random = 0x9e3779b9;
  const next = (n: number): number => {
    random = (Math.imul(random ^ (random >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0;
    return random % n;
  };
  const runs = exhaustive ? total : SAMPLES;
  for (let i = 0; i < runs; i++) {
    const state = new Map<string, boolean | number>();
    let rest = i;
    for (const [name, dom] of domains) {
      const pick = exhaustive ? rest % dom.length : next(dom.length);
      rest = Math.floor(rest / dom.length);
      state.set(name, dom[pick]!);
    }
    const diff = check(state);
    if (diff !== null) return { verdict: 'different', counterexample: diff, kindMismatch: false };
  }
  if (exhaustive && completeA && completeB) return { verdict: 'equivalent', kindMismatch: false };
  const why = !exhaustive
    ? `sampled ${SAMPLES} of ${total} states`
    : 'compares variables with each other or with arithmetic';
  return { verdict: 'unproven', kindMismatch: false, note: why };
}
