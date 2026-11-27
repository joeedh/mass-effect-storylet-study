// The conversation graph (docs/plans/2026-11-25-scene-format.md): the shipped conversations
// lower to it and round-trip through its JSON form. Their entries are skippable, which the
// version 1 spec can't say; made unskippable, they give a version 1 spec again.
import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { loadChangeSet } from '../src/storylet/compile/changes.ts';
import {
  graphFile,
  graphProblems,
  OWNER,
  PLAYER,
  readGraphFile,
  specMisfit,
  specOf,
} from '../src/storylet/compile/convgraph.ts';
import type { ConversationGraph } from '../src/storylet/compile/convgraph.ts';
import { CompileError } from '../src/storylet/compile/tree.ts';
import { loadContentWithOverlay } from '../src/storylet/overlay.ts';
import { ROOT, unskippable } from './helpers.ts';

function shipped(name: string): { graph: ConversationGraph; spec: unknown } {
  const file = path.join(ROOT, 'changes', `${name}.yaml`);
  const content = loadContentWithOverlay(path.join(ROOT, 'content'), file);
  const c = loadChangeSet(file, content).conversations[0]!;
  return { graph: c.graph, spec: c.spec };
}

const roundTrip = (g: ConversationGraph): unknown =>
  readGraphFile(JSON.parse(JSON.stringify(graphFile([g]))));

void describe('the conversation graph', () => {
  for (const name of ['talitalks', 'legion-ceasefire']) {
    void it(`${name}: round-trips, with skippable entries outside version 1`, () => {
      const { graph, spec } = shipped(name);
      assert.deepEqual(graphProblems(graph), []);
      assert.equal(spec, null);
      assert.match(specMisfit(graph)!, /^entry \d+ is skippable$/);
      assert.ok(graph.entries.every((e) => e.skippable));
      assert.deepEqual(roundTrip(graph), graphFile([graph]));
      assert.equal(specMisfit(unskippable(graph)), null);
      assert.ok(specOf(unskippable(graph)).entries.every((e) => !e.skippable));
      assert.ok(graph.entries.every((e) => e.speaker === OWNER && e.listener === PLAYER));
    });
  }

  void it('groups conversations by host level', () => {
    const a = shipped('talitalks').graph;
    const b = shipped('legion-ceasefire').graph;
    const file = graphFile([a, b, { ...a, package: 'other_D' }]);
    assert.deepEqual(
      file.levels.map((l) => [l.level, l.conversations.map((c) => c.package)]),
      [
        [a.host.level, ['talitalks_D', 'other_D']],
        [b.host.level, ['legionceasefire_D']],
      ],
    );
  });

  void it("says why a graph doesn't fit the version 1 spec", () => {
    const g = unskippable(shipped('talitalks').graph);
    const voiced: ConversationGraph = {
      ...g,
      speakers: [{ tag: 'mod_x_voice', binding: 'voice' }],
    };
    assert.match(specMisfit(voiced)!, /speakers other than/);
    assert.throws(() => specOf(voiced), CompileError);
    const checked: ConversationGraph = {
      ...g,
      replies: g.replies.map((r, i) =>
        i === 0 ? { ...r, check: { bool: 30001, value: false } } : r,
      ),
    };
    assert.match(specMisfit(checked)!, /has a check/);
    assert.equal(specMisfit({ ...g, game: 'le2' }), 'it is for le2');
  });

  void it('finds structural problems', () => {
    const g = shipped('talitalks').graph;
    const e0 = g.entries[0]!;
    const r0 = g.replies[0]!;
    const bad: ConversationGraph = {
      ...g,
      entries: [
        { ...e0, text: null, sets: 30090, replies: [{ ...e0.replies[0]!, reply: 99 }] },
        { ...g.entries[1]!, speaker: PLAYER },
        ...g.entries.slice(2),
      ],
      replies: [{ ...r0, type: 'REPLY_AUTOCONTINUE', transition: 9000 }, ...g.replies.slice(1)],
    };
    const problems = graphProblems(bad).join('\n');
    assert.match(problems, /is silent, so it never fires its node/);
    assert.match(problems, /no reply 99/);
    assert.match(problems, /Shepard speaks through replies/);
    assert.match(problems, /a REPLY_AUTOCONTINUE reply has no text/);
    assert.match(problems, /is a pass-through, so it never fires its node/);
  });

  void it('refuses a malformed file', () => {
    const g = shipped('talitalks').graph;
    const json = JSON.parse(JSON.stringify(graphFile([g]))) as { version: number };
    assert.throws(() => readGraphFile({ ...json, version: 1 }), /expected 2/);
    assert.throws(() => readGraphFile({ ...json, extra: 1 }), /unknown key extra/);
    const wrongLevel = graphFile([{ ...g, host: { ...g.host, level: 'elsewhere.pcc' } }]);
    const moved = { version: 2, levels: [{ ...wrongLevel.levels[0]!, level: g.host.level }] };
    assert.throws(() => readGraphFile(JSON.parse(JSON.stringify(moved))), /starts in elsewhere/);
  });
});
