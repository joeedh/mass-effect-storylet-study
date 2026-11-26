/**
 * The check the game makes before a conversation node plays, from a content expression
 * (`docs/plans/2026-11-25-scene-format.md`, "Conditions are on nodes"). The game checks one
 * plot bool, with the value it must have, or one conditional. So an expression lowers to:
 * - a bool check: one bool, `!` of it, or it `==` / `!=` `true` or `false`. The bool is a
 *   variable bound to the game's bool, or the bool's ref itself;
 * - a conditional check: a condition bound to one of the game's conditionals. A mod-owned
 *   one is compiled with the change set, from the content's code;
 * - a condition with no ref stands for its code, which must lower in turn.
 *
 * Anything else is refused, with the fix: declare it as a condition bound to a mod-owned
 * conditional. Story variables have no plot id, so no check can read them.
 */
import type { Node } from './expr.ts';
import type { Content } from './model.ts';

export type SceneCheck =
  | { readonly bool: number; readonly value: boolean }
  | { readonly conditional: number; readonly condition: string };

/** The check `n` lowers to in `game` (`me2` or `me3`), or why it can't. */
export function sceneCheck(
  content: Content,
  game: string,
  n: Node,
  seen: ReadonlySet<string> = new Set(),
): SceneCheck | string {
  const bool = boolOf(content, game, n);
  if (bool !== null) return bool;
  const inner = n.op === 'not' ? n.arg : n.op === '==' || n.op === '!=' ? n.left : null;
  const flip = negated(n);
  const b = inner === null || flip === null ? null : boolOf(content, game, inner);
  if (b !== null && flip !== null) return { bool: b.bool, value: b.value !== flip };
  if (n.op === 'name') {
    const c = content.conditions.get(n.name);
    if (c !== undefined && c.ref !== null) {
      const m = new RegExp(`^${game}\\.cond\\.(\\d+)$`).exec(c.ref);
      if (m === null) return `${n.name} is bound to ${c.ref}, not a ${game} conditional`;
      if (c.takesArgument) return `${n.name} takes an argument, which a node's check can't pass`;
      return { conditional: Number(m[1]), condition: n.name };
    }
    if (c !== undefined && !seen.has(n.name)) {
      const inner = sceneCheck(content, game, c.code, new Set([...seen, n.name]));
      return typeof inner === 'string' ? `${n.name} (${inner})` : inner;
    }
  }
  return `the game checks one bool or one conditional; declare this as a condition bound to a mod-owned ${game} conditional`;
}

/** The bool `n` names, checked for true, or null. */
function boolOf(content: Content, game: string, n: Node): { bool: number; value: boolean } | null {
  if (n.op !== 'name') return null;
  const ref = content.vars.get(n.name)?.ref ?? n.name;
  const m = new RegExp(`^${game}\\.bool\\.(\\d+)$`).exec(ref);
  if (m === null) return null;
  if (content.vars.has(n.name) && content.vars.get(n.name)!.type !== 'bool') return null;
  return { bool: Number(m[1]), value: true };
}

/**
 * Whether a `!`, `== <bool>` or `!= <bool>` around a bool negates it: true or false, or null
 * when `n` isn't one of those.
 */
function negated(n: Node): boolean | null {
  if (n.op === 'not') return true;
  if ((n.op === '==' || n.op === '!=') && n.right.op === 'lit') {
    const v = n.right.value;
    if (typeof v !== 'boolean') return null;
    return (n.op === '==') !== v;
  }
  return null;
}
