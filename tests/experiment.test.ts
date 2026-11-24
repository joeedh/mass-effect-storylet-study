import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { Engine } from '../src/storylet/engine.ts';
import {
  compare,
  normalQuantile,
  paired,
  pairedRuns,
  warmUp,
  withConditions,
} from '../src/storylet/experiment.ts';
import { contentFrom } from './helpers.ts';

// `bonus` fires once its gate holds, which the `right` choice makes true.
const CONTENT = contentFrom(`
  game: me1
  area: test
  conditions:
    gate: 'me1.bool.2 == true'
  vars:
    a: me1.bool.1
    b: me1.bool.2
    c: me1.bool.3
  storylets:
    - id: start
      trigger: auto
      requires: '!a'
      choices:
        - {id: left, effects: ['a = true']}
        - {id: right, effects: ['a = true', 'b = true']}
    - id: bonus
      requires: 'gate && !c'
      effects: ['c = true']
`);

describe('experiments', () => {
  const base = new Engine(CONTENT);
  const start = (e: Engine) => e.initial();

  test('the content loads', () => {
    assert.deepEqual(CONTENT.errors, []);
  });

  test('an unchanged condition gives identical pairs, uniform or with frozen weights', () => {
    const same = new Engine(withConditions(CONTENT, [{ name: 'gate', code: null }]));
    for (const counts of [null, warmUp(base, base.initial(), 50, 7)]) {
      const e = compare(base, same, pairedRuns(base, same, start, 100, 0, counts), [['c', 'c']]);
      assert.equal(e.differed, 0);
      assert.equal(e.tested, 0);
      assert.ok(e.tables[0]!.rows.every((r) => r.stats.lost + r.stats.gained === 0));
    }
  });

  test('a condition made always false stops its storylet, in every run where it fired', () => {
    const off = new Engine(withConditions(CONTENT, [{ name: 'gate', code: 'false' }]));
    const pairs = pairedRuns(base, off, start, 200, 0);
    const e = compare(base, off, pairs, [['c', 'c']]);
    const fired = pairs.filter((p) => p.base.fired.has('bonus')).length;
    assert.ok(fired > 50 && fired < 150, `bonus fired in ${fired} of 200`);
    assert.equal(e.differed, fired);
    assert.deepEqual(
      e.onlyBase.map((x) => x.id),
      ['bonus'],
    );
    assert.deepEqual(
      e.nodes.map((x) => [x.id, x.stats.lost, x.stats.gained]),
      [['bonus', fired, 0]],
    );
    const yes = e.tables[0]!.rows.find((r) => r.value === 'true')!;
    assert.equal(yes.stats.lost, fired);
    assert.ok(yes.stats.high < 0);
  });

  test('--within keeps the pairs where an expression held in the baseline', () => {
    const off = new Engine(withConditions(CONTENT, [{ name: 'gate', code: 'false' }]));
    const pairs = pairedRuns(base, off, start, 200, 0);
    const e = compare(base, off, pairs, [['c', 'c']], 'b');
    assert.equal(e.within?.kept, pairs.filter((p) => p.base.fired.has('bonus')).length);
    assert.equal(e.differed, e.runs);
  });

  test('the paired difference and its interval', () => {
    const p = paired([
      [true, false],
      [false, true],
      [false, true],
      [true, true],
    ]);
    assert.deepEqual([p.n, p.base, p.changed, p.lost, p.gained], [4, 2, 3, 1, 2]);
    assert.equal(p.diff, 0.25);
    assert.ok(p.low < 0 && p.high > 0.25);
    assert.ok(Math.abs(normalQuantile(0.975) - 1.959964) < 1e-6);
    assert.ok(Math.abs(normalQuantile(0.05) + 1.644854) < 1e-6);
  });
});
