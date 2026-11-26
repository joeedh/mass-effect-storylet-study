// The id ledger (`allocations:` in content/campaign.yaml): every id a change set uses must be
// given to it, and the ledger's own ranges must sit inside mod_ids without overlapping.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { allocationErrors, loadChangeSet } from '../src/storylet/compile/changes.ts';
import { loadContentWithOverlay } from '../src/storylet/overlay.ts';
import { contentFrom, ROOT } from './helpers.ts';

const CONTENT = path.join(ROOT, 'content');

/** The errors for a copy of a real change set, edited by `change`, under the same name. */
function errorsFor(name: string, change: (text: string) => string): string[] {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-test-'));
  const file = path.join(dir, `${name}.yaml`);
  const text = fs.readFileSync(path.join(ROOT, 'changes', `${name}.yaml`), 'utf8');
  const edited = change(text);
  assert.notEqual(edited, text, 'the edit should change the change set');
  fs.writeFileSync(file, edited, 'utf8');
  const content = loadContentWithOverlay(CONTENT, file);
  return allocationErrors(loadChangeSet(file, content), content);
}

void describe('the id ledger', () => {
  void it('gives every change set the ids it uses', () => {
    for (const f of fs.readdirSync(path.join(ROOT, 'changes')).sort()) {
      const file = path.join(ROOT, 'changes', f);
      const content = loadContentWithOverlay(CONTENT, file);
      assert.deepEqual(allocationErrors(loadChangeSet(file, content), content), [], f);
    }
  });

  void it('refuses a derived id past the range (a diagnostic run)', () => {
    // talitalks' per-line bools start at 30007 and run for five lines, to 30011. Started at
    // 30090 they are mod-owned and unused, but outside its range.
    const errors = errorsFor('talitalks', (t) => t.replace('nodes: 30007', 'nodes: 30090'));
    for (const id of [30090, 30094]) {
      assert.ok(
        errors.some((e) => e.includes(`state ${id}`)),
        errors.join('\n'),
      );
    }
    assert.ok(!errors.some((e) => e.includes('state 30095')), errors.join('\n'));
  });

  void it('refuses a package the ledger does not reserve for it', () => {
    const errors = errorsFor('talitalks', (t) =>
      t.replace('package: talitalks_D', 'package: other_D'),
    );
    assert.ok(
      errors.some((e) => e.includes("package other_D isn't reserved")),
      errors.join('\n'),
    );
  });

  void it('refuses a mod-owned variable its own content declares outside its ranges', () => {
    const errors = errorsFor(
      'tali-writes',
      // Added to the variables its content: block already declares.
      (t) =>
        t.replace(
          '\n  vars:\n',
          '\n  vars:\n    me3.mod.extra: {ref: me3.bool.30050, doc: test}\n',
        ),
    );
    assert.ok(
      errors.some((e) => e.includes('var me3.mod.extra uses me3 state 30050')),
      errors.join('\n'),
    );
  });

  void it('refuses overlapping ranges and ranges outside mod_ids', () => {
    const c = contentFrom(`
      mod_ids:
        me3: {state: [30000, 30099], cond: [9000, 9099], trans: [9000, 9099]}
      allocations:
        one:
          me3: {state: [[30000, 30010]], tlk: [[5, 6]]}
          packages: [a_D]
        two:
          me3: {state: [[30010, 30020]], cond: [[8000, 8000]]}
          packages: [a_D]
    `);
    assert.ok(
      c.errors.some((e) => e.includes("overlaps one's [30000, 30010]")),
      c.errors.join('\n'),
    );
    assert.ok(
      c.errors.some((e) => e.includes('two me3 cond [8000, 8000]: outside')),
      c.errors.join('\n'),
    );
    assert.ok(
      c.errors.some((e) => e.includes('one me3 tlk [5, 6]: outside')),
      c.errors.join('\n'),
    );
    assert.ok(
      c.errors.some((e) => e.includes("package a_D is already one's")),
      c.errors.join('\n'),
    );
  });
});
