/**
 * LE1 and LE2 conditionals: UnrealScript functions `F<id>` in a BioAutoConditionals class,
 * as Legendary Explorer decompiles them and as Mod Manager's Plot Manager Sync compiles
 * them from a `.pmu` file.
 *
 *     public function bool F738(BioWorldInfo bioWorld, int Argument)
 *     {
 *         local BioGlobalVariableTable gv;
 *
 *         gv = bioWorld.GetGlobalVariables();
 *         return gv.GetBool(313) == FALSE && gv.GetInt(23) >= 5;
 *     }
 *
 * The parser reads the subset only: one `return`, plot reads through `gv`, `Argument`,
 * literals, `!`, `&&`, `||` and comparisons. Engine calls such as `bioWorld.GetXPLevel()`
 * are reported, not guessed. The emitter writes what the decompiler writes, so
 * `emitFunction(parseFunction(text))` gives `text` back for every function in the subset.
 */
import { CMP_OPS, CompileError } from './tree.ts';
import type { CmpOp, IdMap, PlotType, Tree } from './tree.ts';

const GETTERS: Readonly<Record<string, PlotType>> = {
  GetBool : 'bool',
  GetInt  : 'int',
  GetFloat: 'float',
};
const GETTER_OF: Readonly<Record<PlotType, string>> = {
  bool : 'GetBool',
  int  : 'GetInt',
  float: 'GetFloat',
};

const HEADER = /^public function bool F(\d+)\(BioWorldInfo bioWorld, int Argument\)\s*\{/;
const PREAMBLE = 'local BioGlobalVariableTable gv;';

type Tok = { readonly t: 'id' | 'num' | 'op' | 'str'; readonly v: string };

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  const re =
    /\s*(?:([A-Za-z_][A-Za-z_0-9]*)|(\d+\.\d+|\d+)|('[^']*')|(&&|\|\||==|!=|<=|>=|[<>!().,;]))/y;
  let i = 0;
  while (i < src.length) {
    if (/^\s*$/.test(src.slice(i))) break;
    re.lastIndex = i;
    const m = re.exec(src);
    if (m === null) throw new CompileError(`can't read ${JSON.stringify(src.slice(i, i + 20))}`);
    if (m[1] !== undefined) out.push({ t: 'id', v: m[1] });
    else if (m[2] !== undefined) out.push({ t: 'num', v: m[2] });
    else if (m[3] !== undefined) out.push({ t: 'str', v: m[3] });
    else out.push({ t: 'op', v: m[4]! });
    i = re.lastIndex;
  }
  return out;
}

/** A parsed conditional function: its id and the expression it returns. */
export interface UnrealFunction {
  readonly id: number;
  readonly body: Tree;
}

/** Parse a decompiled `F<id>` function. */
export function parseFunction(text: string, ids: IdMap): UnrealFunction {
  const header = HEADER.exec(text.trim());
  if (header === null) throw new CompileError('not a conditional function header');
  const ret = /\breturn\b([\s\S]*);\s*\}\s*$/.exec(text);
  if (ret === null) throw new CompileError('no return statement');
  const before = text.slice(header[0].length, ret.index).replace(/\s+/g, ' ').trim();
  if (before !== '' && before !== `${PREAMBLE} gv = bioWorld.GetGlobalVariables();`) {
    throw new CompileError(`statements other than return: ${before}`);
  }
  return { id: Number(header[1]), body: parseExpr(ret[1]!, ids) };
}

/** Parse the expression of a `return` statement. */
export function parseExpr(src: string, ids: IdMap): Tree {
  const toks = tokenize(src);
  let pos = 0;
  const peek = (): Tok | undefined => toks[pos];
  const isOp = (v: string): boolean => peek()?.t === 'op' && peek()?.v === v;
  const expect = (v: string): void => {
    if (!isOp(v)) throw new CompileError(`expected ${v} at ${describe(peek())}`);
    pos++;
  };

  const binary = (op: '&&' | '||', next: () => Tree) => (): Tree => {
    let left = next();
    while (isOp(op)) {
      pos++;
      left = { k: 'bin', op, left, right: next() };
    }
    return left;
  };

  const primary = (): Tree => {
    const tok = peek();
    if (tok === undefined) throw new CompileError('unexpected end of expression');
    pos++;
    if (tok.t === 'op' && tok.v === '(') {
      const inner = or();
      expect(')');
      return inner;
    }
    if (tok.t === 'num') {
      const isFloat = tok.v.includes('.');
      return { k: 'lit', type: isFloat ? 'float' : 'int', value: Number(tok.v) };
    }
    if (tok.t === 'id') {
      if (tok.v === 'TRUE' || tok.v === 'FALSE') {
        return { k: 'lit', type: 'bool', value: tok.v === 'TRUE' };
      }
      if (tok.v === 'Argument') return { k: 'arg' };
      if (tok.v === 'gv' && isOp('.')) {
        pos++;
        const getter = peek();
        const type = getter?.t === 'id' ? GETTERS[getter.v] : undefined;
        if (type === undefined) {
          throw new CompileError(`gv.${getter?.v ?? '?'} is outside the subset`);
        }
        pos++;
        expect('(');
        const idTok = peek();
        if (idTok?.t !== 'num' || idTok.v.includes('.')) {
          throw new CompileError('expected a plot id');
        }
        pos++;
        expect(')');
        const id = Number(idTok.v);
        const ref = ids.ref(type, id);
        if (ref === undefined) throw new CompileError(`${ids.game} has no ${type} ${id}`);
        return { k: 'var', ref, type };
      }
      throw new CompileError(
        `${tok.v}${isOp('.') ? '.' : ''}… is outside the subset (an engine call?)`,
      );
    }
    throw new CompileError(`unexpected ${describe(tok)}`);
  };

  const unary = (): Tree => {
    if (isOp('!')) {
      pos++;
      return { k: 'not', arg: unary() };
    }
    return primary();
  };

  const cmp = (): Tree => {
    let left = unary();
    for (;;) {
      const tok = peek();
      if (tok?.t !== 'op' || !CMP_OPS.has(tok.v)) return left;
      pos++;
      left = { k: 'bin', op: tok.v as CmpOp, left, right: unary() };
    }
  };

  const and = binary('&&', cmp);
  const or = binary('||', and);

  const tree = or();
  if (pos !== toks.length) throw new CompileError(`unexpected ${describe(peek())}`);
  return tree;
}

function describe(tok: Tok | undefined): string {
  return tok === undefined ? 'end of expression' : JSON.stringify(tok.v);
}

/** Binding strength, as UnrealScript parses: || loosest, then &&, comparisons, unary. */
function prec(t: Tree): number {
  if (t.k !== 'bin') return 4;
  if (t.op === '||') return 1;
  if (t.op === '&&') return 2;
  if (CMP_OPS.has(t.op)) return 3;
  throw new CompileError(`LE1 and LE2 have no arithmetic (${t.op})`);
}

function literal(t: Extract<Tree, { k: 'lit' }>): string {
  if (t.type === 'bool') return t.value === true ? 'TRUE' : 'FALSE';
  const v = Number(t.value);
  if (t.type === 'float' && Number.isInteger(v)) return v.toFixed(1);
  return String(v);
}

/** The expression as the decompiler prints it: the fewest parentheses that keep the tree. */
export function emitExpr(t: Tree, ids: IdMap): string {
  switch (t.k) {
    case 'var': {
      const id = ids.id(t.ref);
      if (id === undefined) throw new CompileError(`${ids.game} doesn't hold ${t.ref}`);
      return `gv.${GETTER_OF[t.type]}(${id})`;
    }
    case 'arg':
      return 'Argument';
    case 'lit':
      return literal(t);
    case 'not': {
      const inner = emitExpr(t.arg, ids);
      return t.arg.k === 'bin' ? `!(${inner})` : `!${inner}`;
    }
    case 'bin': {
      const p = prec(t);
      const l = emitExpr(t.left, ids);
      const r = emitExpr(t.right, ids);
      const left = prec(t.left) < p ? `(${l})` : l;
      const right = prec(t.right) <= p ? `(${r})` : r;
      return `${left} ${t.op} ${right}`;
    }
  }
}

function readsPlot(t: Tree): boolean {
  if (t.k === 'var') return true;
  if (t.k === 'not') return readsPlot(t.arg);
  if (t.k === 'bin') return readsPlot(t.left) || readsPlot(t.right);
  return false;
}

/** A whole `F<id>` function, with the `gv` preamble only when plot variables are read. */
export function emitFunction(id: number, body: Tree, ids: IdMap): string {
  const lines = [`public function bool F${id}(BioWorldInfo bioWorld, int Argument)`, '{'];
  if (readsPlot(body)) {
    lines.push(`    ${PREAMBLE}`, '    ', '    gv = bioWorld.GetGlobalVariables();');
  }
  lines.push(`    return ${emitExpr(body, ids)};`, '}');
  return lines.join('\n');
}
