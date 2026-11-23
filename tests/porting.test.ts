// What counts as an ME3 quest plot, and which of them are cut. Needs the plot databases
// (`pnpm meplot fetch`); the cut list's derivation also needs build/gamedata/le3.
import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, test } from 'node:test';
import { loadCatalog } from '../src/meplot/catalog.ts';
import { haveDatabases } from '../src/meplot/fetch.ts';
import { haveGameData, loadGameData } from '../src/meplot/gamedata.ts';
import { ME3_CUT, me3MissionPlots } from '../src/storylet/porting.ts';
import { ROOT } from './helpers.ts';

const PLOTDB = path.join(ROOT, 'build', 'plotdb');
const GAMEDATA = path.join(ROOT, 'build', 'gamedata');
const havePlots = haveDatabases(PLOTDB);

describe('ME3 quest plots', { skip: havePlots ? false : 'no plot databases' }, () => {
  const plots = havePlots ? me3MissionPlots(loadCatalog(PLOTDB)) : [];

  test('come from all three mission lists, one plot per code', () => {
    const paths = plots.map((m) => m.plot.path);
    assert.equal(new Set(paths).size, paths.length);
    for (const p of [
      'Genophage.Kro002',
      'Cerberus.CerJcb',
      'DLC_EXP_Pack001.Lev001',
      'DLC_EXP_Pack003.CitHot',
      'DLC_EXP_Pack002.Omg004',
      'DLC_EXP_Pack002.OmgHub',
    ]) {
      assert.ok(paths.includes(p), p);
    }
    // Deeper plots with a mission's label aren't missions.
    for (const p of ['Citadel.CitHub.Cat002', 'DLC_EXP_Pack001.Global.Galaxy_Map.Lev002']) {
      assert.ok(!paths.includes(p), p);
    }
  });

  test('include every cut plot', () => {
    const paths = new Set(plots.map((m) => m.plot.path));
    assert.deepEqual(
      [...ME3_CUT.keys()].filter((p) => !paths.has(p)),
      [],
    );
  });

  test(
    'are cut exactly when their order int has no Kismet reference in a loaded package',
    { skip: haveGameData(GAMEDATA, 'le3') ? false : 'no le3 export in build/gamedata' },
    () => {
      const data = loadGameData(GAMEDATA, 'le3');
      const derived = plots
        .filter(
          (m) =>
            !data
              .usages('int', Number(m.order.ref.split('.')[2]))
              .some((u) => u.context === 'kismet' && u.used),
        )
        .map((m) => m.plot.path)
        .sort();
      assert.deepEqual(derived, [...ME3_CUT.keys()].sort());
    },
  );
});
