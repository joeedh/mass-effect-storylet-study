import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, test } from 'node:test';
import { loadCatalog } from '../src/meplot/catalog.ts';
import { haveDatabases } from '../src/meplot/fetch.ts';
import { haveGameData, loadGameData } from '../src/meplot/gamedata.ts';
import { compare, normalForm } from '../src/storylet/compile/equiv.ts';
import * as le3 from '../src/storylet/compile/le3.ts';
import { checkLifted, liftedFails, parseGameText } from '../src/storylet/compile/lifted.ts';
import { CompileError, catalogIdMap, fromExpr } from '../src/storylet/compile/tree.ts';
import type { IdMap, Tree } from '../src/storylet/compile/tree.ts';
import * as unreal from '../src/storylet/compile/unreal.ts';
import { parse } from '../src/storylet/expr.ts';
import { loadContent } from '../src/storylet/loader.ts';
import { isModRef, registerModIds } from '../src/storylet/modids.ts';
import { ROOT } from './helpers.ts';

/** Invented ids: in "me3", ids from 10000 to 19999 are ME1's, as in LE3. */
function fakeIds(game: string): IdMap {
  return {
    game,
    ref: (type, id) =>
      game === 'me3' && id >= 10000 && id < 20000
        ? `me1.${type}.${id - 10000}`
        : `${game}.${type}.${id}`,
    id: (ref) => {
      const [g, , n] = ref.split('.');
      if (g === game) return Number(n);
      return game === 'me3' && g === 'me1' ? Number(n) + 10000 : undefined;
    },
  };
}

const ME2 = fakeIds('me2');
const ME3 = fakeIds('me3');

const fn = (id: number, body: string, preamble = true): string =>
  [
    `public function bool F${id}(BioWorldInfo bioWorld, int Argument)`,
    '{',
    ...(preamble
      ? ['    local BioGlobalVariableTable gv;', '    ', '    gv = bioWorld.GetGlobalVariables();']
      : []),
    `    return ${body};`,
    '}',
  ].join('\n');

describe('LE1 and LE2 functions', () => {
  const roundTrips = [
    fn(1, 'gv.GetBool(1) == FALSE && gv.GetBool(2) == TRUE && gv.GetInt(3) >= 5'),
    fn(2, 'gv.GetBool(1) || gv.GetBool(2) && (gv.GetBool(3) || gv.GetBool(4))'),
    fn(3, 'Argument == 0 || Argument == 1 && !gv.GetBool(5)'),
    fn(4, '!(gv.GetBool(1) && gv.GetBool(2))'),
    fn(5, 'gv.GetFloat(6) <= 0.75 && gv.GetFloat(7) > 1.0'),
    fn(6, 'Argument >= 2', false),
  ];
  for (const text of roundTrips) {
    test(`round trip: ${text.split('\n').at(-2)!.trim()}`, () => {
      const parsed = unreal.parseFunction(text, ME2);
      assert.equal(unreal.emitFunction(parsed.id, parsed.body, ME2), text);
    });
  }

  test('engine calls and other statements are outside the subset', () => {
    assert.throws(
      () => unreal.parseFunction(fn(7, 'bioWorld.GetXPLevel() >= 5', false), ME2),
      /outside the subset/,
    );
    const statements = fn(8, 'TRUE', false).replace('    return', '    if (TRUE) {}\n    return');
    assert.throws(() => unreal.parseFunction(statements, ME2), /statements other than return/);
  });

  test('a plot id the game lacks is an error', () => {
    const noIds: IdMap = { game: 'me2', ref: () => undefined, id: () => undefined };
    assert.throws(() => unreal.parseFunction(fn(9, 'gv.GetBool(1)'), noIds), CompileError);
  });

  test('LE1 and LE2 have no arithmetic', () => {
    const t = fromExpr(parse('me2.int.1 + 1 > 2'), (r) => r);
    assert.throws(() => unreal.emitFunction(10, t, ME2), /no arithmetic/);
  });
});

describe('LE3 .cnd text', () => {
  const roundTrips = [
    '(plot.bools[22080] == Bool false)',
    '((plot.bools[13021] == Bool false) && (plot.ints[10173] > i0) && (plot.ints[296] == a-1))',
    '(((plot.ints[314] + plot.ints[330]) >= i8) || (plot.bools[724] == Bool true))',
    '(plot.bools[20069] || plot.bools[20068])',
    '((((plot.ints[380] + plot.ints[159]) * (f1 + plot.floats[65])) > plot.ints[644]) && (plot.ints[665] >= a-1))',
  ];
  for (const text of roundTrips) {
    test(`round trip: ${text}`, () => {
      assert.equal(le3.emitConditional(le3.parse(text, ME3), ME3), text);
    });
  }

  test('ids from 10000 are ME1 variables', () => {
    const t = le3.parse('(plot.bools[13021] == Bool false)', ME3);
    assert.equal(normalForm(t), '!(me1.bool.3021)');
  });

  test('! is pushed inward to comparisons and bools', () => {
    const t = fromExpr(parse('!(me3.bool.1 && me3.int.2 > 3)'), (r) => r);
    assert.equal(
      le3.emitConditional(t, ME3),
      '((plot.bools[1] == Bool false) || (plot.ints[2] <= i3))',
    );
  });

  test('a literal takes the kind of the variable or arithmetic beside it', () => {
    const t = fromExpr(
      parse('me3.float.1 > 0 && (1.0 + me3.float.2) * me3.int.3 > me3.int.4'),
      (r) => r,
    );
    assert.equal(
      le3.emitConditional(t, ME3),
      '((plot.floats[1] > f0) && (((f1 + plot.floats[2]) * plot.ints[3]) > plot.ints[4]))',
    );
  });

  test('engine functions are outside the subset', () => {
    assert.throws(() => le3.parse('(Function :InFullDecisionMode Value:0)', ME3), CompileError);
  });
});

describe('equivalence', () => {
  const t = (src: string): Tree => fromExpr(parse(src), (r) => r);

  test('term order and == true forms are the same', () => {
    const a = t('me3.bool.1 == true && me3.int.2 > 0 && me3.bool.3 == false');
    const b = t('!me3.bool.3 && 0 < me3.int.2 && me3.bool.1');
    assert.equal(compare(a, b).verdict, 'same');
  });

  test('different conditions give a counterexample', () => {
    const r = compare(t('me3.int.1 >= 5'), t('me3.int.1 > 5'));
    assert.equal(r.verdict, 'different');
    assert.match(r.counterexample!, /me3\.int\.1=5/);
  });

  test('equal by evaluation, when not structurally', () => {
    assert.equal(compare(t('me3.int.1 >= 5'), t('!(me3.int.1 < 5)')).verdict, 'same');
    assert.equal(compare(t('me3.int.1 > 4'), t('me3.int.1 >= 5')).verdict, 'equivalent');
  });

  test('arithmetic is unproven unless it is the same', () => {
    const r = compare(t('me3.int.1 + me3.int.2 > 3'), t('me3.int.2 + me3.int.1 > 3'));
    assert.equal(r.verdict, 'same');
    const u = compare(t('me3.int.1 < me3.int.2 + 3'), t('me3.int.1 + 1 < me3.int.2 + 4'));
    assert.equal(u.verdict, 'unproven');
  });

  test('argument is an int variable', () => {
    assert.equal(
      compare(t('argument == 1'), t('argument >= 1 && argument <= 1')).verdict,
      'equivalent',
    );
    assert.equal(compare(t('argument == 1'), t('argument >= 1')).verdict, 'different');
  });
});

const PLOTDB = path.join(ROOT, 'build', 'plotdb');
const GAMEDATA = path.join(ROOT, 'build', 'gamedata');

describe('catalog ids', { skip: haveDatabases(PLOTDB) ? false : 'no plot databases' }, () => {
  test('an LE3-native id at 10000 plus an ME1 id stays LE3', () => {
    const ids = catalogIdMap(loadCatalog(PLOTDB), 'me3');
    assert.equal(ids.ref('bool', 17662), 'me3.bool.17662');
    assert.equal(ids.ref('bool', 13021), 'me1.bool.3021');
    assert.equal(ids.id('me1.bool.3021'), 13021);
  });
});

const realData =
  haveDatabases(PLOTDB) && (['le1', 'le2', 'le3'] as const).every((g) => haveGameData(GAMEDATA, g));

describe(
  'lifted conditions against real exports',
  { skip: realData ? false : 'needs plot databases and all three exports' },
  () => {
    const cat = realData ? loadCatalog(PLOTDB) : null;

    test("every lifted conditional's game text round-trips", () => {
      const content = loadContent(path.join(ROOT, 'content'));
      for (const cond of content.conditions.values()) {
        // A mod's own conditional has no game text.
        if (cond.ref === null || isModRef(content, cond.ref)) continue;
        const game = `le${cond.ref.slice(2, 3)}` as 'le1' | 'le2' | 'le3';
        const ids = catalogIdMap(cat!, cond.ref.slice(0, 3));
        const def = loadGameData(GAMEDATA, game).conditional(Number(cond.ref.split('.')[2]))!;
        const tree = parseGameText(game, def.text!, ids);
        const back =
          game === 'le3' ? le3.emitConditional(tree, ids) : unreal.emitFunction(def.id, tree, ids);
        assert.ok(back === def.text, `${cond.ref} doesn't round-trip`);
      }
    });

    test('every lifted condition means what the game runs', () => {
      const exports = new Map(
        (['le1', 'le2', 'le3'] as const).map((g) => [g, loadGameData(GAMEDATA, g)]),
      );
      const content = loadContent(path.join(ROOT, 'content'));
      registerModIds(cat!, content);
      const rows = checkLifted(content, cat!, exports);
      assert.equal(liftedFails(rows), false);
      assert.deepEqual(
        rows.filter((r) => r.verdict !== 'same').map((r) => [r.ref, r.verdict]),
        [...content.conditions.values()]
          .filter((c) => c.ref !== null && isModRef(content, c.ref))
          .map((c) => [c.ref, 'mod']),
      );
    });
  },
);
