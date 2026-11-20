import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, test } from 'node:test';
import { haveGameData, loadGameData } from '../src/meplot/gamedata.ts';
import { GateFinder, gatesReport, showCheck, showStop, tidy } from '../src/meplot/gates.ts';
import type { Check, Path } from '../src/meplot/gates.ts';
import { graphsOf, haveGraphs } from '../src/meplot/graphs.ts';
import { ROOT } from './helpers.ts';

// The LE3 fixture's graphs (tests/fixtures/gamedata/le3, kismet.json and conversations.json):
// - BioP_Example's used (DLC) copy: on level load, conditional 9001; true runs 9103 with
//   Param 1 (int 10 = 1) and starts example_dlg; false enters the sequence Sub, which checks
//   bool 12 and, when false, compares plot int 3 (reached through the sequence's external
//   variable Count) with 2, finishing by Done when it is less; then a Delay and 9105. A
//   remote event, through a bool compare on plot bool 2, also starts example_dlg. A
//   SEQ_DEBUG sequence runs 9105 too.
// - Its shadowed base copy runs 9105 after 9001 fails, and doesn't count.
// - example_dlg starts at entry 0 (conditional 9003: int 10 == argument, here 1) or else
//   entry 3. Both lead to reply 0, entry 1, then replies 1 (runs 9100) and 2 (bool 9 must
//   be false; runs 9102).
// - Reply 1's conversation event runs 9104.
const FIXTURE = path.join(ROOT, 'tests', 'fixtures', 'gamedata');
const LE3 = loadGameData(FIXTURE, 'le3');
const finder = new GateFinder(LE3);

const show = (paths: readonly Path[]): string[] =>
  paths.map((p) => [...p.checks.map(showCheck), ...p.stops.map(showStop)].join(' & '));

// Reply 1's three paths: from the level-load start, where 9003 is decided true; and from
// the remote event's start, at entry 0 or, 9003 failing, entry 3.
const REPLY_1 = [
  'cond 9001 & event: SeqEvent_LevelLoaded',
  'bool 2 & cond 9003(1) & remote event: re_Example',
  'bool 2 & !cond 9003(1) [earlier entry] & remote event: re_Example',
];

describe('gate finder, on the fixture graphs', () => {
  test('every Kismet node in usages.json is in kismet.json', () => {
    const graphs = graphsOf(LE3);
    for (const id of [9103, 9104, 9105]) {
      for (const u of LE3.usages('transition', id).filter((x) => x.context === 'kismet')) {
        const pkg = graphs.kismet(u.file);
        assert.notEqual(pkg?.find(u.node!.slice(u.node!.indexOf('.') + 1)), undefined, u.node!);
      }
    }
  });

  test('Kismet: polarity, a child sequence in and out, compares through external variables, pass-through; debug and shadowed copies skipped', () => {
    const gate = finder.transition(9105);
    assert.deepEqual(
      gate.callers.map((c) => c.site.node),
      ['BioP_Example.TheWorld.PersistentLevel.Main_Sequence.BioSeqAct_PMExecuteTransition_1'],
    );
    assert.equal(gate.callers[0]!.site.file, 'DLC/DLC_EXAMPLE/CookedPCConsole/BioP_Example.pcc');
    assert.deepEqual(show(gate.callers[0]!.paths), [
      '!cond 9001 & !bool 12 & SeqCond_CompareInt(int.3, 2) -> A < B & event: SeqEvent_LevelLoaded',
    ]);
    assert.deepEqual(gate.callers[0]!.necessary.map(showCheck), [
      '!cond 9001',
      '!bool 12',
      'SeqCond_CompareInt(int.3, 2) -> A < B',
    ]);
  });

  test('conversations: start checks decided from the starting path, earlier entries negated', () => {
    const gate = finder.transition(9100);
    assert.equal(gate.callers.length, 1);
    assert.equal(gate.callers[0]!.context, 'conversation');
    assert.deepEqual(show(gate.callers[0]!.paths), REPLY_1);
    assert.deepEqual(gate.callers[0]!.necessary, []);
  });

  test('a reply adds its own check; a bool check keeps its polarity', () => {
    const paths = show(finder.transition(9102).callers[0]!.paths);
    assert.deepEqual(
      paths,
      REPLY_1.map((p) => p.replace(/ & (event|remote event)/, ' & !bool 9 & $1')),
    );
  });

  test("a conversation event continues from its line's gate", () => {
    const gate = finder.transition(9104);
    assert.equal(gate.callers[0]!.context, 'kismet');
    assert.deepEqual(show(gate.callers[0]!.paths), REPLY_1);
  });

  test('one hop: the transitions that set what a gate reads, with their gates', () => {
    const hops = finder.hop(finder.transition(9105));
    assert.deepEqual(
      hops.map((h) => [showCheck(h.check), h.reads, h.setter]),
      [['!cond 9001', 'bool.2', 9100]],
    );
    assert.deepEqual(show(hops[0]!.gate.callers[0]!.paths), REPLY_1);
  });

  test('paths: repeats merged, contradictions dropped, a path that includes another dropped', () => {
    const site = { file: 'f', node: 'n' };
    const c = (id: number, holds: boolean): Check => ({
      k: 'conditional',
      id,
      argument: null,
      holds,
      site,
    });
    const p = (...checks: Check[]): Path => ({ checks, stops: [], runs: [] });
    const out = tidy([
      p(c(1, true), c(2, true)),
      p(c(1, true), c(1, true)),
      p(c(3, true), c(3, false)),
      p(c(1, true)),
    ]);
    assert.deepEqual(show(out), ['cond 1']);
  });

  test('the report', () => {
    const text = gatesReport(finder, 'me3.trans.9105', 9105);
    assert.match(text, /^me3\.trans\.9105: 1 caller in loaded copies/);
    assert.match(text, /every path: !cond 9001 & !bool 12/);
    assert.match(text, /!cond 9001 reads bool\.2:\n {4}set by me3\.trans\.9100\n/);
  });
});

const GAMEDATA = path.join(ROOT, 'build', 'gamedata');
const haveAll = (['le1', 'le2', 'le3'] as const).every(
  (g) => haveGameData(GAMEDATA, g) && haveGraphs(loadGameData(GAMEDATA, g)),
);

describe(
  "step 3's gates, found from the game's graphs",
  { skip: haveAll ? false : 'needs schema 3 exports of all three games' },
  () => {
    // The comm terminal's Kismet runs 3649 with no Param, setting int 36 to 0, so the
    // earlier entry's 1060(1) is decided false and drops out.
    test('LE1 2302 (Virmire opens): 1066, and one hop back to 1065', () => {
      const f = new GateFinder(loadGameData(GAMEDATA, 'le1'));
      const gate = f.transition(2302);
      for (const c of gate.callers) {
        assert.deepEqual(show(c.paths), ['cond 1066 & event: BioSeqEvt_ArtPlaceableUsed']);
      }
      const hop = f.hop(gate).find((h) => h.reads === 'bool.5331');
      assert.equal(hop?.setter, 3667);
      assert.ok(hop.gate.callers.every((c) => c.necessary.map(showCheck).includes('cond 1065')));
    });

    test('LE2 3568 (the Collector Ship message): not 737 and 738, after re_PreCritIM', () => {
      const gate = new GateFinder(loadGameData(GAMEDATA, 'le2')).transition(3568);
      assert.deepEqual(
        gate.callers.map((c) => show(c.paths)),
        [['!cond 737 & cond 738 & remote event: re_PreCritIM']],
      );
    });

    test('LE3 2125 (Wrex confronts Shepard): 194 in DockWrex; 1043 is behind streaming', () => {
      const gate = new GateFinder(loadGameData(GAMEDATA, 'le3')).transition(2125);
      const conv = gate.callers.find((c) => c.context === 'conversation');
      assert.deepEqual(conv?.necessary.map(showCheck), ['cond 194']);
      const all = gate.callers.flatMap((c) => c.paths.flatMap((p) => p.checks.map(showCheck)));
      assert.ok(!all.some((c) => c.includes('1043')));
    });
  },
);
