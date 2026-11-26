// Male and female text in a conversation scene (docs/plans/2026-11-25-scene-format.md,
// step 7): one string id with both texts, and `compile` refusing to write it until the
// editor's TLK writer writes the female section.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { loadChangeSet, writeModSources } from '../src/storylet/compile/changes.ts';
import { lineSeconds } from '../src/storylet/compile/conversations.ts';
import { validate } from '../src/storylet/validate.ts';
import { contentFrom, dedent } from './helpers.ts';

const contentWith = (
  lines: string,
  reply = 'paraphrase: P, line: L',
): ReturnType<typeof contentFrom> =>
  contentFrom(`
    mod_ids:
      me3: {state: [30000, 30099], cond: [7000, 7099], trans: [7000, 7099], tlk: [500, 599]}
    vars:
      me3.t.played: {ref: me3.bool.30003, doc: played}
      me3.t.yes: {ref: me3.bool.30001, doc: yes}
    conditions:
      me3.t.time: {ref: me3.cond.7001, code: 'me3.bool.2 == true'}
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
            lines:
${lines}
            replies: {home: {wheel: agree, ${reply}}}
  `);

function change(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'conversation-gender-'));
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

const GENDERED = `
              - tali: {male: 'Thank you, sir.', female: 'Thank you, ma''am, for everything you did.'}
              - shepard: Any time.`;

void describe('male and female text', () => {
  void it('loads on a line, a paraphrase or a reply line', () => {
    const content = contentWith(GENDERED, 'paraphrase: {male: P he, female: P she}, line: L');
    assert.deepEqual(content.errors, []);
    assert.deepEqual(validate(content, { runs: 0 }).errors, []);
    const scene = content.storylets.get('me3.t.talk')!.scene!;
    assert.ok('conversation' in scene);
    assert.deepEqual(scene.conversation.lines[0], {
      speaker: 'owner',
      text   : { male: 'Thank you, sir.', female: "Thank you, ma'am, for everything you did." },
      to     : null,
      if     : null,
    });
    assert.deepEqual(scene.conversation.replies[0]!.paraphrase, { male: 'P he', female: 'P she' });
  });

  void it('is one string id with both texts, lasting as long as the longer', () => {
    const c = loadChangeSet(change(), contentWith(GENDERED)).conversations[0]!;
    assert.deepEqual(c.strings[0], {
      id    : 510,
      text  : 'Thank you, sir.',
      female: "Thank you, ma'am, for everything you did.",
    });
    assert.equal(c.strings[1]!.female, null);
    assert.equal(c.graph.entries[0]!.text, 510);
    assert.equal(
      c.graph.entries[0]!.seconds,
      lineSeconds("Thank you, ma'am, for everything you did."),
    );
  });

  void it("isn't written until the editor writes the TLK's female section", () => {
    const cs = loadChangeSet(change(), contentWith(GENDERED));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'conversation-gender-out-'));
    // The start's conditional, as `compileChangeSet` gives it.
    const start = { name: 'me3.t.time', id: 7001, changed: false, text: 'bool 2 == true' };
    assert.throws(
      () => writeModSources(cs, [start], dir),
      /string 510 has male and female text, which needs the TLK's female section; the editor's TLK writer will write it/,
    );
  });

  void it('needs both texts, and different ones', () => {
    const msgs = contentWith(`
              - tali: {male: Sir.}
              - tali: {male: Same., female: Same.}
              - tali: {male: Sir., female: ''}`).errors.join('\n');
    assert.match(msgs, /line 1 must be text, or \{male: \.\.\., female: \.\.\.\}/);
    assert.match(msgs, /line 2: its male and female text are the same, so give it once/);
    assert.match(msgs, /line 3: female must be non-empty text/);
  });
});
