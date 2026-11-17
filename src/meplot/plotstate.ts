/**
 * Plot state files and plot logs: the formats shared with the save tool (`tse-plot`) and the
 * PlotHarness ASI. See docs/plans/2026-11-14-test-harness.md and docs/modding.md.
 *
 * A plot state file holds a game's plot table by **local** plot id (LE3 keeps ME1 variables at
 * +10000). LE2 and LE3 saves also carry the ME1 table they were imported with (`me1Record`),
 * keyed by ME1 plot id. A *snapshot* (`complete: true`) lists every non-default value; a *patch*
 * lists only the values to set, defaults included.
 */
import type { Catalog } from './catalog.ts';

export const FORMAT = 'plot-state/1';
export const GAMES = ['le1', 'le2', 'le3'] as const;
export type Game = (typeof GAMES)[number];
export const PLOT_TYPES = ['bool', 'int', 'float'] as const;
export type PlotType = (typeof PLOT_TYPES)[number];
export type PlotValue = boolean | number;
export type TableName = 'main' | 'me1Record';

export interface PlotTable {
  readonly bools: Map<number, boolean>;
  readonly ints: Map<number, number>;
  readonly floats: Map<number, number>;
}

export interface PlotState {
  readonly game: Game;
  readonly complete: boolean;
  readonly source?: string;
  readonly main: PlotTable;
  readonly me1Record?: PlotTable;
}

/** One value in a table. */
export interface Entry {
  readonly table: TableName;
  readonly type: PlotType;
  readonly id: number;
  readonly value: PlotValue;
}

export class PlotFormatError extends Error {}

const SECTIONS = { bool: 'bools', int: 'ints', float: 'floats' } as const;

export function emptyTable(): PlotTable {
  return { bools: new Map(), ints: new Map(), floats: new Map() };
}

/** `le3` -> `me3`, the catalog's name for the game's database. */
export function dbOf(game: Game): string {
  return `me${game.slice(2)}`;
}

/** `me3` -> `le3`. */
export function gameOf(db: string): Game {
  const g = `le${db.slice(2)}`;
  if (!isGame(g)) throw new PlotFormatError(`no Legendary Edition game for ${db}`);
  return g;
}

export function isGame(s: string): s is Game {
  return (GAMES as readonly string[]).includes(s);
}

function isPlotType(s: string): s is PlotType {
  return (PLOT_TYPES as readonly string[]).includes(s);
}

/** The local ref (`me3.bool.13828`) a value in a table names. The ME1 record uses ME1's ids. */
export function localRef(game: Game, table: TableName, type: PlotType, id: number): string {
  return `${table === 'me1Record' ? 'me1' : dbOf(game)}.${type}.${id}`;
}

export function isDefault(v: PlotValue): boolean {
  return v === false || v === 0;
}

function tableMap(t: PlotTable, type: PlotType): Map<number, PlotValue> {
  return t[SECTIONS[type]] as Map<number, PlotValue>;
}

export function setValue(t: PlotTable, type: PlotType, id: number, value: PlotValue): void {
  if (type === 'bool') t.bools.set(id, value === true || value === 1);
  else if (type === 'int') t.ints.set(id, Math.trunc(Number(value)));
  else t.floats.set(id, Number(value));
}

export function getValue(t: PlotTable, type: PlotType, id: number): PlotValue | undefined {
  return tableMap(t, type).get(id);
}

/** Every value in the state, main table first, each sorted by type then id. */
export function entries(state: PlotState): Entry[] {
  const out: Entry[] = [];
  const tables: [TableName, PlotTable | undefined][] = [
    ['main', state.main],
    ['me1Record', state.me1Record],
  ];
  for (const [table, t] of tables) {
    if (t === undefined) continue;
    for (const type of PLOT_TYPES) {
      const m = tableMap(t, type);
      for (const id of [...m.keys()].sort((a, b) => a - b)) {
        out.push({ table, type, id, value: m.get(id)! });
      }
    }
  }
  return out;
}

// -- reading and writing ----------------------------------------------------------------------

function parseTable(raw: unknown, where: string): PlotTable {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new PlotFormatError(`${where}: expected an object`);
  }
  const t = emptyTable();
  const obj = raw as Record<string, unknown>;
  for (const type of PLOT_TYPES) {
    const section = obj[SECTIONS[type]];
    if (section === undefined) continue;
    if (typeof section !== 'object' || section === null || Array.isArray(section)) {
      throw new PlotFormatError(`${where}.${SECTIONS[type]}: expected an object`);
    }
    for (const [key, v] of Object.entries(section as Record<string, unknown>)) {
      if (!/^\d+$/.test(key)) {
        throw new PlotFormatError(`${where}.${SECTIONS[type]}: '${key}' is not a plot id`);
      }
      const ok =
        type === 'bool'
          ? typeof v === 'boolean'
          : typeof v === 'number' &&
            Number.isFinite(v) &&
            (type === 'float' || Number.isInteger(v));
      if (!ok) {
        throw new PlotFormatError(
          `${where}.${SECTIONS[type]}.${key}: ${JSON.stringify(v)} is not a ${type}`,
        );
      }
      setValue(t, type, Number(key), v as PlotValue);
    }
  }
  return t;
}

export function parsePlotState(text: string, where = 'plot state'): PlotState {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new PlotFormatError(`${where}: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new PlotFormatError(`${where}: expected a JSON object`);
  }
  const obj = raw as Record<string, unknown>;
  if (obj.format !== FORMAT) {
    throw new PlotFormatError(`${where}: format is ${JSON.stringify(obj.format)}, not ${FORMAT}`);
  }
  const game = obj.game;
  if (typeof game !== 'string' || !isGame(game)) {
    throw new PlotFormatError(
      `${where}: game ${JSON.stringify(game)} is not one of ${GAMES.join(', ')}`,
    );
  }
  if (typeof obj.complete !== 'boolean') {
    throw new PlotFormatError(`${where}: complete must be true or false`);
  }
  const me1 = obj.me1Record;
  if (me1 !== undefined && game === 'le1') {
    throw new PlotFormatError(`${where}: an LE1 save has no ME1 record`);
  }
  return {
    game,
    complete: obj.complete,
    ...(typeof obj.source === 'string' ? { source: obj.source } : {}),
    main: parseTable(obj, where),
    ...(me1 === undefined ? {} : { me1Record: parseTable(me1, `${where}.me1Record`) }),
  };
}

/** Float values print as the shortest decimal that reads back as the same 32-bit float. */
function f32(x: number): number {
  const target = Math.fround(x);
  for (let digits = 1; digits <= 9; digits++) {
    const y = Number(target.toPrecision(digits));
    if (Math.fround(y) === target) return y;
  }
  return target;
}

function tableJson(t: PlotTable): Record<string, Record<string, PlotValue>> {
  const out: Record<string, Record<string, PlotValue>> = {};
  for (const type of PLOT_TYPES) {
    const m = tableMap(t, type);
    const section: Record<string, PlotValue> = {};
    // Integer-like keys keep ascending numeric order in a JS object.
    for (const id of [...m.keys()].sort((a, b) => a - b)) {
      const v = m.get(id)!;
      section[String(id)] = type === 'float' ? f32(v as number) : v;
    }
    out[SECTIONS[type]] = section;
  }
  return out;
}

export function formatPlotState(state: PlotState): string {
  const out: Record<string, unknown> = {
    format  : FORMAT,
    game    : state.game,
    complete: state.complete,
    ...(state.source === undefined ? {} : { source: state.source }),
    ...tableJson(state.main),
    ...(state.me1Record === undefined ? {} : { me1Record: tableJson(state.me1Record) }),
  };
  return JSON.stringify(out, null, 2) + '\n';
}

/**
 * The plain-text patch PlotHarness's `plot load` reads: `bool 13828 1`, one value per line. Only
 * the main table can be set in game, so a state with an ME1 record is refused.
 */
export function formatTextPatch(state: PlotState): string {
  if (state.me1Record !== undefined && entries({ ...state, main: emptyTable() }).length) {
    throw new PlotFormatError(
      "the ME1 record can't be set in game; apply it to a save with tse-plot instead",
    );
  }
  const lines = [
    `# ${FORMAT} patch for ${state.game}${state.source === undefined ? '' : `: ${state.source}`}`,
  ];
  for (const e of entries(state)) {
    const v =
      e.type === 'bool'
        ? e.value === true
          ? 1
          : 0
        : e.type === 'float'
          ? f32(e.value as number)
          : e.value;
    lines.push(`${e.type} ${e.id} ${v}`);
  }
  return lines.join('\n') + '\n';
}

// -- comparing --------------------------------------------------------------------------------

export interface Change {
  readonly table: TableName;
  readonly type: PlotType;
  readonly id: number;
  readonly old: PlotValue;
  readonly new: PlotValue;
}

function defaultOf(type: PlotType): PlotValue {
  return type === 'bool' ? false : 0;
}

/**
 * What changed from `a` to `b`. Both should be snapshots: a value one of them doesn't list counts
 * as the default. Floats are compared as 32-bit floats.
 */
export function diffStates(a: PlotState, b: PlotState): Change[] {
  if (a.game !== b.game) {
    throw new PlotFormatError(`can't compare a ${a.game} state with a ${b.game} state`);
  }
  const out: Change[] = [];
  const tables: [TableName, PlotTable | undefined, PlotTable | undefined][] = [
    ['main', a.main, b.main],
    ['me1Record', a.me1Record, b.me1Record],
  ];
  for (const [table, ta, tb] of tables) {
    if (ta === undefined && tb === undefined) continue;
    for (const type of PLOT_TYPES) {
      const ma = ta === undefined ? new Map<number, PlotValue>() : tableMap(ta, type);
      const mb = tb === undefined ? new Map<number, PlotValue>() : tableMap(tb, type);
      const ids = [...new Set([...ma.keys(), ...mb.keys()])].sort((x, y) => x - y);
      for (const id of ids) {
        const va = ma.get(id) ?? defaultOf(type);
        const vb = mb.get(id) ?? defaultOf(type);
        const same =
          type === 'float' ? Math.fround(va as number) === Math.fround(vb as number) : va === vb;
        if (!same) out.push({ table, type, id, old: va, new: vb });
      }
    }
  }
  return out;
}

// -- naming -----------------------------------------------------------------------------------

export interface Named {
  /** The ref in the game's own numbering. */
  readonly local: string;
  /** The canonical ref (the owning game's), the same as `local` unless it is an import alias. */
  readonly canonical: string;
  /** The plot database path, or null when the database has no such element. */
  readonly path: string | null;
}

/** Name a value through the catalog. Without one, the local ref is all there is. */
export function nameOf(
  catalog: Catalog | null,
  game: Game,
  table: TableName,
  type: PlotType,
  id: number,
): Named {
  const local = localRef(game, table, type, id);
  const el = catalog?.get(local);
  if (el === undefined) return { local, canonical: local, path: null };
  return { local, canonical: el.canonical, path: `${el.db}:${el.path}` };
}

/** The local ref of a conditional or transition id, for log events. */
export function elementRef(game: Game, kind: 'cond' | 'trans', id: number): string {
  return `${dbOf(game)}.${kind}.${id}`;
}

// -- logs -------------------------------------------------------------------------------------

/** One line of a PlotHarness log. Unknown fields are kept; unknown events are passed through. */
export interface LogEvent {
  readonly event: string;
  readonly t?: number;
  readonly tick?: number;
  readonly map?: string;
  readonly [field: string]: unknown;
}

export interface ParsedLog {
  readonly events: LogEvent[];
  /** Lines that weren't JSON objects with an `event`, as `line N: text`. */
  readonly bad: string[];
}

export function parsePlotLog(text: string): ParsedLog {
  const events: LogEvent[] = [];
  const bad: string[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    try {
      const v: unknown = JSON.parse(line);
      if (typeof v === 'object' && v !== null && typeof (v as LogEvent).event === 'string') {
        events.push(v as LogEvent);
        return;
      }
    } catch {
      // fall through: reported as a bad line
    }
    bad.push(`line ${i + 1}: ${line.length > 80 ? line.slice(0, 77) + '...' : line}`);
  });
  return { events, bad };
}

/** The game a log was recorded in, from its `start` event. */
export function logGame(events: readonly LogEvent[]): Game | null {
  for (const e of events) {
    if (e.event === 'start' && typeof e.game === 'string') {
      const g = e.game.toLowerCase();
      if (isGame(g)) return g;
    }
  }
  return null;
}

export interface Scene {
  /** Which launch of the game, from 1. The ASI appends every launch to the same log. */
  readonly launch: number;
  /** The `mark`'s label; null before a launch's first mark. */
  readonly label: string | null;
  readonly events: LogEvent[];
}

/**
 * Split a log into scenes, at each `mark` and at each `start`. A `start` means the game was
 * launched again, and times restart from 0.
 */
export function scenes(events: readonly LogEvent[]): Scene[] {
  let launch = 1;
  const out: Scene[] = [{ launch, label: null, events: [] }];
  for (const e of events) {
    if (e.event === 'mark') {
      out.push({ launch, label: typeof e.label === 'string' ? e.label : '', events: [] });
    } else {
      if (e.event === 'start' && out.some((s) => s.events.length > 0)) {
        out.push({ launch: ++launch, label: null, events: [] });
      }
      out[out.length - 1]!.events.push(e);
    }
  }
  return out.filter((s) => s.label !== null || s.events.length > 0);
}

export function plotTypeOf(s: unknown): PlotType | null {
  return typeof s === 'string' && isPlotType(s) ? s : null;
}
