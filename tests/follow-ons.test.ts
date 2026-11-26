// Follow-ons: `continues: <storylet>/<choice>` fires straight after that choice, and a
// conversation's follow-on is stitched in after its parent reply's lines
// (docs/plans/2026-11-25-scene-format.md, step 6).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { loadChangeSet } from '../src/storylet/compile/changes.ts';
import { graphProblems } from '../src/storylet/compile/convgraph.ts';
import { Engine } from '../src/storylet/engine.ts';
import type { Option } from '../src/storylet/engine.ts';
import { PyRandom } from '../src/storylet/pyrandom.ts';
import { validate } from '../src/storylet/validate.ts';
import { contentFrom, dedent } from './helpers.ts';

const STORY = `
    game: me3
    vars:
      story.t.a: {type: bool, doc: a}
    storylets:
      - id: me3.t.parent
        choices: [{id: go, effects: ['story.t.a = true']}, {id: stay}]
      - id: me3.t.urgent
        trigger: auto
        priority: 100
        requires: story.t.a
      - id: me3.t.next
        continues: me3.t.parent/go
        choices: [{id: one, requires: story.t.a}, {id: two}]
`;

/** A policy that takes `choice` whenever it is offered, and the first option otherwise. */
const taking =
  (choice: string) =>
  (_s: unknown, opts: readonly Option[]): Option =>
    opts.find(([, c]) => c === choice) ?? opts[0]!;

void describe('the engine', () => {
  const content = contentFrom(STORY);
  const engine = new Engine(content);

  void it('fires a follow-on straight after its choice, ahead of every priority', () => {
    assert.deepEqual(content.errors, []);
    assert.deepEqual(validate(content, { runs: 0 }).errors, []);
    const t = engine.run(engine.initial(), new PyRandom(1), 10, taking('go'));
    assert.deepEqual(
      t.steps.map((s) => `${s.storylet}/${s.choice ?? ''}`),
      ['me3.t.parent/go', 'me3.t.next/one', 'me3.t.urgent/'],
    );
  });

  void it("offers the follow-on's choices on the state after the parent's choice", () => {
    const after = engine.fire(engine.initial(), content.storylets.get('me3.t.parent')!, 'go');
    assert.deepEqual(
      engine.stepOptions(after).map(([s, c]) => `${s.id}/${c}`),
      ['me3.t.next/one', 'me3.t.next/two'],
    );
  });

  void it('never fires it after the other choice', () => {
    const t = engine.run(engine.initial(), new PyRandom(1), 10, taking('stay'));
    assert.deepEqual(
      t.steps.map((s) => s.storylet),
      ['me3.t.parent'],
    );
    const ex = engine.explore();
    assert.ok(ex.chosen.has(['me3.t.next', 'two']));
    for (const s of ex.terminals.values()) {
      assert.equal(s.fired.has('me3.t.next'), s.chosen.has(['me3.t.parent', 'go']));
    }
  });
});

void describe('follow-on rules', () => {
  const errors = (storylets: string): string => {
    const content = contentFrom(`
    game: me3
    vars:
      story.t.a: {type: bool, doc: a}
    storylets:
      - id: me3.t.parent
        choices: [{id: go}, {id: stay}]
      - id: me3.t.again
        repeatable: true
        choices: [{id: go}]
${storylets}`);
    return [...content.errors, ...validate(content, { runs: 0 }).errors].join('\n');
  };

  void it('continue a choice that exists, one follow-on each', () => {
    const msgs = errors(`
      - {id: me3.t.a1, continues: me3.t.nobody/go}
      - {id: me3.t.a2, continues: me3.t.parent/nothing}
      - {id: me3.t.a3, continues: me3.t.parent/go}
      - {id: me3.t.a4, continues: me3.t.parent/go}
      - {id: me3.t.a5, continues: 'me3.t.parent go'}`);
    assert.match(msgs, /a1: continues me3.t.nobody, which isn't a storylet/);
    assert.match(
      msgs,
      /a2: continues me3.t.parent\/nothing, but me3.t.parent has no choice nothing/,
    );
    assert.match(msgs, /a4: me3.t.a3 already continues me3.t.parent\/go/);
    assert.match(msgs, /a5: continues must be <storylet>\/<choice>/);
  });

  void it('have nothing that could hold them back', () => {
    const msgs = errors(`
      - {id: me3.t.b1, continues: me3.t.parent/go, requires: story.t.a, trigger: player, priority: 3}
      - {id: me3.t.b2, continues: me3.t.parent/stay, choices: [{id: x, requires: story.t.a}]}
      - {id: me3.t.b3, continues: me3.t.again/go}
      - {id: me3.t.b4, game: me2, continues: me3.t.b2/x}`);
    for (const k of ['requires', 'trigger', 'priority']) {
      assert.match(
        msgs,
        new RegExp(
          `b1: a follow-on fires straight after the choice it continues, so it has no ${k}`,
        ),
      );
    }
    assert.match(
      msgs,
      /b2: a follow-on fires straight after its parent's choice, so one of its choices must have no requires/,
    );
    assert.match(msgs, /b3: a follow-on and its parent fire once, so neither may repeat/);
    assert.match(msgs, /b4: a follow-on is in its parent's game/);
  });

  void it('form no cycle', () => {
    const msgs = errors(`
      - {id: me3.t.c1, continues: me3.t.c2/x, choices: [{id: y}]}
      - {id: me3.t.c2, continues: me3.t.c1/y, choices: [{id: x}]}`);
    assert.match(msgs, /c1: its chain of continues: comes back to me3.t.c1/);
  });
});

/** Content with a conversation storylet and a follow-on of its `home` choice. */
const conversations = (followOn: string): ReturnType<typeof contentFrom> =>
  contentFrom(`
    mod_ids:
      me3: {state: [30000, 30099], cond: [7000, 7099], trans: [7000, 7099], tlk: [500, 599]}
    vars:
      me3.t.played: {ref: me3.bool.30003, doc: played}
      me3.t.yes: {ref: me3.bool.30001, doc: yes}
      me3.t.no: {ref: me3.bool.30002, doc: no}
      me3.t.stay: {ref: me3.bool.30007, doc: stay}
      me3.t.leave: {ref: me3.bool.30008, doc: leave}
    conditions:
      me3.t.time: {ref: me3.cond.7001, code: 'me3.bool.2 == true'}
    storylets:
      - id: me3.t.talk
        game: me3
        trigger: player
        requires: 'me3.t.time'
        effects: ['me3.t.played = true']
        choices:
          - {id: home, effects: ['me3.t.yes = true']}
          - {id: away, effects: ['me3.t.no = true']}
        scene:
          conversation:
            with: tali
            lines: [{tali: Hello.}]
            replies:
              home: {wheel: agree, paraphrase: P1, line: L1, answer: A1}
              away: {wheel: disagree, paraphrase: P2, line: L2}
${followOn}
  `);

const MORE = `
      - id: me3.t.more
        game: me3
        continues: me3.t.talk/home
        choices:
          - {id: stay, effects: ['me3.t.stay = true']}
          - {id: leave, effects: ['me3.t.leave = true']}
        scene:
          conversation:
            with: tali
            lines: [{tali: And then?}]
            replies:
              stay: {wheel: agree, paraphrase: P3, line: L3, answer: A3}
              leave: {wheel: disagree, paraphrase: P4, line: L4}`;

function change(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'follow-ons-'));
  const file = path.join(dir, 'test-change.yaml');
  fs.writeFileSync(
    file,
    dedent(`
      conversations:
        me3.t.talk:
          package: tt_D
          res_ref: 90011
          node_ids: 9001100
          strings: 510
          host:
            level: DLC/X/CookedPCConsole/BioD_X.pcc
            template: DLC/X/CookedPCConsole/BioD_X_LOC_INT.pcc
            conversation: r2_D.r2_dlg
            sequence: Tali
            after: {conditional: 847, output: 'False'}
            start_like: r2_dlg
    `),
    'utf8',
  );
  return file;
}

void describe("a conversation's follow-on", () => {
  void it("is stitched in after its parent reply's lines, with its own wheel", () => {
    const content = conversations(MORE);
    assert.deepEqual(content.errors, []);
    assert.deepEqual(validate(content, { runs: 0 }).errors, []);
    const c = loadChangeSet(change(), content).conversations[0]!;
    const g = c.graph;
    assert.deepEqual(graphProblems(g), []);
    assert.deepEqual(c.followOns, ['me3.t.more']);
    // Strings: Hello (510); home's P1, L1, A1 (511-513), then the follow-on's line and
    // replies (514; 515-517 and 518, 519); away's P2, L2 (520, 521); then the paraphrase
    // with no string (522).
    assert.deepEqual(
      g.entries.map((e) => [e.text, e.replies.map((l) => [l.reply, l.paraphrase])]),
      [
        [
          510,
          [
            [0, 511],
            [4, 520],
          ],
        ],
        [513, [[1, 522]]],
        // The follow-on's line carries its wheel.
        [
          514,
          [
            [2, 515],
            [3, 518],
          ],
        ],
        [517, []],
      ],
    );
    assert.deepEqual(
      g.replies.map((r) => [r.type, r.text, r.entries, r.sets]),
      [
        ['REPLY_STANDARD', 512, [1], 30001],
        // A pass-through from home's answer to the follow-on's first line.
        ['REPLY_AUTOCONTINUE', null, [2], null],
        ['REPLY_STANDARD', 516, [3], 30007],
        ['REPLY_STANDARD', 519, [], 30008],
        ['REPLY_STANDARD', 521, [], 30002],
      ],
    );
  });

  void it('has its parent conversation, owner and speakers, and no effects of its own', () => {
    const msgs = (followOn: string): string => {
      const content = conversations(followOn);
      return [...content.errors, ...validate(content, { runs: 0 }).errors].join('\n');
    };
    assert.match(
      msgs(MORE.replace(/        scene:[\s\S]*$/, '')),
      /a follow-on has a conversation exactly when the storylet it continues does/,
    );
    assert.match(
      msgs(MORE.replace('with: tali', 'with: garrus')),
      /has its parent's with: and speakers:/,
    );
    assert.match(
      msgs(
        MORE.replace(
          'continues: me3.t.talk/home',
          "continues: me3.t.talk/home\n        effects: ['me3.t.stay = true']",
        ),
      ),
      /has no start to write effects of its own; give them to me3.t.talk's choice/,
    );
  });

  void it('compiles only with the conversation it continues', () => {
    const content = conversations(MORE);
    const file = change();
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('me3.t.talk:', 'me3.t.more:'));
    assert.throws(
      () => loadChangeSet(file, content),
      /a follow-on compiles as part of the conversation it continues, me3.t.talk/,
    );
  });
});
