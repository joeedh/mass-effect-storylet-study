/**
 * Reports over a game data export's call sites and state event maps (docs/gamedata.md):
 * `meplot uses` (where the game touches a plot id) and `meplot effects` (what a transition
 * does).
 */
import type { Catalog } from './catalog.ts';
import { parseRef } from './catalog.ts';
import type { GameData, PlotKind, TransitionElement, Usage } from './gamedata.ts';
import type { Game } from './plotstate.ts';

const KIND_OF: Readonly<Record<string, PlotKind>> = {
  cond : 'conditional',
  trans: 'transition',
  bool : 'bool',
  int  : 'int',
  float: 'float',
};
const REF_KIND: Readonly<Record<PlotKind, string>> = {
  conditional: 'cond',
  transition : 'trans',
  bool       : 'bool',
  int        : 'int',
  float      : 'float',
};

const prefixOf = (game: Game): string => `me${game.slice(2)}`;

/** A game's id as a ref, with the plot database's name for it when the catalog knows it. */
function named(catalog: Catalog | null, game: Game, kind: PlotKind, id: number): string {
  const ref = `${prefixOf(game)}.${REF_KIND[kind]}.${id}`;
  const path = catalog?.get(ref)?.path;
  return path === undefined ? ref : `${ref} ${path}`;
}

/** Where `ref` lives in each game: the game and its local id. */
export function localTargets(
  catalog: Catalog | null,
  ref: string,
): { game: Game; kind: PlotKind; id: number; ref: string }[] | null {
  const parsed = parseRef(ref);
  if (parsed === null) return null;
  const [prefix, k, id] = parsed;
  const kind = KIND_OF[k];
  if (kind === undefined) return null;
  const own = { game: `le${prefix.slice(2)}` as Game, kind, id, ref };
  if (catalog === null || kind === 'conditional' || kind === 'transition') return [own];
  const locals = catalog.localIds(ref);
  if (locals.length === 0) return [own];
  return locals.map((l) => ({
    game: `le${l.game.slice(2)}` as Game,
    kind,
    id : l.plotId,
    ref: l.ref,
  }));
}

function describeUsage(u: Usage, catalog: Catalog | null, game: Game): string {
  const where = (() => {
    switch (u.context) {
      case 'conversation':
        return `${u.node ?? u.file} ${u.line ?? '?'} ${u.index ?? '?'}${u.strRef === null ? '' : ` (string ${u.strRef})`}`;
      case 'conditional':
        return u.owner === null ? u.file : `in ${named(catalog, game, 'conditional', u.owner)}`;
      case 'transition':
        return u.owner === null ? u.file : `in ${named(catalog, game, 'transition', u.owner)}`;
      case 'quest':
      case 'taskEval':
      case 'codex':
        return `${u.node ?? u.file}${u.owner === null ? '' : ` #${u.owner}`}`;
      default:
        return u.node ?? u.file;
    }
  })();
  // -1 is a conversation node's default: no argument.
  const arg = u.argument === null || u.argument === -1 ? '' : ` (argument ${u.argument})`;
  return `${u.how.padEnd(10)} ${u.context.padEnd(12)} ${where}${arg}`;
}

/**
 * `meplot uses`: every place each game touches `ref`. A canonical variable is looked up in
 * every game that holds it (an ME1 bool in LE1 and LE3). Shadowed copies, which the game
 * doesn't load, are counted, and listed with `all`.
 */
export function usesReport(
  catalog: Catalog | null,
  exports: ReadonlyMap<Game, GameData>,
  ref: string,
  all = false,
): string | null {
  const targets = localTargets(catalog, ref);
  if (targets === null) return null;
  const lines: string[] = [];
  for (const t of targets) {
    const head = t.ref === ref ? `${t.game}` : `${t.game} (${t.ref})`;
    const data = exports.get(t.game);
    if (data === undefined) {
      lines.push(`${head}: no export`);
      continue;
    }
    const us = data.usages(t.kind, t.id);
    const used = us.filter((u) => u.used);
    const shadowed = us.length - used.length;
    lines.push(
      `${head}: ${used.length} usage${used.length === 1 ? '' : 's'}` +
        (shadowed === 0 ? '' : `, and ${shadowed} in shadowed copies`),
    );
    for (const u of all ? us : used) {
      lines.push(`  ${u.used ? '' : '(shadowed) '}${describeUsage(u, catalog, t.game)}`);
    }
  }
  return lines.join('\n');
}

function describeElement(e: TransitionElement, catalog: Catalog | null, game: Game): string {
  const id = typeof e.id === 'number' ? e.id : -1;
  const value = e.useParam === true ? 'argument' : JSON.stringify(e.value);
  switch (e.type) {
    case 'bool':
      return `set ${named(catalog, game, 'bool', id)} = ${value}`;
    case 'int':
    case 'float':
      return `set ${named(catalog, game, e.type, id)} ${e.increment === true ? '+=' : '='} ${value}`;
    case 'substate': {
      const parent = typeof e.parent === 'number' && e.parent >= 0 ? `; parent ${e.parent}` : '';
      const sibs =
        Array.isArray(e.siblings) && e.siblings.length > 0
          ? `; siblings ${e.siblings.join(', ')}`
          : '';
      return `set ${named(catalog, game, 'bool', id)} = ${value} (substate${parent}${sibs})`;
    }
    case 'consequence':
      return `run ${named(catalog, game, 'transition', id)}`;
    case 'function':
      return `call ${String(e.package)}.${String(e.class)}.${String(e.function)}(${String(e.parameter)})`;
    default:
      return `${e.type} ${JSON.stringify(e)}`;
  }
}

/** `meplot effects`: what running a transition does, as the game's state event map says. */
export function effectsReport(catalog: Catalog | null, data: GameData, ref: string): string | null {
  const parsed = parseRef(ref);
  if (parsed === null || parsed[1] !== 'trans') return null;
  const defs = data.transitionDefinitions(parsed[2]);
  const label = catalog?.get(ref)?.path;
  const lines = [`${ref}${label === undefined ? '' : ` ${label}`}`];
  if (defs.length === 0) {
    lines.push(`  not defined in the ${data.game} export`);
    return lines.join('\n');
  }
  for (const d of defs) {
    lines.push(`  ${d.wins ? 'used' : d.used ? 'not used' : 'shadowed'}: ${d.file}, ${d.node}`);
    if (d.elements.length === 0) lines.push('    (no elements)');
    for (const e of d.elements) lines.push(`    ${describeElement(e, catalog, data.game)}`);
  }
  return lines.join('\n');
}
