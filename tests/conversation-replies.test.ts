// Conversation replies that lead on: `then:` lines, and investigate replies that come back
// to the wheel (docs/plans/2026-11-25-scene-format.md, step 4).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { loadChangeSet } from '../src/storylet/compile/changes.ts';
import { graphProblems, OWNER, specMisfit } from '../src/storylet/compile/convgraph.ts';
import type { ConversationGraph } from '../src/storylet/compile/convgraph.ts';
import { validate } from '../src/storylet/validate.ts';
import { contentFrom, dedent, unskippable } from './helpers.ts';

/** Content with one ME3 conversation storylet, choices `home` and `away`, and `scene`. */
const contentWith = (scene: string): ReturnType<typeof contentFrom> =>
  contentFrom(`
    mod_ids:
      me3: {state: [30000, 30099], cond: [7000, 7099], trans: [7000, 7099], tlk: [500, 599]}
    vars:
      me3.t.played: {ref: me3.bool.30003, doc: played}
      me3.t.yes: {ref: me3.bool.30001, doc: yes}
      me3.t.no: {ref: me3.bool.30002, doc: no}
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
${scene}
  `);

function change(extra = ''): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'conversation-replies-'));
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

const graphOf = (scene: string, extra = ''): ConversationGraph => {
  const content = contentWith(scene);
  assert.deepEqual(content.errors, []);
  const g = loadChangeSet(change(extra), content).conversations[0]!.graph;
  assert.deepEqual(graphProblems(g), []);
  return g;
};

/**
 * How many choices each way through the graph takes, from the first entry to an end. A way
 * that comes back to an entry it has passed is a loop (an investigate reply), and is cut
 * there; it must take no choice before it does.
 */
function choicesPerPath(g: ConversationGraph): number[] {
  const out: number[] = [];
  const walk = (e: number, seen: readonly number[], taken: number): void => {
    if (seen.includes(e)) {
      assert.equal(taken, 0, 'a loop back to the wheel after a choice');
      return;
    }
    const links = g.entries[e]!.replies;
    if (links.length === 0) out.push(taken);
    for (const l of links) {
      const r = g.replies[l.reply]!;
      const t = taken + (r.sets !== null && CHOICE_BOOLS.includes(r.sets) ? 1 : 0);
      if (r.entries.length === 0) out.push(t);
      for (const next of r.entries) walk(next, [...seen, e], t);
    }
  };
  walk(0, [], 0);
  return out;
}

/** The bools `home` and `away` set. */
const CHOICE_BOOLS = [30001, 30002];

const ASK = `
            with: tali
            lines: [{tali: Hello.}]
            replies:
              home: {wheel: agree, paraphrase: P1, line: L1, answer: A1}
              ask: {investigate: true, back: true, paraphrase: P2, line: L2, answer: A2}
              away: {wheel: disagree, paraphrase: P3, line: L3, answer: A3}`;

void describe('replies that lead on', () => {
  void it('plays then: lines after a choice, and ends', () => {
    const g = graphOf(`
            with: tali
            speakers: {guard: {existing: cit_guard_01}}
            lines: [{tali: Hello.}]
            replies:
              home:
                wheel: agree
                paraphrase: P
                line: L
                then: [{shepard: Then me.}, {guard: Then the guard.}, {tali: Then Tali.}]
              away: {wheel: disagree, paraphrase: P2, line: L2}`);
    // Strings: the line (510); home's paraphrase, line and three lines (511-515); away's
    // paraphrase and line (516, 517); then the paraphrase with no string (518).
    assert.deepEqual(
      g.entries.map((e) => [e.speaker, e.text, e.replies.map((l) => [l.reply, l.paraphrase])]),
      [
        [
          OWNER,
          510,
          [
            [0, 511],
            [3, 516],
          ],
        ],
        // Shepard's line after his reply goes through a silent entry.
        [OWNER, null, [[1, 518]]],
        [0, 514, [[2, 518]]],
        [OWNER, 515, []],
      ],
    );
    assert.deepEqual(
      g.replies.map((r) => [r.type, r.text, r.entries, r.sets]),
      [
        ['REPLY_STANDARD', 512, [1], 30001],
        ['REPLY_STANDARD', 513, [2], null],
        ['REPLY_AUTOCONTINUE', null, [3], null],
        // away ends on Shepard's line.
        ['REPLY_STANDARD', 517, [], 30002],
      ],
    );
    assert.deepEqual(choicesPerPath(g), [1, 1]);
  });
});

void describe('investigate replies', () => {
  void it('come back to the wheel: the answer carries its links', () => {
    const content = contentWith(ASK);
    assert.deepEqual(validate(content, { runs: 0 }).errors, []);
    const c = loadChangeSet(change(), content).conversations[0]!;
    const g = c.graph;
    assert.deepEqual(graphProblems(g), []);
    const wheel = [
      [0, 511, 'REPLY_CATEGORY_AGREE'],
      [1, 514, 'REPLY_CATEGORY_INVESTIGATE'],
      [2, 517, 'REPLY_CATEGORY_DISAGREE'],
    ];
    assert.deepEqual(
      g.entries.map((e) => [e.text, e.replies.map((l) => [l.reply, l.paraphrase, l.category])]),
      [
        [510, wheel],
        [513, []],
        [516, wheel],
        [519, []],
      ],
    );
    assert.deepEqual(
      g.replies.map((r) => [r.text, r.entries, r.sets]),
      [
        [512, [1], 30001],
        // An investigate reply is no choice, so it sets nothing.
        [515, [2], null],
        [518, [3], 30002],
      ],
    );
    assert.deepEqual(choicesPerPath(g), [1, 1, 1, 1]);
    // Owner and Shepard only, every node with text: the version 1 spec's shape, but for
    // its skippable entries, in its layout.
    assert.equal(specMisfit(unskippable(g)), null);
    assert.equal(c.silent, null);
    assert.deepEqual(
      g.entries.map((e) => e.id),
      [9001101, 9001102, 9001103, 9001104],
    );
  });

  void it('come back through a silent entry after a Shepard line, or with no lines', () => {
    const g = graphOf(`
            with: tali
            lines: [{tali: Hello.}]
            replies:
              home: {wheel: agree, paraphrase: P1, line: L1, answer: A1}
              ask:
                investigate: true
                back: true
                paraphrase: P2
                line: L2
                then: [{tali: Answer.}, {shepard: Thanks.}]
              more: {investigate: true, back: true, paraphrase: P3, line: L3}
              away: {wheel: disagree, paraphrase: P4, line: L4, answer: A4}`);
    const wheel = [
      [0, 511],
      [1, 514],
      [3, 518],
      [4, 520],
    ];
    assert.deepEqual(
      g.entries.map((e) => [e.text, e.replies.map((l) => [l.reply, l.paraphrase])]),
      [
        [510, wheel],
        [513, []],
        [516, [[2, 523]]],
        [null, wheel],
        [null, wheel],
        [522, []],
      ],
    );
    assert.deepEqual(
      g.replies.map((r) => r.entries),
      [[1], [2], [3], [4], [5]],
    );
    const paths = choicesPerPath(g);
    assert.ok(paths.length > 2 && paths.every((n) => n === 1), String(paths));
  });

  void it('get a diagnostic bool, since they play and set nothing', () => {
    const g = graphOf(
      ASK,
      '          diagnostics: {out: 30004, failed: 30005, preload_done: 30006, nodes: 30010}\n',
    );
    assert.deepEqual(
      g.entries.map((e) => e.sets),
      [30010, 30011, 30012, 30013],
    );
    assert.deepEqual(
      g.replies.map((r) => r.sets),
      [30001, 30014, 30002],
    );
  });
});

void describe('reply rules', () => {
  const errors = (replies: string): string => {
    const content = contentWith(`
            with: tali
            lines: [{tali: Hello.}]
            replies:
${replies}`);
    return [...content.errors, ...validate(content, { runs: 0 }).errors].join('\n');
  };
  const HOME = '              home: {wheel: agree, paraphrase: P, line: L}\n';
  const AWAY = '              away: {wheel: disagree, paraphrase: P, line: L}\n';

  void it('needs back: true, and no wheel:, on an investigate reply', () => {
    const msgs = errors(
      HOME +
        AWAY +
        '              a: {investigate: true, paraphrase: P, line: L}\n' +
        '              b: {investigate: true, back: true, wheel: agree, paraphrase: P, line: L}\n' +
        '              c: {investigate: false, back: true, paraphrase: P, line: L}\n',
    );
    assert.match(msgs, /reply a: an investigate reply returns to the wheel, so it says back: true/);
    assert.match(
      msgs,
      /reply b: an investigate reply goes on the investigate slot, so it has no wheel:/,
    );
    assert.match(msgs, /reply c: investigate: is true, or left out/);
    assert.doesNotMatch(msgs, /share a wheel slot/);
  });

  void it("refuses back: on a choice's reply, and answer: with then:", () => {
    const msgs = errors(
      '              home: {wheel: agree, paraphrase: P, line: L, back: true}\n' +
        '              away: {wheel: disagree, paraphrase: P, line: L, answer: A, then: [{tali: T.}]}\n',
    );
    assert.match(msgs, /reply home: only an investigate reply comes back to the wheel/);
    assert.match(
      msgs,
      /reply away: answer: is short for then: \[\{tali: \.\.\.\}\], so give one of them/,
    );
  });

  void it('reads then: as lines', () => {
    const msgs = errors(
      '              home: {wheel: agree, paraphrase: P, line: L, then: []}\n' +
        '              away: {wheel: disagree, paraphrase: P, line: L, then: [{nobody: T.}]}\n',
    );
    assert.match(msgs, /reply home: then: must be a list of lines/);
    assert.match(msgs, /reply away: then: line 1 must be \{<speaker>: \.\.\.\}/);
  });

  void it('allows five investigate replies, not six', () => {
    const ask = (n: number): string =>
      Array.from(
        { length: n },
        (_, i) => `              q${i}: {investigate: true, back: true, paraphrase: P, line: L}\n`,
      ).join('');
    assert.doesNotMatch(errors(HOME + AWAY + ask(5)), /investigate/);
    assert.match(errors(HOME + AWAY + ask(6)), /at most 5 investigate replies/);
  });

  void it("keeps investigate replies apart from the storylet's choices", () => {
    const msgs = errors(
      '              home: {investigate: true, back: true, paraphrase: P, line: L}\n' + AWAY,
    );
    assert.match(msgs, /reply home is an investigate reply, which is no choice/);
    assert.match(
      msgs,
      /the conversation's replies \(away\) must be the storylet's choices \(away, home\)/,
    );
  });
});
