// Conditions on conversation nodes: `if:` lines, `one_of:` variants, and a choice's
// `requires` on its reply (docs/plans/2026-11-25-scene-format.md, step 5).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { loadChangeSet } from '../src/storylet/compile/changes.ts';
import { graphProblems, specMisfit } from '../src/storylet/compile/convgraph.ts';
import type { ConversationGraph } from '../src/storylet/compile/convgraph.ts';
import { parse } from '../src/storylet/expr.ts';
import { sceneCheck } from '../src/storylet/scenecheck.ts';
import { validate } from '../src/storylet/validate.ts';
import { contentFrom, dedent, unskippable } from './helpers.ts';

const DECLS = `
    mod_ids:
      me3: {state: [30000, 30099], cond: [7000, 7099], trans: [7000, 7099], tlk: [500, 599]}
    vars:
      me3.t.played: {ref: me3.bool.30003, doc: played}
      me3.t.yes: {ref: me3.bool.30001, doc: yes}
      me3.t.no: {ref: me3.bool.30002, doc: no}
      me3.t.met: {ref: me3.bool.30005, doc: met}
      me3.t.count: {ref: me3.int.30006, doc: a count}
      story.t.mood: {type: bool, doc: a story variable}
    conditions:
      me3.t.time: {ref: me3.cond.7001, code: 'me3.bool.2 == true'}
      me3.t.ready: {ref: me3.cond.7002, code: 'me3.t.met && me3.bool.2'}
      me3.t.lifted: {ref: me3.cond.845, code: 'me3.bool.4'}
      me3.t.unmet: {code: '!me3.t.met'}
      me3.t.both: {code: 'me3.t.met && me3.bool.2'}`;

/** Content with one ME3 conversation storylet, choices `home` and `away`, and `scene`. */
const contentWith = (scene: string, homeRequires = ''): ReturnType<typeof contentFrom> =>
  contentFrom(`${DECLS}
    storylets:
      - id: me3.t.talk
        game: me3
        trigger: player
        requires: 'me3.t.time'
        effects: ['me3.t.played = true']
        choices:
          - {id: home, effects: ['me3.t.yes = true']${homeRequires === '' ? '' : `, requires: '${homeRequires}'`}}
          - {id: away, effects: ['me3.t.no = true']}
        scene:
          conversation:
            with: tali
${scene}
            replies:
              home: {wheel: agree, paraphrase: P1, line: L1}
              away: {wheel: disagree, paraphrase: P2, line: L2}
  `);

function change(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'conversation-checks-'));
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

const load = (scene: string, homeRequires = ''): ReturnType<typeof loadChangeSet> => {
  const content = contentWith(scene, homeRequires);
  assert.deepEqual(content.errors, []);
  assert.deepEqual(validate(content, { runs: 0 }).errors, []);
  const cs = loadChangeSet(change(), content);
  assert.deepEqual(graphProblems(cs.conversations[0]!.graph), []);
  return cs;
};
const graphOf = (scene: string, homeRequires = ''): ConversationGraph =>
  load(scene, homeRequires).conversations[0]!.graph;

const MET = { bool: 30005, value: true };
const UNMET = { bool: 30005, value: false };

void describe('a check on a node', () => {
  const content = contentFrom(DECLS);
  const check = (code: string): unknown => sceneCheck(content, 'me3', parse(code));

  void it('is one bool, in either polarity', () => {
    assert.deepEqual(check('me3.t.met'), MET);
    assert.deepEqual(check('!me3.t.met'), UNMET);
    assert.deepEqual(check('me3.t.met == false'), UNMET);
    assert.deepEqual(check('me3.t.met != false'), MET);
    assert.deepEqual(check('me3.bool.17681'), { bool: 17681, value: true });
    // A condition with no ref stands for its code.
    assert.deepEqual(check('me3.t.unmet'), UNMET);
  });

  void it("or a condition bound to a conditional, the mod's or the game's", () => {
    assert.deepEqual(check('me3.t.ready'), { conditional: 7002, condition: 'me3.t.ready' });
    assert.deepEqual(check('me3.t.lifted'), { conditional: 845, condition: 'me3.t.lifted' });
  });

  void it('and nothing else', () => {
    for (const code of [
      'me3.t.met && me3.bool.2',
      'me3.t.both',
      'me3.t.count > 0',
      'story.t.mood',
    ]) {
      assert.match(String(check(code)), /the game checks one bool or one conditional/, code);
    }
    assert.deepEqual(check('me3.bool.2'), { bool: 2, value: true });
    assert.match(String(sceneCheck(content, 'me2', parse('me3.t.ready'))), /not a me2 conditional/);
  });
});

void describe('conditional lines', () => {
  void it('skip a spoken line: the next entry follows it in the list', () => {
    const g = graphOf(`
            lines:
              - tali: One.
              - {tali: Two., if: me3.t.met}
              - tali: Three.`);
    // One, then a pass-through that tries Two, and Three if Two's check fails.
    assert.deepEqual(
      g.entries.map((e) => [e.text, e.check]),
      [
        [510, null],
        [511, MET],
        [512, null],
      ],
    );
    assert.deepEqual(
      g.replies.map((r) => [r.type, r.entries]),
      [
        ['REPLY_AUTOCONTINUE', [1, 2]],
        ['REPLY_AUTOCONTINUE', [2]],
        ['REPLY_STANDARD', []],
        ['REPLY_STANDARD', []],
      ],
    );
    assert.deepEqual(g.starts, [0]);
    assert.match(specMisfit(unskippable(g))!, /has a check|is REPLY_AUTOCONTINUE/);
  });

  void it('skip a first line through the starting list', () => {
    const g = graphOf(`
            lines:
              - {tali: One., if: '!me3.t.met'}
              - tali: Two.`);
    assert.deepEqual(g.starts, [0, 1]);
    assert.deepEqual(g.entries[0]!.check, UNMET);
    assert.match(specMisfit(g)!, /starts other than on its first entry/);
  });

  void it("skip Shepard's line: an auto-continue sibling passes on", () => {
    const g = graphOf(`
            lines:
              - tali: One.
              - {shepard: Two., if: me3.t.met}
              - tali: Three.`);
    assert.deepEqual(
      g.entries[0]!.replies.map((l) => [g.replies[l.reply]!.type, g.replies[l.reply]!.check]),
      [
        ['REPLY_STANDARD', MET],
        ['REPLY_AUTOCONTINUE', null],
      ],
    );
    assert.deepEqual(
      g.replies.slice(0, 2).map((r) => r.entries),
      [[1], [1]],
    );
  });

  void it('put the wheel on every entry the opening may end on', () => {
    const g = graphOf(`
            lines:
              - tali: One.
              - {tali: Two., if: me3.t.met}`);
    // Two, and a silent entry for when its check fails, both carry the wheel.
    const wheelOf = (i: number): number[] => g.entries[i]!.replies.map((l) => l.reply);
    assert.deepEqual(
      g.entries.map((e) => e.text),
      [510, 511, null],
    );
    assert.deepEqual(g.replies[0]!.entries, [1, 2]);
    assert.deepEqual(wheelOf(1), [1, 2]);
    assert.deepEqual(wheelOf(2), [1, 2]);
  });
});

void describe('variants', () => {
  void it('are sibling entries, the unconditional one last, with no fallback', () => {
    const g = graphOf(`
            lines:
              - tali: One.
              - one_of:
                  - {tali: Met., if: me3.t.met}
                  - {tali: Ready., if: me3.t.ready}
                  - tali: Neither.`);
    assert.deepEqual(
      g.entries.map((e) => e.check),
      [null, MET, { conditional: 7002 }, null],
    );
    assert.deepEqual(g.replies[0]!.entries, [1, 2, 3]);
    // Each variant carries the wheel; none is left to fall through.
    for (const i of [1, 2, 3]) assert.equal(g.entries[i]!.replies.length, 2);
    assert.equal(g.entries.length, 4);
  });

  void it("are sibling replies for Shepard's lines", () => {
    const g = graphOf(`
            lines:
              - tali: One.
              - one_of:
                  - {shepard: Met., if: me3.t.met}
                  - shepard: Not met.
              - tali: Three.`);
    assert.deepEqual(
      g.entries[0]!.replies.map((l) => [g.replies[l.reply]!.type, g.replies[l.reply]!.check]),
      [
        ['REPLY_STANDARD', MET],
        ['REPLY_STANDARD', null],
      ],
    );
  });

  void it('compile a mod conditional they check with the change set', () => {
    const cs = load(`
            lines:
              - one_of:
                  - {tali: Ready., if: me3.t.ready}
                  - {tali: Lifted., if: me3.t.lifted}`);
    assert.deepEqual(cs.conversations[0]!.checked, ['me3.t.ready']);
    assert.deepEqual(
      cs.conditions.map((c) => c.name),
      ['me3.t.time', 'me3.t.ready'],
    );
  });
});

void describe("a choice's requires", () => {
  void it('is its reply check', () => {
    const g = graphOf('            lines: [{tali: One.}]', '!me3.t.met');
    assert.deepEqual(
      g.entries[0]!.replies.map((l) => g.replies[l.reply]!.check),
      [UNMET, null],
    );
  });
});

void describe('check rules', () => {
  const errors = (scene: string, homeRequires = ''): string => {
    const content = contentWith(scene, homeRequires);
    return [...content.errors, ...validate(content, { runs: 0 }).errors].join('\n');
  };

  void it('refuse a check the game cannot make', () => {
    const msgs = errors(
      `
            lines:
              - {tali: One., if: story.t.mood}
              - one_of:
                  - {tali: Two., if: 'me3.t.met && me3.bool.2'}
                  - tali: Three.`,
      'me3.t.count > 0',
    );
    assert.match(msgs, /line 1's if: the game checks one bool or one conditional/);
    assert.match(msgs, /line 2 variant 1's if: the game checks/);
    assert.match(msgs, /choice home's requires, its reply's check: the game checks/);
  });

  void it('need a choice with no requires', () => {
    const content = contentFrom(`${DECLS}
    storylets:
      - id: me3.t.talk
        game: me3
        trigger: player
        requires: 'me3.t.time'
        choices: [{id: home, requires: me3.t.met}]
        scene:
          conversation:
            with: tali
            lines: [{tali: One.}]
            replies: {home: {wheel: agree, paraphrase: P, line: L}}
    `);
    assert.match(
      validate(content, { runs: 0 }).errors.join('\n'),
      /so one of its choices must have no requires/,
    );
  });

  void it('keep variants on one side, two or more, the unconditional one last', () => {
    const msgs = errors(`
            lines:
              - one_of: [{tali: A.}, {shepard: B., if: me3.t.met}]
              - one_of: [{tali: A., if: me3.t.met}]
              - one_of: [{tali: A.}, {tali: B., if: me3.t.met}, {tali: C.}]`);
    assert.match(msgs, /line 1: one_of: variants are all Shepard's, or all spoken by others/);
    assert.match(msgs, /line 1: variant 2 follows one with no if:/);
    assert.match(msgs, /line 2: one_of: is a list of two or more lines/);
    assert.match(msgs, /line 3: variant 2 follows one with no if:/);
  });

  void it("take if: on an investigate reply, not on a choice's", () => {
    const content = contentFrom(`${DECLS}
    storylets:
      - id: me3.t.talk
        game: me3
        trigger: player
        requires: 'me3.t.time'
        effects: ['me3.t.played = true']
        choices: [{id: home, effects: ['me3.t.yes = true']}]
        scene:
          conversation:
            with: tali
            lines: [{tali: One.}]
            replies:
              home: {wheel: agree, paraphrase: P, line: L, if: me3.t.met}
              ask: {investigate: true, back: true, paraphrase: Q, line: M, if: '!me3.t.met'}
    `);
    assert.match(
      content.errors.join('\n'),
      /reply home: a choice's reply is checked by the choice's requires, so it takes no if:/,
    );
    const scene = content.storylets.get('me3.t.talk')!.scene!;
    assert.ok('conversation' in scene);
    assert.notEqual(scene.conversation.replies[1]!.if, null);
  });
});
