import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { loadCatalog } from '../src/meplot/catalog.ts';
import { haveDatabases } from '../src/meplot/fetch.ts';
import { loadGameData } from '../src/meplot/gamedata.ts';
import type { GameData } from '../src/meplot/gamedata.ts';
import {
  catalogPlotIds,
  compileChangeSet,
  loadChangeSet,
  writeModSources,
} from '../src/storylet/compile/changes.ts';
import type { PlotIds } from '../src/storylet/compile/changes.ts';
import { CompileError } from '../src/storylet/compile/tree.ts';
import { loadContent } from '../src/storylet/loader.ts';
import { ROOT, contentFrom, dedent } from './helpers.ts';

/** Invented ids: every game's id n is its own `meN.type.n`. */
const PLOT: PlotIds = {
  ids: (game) => {
    const prefix = `me${game.slice(2)}`;
    return {
      game: prefix,
      ref : (type, id) => `${prefix}.${type}.${id}`,
      id  : (ref) => (ref.startsWith(`${prefix}.`) ? Number(ref.split('.')[2]) : undefined),
    };
  },
  canonical: (ref) => ref,
};

// The fixture export's 9001 is `(plot.bools[2] == Bool false)`, 9002 `(plot.ints[3] > i0)`,
// and LE2's 9010 returns TRUE.
const CONTENT = contentFrom(`
  conditions:
    me3.test.matches:
      ref: me3.cond.9001
      code: 'me3.bool.2 == false'
    me3.test.differs:
      ref: me3.cond.9002
      code: 'me3.int.3 > 1'
    me3.test.unlifted:
      code: 'me3.bool.5 == true'
    me2.test.always:
      ref: me2.cond.9010
      code: 'true'
`);
const FIXTURE = path.join(ROOT, 'tests', 'fixtures', 'gamedata');
const LE3 = loadGameData(FIXTURE, 'le3');
const LE2 = loadGameData(FIXTURE, 'le2');

function changeFile(yaml: string, name = 'test-change'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'changes-test-'));
  const file = path.join(dir, `${name}.yaml`);
  fs.writeFileSync(file, dedent(yaml), 'utf8');
  return file;
}

describe('loading change sets', () => {
  test('the game comes from the refs', () => {
    const c = loadChangeSet(changeFile('conditions:\n  me3.test.matches: {}\n'), CONTENT);
    assert.equal(c.game, 'le3');
    assert.equal(c.name, 'test-change');
    assert.deepEqual(c.conditions, [{ name: 'me3.test.matches', code: null }]);
  });

  const refused: [string, string, RegExp][] = [
    ['an unknown condition', 'conditions:\n  me3.test.nope: {}\n', /unknown condition/],
    ['an unlifted condition', 'conditions:\n  me3.test.unlifted: {}\n', /isn't lifted/],
    [
      'two games',
      'conditions:\n  me3.test.matches: {}\n  me2.test.always: {}\n',
      /more than one game/,
    ],
    ['an unknown key', 'conditions:\n  me3.test.matches: {}\nextra: 1\n', /unknown key extra/],
    [
      'an unknown condition key',
      'conditions:\n  me3.test.matches:\n    cod: x\n',
      /unknown key cod/,
    ],
    ['no conditions', 'conditions: {}\n', /no conditions/],
    ['a non-boolean force', 'conditions:\n  me3.test.matches: {}\nforce: yes please\n', /force/],
  ];
  for (const [what, yaml, message] of refused) {
    test(`refuses ${what}`, () => {
      assert.throws(() => loadChangeSet(changeFile(yaml), CONTENT), message);
    });
  }
});

describe('compiling change sets', () => {
  const compile = (yaml: string, data: GameData | null = LE3) =>
    compileChangeSet(loadChangeSet(changeFile(yaml), CONTENT), CONTENT, PLOT, data);

  test("an unchanged condition is the game's own text", () => {
    const [c] = compile('conditions:\n  me3.test.matches: {}\n');
    assert.deepEqual(c, {
      name   : 'me3.test.matches',
      id     : 9001,
      changed: false,
      text   : '(plot.bools[2] == Bool false)',
    });
  });

  test('new code is compiled from the content language', () => {
    const [c] = compile(`
      conditions:
        me3.test.matches:
          code: '!(me3.bool.2 || me3.int.4 >= 2)'
    `);
    assert.equal(c!.changed, true);
    assert.equal(c!.text, '((plot.bools[2] == Bool false) && (plot.ints[4] < i2))');
  });

  test("new code is refused where the content's code differs from the game's", () => {
    const yaml = "conditions:\n  me3.test.differs:\n    code: 'me3.int.3 > 2'\n";
    assert.throws(() => compile(yaml), /differs from the game's/);
    const [c] = compile(yaml + 'force: true\n');
    assert.equal(c!.text, '(plot.ints[3] > i2)');
  });

  test('an unchanged condition needs an export', () => {
    assert.throws(() => compile('conditions:\n  me3.test.matches: {}\n', null), /export le3 first/);
  });

  test('bad new code is a compile error', () => {
    assert.throws(
      () => compile("conditions:\n  me3.test.matches:\n    code: 'me3.bool.2 &&'\n"),
      CompileError,
    );
  });

  test('LE2 mods get a .pmu; LE3 mods only the tool input', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mod-test-'));
    const le2 = loadChangeSet(
      changeFile('conditions:\n  me2.test.always: {}\n', 'le2-mod'),
      CONTENT,
    );
    const written = writeModSources(le2, compileChangeSet(le2, CONTENT, PLOT, LE2), dir);
    assert.deepEqual(written.sort(), ['PlotManagerUpdate.pmu', 'README.txt', 'compile-input.json']);
    assert.equal(
      fs.readFileSync(path.join(dir, 'PlotManagerUpdate.pmu'), 'utf8'),
      'public function bool F9010(BioWorldInfo bioWorld, int Argument)\n{\n    return TRUE;\n}\n',
    );
    assert.match(fs.readFileSync(path.join(dir, 'README.txt'), 'utf8'), /DLC_MOD_le2mod/);

    const dir3 = fs.mkdtempSync(path.join(os.tmpdir(), 'mod-test-'));
    const le3 = loadChangeSet(changeFile('conditions:\n  me3.test.matches: {}\n'), CONTENT);
    const written3 = writeModSources(le3, compileChangeSet(le3, CONTENT, PLOT, LE3), dir3);
    assert.deepEqual(written3.sort(), ['README.txt', 'compile-input.json']);
    assert.match(fs.readFileSync(path.join(dir3, 'README.txt'), 'utf8'), /--write-cnd/);
  });
});

// Step 3's proven LE1 and LE2 mods, replayed from changes/. Needs the plot databases, and the
// proof files step 3 left in build/proof (local only).
const PLOTDB = path.join(ROOT, 'build', 'plotdb');
const PROOF = path.join(ROOT, 'build', 'proof');
const replays: [string, 'le1' | 'le2'][] = [
  ['virmire-early', 'le1'],
  ['collector-ship-call-early', 'le2'],
];
const haveProof = replays.every(([, g]) =>
  fs.existsSync(path.join(PROOF, g, 'changed', 'PlotManagerUpdate.pmu')),
);

describe(
  "step 3's changes, replayed",
  { skip: haveDatabases(PLOTDB) && haveProof ? false : 'needs plot databases and build/proof' },
  () => {
    for (const [name, game] of replays) {
      test(`${name} gives step 3's ${game} .pmu`, () => {
        const content = loadContent(path.join(ROOT, 'content'));
        const changes = loadChangeSet(path.join(ROOT, 'changes', `${name}.yaml`), content);
        const plot = catalogPlotIds(loadCatalog(PLOTDB));
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-'));
        writeModSources(changes, compileChangeSet(changes, content, plot, null), dir);
        const proof = path.join(PROOF, game, 'changed', 'PlotManagerUpdate.pmu');
        assert.equal(
          fs.readFileSync(path.join(dir, 'PlotManagerUpdate.pmu'), 'utf8'),
          fs.readFileSync(proof, 'utf8'),
        );
      });
    }
  },
);

describe('emails', () => {
  const MAIL = contentFrom(`
    mod_ids:
      me3: {state: [30000, 30099], cond: [7000, 7099], trans: [7000, 7099], tlk: [500, 599]}
    game: me3
    vars:
      me3.mail.state: {ref: me3.int.30000, doc: mail state}
      me3.mail.other: {ref: me3.int.30001, doc: another}
    conditions:
      me3.mail.time: {ref: me3.cond.7000, code: 'me3.bool.2 == true'}
      me3.mail.game: {ref: me3.cond.216, code: 'me3.bool.3 == true'}
    storylets:
      - id: me3.mail.ok
        trigger: auto
        requires: 'me3.mail.time'
        effects: ['me3.mail.state = 1']
        scene:
          email:
            title: 'Fish & <chips>'
            body: |-
              One paragraph,
              wrapped.

              Two.
      - id: me3.mail.game_cond
        requires: 'me3.mail.game'
        effects: ['me3.mail.state = 1']
        scene: {email: {title: T, body: B}}
      - id: me3.mail.two_states
        requires: 'me3.mail.time'
        effects: ['me3.mail.state = 1', 'me3.mail.other = 1']
        scene: {email: {title: T, body: B}}
      - id: me3.mail.no_scene
        requires: 'me3.mail.time'
        effects: ['me3.mail.state = 1']
  `);

  test('an email brings its mod-owned condition, compiled from the content', () => {
    assert.deepEqual(MAIL.errors, []);
    const c = loadChangeSet(changeFile('emails:\n  me3.mail.ok: {title: 500, body: 501}\n'), MAIL);
    assert.equal(c.game, 'le3');
    assert.deepEqual(c.conditions, [{ name: 'me3.mail.time', code: null }]);
    assert.deepEqual(c.emails, [
      {
        storylet : 'me3.mail.ok',
        title    : 'Fish & <chips>',
        body     : 'One paragraph, wrapped.\n\nTwo.',
        titleId  : 500,
        bodyId   : 501,
        condition: 'me3.mail.time',
        sendId   : 7000,
        stateId  : 30000,
      },
    ]);
    const compiled = compileChangeSet(c, MAIL, PLOT, LE3);
    assert.deepEqual(compiled, [
      { name: 'me3.mail.time', id: 7000, changed: true, text: '(plot.bools[2] == Bool true)' },
    ]);

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mail-mod-'));
    const files = writeModSources(c, compiled, dir);
    assert.deepEqual(files, [
      'compile-input.json',
      'tlk-strings.xml',
      'bioui-maillist.xml',
      'README.txt',
    ]);
    assert.equal(
      fs.readFileSync(path.join(dir, 'tlk-strings.xml'), 'utf8'),
      '<String id="500">Fish &amp; &lt;chips&gt;</String>\n' +
        '<String id="501">One paragraph, wrapped.\n\nTwo.</String>\n',
    );
    assert.match(
      fs.readFileSync(path.join(dir, 'bioui-maillist.xml'), 'utf8'),
      /<Value type="3">\(MailTitle=500, MailBody=501, MailStatePlot=30000, SendConditional=7000, SmallImage=""\)<\/Value>/,
    );
    assert.match(
      fs.readFileSync(path.join(dir, 'README.txt'), 'utf8'),
      /Internal Name TLK ID above 501/,
    );
  });

  const refused: [string, string, RegExp][] = [
    ['an unknown storylet', 'me3.mail.nope: {title: 500, body: 501}', /unknown storylet/],
    ['a storylet without a scene', 'me3.mail.no_scene: {title: 500, body: 501}', /no email scene/],
    ['a game conditional', 'me3.mail.game_cond: {title: 500, body: 501}', /mod-owned conditional/],
    [
      'two mail states',
      'me3.mail.two_states: {title: 500, body: 501}',
      /exactly one mod-owned int/,
    ],
    ['a TLK id out of range', 'me3.mail.ok: {title: 600, body: 501}', /TLK id in 500-599/],
    ['a TLK id twice', 'me3.mail.ok: {title: 500, body: 500}', /used twice/],
    ['an unknown key', 'me3.mail.ok: {title: 500, body: 501, image: x}', /unknown key image/],
  ];
  for (const [what, yaml, msg] of refused) {
    test(`refuses ${what}`, () => {
      assert.throws(
        () => loadChangeSet(changeFile(`emails:\n  ${yaml}\n`), MAIL),
        (e: unknown) => e instanceof CompileError && msg.test(e.message),
      );
    });
  }

  test('needs a TLK range', () => {
    const noTlk = contentFrom(`
      mod_ids:
        me3: {state: [30000, 30099], cond: [7000, 7099], trans: [7000, 7099]}
    `);
    assert.throws(
      () => loadChangeSet(changeFile('emails:\n  x: {title: 1, body: 2}\n'), noTlk),
      /need a tlk range/,
    );
  });
});
