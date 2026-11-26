// A conversation's string and node ids (docs/plans/2026-11-25-scene-format.md, step 2): taken
// in order across its overlay's allocated ranges, with the version 1 layout kept for graphs
// that fit that spec.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { allocationErrors, loadChangeSet } from '../src/storylet/compile/changes.ts';
import { numberNodes } from '../src/storylet/compile/conversations.ts';
import { idNeeds } from '../src/storylet/compile/convgraph.ts';
import type { Content, IdRange } from '../src/storylet/model.ts';
import { takeIds } from '../src/storylet/modids.ts';
import { loadContentWithOverlay } from '../src/storylet/overlay.ts';
import { ROOT } from './helpers.ts';

const TALITALKS = path.join(ROOT, 'changes', 'talitalks.yaml');

/** The content with talitalks on top, its tlk allocation replaced by `tlk`. */
function withTlk(file: string, tlk: readonly IdRange[]): Content {
  const content = loadContentWithOverlay(path.join(ROOT, 'content'), file);
  const all = content.allocations;
  const i = all.findIndex((a) => a.overlay === 'talitalks' && a.kind === 'tlk');
  const source = all[i]!.source;
  all.splice(
    i,
    1,
    ...tlk.map((range) => ({
      overlay: 'talitalks',
      game   : 'me3',
      kind   : 'tlk' as const,
      range,
      source,
    })),
  );
  return content;
}

/** A copy of talitalks under its own name, edited by `change`. */
function editedTalitalks(change: (text: string) => string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'conversation-ids-'));
  const file = path.join(dir, 'talitalks.yaml');
  const text = fs.readFileSync(TALITALKS, 'utf8');
  const edited = change(text);
  assert.notEqual(edited, text, 'the edit should change the change set');
  fs.writeFileSync(file, edited, 'utf8');
  return file;
}

void describe('takeIds', () => {
  const ranges: IdRange[] = [
    [10, 12],
    [50, 51],
    [20, 29],
  ];
  void it('runs across the ranges in the order listed', () => {
    assert.deepEqual(takeIds(ranges, 6, 10), { ids: [10, 11, 12, 50, 51, 20], left: 15 });
  });
  void it('starts part way through a range, and skips the ranges before it', () => {
    assert.deepEqual(takeIds(ranges, 3, 51), { ids: [51, 20, 21], left: 11 });
  });
  void it('says how many there were when they run out', () => {
    assert.deepEqual(takeIds(ranges, 20, 25), { ids: [25, 26, 27, 28, 29], left: 5 });
  });
  void it('is null for a start no range holds', () => {
    assert.equal(takeIds(ranges, 1, 13), null);
  });
});

void describe("a conversation's ids", () => {
  void it('default to the first allocated ids, as the shipped change sets use', () => {
    const content = loadContentWithOverlay(path.join(ROOT, 'content'), TALITALKS);
    const c = loadChangeSet(TALITALKS, content).conversations[0]!;
    assert.deepEqual(
      c.strings.map((s) => s.id),
      Array.from({ length: 9 }, (_, i) => 61250010 + i),
    );
    assert.equal(c.silent, 61250019);
    // The version 1 layout: entries from +1, replies from +101.
    assert.deepEqual(
      c.graph.entries.map((e) => e.id),
      [9001101, 9001102, 9001103, 9001104],
    );
    assert.deepEqual(
      c.graph.replies.map((r) => r.id),
      [9001201, 9001202, 9001203],
    );
    assert.deepEqual(idNeeds(c.graph), { strings: 10, nodes: 7, conditionals: 1 });
  });

  void it('run on into the next range the ledger lists', () => {
    const content = withTlk(TALITALKS, [
      [61250010, 61250014],
      [61250095, 61250099],
    ]);
    const changes = loadChangeSet(TALITALKS, content);
    const c = changes.conversations[0]!;
    assert.deepEqual(
      [...c.strings.map((s) => s.id), c.silent],
      [
        61250010, 61250011, 61250012, 61250013, 61250014, 61250095, 61250096, 61250097, 61250098,
        61250099,
      ],
    );
    assert.deepEqual(allocationErrors(changes, content), []);
  });

  void it('start from strings: when given, and say how many are left when they run out', () => {
    const file = editedTalitalks((t) =>
      t.replace('    res_ref: 90011\n', '    res_ref: 90011\n    strings: 61250012\n'),
    );
    const content = withTlk(file, [
      [61250010, 61250014],
      [61250095, 61250099],
    ]);
    assert.throws(
      () => loadChangeSet(file, content),
      /its 10 string ids from 61250012 don't fit 61250010-61250014, 61250095-61250099: 8 left/,
    );
  });

  void it('refuse a first id outside the allocation', () => {
    const file = editedTalitalks((t) =>
      t.replace('    res_ref: 90011\n', '    res_ref: 90011\n    node_ids: 9001300\n'),
    );
    const content = loadContentWithOverlay(path.join(ROOT, 'content'), file);
    assert.throws(
      () => loadChangeSet(file, content),
      /node ids start at 9001300, in none of 9001100-9001299/,
    );
  });
});

void describe('numberNodes', () => {
  const content = loadContentWithOverlay(path.join(ROOT, 'content'), TALITALKS);
  const g = loadChangeSet(TALITALKS, content).conversations[0]!.graph;
  const ids = (x: typeof g): number[] => [
    ...x.entries.map((e) => e.id),
    ...x.replies.map((r) => r.id),
  ];

  void it('numbers a graph that needs the editor straight through, entries then replies', () => {
    const run = {
      from  : 100,
      ranges: [
        [100, 102],
        [200, 299],
      ] as IdRange[],
    };
    assert.deepEqual(
      ids(numberNodes({ ...g, game: 'le2' }, run, 't')),
      [100, 101, 102, 200, 201, 202, 203],
    );
  });

  void it("numbers straight through when the version 1 layout isn't allocated", () => {
    const run = { from: 9001100, ranges: [[9001100, 9001150]] as IdRange[] };
    assert.deepEqual(
      ids(numberNodes(g, run, 't')),
      Array.from({ length: 7 }, (_, i) => 9001100 + i),
    );
  });

  void it('refuses a graph its run is too short for', () => {
    const run = { from: 100, ranges: [[100, 105]] as IdRange[] };
    assert.throws(
      () => numberNodes({ ...g, game: 'le2' }, run, 't'),
      /its 7 node ids from 100 don't fit 100-105: 6 left/,
    );
  });
});
