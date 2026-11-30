// Conversation scenes with other speakers and lines in any order
// (docs/plans/2026-11-25-scene-format.md, step 3): how they lower to the game's nodes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { loadChangeSet } from '../src/storylet/compile/changes.ts';
import { graphProblems, OWNER, PLAYER, specMisfit } from '../src/storylet/compile/convgraph.ts';
import { contentFrom, dedent, unskippable } from './helpers.ts';

/** Content with one ME3 conversation storylet whose scene is `scene` (YAML, indented). */
const contentWith = (scene: string, game = 'me3'): ReturnType<typeof contentFrom> =>
  contentFrom(`
    mod_ids:
      me3: {state: [30000, 30099], cond: [7000, 7099], trans: [7000, 7099], tlk: [500, 599]}
    vars:
      me3.t.played: {ref: me3.bool.30003, doc: played}
      me3.t.yes: {ref: me3.bool.30001, doc: yes}
      me3.squad.garrus.in_party: {ref: me3.bool.17681, path: 'me3:Utility.Henchmen.In_Party.Garrus'}
    conditions:
      me3.t.time: {ref: me3.cond.7001, code: 'me3.bool.2 == true && me3.bool.17681 == true'}
    storylets:
      - id: ${game}.t.talk
        game: ${game}
        requires: 'me3.t.time'
        effects: ['me3.t.played = true']
        choices: [{id: home, effects: ['me3.t.yes = true']}]
        scene:
          conversation:
${scene}
  `);

function change(sid = 'me3.t.talk', extra = ''): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'conversation-order-'));
  const file = path.join(dir, 'test-change.yaml');
  fs.writeFileSync(
    file,
    dedent(`
      conversations:
        ${sid}:
          package: tt_D
          res_ref: 90011
          node_ids: 9001100
          strings: 510
${extra}          host:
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

const THREE = `
            with: tali
            speakers:
              garrus: {party: me3.squad.garrus.in_party}
              guard: {existing: cit_guard_01}
            lines:
              - shepard: First.
              - shepard: Second.
              - {garrus: To Tali., to: tali}
              - {tali: To the guard., to: guard}
            replies: {home: {wheel: agree, paraphrase: P, line: L, answer: A}}`;

void describe('lowering a scene in any order', () => {
  void it('adds silent entries before Shepard, and a pass-through between two speakers', () => {
    const content = contentWith(THREE);
    assert.deepEqual(content.errors, []);
    const c = loadChangeSet(change(), content).conversations[0]!;
    const g = c.graph;
    assert.deepEqual(graphProblems(g), []);
    assert.deepEqual(g.speakers, [
      { tag: 'hench_garrus', binding: 'party' },
      { tag: 'cit_guard_01', binding: 'existing' },
    ]);
    // The four lines and the reply's three strings, then the paraphrase with none.
    assert.equal(c.silent, 517);
    assert.deepEqual(
      g.entries.map((e) => [
        e.speaker,
        e.listener,
        e.text,
        e.replies.map((l) => [l.reply, l.paraphrase]),
      ]),
      [
        [OWNER, PLAYER, null, [[0, 517]]],
        [OWNER, PLAYER, null, [[1, 517]]],
        [0, OWNER, 512, [[2, 517]]],
        [OWNER, 1, 513, [[3, 514]]],
        [OWNER, PLAYER, 516, []],
      ],
    );
    assert.deepEqual(
      g.replies.map((r) => [r.type, r.text, r.entries, r.sets]),
      [
        ['REPLY_STANDARD', 510, [1], null],
        ['REPLY_STANDARD', 511, [2], null],
        ['REPLY_AUTOCONTINUE', null, [3], null],
        ['REPLY_STANDARD', 515, [4], 30001],
      ],
    );
    // Not the version 1 spec, but numbered in its layout: entries from +1, replies from +101.
    assert.match(specMisfit(g)!, /speakers other than/);
    assert.equal(c.spec, null);
    assert.deepEqual(
      [...g.entries, ...g.replies].map((n) => n.id),
      [...g.entries.map((_, i) => 9001101 + i), ...g.replies.map((_, i) => 9001201 + i)],
    );
  });

  void it('puts the wheel on a silent entry after a Shepard line', () => {
    const content = contentWith(`
            with: tali
            lines: [{tali: One.}, {shepard: Two.}]
            replies: {home: {wheel: agree, paraphrase: P, line: L, answer: A}}`);
    const g = loadChangeSet(change(), content).conversations[0]!.graph;
    assert.deepEqual(graphProblems(g), []);
    assert.deepEqual(
      g.entries.map((e) => [e.text, e.replies.map((l) => l.reply)]),
      [
        [510, [0]],
        [null, [1]],
        [514, []],
      ],
    );
    assert.deepEqual(g.replies[0]!.entries, [1]);
    assert.match(specMisfit(unskippable(g))!, /is silent/);
  });

  void it('refuses a speaker no line uses, and a tag given twice', () => {
    const unused = contentWith(THREE.replace('{tali: To the guard., to: guard}', 'tali: Hm.'));
    assert.throws(
      () => loadChangeSet(change(), unused),
      /speaker 1 \(cit_guard_01\) neither speaks nor is spoken to on any entry/,
    );
    const twice = contentWith(
      THREE.replace('{existing: cit_guard_01}', '{existing: Hench_Garrus}'),
    );
    assert.throws(
      () => loadChangeSet(change(), twice),
      /speakers 0 and 1 have the same tag, Hench_Garrus/,
    );
  });

  void it('puts diagnostics only on nodes that play', () => {
    const content = contentWith(THREE);
    const g = loadChangeSet(
      change(
        'me3.t.talk',
        '          diagnostics: {out: 30004, failed: 30005, preload_done: 30006, nodes: 30010}\n',
      ),
      content,
    ).conversations[0]!.graph;
    assert.deepEqual(graphProblems(g), []);
    assert.deepEqual(
      g.entries.map((e) => e.sets),
      [null, null, 30010, 30011, 30012],
    );
    assert.deepEqual(
      g.replies.map((r) => r.sets),
      [30013, 30014, null, 30001],
    );
  });

  void it('refuses a voice speaker until the editor adds its actor', () => {
    const content = contentWith(`
            with: tali
            speakers: {voice: voice}
            lines: [{voice: Hello.}, {tali: Who?}]
            replies: {home: {wheel: agree, paraphrase: P, line: L, answer: A}}`);
    assert.throws(
      () => loadChangeSet(change(), content),
      /speaker voice is a voice, whose actor the editor's writer will add/,
    );
  });

  void it('refuses an ME2 conversation until the ME2 route', () => {
    const content = contentWith(
      `
            with: tali
            lines: [{tali: One.}]
            replies: {home: {wheel: agree, paraphrase: P, line: L, answer: A}}`,
      'me2',
    );
    assert.throws(
      () => loadChangeSet(change('me2.t.talk'), content),
      /only LE3 conversations compile/,
    );
  });
});
