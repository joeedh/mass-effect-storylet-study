/**
 * storylet: validate, simulate and graph the trilogy storylet content.
 *
 *     storylet validate [--no-catalog] [--runs N] [--compile lifted|NAME ...]
 *     storylet simulate [--seed S] [--set name=value ...] [--choose storylet=choice ...]
 *     storylet plotstate --game le3 [simulate options] [--until STORYLET] [--only RE] [--text]
 *                                              a career's plot writes as a save patch
 *     storylet explore [--max-states N]
 *     storylet graph [--format dot|mermaid|json] [--game me1] [-o FILE]
 *     storylet coverage [-o FILE]
 *     storylet kinds [--game me1] [--json] [-v]  lifted/observed/authored/simulation-only per storylet
 *     storylet compile changes/NAME.yaml [-o build/mod/NAME]
 *                                              a change set's mod sources (docs/compiling.md)
 *     storylet available [--set ...]           what could fire from a given state
 *     storylet atlas [-o build/atlas.html]     interactive HTML map of the derived graph
 *     storylet outcomes [--runs N] [--start me1|me2|me3] [--expr EXPR ...]
 *                                              distribution of end-of-campaign values
 *     storylet experiment changes/NAME.yaml [--runs N] [--start ...] [--expr EXPR ...] [--within EXPR]
 *                                              a change set against the content, run by run
 */
import fs from 'node:fs';
import path from 'node:path';
import { Option as CliOption } from 'commander';
import type { Command } from 'commander';
import {
  BUILD,
  CONTENT,
  GAMEDATA,
  ROOT,
  collect,
  int,
  program,
  runCli,
  userPath,
} from '../cli-common.ts';
import type { Catalog } from '../meplot/catalog.ts';
import { getCatalog } from '../meplot/cli.ts';
import { haveGameData, loadGameData } from '../meplot/gamedata.ts';
import type { GameData } from '../meplot/gamedata.ts';
import { gateFinderOf } from '../meplot/gates.ts';
import { haveGraphs } from '../meplot/graphs.ts';
import { GAMES, entries, formatPlotState, formatTextPatch } from '../meplot/plotstate.ts';
import type { Game } from '../meplot/plotstate.ts';
import { buildAtlas } from './atlas.ts';
import { catalogHolds, prefixHolds } from './compile/analyze.ts';
import {
  allocationErrors,
  catalogPlotIds,
  compileChangeSet,
  contentOperations,
  loadChangeSetParts,
  overlayChecks,
  sharedStarts,
  writeModSources,
} from './compile/changes.ts';
import type { ChangeSet, Compiled } from './compile/changes.ts';
import { bindingsReport } from './compile/effects.ts';
import { conditionReach, reachReport } from './compile/gating.ts';
import { classify, kindsJson, kindsText } from './compile/kinds.ts';
import { checkLifted } from './compile/lifted.ts';
import { BASE_MAP, compileTransitions } from './compile/transitions.ts';
import { idNeeds } from './compile/convgraph.ts';
import { CompileError } from './compile/tree.ts';
import { Engine, coverage } from './engine.ts';
import {
  compare,
  experimentReport,
  newOptions,
  overlayBaseline,
  pairedRuns,
  warmUp,
  withConditions,
  withNewOptions,
  withoutGameWrites,
} from './experiment.ts';
import type { Policy, State } from './engine.ts';
import { parse } from './expr.ts';
import * as graph from './graph.ts';
import { loadContent } from './loader.ts';
import {
  baseHashes,
  hasContentBlock,
  listOverlays,
  loadContentWithOverlay,
  OverlayError,
} from './overlay.ts';
import type { Content } from './model.ts';
import { coverageMarkdown, questCoverage } from './porting.ts';
import { careerPatch } from './plotpatch.ts';
import { PyRandom } from './pyrandom.ts';
import * as py from './pycompat.ts';
import type { Value } from './pycompat.ts';
import { validate } from './validate.ts';
import { allocatedRanges, registerModIds } from './modids.ts';

const DEFAULT_OUTCOMES: readonly (readonly [string, string])[] = [
  [
    'career reached',
    "me3.end.made_final_decision ? 'ME3 ending' : (story.me3.refused ? 'refused' : (story.me2.shepard_dead ? 'died in ME2' : 'incomplete'))",
  ],
  [
    'ending',
    "me3.end.chose_red ? 'destroy' : (me3.end.chose_blue ? 'control' : (me3.end.chose_green ? 'synthesis' : (story.me3.refused ? 'refuse' : '-')))",
  ],
  [
    'EMS band',
    "me3.ems.current_rating < 1750 ? '<1750' : (me3.ems.current_rating < 2350 ? '1750-2349' : (me3.ems.current_rating < 2800 ? '2350-2799' : (me3.ems.current_rating < 4000 ? '2800-3999' : '>=4000')))",
  ],
  [
    'Earth',
    "me3.end.earth_ok ? 'ok' : (me3.end.earth_devastated ? 'devastated' : (me3.end.earth_destroyed ? 'destroyed' : '-'))",
  ],
  ['Shepard survives', 'me3.end.shepard_alive'],
  [
    'genophage',
    "me3.genophage.cure_real ? 'cured' : (me3.genophage.cure_sabotaged ? 'sabotaged' : '-')",
  ],
  [
    'Rannoch',
    "me3.rannoch.peace ? 'peace' : (me3.rannoch.quarians_dead ? 'geth won' : (me3.rannoch.geth_destroyed ? 'quarians won' : '-'))",
  ],
  ['Wrex dead by ME3', 'me3.fate.wrex_dead'],
  ['Urdnot leader', "me3.genophage.wreav_leads ? 'Wreav' : 'Wrex'"],
  [
    'ME2 squad deaths',
    'count(me2.squad.miranda.dead, me2.squad.jacob.dead, me2.squad.jack.dead, me2.squad.legion.dead, me2.squad.kasumi.dead, me2.squad.garrus.dead, me2.squad.thane.dead, me2.squad.tali.dead, me2.squad.mordin.dead, me2.squad.grunt.dead, me2.squad.samara.dead, me2.squad.zaeed.dead)',
  ],
];

/** The catalog, with the content's mod-owned ids in it (`modids.ts`). */
async function catalogFor(required: boolean, content: Content): Promise<Catalog | null> {
  try {
    const catalog = await getCatalog();
    registerModIds(catalog, content);
    return catalog;
  } catch (e) {
    // network unavailable etc.
    if (required) throw e;
    console.error(
      `(plot catalog unavailable: ${e instanceof Error ? e.message : String(e)}; skipping binding checks)`,
    );
    return null;
  }
}

function parseValue(v: string): Value {
  if (v === 'true' || v === 'false') return v === 'true';
  if (/^\s*[+-]?\d+\s*$/.test(v)) return Number.parseInt(v, 10);
  return py.toFloat(v);
}

function splitPair(s: string): [string, string] {
  const i = s.indexOf('=');
  if (i < 0) throw new Error(`expected NAME=VALUE, got '${s}'`);
  return [s.slice(0, i), s.slice(i + 1)];
}

function filterGame(content: Content, game: string | undefined): Content {
  return py.nonEmpty(game) ? content.filtered((st) => st.game === game) : content;
}

/** Load content, with an overlay on top if given, or report its errors and return null. */
function loaded(cmd: Command, overlay?: string): Content | null {
  const root = cmd.optsWithGlobals<{ content: string }>().content;
  let content: Content;
  try {
    content = overlay === undefined ? loadContent(root) : loadContentWithOverlay(root, overlay);
  } catch (e) {
    if (!(e instanceof OverlayError)) throw e;
    console.error('ERROR   ' + e.message);
    process.exitCode = 1;
    return null;
  }
  for (const w of content.warnings) console.error('WARNING ' + w);
  if (!content.errors.length) return content;
  for (const e of content.errors) console.error('ERROR   ' + e);
  process.exitCode = 1;
  return null;
}

/** Python's `Counter` key: `true`, `1` and `1.0` count as the same value. */
function counterKey(v: Value): string {
  return typeof v === 'string' ? `s:${v}` : `n:${Number(v)}`;
}

/** Random choices, except that `--choose STORYLET=CHOICE` pairs are taken whenever offered. */
function forcingPolicy(rng: PyRandom, choose: readonly string[]): Policy {
  const forced = new Map(choose.map((s) => splitPair(s)));
  return (_state, opts) => {
    for (const opt of opts) if (forced.get(opt[0].id) === opt[1]) return opt;
    const filtered = opts.filter(([s, c]) => !forced.has(s.id) || c === forced.get(s.id));
    return rng.choice(filtered.length ? filtered : opts);
  };
}

/** Each conversation's id needs, beside what the ledger gives its overlay. */
function printIdNeeds(content: Content, changes: ChangeSet): void {
  const game = `me${changes.game.slice(2)}`;
  const given = (kind: 'tlk' | 'node_ids' | 'cond'): number =>
    allocatedRanges(content, changes.name, game, kind).reduce((n, [a, b]) => n + b - a + 1, 0);
  const s = (n: number, what: string): string => `${n} ${what}${n === 1 ? '' : 's'}`;
  for (const c of changes.conversations) {
    const n = idNeeds(c.graph);
    console.log(
      `ids       ${c.storylet} needs ${s(n.strings, 'string')}, ${s(n.nodes, 'node')} and ${s(n.conditionals, 'conditional')}; the ledger gives ${changes.name} ${given('tlk')}, ${given('node_ids')} and ${given('cond')}`,
    );
  }
}

/** Each compiled condition's `changed`/`unchanged` line, and a changed one's reach. */
function printReaches(
  content: Content,
  catalog: Catalog,
  changes: ChangeSet,
  compiled: readonly Compiled[],
  data: GameData | null,
): void {
  const changed = compiled.filter((c) => c.changed);
  const copies =
    data === null || changed.length === 0
      ? []
      : checkLifted(content, catalog, new Map([[changes.game, data]]));
  const finder = data !== null && haveGraphs(data) ? gateFinderOf(data) : null;
  const prefix = `me${changes.game.slice(2)}`;
  for (const c of compiled) {
    console.log(`${c.changed ? 'changed  ' : 'unchanged'} ${c.id}  ${c.name}`);
    if (!c.changed) continue;
    if (data === null) {
      console.log(`  reach unknown: no ${changes.game} export in build/gamedata`);
      continue;
    }
    const reach = conditionReach(content, catalog, data, finder, c.id);
    const repeats = copies.find((r) => r.name === c.name)?.copies ?? [];
    console.log(reachReport(reach, prefix, repeats, new Set(changed.map((x) => x.id))));
  }
}

function build(): Command {
  const cli = program('storylet', 'Validate, simulate and graph the trilogy storylet content.');
  cli.option('--content <dir>', 'content directory', (p) => userPath(p), CONTENT);

  cli
    .command('validate')
    .option('--no-catalog', 'skip checks against the plot databases')
    .option('--runs <n>', 'simulated playthroughs', int, 300)
    .option('-v, --verbose', 'print info lines too')
    .option(
      '--compile <name>',
      "check a condition is compilable: 'lifted', a condition, a storylet, or storylet/choice (repeatable)",
      collect,
      [],
    )
    .option('--overlay <path>', 'validate the content with this overlay (a change set) on top')
    .option('--overlays', 'validate the content with each overlay in changes/ on top, in turn')
    .action(
      async (
        o: {
          catalog: boolean;
          runs: number;
          verbose?: true;
          compile: string[];
          overlay?: string;
          overlays?: true;
        },
        cmd: Command,
      ) => {
        const root = cmd.optsWithGlobals<{ content: string }>().content;
        if (o.overlay !== undefined || o.overlays === true) {
          const targets =
            o.overlay !== undefined
              ? [userPath(o.overlay)]
              : listOverlays(path.join(ROOT, 'changes'));
          let failed = 0;
          for (const t of targets) {
            console.log(`== ${path.relative(ROOT, t)}`);
            let content: Content;
            try {
              content = loadContentWithOverlay(root, t);
            } catch (e) {
              if (!(e instanceof OverlayError)) throw e;
              console.log('ERROR   ' + e.message);
              failed++;
              continue;
            }
            const catalog = o.catalog ? await catalogFor(false, content) : null;
            // Without a content: block the merged content is the base: no need to simulate it again.
            const rep = validate(content, {
              catalog,
              runs   : hasContentBlock(t) ? o.runs : 0,
              compile: o.compile,
            });
            const extra =
              catalog === null
                ? { errors: [], info: ['change-set checks: skipped with --no-catalog'] }
                : overlayChecks(
                    t,
                    content,
                    (r) => catalogPlotIds(catalog).canonical(r),
                    (g) => (haveGameData(GAMEDATA, g) ? loadGameData(GAMEDATA, g) : null),
                  );
            const errors = [...rep.errors, ...extra.errors];
            for (const e of errors) console.log('ERROR   ' + e);
            for (const w of rep.warnings) console.log('warning ' + w);
            for (const i of [...rep.info, ...extra.info]) {
              if (o.verbose || i.startsWith('simulated') || extra.info.includes(i)) {
                console.log('info    ' + i);
              }
            }
            console.log(
              `${content.storylets.size} storylets, ${content.vars.size} vars: ${errors.length} errors, ${rep.warnings.length} warnings`,
            );
            if (errors.length) failed++;
          }
          console.log(`${targets.length} overlays: ${failed} with errors`);
          process.exitCode = failed === 0 ? 0 : 1;
          return;
        }
        const content = loadContent(root);
        const rep = validate(content, {
          catalog: o.catalog ? await catalogFor(false, content) : null,
          runs   : o.runs,
          compile: o.compile,
        });
        for (const e of rep.errors) console.log('ERROR   ' + e);
        for (const w of rep.warnings) console.log('warning ' + w);
        for (const i of rep.info) {
          if (o.verbose || i.startsWith('simulated')) console.log('info    ' + i);
        }
        console.log(
          `${content.storylets.size} storylets, ${content.vars.size} vars: ${rep.errors.length} errors, ${rep.warnings.length} warnings`,
        );
        process.exitCode = rep.ok ? 0 : 1;
      },
    );

  for (const name of ['simulate', 'available'] as const) {
    cli
      .command(name)
      .option('--seed <n>', 'random seed', int)
      .option('--set <NAME=VALUE>', 'override a variable in the starting state', collect, [])
      .option(
        '--choose <STORYLET=CHOICE>',
        'force a choice whenever that storylet fires',
        collect,
        [],
      )
      .option('--state', 'print final state')
      .action(
        (o: { seed?: number; set: string[]; choose: string[]; state?: true }, cmd: Command) => {
          const content = loaded(cmd);
          if (content === null) return;
          const engine = new Engine(content);
          const overrides = Object.fromEntries(
            o.set.map((s) => splitPair(s)).map(([k, v]) => [k, parseValue(v)]),
          );
          const state = engine.initial(overrides);
          if (name === 'available') {
            for (const st of engine.available(state)) {
              const cs = engine.choices(st, state).map((c) => c.id);
              console.log(`${st.trigger.padEnd(6)} ${st.id}  ${cs.length ? py.repr(cs) : ''}`);
            }
            return;
          }
          const rng = new PyRandom(o.seed);
          const trace = engine.run(state, rng, undefined, forcingPolicy(rng, o.choose));
          let curGame: string | null = null;
          trace.steps.forEach((step, i) => {
            const st = content.storylets.get(step.storylet)!;
            if ((st.game || 'campaign') !== curGame) {
              curGame = st.game || 'campaign';
              console.log(`=== ${curGame} ===`);
            }
            const ch = py.nonEmpty(step.choice) ? `  -> ${step.choice}` : '';
            console.log(`${String(i + 1).padStart(4)} ${st.title}${ch}`);
          });
          if (o.state) {
            for (const [ref, v] of trace.final.values) {
              console.log(`  ${content.byRef.get(ref)?.name ?? ref} = ${py.str(v)}`);
            }
          }
        },
      );
  }

  cli
    .command('plotstate')
    .description(
      "run a career and write the plot variables it wrote as a patch for one game's save",
    )
    .addOption(
      new CliOption('--game <game>', 'the save to patch').choices(GAMES).makeOptionMandatory(),
    )
    .option('--seed <n>', 'random seed', int)
    .option('--set <NAME=VALUE>', 'override a variable in the starting state', collect, [])
    .option(
      '--choose <STORYLET=CHOICE>',
      'force a choice whenever that storylet fires',
      collect,
      [],
    )
    .option('--until <storylet>', 'stop right after this storylet fires')
    .option('--me1-record', "also write ME1 variables to an LE2/LE3 save's ME1 record")
    .option('--only <regex>', 'only variables whose storylet name or ref matches')
    .option('--text', "write PlotHarness's plain-text patch instead of JSON")
    .option('-o, --output <file>', 'write to a file instead of stdout')
    .option('-v, --verbose', 'list every skipped variable')
    .action(
      async (
        o: {
          game: Game;
          seed?: number;
          set: string[];
          choose: string[];
          until?: string;
          me1Record?: true;
          only?: string;
          text?: true;
          output?: string;
          verbose?: true;
        },
        cmd: Command,
      ) => {
        const content = loaded(cmd);
        if (content === null) return;
        if (o.until !== undefined && !content.storylets.has(o.until)) {
          console.error(`unknown storylet ${o.until}`);
          process.exitCode = 1;
          return;
        }
        const catalog = (await catalogFor(true, content))!;
        const engine = new Engine(content);
        const overrides = Object.fromEntries(
          o.set.map((s) => splitPair(s)).map(([k, v]) => [k, parseValue(v)]),
        );
        const written = new Set<string>();
        const rng = new PyRandom(o.seed);
        const trace = engine.run(
          engine.initial(overrides),
          rng,
          undefined,
          forcingPolicy(rng, o.choose),
          {
            ...(o.until === undefined ? {} : { until: o.until }),
            written,
          },
        );
        const last = trace.steps.at(-1);
        if (o.until !== undefined && last?.storylet !== o.until) {
          console.error(`the career ended without firing ${o.until}`);
          process.exitCode = 1;
          return;
        }
        const source =
          `storylet career, ${trace.steps.length} steps` +
          (o.seed === undefined ? '' : `, seed ${o.seed}`) +
          (last === undefined ? '' : `, ending ${last.storylet}`);
        const patch = careerPatch(engine, catalog, trace.final, written, o.game, {
          ...(o.me1Record ? { me1Record: true } : {}),
          ...(o.only === undefined ? {} : { only: new RegExp(o.only) }),
          source,
        });
        const text = o.text ? formatTextPatch(patch.state) : formatPlotState(patch.state);
        if (o.output === undefined) process.stdout.write(text);
        else fs.writeFileSync(userPath(o.output), text, 'utf8');
        const n = entries(patch.state).length;
        console.error(
          `${source}: ${written.size} variables written; ${n} values in the patch, ` +
            `${patch.story} story.* left out, ${patch.skipped.length} others skipped`,
        );
        const shown = o.verbose ? patch.skipped : patch.skipped.slice(0, 10);
        for (const sk of shown) console.error(`  skipped ${sk.name}: ${sk.reason}`);
        if (shown.length < patch.skipped.length) console.error('  ... (-v lists all)');
      },
    );

  cli
    .command('explore')
    .option('--max-states <n>', 'stop after this many distinct states', int, 200_000)
    .option('--game <game>', "only this game's storylets")
    .action((o: { maxStates: number; game?: string }, cmd: Command) => {
      const content = loaded(cmd);
      if (content === null) return;
      const ex = new Engine(filterGame(content, o.game)).explore(undefined, o.maxStates);
      console.log(
        `states=${ex.states} terminals=${ex.terminals.size} fired=${ex.fired.size} choices=${ex.chosen.size} truncated=${ex.truncated}`,
      );
    });

  cli
    .command('graph')
    .addOption(
      new CliOption('--format <format>').choices(['dot', 'mermaid', 'json']).default('dot'),
    )
    .option('--game <game>', "only this game's storylets")
    .option('-o, --output <file>', 'write to a file instead of stdout', (p) => userPath(p))
    .option('--max-writers <n>', 'drop edges via vars with more writers (e.g. 6)', int)
    .action(
      (
        o: {
          format: 'dot' | 'mermaid' | 'json';
          game?: string;
          output?: string;
          maxWriters?: number;
        },
        cmd: Command,
      ) => {
        const content = loaded(cmd);
        if (content === null) return;
        const sub = filterGame(content, o.game);
        const edges = graph.build(sub, o.maxWriters ?? null);
        const render = { dot: graph.toDot, mermaid: graph.toMermaid, json: graph.toJson }[o.format];
        const text = render(sub, edges);
        if (o.output !== undefined) {
          fs.mkdirSync(path.dirname(o.output), { recursive: true });
          fs.writeFileSync(o.output, text, 'utf8');
          console.log(`wrote ${o.output} (${sub.storylets.size} nodes, ${edges.length} edges)`);
        } else {
          process.stdout.write(text);
        }
      },
    );

  cli
    .command('coverage')
    .option('-o, --output <file>', 'write to a file instead of stdout', (p) => userPath(p))
    .action(async (o: { output?: string }, cmd: Command) => {
      const content = loaded(cmd);
      if (content === null) return;
      const md = coverageMarkdown(questCoverage(content, (await catalogFor(true, content))!));
      if (o.output !== undefined) {
        fs.writeFileSync(o.output, md, 'utf8');
        console.log(`wrote ${o.output}`);
      } else {
        console.log(md);
      }
    });

  cli
    .command('kinds')
    .description('lifted / observed / authored / simulation-only, per storylet')
    .option('--game <game>', "only this game's storylets and conditions")
    .option('--no-catalog', 'decide which game holds a variable by its prefix')
    .option('--json', 'print JSON')
    .option('-v, --verbose', 'list trait effects in full')
    .action(
      async (o: { game?: string; catalog: boolean; json?: true; verbose?: true }, cmd: Command) => {
        const content = loaded(cmd);
        if (content === null) return;
        const catalog = o.catalog ? await catalogFor(false, content) : null;
        const holds = catalog === null ? prefixHolds : catalogHolds(catalog);
        const sub = filterGame(content, o.game);
        const items = classify(sub, holds).filter(
          (it) => !py.nonEmpty(o.game) || it.game === o.game || it.storylet !== null,
        );
        if (o.json) {
          console.log(JSON.stringify(kindsJson(items), null, 2));
          return;
        }
        process.stdout.write(
          kindsText(sub, items, {
            verbose    : o.verbose === true,
            holdsSource: catalog === null ? 'by ref prefix (approximate)' : 'plot catalog',
          }),
        );
      },
    );

  cli
    .command('compile')
    .description("compile a change set's lifted conditions and transitions into mod sources")
    .argument('<changes>', 'a change set, e.g. changes/NAME.yaml')
    .option(
      '-o, --out <dir>',
      'output directory (default build/mod/<change set name>, with a folder per game if it changes several)',
    )
    .action(async (file: string, o: { out?: string }, cmd: Command) => {
      const content = loaded(cmd, userPath(file));
      if (content === null) return;
      try {
        const parts = loadChangeSetParts(userPath(file), content);
        const catalog = (await catalogFor(true, content))!;
        for (const changes of parts) {
          const unallocated = allocationErrors(changes, content);
          if (unallocated.length) throw new CompileError(unallocated.join('\n'));
        }
        for (const changes of parts) {
          const data = haveGameData(GAMEDATA, changes.game)
            ? loadGameData(GAMEDATA, changes.game)
            : null;
          const plot = catalogPlotIds(catalog);
          const compiled = compileChangeSet(changes, content, plot, data);
          const transitions = compileTransitions(
            changes.transitions,
            changes.game,
            changes.force,
            content,
            (r) => plot.canonical(r),
            data,
          );
          const root =
            o.out === undefined ? path.join(BUILD, 'mod', changes.name) : userPath(o.out);
          // One mod per game; a change set for one game keeps the folder it always had.
          const dir = parts.length > 1 ? path.join(root, changes.game) : root;
          const files = writeModSources(
            changes,
            compiled,
            dir,
            transitions,
            data?.manifest.vanillaHashes[BASE_MAP[changes.game].package] ?? null,
          );
          printReaches(content, catalog, changes, compiled, data);
          printIdNeeds(content, changes);
          for (const w of sharedStarts(changes.conversations)) console.log(`warning   ${w}`);
          for (const t of transitions) {
            const kinds = [...new Set(t.callers.map((c) => c.context))].join(', ');
            const n = t.callers.length;
            console.log(
              `changed   ${t.ref}  ${n} caller${n === 1 ? '' : 's'}${kinds === '' ? '' : ` (${kinds})`}`,
            );
            if (t.after.length > 0) {
              console.log('  bound content, against the changed transition:');
              for (const l of bindingsReport(t.after).split('\n')) console.log(`  ${l}`);
            }
          }
          console.log(`wrote ${files.join(', ')} to ${dir}`);
        }
        const ops = contentOperations(userPath(file), parts);
        if (ops.length > 0) {
          const n = (r: string): number => ops.filter((x) => x.reach === r).length;
          console.log(
            `content: ${n('compiled')} operations compiled, ${n('simulated')} simulation only, ${n('description')} description only`,
          );
          for (const x of ops) console.log(`  ${x.reach.padEnd(11)} ${x.what}: ${x.why}`);
        }
        if (parts.length === 0) console.log('nothing to compile: the change set has only content:');
      } catch (e) {
        if (!(e instanceof CompileError)) throw e;
        console.error(e.message);
        process.exitCode = 1;
      }
    });

  cli
    .command('experiment')
    .description('compare a change set against the unchanged content, run by run')
    .argument('<changes>', 'a change set, e.g. changes/NAME.yaml')
    .option('--runs <n>', 'paired playthroughs', int, 1000)
    .option('--seed <n>', 'first random seed', int, 0)
    .addOption(
      new CliOption('--start <game>', 'start the career in this game').choices([
        'me1',
        'me2',
        'me3',
      ]),
    )
    .option('--expr <expr>', 'an expression to tabulate (repeatable)', collect, [])
    .option('--within <expr>', 'only the runs where this held at the end of the baseline run')
    .option('--uniform', 'uniform random choices instead of frozen coverage-guided weights')
    .action(
      async (
        file: string,
        o: {
          runs: number;
          seed: number;
          start?: string;
          expr: string[];
          within?: string;
          uniform?: true;
        },
        cmd: Command,
      ) => {
        const content = loaded(cmd);
        if (content === null) return;
        // The change set's own content (`content:`) on top of the base; the base is `content`.
        const merged = loaded(cmd, userPath(file));
        if (merged === null) return;
        try {
          // One part per game the change set changes; none for an overlay with only content:.
          const parts = loadChangeSetParts(userPath(file), merged);
          const conditions = parts.flatMap((p) => p.conditions);
          const changedContent = withConditions(merged, conditions);
          const catalog = (await catalogFor(true, merged))!;
          const dataFor = (g: Game): GameData | null =>
            haveGameData(GAMEDATA, g) ? loadGameData(GAMEDATA, g) : null;
          // The ledger, and a changed transition against the content bound to it: the
          // simulation runs the content's effects (`overlayChecks`).
          const checks = overlayChecks(
            userPath(file),
            merged,
            (r) => catalogPlotIds(catalog).canonical(r),
            dataFor,
          );
          if (checks.errors.length) throw new CompileError(checks.errors.join('\n'));
          for (const i of checks.info) console.log('info    ' + i);
          for (const changes of parts) {
            const data = dataFor(changes.game);
            printReaches(
              merged,
              catalog,
              changes,
              compileChangeSet(changes, merged, catalogPlotIds(catalog), data),
              data,
            );
          }

          // Errors the change adds. The changed conditions' code differs from the database
          // by design, so that check is left out for them.
          const differs = conditions
            .filter((c) => c.code !== null)
            .map((c) => `condition ${c.name}: code differs from`);
          const errors = (c: Content): string[] =>
            validate(c, { catalog, runs: 0 }).errors.filter(
              (e) => !differs.some((d) => e.includes(d)),
            );
          const before = new Set(errors(content));
          const added = errors(changedContent).filter((e) => !before.has(e));
          console.log(added.length === 0 ? 'no new validation errors' : 'new validation errors:');
          for (const e of added) console.log('ERROR   ' + e);

          // The overlay's new storylets run on both sides, keeping only their writes to its
          // own variables on the base side.
          const baseline = overlayBaseline(content, merged);
          if (baseline.added.length > 0) {
            console.log(
              `the base runs the overlay's new ${baseline.added.join(', ')} ${baseline.dropped.length === 0 ? 'with all their writes (none are to game variables)' : 'without these writes:'}`,
            );
            for (const d of baseline.dropped) console.log(`  ${d}`);
          }
          // Scenes still in the base content (until they move into their overlays): both
          // sides run them, and the base drops their writes to the game.
          const scenes = parts
            .flatMap((p) => [
              ...p.conversations.map((c) => c.storylet),
              ...p.emails.map((e) => e.storylet),
            ])
            .filter((id) => content.storylets.has(id));
          const stripped = withoutGameWrites(baseline.content, scenes);
          if (scenes.length > 0) {
            console.log(
              `the base runs ${scenes.join(', ')} without ${stripped.dropped.length === 0 ? 'any writes (none are to game variables)' : 'these writes:'}`,
            );
            for (const d of stripped.dropped) console.log(`  ${d}`);
          }
          const base = new Engine(stripped.content);
          const changed = new Engine(changedContent);
          const start = (e: Engine): State =>
            o.start === undefined ? e.initial() : e.fire(e.initial(), 'campaign.start', o.start);
          // The warm-up's seed is apart from the paired runs' seeds (seed to seed + runs). It
          // runs on the base, so the base rates match `outcomes`; options only the changed
          // side has take their counts from a warm-up there.
          let counts =
            o.uniform === true ? null : warmUp(base, start(base), o.runs, o.seed + 1_000_000);
          const fresh = newOptions(stripped.content, changedContent);
          if (counts !== null && fresh.size > 0) {
            const theirs = warmUp(changed, start(changed), o.runs, o.seed + 1_000_000);
            counts = withNewOptions(counts, theirs, fresh);
            console.log(
              `${fresh.size} options only the changed side has: counted from its own warm-up`,
            );
          }
          const pairs = pairedRuns(base, changed, start, o.runs, o.seed, counts);
          const exprs = o.expr.length ? o.expr.map((x) => [x, x] as const) : DEFAULT_OUTCOMES;
          console.log('');
          console.log(
            experimentReport(compare(base, changed, pairs, exprs, o.within ?? null), o.runs),
          );
          if (added.length > 0) process.exitCode = 1;
        } catch (e) {
          if (!(e instanceof CompileError)) throw e;
          console.error(e.message);
          process.exitCode = 1;
        }
      },
    );

  cli
    .command('atlas')
    .option(
      '-o, --output <file>',
      'where to write the page',
      (p) => userPath(p),
      path.join(BUILD, 'atlas.html'),
    )
    .action((o: { output: string }, cmd: Command) => {
      const content = loaded(cmd);
      if (content === null) return;
      console.log(`wrote ${buildAtlas(content, o.output)}`);
    });

  cli
    .command('outcomes')
    .option('--runs <n>', 'simulated playthroughs', int, 500)
    .option('--seed <n>', 'random seed', int, 0)
    .addOption(
      new CliOption('--start <game>', 'start the career in this game').choices([
        'me1',
        'me2',
        'me3',
      ]),
    )
    .option('--expr <expr>', 'an expression to tabulate (repeatable)', collect, [])
    .option('--uniform', 'uniform random choices instead of coverage-guided')
    .action(
      (
        o: { runs: number; seed: number; start?: string; expr: string[]; uniform?: true },
        cmd: Command,
      ) => {
        const content = loaded(cmd);
        if (content === null) return;
        const engine = new Engine(content);
        const exprs = o.expr.length ? o.expr.map((x) => [x, x] as const) : DEFAULT_OUTCOMES;
        let start = engine.initial();
        if (o.start !== undefined) start = engine.fire(start, 'campaign.start', o.start);
        const { traces } = coverage(engine, o.runs, o.seed, [start], !o.uniform);
        for (const [label, src] of exprs) {
          const node = parse(src);
          const hist = new Map<string, { value: Value; n: number }>();
          for (const t of traces) {
            const v = engine.eval(node, t.final);
            const entry = hist.get(counterKey(v));
            if (entry === undefined) hist.set(counterKey(v), { value: v, n: 1 });
            else entry.n++;
          }
          console.log(`${label}:`);
          for (const { value, n } of py.sortedBy(hist.values(), (h) => [-h.n, py.str(h.value)])) {
            console.log(
              `  ${py.str(value).padEnd(14)} ${String(n).padStart(5)}  ${py.fixed((100 * n) / traces.length, 1).padStart(5)}%`,
            );
          }
        }
      },
    );

  cli
    .command('hash')
    .description("print base storylets' hashes, for an overlay edit's or removal's base:")
    .argument('<ids...>', 'storylet ids')
    .action((ids: string[], _o: unknown, cmd: Command) => {
      const hashes = baseHashes(cmd.optsWithGlobals<{ content: string }>().content);
      for (const id of ids) {
        const h = hashes.get(id);
        if (h === undefined) {
          console.error(`ERROR   no storylet ${id}`);
          process.exitCode = 1;
        } else {
          console.log(`${id}: ${h}`);
        }
      }
    });

  return cli;
}

if (import.meta.main) await runCli(build(), process.argv.slice(2));
