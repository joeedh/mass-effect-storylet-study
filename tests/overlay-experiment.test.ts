// The experiment's baseline for an overlay, and the warm-up counts for options only the
// changed side has.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { newOptions, overlayBaseline, withNewOptions } from '../src/storylet/experiment.ts';
import { loadContent } from '../src/storylet/loader.ts';
import { baseHashes, loadContentWithOverlay } from '../src/storylet/overlay.ts';
import { dedent } from './helpers.ts';

const BASE = `
  game: me2
  vars:
    story.ready: {type: bool, doc: test}
    story.score: {type: int, doc: test}
  storylets:
    - id: me2.a
      trigger: auto
      effects: ['story.ready = true']
    - id: me2.b
      requires: 'story.ready'
      choices:
        - {id: one, effects: ['story.score += 1']}
`;

function contents(overlay: (hash: (id: string) => string) => string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'overlay-exp-'));
  const root = path.join(dir, 'content');
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'base.yaml'), dedent(BASE), 'utf8');
  const hashes = baseHashes(root);
  const file = path.join(dir, 'mod.yaml');
  fs.writeFileSync(file, dedent(overlay((id) => hashes.get(id)!)), 'utf8');
  return { base: loadContent(root), merged: loadContentWithOverlay(root, file) };
}

void describe('overlay experiments', () => {
  void it("runs new storylets on the base side with only their writes to the overlay's own variables", () => {
    const { base, merged } = contents(
      (h) => `
        content:
          vars:
            story.mod.whispered: {type: bool, doc: test}
          storylets:
            - id: me2.mod.whisper
              requires: 'story.ready'
              effects: ['story.mod.whispered = true', 'story.score += 5']
          edit:
            me2.a: {base: ${h('me2.a')}, effects: ['story.ready = true', 'story.score = 9']}
      `,
    );
    assert.deepEqual(merged.errors, []);
    const b = overlayBaseline(base, merged);
    assert.deepEqual(b.added, ['me2.mod.whisper']);
    assert.deepEqual(b.dropped, ['me2.mod.whisper: story.score += 5']);
    assert.deepEqual(
      b.content.storylets.get('me2.mod.whisper')!.effects.map((e) => e.src),
      ['story.mod.whispered = true'],
    );
    // The edited storylet is as the base has it.
    assert.equal(b.content.storylets.get('me2.a')!.effects.length, 1);
    assert.ok(b.content.vars.has('story.mod.whispered'));
  });

  void it('finds the options only the changed side has, and counts them from its warm-up', () => {
    const { base, merged } = contents(
      (h) => `
        content:
          storylets:
            - {id: me2.mod.new, choices: [{id: x}, {id: y}]}
          edit:
            me2.b: {base: ${h('me2.b')}, add_choices: [{id: two}]}
      `,
    );
    const baseline = overlayBaseline(base, merged).content;
    const fresh = newOptions(baseline, merged);
    // The new storylet is on both sides; only the added choice is the changed side's alone.
    assert.deepEqual([...fresh], [JSON.stringify(['me2.b', 'two'])]);
    const counts = withNewOptions(
      new Map([[JSON.stringify(['me2.b', 'one']), 40]]),
      new Map([
        [JSON.stringify(['me2.b', 'one']), 25],
        [JSON.stringify(['me2.b', 'two']), 15],
      ]),
      fresh,
    );
    assert.equal(counts.get(JSON.stringify(['me2.b', 'one'])), 40);
    assert.equal(counts.get(JSON.stringify(['me2.b', 'two'])), 15);
  });
});
