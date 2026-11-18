/**
 * LE3 conditionals: entries of a `.cnd` file, in the text syntax Legendary Explorer's
 * conditionals compiler reads and its decompiler prints.
 *
 *     ((plot.bools[13021] == Bool false) && (plot.ints[10173] > i0) && (plot.ints[10296] == a-1))
 *
 * - Leaves are `plot.bools[n]`, `plot.ints[n]` and `plot.floats[n]`, the literals
 *   `Bool true`, `i5` and `f5`, and `a-1` for the conditional's argument.
 * - Every operator group is parenthesized. A chain of one operator is one group:
 *   `(a && b && c)`.
 * - The game's own conditionals use bare bools (`(plot.bools[1] || plot.bools[2])`) but
 *   never `!`. The emitter pushes `!` inward until it reaches a comparison or a bool,
 *   which becomes `x == Bool false`.
 *
 * `emit(parse(text))` gives `text` back for every conditional in the subset.
 */
import { CMP_OPS, CompileError } from './tree.ts';
import type { CmpOp, IdMap, PlotType, Tree, TreeOp } from './tree.ts';

const ARRAYS: Readonly<Record<string, PlotType>> = { bools: 'bool', ints: 'int', floats: 'float' };
const ARRAY_OF: Readonly<Record<PlotType, string>> = {
  bool : 'bools',
  int  : 'ints',
  float: 'floats',
};

type Tok = {
  readonly t: 'var' | 'lit' | 'arg' | 'op' | 'id';
  readonly v: string;
  readonly type?: PlotType;
};

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  const re =
    /\s*(?:plot\.(bools|ints|floats)\[(\d+)\]|Bool (true|false)|([if])(-?\d+(?:\.\d+)?)\b|(a-1)\b|(&&|\|\||==|!=|<=|>=|[<>!()+*])|([A-Za-z_][A-Za-z_0-9.]*))/y;
  let i = 0;
  while (i < src.length) {
    if (/^\s*$/.test(src.slice(i))) break;
    re.lastIndex = i;
    const m = re.exec(src);
    if (m === null) throw new CompileError(`can't read ${JSON.stringify(src.slice(i, i + 20))}`);
    if (m[1] !== undefined) out.push({ t: 'var', v: m[2]!, type: ARRAYS[m[1]]! });
    else if (m[3] !== undefined) out.push({ t: 'lit', v: m[3], type: 'bool' });
    else if (m[4] !== undefined) {
      out.push({ t: 'lit', v: m[5]!, type: m[4] === 'i' ? 'int' : 'float' });
    } else if (m[6] !== undefined) out.push({ t: 'arg', v: m[6] });
    else if (m[7] !== undefined) out.push({ t: 'op', v: m[7] });
    else out.push({ t: 'id', v: m[8]! });
    i = re.lastIndex;
  }
  return out;
}

const LEVELS: readonly (readonly string[])[] = [['||'], ['&&'], [...CMP_OPS], ['+'], ['*']];

/** Parse one `.cnd` entry's text. */
export function parse(src: string, ids: IdMap): Tree {
  const toks = tokenize(src);
  let pos = 0;
  const peek = (): Tok | undefined => toks[pos];
  const opAt = (ops: readonly string[]): string | undefined => {
    const tok = peek();
    return tok?.t === 'op' && ops.includes(tok.v) ? tok.v : undefined;
  };

  const level = (n: number): Tree => {
    if (n === LEVELS.length) return unary();
    let left = level(n + 1);
    for (let op = opAt(LEVELS[n]!); op !== undefined; op = opAt(LEVELS[n]!)) {
      pos++;
      left = { k: 'bin', op: op as TreeOp, left, right: level(n + 1) };
    }
    return left;
  };

  const unary = (): Tree => {
    const tok = peek();
    if (tok === undefined) throw new CompileError('unexpected end of expression');
    pos++;
    switch (tok.t) {
      case 'op':
        if (tok.v === '!') return { k: 'not', arg: unary() };
        if (tok.v === '(') {
          const inner = level(0);
          if (opAt([')']) === undefined) throw new CompileError('expected )');
          pos++;
          return inner;
        }
        throw new CompileError(`unexpected ${tok.v}`);
      case 'var': {
        const id = Number(tok.v);
        const ref = ids.ref(tok.type!, id);
        if (ref === undefined) throw new CompileError(`${ids.game} has no ${tok.type!} ${id}`);
        return { k: 'var', ref, type: tok.type! };
      }
      case 'lit':
        return {
          k    : 'lit',
          type : tok.type!,
          value: tok.type === 'bool' ? tok.v === 'true' : Number(tok.v),
        };
      case 'arg':
        return { k: 'arg' };
      case 'id':
        throw new CompileError(`${tok.v} is outside the subset (an engine function?)`);
    }
  };

  const tree = level(0);
  if (pos !== toks.length) throw new CompileError(`unexpected ${peek()?.v ?? 'end'}`);
  return tree;
}

const CHAINS: ReadonlySet<string> = new Set(['&&', '||', '+', '*']);

const FLIP: Readonly<Record<CmpOp, CmpOp>> = {
  '==': '!=',
  '!=': '==',
  '<' : '>=',
  '>=': '<',
  '>' : '<=',
  '<=': '>',
};

const isBoolValued = (t: Tree): boolean =>
  (t.k === 'var' && t.type === 'bool') || (t.k === 'lit' && t.type === 'bool');

/**
 * Rewrite `!` into the forms LE3's own conditionals use: pushed inward (De Morgan, flipped
 * comparisons) until it reaches a bool, which becomes `x == Bool false`.
 */
export function lowerNegation(t: Tree, negate = false): Tree {
  switch (t.k) {
    case 'not':
      return lowerNegation(t.arg, !negate);
    case 'var':
    case 'lit':
    case 'arg':
      if (!negate) return t;
      if (t.k === 'lit' && t.type === 'bool') return { ...t, value: t.value !== true };
      if (!isBoolValued(t)) throw new CompileError('! applied to a number');
      return { k: 'bin', op: '==', left: t, right: { k: 'lit', type: 'bool', value: false } };
    case 'bin':
      if (t.op === '&&' || t.op === '||') {
        const op = negate === (t.op === '&&') ? '||' : '&&';
        return {
          k: 'bin',
          op,
          left : lowerNegation(t.left, negate),
          right: lowerNegation(t.right, negate),
        };
      }
      if (CMP_OPS.has(t.op)) {
        const op = negate ? FLIP[t.op as CmpOp] : t.op;
        // Operands of a comparison are values, not truth tests: keep bare bools there.
        return { k: 'bin', op, left: t.left, right: t.right };
      }
      if (negate) throw new CompileError('! applied to a number');
      return t;
  }
}

function operands(t: Tree, op: string): Tree[] {
  return t.k === 'bin' && t.op === op ? [...operands(t.left, op), ...operands(t.right, op)] : [t];
}

function literal(t: Extract<Tree, { k: 'lit' }>): string {
  if (t.type === 'bool') return t.value === true ? 'Bool true' : 'Bool false';
  return `${t.type === 'int' ? 'i' : 'f'}${Number(t.value)}`;
}

/** An entry's text, as the decompiler prints it. Run `lowerNegation` first. */
export function emit(t: Tree, ids: IdMap): string {
  switch (t.k) {
    case 'var': {
      const id = ids.id(t.ref);
      if (id === undefined) throw new CompileError(`${ids.game} doesn't hold ${t.ref}`);
      return `plot.${ARRAY_OF[t.type]}[${id}]`;
    }
    case 'arg':
      return 'a-1';
    case 'lit':
      return literal(t);
    case 'not':
      throw new CompileError('LE3 conditionals have no !; lower negation first');
    case 'bin': {
      const parts = CHAINS.has(t.op) ? operands(t, t.op) : [t.left, t.right];
      return `(${parts.map((p) => emit(p, ids)).join(` ${t.op} `)})`;
    }
  }
}

/** Emit a conditional for LE3: negation lowered, then printed. */
export function emitConditional(t: Tree, ids: IdMap): string {
  return emit(lowerNegation(t), ids);
}
