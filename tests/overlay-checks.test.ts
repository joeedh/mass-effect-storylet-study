// `storylet validate --overlay`'s change-set checks: a changed transition must agree with the
// effects of the content bound to it, for every variable the content models.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { loadCatalog } from '../src/meplot/catalog.ts';
import { haveDatabases } from '../src/meplot/fetch.ts';
import { haveGameData, loadGameData } from '../src/meplot/gamedata.ts';
import { catalogPlotIds, overlayChecks } from '../src/storylet/compile/changes.ts';
import { loadContentWithOverlay } from '../src/storylet/overlay.ts';
import { ROOT } from './helpers.ts';

const PLOTDB = path.join(ROOT, 'build', 'plotdb');
const GAMEDATA = path.join(ROOT, 'build', 'gamedata');
const ready = haveDatabases(PLOTDB) && haveGameData(GAMEDATA, 'le3');

function check(text: string): { errors: string[]; info: string[] } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'overlay-checks-'));
  // The ledger has no entry for this name, and the change set uses no mod ids.
  const file = path.join(dir, 'wrex-confrontation-marked.yaml');
  fs.writeFileSync(file, text, 'utf8');
  const content = loadContentWithOverlay(path.join(ROOT, 'content'), file);
  const plot = catalogPlotIds(loadCatalog(PLOTDB));
  return overlayChecks(
    file,
    content,
    (r) => plot.canonical(r),
    () => loadGameData(GAMEDATA, 'le3'),
  );
}

void describe(
  'overlay checks',
  { skip: ready ? false : 'needs plot databases and the le3 game export' },
  () => {
    void it('lets a changed transition write a variable no content binds', () => {
      const r = check("transitions:\n  me3.trans.2125:\n    effects: ['me3.bool.22014 = true']\n");
      assert.deepEqual(r.errors, []);
      assert.ok(r.info.some((i) => i.includes('me3.bool.22014, which no content variable binds')));
    });

    void it('refuses a changed write to a modelled variable the bound content leaves out', () => {
      // me3.bool.17900 is me3.rachni.queen_ally; Wrex's confrontation doesn't write it.
      const r = check(
        "transitions:\n  me3.trans.2125:\n    effects: ['me3.bool.22014 = true', 'me3.bool.17900 = true']\n",
      );
      assert.ok(
        r.errors.some(
          (e) => e.includes('me3.bool.17900') && e.includes('me3.citadel.wrex_confrontation'),
        ),
        r.errors.join('\n'),
      );
    });

    void it('accepts it once an edit makes the bound content write it too', () => {
      const r = check(
        [
          'transitions:',
          '  me3.trans.2125:',
          "    effects: ['me3.bool.17900 = true']",
          'content:',
          '  edit:',
          '    me3.citadel.wrex_confrontation:',
          '      base: he390a3d7ec1fc341',
          "      effects: ['me3.citadel.wrex_confronted = true', 'story.me3.asset.krogan = 100', 'me3.rachni.queen_ally = true']",
          '',
        ].join('\n'),
      );
      assert.deepEqual(r.errors, []);
    });
  },
);
