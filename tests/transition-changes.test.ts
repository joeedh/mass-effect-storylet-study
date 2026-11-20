import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { loadCatalog } from '../src/meplot/catalog.ts';
import { haveDatabases } from '../src/meplot/fetch.ts';
import { haveGameData, loadGameData } from '../src/meplot/gamedata.ts';
import type { GameData } from '../src/meplot/gamedata.ts';
import type { Game } from '../src/meplot/plotstate.ts';
import { catalogPlotIds, loadChangeSet, writeModSources } from '../src/storylet/compile/changes.ts';
import { BASE_MAP, compileTransitions } from '../src/storylet/compile/transitions.ts';
import type { CompiledTransition } from '../src/storylet/compile/transitions.ts';
import { loadContent } from '../src/storylet/loader.ts';
import type { Content } from '../src/storylet/model.ts';
import { ROOT, contentFrom, dedent } from './helpers.ts';

// The LE3 fixture: 9100 sets bool 2, adds 1 to int 3 and runs 9101; 9101 sets substate 4
// (parent 5, siblings 6 and 7); 9102 sets bool 9 from the argument (a conversation passes
// 1); 9103 sets int 10 from the argument and has a localInt element; 9104 is defined only
// in a DLC's startup package; 9105 writes bool 12 twice.
const FIXTURE = path.join(ROOT, 'tests', 'fixtures', 'gamedata');
const LE3 = loadGameData(FIXTURE, 'le3');
const same = (r: string): string => r;

function content(effects: string[] = ['me3.a = true']): Content {
  const c = contentFrom(`
    game: me3
    vars:
      me3.a: {ref: me3.bool.2}
    conditions:
      me3.test.matches:
        ref: me3.cond.9001
        code: 'me3.bool.2 == false'
    storylets:
      - id: me3.scene
        effects: ${JSON.stringify(effects)}
        transitions: [me3.trans.9100]
  `);
  assert.deepEqual(c.errors, []);
  return c;
}
const CONTENT = content();

/** The LE3 fixture as another game's export, its base map in that game's package. */
function fixtureAs(game: Game): GameData {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'transition-fixture-'));
  fs.cpSync(path.join(FIXTURE, 'le3'), path.join(dir, game), { recursive: true });
  const rewrite = (file: string, edit: (text: string) => string): void => {
    const p = path.join(dir, game, file);
    fs.writeFileSync(p, edit(fs.readFileSync(p, 'utf8')), 'utf8');
  };
  rewrite('manifest.json', (t) => t.replace(/"game" *: *"le3"/, `"game": "${game}"`));
  rewrite('transitions.json', (t) =>
    t.replaceAll(
      'CookedPCConsole/SFXGameInfoSP_SF.pcc',
      `CookedPCConsole/${BASE_MAP[game].package}`,
    ),
  );
  return loadGameData(dir, game);
}

/** Content with no storylets, for a game other than the fixture's own. */
const empty = (prefix: string): Content => contentFrom(`game: ${prefix}\nstorylets: []\n`);

function changeFile(yaml: string, name = 'test-change'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'transition-changes-'));
  const file = path.join(dir, `${name}.yaml`);
  fs.writeFileSync(file, dedent(yaml), 'utf8');
  return file;
}

const changeOf = (ref: string, effects: string[], extra = ''): string =>
  `transitions:\n  ${ref}:\n    effects: ${JSON.stringify(effects)}\n${extra}`;

function compile(
  yaml: string,
  c: Content = CONTENT,
  data: GameData | null = LE3,
): CompiledTransition[] {
  const changes = loadChangeSet(changeFile(yaml), c);
  return compileTransitions(changes.transitions, changes.game, changes.force, c, same, data);
}

describe('loading transition changes', () => {
  test('reads each effect in the game’s terms', () => {
    const c = loadChangeSet(
      changeFile(
        changeOf('me3.trans.9100', [
          'me3.bool.20 = true',
          'me3.int.21 -= 2',
          'me3.int.22 += argument',
          'me3.float.23 = 1.5',
        ]),
      ),
      CONTENT,
    );
    assert.equal(c.game, 'le3');
    assert.deepEqual(c.conditions, []);
    assert.deepEqual(
      c.transitions[0]!.effects.map(({ type, id, op, value }) => [type, id, op, value]),
      [
        ['bool', 20, '=', true],
        ['int', 21, '+=', -2],
        ['int', 22, '+=', 'argument'],
        ['float', 23, '=', 1.5],
      ],
    );
  });

  test('holds conditions and transitions together', () => {
    const c = loadChangeSet(
      changeFile(
        `conditions:\n  me3.test.matches: {}\n${changeOf('me3.trans.9100', ['me3.bool.20 = true'])}`,
      ),
      CONTENT,
    );
    assert.equal(c.conditions.length, 1);
    assert.equal(c.transitions.length, 1);
  });

  const refused: [string, string, RegExp][] = [
    [
      'a ref that isn’t a transition',
      changeOf('me3.cond.1', ['me3.bool.1 = true']),
      /not a ref like/,
    ],
    [
      'an unknown key',
      'transitions:\n  me3.trans.9100:\n    remove: [me3.bool.2]\n',
      /unknown key remove/,
    ],
    ['no effects', 'transitions:\n  me3.trans.9100:\n    effects: []\n', /non-empty/],
    ['a content var', changeOf('me3.trans.9100', ['me3.a = false']), /raw plot ref/],
    ['a story var', changeOf('me3.trans.9100', ['story.x = 1']), /raw plot ref/],
    [
      'another game’s ref',
      changeOf('me3.trans.9100', ['me1.bool.1 = true']),
      /isn't a me3 variable/,
    ],
    ['a bool increment', changeOf('me3.trans.9100', ['me3.bool.1 += 1']), /only be set with =/],
    [
      'a bool from the argument',
      changeOf('me3.trans.9100', ['me3.bool.1 = argument']),
      /can't take the argument/,
    ],
    ['a bool set to a number', changeOf('me3.trans.9100', ['me3.bool.1 = 1']), /true or false/],
    ['an int set to a bool', changeOf('me3.trans.9100', ['me3.int.1 = true']), /to a number/],
    ['an int set to a fraction', changeOf('me3.trans.9100', ['me3.int.1 = 1.5']), /whole number/],
    [
      'a float from the argument',
      changeOf('me3.trans.9100', ['me3.float.1 = argument']),
      /only an int/,
    ],
    ['-= argument', changeOf('me3.trans.9100', ['me3.int.1 -= argument']), /no game form/],
    [
      'an expression',
      changeOf('me3.trans.9100', ['me3.int.1 = me3.int.2 + 1']),
      /constant or argument/,
    ],
    [
      'two effects on one target',
      changeOf('me3.trans.9100', ['me3.int.1 = 1', 'me3.int.1 += 1']),
      /two effects on me3\.int\.1/,
    ],
    [
      'two games',
      `conditions:\n  me3.test.matches: {}\n${changeOf('me2.trans.1', ['me2.bool.1 = true'])}`,
      /more than one game/,
    ],
  ];
  for (const [what, yaml, message] of refused) {
    test(`refuses ${what}`, () => {
      assert.throws(() => loadChangeSet(changeFile(yaml), CONTENT), message);
    });
  }
});

describe('compiling transition changes', () => {
  test('appends a new write after the game’s elements, which are kept', () => {
    const [t] = compile(changeOf('me3.trans.9100', ['me3.bool.20 = true']));
    assert.deepEqual(t!.input, [
      { keep: 0 },
      { keep: 1 },
      { keep: 2 },
      { type: 'bool', id: 20, value: true, useParam: false },
    ]);
  });

  test('replaces the game’s element for the same target, in place', () => {
    const [t] = compile(changeOf('me3.trans.9100', ['me3.bool.2 = false', 'me3.int.3 -= 2']));
    assert.deepEqual(t!.input, [
      { type: 'bool', id: 2, value: false, useParam: false },
      { type: 'int', id: 3, value: -2, useParam: false, increment: true },
      { keep: 2 },
    ]);
  });

  test('a substate keeps its parent and siblings', () => {
    const [t] = compile(changeOf('me3.trans.9101', ['me3.bool.4 = false']));
    assert.deepEqual(t!.input, [
      {
        type    : 'substate',
        id      : 4,
        value   : false,
        useParam: false,
        parent  : 5,
        parentOr: true,
        siblings: [6, 7],
      },
    ]);
  });

  test('an effect on an argument element sets every flag; other elements are kept', () => {
    const [t] = compile(changeOf('me3.trans.9103', ['me3.int.10 = 5']));
    assert.deepEqual(t!.input, [
      { type: 'int', id: 10, value: 5, useParam: false, increment: false },
      { keep: 1 },
    ]);
    const [u] = compile(changeOf('me3.trans.9103', ['me3.int.10 += argument']));
    assert.deepEqual(u!.input[0], {
      type     : 'int',
      id       : 10,
      value    : 0,
      useParam : true,
      increment: true,
    });
  });

  const refused: [string, string, RegExp][] = [
    [
      'a target a substate implies',
      changeOf('me3.trans.9101', ['me3.bool.6 = true']),
      /a substate of the transition also writes bool\.6/,
    ],
    [
      'an ambiguous target',
      changeOf('me3.trans.9105', ['me3.bool.12 = true']),
      /writes bool\.12 2 times/,
    ],
    [
      'a transition only a DLC defines',
      changeOf('me3.trans.9104', ['me3.bool.11 = false']),
      /not the base game's CookedPCConsole\/SFXGameInfoSP_SF\.pcc/,
    ],
    [
      'an effect the game already makes',
      changeOf('me3.trans.9100', ['me3.bool.2 = true']),
      /already writes exactly this/,
    ],
    [
      'an unknown transition',
      changeOf('me3.trans.1', ['me3.bool.2 = true']),
      /le3 has no transition 1/,
    ],
  ];
  for (const [what, yaml, message] of refused) {
    test(`refuses ${what}`, () => {
      assert.throws(() => compile(yaml), message);
    });
  }

  for (const [game, prefix] of [
    ['le1', 'me1'],
    ['le2', 'me2'],
  ] as const) {
    test(`compiles ${game} changes against its base map`, () => {
      const data = fixtureAs(game);
      const [t] = compile(
        changeOf(`${prefix}.trans.9100`, [`${prefix}.bool.20 = true`]),
        empty(prefix),
        data,
      );
      assert.deepEqual(t!.input.at(-1), { type: 'bool', id: 20, value: true, useParam: false });
      assert.throws(
        () =>
          compile(
            changeOf(`${prefix}.trans.9104`, [`${prefix}.bool.11 = false`]),
            empty(prefix),
            data,
          ),
        (e: Error) =>
          e.message.includes(`not the base game's CookedPCConsole/${BASE_MAP[game].package}`),
      );
    });
  }

  test('refuses a missing export', () => {
    assert.throws(
      () => compile(changeOf('me3.trans.9100', ['me3.bool.20 = true']), CONTENT, null),
      /needs the le3 game export/,
    );
  });

  test('refuses a transition whose bound content differs from the game, unless forced', () => {
    const differs = content(['me3.a = false']);
    const yaml = changeOf('me3.trans.9100', ['me3.bool.20 = true']);
    assert.throws(
      () => compile(yaml, differs),
      /differs from the game's \(me3\.scene; meplot lifted\)/,
    );
    assert.equal(compile(`${yaml}force: true\n`, differs).length, 1);
  });

  test('checks the bound content against the changed definition', () => {
    const [t] = compile(changeOf('me3.trans.9100', ['me3.bool.2 = false']));
    const rows = t!.after[0]!.bindings[0]!.elements!;
    assert.deepEqual(
      rows.filter((r) => r.write.ref === 'me3.bool.2').map((r) => r.verdict),
      ['different'],
    );
  });

  test('lists the callers', () => {
    const [t] = compile(changeOf('me3.trans.9102', ['me3.bool.30 = true']));
    assert.deepEqual(t!.callers, [
      {
        context : 'conversation',
        file    : 'DLC/DLC_EXAMPLE/CookedPCConsole/BioD_Example_LOC_INT.pcc',
        argument: 1,
      },
    ]);
  });

  test('writes the tool’s input and a README with the callers and the command', () => {
    const changes = loadChangeSet(
      changeFile(changeOf('me3.trans.9102', ['me3.bool.30 = true'])),
      CONTENT,
    );
    const compiled = compileTransitions(changes.transitions, 'le3', false, CONTENT, same, LE3);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'transition-mod-'));
    const written = writeModSources(changes, [], dir, compiled, 'abc123');
    assert.deepEqual(written, ['transitions-input.json', 'README.txt']);
    assert.deepEqual(
      JSON.parse(fs.readFileSync(path.join(dir, 'transitions-input.json'), 'utf8')),
      [
        {
          id      : 9102,
          elements: [{ keep: 0 }, { type: 'bool', id: 30, value: true, useParam: false }],
        },
      ],
    );
    const readme = fs.readFileSync(path.join(dir, 'README.txt'), 'utf8');
    assert.match(
      readme,
      /conversation +DLC\/DLC_EXAMPLE\/CookedPCConsole\/BioD_Example_LOC_INT\.pcc {2}\(argument 1\)/,
    );
    assert.match(readme, /override-transitions le3 <ME3 game dir> .* --vanilla-sha256 abc123/);
    assert.match(readme, /CookedPCConsole folder of a starter-kit DLC/);
    assert.match(readme, /install only one transition-changing\nmod at a time/);
  });

  test('tells LE2 to replace the base file, and LE1 to use the autoloader', () => {
    const readmeFor = (game: 'le1' | 'le2', prefix: string): string => {
      const c = empty(prefix);
      const changes = loadChangeSet(
        changeFile(changeOf(`${prefix}.trans.9100`, [`${prefix}.bool.20 = true`])),
        c,
      );
      const data = fixtureAs(game);
      const compiled = compileTransitions(changes.transitions, game, false, c, same, data);
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'transition-mod-'));
      writeModSources(changes, [], dir, compiled, 'abc123');
      return fs.readFileSync(path.join(dir, 'README.txt'), 'utf8');
    };
    const le2 = readmeFor('le2', 'me2');
    assert.match(le2, /override-transitions le2 <ME2 game dir>/);
    assert.match(le2, /basegame job, replacing\nBioGame\/CookedPCConsole\/Startup_INT\.pcc/);
    assert.match(le2, /Only the English/);
    assert.doesNotMatch(le2, /starter-kit DLC/);
    const le1 = readmeFor('le1', 'me1');
    assert.match(le1, /CookedPCConsole\/BIOC_Materials\.pcc in the CookedPCConsole folder/);
    assert.match(le1, /autoloader/);
  });
});

const PLOTDB = path.join(ROOT, 'build', 'plotdb');
const GAMEDATA = path.join(ROOT, 'build', 'gamedata');
const HAND = path.join(
  ROOT,
  'build',
  'proof',
  'le3',
  'transition-override',
  'transitions-input.json',
);

describe(
  "step 7's in-game change, replayed",
  {
    skip:
      haveDatabases(PLOTDB) && haveGameData(GAMEDATA, 'le3') && fs.existsSync(HAND)
        ? false
        : 'needs plot databases, the le3 export and build/proof',
  },
  () => {
    test('wrex-confrontation-marked compiles to the input tested in game', () => {
      const all = loadContent(path.join(ROOT, 'content'));
      const changes = loadChangeSet(
        path.join(ROOT, 'changes', 'wrex-confrontation-marked.yaml'),
        all,
      );
      const plot = catalogPlotIds(loadCatalog(PLOTDB));
      const [t] = compileTransitions(
        changes.transitions,
        changes.game,
        changes.force,
        all,
        (r) => plot.canonical(r),
        loadGameData(GAMEDATA, 'le3'),
      );
      // The hand-written input left useParam to its default, false.
      const hand = (
        JSON.parse(fs.readFileSync(HAND, 'utf8')) as { id: number; elements: object[] }[]
      ).map((e) => ({
        id      : e.id,
        elements: e.elements.map((x) => ('keep' in x ? x : { useParam: false, ...x })),
      }));
      assert.deepEqual([{ id: t!.id, elements: t!.input }], hand);
      assert.deepEqual(
        t!.after[0]!.bindings[0]!.elements!.map((r) => r.verdict),
        ['same', 'game also does'],
      );
    });
  },
);

const ROUTES = (game: Game): string => path.join(ROOT, 'build', 'proof', game, 'transition-routes');
const CONTROLS = [
  ['le2', 'me2', 'A', 106, 3876],
  ['le2', 'me2', 'C', 108, 3879],
  ['le1', 'me1', 'A', 208, 3903],
  ['le1', 'me1', 'C', 217, 3912],
] as const;

describe(
  "step 9's control inputs, replayed",
  {
    skip:
      haveDatabases(PLOTDB) &&
      (['le1', 'le2'] as const).every((g) => haveGameData(GAMEDATA, g) && fs.existsSync(ROUTES(g)))
        ? false
        : 'needs plot databases, the le1 and le2 exports and build/proof',
  },
  () => {
    // Loaded in the tests, so a skipped suite reads nothing.
    let loaded: { all: Content; canonical: (r: string) => string } | undefined;
    const real = (): { all: Content; canonical: (r: string) => string } => {
      if (loaded === undefined) {
        const plot = catalogPlotIds(loadCatalog(PLOTDB));
        loaded = {
          all      : loadContent(path.join(ROOT, 'content')),
          canonical: (r) => plot.canonical(r),
        };
      }
      return loaded;
    };
    for (const [game, prefix, probe, id, marker] of CONTROLS) {
      test(`${game} ${probe}: ${prefix}.trans.${id} compiles to the input tested in game`, () => {
        const { all, canonical } = real();
        const changes = loadChangeSet(
          changeFile(changeOf(`${prefix}.trans.${id}`, [`${prefix}.bool.${marker} = true`])),
          all,
        );
        const [t] = compileTransitions(
          changes.transitions,
          changes.game,
          changes.force,
          all,
          canonical,
          loadGameData(GAMEDATA, game),
        );
        const tested = JSON.parse(
          fs.readFileSync(path.join(ROUTES(game), probe, 'input.json'), 'utf8'),
        ) as unknown;
        assert.deepEqual([{ id: t!.id, elements: t!.input }], tested);
      });
    }
  },
);
