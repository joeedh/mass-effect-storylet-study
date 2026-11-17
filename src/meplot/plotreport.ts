/**
 * Readable reports of plot state files, their differences and PlotHarness logs, naming each value
 * through the catalog and the storylet content (`meplot plot show|diff|log`).
 */
import type { Content } from '../storylet/model.ts';
import type { Catalog } from './catalog.ts';
import { diffStates, elementRef, entries, nameOf, plotTypeOf, scenes } from './plotstate.ts';
import type { Game, LogEvent, Named, PlotState, PlotValue, TableName } from './plotstate.ts';

/** What the storylet content calls plot elements: variables by canonical ref, lifted conditions by ref. */
export interface ContentNames {
  readonly vars: ReadonlyMap<string, string>;
  readonly conditions: ReadonlyMap<string, string>;
}

export function contentNames(content: Content | null): ContentNames {
  const vars = new Map<string, string>();
  const conditions = new Map<string, string>();
  if (content !== null) {
    for (const [ref, decl] of content.byRef) vars.set(ref, decl.name);
    for (const c of content.conditions.values()) if (c.ref !== null) conditions.set(c.ref, c.name);
  }
  return { vars, conditions };
}

export interface ReportContext {
  readonly catalog: Catalog | null;
  readonly names: ContentNames;
}

export interface Filter {
  /** Only values bound to a storylet variable. */
  readonly bound?: boolean;
  /** Only values whose refs, path or storylet name match. */
  readonly grep?: RegExp;
}

function fmtValue(v: PlotValue): string {
  return String(v);
}

function label(ctx: ReportContext, n: Named): string {
  const parts = [n.local === n.canonical ? n.local : `${n.local} (= ${n.canonical})`];
  const v = ctx.names.vars.get(n.canonical);
  if (v !== undefined) parts.push(`[${v}]`);
  if (n.path !== null) parts.push(n.path);
  return parts.join('  ');
}

function keep(ctx: ReportContext, n: Named, f: Filter): boolean {
  const v = ctx.names.vars.get(n.canonical);
  if (f.bound === true && v === undefined) return false;
  if (f.grep !== undefined) {
    const hay = [n.local, n.canonical, n.path ?? '', v ?? ''].join(' ');
    if (!f.grep.test(hay)) return false;
  }
  return true;
}

function tablePrefix(table: TableName): string {
  return table === 'me1Record' ? 'ME1 record: ' : '';
}

export function showReport(ctx: ReportContext, state: PlotState, f: Filter = {}): string[] {
  const out = [
    `${state.game} ${state.complete ? 'snapshot' : 'patch'}${state.source === undefined ? '' : ` (${state.source})`}`,
  ];
  let shown = 0;
  const all = entries(state);
  for (const e of all) {
    const n = nameOf(ctx.catalog, state.game, e.table, e.type, e.id);
    if (!keep(ctx, n, f)) continue;
    shown++;
    out.push(`  ${tablePrefix(e.table)}${fmtValue(e.value).padEnd(6)} ${label(ctx, n)}`);
  }
  out.push(`${shown} of ${all.length} values shown`);
  return out;
}

export function diffReport(
  ctx: ReportContext,
  a: PlotState,
  b: PlotState,
  f: Filter = {},
): string[] {
  const out: string[] = [];
  if (!a.complete || !b.complete) {
    out.push('(a patch lists only some values: anything it leaves out counts as the default here)');
  }
  const changes = diffStates(a, b);
  let shown = 0;
  for (const c of changes) {
    const n = nameOf(ctx.catalog, a.game, c.table, c.type, c.id);
    if (!keep(ctx, n, f)) continue;
    shown++;
    out.push(
      `  ${tablePrefix(c.table)}${`${fmtValue(c.old)} -> ${fmtValue(c.new)}`.padEnd(16)} ${label(ctx, n)}`,
    );
  }
  out.push(`${shown} of ${changes.length} changes shown`);
  return out;
}

const KISMET_KIND: Readonly<Record<string, 'cond' | 'trans'>> = {
  conditional         : 'cond',
  'conditional-script': 'cond',
  transition          : 'trans',
  'transition-script' : 'trans',
  consequence         : 'trans',
};

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** A conditional or transition by local ref, with its plot-database path and storylet name. */
function elementLabel(ctx: ReportContext, game: Game, kind: 'cond' | 'trans', id: number): string {
  const ref = elementRef(game, kind, id);
  const parts = [ref];
  const cond = ctx.names.conditions.get(ref);
  if (cond !== undefined) parts.push(`[${cond}]`);
  const el = ctx.catalog?.get(ref);
  if (el !== undefined) parts.push(`${el.db}:${el.path}`);
  return parts.join('  ');
}

function causeText(ctx: ReportContext, game: Game, cause: unknown): string {
  if (typeof cause !== 'object' || cause === null) return '';
  const c = cause as Record<string, unknown>;
  const kind = typeof c.kind === 'string' ? c.kind : '?';
  const id = num(c.id);
  const ek = KISMET_KIND[kind];
  if (id === null) return `  <- ${kind}`;
  return `  <- ${kind} ${ek === undefined ? String(id) : elementLabel(ctx, game, ek, id)}`;
}

function eventLine(ctx: ReportContext, game: Game, e: LogEvent): string | null {
  const t = num(e.t);
  const head = `${t === null ? '' : t.toFixed(3).padStart(10)} `;
  const id = num(e.id);
  const ek = KISMET_KIND[e.event];
  switch (e.event) {
    case 'write': {
      const type = plotTypeOf(e.type);
      if (type === null || id === null) return `${head}write (malformed) ${JSON.stringify(e)}`;
      const n = nameOf(ctx.catalog, game, 'main', type, id);
      return `${head}write  ${String(e.old)} -> ${String(e.new)}  ${label(ctx, n)}${causeText(ctx, game, e.cause)}`;
    }
    case 'load':
      return `${head}load   ${typeof e.map === 'string' ? e.map : ''}`;
    case 'start':
      return `${head}start  ${JSON.stringify({ game: e.game, version: e.version, hooks: e.hooks })}`;
    case 'command':
      return `${head}command ${String(e.text)}${e.ok === false ? '  FAILED' : ''}${typeof e.message === 'string' && e.message ? `: ${e.message}` : ''}`;
    case 'error':
      return `${head}ERROR  ${String(e.message)}`;
    case 'state':
    case 'check-state': {
      const r = typeof e.result === 'boolean' ? ` -> ${e.result}` : '';
      if (id === null) return `${head}${e.event} ${JSON.stringify(e)}`;
      // A state check names a plot bool by its plot id.
      const n = nameOf(ctx.catalog, game, 'main', 'bool', id);
      return `${head}${e.event.padEnd(6)} ${label(ctx, n)}${r}`;
    }
    default: {
      // LE1's transition functions don't receive their id: outside a Kismet node, only the
      // function name is known.
      const fn = typeof e.function === 'string' ? e.function : null;
      if (ek !== undefined && id === null && fn !== null) return `${head}${e.event} ${fn}`;
      if (ek === undefined || id === null) return `${head}${e.event} ${JSON.stringify(e)}`;
      const p = num(e.param);
      const r = typeof e.result === 'boolean' ? ` -> ${e.result}` : '';
      return `${head}${e.event.padEnd(6)} ${elementLabel(ctx, game, ek, id)}${p === null ? '' : ` (param ${p})`}${r}`;
    }
  }
}

export interface LogFilter extends Filter {
  /** Only writes. */
  readonly writes?: boolean;
}

export function logReport(
  ctx: ReportContext,
  game: Game,
  events: readonly LogEvent[],
  f: LogFilter = {},
): string[] {
  const out: string[] = [];
  const all = scenes(events);
  const launches = all.at(-1)?.launch ?? 1;
  for (const scene of all) {
    const writes = scene.events.filter((e) => e.event === 'write');
    const launch = launches > 1 ? `launch ${scene.launch}, ` : '';
    const label = scene.label === null ? '(before the first mark)' : `mark: ${scene.label}`;
    out.push(`== ${launch}${label}: ${writes.length} writes, ${scene.events.length} events`);
    for (const e of scene.events) {
      if (f.writes === true && e.event !== 'write') continue;
      if (e.event === 'write' && (f.bound === true || f.grep !== undefined)) {
        const type = plotTypeOf(e.type);
        const id = num(e.id);
        if (type === null || id === null) continue;
        if (!keep(ctx, nameOf(ctx.catalog, game, 'main', type, id), f)) continue;
      } else if (e.event !== 'write' && (f.bound === true || f.grep !== undefined)) {
        continue;
      }
      const line = eventLine(ctx, game, e);
      if (line !== null) out.push(line);
    }
  }
  return out;
}
