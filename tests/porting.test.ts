// What counts as an ME2 or ME3 quest plot, and which of them are cut. Needs the plot databases
// (`pnpm meplot fetch`); the cut lists' derivations also need build/gamedata/le2 and le3.
import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, test } from 'node:test';
import { loadCatalog } from '../src/meplot/catalog.ts';
import { haveDatabases } from '../src/meplot/fetch.ts';
import { haveGameData, loadGameData } from '../src/meplot/gamedata.ts';
import type { Catalog, Element } from '../src/meplot/catalog.ts';
import type { GameData, Usage } from '../src/meplot/gamedata.ts';
import {
  ME2_CUT,
  ME2_NOT_QUESTS,
  ME3_CUT,
  me2MissionPlots,
  me3MissionPlots,
} from '../src/storylet/porting.ts';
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

// The base game's quest map, which ties each journal to the states that update it.
const QUEST_MAP = 'Startup_INT.PlotManagerAuto.QuestMap';
// A usage by the plot manager's own tables (the state transition map, the quest map, the
// conditionals' definitions), in the base game or a DLC, rather than by a level.
const PLOT_MANAGER = /^[^.]+\.(PlotManager\w*|BioAutoConditionals)\b|^PlotManager\w*\./;
const USAGE_KIND: Readonly<Record<string, string>> = {
  bool : 'bool',
  int  : 'int',
  float: 'float',
  trans: 'transition',
  cond : 'conditional',
};

function inPlay(u: Usage): boolean {
  return u.used && u.node !== null && !PLOT_MANAGER.test(u.node);
}

function subtree(catalog: Catalog, el: Element): Element[] {
  const db = catalog.dbs.get(el.db)!;
  const out = [el];
  for (let i = 0; i < out.length; i++) {
    for (const c of out[i]!.children) out.push(db.elements.get(c)!);
  }
  return out;
}

/**
 * A plot the game plays: something under it is used outside the plot manager, or a bool that
 * activates its journal (in the quest map) is set by a transition something calls.
 */
function played(catalog: Catalog, data: GameData, plot: Element): boolean {
  for (const el of subtree(catalog, plot)) {
    const [, k, n] = el.ref.split('.');
    const kind = USAGE_KIND[k ?? ''];
    if (kind !== undefined && data.usages(kind as Usage['kind'], Number(n)).some(inPlay)) {
      return true;
    }
  }
  // The quest map's records name the plot by its node id. Its bools activate the journal; its
  // conditionals only complete it (Check_<Squadmate>_True), so they don't show it is played.
  const pid = Number(plot.ref.split('.')[2]);
  const activators = data
    .usagesAt(QUEST_MAP)
    .filter((u) => u.context === 'quest' && u.kind === 'bool' && u.owner === pid);
  return activators.some((a) =>
    data
      .usages('bool', a.id)
      .filter((u) => u.context === 'transition' && u.how === 'set' && u.owner !== null)
      .some((u) => data.usages('transition', u.owner!).some(inPlay)),
  );
}

describe('ME2 quest plots', { skip: havePlots ? false : 'no plot databases' }, () => {
  const catalog = havePlots ? loadCatalog(PLOTDB) : undefined;
  const plots = catalog === undefined ? [] : me2MissionPlots(catalog);

  test('include every plot not counted', () => {
    const paths = new Set(plots.map((p) => p.path));
    assert.deepEqual(
      [...ME2_CUT.keys(), ...ME2_NOT_QUESTS.keys()].filter((p) => !paths.has(p)),
      [],
    );
  });

  test(
    'are cut exactly when the game never plays them',
    { skip: haveGameData(GAMEDATA, 'le2') ? false : 'no le2 export in build/gamedata' },
    () => {
      const data = loadGameData(GAMEDATA, 'le2');
      const derived = plots
        .filter((p) => !played(catalog!, data, p))
        .map((p) => p.path)
        .sort();
      assert.deepEqual(derived, [...ME2_CUT.keys()].sort());
    },
  );

  test("the plots that aren't quests are played", () => {
    if (!haveGameData(GAMEDATA, 'le2')) return;
    const data = loadGameData(GAMEDATA, 'le2');
    for (const p of plots.filter((el) => ME2_NOT_QUESTS.has(el.path))) {
      assert.ok(played(catalog!, data, p), p.path);
    }
  });
});
