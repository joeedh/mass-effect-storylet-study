import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, test } from 'node:test';
import { haveGameData, loadGameData } from '../src/meplot/gamedata.ts';
import {
  GateFinder,
  gateFinderOf,
  gatesReport,
  showCheck,
  showStop,
  tidy,
} from '../src/meplot/gates.ts';
import type { Check, Path, Stop } from '../src/meplot/gates.ts';
import { graphsOf, haveGraphs } from '../src/meplot/graphs.ts';
import { loadCatalog } from '../src/meplot/catalog.ts';
import type { Catalog } from '../src/meplot/catalog.ts';
import { haveDatabases } from '../src/meplot/fetch.ts';
import type { Game } from '../src/meplot/plotstate.ts';
import { loadContent } from '../src/storylet/loader.ts';
import {
  conditionReach,
  liftingCommand,
  nodeGates,
  nodeGatesReport,
  reachReport,
} from '../src/storylet/compile/gating.ts';
import type { GateRow } from '../src/storylet/compile/gating.ts';
import { ROOT, contentFrom } from './helpers.ts';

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

  test('paths: a repeat keeps its stop; past the cap, the rest keep the checks they share', () => {
    const site = { file: 'f', node: 'n' };
    const c = (id: number): Check => ({ k: 'conditional', id, argument: null, holds: true, site });
    const at = (what: string): Stop => ({ k: 'event', what, site });
    const repeats = tidy([
      { checks: [c(1)], stops: [at('A')], runs: [] },
      { checks: [c(1)], stops: [at('B')], runs: [] },
      { checks: [c(1)], stops: [at('A')], runs: [] },
    ]);
    assert.deepEqual(show(repeats), ['cond 1 & event: A & event: B']);
    const many = tidy(
      Array.from({ length: 60 }, (_, i) => ({
        checks: [c(1), c(100 + i)],
        stops : [],
        runs  : [],
      })),
    );
    assert.equal(many.length, 48);
    assert.deepEqual(show(many.slice(-1)), ['cond 1 & limit: 13 more paths']);
  });

  test('the report', () => {
    const text = gatesReport(finder, 'me3.trans.9105', 9105);
    assert.match(text, /^me3\.trans\.9105: 1 caller in loaded copies/);
    assert.match(text, /every path: !cond 9001 & !bool 12/);
    assert.match(text, /!cond 9001 reads bool\.2:\n {4}set by me3\.trans\.9100\n/);
  });
});

// The plot database entries the node report reads, standing in for the catalog.
const CATALOG = {
  get: (ref: string) =>
    ({
      'me3.cond.9001': { db: 'me3', path: 'Example.Bool_2_is_clear' },
      'me3.cond.9003': { db: 'me3', path: 'Example.In_party' },
    })[ref],
  conditionCode: (el: { path: string }) =>
    el.path.endsWith('In_party') ? 'Speaker.InParty == true' : 'me3.bool.2 == false',
  canonical    : (ref: string) => ref,
} as unknown as Catalog;

const nodeYaml = (conditions: string): string => `
  game: me3
  vars:
    me3.flag12: {ref: me3.bool.12}
  ${conditions}
  storylets:
    - id: me3.scene
      requires: 'true'
      transitions: [me3.trans.9105]
      choices:
        - {id: reply, transitions: [me3.trans.9100]}
`;

describe('the node report, on the fixture graphs', () => {
  test('each check by status; a lifting command for the unlifted conditionals on every path', () => {
    const g = nodeGates(contentFrom(nodeYaml('')), CATALOG, () => finder, 'me3.scene')!;
    assert.deepEqual(
      g.rows.map((r) => [showCheck(r.check), r.status, r.everywhere, r.name]),
      [
        ['!cond 9001', 'not lifted', true, null],
        ['!bool 12', 'bool', true, 'me3.flag12'],
        ['SeqCond_CompareInt(int.3, 2) -> A < B', 'compare', true, null],
      ],
    );
    assert.equal(liftingCommand(g), 'pnpm meplot bind me3.bool_2_is_clear=me3.cond.9001');
    assert.match(
      nodeGatesReport(g),
      /every path {2}!cond 9001 +not lifted: me3:Example\.Bool_2_is_clear := me3\.bool\.2 == false/,
    );
  });

  test('a lifted condition is named, and marked when the node uses it', () => {
    const conds =
      "conditions:\n    me3.bool2_clear: {ref: me3.cond.9001, code: 'me3.bool.2 == false'}";
    const c = contentFrom(
      nodeYaml(conds).replace("requires: 'true'", "requires: 'me3.bool2_clear'"),
    );
    const g = nodeGates(c, CATALOG, () => finder, 'me3.scene')!;
    assert.deepEqual(g.rows[0], {
      ...g.rows[0],
      status  : 'lifted',
      name    : 'me3.bool2_clear',
      usedHere: true,
    });
    assert.equal(liftingCommand(g), null);
  });

  test("checks on some paths only; a scene-only conditional isn't offered for lifting", () => {
    const g = nodeGates(contentFrom(nodeYaml('')), CATALOG, () => finder, 'me3.scene.reply')!;
    assert.deepEqual(
      g.rows.map((r) => [showCheck(r.check), r.status, r.everywhere]),
      [
        ['cond 9001', 'not lifted', false],
        ['bool 2', 'bool', false],
        ['cond 9003(1)', 'scene state', false],
        ['!cond 9003(1) [earlier entry]', 'entry order', false],
      ],
    );
    assert.equal(liftingCommand(g), null);
  });
});

describe("a changed conditional's reach, on the fixture graphs", () => {
  const content = contentFrom(nodeYaml(''));

  test('check sites in loaded copies, and the nodes whose gate checks it', () => {
    const r = conditionReach(content, CATALOG, LE3, finder, 9001);
    assert.deepEqual([r.lines, r.conversations, r.kismet], [1, 1, 1]);
    assert.deepEqual(r.packages, ['BioD_Example_LOC_INT.pcc', 'BioP_Example.pcc']);
    assert.deepEqual(
      r.gates!.map((g) => [g.node, g.holds, g.everywhere, g.via]),
      [
        ['me3.scene', false, true, null],
        ['me3.scene.reply', true, false, null],
      ],
    );
  });

  test('one hop back: a node whose gate reads what a transition gated on it sets', () => {
    // me3.scene's gate is !cond 9001, which reads bool 2. 9100 sets bool 2, and its gate
    // checks 9003 on some paths.
    const r = conditionReach(content, CATALOG, LE3, finder, 9003);
    assert.deepEqual(r.lines + r.kismet, 1);
    assert.deepEqual(
      r.gates!.map((g) => [g.node, g.holds, g.order, g.via]),
      [
        ['me3.scene', true, false, '!cond 9001 reads bool.2, set by me3.trans.9100'],
        ['me3.scene.reply', true, false, null],
        ['me3.scene.reply', false, true, null],
      ],
    );
  });

  test('a node bound only through general-purpose transitions is left out, and named', () => {
    // With a threshold of 0, every transition with a caller is general-purpose.
    const r = conditionReach(content, CATALOG, LE3, finder, 9001, 0);
    assert.deepEqual(r.gates, []);
    assert.deepEqual(r.generalNodes, ['me3.scene', 'me3.scene.reply']);
    assert.match(
      reachReport(r, 'me3', [], new Set()),
      /not followed: 2 bound nodes whose transitions are all general-purpose: me3\.scene, me3\.scene\.reply/,
    );
  });

  test('the report: no graphs, and repeats this change set changes or leaves', () => {
    const r = { ...conditionReach(content, CATALOG, LE3, null, 9001), general: 0 };
    const text = reachReport(r, 'me3', [9002, 9003], new Set([9003]));
    assert.match(
      text,
      /checked at 2 places in 2 packages: 1 conversation line \(1 conversation\), 1 Kismet node/,
    );
    assert.match(text, /unknown \(the export has no graphs\)/);
    assert.match(text, /repeated inline in: me3\.cond\.9002, which this mod leaves unchanged/);
    assert.match(text, /repeated inline in: me3\.cond\.9003, which this mod changes too/);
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

    // Step 8's run: on level load the docking bay checks 671 and starts Anderson's action
    // station; the conversation starts when the station is interrupted, by a sequence that
    // finishes by its default "Out" label, which isn't exported.
    test("LE1 3548 (Zhu's Hope): 671 on every path, the docking bay's level load a start", () => {
      const gate = new GateFinder(loadGameData(GAMEDATA, 'le1')).transition(3548);
      for (const c of gate.callers) {
        assert.deepEqual(c.necessary.map(showCheck), ['cond 671']);
        const stops = c.paths.flatMap((p) => p.stops);
        const bay = (s: Stop): boolean =>
          s.what === 'SeqEvent_LevelLoaded' && /STA30_02A_DSG\.pcc$/.test(s.site?.file ?? '');
        assert.ok(stops.some(bay));
        assert.ok(stops.some((s) => s.what === 're_sta20_UdinaSpeaks'));
      }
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

const PLOTDB = path.join(ROOT, 'build', 'plotdb');

describe(
  'the node report, on the content and the games',
  {
    skip:
      haveAll && haveDatabases(PLOTDB) ? false : 'needs the plot databases and schema 3 exports',
  },
  () => {
    const content = loadContent(path.join(ROOT, 'content'));
    const catalog = haveDatabases(PLOTDB) ? loadCatalog(PLOTDB) : null;
    const finderFor = (prefix: string): GateFinder =>
      gateFinderOf(loadGameData(GAMEDATA, `le${prefix.slice(2)}` as Game));
    const rows = (id: string): GateRow[] => [...nodeGates(content, catalog!, finderFor, id)!.rows];
    const status = (id: string, ref: string): string[] =>
      rows(id)
        .filter((r) => r.check.k === 'conditional' && r.check.order !== true)
        .filter((r) => `${r.game}.cond.${r.check.k === 'conditional' ? r.check.id : ''}` === ref)
        .map((r) => r.status);

    // The seven conversation lines that check a conditional and run a bound transition
    // (the plan's known facts), each reached by its node's report. Tali's charm and
    // intimidate checks read the player's skill, which the content can't express.
    const LINE_CHECKED: [string, string, string][] = [
      ['me2.loyalty.tali.charm', 'me2.cond.401', 'scene state'],
      ['me2.loyalty.tali.charm', 'me2.cond.853', 'not lifted'],
      ['me2.loyalty.tali.intimidate', 'me2.cond.407', 'scene state'],
      ['me2.recruit.legion.give_to_cerberus', 'me2.cond.50', 'not lifted'],
      ['me3.rannoch.reaper_base.side_with_quarians', 'me3.cond.164', 'not lifted'],
      ['me3.thessia.challenge_tim', 'me3.cond.127', 'not lifted'],
      ['me3.thessia.challenge_tim', 'me3.cond.121', 'not lifted'],
    ];
    for (const [node, ref, want] of LINE_CHECKED) {
      test(`${node}: ${ref} is found, ${want}`, () => {
        assert.deepEqual(status(node, ref), [want]);
      });
    }

    // Step 6's lifts: each is the node's gate on every path, and the node's own requires
    // or when names it.
    const LIFTED: [string, string][] = [
      ['me1.feros.zhus_hope', 'me1.cond.671'],
      ['me3.attican.krogan_team.free_queen', 'me3.cond.673'],
      ['me3.attican.krogan_team.kill_queen', 'me3.cond.673'],
      ['me3.attican.krogan_team.free_breeder', 'me3.cond.673'],
      ['me3.attican.krogan_team.kill_breeder', 'me3.cond.673'],
      ['me3.citadel.coup.kirrahe_saves_councilor', 'me3.cond.195'],
      ['me3.monastery.too_late', 'me3.cond.181'],
    ];
    for (const [node, ref] of LIFTED) {
      test(`${node}: ${ref} is lifted, on every path, and used`, () => {
        const hit = rows(node).filter(
          (r) => r.check.k === 'conditional' && `${r.game}.cond.${r.check.id}` === ref,
        );
        assert.deepEqual(
          hit.map((r) => [r.status, r.everywhere, r.usedHere]),
          [['lifted', true, true]],
        );
      });
    }

    test("Wrex's confrontation: 194 is lifted", () => {
      assert.deepEqual(
        [...new Set(status('me3.citadel.wrex_confrontation', 'me3.cond.194'))],
        ['lifted'],
      );
    });
  },
);
