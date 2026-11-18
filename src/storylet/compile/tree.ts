/**
 * The tree the compiler works on: the compilable subset (docs/compiling.md), with each
 * literal's kind kept. `expr.ts` reads `1.0` as `1`, but LE3's compiled conditionals store
 * int and float literals differently, so the kind has to survive a round trip.
 *
 * Plot variables are canonical refs (`me1.bool.3021`). Each game's dialect module turns
 * them into that game's local ids and back through an `IdMap`.
 */
import type { Catalog } from '../../meplot/catalog.ts';
import { lit } from '../expr.ts';
import type { Node } from '../expr.ts';

export type PlotType = 'bool' | 'int' | 'float';

export type CmpOp = '==' | '!=' | '<' | '<=' | '>' | '>=';
export type TreeOp = '&&' | '||' | CmpOp | '+' | '*';

export type Tree =
  | { readonly k: 'var'; readonly ref: string; readonly type: PlotType }
  | { readonly k: 'arg' }
  | { readonly k: 'lit'; readonly type: PlotType; readonly value: number | boolean }
  | { readonly k: 'not'; readonly arg: Tree }
  | { readonly k: 'bin'; readonly op: TreeOp; readonly left: Tree; readonly right: Tree };

export class CompileError extends Error {}

export const CMP_OPS: ReadonlySet<string> = new Set(['==', '!=', '<', '<=', '>', '>=']);

/** A game's plot ids, as seen from canonical refs. */
export interface IdMap {
  /** The content game prefix: me1, me2 or me3. */
  readonly game: string;
  /** The canonical ref of the game's plot variable `id`, or undefined if it has none. */
  ref(type: PlotType, id: number): string | undefined;
  /** The game's plot id for a canonical ref, or undefined if the game doesn't hold it. */
  id(ref: string): number | undefined;
}

/**
 * Plot ids through the catalog: the game's element at that id, then its canonical ref.
 * Never by arithmetic: some LE3-native ids sit at 10000 plus an ME1 id
 * (`me3.bool.17662` is not `me1.bool.7662`).
 */
export function catalogIdMap(catalog: Catalog, game: string): IdMap {
  return {
    game,
    ref: (type, id) => {
      const local = `${game}.${type}.${id}`;
      return catalog.get(local) === undefined ? undefined : catalog.canonical(local);
    },
    id : (ref) => catalog.localId(ref, game)?.plotId,
  };
}

/** The type of a raw or canonical ref, from its middle part. */
export function refType(ref: string): PlotType | undefined {
  const t = ref.split('.')[1];
  return t === 'bool' || t === 'int' || t === 'float' ? t : undefined;
}

/** The type a subtree evaluates to. */
export function typeOf(t: Tree): PlotType {
  switch (t.k) {
    case 'var':
    case 'lit':
      return t.type;
    case 'arg':
      return 'int';
    case 'not':
      return 'bool';
    case 'bin':
      if (t.op === '+' || t.op === '*') {
        return typeOf(t.left) === 'float' || typeOf(t.right) === 'float' ? 'float' : 'int';
      }
      return 'bool';
  }
}

/** To the expression language, for evaluation and for printing in the content's form. */
export function toExpr(t: Tree): Node {
  switch (t.k) {
    case 'var':
      return { op: 'name', name: t.ref };
    case 'arg':
      return { op: 'name', name: 'argument' };
    case 'lit':
      return lit(t.value);
    case 'not':
      return { op: 'not', arg: toExpr(t.arg) };
    case 'bin':
      return { op: t.op, left: toExpr(t.left), right: toExpr(t.right) };
  }
}

const RAW_REF = /^me[123]\.(bool|int|float)\.\d+$/;

/** Whether an expression reads a float plot variable. */
function readsFloat(n: Node): boolean {
  switch (n.op) {
    case 'name':
      return RAW_REF.exec(n.name)?.[1] === 'float';
    case 'lit':
    case 'call':
    case '?:':
      return false;
    case 'not':
    case 'neg':
      return readsFloat(n.arg);
    default:
      return readsFloat(n.left) || readsFloat(n.right);
  }
}

/**
 * From the expression language: a lifted condition's code, whose leaves are raw refs,
 * `argument` and literals. A literal compared with a variable takes that variable's kind
 * (bools and ints are ints, floats are floats); elsewhere it is an int unless it has a
 * fraction. `canonical` maps a raw ref to its canonical ref.
 */
export function fromExpr(node: Node, canonical: (ref: string) => string): Tree {
  const conv = (n: Node, kindHint: PlotType | null): Tree => {
    switch (n.op) {
      case 'name': {
        if (n.name === 'argument') return { k: 'arg' };
        const m = RAW_REF.exec(n.name);
        if (m === null) {
          throw new CompileError(`${n.name}: only raw plot refs and argument can be compiled`);
        }
        return { k: 'var', ref: canonical(n.name), type: m[1] as PlotType };
      }
      case 'lit': {
        const v = n.value;
        if (typeof v === 'boolean') return { k: 'lit', type: 'bool', value: v };
        if (typeof v !== 'number') throw new CompileError(`${JSON.stringify(v)} can't be compiled`);
        const type: PlotType =
          kindHint === 'float' || (kindHint === null && !Number.isInteger(v)) ? 'float' : 'int';
        return { k: 'lit', type, value: v };
      }
      case 'neg':
        if (n.arg.op === 'lit' && typeof n.arg.value === 'number') {
          return conv(lit(-n.arg.value), kindHint);
        }
        throw new CompileError('only literals can be negated');
      case 'not':
        return { k: 'not', arg: conv(n.arg, null) };
      case '&&':
      case '||':
        return { k: 'bin', op: n.op, left: conv(n.left, null), right: conv(n.right, null) };
      case '==':
      case '!=':
      case '<':
      case '<=':
      case '>':
      case '>=': {
        // A literal takes the kind of the plot variable on the other side, if there is one.
        const hint = (other: Node): PlotType | null => {
          if (other.op !== 'name') return null;
          const m = RAW_REF.exec(other.name);
          const t = m === null ? null : (m[1] as PlotType);
          return t === 'float' ? 'float' : t === null ? null : 'int';
        };
        return {
          k    : 'bin',
          op   : n.op,
          left : conv(n.left, hint(n.right)),
          right: conv(n.right, hint(n.left)),
        };
      }
      case '+':
      case '*': {
        // In arithmetic, a literal beside a float is a float: `(1.0 + me3.float.10065)`.
        const hint = (other: Node): PlotType | null => (readsFloat(other) ? 'float' : kindHint);
        return {
          k    : 'bin',
          op   : n.op,
          left : conv(n.left, hint(n.right)),
          right: conv(n.right, hint(n.left)),
        };
      }
      default:
        throw new CompileError(`${n.op} can't be compiled`);
    }
  };
  return conv(node, null);
}

/** Plot variables read, as canonical refs. */
export function refsOf(t: Tree, out: Set<string> = new Set()): Set<string> {
  if (t.k === 'var') out.add(t.ref);
  else if (t.k === 'not') refsOf(t.arg, out);
  else if (t.k === 'bin') {
    refsOf(t.left, out);
    refsOf(t.right, out);
  }
  return out;
}

export function usesArgument(t: Tree): boolean {
  if (t.k === 'arg') return true;
  if (t.k === 'not') return usesArgument(t.arg);
  if (t.k === 'bin') return usesArgument(t.left) || usesArgument(t.right);
  return false;
}
