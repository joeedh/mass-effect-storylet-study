// Overlays: a change set's content: block applied on top of the base content.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { Engine } from '../src/storylet/engine.ts';
import { show } from '../src/storylet/expr.ts';
import {
  baseHashes,
  loadContentWithOverlay,
  overlayName,
  storyletHash,
} from '../src/storylet/overlay.ts';
import { validate } from '../src/storylet/validate.ts';
import { dedent } from './helpers.ts';

const BASE = `
  game: me2
  traits:
    me2.mission: {requires: 'story.ready', effects: ['story.missions += 1']}
  vars:
    story.ready: {type: bool, doc: test}
    story.missions: {type: int, doc: test}
    story.flag: {type: bool, doc: test}
  conditions:
    me2.cond.ok: {code: 'story.ready'}
  storylets:
    - id: me2.a
      title: A
      trigger: auto
      effects: ['story.ready = true']
    - id: me2.b
      traits: [me2.mission]
      requires: 'story.flag == false'
      choices:
        - {id: one, effects: ['story.flag = true']}
        - {id: two}
    - id: me2.c
      requires: 'me2.cond.ok'
      resolve: first
      outcomes:
        - {id: x, when: 'story.missions > 5'}
        - {id: y, when: 'true'}
    - foreach: [{n: 1}, {n: 2}]
      id: me2.t{n}
      notes: template {n}
`;

/** A base content directory and an overlay file beside it; returns their paths. */
function setup(overlay: string, base = BASE): { root: string; file: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'overlay-test-'));
  const root = path.join(dir, 'content');
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'base.yaml'), dedent(base), 'utf8');
  const file = path.join(dir, 'mod.yaml');
  fs.writeFileSync(file, dedent(overlay), 'utf8');
  return { root, file };
}

function hashOf(id: string): string {
  const { root } = setup('{}');
  return baseHashes(root).get(id)!;
}

void describe('overlays', () => {
  void it('adds declarations and storylets after the base, in order', () => {
    const { root, file } = setup(`
      content:
        vars:
          story.mod.seen_voice: {type: bool, doc: test}
        storylets:
          - {id: me2.mod.voice, effects: ['story.mod.seen_voice = true']}
          - {id: me2.mod.after}
    `);
    const c = loadContentWithOverlay(root, file);
    assert.deepEqual(c.errors, []);
    assert.ok(c.vars.has('story.mod.seen_voice'));
    const ids = [...c.storylets.keys()];
    assert.deepEqual(ids.slice(-2), ['me2.mod.voice', 'me2.mod.after']);
    assert.equal(ids[0], 'me2.a');
  });

  void it('replaces fields and keeps the storylet in its place', () => {
    const { root, file } = setup(`
      content:
        edit:
          me2.a:
            base: ${hashOf('me2.a')}
            title: A, rewritten
            effects: ['story.ready = true', 'story.flag = true']
    `);
    const c = loadContentWithOverlay(root, file);
    assert.deepEqual(c.errors, []);
    assert.deepEqual(c.warnings, []);
    const a = c.storylets.get('me2.a')!;
    assert.equal(a.title, 'A, rewritten');
    assert.equal(a.effects.length, 2);
    assert.equal([...c.storylets.keys()][0], 'me2.a');
  });

  void it('keeps traits when requires is replaced', () => {
    const { root, file } = setup(`
      content:
        edit:
          me2.b: {base: ${hashOf('me2.b')}, requires: 'story.missions < 3'}
    `);
    const b = loadContentWithOverlay(root, file).storylets.get('me2.b')!;
    assert.equal(show(b.requires), '((story.missions < 3) && story.ready)');
    assert.equal(b.traitEffects, 1);
  });

  void it('removes, changes and adds choices', () => {
    const { root, file } = setup(`
      content:
        edit:
          me2.b:
            base: ${hashOf('me2.b')}
            remove_choices: [two]
            choices: {one: {label: First, requires: 'story.ready'}}
            add_choices: [{id: three, effects: ['story.missions += 2']}]
    `);
    const c = loadContentWithOverlay(root, file);
    assert.deepEqual(c.errors, []);
    const b = c.storylets.get('me2.b')!;
    assert.deepEqual(
      b.choices.map((x) => [x.id, x.label]),
      [
        ['one', 'First'],
        ['three', ''],
      ],
    );
  });

  void it('places an added outcome before or after another', () => {
    const { root, file } = setup(`
      content:
        edit:
          me2.c:
            base: ${hashOf('me2.c')}
            add_outcomes:
              - {id: w, before: x, when: 'story.flag'}
              - {id: z, after: x, when: 'false'}
    `);
    const c = loadContentWithOverlay(root, file);
    assert.deepEqual(c.errors, []);
    assert.deepEqual(
      c.storylets.get('me2.c')!.outcomes.map((o) => o.id),
      ['w', 'x', 'z', 'y'],
    );
  });

  void it('edits a storylet made by a template', () => {
    const { root, file } = setup(`
      content:
        edit:
          me2.t2: {base: ${hashOf('me2.t2')}, trigger: auto}
    `);
    const c = loadContentWithOverlay(root, file);
    assert.deepEqual(c.errors, []);
    assert.equal(c.storylets.get('me2.t2')!.trigger, 'auto');
    assert.equal(c.storylets.get('me2.t1')!.trigger, 'player');
  });

  void it('removes a storylet, and validation reports what still reads it', () => {
    const { root, file } = setup(`
      content:
        remove: [{id: me2.a, base: ${hashOf('me2.a')}}]
        storylets:
          - {id: me2.mod.needs_a, requires: 'seen(me2.a)'}
    `);
    const c = loadContentWithOverlay(root, file);
    assert.equal(c.storylets.has('me2.a'), false);
    const r = validate(c, { runs: 0 });
    assert.ok(r.errors.some((e) => e.includes('me2.mod.needs_a') && e.includes('me2.a')));
  });

  void it('changes a condition', () => {
    const { root, file } = setup(`
      content:
        edit_conditions:
          me2.cond.ok: {code: 'story.ready && story.flag'}
    `);
    const c = loadContentWithOverlay(root, file);
    assert.deepEqual(c.errors, []);
    assert.equal(show(c.conditions.get('me2.cond.ok')!.code), '(story.ready && story.flag)');
  });

  void it('refuses to change a lifted condition, which only compiles from conditions:', () => {
    const lifted = BASE.replace(
      "    me2.cond.ok: {code: 'story.ready'}",
      "    me2.cond.ok: {code: 'story.ready'}\n    me2.cond.game: {ref: me2.cond.9010, code: 'true'}",
    );
    const { root, file } = setup(
      `
      content:
        edit_conditions:
          me2.cond.game: {code: 'false'}
    `,
      lifted,
    );
    const errors = loadContentWithOverlay(root, file).errors;
    assert.ok(
      errors.some((e) => e.includes('me2.cond.game is lifted (me2.cond.9010)')),
      errors.join('\n'),
    );
  });

  void it('warns when the base has changed since the edit', () => {
    const { root, file } = setup(`
      content:
        edit:
          me2.a: {base: h0000000000000000, title: Changed}
    `);
    const c = loadContentWithOverlay(root, file);
    assert.deepEqual(c.errors, []);
    assert.equal(c.warnings.length, 1);
    assert.match(c.warnings[0]!, new RegExp(`its hash is now ${hashOf('me2.a')}`));
  });

  void it('ignores notes and formatting in the hash, but not traits', () => {
    const t = new Map([['tr', { requires: 'x' }]]);
    const a = storyletHash({ id: 's', notes: 'one', traits: ['tr'] }, {}, t);
    assert.equal(a, storyletHash({ traits: ['tr'], id: 's', notes: 'two' }, {}, t));
    assert.notEqual(
      a,
      storyletHash({ id: 's', traits: ['tr'] }, {}, new Map([['tr', { requires: 'y' }]])),
    );
  });

  void it('refuses unknown ids and fields', () => {
    const { root, file } = setup(`
      content:
        edit:
          me2.nope: {base: x}
          me2.b: {base: ${hashOf('me2.b')}, id: other, choices: {nine: {label: N}}}
    `);
    const errors = loadContentWithOverlay(root, file).errors;
    assert.ok(errors.some((e) => e.includes('no storylet me2.nope')));
    assert.ok(errors.some((e) => e.includes("can't edit id")));
    assert.ok(errors.some((e) => e.includes('choices: no nine')));
  });

  void it('loads a directory overlay, named by its directory', () => {
    const { root } = setup('{}');
    const dir = path.join(path.dirname(root), 'indoctrination');
    fs.mkdirSync(dir);
    fs.writeFileSync(
      path.join(dir, 'overlay.yaml'),
      dedent(`
        content:
          vars:
            story.mod.voice: {type: bool, doc: test}
      `),
      'utf8',
    );
    fs.writeFileSync(
      path.join(dir, 'scenes.yaml'),
      dedent(`
        game: me2
        storylets:
          - {id: me2.mod.whisper, trigger: auto, requires: 'story.ready', effects: ['story.mod.voice = true']}
      `),
      'utf8',
    );
    assert.equal(overlayName(dir), 'indoctrination');
    const c = loadContentWithOverlay(root, dir);
    assert.deepEqual(c.errors, []);
    const e = new Engine(c);
    let s = e.fire(e.initial(), 'me2.a');
    s = e.fire(s, 'me2.mod.whisper');
    assert.equal(e.get(s, 'story.mod.voice'), true);
  });

  void it('leaves the content as it was without a content: block', () => {
    const { root, file } = setup(`
      conditions: {}
    `);
    const c = loadContentWithOverlay(root, file);
    assert.deepEqual(c.errors, []);
    assert.equal(c.storylets.size, 5);
  });
});
