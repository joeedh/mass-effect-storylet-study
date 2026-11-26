// Pins the engine's seeded output on the shipped content, so an engine change that should
// change nothing (a faster state, say) can show it changed nothing.
//
// When content or the engine changes the output on purpose, re-record the digests:
//   UPDATE_DIGEST=1 node --test tests/digest.test.ts
// and commit `tests/fixtures/engine-digest.json` with the change.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { coverage, Engine } from '../src/storylet/engine.ts';
import type { Exploration, State, Trace } from '../src/storylet/engine.ts';
import { loadContent } from '../src/storylet/loader.ts';
import { ROOT } from './helpers.ts';

const FIXTURE = path.join(ROOT, 'tests', 'fixtures', 'engine-digest.json');
const UPDATE = process.env['UPDATE_DIGEST'] === '1';

const STARTS = ['me1', 'me2', 'me3'] as const;
const RUNS = 20;
const SEED = 20261125;
const EXPLORE_START = 'me3';
const EXPLORE_MAX_STATES = 3000;

type Digests = Record<string, string>;

function sha(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

/** Everything a trace says, in a fixed order: steps, final state, ties, pre-empted, stuck. */
function traceRecord(t: Trace): unknown {
  return {
    steps    : t.steps.map((s) => [s.storylet, s.choice]),
    final    : t.final.key,
    stuck    : t.stuck,
    ties     : t.ties.sorted(),
    preempted: [...t.preempted].sort(),
  };
}

function exploreRecord(ex: Exploration): unknown {
  return {
    states   : ex.states,
    truncated: ex.truncated,
    terminals: [...ex.terminals.keys()].sort(),
    fired    : [...ex.fired].sort(),
    chosen   : ex.chosen.sorted(),
  };
}

function compute(): Digests {
  const engine = new Engine(loadContent(path.join(ROOT, 'content')));
  const startOf = (game: string): State => engine.fire(engine.initial(), 'campaign.start', game);
  const out: Digests = {};
  for (const game of STARTS) {
    const { traces } = coverage(engine, RUNS, SEED, [startOf(game)]);
    out[`careers.${game}`] = sha(traces.map(traceRecord));
  }
  const ex = engine.explore(startOf(EXPLORE_START), EXPLORE_MAX_STATES);
  out[`explore.${EXPLORE_START}`] = sha(exploreRecord(ex));
  return out;
}

void describe('engine digest', () => {
  void it('matches the recorded seeded output', () => {
    const actual = compute();
    if (UPDATE) {
      fs.writeFileSync(FIXTURE, JSON.stringify(actual, null, 2) + '\n', 'utf8');
      return;
    }
    const expected = JSON.parse(fs.readFileSync(FIXTURE, 'utf8')) as Digests;
    assert.deepEqual(
      actual,
      expected,
      'seeded output changed; if that is intended, re-record with ' +
        'UPDATE_DIGEST=1 node --test tests/digest.test.ts',
    );
  });
});
