/**
 * Game data exported from a game install by me-gamedata-export (a separate GPL tool; this
 * repo only reads its JSON). The format is specified in docs/gamedata.md.
 *
 * One directory per game, build/gamedata/<le1|le2|le3>/, holding manifest.json,
 * packages.json and conditionals.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { isGame } from './plotstate.ts';
import type { Game } from './plotstate.ts';

export const SCHEMA_VERSION = 1;

export class GameDataError extends Error {}

/** One file the game could load. `used` is false when another copy of the name wins. */
export interface PackageFile {
  readonly path: string;
  readonly size: number;
  readonly dlc: string | null;
  readonly mountPriority: number | null;
  readonly used: boolean;
}

/** One definition of a conditional, as the game holds it. */
export interface ConditionalDef {
  readonly id: number;
  /** The `.cnd` file or package, relative to BioGame. */
  readonly file: string;
  /** For LE1 and LE2, the BioAutoConditionals class that holds the function. */
  readonly class: string | null;
  /** Decompiled text: a `.cnd` expression for LE3, an UnrealScript function for LE1 and LE2. */
  readonly text: string | null;
  /** Compiled bytes, as lowercase hex. */
  readonly bytes: string;
  /** Whether the game uses this definition for its id. */
  readonly wins: boolean;
  readonly error: string | null;
}

export interface Manifest {
  readonly game: Game;
  readonly language: string;
  readonly tool: string;
  readonly legendaryExplorer: string;
  readonly exportedAt: string;
  readonly vanillaOk: boolean;
  readonly vanillaProblems: readonly string[];
}

type Obj = Record<string, unknown>;

function readJson(file: string): Obj {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new GameDataError(`${file}: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new GameDataError(`${file}: expected a JSON object`);
  }
  const obj = raw as Obj;
  if (obj.schemaVersion !== SCHEMA_VERSION) {
    throw new GameDataError(
      `${file}: schema version ${JSON.stringify(obj.schemaVersion)}, expected ${SCHEMA_VERSION}; ` +
        're-export with a matching me-gamedata-export',
    );
  }
  return obj;
}

function array(obj: Obj, key: string, file: string): Obj[] {
  const v = obj[key];
  if (!Array.isArray(v)) throw new GameDataError(`${file}: ${key} must be an array`);
  return v.map((x: unknown, i) => {
    if (typeof x !== 'object' || x === null) {
      throw new GameDataError(`${file}: ${key}[${i}] must be an object`);
    }
    return x as Obj;
  });
}

function str(o: Obj, key: string, where: string): string {
  const v = o[key];
  if (typeof v !== 'string') throw new GameDataError(`${where}: ${key} must be a string`);
  return v;
}

function optStr(o: Obj, key: string, where: string): string | null {
  const v = o[key];
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string') throw new GameDataError(`${where}: ${key} must be a string`);
  return v;
}

function num(o: Obj, key: string, where: string): number {
  const v = o[key];
  if (typeof v !== 'number' || !Number.isInteger(v)) {
    throw new GameDataError(`${where}: ${key} must be an integer`);
  }
  return v;
}

function optNum(o: Obj, key: string, where: string): number | null {
  return o[key] === undefined || o[key] === null ? null : num(o, key, where);
}

function bool(o: Obj, key: string, where: string): boolean {
  const v = o[key];
  if (typeof v !== 'boolean') throw new GameDataError(`${where}: ${key} must be true or false`);
  return v;
}

function parseManifest(file: string, game: Game): Manifest {
  const m = readJson(file);
  const g = str(m, 'game', file);
  if (!isGame(g) || g !== game) {
    throw new GameDataError(`${file}: game is ${JSON.stringify(g)}, expected ${game}`);
  }
  const vanilla = m.vanilla;
  if (typeof vanilla !== 'object' || vanilla === null) {
    throw new GameDataError(`${file}: vanilla must be an object`);
  }
  const v = vanilla as Obj;
  const problems = v.problems;
  return {
    game             : g,
    language         : str(m, 'language', file),
    tool             : str(m, 'tool', file),
    legendaryExplorer: str(m, 'legendaryExplorer', file),
    exportedAt       : str(m, 'exportedAt', file),
    vanillaOk        : bool(v, 'ok', `${file}: vanilla`),
    vanillaProblems: Array.isArray(problems)
      ? problems.filter((p): p is string => typeof p === 'string')
      : [],
  };
}

/** One game's exported data. */
export class GameData {
  readonly manifest: Manifest;
  readonly files: readonly PackageFile[];
  readonly conditionals: readonly ConditionalDef[];
  readonly #byId = new Map<number, ConditionalDef[]>();

  constructor(manifest: Manifest, files: PackageFile[], conditionals: ConditionalDef[]) {
    this.manifest = manifest;
    this.files = files;
    this.conditionals = conditionals;
    for (const c of conditionals) {
      const list = this.#byId.get(c.id);
      if (list === undefined) this.#byId.set(c.id, [c]);
      else list.push(c);
    }
  }

  get game(): Game {
    return this.manifest.game;
  }

  /** Every definition of a conditional, in mount order (the winner last for LE3). */
  definitions(id: number): readonly ConditionalDef[] {
    return this.#byId.get(id) ?? [];
  }

  /** The definition the game uses, if the export has one. */
  conditional(id: number): ConditionalDef | undefined {
    return this.definitions(id).find((c) => c.wins);
  }
}

/** Whether an export for `game` exists under `dir` (build/gamedata by default). */
export function haveGameData(dir: string, game: Game): boolean {
  return fs.existsSync(path.join(dir, game, 'manifest.json'));
}

/** Load and check one game's export from `<dir>/<game>/`. */
export function loadGameData(dir: string, game: Game): GameData {
  const base = path.join(dir, game);
  if (!haveGameData(dir, game)) {
    throw new GameDataError(
      `no ${game} export in ${base}; run me-gamedata-export (see docs/gamedata.md)`,
    );
  }
  const manifest = parseManifest(path.join(base, 'manifest.json'), game);

  const pFile = path.join(base, 'packages.json');
  const files = array(readJson(pFile), 'files', pFile).map((o, i): PackageFile => {
    const w = `${pFile}: files[${i}]`;
    return {
      path         : str(o, 'path', w),
      size         : num(o, 'size', w),
      dlc          : optStr(o, 'dlc', w),
      mountPriority: optNum(o, 'mountPriority', w),
      used         : bool(o, 'used', w),
    };
  });

  const cFile = path.join(base, 'conditionals.json');
  const conditionals = array(readJson(cFile), 'conditionals', cFile).map((o, i): ConditionalDef => {
    const w = `${cFile}: conditionals[${i}]`;
    return {
      id   : num(o, 'id', w),
      file : str(o, 'file', w),
      class: optStr(o, 'class', w),
      text : optStr(o, 'text', w),
      bytes: str(o, 'bytes', w),
      wins : bool(o, 'wins', w),
      error: optStr(o, 'error', w),
    };
  });

  const data = new GameData(manifest, files, conditionals);
  for (const c of conditionals) {
    if (data.definitions(c.id).filter((d) => d.wins).length !== 1) {
      throw new GameDataError(
        `${cFile}: conditional ${c.id} must have exactly one winning definition`,
      );
    }
  }
  return data;
}

/** The export's game for a storylet-side game prefix (me1 -> le1). */
export function exportGame(prefix: string): Game | null {
  const g = prefix.replace(/^me/, 'le');
  return isGame(g) ? g : null;
}

/**
 * `meplot gamecode`: every definition of a conditional in the game, which one the game
 * uses, and the plot database's code for comparison when it is known.
 */
export function gamecodeReport(
  data: GameData,
  ref: string,
  id: number,
  databaseCode: string | null,
): string {
  const defs = data.definitions(id);
  const lines: string[] = [];
  if (defs.length === 0) {
    lines.push(`${ref}: not defined in the ${data.game} export`);
  } else {
    const n = defs.length === 1 ? '1 definition' : `${defs.length} definitions`;
    lines.push(`${ref}: ${n} in ${data.game}`);
    for (const d of defs) {
      const where = d.class === null ? d.file : `${d.file} (${d.class})`;
      lines.push(`  ${d.wins ? 'used' : 'shadowed'}: ${where}, ${d.bytes.length / 2} bytes`);
      if (d.error !== null) lines.push(`    error: ${d.error}`);
      for (const l of (d.text ?? '').split(/\r?\n/)) if (l.trim()) lines.push(`    ${l}`);
    }
  }
  if (databaseCode !== null) lines.push(`  plot database: ${databaseCode}`);
  return lines.join('\n');
}
