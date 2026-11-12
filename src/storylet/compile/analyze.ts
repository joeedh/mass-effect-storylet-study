/**
 * One pass over an expression, for one target game: what it reads, what type it has, and where
 * it leaves the subset of the language that can be compiled into that game's conditionals.
 *
 * The subset is what the game's own plot-database code uses (see docs/compiling.md):
 *
 * - leaves: bool, int and float literals; plot variables the target game holds; `argument`
 *   inside a parameterized condition;
 * - `!`, `&&`, `||` on bools; `==`, `!=` between two bools or two numbers; `<`, `<=`, `>`, `>=`
 *   between numbers;
 * - LE3 only: `+` and `*` on numbers, and negative literals.
 *
 * BioWare's conditionals never call each other, so named conditions are inlined: a reference is
 * in the subset if the body is, checked under the caller's target game.
 */
import type { Catalog } from '../../meplot/catalog.ts';
import { idArg, show } from '../expr.ts';
import type { Call, Node } from '../expr.ts';
import { GAME_INDEX } from '../model.ts';
import type { ConditionDecl, Content, VarType } from '../model.ts';

/** Whether `game` holds the plot variable `ref` (a canonical ref). */
export type Holds = (ref: string, game: string) => boolean;

/**
 * Each game holds its own refs, and LE3 also holds the ME1 and ME2 tables. An approximation for
 * when the catalog isn't loaded: LE3 has no copy of 418 of ME1's 4,513 variables.
 */
export const prefixHolds: Holds = (ref, game) => {
  const owner = ref.split('.')[0];
  return owner === game || (game === 'me3' && (owner === 'me1' || owner === 'me2'));
};

export function catalogHolds(catalog: Catalog): Holds {
  return (ref, game) => catalog.localId(ref, game) !== undefined;
}

export type Type = 'bool' | 'number' | 'string' | 'unknown';

export interface Violation {
  readonly reason: string;
  /** The named conditions inlined on the way to it, outermost first. */
  readonly via: readonly string[];
}

export interface Analysis {
  /** Plot variables (canonical refs) the target game holds. */
  readonly plot: ReadonlySet<string>;
  /** Plot variables (canonical refs) the target game doesn't hold. */
  readonly crossGame: ReadonlySet<string>;
  /** `story.*` variables, by name, including those `total()` sums. */
  readonly story: ReadonlySet<string>;
  /** `seen(...)` and `chose(...)` calls, as source text. */
  readonly history: ReadonlySet<string>;
  /** Lifted conditions called. Their own reads are checked but not listed as inputs. */
  readonly lifted: ReadonlySet<string>;
  readonly type: Type;
  readonly violations: readonly Violation[];
}

export interface Context {
  /** The game the expression would be compiled for; null when it has none. */
  readonly game: string | null;
  readonly holds: Holds;
  /** The storylet whose `requires` this is, to recognize a redundant `seen(self)`. */
  readonly self?: { readonly id: string; readonly repeatable: boolean };
  /** The type the position needs: a bool for conditions, a number for `limit` and `derived`. */
  readonly expect?: 'bool' | 'number';
  /** The expression is the body of a parameterized condition, so `argument` is an int. */
  readonly param?: boolean;
}

/** `me2` -> `LE2`. */
export function le(game: string): string {
  return `LE${game.slice(2)}`;
}

/**
 * The game a named condition would be compiled for: its ref's game, else the game its name starts
 * with (`me2.sm.alive.miranda`), else the folder it was declared in.
 */
export function conditionGame(cond: ConditionDecl): string | null {
  for (const s of [cond.ref, cond.name, cond.source]) {
    const game = s?.split(/[./]/)[0];
    if (game !== undefined && GAME_INDEX.has(game)) return game;
  }
  return null;
}

const RAW_REF = /^(me[123])\.(bool|int|float)\.\d+$/;
const NUMERIC_BUILTINS: ReadonlySet<string> = new Set(['count', 'sum', 'min', 'max', 'abs', 'int']);
const BOOL_BUILTINS: ReadonlySet<string> = new Set(['any', 'all', 'bool']);

function typeOfVar(t: VarType): Type {
  if (t === 'bool') return 'bool';
  return t === 'enum' ? 'string' : 'number';
}

/** Where a type mismatch has already been reported (strings, unknown names), don't repeat it. */
function known(...ts: Type[]): boolean {
  return ts.every((t) => t === 'bool' || t === 'number');
}

export function analyze(content: Content, node: Node, ctx: Context): Analysis {
  const plot = new Set<string>();
  const crossGame = new Set<string>();
  const story = new Set<string>();
  const history = new Set<string>();
  const lifted = new Set<string>();
  const violations: Violation[] = [];
  const reported = new Set<string>();
  const game = ctx.game;
  const arithmetic = game === 'me3';

  // `via`: conditions inlined so far; `inLifted`: inside a lifted body, whose reads are checked
  // but not listed; `param`: inside a parameterized condition, where `argument` is an int.
  const walk = (n: Node, via: readonly string[], inLifted: boolean, param: boolean): Type => {
    const bad = (reason: string): void => {
      const key = JSON.stringify([reason, via]);
      if (reported.has(key)) return;
      reported.add(key);
      violations.push({ reason, via });
    };
    const sub = (x: Node): Type => walk(x, via, inLifted, param);

    const plotVar = (name: string, ref: string, t: VarType): Type => {
      if (ref.startsWith('story.')) {
        if (!inLifted) story.add(name);
        bad(`${name} is a story.* variable, which no game has`);
      } else if (game === null || ctx.holds(ref, game)) {
        if (!inLifted) plot.add(ref);
      } else {
        if (!inLifted) crossGame.add(ref);
        bad(`${le(game)} holds no copy of ${ref === name ? ref : `${name} (${ref})`}`);
      }
      if (t === 'enum') bad(`${name} is an enum; the game's plot state has no strings`);
      return typeOfVar(t);
    };

    const inline = (cond: ConditionDecl, arg: Node | null): Type => {
      if (via.includes(cond.name)) {
        bad(`${cond.name} refers to itself through ${[...via, cond.name].join(' -> ')}`);
        return 'unknown';
      }
      if (cond.ref !== null && !inLifted) lifted.add(cond.name);
      if (cond.takesArgument && arg === null) {
        bad(`${cond.name} takes an argument; call it as ${cond.name}(...)`);
      }
      if (arg !== null) {
        if (!cond.takesArgument) bad(`${cond.name} takes no argument`);
        const at = sub(arg);
        if (known(at) && at !== 'number') bad(`the argument of ${cond.name}() must be an int`);
      }
      const body = walk(
        cond.code,
        [...via, cond.name],
        inLifted || cond.ref !== null,
        cond.takesArgument,
      );
      if (cond.numeric) return body;
      if (known(body) && body !== 'bool') {
        bad(
          `${cond.name} is used as a truth value but its body is a ${body}; the engine coerces it with Python truthiness`,
        );
      }
      return 'bool';
    };

    const call = (c: Call): Type => {
      if (c.fn === 'seen' || c.fn === 'chose') {
        const ids = c.args.map(idArg);
        const self = ctx.self;
        if (
          c.fn === 'seen' &&
          self !== undefined &&
          !self.repeatable &&
          via.length === 0 &&
          ids.length === 1 &&
          ids[0] === self.id
        ) {
          bad(`seen(${self.id}) is redundant: the storylet isn't repeatable, so it fires once`);
          return 'bool';
        }
        if (!inLifted) history.add(show(c));
        bad(`${c.fn}() reads the engine's history, which the game has no variable for`);
        return 'bool';
      }
      if (c.fn === 'total') {
        const tag = idArg(c.args[0]);
        for (const d of content.vars.values()) {
          if (tag !== undefined && d.tags.includes(tag)) plotVar(d.name, d.ref, d.type);
        }
        bad(`total() has no counterpart in the game's conditionals`);
        return 'number';
      }
      const cond = content.conditions.get(c.fn);
      if (cond !== undefined) {
        if (c.args.length !== 1) bad(`${c.fn}() takes one argument`);
        return inline(cond, c.args[0] ?? null);
      }
      for (const a of c.args) sub(a);
      if (NUMERIC_BUILTINS.has(c.fn) || BOOL_BUILTINS.has(c.fn)) {
        bad(`${c.fn}() has no counterpart in the game's conditionals`);
        return NUMERIC_BUILTINS.has(c.fn) ? 'number' : 'bool';
      }
      bad(`unknown function ${c.fn}()`);
      return 'unknown';
    };

    switch (n.op) {
      case 'lit':
        if (typeof n.value === 'string') {
          bad(`"${n.value}" is a string; the game's plot state has no strings`);
          return 'string';
        }
        return typeof n.value === 'boolean' ? 'bool' : 'number';
      case 'name': {
        if (n.name === 'argument' && param) return 'number';
        const cond = content.conditions.get(n.name);
        if (cond !== undefined) return inline(cond, null);
        const decl = content.vars.get(n.name);
        if (decl !== undefined) return plotVar(n.name, decl.ref, decl.type);
        const raw = RAW_REF.exec(n.name);
        if (raw !== null) return plotVar(n.name, n.name, raw[2] as VarType);
        bad(`unknown name ${n.name}`);
        return 'unknown';
      }
      case 'call':
        return call(n);
      case 'not': {
        const t = sub(n.arg);
        if (known(t) && t !== 'bool') bad(`! applied to a number; the game negates only bools`);
        return 'bool';
      }
      case 'neg': {
        const t = sub(n.arg);
        const literal = n.arg.op === 'lit' && typeof n.arg.value === 'number';
        if (!arithmetic) bad(`${game === null ? 'this' : le(game)} has no arithmetic`);
        else if (!literal) bad(`LE3 negates only literals`);
        return t;
      }
      case '?:': {
        sub(n.cond);
        const a = sub(n.then);
        const b = sub(n.else);
        bad(`?: has no counterpart in the game's conditionals`);
        return a === b ? a : 'unknown';
      }
      case '&&':
      case '||': {
        const [a, b] = [sub(n.left), sub(n.right)];
        if (known(a, b) && (a !== 'bool' || b !== 'bool')) {
          bad(`${n.op} on a number uses Python truthiness; the game's ${n.op} takes only bools`);
        }
        return 'bool';
      }
      case '==':
      case '!=': {
        const [a, b] = [sub(n.left), sub(n.right)];
        if (known(a, b) && a !== b) {
          bad(
            `${show(n)} compares a ${a} with a ${b}; Python's true == 1 doesn't carry over to the game`,
          );
        }
        return 'bool';
      }
      case '<':
      case '<=':
      case '>':
      case '>=': {
        const [a, b] = [sub(n.left), sub(n.right)];
        if (known(a, b) && (a !== 'number' || b !== 'number')) {
          bad(`${show(n)} orders a bool; the game orders only numbers`);
        }
        return 'bool';
      }
      case '+':
      case '*': {
        const [a, b] = [sub(n.left), sub(n.right)];
        if (!arithmetic) bad(`${game === null ? 'this' : le(game)} has no arithmetic`);
        else if (known(a, b) && (a !== 'number' || b !== 'number')) {
          bad(`${show(n)} does arithmetic on a bool`);
        }
        return 'number';
      }
      case '-':
        sub(n.left);
        sub(n.right);
        bad(`binary - is not used by any game's conditionals`);
        return 'number';
      case '/':
        sub(n.left);
        sub(n.right);
        bad(`/ is Python's true division; UnrealScript's int / int truncates`);
        return 'number';
      case '%':
        sub(n.left);
        sub(n.right);
        bad(`% is Python's floored modulo; UnrealScript's doesn't floor`);
        return 'number';
    }
  };

  const type = walk(node, [], false, ctx.param ?? false);
  if (game === null) violations.unshift({ reason: 'no target game to compile for', via: [] });
  if (ctx.expect !== undefined && known(type) && type !== ctx.expect) {
    violations.push({ reason: `expected a ${ctx.expect}, got a ${type}`, via: [] });
  }
  return { plot, crossGame, story, history, lifted, type, violations };
}

/** A violation as one line: the reason, and the conditions inlined to reach it. */
export function showViolation(v: Violation): string {
  return v.via.length ? `${v.reason} (in ${v.via.join(' -> ')})` : v.reason;
}
