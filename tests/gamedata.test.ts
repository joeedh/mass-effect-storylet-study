import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import {
  GameDataError,
  exportGame,
  gamecodeReport,
  haveGameData,
  loadGameData,
} from '../src/meplot/gamedata.ts';
import type { PlotKind } from '../src/meplot/gamedata.ts';
import { effectsReport, usesReport } from '../src/meplot/gameuses.ts';
import type { Game } from '../src/meplot/plotstate.ts';
import { loadContent } from '../src/storylet/loader.ts';
import { isModRef } from '../src/storylet/modids.ts';
import { ROOT } from './helpers.ts';

const FIXTURE = path.join(ROOT, 'tests', 'fixtures', 'gamedata');
const GAMEDATA = path.join(ROOT, 'build', 'gamedata');

/** A copy of one fixture game in a temporary directory, with one file rewritten. */
function fixtureWith(game: Game, file: string, edit: (o: Record<string, unknown>) => void): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gamedata-test-'));
  fs.cpSync(path.join(FIXTURE, game), path.join(dir, game), { recursive: true });
  const p = path.join(dir, game, file);
  const o = JSON.parse(fs.readFileSync(p, 'utf8')) as Record<string, unknown>;
  edit(o);
  fs.writeFileSync(p, JSON.stringify(o));
  return dir;
}

describe('gamedata fixture', () => {
  test('a redefined conditional keeps every definition, and one wins', () => {
    const data = loadGameData(FIXTURE, 'le3');
    assert.equal(data.definitions(9001).length, 2);
    assert.equal(
      data.conditional(9001)?.file,
      'DLC/DLC_EXAMPLE/CookedPCConsole/ConditionalsDLC_EXAMPLE.cnd',
    );
    assert.equal(data.conditional(9002)?.text, '(plot.ints[3] > i0)');
    assert.equal(data.conditional(1), undefined);
  });

  test('packages record which copy the game uses', () => {
    const data = loadGameData(FIXTURE, 'le3');
    const copies = data.files.filter((f) => f.path.endsWith('/BioP_Example.pcc'));
    assert.deepEqual(
      copies.map((f) => [f.dlc, f.mountPriority, f.used]),
      [
        [null, null, false],
        ['DLC_EXAMPLE', 3000, true],
      ],
    );
  });

  test('LE2 definitions name their class', () => {
    assert.equal(loadGameData(FIXTURE, 'le2').conditional(9010)?.class, 'BioAutoConditionals');
  });

  test('gamecode shows used and shadowed definitions, and the database code', () => {
    const data = loadGameData(FIXTURE, 'le3');
    const report = gamecodeReport(data, 'me3.cond.9001', 9001, 'me3.bool.1 == true');
    assert.match(report, /^me3\.cond\.9001: 2 definitions in le3$/m);
    assert.match(report, /^ {2}shadowed: CookedPCConsole\/Conditionals\.cnd, 3 bytes$/m);
    assert.match(report, /^ {2}used: DLC\/DLC_EXAMPLE\/.*, 2 bytes$/m);
    assert.match(report, /^ {2}plot database: me3\.bool\.1 == true$/m);
  });

  test('gamecode says when the export has no such conditional', () => {
    const report = gamecodeReport(loadGameData(FIXTURE, 'le2'), 'me2.cond.5', 5, null);
    assert.equal(report, 'me2.cond.5: not defined in the le2 export');
  });

  test('a missing export names the tool', () => {
    assert.equal(haveGameData(FIXTURE, 'le1'), false);
    assert.throws(() => loadGameData(FIXTURE, 'le1'), /no le1 export.*me-gamedata-export/);
  });

  test('another schema version is rejected', () => {
    const dir = fixtureWith('le3', 'conditionals.json', (o) => {
      o.schemaVersion = 1;
    });
    assert.throws(() => loadGameData(dir, 'le3'), /schema version 1, expected 3/);
  });

  test('usages come used copies first, and nodes match without case', () => {
    const data = loadGameData(FIXTURE, 'le3');
    const kismet = data.usages('conditional', 9001).filter((u) => u.context === 'kismet');
    assert.deepEqual(
      kismet.map((u) => u.used),
      [true, false],
    );
    const at = data.usagesAt(
      'biop_example.TheWorld.PersistentLevel.Main_Sequence.BioSeqAct_PMCheckConditional_0',
    );
    assert.equal(at.length, 2);
    assert.match(at[0]!.file, /^DLC\//);
    assert.deepEqual(data.usages('bool', 99), []);
  });

  test('transitions keep every definition, and one wins', () => {
    const data = loadGameData(FIXTURE, 'le2');
    assert.equal(data.transitionDefinitions(9200).length, 2);
    assert.equal(data.transition(9200)?.file, 'DLC/DLC_A/CookedPCConsole/Startup_A_INT.pcc');
    assert.equal(data.transition(1), undefined);
  });

  test('a transition with two winning definitions is rejected', () => {
    const dir = fixtureWith('le2', 'transitions.json', (o) => {
      (o.transitions as Record<string, unknown>[])[1]!.wins = true;
    });
    assert.throws(() => loadGameData(dir, 'le2').transition(9200), /more than one winning/);
  });

  test('uses lists used sites, counts shadowed ones, and hides the default argument', () => {
    const exports = new Map([['le3' as Game, loadGameData(FIXTURE, 'le3')]]);
    const report = usesReport(null, exports, 'me3.cond.9001')!;
    assert.match(report, /^le3: 2 usages, and 1 in shadowed copies/);
    assert.match(
      report,
      /checked {4}conversation BioD_Example_LOC_INT\.example_d\.example_dlg entry 4 \(string 1234\)$/m,
    );
    assert.doesNotMatch(report, /argument -1/);
    assert.match(usesReport(null, exports, 'me3.cond.9001', true)!, /\(shadowed\) checked/);
    assert.match(
      usesReport(null, exports, 'me3.trans.9100')!,
      /executed {3}conversation .* reply 1 \(string 1235\) \(argument 2\)/,
    );
    assert.match(usesReport(null, exports, 'me2.bool.1')!, /^le2: no export$/);
    assert.equal(usesReport(null, exports, 'nonsense'), null);
  });

  test('effects lists what a transition sets and runs', () => {
    const data = loadGameData(FIXTURE, 'le3');
    assert.equal(
      effectsReport(null, data, 'me3.trans.9100'),
      [
        'me3.trans.9100',
        '  used: CookedPCConsole/SFXGameInfoSP_SF.pcc, SFXGameInfoSP_SF.PlotManagerAuto.StateTransitionMap',
        '    set me3.bool.2 = true',
        '    set me3.int.3 += 1',
        '    run me3.trans.9101',
      ].join('\n'),
    );
    assert.match(
      effectsReport(null, data, 'me3.trans.9101')!,
      /set me3\.bool\.4 = true \(substate; parent 5; siblings 6, 7\)/,
    );
    assert.match(effectsReport(null, data, 'me3.trans.1')!, /not defined in the le3 export/);
  });

  test('a conditional with two winning definitions is rejected', () => {
    const dir = fixtureWith('le3', 'conditionals.json', (o) => {
      (o.conditionals as Record<string, unknown>[])[0]!.wins = true;
    });
    assert.throws(() => loadGameData(dir, 'le3'), GameDataError);
  });

  test('a manifest for another game is rejected', () => {
    const dir = fixtureWith('le3', 'manifest.json', (o) => {
      o.game = 'le2';
    });
    assert.throws(() => loadGameData(dir, 'le3'), /game is "le2", expected le3/);
  });

  test('game prefixes map to export games', () => {
    assert.equal(exportGame('me1'), 'le1');
    assert.equal(exportGame('me3'), 'le3');
    assert.equal(exportGame('me4'), null);
  });
});

/** Conditional ids the content lifts for one game (`ref: me2.cond.738`). */
function liftedIds(prefix: string): number[] {
  const ids = new Set<number>();
  const re = new RegExp(`ref: ${prefix}\\.cond\\.(\\d+)`, 'g');
  const walk = (dir: string): void => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.yaml')) {
        for (const m of fs.readFileSync(p, 'utf8').matchAll(re)) ids.add(Number(m[1]));
      }
    }
  };
  walk(path.join(ROOT, 'content'));
  return [...ids].sort((a, b) => a - b);
}

/** Skip a real-data suite when that game hasn't been exported. */
function needs(game: Game): { skip: string | false } {
  return { skip: haveGameData(GAMEDATA, game) ? false : `no ${game} export in build/gamedata` };
}

// Real exports: these assert ids, counts and paths, never the game's code.
for (const [game, prefix] of [
  ['le1', 'me1'],
  ['le2', 'me2'],
  ['le3', 'me3'],
] as const) {
  describe(`${game} export`, needs(game), () => {
    test('comes from an unmodded install', () => {
      assert.equal(loadGameData(GAMEDATA, game).manifest.vanillaOk, true);
    });

    test('defines every conditional the content lifts', () => {
      const data = loadGameData(GAMEDATA, game);
      // The content's mod owns some ids; the game defines none of them.
      const content = loadContent(path.join(ROOT, 'content'));
      const lifted = liftedIds(prefix).filter((id) => !isModRef(content, `${prefix}.cond.${id}`));
      assert.ok(lifted.length > 0);
      assert.deepEqual(
        lifted.filter((id) => (data.conditional(id)?.text ?? null) === null),
        [],
      );
    });
  });
}

describe('le3 export details', needs('le3'), () => {
  test('2078 is the only redefined conditional, and DLC_UPD_Patch01 wins', () => {
    const data = loadGameData(GAMEDATA, 'le3');
    const ids = new Set(data.conditionals.map((c) => c.id));
    assert.deepEqual(
      [...ids].filter((id) => data.definitions(id).length > 1),
      [2078],
    );
    assert.match(data.conditional(2078)!.file, /^DLC\/DLC_UPD_Patch01\//);
  });
});

describe('le2 export details', needs('le2'), () => {
  test('base and DLC classes are both read', () => {
    const data = loadGameData(GAMEDATA, 'le2');
    assert.equal(data.conditional(738)?.file, 'CookedPCConsole/PlotManager.pcc');
    assert.ok(data.conditionals.some((c) => c.class?.startsWith('PlotManagerDLC_') === true));
  });

  test('the game uses a DLC copy of BioP_Nor', () => {
    const used = loadGameData(GAMEDATA, 'le2').files.filter(
      (f) => f.used && f.path.endsWith('/BioP_Nor.pcc'),
    );
    assert.equal(used.length, 1);
    assert.match(used[0]!.path, /^DLC\//);
  });
});

// Call sites and transitions, against what step 3 found by hand.
const usedNodes = (game: Game, kind: PlotKind, id: number): string[] =>
  loadGameData(GAMEDATA, game)
    .usages(kind, id)
    .filter((u) => u.used)
    .map((u) => u.node ?? u.file);

describe('le3 call sites', needs('le3'), () => {
  test('1043 is checked in BioP_CitHub, BioD_CitHub and BioD_CitHub_DLC', () => {
    const packages = new Set(usedNodes('le3', 'conditional', 1043).map((n) => n.split('.')[0]));
    assert.deepEqual([...packages].sort(), ['BioD_CitHub', 'BioD_CitHub_DLC', 'BioP_CitHub']);
  });

  test('transition 2125 sets Wrex_Has_Confronted (19769)', () => {
    const t = loadGameData(GAMEDATA, 'le3').transition(2125);
    assert.deepEqual(t?.elements, [{ type: 'bool', id: 19769, value: true, useParam: false }]);
  });
});

describe('le2 call sites', needs('le2'), () => {
  test("738 is checked in the game's DLC copy of BioP_Nor", () => {
    const data = loadGameData(GAMEDATA, 'le2');
    const bioP = data
      .usages('conditional', 738)
      .filter((u) => u.node?.startsWith('BioP_Nor.') === true);
    assert.ok(bioP.some((u) => u.used && u.file.startsWith('DLC/')));
    assert.ok(bioP.some((u) => !u.used));
  });
});

describe('le1 call sites', needs('le1'), () => {
  test('1065 is checked in the comm room dialogs', () => {
    assert.ok(
      usedNodes('le1', 'conditional', 1065).some(
        (n) => n.startsWith('BIOA_NOR10_03_DSG.') && n.includes('.Comm_Room_Dialogs.'),
      ),
    );
  });

  test('1411 is checked in BIOA_NOR10_11_DSG', () => {
    assert.ok(
      usedNodes('le1', 'conditional', 1411).some((n) => n.startsWith('BIOA_NOR10_11_DSG.')),
    );
  });

  test('transition 2302 sets Virmire_Open (4104)', () => {
    const t = loadGameData(GAMEDATA, 'le1').transition(2302);
    assert.deepEqual(t?.elements, [{ type: 'bool', id: 4104, value: true, useParam: false }]);
  });
});
