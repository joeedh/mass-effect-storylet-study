/**
 * Change sets: which lifted conditions and game transitions to compile into a mod, and
 * their new code or writes.
 *
 *     # changes/wrex-without-sabotage.yaml
 *     conditions:
 *       me3.citadel.time_for_wrex_confrontation:
 *         code: 'me3.bool.19769 == false && me3.int.10173 > 0'
 *       me3.me1.wrex_present: {}        # compiled unchanged
 *     transitions:                      # see transitions.ts
 *       me3.trans.2125:
 *         effects: ['me3.bool.22014 = true']
 *     force: false                      # see below
 *
 * - Only lifted conditions (`ref: meN.cond.N`) can be named. Each replaces the game's
 *   conditional of that id. All of a change set's conditions must be for one game.
 * - A condition without `code:` is compiled from the game's own code, parsed from a game
 *   data export, so it comes out exactly as the game has it. A condition with `code:` is
 *   compiled from that code, in the content's expression language.
 * - A condition whose content code differs from the game's (`meplot lifted`) is refused
 *   unless `force: true`: compiling it would change the game by accident. So is a
 *   transition whose bound content differs from the game's.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import type { Catalog } from '../../meplot/catalog.ts';
import type { GameData } from '../../meplot/gamedata.ts';
import type { Game } from '../../meplot/plotstate.ts';
import { ExprError, parse } from '../expr.ts';
import type { Content } from '../model.ts';
import { compare } from './equiv.ts';
import * as le3 from './le3.ts';
import { BASE_MAP, parseTransitionChanges } from './transitions.ts';
import type { CompiledTransition, TransitionChange } from './transitions.ts';
import { parseGameText } from './lifted.ts';
import { CompileError, catalogIdMap, fromExpr } from './tree.ts';
import type { IdMap, Tree } from './tree.ts';
import * as unreal from './unreal.ts';

export interface ChangeSet {
  readonly name: string;
  readonly game: Game;
  readonly force: boolean;
  readonly conditions: readonly { readonly name: string; readonly code: string | null }[];
  readonly transitions: readonly TransitionChange[];
}

/** One compiled conditional. */
export interface Compiled {
  readonly name: string;
  readonly id: number;
  /** Whether the change set gave new code. */
  readonly changed: boolean;
  /** In the game's dialect: a whole function for LE1 and LE2, a `.cnd` expression for LE3. */
  readonly text: string;
}

const gameOfRef = (ref: string): Game => `le${ref.slice(2, 3)}` as Game;

/** Load and check a change set against the content. */
export function loadChangeSet(file: string, content: Content): ChangeSet {
  const where = path.basename(file);
  let raw: unknown;
  try {
    raw = parseYaml(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new CompileError(`${where}: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new CompileError(`${where}: expected a mapping with conditions: or transitions:`);
  }
  const obj = raw as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (key !== 'conditions' && key !== 'transitions' && key !== 'force') {
      throw new CompileError(`${where}: unknown key ${key}`);
    }
  }
  const force = obj.force ?? false;
  if (typeof force !== 'boolean') throw new CompileError(`${where}: force must be true or false`);
  const conds = obj.conditions ?? {};
  if (typeof conds !== 'object' || conds === null || Array.isArray(conds)) {
    throw new CompileError(`${where}: conditions must be a mapping of condition names`);
  }

  const conditions: { name: string; code: string | null }[] = [];
  const games = new Set<Game>();
  for (const [name, spec] of Object.entries(conds as Record<string, unknown>)) {
    const decl = content.conditions.get(name);
    if (decl === undefined) throw new CompileError(`${where}: unknown condition ${name}`);
    if (decl.ref === null) {
      throw new CompileError(
        `${where}: ${name} isn't lifted (no ref), so it has no conditional to replace`,
      );
    }
    games.add(gameOfRef(decl.ref));
    let code: string | null = null;
    if (spec !== null && spec !== undefined) {
      if (typeof spec !== 'object' || Array.isArray(spec)) {
        throw new CompileError(`${where}: ${name} must be a mapping (code:), or {}`);
      }
      const s = spec as Record<string, unknown>;
      for (const key of Object.keys(s)) {
        if (key !== 'code') throw new CompileError(`${where}: ${name}: unknown key ${key}`);
      }
      if (s.code !== undefined) {
        if (typeof s.code !== 'string') {
          throw new CompileError(`${where}: ${name}: code must be a string`);
        }
        code = s.code;
      }
    }
    conditions.push({ name, code });
  }
  const transitions =
    obj.transitions === undefined ? [] : parseTransitionChanges(obj.transitions, where);
  for (const t of transitions) games.add(gameOfRef(t.ref));
  if (conditions.length === 0 && transitions.length === 0) {
    throw new CompileError(`${where}: no conditions or transitions`);
  }
  if (games.size > 1) {
    throw new CompileError(`${where}: changes for more than one game (${[...games].join(', ')})`);
  }
  return {
    name: path.basename(file, path.extname(file)),
    game: [...games][0]!,
    force,
    conditions,
    transitions,
  };
}

/** A game's plot ids, and canonical refs: the catalog's, or invented ones in tests. */
export interface PlotIds {
  ids(game: Game): IdMap;
  canonical(ref: string): string;
}

export function catalogPlotIds(catalog: Catalog): PlotIds {
  return {
    ids      : (game) => catalogIdMap(catalog, `me${game.slice(2)}`),
    canonical: (ref) => catalog.canonical(ref),
  };
}

/** Compile a change set into its game's dialect. */
export function compileChangeSet(
  changes: ChangeSet,
  content: Content,
  plot: PlotIds,
  data: GameData | null,
): Compiled[] {
  const ids = plot.ids(changes.game);
  const canonical = (r: string): string => plot.canonical(r);
  const out: Compiled[] = [];
  for (const c of changes.conditions) {
    const decl = content.conditions.get(c.name)!;
    const id = Number(decl.ref!.split('.')[2]);

    // The game's own code, to emit unchanged conditions from and to check the content against.
    const def = data?.conditional(id);
    let theirs: Tree | null = null;
    if ((def?.text ?? null) !== null) theirs = parseGameText(changes.game, def!.text!, ids);

    let tree: Tree;
    if (c.code === null) {
      if (theirs === null) {
        throw new CompileError(
          `${c.name} is unchanged, which compiles from the game's own code: export ${changes.game} first (docs/gamedata.md)`,
        );
      }
      tree = theirs;
    } else {
      if (theirs !== null && !changes.force) {
        const mine = fromExpr(decl.code, canonical);
        const v = compare(mine, theirs).verdict;
        if (v === 'different') {
          throw new CompileError(
            `${c.name}: the content's code differs from the game's (meplot lifted); set force: true to compile over it`,
          );
        }
      }
      let node;
      try {
        node = parse(c.code);
      } catch (e) {
        if (!(e instanceof ExprError)) throw e;
        throw new CompileError(`${c.name}: ${e.message}`);
      }
      tree = fromExpr(node, canonical);
    }
    const text =
      changes.game === 'le3' ? le3.emitConditional(tree, ids) : unreal.emitFunction(id, tree, ids);
    out.push({ name: c.name, id, changed: c.code !== null, text });
  }
  return out;
}

/** The DLC folder name a change set's mod uses. */
export function modFolder(changes: ChangeSet): string {
  return `DLC_MOD_${changes.name.replace(/[^A-Za-z0-9]/g, '')}`;
}

/** Write a compiled change set's mod sources into `dir`. Returns the files written. */
export function writeModSources(
  changes: ChangeSet,
  compiled: readonly Compiled[],
  dir: string,
  transitions: readonly CompiledTransition[] = [],
  baseMapSha256: string | null = null,
): string[] {
  fs.mkdirSync(dir, { recursive: true });
  const written: string[] = [];
  const write = (name: string, text: string): void => {
    fs.writeFileSync(path.join(dir, name), text, 'utf8');
    written.push(name);
  };
  const folder = modFolder(changes);
  const lines = [
    `Mod sources for change set ${changes.name} (${changes.game}), from \`pnpm storylet compile\`.`,
    '',
    'These files hold BioWare code with our changes: keep them local.',
    '',
  ];
  if (transitions.length > 0) {
    const input = transitions.map((t) => ({ id: t.id, elements: t.input }));
    write('transitions-input.json', JSON.stringify(input, null, 2) + '\n');
    const { package: pkg, route } = BASE_MAP[changes.game];
    const hash =
      baseMapSha256 ?? `<the ${changes.game} export manifest has no hash for it: re-export first>`;
    const dirName = { le1: 'ME1', le2: 'ME2', le3: 'ME3' }[changes.game];
    lines.push(
      'Transitions changed, with every caller (each one runs the changed version):',
      ...transitions.flatMap((t) => [
        `  ${t.ref}: ${t.callers.length} caller${t.callers.length === 1 ? '' : 's'}`,
        ...t.callers.map(
          (c) =>
            `    ${c.context.padEnd(12)} ${c.file}${c.argument === null ? '' : `  (argument ${c.argument})`}`,
        ),
      ]),
      '',
      `Build the copy of ${pkg} with me-gamedata-export (docs/gamedata.md):`,
      `  GameDataExport override-transitions ${changes.game} <${dirName} game dir> transitions-input.json CookedPCConsole --vanilla-sha256 ${hash}`,
      '',
      ...(route === 'dlc'
        ? [
            `Then put CookedPCConsole/${pkg} in the CookedPCConsole folder of a starter-kit DLC`,
            `mod named ${folder}${changes.game === 'le3' ? ' (mount priority above 4000)' : ''} and install it with Mod Manager.`,
            ...(changes.game === 'le1'
              ? ["LE1 mounts DLC mods through Mod Manager's autoloader ASI."]
              : []),
          ]
        : [
            `Then ship CookedPCConsole/${pkg} in a Mod Manager mod's basegame job, replacing`,
            `BioGame/CookedPCConsole/${pkg}. A copy in a DLC mod is ignored. Only the English`,
            'startup file is changed: a game set to another language loads its own Startup_<lang>.pcc.',
          ]),
      'The copy holds the whole base transition map, so install only one transition-changing',
      'mod at a time: put changes that belong together in one change set.',
      '',
    );
  }
  if (compiled.length === 0) {
    write('README.txt', lines.join('\n') + '\n');
    return written;
  }
  const input = compiled.map((c) => ({ id: c.id, text: c.text }));
  write('compile-input.json', JSON.stringify(input, null, 2) + '\n');
  lines.push(
    'Conditions:',
    ...compiled.map((c) => `  ${c.changed ? 'changed  ' : 'unchanged'} ${c.id}  ${c.name}`),
    '',
  );
  if (changes.game === 'le3') {
    lines.push(
      'Build the .cnd with me-gamedata-export (docs/gamedata.md):',
      `  GameDataExport compile le3 <ME3 game dir> compile-input.json compile-output.json --write-cnd Conditionals${folder}.cnd`,
      '',
      `Then put Conditionals${folder}.cnd in the CookedPCConsole folder of a starter-kit DLC mod named`,
      `${folder} (ME3Tweaks Mod Manager, no add-ins, mount priority above 4000) and install it with`,
      'Mod Manager. Restart the game after installing.',
    );
  } else {
    write('PlotManagerUpdate.pmu', compiled.map((c) => c.text).join('\n') + '\n');
    lines.push(
      'Check the functions compile, and see which match the game, with me-gamedata-export:',
      `  GameDataExport compile ${changes.game} <game dir> compile-input.json compile-output.json`,
      '',
      'Then put PlotManagerUpdate.pmu in the CookedPCConsole folder of a starter-kit DLC mod named',
      `${folder} (ME3Tweaks Mod Manager, no add-ins) and install it with Mod Manager, which`,
      "compiles it into the game's PlotManager.pcc (Plot Manager Sync).",
    );
  }
  write('README.txt', lines.join('\n') + '\n');
  return written;
}
