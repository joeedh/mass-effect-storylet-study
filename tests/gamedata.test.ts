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
import type { Game } from '../src/meplot/plotstate.ts';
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
      o.schemaVersion = 2;
    });
    assert.throws(() => loadGameData(dir, 'le3'), /schema version 2, expected 1/);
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
      const lifted = liftedIds(prefix);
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
