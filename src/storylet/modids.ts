/**
 * Plot ids a mod owns (`mod_ids:` in the content). They have no plot-database entry, so the
 * content's variables and conditions bound to them are added to the catalog as elements of
 * their own (`Catalog.addModElement`): every lookup then treats them like the game's.
 */
import type { Catalog } from '../meplot/catalog.ts';
import { parseRef } from '../meplot/catalog.ts';
import type { Allocation, Content, IdRange } from './model.ts';

/** The range a ref's kind falls in for its game, or null if the game claims none. */
export function modRangeOf(content: Content, ref: string): IdRange | null {
  const p = parseRef(ref);
  if (p === null) return null;
  const [game, kind] = p;
  const r = content.modRanges.get(game);
  if (r === undefined) return null;
  if (kind === 'bool' || kind === 'int' || kind === 'float') return r.state;
  if (kind === 'cond') return r.cond;
  if (kind === 'trans') return r.trans;
  return null;
}

/** Whether `ref` is a plot id the content's mod owns. */
export function isModRef(content: Content, ref: string): boolean {
  const range = modRangeOf(content, ref);
  if (range === null) return false;
  const id = parseRef(ref)![2];
  return id >= range[0] && id <= range[1];
}

/**
 * Add the content's mod-owned variables and conditions to the catalog, named
 * `Mod.<content name>`. Safe to call more than once.
 */
export function registerModIds(catalog: Catalog, content: Content): void {
  for (const v of content.vars.values()) {
    if (isModRef(content, v.ref)) catalog.addModElement(v.ref, `Mod.${v.name}`);
  }
  for (const c of content.conditions.values()) {
    if (c.ref !== null && isModRef(content, c.ref)) catalog.addModElement(c.ref, `Mod.${c.name}`);
  }
}

/** Plot-database elements inside a declared range: the range isn't free. */
export function modRangeErrors(catalog: Catalog, content: Content): string[] {
  const out: string[] = [];
  for (const [game, r] of content.modRanges) {
    const db = catalog.dbs.get(game);
    if (db === undefined) continue;
    for (const el of db.elements.values()) {
      if (el.mod || el.pid < 0) continue;
      const range = el.isState
        ? r.state
        : el.kind === 'cond'
          ? r.cond
          : el.kind === 'trans'
            ? r.trans
            : null;
      if (range !== null && el.pid >= range[0] && el.pid <= range[1]) {
        out.push(`${r.source}: mod_ids ${game}: ${el.ref} (${el.path}) is in the range`);
      }
    }
  }
  return out;
}

/**
 * The ledger's own rules: plot and string ranges inside the game's `mod_ids`, and no id given
 * to two allocations.
 */
export function allocationLayoutErrors(content: Content): string[] {
  const out: string[] = [];
  const at = (a: Allocation): string =>
    `${a.source}: allocations ${a.overlay} ${a.game} ${a.kind} [${a.range[0]}, ${a.range[1]}]`;
  for (const a of content.allocations) {
    if (a.kind === 'res_ref' || a.kind === 'node_ids') continue;
    const r = content.modRanges.get(a.game);
    const outer = r === undefined ? null : a.kind === 'state' ? r.state : r[a.kind];
    if (outer === null || a.range[0] < outer[0] || a.range[1] > outer[1]) {
      out.push(`${at(a)}: outside the game's mod_ids ${a.kind} range`);
    }
  }
  const all = content.allocations;
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const [a, b] = [all[i]!, all[j]!];
      if (
        a.game === b.game &&
        a.kind === b.kind &&
        a.range[0] <= b.range[1] &&
        b.range[0] <= a.range[1]
      ) {
        out.push(`${at(b)}: overlaps ${a.overlay}'s [${a.range[0]}, ${a.range[1]}]`);
      }
    }
  }
  return out;
}

/** Whether the ledger gives `id` of `kind` in `game` to `overlay`. */
export function allocatedTo(
  content: Content,
  overlay: string,
  game: string,
  kind: Allocation['kind'],
  id: number,
): boolean {
  return content.allocations.some(
    (a) =>
      a.overlay === overlay &&
      a.game === game &&
      a.kind === kind &&
      id >= a.range[0] &&
      id <= a.range[1],
  );
}

/** The ranges of `kind` the ledger gives `overlay` in `game`, in the order it lists them. */
export function allocatedRanges(
  content: Content,
  overlay: string,
  game: string,
  kind: Allocation['kind'],
): IdRange[] {
  return content.allocations
    .filter((a) => a.overlay === overlay && a.game === game && a.kind === kind)
    .map((a) => a.range);
}

/**
 * Up to `count` ids in order from `from`: the rest of the range holding it, then each range
 * listed after that one. `left` is how many there were. Null when no range holds `from`.
 */
export function takeIds(
  ranges: readonly IdRange[],
  count: number,
  from: number,
): { ids: number[]; left: number } | null {
  const at = ranges.findIndex((r) => from >= r[0] && from <= r[1]);
  if (at < 0) return null;
  const ids: number[] = [];
  let left = 0;
  ranges.slice(at).forEach((r, i) => {
    const first = i === 0 ? from : r[0];
    left += r[1] - first + 1;
    for (let id = first; id <= r[1] && ids.length < count; id++) ids.push(id);
  });
  return { ids, left };
}
