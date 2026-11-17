// Plot state files, plot logs and career patches (the in-game test harness, docs/modding.md).
import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { loadCatalog } from '../src/meplot/catalog.ts';
import { haveDatabases } from '../src/meplot/fetch.ts';
import { contentNames, diffReport, logReport, showReport } from '../src/meplot/plotreport.ts';
import {
  PlotFormatError,
  diffStates,
  emptyTable,
  entries,
  formatPlotState,
  formatTextPatch,
  logGame,
  parsePlotLog,
  parsePlotState,
  scenes,
  setValue,
} from '../src/meplot/plotstate.ts';
import type { PlotState } from '../src/meplot/plotstate.ts';
import { Engine } from '../src/storylet/engine.ts';
import { careerPatch } from '../src/storylet/plotpatch.ts';
import { PyRandom } from '../src/storylet/pyrandom.ts';
import { ROOT, contentFrom } from './helpers.ts';

const SNAPSHOT = `{
  "format": "plot-state/1",
  "game": "le3",
  "complete": true,
  "source": "test",
  "bools": { "13828": true, "7": false },
  "ints": { "10165": 2 },
  "floats": { "5": 0.1 },
  "me1Record": { "bools": { "3828": true } }
}`;

function state(
  game: PlotState['game'],
  complete: boolean,
  fill: (s: PlotState) => void,
): PlotState {
  const s: PlotState = { game, complete, main: emptyTable() };
  fill(s);
  return s;
}

describe('plot state files', () => {
  it('read, list and write back', () => {
    const s = parsePlotState(SNAPSHOT);
    assert.equal(s.game, 'le3');
    assert.equal(s.complete, true);
    assert.deepEqual(
      entries(s).map((e) => [e.table, e.type, e.id, e.value]),
      [
        ['main', 'bool', 7, false],
        ['main', 'bool', 13828, true],
        ['main', 'int', 10165, 2],
        ['main', 'float', 5, 0.1],
        ['me1Record', 'bool', 3828, true],
      ],
    );
    const again = parsePlotState(formatPlotState(s));
    assert.deepEqual(entries(again), entries(s));
    // Keys come out in numeric order, not string order.
    assert.ok(formatPlotState(s).indexOf('"7"') < formatPlotState(s).indexOf('"13828"'));
  });

  it('write floats as the shortest decimal that reads back as the same 32-bit float', () => {
    const s = state('le2', false, (x) => setValue(x.main, 'float', 1, Math.fround(0.1)));
    assert.match(formatPlotState(s), /"1": 0\.1\b/);
    assert.match(formatTextPatch(s), /^float 1 0\.1$/m);
  });

  it('refuse malformed files', () => {
    const bad = (patch: Record<string, unknown>) =>
      JSON.stringify({ ...(JSON.parse(SNAPSHOT) as object), ...patch });
    const cases: [string, RegExp][] = [
      [bad({ format: 'plot-state/2' }), /format/],
      [bad({ game: 'me3' }), /game/],
      [bad({ complete: 'yes' }), /complete/],
      [bad({ bools: { x: true } }), /not a plot id/],
      [bad({ ints: { '1': 1.5 } }), /not a int/],
      [bad({ bools: { '1': 1 } }), /not a bool/],
      [bad({ game: 'le1' }), /no ME1 record/],
      ['{', /plot state/],
    ];
    for (const [text, rx] of cases) assert.throws(() => parsePlotState(text), rx);
  });

  it('write text patches for the main table only', () => {
    const s = state('le3', false, (x) => {
      setValue(x.main, 'bool', 13828, true);
      setValue(x.main, 'bool', 2, false);
      setValue(x.main, 'int', 10165, -3);
    });
    assert.deepEqual(formatTextPatch(s).trim().split('\n').slice(1), [
      'bool 2 0',
      'bool 13828 1',
      'int 10165 -3',
    ]);
    const withMe1 = { ...s, me1Record: emptyTable() };
    setValue(withMe1.me1Record, 'bool', 3828, true);
    assert.throws(() => formatTextPatch(withMe1), PlotFormatError);
    // An empty ME1 record is harmless.
    assert.doesNotThrow(() => formatTextPatch({ ...s, me1Record: emptyTable() }));
  });

  it('diff with absent values as defaults, and floats as 32-bit', () => {
    const a = state('le2', true, (x) => {
      setValue(x.main, 'bool', 1, true);
      setValue(x.main, 'float', 3, Math.fround(0.1));
    });
    const b = state('le2', true, (x) => {
      setValue(x.main, 'int', 2, 4);
      setValue(x.main, 'float', 3, 0.1);
    });
    assert.deepEqual(
      diffStates(a, b).map((c) => [c.table, c.type, c.id, c.old, c.new]),
      [
        ['main', 'bool', 1, true, false],
        ['main', 'int', 2, 0, 4],
      ],
    );
    assert.throws(
      () =>
        diffStates(
          a,
          state('le3', true, () => undefined),
        ),
      /can't compare/,
    );
  });
});

const LOG = [
  '{"event":"start","t":0,"tick":0,"map":"","game":"LE3","version":"1","hooks":["ProcessEvent"]}',
  '{"event":"write","t":1.5,"tick":10,"map":"BioP_Nor","type":"bool","id":13828,"old":false,"new":true,"cause":{"kind":"transition","id":42}}',
  'not json',
  '{"event":"mark","t":2,"tick":20,"map":"BioP_Nor","label":"scene one"}',
  '{"event":"conditional","t":2.5,"tick":21,"map":"BioP_Nor","id":7,"param":0,"result":true}',
  '{"event":"write","t":3,"tick":22,"map":"BioP_Nor","type":"int","id":5,"old":0,"new":2,"cause":null}',
  '{"event":"transition-script","t":3.5,"tick":23,"map":"BioP_Nor","function":"BioConsequenceFunctions.F12"}',
  '',
].join('\n');

describe('plot logs', () => {
  it('parse, find the game, split at marks', () => {
    const { events, bad } = parsePlotLog(LOG);
    assert.equal(events.length, 6);
    assert.deepEqual(bad, ['line 3: not json']);
    assert.equal(logGame(events), 'le3');
    assert.deepEqual(
      scenes(events).map((s) => [s.label, s.events.length]),
      [
        [null, 2],
        ['scene one', 3],
      ],
    );
  });

  it('start a new scene at each launch', () => {
    const second = LOG.replace('"t":0,', '"t":0.5,');
    const { events } = parsePlotLog(LOG + second);
    assert.deepEqual(
      scenes(events).map((s) => [s.launch, s.label, s.events.length]),
      [
        [1, null, 2],
        [1, 'scene one', 3],
        [2, null, 2],
        [2, 'scene one', 3],
      ],
    );
    const ctx = { catalog: null, names: contentNames(null) };
    const heads = logReport(ctx, 'le3', events).filter((l) => l.startsWith('=='));
    assert.equal(heads[2], '== launch 2, (before the first mark): 1 writes, 2 events');
  });

  it('report by ref without a catalog', () => {
    const { events } = parsePlotLog(LOG);
    const ctx = { catalog: null, names: contentNames(null) };
    const lines = logReport(ctx, 'le3', events);
    assert.ok(
      lines.some((l) =>
        /write {2}false -> true {2}me3\.bool\.13828 {2}<- transition me3\.trans\.42/.test(l),
      ),
    );
    assert.ok(lines.some((l) => /conditional me3\.cond\.7 \(param 0\) -> true/.test(l)));
    assert.ok(lines.some((l) => l.endsWith('transition-script BioConsequenceFunctions.F12')));
    assert.deepEqual(
      logReport(ctx, 'le3', events, { writes: true }).filter((l) => !l.startsWith('==')).length,
      2,
    );
  });
});

describe('engine write recording', () => {
  const content = contentFrom(`
    game: me1
    area: test
    vars:
      a: me1.bool.1
      b: me1.bool.2
    storylets:
      - id: first
        trigger: auto
        requires: "!seen(first)"
        effects: ["a = true", "b = false"]
      - id: second
        trigger: auto
        requires: "seen(first) && !seen(second)"
        effects: ["a = false"]
  `);

  it('records writes back to a default, which the state drops', () => {
    assert.deepEqual(content.errors, []);
    const engine = new Engine(content);
    const written = new Set<string>();
    const trace = engine.run(engine.initial(), new PyRandom(0), undefined, undefined, { written });
    assert.deepEqual(trace.final.values, []);
    assert.deepEqual([...written].sort(), ['me1.bool.1', 'me1.bool.2']);
  });

  it('stops after the --until storylet', () => {
    const engine = new Engine(content);
    const trace = engine.run(engine.initial(), new PyRandom(0), undefined, undefined, {
      until: 'first',
    });
    assert.deepEqual(
      trace.steps.map((s) => s.storylet),
      ['first'],
    );
    assert.equal(trace.stuck, false);
  });
});

const PLOTDB = path.join(ROOT, 'build', 'plotdb');
const skip = haveDatabases(PLOTDB)
  ? false
  : 'run `pnpm meplot fetch` to enable plot-database tests';

describe('career patches', { skip }, () => {
  const cat = skip === false ? loadCatalog(PLOTDB) : null;
  // Rescued_Kaidan (ME1), Destroy_Base (ME2), a story variable and an enum.
  const content = contentFrom(`
    game: me1
    area: test
    vars:
      kaidan: me1.bool.3828
      base: me2.bool.1831
      story.mood: {type: int, default: 0}
      story.who: {type: enum, values: [a, b], default: a}
    storylets:
      - id: go
        trigger: auto
        requires: "!seen(go)"
        effects: ["kaidan = true", "base = false", "story.mood = 3", "story.who = 'b'"]
  `);
  const run = () => {
    const engine = new Engine(content);
    const written = new Set<string>();
    const trace = engine.run(engine.initial(), new PyRandom(0), undefined, undefined, { written });
    return { engine, written, final: trace.final };
  };

  it("puts each value at the game's local id", () => {
    assert.deepEqual(content.errors, []);
    const { engine, written, final } = run();
    const le3 = careerPatch(engine, cat!, final, written, 'le3');
    assert.deepEqual(
      entries(le3.state).map((e) => [e.table, e.type, e.id, e.value]),
      [
        ['main', 'bool', 1831, false],
        ['main', 'bool', 13828, true],
      ],
    );
    assert.equal(le3.state.complete, false);
    assert.equal(le3.story, 2);
    const le1 = careerPatch(engine, cat!, final, written, 'le1');
    assert.deepEqual(
      entries(le1.state).map((e) => [e.id, e.value]),
      [[3828, true]],
    );
    assert.deepEqual(
      le1.skipped.map((s) => s.name),
      ['base'],
    );
  });

  it('writes ME1 variables to the ME1 record on request', () => {
    const { engine, written, final } = run();
    const plain = careerPatch(engine, cat!, final, written, 'le2');
    assert.deepEqual(
      plain.skipped.map((s) => [s.name, /--me1-record/.test(s.reason)]),
      [['kaidan', true]],
    );
    const le2 = careerPatch(engine, cat!, final, written, 'le2', { me1Record: true });
    assert.deepEqual(
      entries(le2.state).map((e) => [e.table, e.id, e.value]),
      [
        ['main', 1831, false],
        ['me1Record', 3828, true],
      ],
    );
    assert.throws(() => careerPatch(engine, cat!, final, written, 'le1', { me1Record: true }));
    const only = careerPatch(engine, cat!, final, written, 'le2', { only: /^base$/ });
    assert.deepEqual(
      entries(only.state).map((e) => e.id),
      [1831],
    );
    assert.deepEqual(only.skipped, []);
  });

  it('names values through the catalog and the content', () => {
    const { engine, written, final } = run();
    const ctx = { catalog: cat, names: contentNames(content) };
    const patch = careerPatch(engine, cat!, final, written, 'le3').state;
    const lines = showReport(ctx, patch, { bound: true });
    assert.ok(
      lines.some((l) =>
        l.includes('me3.bool.13828 (= me1.bool.3828)  [kaidan]  me3:ME1_Plots_for_ME3'),
      ),
      lines.join('\n'),
    );
    const before = { ...patch, complete: true, main: emptyTable() };
    const after = { ...patch, complete: true };
    const diff = diffReport(ctx, before, after, { grep: /kaidan/ });
    assert.ok(diff.some((l) => l.includes('false -> true')));
    assert.equal(diff.at(-1), '1 of 1 changes shown');
  });
});
