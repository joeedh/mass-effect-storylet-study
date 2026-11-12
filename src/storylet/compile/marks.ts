/**
 * Conditions marked for compiling, which must be in the compilable subset (`analyze.ts`).
 *
 * A mark is `lifted` (every lifted condition), a named condition, a storylet id (its `requires`
 * and its outcomes' `when`), or `storylet/choice` or `storylet/outcome`. Marks are the compiler's
 * input, not part of the content, so nothing in the YAML records them.
 */
import type { Content } from '../model.ts';
import { le, showViolation } from './analyze.ts';
import type { Holds } from './analyze.ts';
import { classify } from './kinds.ts';
import type { Item } from './kinds.ts';

/** Errors for marks that name nothing or are ambiguous, and for marked conditions outside the subset. */
export function checkMarked(content: Content, holds: Holds, marks: readonly string[]): string[] {
  if (!marks.length) return [];
  const errors: string[] = [];
  const conditions = classify(content, holds).filter((it) => it.position !== 'effect');
  const selected = new Set<Item>();
  for (const mark of marks) {
    const isCond = content.conditions.has(mark);
    const st = content.storylets.get(mark);
    const slash = mark.lastIndexOf('/');
    const parent = slash < 0 ? undefined : content.storylets.get(mark.slice(0, slash));
    const branch = mark.slice(slash + 1);
    const isBranch =
      parent !== undefined &&
      (parent.choices.some((c) => c.id === branch) || parent.outcomes.some((o) => o.id === branch));
    let pick: (it: Item) => boolean;
    if (mark === 'lifted') {
      pick = (it) => it.kind === 'lifted';
    } else if (isCond && st !== undefined) {
      errors.push(`--compile ${mark}: both a named condition and a storylet`);
      continue;
    } else if (isCond) {
      pick = (it) => it.storylet === null && it.where === mark;
    } else if (st !== undefined) {
      const outcomes = new Set(st.outcomes.map((o) => `${st.id}/${o.id}`));
      pick = (it) =>
        (it.where === st.id && it.position === 'requires') ||
        (it.position === 'when' && outcomes.has(it.where));
    } else if (isBranch) {
      pick = (it) => it.where === mark && it.position !== 'limit';
    } else {
      errors.push(
        `--compile ${mark}: no named condition, storylet, choice or outcome by that name`,
      );
      continue;
    }
    for (const it of conditions) if (pick(it)) selected.add(it);
  }
  for (const it of selected) {
    const target = it.game === null ? 'any game' : le(it.game);
    const seen = new Set<string>();
    for (const v of it.analysis.violations) {
      if (seen.has(v.reason)) continue;
      seen.add(v.reason);
      errors.push(
        `${it.where}: ${it.position} is marked for compiling but outside the ${target} subset: ${showViolation(v)}`,
      );
    }
  }
  return errors;
}
