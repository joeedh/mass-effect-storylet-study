// Tests against the real plot databases. Skipped unless `pnpm meplot fetch` has been run.
import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { loadCatalog } from '../src/meplot/catalog.ts';
import { haveDatabases } from '../src/meplot/fetch.ts';
import { inferTransitionTarget } from '../src/meplot/graph.ts';
import { ROOT } from './helpers.ts';

const PLOTDB = path.join(ROOT, 'build', 'plotdb');
const skip = haveDatabases(PLOTDB)
  ? false
  : 'run `pnpm meplot fetch` to enable plot-database tests';

describe('catalog', { skip }, () => {
  const cat = skip === false ? loadCatalog(PLOTDB) : null;
  const c = () => cat!;

  it('resolves paths', () => {
    assert.deepEqual(
      c()
        .resolvePath('me1:CH2_Virmire.The_Choice.Rescued_Kaidan')
        .map((h) => h.ref),
      ['me1.bool.3828'],
    );
  });

  it('finds the ME1 table inside LE3 at an offset', () => {
    const el = c().get('me3.bool.13828')!;
    assert.equal(el.canonical, 'me1.bool.3828');
    assert.equal(el.importRegion, 'ME1_Plots_for_ME3');
  });

  it('finds the ME2 table inside LE3 unchanged', () => {
    const hits = c().resolvePath('me3:ME2_Plots_for_ME3.Act_3.Final_Decision.Destroy_Base');
    assert.equal(hits.length, 1);
    assert.equal(hits[0]!.canonical, 'me2.bool.1831');
  });

  it("keeps LE2's import region native", () => {
    const [hit] = c().resolvePath('me2:ME1_Plots_for_ME2.CH2_Virmire.Ash_died');
    assert.equal(hit!.canonical, hit!.ref); // ME2's own variable, set by the importer
  });

  it('rewrites conditionals to canonical refs', () => {
    const [el] = c().resolvePath('me1:Global_Plots.World_Progress.Time_For_Virmire_Open');
    const code = c().conditionCode(el!)!;
    assert.ok(code.includes('me1.bool.4104 == false'));
    assert.ok(!code.includes('PE{'));
  });

  it('infers transition targets', () => {
    const [tr] = c().resolvePath('me1:CH2_Virmire.The_Choice.Set_Rescued_Kaidan_True');
    const hit = inferTransitionTarget(c(), tr!)!;
    assert.deepEqual([hit.state.ref, hit.confidence, hit.value], ['me1.bool.3828', 'high', 'true']);
  });

  it('orders siblings by fractional sequence', () => {
    // Bonus_Reward (199.94…) was placed before Quarantine_Guard_Allowed_Entrance (199.945…)
    // although its element id is higher; truncating both to 199 swapped them.
    const bonus = c().get('me1.bool.6245')!;
    const guard = c().get('me1.bool.3947')!;
    assert.equal(bonus.parentEid, guard.parentEid);
    const siblings = c().dbs.get('me1')!.elements.get(bonus.parentEid)!.children;
    assert.ok(siblings.indexOf(bonus.eid) < siblings.indexOf(guard.eid));
  });

  describe('maps canonical refs back to local ids', () => {
    const ids = (ref: string) =>
      c()
        .localIds(ref)
        .map((l) => [l.game, l.plotId, l.elementId]);
    const label = (game: string, ref: string) => c().get(c().localId(ref, game)!.ref)!.label;

    it('finds an ME1 variable in LE1 and, offset, in LE3', () => {
      assert.deepEqual(ids('me1.bool.3828'), [
        ['me1', 3828, 7107],
        ['me3', 13828, 32107],
      ]);
      assert.equal(label('me1', 'me1.bool.3828'), 'Rescued_Kaidan');
      assert.equal(label('me3', 'me1.bool.3828'), 'Rescued_Kaidan');
      assert.equal(c().localId('me1.bool.3828', 'me3')!.importRegion, 'ME1_Plots_for_ME3');
    });

    it('canonicalizes an alias first', () => {
      assert.deepEqual(ids('me3.bool.13828'), ids('me1.bool.3828'));
    });

    it('finds an ME2 variable in LE3 at the same ids', () => {
      assert.deepEqual(ids('me2.bool.1831'), [
        ['me2', 1831, 5144],
        ['me3', 1831, 5144],
      ]);
      assert.equal(label('me3', 'me2.bool.1831'), 'Destroy_Base');
    });

    it('never puts an ME1 variable in LE2', () => {
      assert.equal(c().localId('me1.bool.3828', 'me2'), undefined);
    });

    it("keeps LE2's importer copies out of LE3", () => {
      const [ash] = c().resolvePath('me2:ME1_Plots_for_ME2.CH2_Virmire.Ash_died');
      assert.deepEqual(
        c()
          .localIds(ash!.ref)
          .map((l) => l.game),
        ['me2'],
      );
    });

    it('treats an import-region element with a different label as its own', () => {
      // LE3's id 7012 in the ME2 region is Atrium_Combat_Complete; ME2's is Liara_Ambient_Spoken.
      assert.deepEqual(ids('me3.bool.7012'), [['me3', 7012, 19078]]);
      assert.equal(c().localId('me2.bool.7012', 'me3'), undefined);
    });

    it('maps conditionals only to their own game', () => {
      assert.deepEqual(ids('me1.cond.1065'), [['me1', 1065, 11591]]);
    });

    it('finds most, not all, ME1 variables in LE3', () => {
      const me1 = [...c().dbs.get('me1')!.elements.values()].filter((e) => e.isState);
      assert.equal(me1.length, 4513);
      assert.equal(me1.filter((e) => c().localId(e.ref, 'me3') !== undefined).length, 4095);
    });

    it('returns nothing for an unknown ref', () => {
      assert.deepEqual(c().localIds('me1.bool.999999'), []);
    });
  });

  it('has few alias anomalies', () => {
    assert.ok(c().anomalies.length < 50);
  });
});
