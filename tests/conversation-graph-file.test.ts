// conversation-graph.json: several conversations per change set, grouped by host level, with
// their strings and silent id (docs/plans/2026-11-25-scene-format.md, step 8).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { loadChangeSet, sharedStarts, writeModSources } from '../src/storylet/compile/changes.ts';
import { graphProblems, readGraphFile } from '../src/storylet/compile/convgraph.ts';
import type { ConversationGraph } from '../src/storylet/compile/convgraph.ts';
import { contentFrom, dedent } from './helpers.ts';

const storylet = (id: string, cond: string, played: number, yes: number): string => `
      - id: ${id}
        game: me3
        trigger: player
        requires: '${cond}'
        effects: ['me3.t.played${played} = true']
        choices: [{id: home, effects: ['me3.t.yes${yes} = true']}]
        scene:
          conversation:
            with: tali
            lines: [{tali: Hello.}, {shepard: Hi.}, {tali: Well?}]
            replies: {home: {wheel: agree, paraphrase: P, line: L, answer: A}}`;

const CONTENT = contentFrom(`
    mod_ids:
      me3: {state: [30000, 30099], cond: [7000, 7099], trans: [7000, 7099], tlk: [500, 599]}
    vars:
      me3.t.played1: {ref: me3.bool.30003, doc: played}
      me3.t.played2: {ref: me3.bool.30004, doc: played}
      me3.t.yes1: {ref: me3.bool.30001, doc: yes}
      me3.t.yes2: {ref: me3.bool.30002, doc: yes}
      me3.t.met: {ref: me3.bool.30005, doc: met}
    conditions:
      me3.t.time1: {ref: me3.cond.7001, code: 'me3.bool.2 == true'}
      me3.t.time2: {ref: me3.cond.7002, code: 'me3.bool.3 == true'}
    storylets:
${storylet('me3.t.one', 'me3.t.time1', 1, 1)}
${storylet('me3.t.two', 'me3.t.time2', 2, 2)}
  `);

const HOST = `
          host:
            level: DLC/X/CookedPCConsole/BioD_X.pcc
            template: DLC/X/CookedPCConsole/BioD_X_LOC_INT.pcc
            conversation: r2_D.r2_dlg
            sequence: Tali
            after: {conditional: 847, output: 'False'}
            start_like: r2_dlg`;

function change(body: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'graph-file-'));
  const file = path.join(dir, 'test-change.yaml');
  fs.writeFileSync(file, dedent(`\n      conversations:\n${body}`), 'utf8');
  return file;
}

const TWO = `
        me3.t.one:
          package: one_D
          res_ref: 90011
          node_ids: 9001100
          strings: 510${HOST}
        me3.t.two:
          package: two_D
          res_ref: 90012${HOST}`;

void describe('several conversations in a change set', () => {
  void it('take their ids after the one before, unless given', () => {
    const [a, b] = loadChangeSet(change(TWO), CONTENT).conversations;
    // One's text is 510-515, and Shepard's opening line shows no wheel, so its silent id is
    // 516; two's strings run on from 517.
    assert.deepEqual(
      a!.strings.map((x) => x.id),
      [510, 511, 512, 513, 514, 515],
    );
    assert.equal(a!.silent, 516);
    assert.equal(b!.strings[0]!.id, 517);
    assert.equal(b!.silent, 523);
    // One keeps the version 1 layout (entries from +1, replies from +101). Two starts after
    // one's highest node id, 9001202, in the same layout from there.
    const ids = (g: ConversationGraph): number[] => [...g.entries, ...g.replies].map((n) => n.id);
    assert.deepEqual(ids(a!.graph), [9001101, 9001102, 9001103, 9001201, 9001202]);
    assert.deepEqual(ids(b!.graph), [9001204, 9001205, 9001206, 9001304, 9001305]);
    assert.deepEqual(graphProblems(a!.graph), []);
    assert.deepEqual(graphProblems(b!.graph), []);
  });

  void it('are written to one graph file, grouped by level, with no version 1 spec', () => {
    const cs = loadChangeSet(change(TWO), CONTENT);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'graph-file-out-'));
    const compiled = [
      { name: 'me3.t.time1', id: 7001, changed: false, text: 'bool 2 == true' },
      { name: 'me3.t.time2', id: 7002, changed: false, text: 'bool 3 == true' },
    ];
    const written = writeModSources(cs, compiled, dir);
    assert.ok(written.includes('conversation-graph.json'));
    assert.ok(!written.includes('conversation-spec.json'));
    const file = readGraphFile(
      JSON.parse(fs.readFileSync(path.join(dir, 'conversation-graph.json'), 'utf8')),
    );
    assert.equal(file.levels.length, 1);
    assert.deepEqual(
      file.levels[0]!.conversations.map((g) => g.package),
      ['one_D', 'two_D'],
    );
    assert.deepEqual(file.levels[0]!.conversations[1], cs.conversations[1]!.graph);
    const readme = fs.readFileSync(path.join(dir, 'README.txt'), 'utf8');
    assert.match(
      readme,
      /melevel build-conversations conversation-graph\.json .+ --game <ME3 game dir>\n\(from the graph file: a change set with several conversations has no version 1 spec\)/,
    );
    assert.match(readme, /Warning: me3\.t\.one and me3\.t\.two start at the same place/);
  });

  void it('warn when two start at the same place, naming the one that plays', () => {
    const cs = loadChangeSet(change(TWO), CONTENT);
    assert.deepEqual(sharedStarts(cs.conversations), [
      "me3.t.one and me3.t.two start at the same place (DLC/X/CookedPCConsole/BioD_X.pcc, sequence Tali, after conditional 847's False output). If more than one conditional holds, me3.t.one plays, as the earliest in conversations:; me3.t.two plays on a later visit if its conditional still holds.",
    ]);
    // A different output, or a start in front of the host's, is another place.
    const apart = TWO.replace(/(me3\.t\.two:[^]*)output: 'False'/, "$1output: 'True'");
    assert.deepEqual(sharedStarts(loadChangeSet(change(apart), CONTENT).conversations), []);
    const before = TWO.replace(
      /(me3\.t\.two:[^]*)after: \{conditional: 847, output: 'False'\}/,
      '$1before_start: true',
    );
    assert.deepEqual(sharedStarts(loadChangeSet(change(before), CONTENT).conversations), []);
  });

  void it('share no package, res ref or bool', () => {
    assert.throws(
      () => loadChangeSet(change(TWO.replace('package: two_D', 'package: one_D')), CONTENT),
      /two conversations share the package one_D/,
    );
    assert.throws(
      () => loadChangeSet(change(TWO.replace('res_ref: 90012', 'res_ref: 90011')), CONTENT),
      /two conversations share the res ref 90011/,
    );
  });
});

void describe('the graph file', () => {
  const one = (): ConversationGraph =>
    loadChangeSet(
      change(`
        me3.t.one:
          package: one_D
          res_ref: 90011
          node_ids: 9001100
          strings: 510${HOST}`),
      CONTENT,
    ).conversations[0]!.graph;

  void it('lists every string a node uses, and keeps the silent id out', () => {
    const g = one();
    assert.deepEqual(
      g.strings.map((x) => [x.id, x.text, x.female]),
      [
        [510, 'Hello.', null],
        [511, 'Hi.', null],
        [512, 'Well?', null],
        [513, 'P', null],
        [514, 'L', null],
        [515, 'A', null],
      ],
    );
    assert.equal(g.silent, 516);
  });

  void it('refuses strings that are missing, listed twice, or silent; and an unskippable silent entry', () => {
    const g = one();
    const problems = (h: ConversationGraph): string => graphProblems(h).join('\n');
    assert.match(
      problems({ ...g, strings: g.strings.slice(1) }),
      /entry 9001101: string 510 isn't in strings/,
    );
    assert.match(
      problems({ ...g, strings: [...g.strings, g.strings[0]!] }),
      /string 510 is listed twice/,
    );
    assert.match(
      problems({ ...g, strings: [...g.strings, { id: 516, text: 'x', female: null }] }),
      /silent 516 is a string, but no TLK may hold it/,
    );
    const silentEntry = { ...g.entries[0]!, text: null, sets: null, skippable: false };
    assert.match(
      problems({ ...g, entries: [silentEntry, ...g.entries.slice(1)] }),
      /entry 9001101 is silent, so it is skippable/,
    );
    assert.match(
      problems({
        ...g,
        silent : null,
        entries: [{ ...silentEntry, skippable: true }, ...g.entries.slice(1)],
      }),
      /entry 9001101 is silent, with no silent id/,
    );
  });
});

void describe('a silent entry', () => {
  void it('takes the silent id, and is skippable, even with no line that shows no wheel', () => {
    const content = contentFrom(`
    mod_ids:
      me3: {state: [30000, 30099], cond: [7000, 7099], trans: [7000, 7099], tlk: [500, 599]}
    vars:
      me3.t.played1: {ref: me3.bool.30003, doc: played}
      me3.t.yes1: {ref: me3.bool.30001, doc: yes}
      me3.t.met: {ref: me3.bool.30005, doc: met}
    conditions:
      me3.t.time1: {ref: me3.cond.7001, code: 'me3.bool.2 == true'}
    storylets:
      - id: me3.t.one
        game: me3
        trigger: player
        requires: 'me3.t.time1'
        effects: ['me3.t.played1 = true']
        choices: [{id: home, effects: ['me3.t.yes1 = true']}]
        scene:
          conversation:
            with: tali
            lines: [{tali: Hello., if: me3.t.met}]
            replies: {home: {wheel: agree, paraphrase: P, line: L}}
    `);
    const c = loadChangeSet(
      change(`
        me3.t.one:
          package: one_D
          res_ref: 90011
          node_ids: 9001100
          strings: 510${HOST}`),
      content,
    ).conversations[0]!;
    // Hello. with its check, then a silent entry for when it fails; both carry the wheel.
    assert.deepEqual(
      c.graph.entries.map((e) => [e.text, e.skippable]),
      [
        [510, false],
        [null, true],
      ],
    );
    assert.equal(c.silent, 513);
    assert.equal(c.graph.silent, 513);
    assert.deepEqual(c.graph.starts, [0, 1]);
    assert.deepEqual(graphProblems(c.graph), []);
  });
});
