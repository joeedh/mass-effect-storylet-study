/**
 * meplot: extract and inspect the Mass Effect trilogy plot databases.
 *
 *     meplot fetch                     download the pinned plot databases into build/plotdb
 *     meplot build                     write build/catalog.json, build/plotgraph.json, build/outlines/
 *     meplot find me1 'Virmire.*Kaidan' [--type State]
 *     meplot show me1.bool.3828        one element (+ aliases in later games)
 *     meplot resolve 'me1:CH2_Virmire.The_Choice.Rescued_Kaidan'
 *     meplot outline 'me1:CH2_Virmire.The_Choice'
 *     meplot bind NAME=SPEC ...        print storylet `vars:`/`conditions:` YAML for plot elements
 *                                      (SPEC is a ref or a path; conditionals are lifted with their code)
 *     meplot gamecode me3.cond.1043    the game's own code for a conditional (needs an export,
 *                                      see docs/gamedata.md)
 *     meplot lifted [--emit DIR]       lifted conditions and bound transitions against the game (needs exports)
 *     meplot uses me1.bool.3021 [--all]  where each game touches a plot id (needs exports)
 *     meplot effects me1.trans.2302    what a transition does, from the game's state event maps
 *     meplot plot show STATE.json [--bound] [--grep RE]   a plot state file, by name
 *     meplot plot diff A.json B.json [--bound] [--grep RE] what changed between two snapshots
 *     meplot plot log LOG.jsonl [--writes] [--bound]       a PlotHarness log, by name, per mark
 */
import fs from 'node:fs';
import path from 'node:path';
import { Argument } from 'commander';
import type { Command } from 'commander';
import {
  BUILD,
  CONTENT,
  GAMEDATA,
  PLOTDB,
  collect,
  int,
  program,
  runCli,
  userPath,
} from '../cli-common.ts';
import {
  checkLifted,
  contentEmissions,
  liftedFails,
  liftedReport,
} from '../storylet/compile/lifted.ts';
import { bindingsFail, bindingsReport, checkBindings } from '../storylet/compile/effects.ts';
import { loadContent } from '../storylet/loader.ts';
import * as py from '../storylet/pycompat.ts';
import { loadCatalog, parseRef } from './catalog.ts';
import type { Catalog, Element } from './catalog.ts';
import { fetchPlotDb, haveDatabases } from './fetch.ts';
import {
  GameDataError,
  exportGame,
  gamecodeReport,
  haveGameData,
  loadGameData,
} from './gamedata.ts';
import type { GameData } from './gamedata.ts';
import { effectsReport, usesReport } from './gameuses.ts';
import { graphJson } from './graph.ts';
import { outline } from './outline.ts';
import { contentNames, diffReport, logReport, showReport } from './plotreport.ts';
import type { ReportContext } from './plotreport.ts';
import {
  GAMES,
  PlotFormatError,
  isGame,
  logGame,
  parsePlotLog,
  parsePlotState,
} from './plotstate.ts';
import type { Game, PlotState } from './plotstate.ts';

/** The catalog, fetching the plot databases first if they are missing. */
export async function getCatalog(plotdb: string = PLOTDB): Promise<Catalog> {
  if (!haveDatabases(plotdb)) await fetchPlotDb(plotdb);
  return loadCatalog(plotdb);
}

function fmt(cat: Catalog, el: Element): string {
  let extra = '';
  if (el.kind === 'cond') extra = `  := ${cat.conditionCode(el) ?? 'None'}`;
  else if (el.argument !== null) extra = `  arg=${el.argument}`;
  const canon = el.canonical !== el.ref ? ` -> ${el.canonical}` : '';
  return `${el.ref.padEnd(18)}${canon} ${el.typeName.padEnd(12)} ${el.db}:${el.path}${extra}`;
}

/** A Python dict repr of string -> number, as `meplot build` printed its stats. */
function dictRepr(d: Readonly<Record<string, number>>): string {
  return `{${Object.entries(d)
    .map(([k, v]) => `${py.repr(k)}: ${v}`)
    .join(', ')}}`;
}

function lookup(cat: Catalog, spec: string): Element[] {
  if (spec.includes(':')) return cat.resolvePath(spec);
  const el = cat.get(spec);
  return el === undefined ? [] : [el];
}

function build() {
  const cli = program('meplot', 'Extract and inspect the Mass Effect trilogy plot databases.');

  cli
    .command('fetch')
    .option('--force', 'download even if the databases are present')
    .action(async (o: { force?: true }) => {
      for (const p of await fetchPlotDb(PLOTDB, o.force === true)) console.log(p);
    });

  cli.command('build').action(async () => {
    const cat = await getCatalog();
    fs.mkdirSync(BUILD, { recursive: true });
    fs.writeFileSync(path.join(BUILD, 'catalog.json'), JSON.stringify(cat.toJson()), 'utf8');
    const g = graphJson(cat);
    fs.writeFileSync(path.join(BUILD, 'plotgraph.json'), JSON.stringify(g), 'utf8');
    let n = 0;
    for (const db of cat.dbs.values()) {
      for (const root of db.roots()) {
        for (const rid of root.children) {
          const region = db.elements.get(rid)!;
          const dir = path.join(BUILD, 'outlines', db.db);
          fs.mkdirSync(dir, { recursive: true });
          fs.writeFileSync(path.join(dir, `${region.label}.md`), outline(cat, region), 'utf8');
          n++;
        }
      }
    }
    fs.writeFileSync(path.join(BUILD, 'anomalies.txt'), cat.anomalies.join('\n') + '\n', 'utf8');
    const elements = [...cat.dbs.values()].reduce((sum, d) => sum + d.elements.size, 0);
    console.log(
      `catalog: ${elements} elements; graph: ${g.edges.length} edges ${dictRepr(g.stats)}; outlines: ${n}; anomalies: ${cat.anomalies.length}`,
    );
  });

  cli
    .command('find')
    .addArgument(new Argument('<game>').choices(['me1', 'me2', 'me3', 'any']))
    .argument('<pattern>', 'a regular expression matched against element paths')
    .option(
      '--type <type>',
      'element type or kind filter (State, bool, Conditional, ...)',
      collect,
      [],
    )
    .option('--native', 'hide LE3 import-region aliases')
    .action(async (game: string, pattern: string, o: { type: string[]; native?: true }) => {
      const cat = await getCatalog();
      let hits = cat.search(game === 'any' ? null : game, pattern, o.type);
      if (o.native) hits = hits.filter((h) => h.importRegion === null);
      for (const el of hits) console.log(fmt(cat, el));
      process.exitCode = hits.length ? 0 : 1;
    });

  cli
    .command('show')
    .argument('<ref>')
    .action(async (ref: string) => {
      const cat = await getCatalog();
      const el = cat.get(ref);
      if (el === undefined) {
        console.error(`unknown ref ${ref}`);
        process.exitCode = 1;
        return;
      }
      console.log(fmt(cat, el));
      for (const al of cat.aliases.get(el.canonical) ?? []) console.log('  alias: ' + fmt(cat, al));
    });

  cli
    .command('resolve')
    .argument('<spec>')
    .action(async (spec: string) => {
      const cat = await getCatalog();
      const hits = cat.resolvePath(spec);
      for (const el of hits) console.log(fmt(cat, el));
      if (hits.length > 1) console.error('ambiguous: append #<plotid> to disambiguate');
      process.exitCode = hits.length === 1 ? 0 : 1;
    });

  cli
    .command('outline')
    .argument('<spec>')
    .option('--depth <n>', 'maximum depth', int, 99)
    .option('--no-flags', 'omit leaf conversation flags')
    .action(async (spec: string, o: { depth: number; flags: boolean }) => {
      const cat = await getCatalog();
      const hits = lookup(cat, spec);
      if (!hits.length) {
        console.error('not found');
        process.exitCode = 1;
        return;
      }
      for (const h of hits) console.log(outline(cat, h, o.depth, !o.flags));
    });

  cli
    .command('bind')
    .argument('<pairs...>', 'NAME=SPEC')
    .action(async (pairs: string[]) => {
      const cat = await getCatalog();
      const varsOut: string[] = [];
      const condsOut: string[] = [];
      let rc = 0;
      for (const pair of pairs) {
        const i = pair.indexOf('=');
        const [name, spec] = i < 0 ? [pair, ''] : [pair.slice(0, i), pair.slice(i + 1)];
        const hits = lookup(cat, spec);
        if (hits.length !== 1) {
          console.error(`# ${name}: ${spec} -> ${hits.length} matches`);
          rc = 1;
          continue;
        }
        const el = hits[0]!;
        const canon = cat.get(el.canonical) ?? el;
        if (el.kind === 'cond') {
          condsOut.push(
            `  ${name}:\n    ref: ${el.ref}\n    path: "${el.db}:${el.path}"\n    code: "${cat.conditionCode(el) ?? 'None'}"`,
          );
        } else if (el.isState) {
          varsOut.push(`  ${name}: {ref: ${canon.ref}, path: "${canon.db}:${canon.path}"}`);
        } else {
          console.error(`# ${name}: ${el.ref} is a ${el.typeName}, not bindable`);
          rc = 1;
        }
      }
      if (condsOut.length) console.log('conditions:\n' + condsOut.join('\n'));
      if (varsOut.length) console.log('vars:\n' + varsOut.join('\n'));
      process.exitCode = rc;
    });

  cli
    .command('gamecode')
    .description("the game's own code for a conditional, from a me-gamedata-export export")
    .argument('<ref>', 'a conditional ref, e.g. me3.cond.1043')
    .action((ref: string) => {
      const parsed = parseRef(ref);
      const game = parsed === null ? null : exportGame(parsed[0]);
      if (parsed === null || game === null || parsed[1] !== 'cond') {
        console.error(`${ref} is not a conditional ref like me3.cond.1043`);
        process.exitCode = 1;
        return;
      }
      try {
        const data = loadGameData(GAMEDATA, game);
        const cat = haveDatabases(PLOTDB) ? loadCatalog(PLOTDB) : null;
        const el = cat?.get(ref);
        const dbCode = cat !== null && el !== undefined ? (cat.conditionCode(el) ?? null) : null;
        console.log(gamecodeReport(data, ref, parsed[2], dbCode));
      } catch (e) {
        if (!(e instanceof GameDataError)) throw e;
        console.error(e.message);
        process.exitCode = 1;
      }
    });

  cli
    .command('uses')
    .description('every place each game touches a plot id, from game data exports')
    .argument('<ref>', 'e.g. me3.cond.1043, me1.bool.3021 or me1.trans.2302')
    .option('--all', "also list shadowed copies, which the game doesn't load")
    .action((ref: string, o: { all?: true }) => {
      try {
        const exports = new Map<Game, GameData>();
        for (const g of GAMES) {
          if (haveGameData(GAMEDATA, g)) exports.set(g, loadGameData(GAMEDATA, g));
        }
        const cat = haveDatabases(PLOTDB) ? loadCatalog(PLOTDB) : null;
        const report = usesReport(cat, exports, ref, o.all === true);
        if (report === null) {
          console.error(`${ref} is not a plot ref like me3.cond.1043 or me1.bool.3021`);
          process.exitCode = 1;
          return;
        }
        console.log(report);
      } catch (e) {
        if (!(e instanceof GameDataError)) throw e;
        console.error(e.message);
        process.exitCode = 1;
      }
    });

  cli
    .command('effects')
    .description("what a transition does, from the game's state event maps")
    .argument('<ref>', 'a transition ref, e.g. me1.trans.2302')
    .action((ref: string) => {
      const parsed = parseRef(ref);
      const game = parsed === null ? null : exportGame(parsed[0]);
      if (parsed === null || game === null || parsed[1] !== 'trans') {
        console.error(`${ref} is not a transition ref like me1.trans.2302`);
        process.exitCode = 1;
        return;
      }
      try {
        const data = loadGameData(GAMEDATA, game);
        const cat = haveDatabases(PLOTDB) ? loadCatalog(PLOTDB) : null;
        console.log(effectsReport(cat, data, ref));
      } catch (e) {
        if (!(e instanceof GameDataError)) throw e;
        console.error(e.message);
        process.exitCode = 1;
      }
    });

  cli
    .command('lifted')
    .description("each lifted condition's code, and each bound transition, against the game's")
    .option(
      '--emit <dir>',
      'also write compile-input-<game>.json: the content code, for GameDataExport compile',
    )
    .action(async (o: { emit?: string }) => {
      const cat = await getCatalog();
      if (o.emit !== undefined) {
        const dir = userPath(o.emit);
        fs.mkdirSync(dir, { recursive: true });
        for (const [g, list] of contentEmissions(loadContent(CONTENT), cat)) {
          const file = path.join(dir, `compile-input-${g}.json`);
          fs.writeFileSync(file, JSON.stringify(list, null, 2) + '\n', 'utf8');
          console.log(`wrote ${list.length} conditions to ${file}`);
        }
      }
      const exports = new Map<Game, GameData>();
      for (const g of GAMES) {
        if (haveGameData(GAMEDATA, g)) exports.set(g, loadGameData(GAMEDATA, g));
      }
      if (exports.size === 0) {
        console.log(
          'no game data exports in build/gamedata; nothing compared (see docs/gamedata.md)',
        );
      }
      const content = loadContent(CONTENT);
      const rows = checkLifted(content, cat, exports);
      console.log(liftedReport(rows));
      const bound = checkBindings(content, (r) => cat.canonical(r), exports);
      console.log(bindingsReport(bound));
      if (liftedFails(rows) || bindingsFail(bound)) process.exitCode = 1;
    });

  const plot = cli
    .command('plot')
    .description('read plot state files and PlotHarness logs (docs/modding.md, test harness)');

  const filterOptions = (c: Command): Command =>
    c
      .option('--bound', 'only values bound to a storylet variable')
      .option('--grep <regex>', 'only values whose refs, path or storylet name match');

  filterOptions(plot.command('show').argument('<state>', 'plot state JSON file')).action(
    async (file: string, o: PlotFilterOptions) => {
      await withPlot(async () => {
        const state = readState(file);
        print(showReport(await reportContext(), state, plotFilter(o)));
      });
    },
  );

  filterOptions(
    plot
      .command('diff')
      .argument('<before>', 'plot state JSON')
      .argument('<after>', 'plot state JSON'),
  ).action(async (a: string, b: string, o: PlotFilterOptions) => {
    await withPlot(async () => {
      print(diffReport(await reportContext(), readState(a), readState(b), plotFilter(o)));
    });
  });

  filterOptions(
    plot
      .command('log')
      .argument('<log>', 'PlotHarness plot-log.jsonl')
      .option('--game <game>', 'the game, when the log has no start event (le1, le2, le3)')
      .option('--writes', 'only writes'),
  ).action(async (file: string, o: PlotFilterOptions & { game?: string; writes?: true }) => {
    await withPlot(async () => {
      const { events, bad } = parsePlotLog(fs.readFileSync(userPath(file), 'utf8'));
      for (const b of bad) console.error(`skipped ${b}`);
      const game = o.game ?? logGame(events);
      if (game === null || !isGame(game)) {
        throw new PlotFormatError('the log has no start event naming its game; pass --game');
      }
      const f = { ...plotFilter(o), ...(o.writes ? { writes: true } : {}) };
      print(logReport(await reportContext(), game, events, f));
    });
  });

  return cli;
}

interface PlotFilterOptions {
  bound?: true;
  grep?: string;
}

function plotFilter(o: PlotFilterOptions): { bound?: boolean; grep?: RegExp } {
  return {
    ...(o.bound ? { bound: true } : {}),
    ...(o.grep === undefined ? {} : { grep: new RegExp(o.grep, 'i') }),
  };
}

function readState(file: string): PlotState {
  return parsePlotState(fs.readFileSync(userPath(file), 'utf8'), file);
}

function print(lines: readonly string[]): void {
  for (const l of lines) console.log(l);
}

/** Names come from the catalog and the storylet content; without either, refs are shown bare. */
async function reportContext(): Promise<ReportContext> {
  let catalog: Catalog | null = null;
  try {
    catalog = await getCatalog();
  } catch (e) {
    console.error(`(plot catalog unavailable: ${e instanceof Error ? e.message : String(e)})`);
  }
  const content = loadContent(CONTENT);
  return { catalog, names: contentNames(content.errors.length ? null : content) };
}

async function withPlot(body: () => Promise<void>): Promise<void> {
  try {
    await body();
  } catch (e) {
    if (!(e instanceof PlotFormatError)) throw e;
    console.error(e.message);
    process.exitCode = 1;
  }
}

if (import.meta.main) await runCli(build(), process.argv.slice(2));
