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
  contentOperations,
  loadChangeSet,
  loadChangeSetParts,
  writeModSources,
} from '../src/storylet/compile/changes.ts';
import type { PlotIds } from '../src/storylet/compile/changes.ts';
import { lineSeconds } from '../src/storylet/compile/conversations.ts';
import { graphFile, readGraphFile, specMisfit } from '../src/storylet/compile/convgraph.ts';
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

describe('conversations', () => {
  const TALK = contentFrom(`
    mod_ids:
      me3: {state: [30000, 30099], cond: [7000, 7099], trans: [7000, 7099], tlk: [500, 599]}
    game: me3
    vars:
      me3.t.played: {ref: me3.bool.30003, doc: played}
      me3.t.yes: {ref: me3.bool.30001, doc: yes}
      me3.t.no: {ref: me3.bool.30002, doc: no}
      me3.t.count: {ref: me3.int.30010, doc: a count}
      me3.t.score: {ref: me3.int.10212, doc: a game score}
      story.t_story: {type: bool, doc: a story variable}
    conditions:
      me3.t.time: {ref: me3.cond.7001, code: 'me3.bool.2 == true && me3.bool.30003 == false'}
      me3.t.game: {ref: me3.cond.216, code: 'me3.bool.3 == true'}
    storylets:
      - id: me3.t.talk
        requires: 'me3.t.time'
        effects: ['me3.t.played = true']
        choices:
          - {id: home, effects: ['me3.t.yes = true']}
          - {id: away, effects: ['me3.t.no = true']}
        scene:
          conversation:
            with: tali
            lines: [{tali: One & two.}, {shepard: Hi.}, {tali: Three.}]
            replies:
              home: {wheel: agree, paraphrase: Yes., line: Yes indeed., answer: Good.}
              away: {wheel: disagree, paraphrase: No., line: No indeed., answer: Pity.}
      - id: me3.t.int_played
        requires: 'me3.t.time'
        effects: ['me3.t.count = 1']
        choices: [{id: home, effects: ['me3.t.yes = true']}]
        scene:
          conversation:
            with: tali
            lines: [{tali: One.}]
            replies: {home: {wheel: agree, paraphrase: P, line: L, answer: A}}
      - id: me3.t.game_cond
        requires: 'me3.t.game'
        effects: ['me3.t.played = true']
        choices: [{id: home, effects: ['me3.t.yes = true']}]
        scene:
          conversation:
            with: tali
            lines: [{tali: One.}]
            replies: {home: {wheel: agree, paraphrase: P, line: L, answer: A}}
      - id: me3.t.choice_reuses
        requires: 'me3.t.time'
        effects: ['me3.t.played = true']
        choices: [{id: home, effects: ['me3.t.played = true']}]
        scene:
          conversation:
            with: tali
            lines: [{tali: One.}]
            replies: {home: {wheel: agree, paraphrase: P, line: L, answer: A}}
      - id: me3.t.email
        requires: 'me3.t.time'
        scene: {email: {title: T, body: B}}
      - id: me3.t.urge
        requires: 'me3.t.time'
        effects: ['me3.t.played = true']
        choices:
          - {id: urge, effects: ['me3.t.yes = true', 'me3.t.score += 1']}
          - {id: later, effects: ['me3.t.no = true']}
        scene:
          conversation:
            with: legion
            lines: [{legion: One.}]
            replies:
              urge: {wheel: agree, paraphrase: P1, line: L1, answer: A1}
              later: {wheel: disagree, paraphrase: P2, line: L2, answer: A2}
      - id: me3.t.urge_story
        requires: 'me3.t.time'
        effects: ['me3.t.played = true']
        choices: [{id: story, effects: ['story.t_story = true']}]
        scene:
          conversation:
            with: legion
            lines: [{legion: One.}]
            replies: {story: {wheel: agree, paraphrase: P, line: L, answer: A}}
      - id: me3.t.urge_copy
        requires: 'me3.t.time'
        effects: ['me3.t.played = true']
        choices: [{id: copy, effects: ['me3.t.count = me3.t.score']}]
        scene:
          conversation:
            with: legion
            lines: [{legion: One.}]
            replies: {copy: {wheel: agree, paraphrase: P, line: L, answer: A}}
  `);
  const HOST = `
    host:
      level: DLC/X/CookedPCConsole/BioD_X.pcc
      template: DLC/X/CookedPCConsole/BioD_X_LOC_INT.pcc
      conversation: r2_D.r2_dlg
      sequence: Tali
      after: {conditional: 847, output: 'False'}
      start_like: r2_dlg`;
  const host = dedent(HOST)
    .split('\n')
    .map((l) => `    ${l}`)
    .join('\n');
  /** A change set file for `sid`, with `extra` keys, and `edit` applied to its YAML. */
  const talk = (sid = 'me3.t.talk', extra = '', edit = (y: string): string => y): string =>
    changeFile(
      edit(
        `conversations:\n  ${sid}:\n    package: tt_D\n    res_ref: 90011\n    node_ids: 9001100\n    strings: 510\n${extra}${host}\n`,
      ),
    );

  test('compiles the structure, strings and condition of a conversation', () => {
    assert.deepEqual(TALK.errors, []);
    const c = loadChangeSet(talk(), TALK);
    assert.equal(c.game, 'le3');
    assert.deepEqual(c.conditions, [{ name: 'me3.t.time', code: null }]);
    const [conv] = c.conversations;
    assert.deepEqual(
      conv!.strings.map((s) => `${s.id} ${s.text}`),
      [
        '510 One & two.',
        '511 Hi.',
        '512 Three.',
        '513 Yes.',
        '514 Yes indeed.',
        '515 Good.',
        '516 No.',
        '517 No indeed.',
        '518 Pity.',
      ],
    );
    const sp = conv!.graph;
    assert.equal(sp.name, 'tt_dlg');
    assert.equal(sp.conditional, 7001);
    assert.equal(sp.played, 30003);
    assert.equal(sp.diagnostics, null);
    assert.equal(sp.host.stage, 'copy');
    // Spoken entries are skippable: the level editor's writer makes them non-text lines,
    // so they end by themselves. That is outside the version 1 spec.
    assert.equal(conv!.spec, null);
    assert.equal(specMisfit(sp), 'entry 9001101 is skippable');
    // Tali's lines are entries; Shepard's between them a standard reply whose paraphrase,
    // 519, has no string; the wheel is on the last opening entry, and each reply leads to
    // its answer.
    assert.deepEqual(
      sp.entries.map((e) => [
        e.id,
        e.text,
        e.skippable,
        e.replies.map((r) => [r.reply, r.paraphrase, r.category]),
      ]),
      [
        [9001101, 510, true, [[0, 519, 'REPLY_CATEGORY_DEFAULT']]],
        [
          9001102,
          512,
          true,
          [
            [1, 513, 'REPLY_CATEGORY_AGREE'],
            [2, 516, 'REPLY_CATEGORY_DISAGREE'],
          ],
        ],
        [9001103, 515, true, []],
        [9001104, 518, true, []],
      ],
    );
    assert.deepEqual(
      sp.replies.map((r) => [r.id, r.text, r.type, r.entries, r.sets]),
      [
        [9001201, 511, 'REPLY_STANDARD', [1], null],
        [9001202, 514, 'REPLY_STANDARD', [2], 30001],
        [9001203, 517, 'REPLY_STANDARD', [3], 30002],
      ],
    );
    assert.equal(sp.replies[0]!.seconds, 2.5);
    assert.equal(conv!.silent, 519);
    assert.equal(lineSeconds('x'.repeat(150)), 11);

    const compiled = compileChangeSet(c, TALK, PLOT, LE3);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'talk-mod-'));
    assert.deepEqual(writeModSources(c, compiled, dir), [
      'compile-input.json',
      'tlk-strings.xml',
      'conversation-graph.json',
      'README.txt',
    ]);
    assert.match(
      fs.readFileSync(path.join(dir, 'tlk-strings.xml'), 'utf8'),
      /<String id="510">One &amp; two\.<\/String>/,
    );
    // The graph file reads back to the change set's graph, grouped by its level.
    assert.deepEqual(
      readGraphFile(JSON.parse(fs.readFileSync(path.join(dir, 'conversation-graph.json'), 'utf8'))),
      graphFile([conv!.graph]),
    );
    assert.match(
      fs.readFileSync(path.join(dir, 'README.txt'), 'utf8'),
      /519: the text of silent entries and of lines that show no wheel[^]*Internal Name TLK ID above 519/,
    );
  });

  test('takes diagnostic bools that nothing else uses', () => {
    const ok = loadChangeSet(
      talk('me3.t.talk', '    diagnostics: {out: 30004, failed: 30005, preload_done: 30006}\n'),
      TALK,
    );
    assert.deepEqual(ok.conversations[0]!.graph.diagnostics, {
      out        : 30004,
      failed     : 30005,
      preloadDone: 30006,
    });
    assert.throws(
      () =>
        loadChangeSet(
          talk('me3.t.talk', '    diagnostics: {out: 30001, failed: 30005, preload_done: 30006}\n'),
          TALK,
        ),
      /diagnostic bool 30001 must be mod-owned and otherwise unused/,
    );
  });

  test('gives every line without a bool its own, with nodes', () => {
    const d = '    diagnostics: {out: 30004, failed: 30005, preload_done: 30006, nodes: 30020}\n';
    const sp = loadChangeSet(talk('me3.t.talk', d), TALK).conversations[0]!.graph;
    // The four entries, then Shepard's opening line; the wheel replies keep theirs.
    assert.deepEqual(
      sp.entries.map((e) => e.sets),
      [30020, 30021, 30022, 30023],
    );
    assert.deepEqual(
      sp.replies.map((r) => r.sets),
      [30024, 30001, 30002],
    );
    assert.throws(
      () => loadChangeSet(talk('me3.t.talk', d.replace('30020', '30001')), TALK),
      /diagnostic bool 30001 must be mod-owned and otherwise unused/,
    );
  });

  test("a choice given a transition compiles its effects into one, run by its reply's node", () => {
    const c = loadChangeSet(talk('me3.t.urge', '    transitions: {urge: 7000}\n'), TALK);
    const [conv] = c.conversations;
    assert.deepEqual(conv!.transitions, [
      {
        id      : 7000,
        choice  : 'urge',
        elements: [
          { type: 'bool', id: 30001, value: true, useParam: false },
          { type: 'int', id: 10212, value: 1, useParam: false, increment: true },
        ],
      },
    ]);
    // The reply that runs the transition sets no bool through Kismet.
    assert.deepEqual(
      conv!.graph.replies.map((r) => [r.sets, r.transition]),
      [
        [null, 7000],
        [30002, null],
      ],
    );
    // With nodes: the three entries, then the reply that runs the transition.
    const d = '    diagnostics: {out: 30004, failed: 30005, preload_done: 30006, nodes: 30020}\n';
    const diag = loadChangeSet(talk('me3.t.urge', '    transitions: {urge: 7000}\n' + d), TALK);
    assert.deepEqual(
      diag.conversations[0]!.graph.replies.map((r) => r.sets),
      [30023, 30002],
    );

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'urge-mod-'));
    const files = writeModSources(c, compileChangeSet(c, TALK, PLOT, LE3), dir);
    assert.ok(files.includes('new-transitions-input.json'));
    assert.deepEqual(
      JSON.parse(fs.readFileSync(path.join(dir, 'new-transitions-input.json'), 'utf8')),
      [{ id: 7000, elements: conv!.transitions[0]!.elements }],
    );
    assert.match(
      fs.readFileSync(path.join(dir, 'README.txt'), 'utf8'),
      /choice urge's reply runs the new transition 7000[^]*Add PlotManager data[^]*write-transitions le3/,
    );
  });

  const refusedTransitions: [string, string, string, RegExp][] = [
    ['an id outside the trans range', 'me3.t.urge', '{urge: 9000}', /mod_ids trans range/],
    ['an unknown choice', 'me3.t.urge', '{nope: 7000}', /no choice nope/],
    ['an id given twice', 'me3.t.urge', '{urge: 7000, later: 7000}', /7000 is given twice/],
    [
      'a story variable',
      'me3.t.urge_story',
      '{story: 7000}',
      /story.t_story = true: a transition can only write me3 plot variables/,
    ],
    [
      'a value read from a variable',
      'me3.t.urge_copy',
      '{copy: 7000}',
      /the value must be a constant or argument/,
    ],
  ];
  for (const [what, sid, transitions, msg] of refusedTransitions) {
    test(`refuses a transition with ${what}`, () => {
      assert.throws(
        () => loadChangeSet(talk(sid, `    transitions: ${transitions}\n`), TALK),
        (e: unknown) => e instanceof CompileError && msg.test(e.message),
      );
    });
  }

  test('a choice with no transition must still set one mod bool', () => {
    assert.throws(
      () => loadChangeSet(talk('me3.t.urge'), TALK),
      /choice urge must set exactly one mod-owned bool to true, or be given a transition/,
    );
  });

  test('splices the start in before the host start with before_start', () => {
    const before = (y: string): string =>
      y.replace("after: {conditional: 847, output: 'False'}", 'before_start: true');
    const sp = loadChangeSet(talk('me3.t.talk', '', before), TALK).conversations[0]!.graph.host;
    assert.equal(sp.beforeStart, true);
    assert.equal(sp.after, null);
    assert.equal(sp.afterOutput, null);
    assert.equal(loadChangeSet(talk(), TALK).conversations[0]!.graph.host.beforeStart, false);
    assert.throws(
      () =>
        loadChangeSet(
          talk('me3.t.talk', '', (y) =>
            y.replace('start_like:', 'before_start: true\n      start_like:'),
          ),
          TALK,
        ),
      /either after or before_start/,
    );
  });

  const refused: [string, () => string, RegExp][] = [
    ['an unknown storylet', () => talk('me3.t.nope'), /unknown storylet/],
    ['an email', () => talk('me3.t.email'), /no conversation scene/],
    ['a game conditional', () => talk('me3.t.game_cond'), /mod-owned conditional/],
    [
      'a played int',
      () => talk('me3.t.int_played'),
      /exactly one mod-owned bool to true, its played bool/,
    ],
    [
      'a choice reusing the played bool',
      () => talk('me3.t.choice_reuses'),
      /choice home sets bool 30003/,
    ],
    [
      // 591-599 hold the nine strings; the paraphrase with none would be 600.
      'strings past the range',
      () => talk('me3.t.talk', '', (y) => y.replace('strings: 510', 'strings: 591')),
      /10 string ids from 591 don't fit 500-599: 9 left/,
    ],
    [
      'no strings: and no allocation to take them from',
      () => talk('me3.t.talk', '', (y) => y.replace('    strings: 510\n', '')),
      /needs strings: the ledger gives test-change no me3 tlk ids/,
    ],
    [
      'a package not ending in _D',
      () => talk('me3.t.talk', '', (y) => y.replace('tt_D', 'tt')),
      /ending in _D/,
    ],
    ['an unknown key', () => talk('me3.t.talk', '    voice: true\n'), /unknown key voice/],
    [
      'an unknown stage',
      () =>
        talk('me3.t.talk', '', (y) =>
          y.replace('start_like: r2_dlg', 'start_like: r2_dlg\n      stage: walk'),
        ),
      /host stage must be copy or owner/,
    ],
  ];
  for (const [what, file, msg] of refused) {
    test(`refuses ${what}`, () => {
      assert.throws(
        () => loadChangeSet(file(), TALK),
        (e: unknown) => e instanceof CompileError && msg.test(e.message),
      );
    });
  }
});

describe('change sets for several games, and overlays with only content', () => {
  test('a change set splits into one part per game, in game order', () => {
    const parts = loadChangeSetParts(
      changeFile('conditions:\n  me3.test.matches: {}\n  me2.test.always: {}\n'),
      CONTENT,
    );
    assert.deepEqual(
      parts.map((p) => [p.game, p.conditions.map((c) => c.name)]),
      [
        ['le2', ['me2.test.always']],
        ['le3', ['me3.test.matches']],
      ],
    );
  });

  test('an overlay with only content: has nothing to compile, and lists why', () => {
    const file = changeFile(`
      content:
        conditions:
          me3.test.new: {code: 'me3.bool.7 == true'}
        storylets:
          - {id: me3.test.scene, game: me3}
    `);
    assert.deepEqual(loadChangeSetParts(file, CONTENT), []);
    assert.throws(() => loadChangeSet(file, CONTENT), /only a content: block/);
    const ops = contentOperations(file, []);
    assert.deepEqual(
      ops.map((o) => [o.what, o.reach]),
      [
        ['new storylet me3.test.scene', 'simulated'],
        ['new condition me3.test.new', 'simulated'],
      ],
    );
    assert.match(ops[0]!.why, /no compile path/);
  });
});
