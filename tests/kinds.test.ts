import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { loadCatalog } from '../src/meplot/catalog.ts';
import { haveDatabases } from '../src/meplot/fetch.ts';
import { analyze, catalogHolds, prefixHolds } from '../src/storylet/compile/analyze.ts';
import type { Holds } from '../src/storylet/compile/analyze.ts';
import { classify } from '../src/storylet/compile/kinds.ts';
import type { Item } from '../src/storylet/compile/kinds.ts';
import { parse } from '../src/storylet/expr.ts';
import { loadContent } from '../src/storylet/loader.ts';
import { Content } from '../src/storylet/model.ts';
import { validate } from '../src/storylet/validate.ts';
import { ROOT, contentFrom } from './helpers.ts';

const PLOTDB = path.join(ROOT, 'build', 'plotdb');
const noDb = haveDatabases(PLOTDB)
  ? false
  : 'run `pnpm meplot fetch` to enable plot-database tests';

const content = contentFrom(`
  game: me2
  vars:
    me1.flag: me1.bool.1
    me2.flag: me2.bool.1
    me2.other: me2.bool.2
    me2.count: me2.int.1
    me3.count: me3.int.1
    me3.rate: me3.float.1
    story.choice: {type: enum, values: [a, b]}
    story.flag: {type: bool}
    me2.asset: {ref: me2.int.2, tags: [asset]}
    story.asset: {type: int, tags: [asset]}
  conditions:
    me2.lifted: {ref: me2.cond.1, code: 'me2.bool.1 == true'}
    me2.at_least: {ref: me2.cond.2, code: 'me2.int.1 >= argument'}
    me1.lifted: {ref: me1.cond.1, code: 'me1.bool.1 == true'}
    me2.helper: 'story.flag || me2.flag'
    me2.numeric_body: 'me2.count'
    me2.loop_a: 'me2.loop_b'
    me2.loop_b: 'me2.loop_a'
  derived:
    me2.score: 'me2.count * 2'
  storylets:
    - id: me2.plain
      requires: 'me2.flag == true && me2.lifted'
      effects: ['me2.other = true', 'me2.count += story.flag ? 2 : 1', 'story.flag = true', 'me1.flag = true']
    - id: me2.gate
      requires: me2.lifted
    - id: me2.history
      requires: 'seen(me2.plain) && !seen(me2.history)'
    - id: me2.sim
      requires: "story.flag && story.choice == 'a'"
      notes: modeled
      choices:
        - {id: x, requires: 'true', effects: ['me2.other = false']}
`);

const at = (game: string | null, src: string, holds: Holds = prefixHolds) =>
  analyze(content, parse(src), { game, holds });
const reasons = (game: string | null, src: string): string =>
  at(game, src)
    .violations.map((v) => v.reason)
    .join(' | ');

describe('the compilable subset', () => {
  it("accepts code shaped like BioWare's", () => {
    assert.equal(reasons('me2', 'me2.bool.1 == true && (me2.int.1 >= 3 || !me2.bool.2)'), '');
    assert.equal(reasons('me2', 'me2.float.1 == 0.5 || me2.int.1 != me2.int.2'), '');
  });

  it('allows arithmetic and negative literals in LE3 only', () => {
    assert.equal(
      reasons('me3', 'me3.int.1 + 3 > me3.int.2 * (1 + me3.rate) && me3.int.1 > -6'),
      '',
    );
    assert.match(reasons('me2', 'me2.int.1 + 3 > 0'), /LE2 has no arithmetic/);
    assert.match(reasons('me3', '-me3.int.1 < 0'), /LE3 negates only literals/);
    assert.match(reasons('me3', 'me3.int.1 - 1 > 0'), /binary - is not used/);
  });

  it('rejects each construct the game lacks, with a reason', () => {
    const cases: [string, RegExp][] = [
      ['me2.flag ? me2.other : true', /\?: has no counterpart/],
      ['me2.count / 2 > 1', /true division/],
      ['me2.count % 2 == 1', /floored modulo/],
      ['count(me2.flag, me2.other) >= 1', /count\(\) has no counterpart/],
      ['seen(me2.plain)', /engine's history/],
      ["total('asset') > 1", /total\(\) has no counterpart/],
      ["story.choice == 'a'", /enum.*\| "a" is a string/],
      ['story.flag', /story\.\* variable/],
    ];
    for (const [src, rx] of cases) assert.match(reasons('me2', src), rx, src);
  });

  it("rejects what only type-checks under Python's rules", () => {
    assert.match(reasons('me2', 'me2.count && me2.flag'), /Python truthiness/);
    assert.match(reasons('me2', '!me2.count'), /negates only bools/);
    assert.match(reasons('me2', 'me2.flag == 1'), /true == 1/);
    assert.match(reasons('me2', 'me2.flag > false'), /orders a bool/);
  });

  it('rejects variables the target game does not hold', () => {
    const a = at('me2', 'me1.flag');
    assert.deepEqual([...a.crossGame], ['me1.bool.1']);
    assert.match(a.violations[0]!.reason, /LE2 holds no copy of me1.flag \(me1.bool.1\)/);
    assert.deepEqual([...at('me3', 'me1.flag').plot], ['me1.bool.1']);
    const none: Holds = () => false;
    assert.match(at('me3', 'me1.flag', none).violations[0]!.reason, /LE3 holds no copy/);
  });

  it('inlines named conditions under the caller’s game', () => {
    const a = at('me2', 'me2.helper');
    assert.deepEqual(
      a.violations.map((v) => [v.reason, v.via]),
      [['story.flag is a story.* variable, which no game has', ['me2.helper']]],
    );
    assert.deepEqual([...a.story], ['story.flag']);
    assert.deepEqual([...at('me3', 'me2.lifted').lifted], ['me2.lifted']);
    assert.equal(reasons('me3', 'me2.lifted'), '');
    assert.match(reasons('me2', 'me1.lifted'), /LE2 holds no copy of me1.bool.1/);
  });

  it("doesn't list a lifted condition's reads as inputs", () => {
    const a = at('me2', 'me2.lifted && me2.other');
    assert.deepEqual([...a.plot], ['me2.bool.2']);
    assert.deepEqual([...a.lifted], ['me2.lifted']);
  });

  it('checks parameterized calls and their argument', () => {
    assert.equal(reasons('me2', 'me2.at_least(2)'), '');
    assert.match(
      reasons('me2', 'me2.at_least(true)'),
      /argument of me2.at_least\(\) must be an int/,
    );
    assert.match(reasons('me2', 'me2.at_least'), /takes an argument/);
  });

  it('requires a bool body for a condition used as a truth value', () => {
    assert.match(reasons('me2', 'me2.numeric_body'), /body is a number.*Python truthiness/);
    assert.equal(at('me2', 'me2.score').type, 'number');
  });

  it('reports cycles instead of recursing', () => {
    assert.match(
      reasons('me2', 'me2.loop_a'),
      /refers to itself through me2.loop_a -> me2.loop_b -> me2.loop_a/,
    );
  });

  it('needs a target game', () => {
    assert.match(reasons(null, 'me2.flag'), /no target game/);
  });
});

describe('kinds', () => {
  const items = classify(content, prefixHolds);
  const find = (where: string, text: string): Item => {
    const it = items.find((x) => x.where === where && x.text === text);
    assert.ok(it, `${where}: ${text}`);
    return it;
  };
  const label = (it: Item) => (it.mixed ? `${it.kind}+` : it.kind);

  it('classifies named conditions', () => {
    assert.equal(find('me2.lifted', '(me2.bool.1 == true)').kind, 'lifted');
    assert.equal(label(find('me2.helper', '(story.flag || me2.flag)')), 'authored+');
    assert.equal(find('me2.score', '(me2.count * 2)').position, 'derived');
  });

  it('classifies effects by their target, and marks a simulated right-hand side', () => {
    assert.equal(label(find('me2.plain', 'me2.other = true')), 'observed');
    assert.equal(label(find('me2.plain', 'me2.count += story.flag ? 2 : 1')), 'observed+');
    assert.equal(label(find('me2.plain', 'story.flag = true')), 'simulation-only');
    // LE2 has no ME1 variables: writing one models what a later game's importer sets up.
    assert.equal(label(find('me2.plain', 'me1.flag = true')), 'simulation-only');
  });

  it('classifies requires by their inputs', () => {
    const plain = find('me2.plain', '((me2.flag == true) && me2.lifted)');
    assert.equal(label(plain), 'authored');
    assert.deepEqual([...plain.analysis.lifted], ['me2.lifted']);
    const sim = find('me2.sim', '(story.flag && (story.choice == "a"))');
    assert.equal(label(sim), 'simulation-only');
    assert.ok(sim.checkNotes);
  });

  it('keeps history apart, and ignores a redundant seen(self)', () => {
    const it = find('me2.history', '(seen(me2.plain) && !seen(me2.history))');
    assert.equal(label(it), 'authored');
    assert.deepEqual([...it.analysis.history], ['seen(me2.plain)']);
    assert.ok(
      it.analysis.violations.some((v) => /seen\(me2.history\) is redundant/.test(v.reason)),
    );
  });

  it('reports a requires that is one lifted condition as a gate', () => {
    assert.equal(find('me2.gate', 'me2.lifted').gate, 'me2.lifted');
  });

  it('leaves out literal requires', () => {
    assert.ok(!items.some((x) => x.where === 'me2.sim/x' && x.position === 'requires'));
    assert.ok(items.some((x) => x.where === 'me2.sim/x' && x.position === 'effect'));
  });
});

describe('kinds of the real content', () => {
  const real = loadContent(path.join(ROOT, 'content'));
  const items = classify(real, prefixHolds);

  it('classifies every condition and effect exactly once', () => {
    let effects = 0;
    for (const st of real.storylets.values()) {
      effects += st.effects.length;
      for (const c of st.choices) effects += c.effects.length;
      for (const o of st.outcomes) effects += o.effects.length;
    }
    assert.equal(items.filter((x) => x.position === 'effect').length, effects);
    const named = items.filter((x) => x.storylet === null);
    assert.deepEqual(named.map((x) => x.where).sort(), [...real.conditions.keys()].sort());
  });

  it('calls every condition with a ref lifted, and finds them all compilable', () => {
    const lifted = items.filter((x) => x.kind === 'lifted');
    assert.deepEqual(
      lifted.map((x) => x.where),
      [...real.conditions.values()].filter((c) => c.ref !== null).map((c) => c.name),
    );
    for (const it of lifted) assert.deepEqual(it.analysis.violations, [], it.where);
  });

  it('calls every write to story.* simulation-only', () => {
    for (const it of items) {
      if (it.target?.startsWith('story.') === true) assert.equal(it.kind, 'simulation-only');
    }
  });

  it("calls Genesis's writes to ME1 variables simulation-only", () => {
    const genesis = items.filter(
      (x) =>
        x.storylet?.startsWith('me2.genesis.') === true && x.target?.startsWith('me1.') === true,
    );
    assert.equal(genesis.length, 20);
    for (const it of genesis) assert.equal(it.kind, 'simulation-only');
  });
});

describe("the subset against BioWare's own conditionals", { skip: noDb }, () => {
  const cat = noDb === false ? loadCatalog(PLOTDB) : null;
  // Names content can't express: engine values, and LE3's capitalized True/False/Argument.
  const ENGINE =
    /^unknown name (Player|Speaker|Owner|Listener)\.|^unknown name (True|False|Argument)$/;

  it('accepts every database conditional in its own game', () => {
    const empty = new Content();
    let checked = 0;
    let unparsed = 0;
    const excluded: string[] = [];
    for (const [game, db] of cat!.dbs) {
      for (const el of db.elements.values()) {
        if (el.kind !== 'cond') continue;
        const code = cat!.conditionCode(el);
        if (code === null || code.trim() === '') continue;
        let node;
        try {
          node = parse(code);
        } catch {
          unparsed++;
          continue;
        }
        const a = analyze(empty, node, { game, holds: catalogHolds(cat!), param: true });
        const other = a.violations.filter((v) => !ENGINE.test(v.reason));
        assert.deepEqual(other, [], `${el.ref} ${el.path}: ${code}`);
        if (a.violations.length) excluded.push(el.ref);
        checked++;
      }
    }
    assert.equal(unparsed, 4);
    assert.equal(checked, 6955);
    assert.equal(excluded.length, 119);
  });
});

describe('marking for compiling', () => {
  const compileErrors = (c: Content, marks: string[]): string[] =>
    validate(c, { runs: 0, compile: marks }).errors.filter((e) =>
      /marked for compiling|--compile/.test(e),
    );

  it('flags nothing unless something is marked', () => {
    assert.deepEqual(compileErrors(content, []), []);
  });

  it('flags a marked condition outside the subset', () => {
    assert.deepEqual(compileErrors(content, ['me2.helper']), [
      'me2.helper: condition is marked for compiling but outside the LE2 subset: story.flag is a story.* variable, which no game has',
    ]);
    assert.match(compileErrors(content, ['me2.sim']).join('\n'), /^me2\.sim: requires is marked/);
  });

  it('accepts marked conditions inside it', () => {
    assert.deepEqual(compileErrors(content, ['lifted', 'me2.plain', 'me2.gate', 'me2.sim/x']), []);
  });

  it('rejects unknown and ambiguous marks', () => {
    assert.match(
      compileErrors(content, ['me2.nope']).join(),
      /--compile me2.nope: no named condition/,
    );
    const clash = contentFrom(`
      conditions:
        both: 'true'
      storylets:
        - id: both
    `);
    assert.match(compileErrors(clash, ['both']).join(), /both a named condition and a storylet/);
  });

  it('finds every lifted condition in the real content compilable', () => {
    const real = loadContent(path.join(ROOT, 'content'));
    assert.deepEqual(compileErrors(real, ['lifted']), []);
  });
});
