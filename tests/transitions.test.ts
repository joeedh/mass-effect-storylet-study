import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, test } from 'node:test';
import { loadCatalog } from '../src/meplot/catalog.ts';
import { haveDatabases } from '../src/meplot/fetch.ts';
import { haveGameData, loadGameData } from '../src/meplot/gamedata.ts';
import type { Game } from '../src/meplot/plotstate.ts';
import {
  bindingsFail,
  bindingsReport,
  checkBindings,
  liftTransition,
  liftedYaml,
  madeByOne,
  onlyCandidate,
  suggestTransitions,
  suggestionsReport,
} from '../src/storylet/compile/effects.ts';
import type { NodeReport } from '../src/storylet/compile/effects.ts';
import { loadContent } from '../src/storylet/loader.ts';
import type { Content } from '../src/storylet/model.ts';
import { validate } from '../src/storylet/validate.ts';
import { ROOT, contentFrom } from './helpers.ts';

const yaml = (transitions: string): string => `
  game: me3
  vars:
    me3.done: {ref: me3.bool.19769}
  storylets:
    - id: me3.scene
      effects: ['me3.done = true']
      transitions: ${transitions}
      choices:
        - {id: a, transitions: [me3.trans.11]}
      outcomes:
        - {id: b, when: 'true', transitions: [me3.trans.12]}
`;

describe('transitions on storylets, choices and outcomes', () => {
  test('are read at each level', () => {
    const c = contentFrom(yaml('[me3.trans.10]'));
    assert.deepEqual(c.errors, []);
    const st = c.storylets.get('me3.scene')!;
    assert.deepEqual(st.transitions, ['me3.trans.10']);
    assert.deepEqual(st.choices[0]!.transitions, ['me3.trans.11']);
    assert.deepEqual(st.outcomes[0]!.transitions, ['me3.trans.12']);
  });

  test('default to none', () => {
    const c = contentFrom(`
      game: me3
      storylets:
        - id: me3.plain
    `);
    assert.deepEqual(c.storylets.get('me3.plain')!.transitions, []);
  });

  test('must be transition refs of the storylet’s game', () => {
    assert.match(
      contentFrom(yaml('[me2.trans.10]')).errors.join('\n'),
      /me2\.trans\.10 is not a me3 transition/,
    );
    assert.match(
      contentFrom(yaml('[me3.cond.10]')).errors.join('\n'),
      /is not a ref like me3\.trans\.2125/,
    );
    assert.match(
      contentFrom(yaml('me3.trans.10')).errors.join('\n'),
      /transitions: expected a list/,
    );
  });
});

const PLOTDB = path.join(ROOT, 'build', 'plotdb');

describe(
  'validating transition refs',
  { skip: haveDatabases(PLOTDB) ? false : 'no plot databases' },
  () => {
    const catalog = haveDatabases(PLOTDB) ? loadCatalog(PLOTDB) : null;

    test('a ref the plot database lacks is an error', () => {
      const c = contentFrom(yaml('[me3.trans.999999]'));
      const r = validate(c, { catalog, runs: 0 });
      assert.match(
        r.errors.join('\n'),
        /me3\.scene: me3\.trans\.999999 is not a plot-database transition/,
      );
    });

    test('a real transition is accepted', () => {
      const c = contentFrom(
        yaml('[me3.trans.2125]')
          .replace('me3.trans.11', 'me3.trans.2125')
          .replace('me3.trans.12', 'me3.trans.2125'),
      );
      const r = validate(c, { catalog, runs: 0 });
      assert.doesNotMatch(r.errors.join('\n'), /not a plot-database transition/);
    });
  },
);

// The fixture export's 9100 sets bool 2, adds 1 to int 3 and runs 9101, a substate on
// bool 4 (OR parent 5, siblings 6 and 7). 9102 sets bool 9 from its argument, and its one
// caller is a conversation passing 1. 9103 sets int 10 from its argument, called from
// Kismet, and has a localInt element.
const FIXTURE = path.join(ROOT, 'tests', 'fixtures', 'gamedata');
const LE3 = new Map([['le3' as Game, loadGameData(FIXTURE, 'le3')]]);
const same = (r: string): string => r;

function bound(effects: string[], transitions: string[], extraVars = ''): NodeReport {
  const c = contentFrom(`
    game: me3
    vars:
      me3.a: {ref: me3.bool.2}
      me3.n: {ref: me3.int.3}
      me3.sub: {ref: me3.bool.4}
      me3.parent: {ref: me3.bool.5}
      me3.sib: {ref: me3.bool.6}
      me3.extra: {ref: me3.bool.8}
      me3.flag: {ref: me3.bool.9}
      me3.count: {ref: me3.int.10}
      story.x: {type: int}
${extraVars}
    storylets:
      - id: me3.scene
        effects: ${JSON.stringify(effects)}
        transitions: ${JSON.stringify(transitions)}
  `);
  assert.deepEqual(c.errors, []);
  const [report] = checkBindings(c, same, LE3);
  return report!;
}

const verdicts = (r: NodeReport): string[] =>
  r.bindings.flatMap((b) =>
    (b.elements ?? []).map((e) => `${e.write.ref ?? e.write.from} ${e.verdict}`),
  );

describe('checking bound transitions', () => {
  test('writes are compared one by one, following consequences and substates', () => {
    const r = bound(
      ['me3.a = true', 'me3.n += 1', 'me3.sub = true', 'me3.sib = true', 'me3.extra = true'],
      ['me3.trans.9100'],
    );
    assert.deepEqual(verdicts(r), [
      'me3.bool.2 same',
      'me3.int.3 same',
      'me3.bool.4 same',
      'me3.bool.6 different',
      'me3.bool.7 game also does',
      'me3.bool.5 game also does',
    ]);
    assert.deepEqual(r.unbound, ['me3.extra = true']);
    assert.equal(bindingsFail([r]), true);
  });

  test('an assignment against an increment is different; -= is a negative increment', () => {
    assert.match(
      verdicts(bound(['me3.n = 1'], ['me3.trans.9100'])).join(),
      /me3\.int\.3 different/,
    );
    assert.match(verdicts(bound(['me3.n -= -1'], ['me3.trans.9100'])).join(), /me3\.int\.3 same/);
  });

  test('an effect with an expression for its value is not comparable', () => {
    assert.match(
      verdicts(bound(['me3.n += story.x'], ['me3.trans.9100'])).join(),
      /me3\.int\.3 not comparable/,
    );
  });

  test("a caller's argument is used when every caller is a conversation that agrees", () => {
    assert.deepEqual(verdicts(bound(['me3.flag = true'], ['me3.trans.9102'])), ['me3.bool.9 same']);
    assert.deepEqual(verdicts(bound(['me3.count = 3'], ['me3.trans.9103'])), [
      'me3.int.10 depends on the caller',
      'localInt not modelled',
    ]);
  });

  test('simulation-only effects are never unbound; no difference passes', () => {
    const r = bound(['me3.a = true', 'story.x = 1'], ['me3.trans.9102']);
    assert.deepEqual(r.unbound, ['me3.a = true']);
    assert.equal(bindingsFail([r]), false);
  });

  test("a transition the export lacks fails; a game with no export doesn't", () => {
    assert.equal(bindingsFail([bound([], ['me3.trans.1'])]), true);
    const c = contentFrom(`
      game: me3
      storylets:
        - {id: me3.scene, transitions: [me3.trans.9100]}
    `);
    const [r] = checkBindings(c, same, new Map());
    assert.match(r!.bindings[0]!.problem!, /no le3 export/);
    assert.deepEqual(r!.unbound, []);
    assert.equal(bindingsFail([r!]), false);
  });

  test('the report lists each write and the effect that matches it', () => {
    const text = bindingsReport([bound(['me3.a = true'], ['me3.trans.9102'])]);
    assert.match(text, /^1 bound transition on 1 node: 1 game also does$/m);
    assert.match(text, /game also does +me3\.bool\.9 = argument/);
    assert.match(text, /unbound +me3\.a = true/);
  });
});

// 9101 runs only as 9100's consequence: it has no caller of its own.
function contentWith(effects: string[], transitions: string[] = []): Content {
  const c = contentFrom(`
    game: me3
    vars:
      me3.a: {ref: me3.bool.2}
      me3.n: {ref: me3.int.3}
      me3.sub: {ref: me3.bool.4}
      me3.parent: {ref: me3.bool.5}
      me3.sib: {ref: me3.bool.6}
      me3.flag: {ref: me3.bool.9}
      me3.count: {ref: me3.int.10}
      story.x: {type: int}
    storylets:
      - id: me3.scene
        effects: ${JSON.stringify(effects)}
        transitions: ${JSON.stringify(transitions)}
  `);
  assert.deepEqual(c.errors, []);
  return c;
}

const candidates = (c: Content): Record<string, string[]> =>
  Object.fromEntries(
    suggestTransitions(c, same, LE3).flatMap((n) =>
      n.effects.map((e) => [e.effect, [...e.candidates]]),
    ),
  );

describe('suggesting transitions', () => {
  test('each observed constant effect lists the transitions making that write', () => {
    const c = contentWith([
      'me3.a = true',
      'me3.sub = true',
      'me3.flag = true',
      'me3.count = 3',
      'me3.n += story.x',
      'story.x = 1',
    ]);
    assert.deepEqual(candidates(c), {
      'me3.a = true'   : ['me3.trans.9100'],
      'me3.sub = true' : ['me3.trans.9100', 'me3.trans.9101'],
      'me3.flag = true': ['me3.trans.9102'],
      'me3.count = 3'  : [],
    });
  });

  test('a node one called transition makes is the only-candidate kind', () => {
    const [n] = suggestTransitions(contentWith(['me3.a = true', 'me3.n += 1']), same, LE3);
    assert.deepEqual(n!.cover, ['me3.trans.9100']);
    assert.equal(madeByOne(n!), true);
    assert.equal(onlyCandidate(n!), true);
  });

  test('an uncalled candidate is marked, and spoils only-candidate', () => {
    const [n] = suggestTransitions(contentWith(['me3.parent = true']), same, LE3);
    assert.deepEqual(n!.effects[0]!.candidates, ['me3.trans.9100', 'me3.trans.9101']);
    assert.deepEqual(n!.effects[0]!.uncalled, ['me3.trans.9101']);
    assert.equal(onlyCandidate(n!), false);
    assert.match(suggestionsReport([n!], 5), /me3\.trans\.9101 \(uncalled\)/);
  });

  test('effects a bound transition already writes are not suggested again', () => {
    const c = contentWith(['me3.a = true', 'me3.flag = true'], ['me3.trans.9100']);
    assert.deepEqual(Object.keys(candidates(c)), ['me3.flag = true']);
  });
});

describe('lifting a transition onto a node', () => {
  test("replaces the node's matching effects with the game's, and lists the rest", () => {
    const l = liftTransition(
      contentWith(['me3.a = false', 'story.x = 1']),
      same,
      LE3.get('le3')!,
      'me3.scene',
      'me3.trans.9100',
      false,
    );
    assert.deepEqual(l.transitions, ['me3.trans.9100']);
    assert.deepEqual(l.effects, ['me3.a = true', 'story.x = 1']);
    assert.equal(l.skipped.length, 5);
    assert.match(l.skipped.join('\n'), /me3\.int\.3 \+= 1: not modelled by the node/);
  });

  test('with all, appends the other writes, naming vars where the content has them', () => {
    const l = liftTransition(
      contentWith([]),
      same,
      LE3.get('le3')!,
      'me3.scene',
      'me3.trans.9100',
      true,
    );
    assert.deepEqual(l.effects, [
      'me3.a = true',
      'me3.n += 1',
      'me3.sub = true',
      'me3.sib = false',
      'me3.bool.7 = false',
      'me3.parent = true',
    ]);
    assert.deepEqual(l.needVars, ['me3.bool.7']);
    const yaml = liftedYaml(l);
    assert.match(yaml, /^transitions: \[me3\.trans\.9100\]$/m);
    assert.match(yaml, /# needs a var for me3\.bool\.7/);
  });

  test("uses a conversation caller's argument, and leaves out a Kismet one's", () => {
    const data = LE3.get('le3')!;
    assert.deepEqual(
      liftTransition(contentWith([]), same, data, 'me3.scene', 'me3.trans.9102', true).effects,
      ['me3.flag = true'],
    );
    const k = liftTransition(
      contentWith(['me3.count = 3']),
      same,
      data,
      'me3.scene',
      'me3.trans.9103',
      true,
    );
    assert.deepEqual(k.effects, ['me3.count = 3']);
    assert.match(k.skipped.join('\n'), /me3\.int\.10: written from the caller's argument/);
    assert.match(k.skipped.join('\n'), /localInt element: not modelled/);
  });

  test('refuses an unknown node or transition', () => {
    const c = contentWith([]);
    const data = LE3.get('le3')!;
    assert.throws(
      () => liftTransition(c, same, data, 'me3.nope', 'me3.trans.9100', false),
      /no storylet me3\.nope/,
    );
    assert.throws(
      () => liftTransition(c, same, data, 'me3.scene/x', 'me3.trans.9100', false),
      /has no choice or outcome x/,
    );
    assert.throws(
      () => liftTransition(c, same, data, 'me3.scene', 'me3.trans.1', false),
      /le3 has no transition 1/,
    );
  });
});

const GAMEDATA = path.join(ROOT, 'build', 'gamedata');
const real =
  haveDatabases(PLOTDB) && (['le1', 'le2', 'le3'] as const).every((g) => haveGameData(GAMEDATA, g));

describe(
  'bound transitions against real exports',
  { skip: real ? false : 'needs plot databases and all three exports' },
  () => {
    test('2125, 2302 and 3568 make the writes their storylets model', () => {
      const catalog = loadCatalog(PLOTDB);
      const exports = new Map(
        (['le1', 'le2', 'le3'] as const).map((g) => [g as Game, loadGameData(GAMEDATA, g)]),
      );
      const c = contentFrom(`
      vars:
        me3.wrex_confronted: {ref: me3.bool.19769}
        me1.virmire_open: {ref: me1.bool.4104}
        me2.told_crit2: {ref: me2.bool.3429}
      storylets:
        - {id: me3.confront, game: me3, effects: ['me3.wrex_confronted = true'], transitions: [me3.trans.2125]}
        - {id: me1.virmire, game: me1, effects: ['me1.virmire_open = true'], transitions: [me1.trans.2302]}
        - {id: me2.told, game: me2, effects: ['me2.told_crit2 = true'], transitions: [me2.trans.3568]}
    `);
      assert.deepEqual(c.errors, []);
      const reports = checkBindings(c, (r) => catalog.canonical(r), exports);
      assert.deepEqual(
        reports.flatMap((r) => verdicts(r)),
        ['me3.bool.19769 same', 'me1.bool.4104 same', 'me2.bool.3429 same'],
      );
      assert.equal(bindingsFail(reports), false);
    });

    test("every binding in the content makes the content's writes", () => {
      const catalog = loadCatalog(PLOTDB);
      const exports = new Map(
        (['le1', 'le2', 'le3'] as const).map((g) => [g as Game, loadGameData(GAMEDATA, g)]),
      );
      const reports = checkBindings(
        loadContent(path.join(ROOT, 'content')),
        (r) => catalog.canonical(r),
        exports,
      );
      assert.ok(reports.length >= 139, `${reports.length} bound nodes`);
      assert.equal(bindingsFail(reports), false, bindingsReport(reports));
    });
  },
);
