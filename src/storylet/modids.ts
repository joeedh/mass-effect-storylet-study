/**
 * Plot ids a mod owns (`mod_ids:` in the content). They have no plot-database entry, so the
 * content's variables and conditions bound to them are added to the catalog as elements of
 * their own (`Catalog.addModElement`): every lookup then treats them like the game's.
 */
import type { Catalog } from '../meplot/catalog.ts';
import { parseRef } from '../meplot/catalog.ts';
import type { Content, IdRange } from './model.ts';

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
