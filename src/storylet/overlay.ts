/**
 * Overlays (`docs/plans/2026-11-25-overlays.md`): a change set's `content:` block, loaded on
 * top of `content/`.
 *
 *     # changes/NAME.yaml, or changes/NAME/overlay.yaml beside more content files
 *     conditions: ...              # today's change-set keys, read by loadChangeSet
 *     content:
 *       vars: ...                  # new declarations and storylets, as in content/
 *       conditions: ...
 *       traits: ...
 *       storylets: [...]
 *       edit:
 *         me2.some.storylet:
 *           base: h0123abcd...     # storyletHash of the base storylet the edit was written for
 *           requires: '...'        # any storylet key except id; null removes the key
 *           remove_choices: [a]
 *           choices: {b: {requires: '...'}}
 *           add_choices: [{id: c, ...}]
 *           add_outcomes: [{id: d, before: e, when: ..., effects: [...]}]
 *       edit_conditions:
 *         me2.some.condition: {code: '...'}
 *       remove:
 *         - {id: me2.other.storylet, base: h4567...}
 *
 * - Edits apply to the base's mappings after `foreach` expansion and before the storylets
 *   load, so traits, templates and the loader's checks work as for any content.
 * - An edited storylet keeps its place; the overlay's new storylets follow the base's.
 * - A `base` hash that no longer matches is a warning, which gives the current hash.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { ExprError, parse } from './expr.ts';
import { contentFiles, expand, loadDocs, readDocs, subst, YAML_OPTIONS } from './loader.ts';
import type { YMap } from './loader.ts';
import { makeCondition } from './model.ts';
import type { Content } from './model.ts';
import * as py from './pycompat.ts';

/** The file holding a directory overlay's change-set keys and `content:` block. */
export const OVERLAY_FILE = 'overlay.yaml';

/** Keys a content document of an overlay may have. */
const DOC_KEYS = new Set([
  'game',
  'area',
  'vars',
  'conditions',
  'derived',
  'traits',
  'storylets',
  'edit',
  'edit_conditions',
  'remove',
]);
const EDIT_OPS = new Set([
  'base',
  'add_choices',
  'remove_choices',
  'choices',
  'add_outcomes',
  'remove_outcomes',
  'outcomes',
]);
/** Storylet keys an edit replaces whole. */
const REPLACEABLE = new Set([
  'title',
  'game',
  'area',
  'summary',
  'requires',
  'trigger',
  'repeatable',
  'priority',
  'effects',
  'transitions',
  'resolve',
  'limit',
  'kind',
  'traits',
  'tags',
  'evidence',
  'notes',
  'scene',
]);
const CHOICE_EDIT = new Set(['label', 'summary', 'requires', 'effects', 'transitions']);
const OUTCOME_EDIT = new Set(['summary', 'when', 'effects', 'transitions']);
/** Left out of the hash, so that porting notes don't make every edit stale. */
const UNHASHED = new Set(['notes', 'summary', 'evidence']);

function isMap(v: unknown): v is YMap {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function idText(v: unknown): string {
  return typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'
    ? py.str(v)
    : JSON.stringify(v);
}

/** The overlay's name: a file's stem, or a directory's name. */
export function overlayName(p: string): string {
  const full = path.resolve(p);
  if (fs.statSync(full).isDirectory()) return path.basename(full);
  if (path.basename(full) === OVERLAY_FILE) return path.basename(path.dirname(full));
  return path.basename(full, path.extname(full));
}

/** The file with the change-set keys: the file itself, or a directory's `overlay.yaml`. */
export function overlayMainFile(p: string): string {
  const full = path.resolve(p);
  return fs.statSync(full).isDirectory() ? path.join(full, OVERLAY_FILE) : full;
}

/** An overlay's content documents, each named for error messages. */
export function overlayDocs(p: string): [string, YMap][] {
  const main = overlayMainFile(p);
  const name = overlayName(p);
  const out: [string, YMap][] = [];
  const top: unknown = parseYaml(fs.readFileSync(main, 'utf8'), YAML_OPTIONS);
  if (isMap(top) && top['content'] !== undefined && top['content'] !== null) {
    out.push([`${name}: content`, checkDoc(top['content'], `${name}: content`)]);
  }
  if (fs.statSync(path.resolve(p)).isDirectory()) {
    const dir = path.resolve(p);
    for (const rel of contentFiles(dir)) {
      if (rel === OVERLAY_FILE) continue;
      const doc: unknown = parseYaml(fs.readFileSync(path.join(dir, rel), 'utf8'), YAML_OPTIONS);
      out.push([`${name}/${rel}`, checkDoc(doc ?? {}, `${name}/${rel}`)]);
    }
  }
  return out;
}

function checkDoc(doc: unknown, where: string): YMap {
  if (!isMap(doc)) throw new OverlayError(`${where}: expected a mapping`);
  const bad = Object.keys(doc).filter((k) => !DOC_KEYS.has(k));
  if (bad.length) throw new OverlayError(`${where}: unknown keys ${py.repr(bad.sort())}`);
  return doc;
}

export class OverlayError extends Error {}

/** Sort mapping keys all the way down, so equal data gives equal JSON. */
function canonical(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonical);
  if (isMap(v)) {
    const out: YMap = {};
    for (const k of Object.keys(v).sort()) out[k] = canonical(v[k]);
    return out;
  }
  return v;
}

/**
 * The hash an edit or removal records: the storylet's mapping after `foreach` expansion,
 * with its file's `game` and `area` defaults and its traits' bodies, without `notes`,
 * `summary` and `evidence`.
 */
export function storyletHash(raw: YMap, doc: YMap, traits: ReadonlyMap<string, YMap>): string {
  const body: YMap = {};
  for (const [k, v] of Object.entries(raw)) if (!UNHASHED.has(k)) body[k] = v;
  if (!Object.hasOwn(body, 'game') && doc['game'] !== undefined) body['game'] = doc['game'];
  if (!Object.hasOwn(body, 'area') && doc['area'] !== undefined) body['area'] = doc['area'];
  const used: unknown[] = [];
  const refs = Array.isArray(raw['traits']) ? (raw['traits'] as unknown[]) : [];
  for (const tref of refs) {
    let name: string;
    let params: unknown = {};
    if (isMap(tref) && Object.keys(tref).length === 1) {
      const [entry] = Object.entries(tref);
      [name, params] = entry!;
    } else {
      name = idText(tref);
    }
    const trait = traits.get(name);
    used.push([name, trait === undefined ? null : subst(trait, isMap(params) ? params : {})]);
  }
  if (used.length) body['traits'] = used;
  // The prefix keeps YAML from reading an all-digit hash as a number.
  return (
    'h' +
    createHash('sha256')
      .update(JSON.stringify(canonical(body)))
      .digest('hex')
      .slice(0, 16)
  );
}

interface Located {
  readonly doc: YMap;
  readonly list: unknown[];
  readonly index: number;
}

/** Load `content/` (at `root`) with an overlay applied on top. */
export function loadContentWithOverlay(root: string, overlay: string): Content {
  const base = readDocs(root);
  const extra = overlayDocs(overlay);
  return loadDocs([...base, ...extra], (maps, content, traits) =>
    applyOverlay(maps, new Set(extra.map(([s]) => s)), content, traits),
  );
}

/** Every base storylet's hash, by id: what an edit's or removal's `base` should say. */
export function baseHashes(root: string): Map<string, string> {
  const out = new Map<string, string>();
  loadDocs(readDocs(root), (maps, _content, traits) => {
    for (const [source, doc] of maps) {
      const list = expand(doc['storylets'], `${source}: storylets`, []);
      for (const raw of list) {
        if (isMap(raw) && raw['id'] !== undefined) {
          out.set(idText(raw['id']), storyletHash(raw, doc, traits));
        }
      }
    }
  });
  return out;
}

function applyOverlay(
  maps: readonly (readonly [string, YMap])[],
  overlaySources: ReadonlySet<string>,
  content: Content,
  traits: ReadonlyMap<string, YMap>,
): void {
  const errors = content.errors;
  // Expand every document's templates now, so edits see one mapping per storylet.
  for (const [source, doc] of maps) {
    if (doc['storylets'] !== undefined) {
      doc['storylets'] = expand(doc['storylets'], `${source}: storylets`, errors);
    }
  }
  const located = new Map<string, Located>();
  for (const [source, doc] of maps) {
    if (overlaySources.has(source)) continue;
    const list = (doc['storylets'] ?? []) as unknown[];
    list.forEach((raw, index) => {
      if (isMap(raw) && raw['id'] !== undefined) {
        located.set(idText(raw['id']), { doc, list, index });
      }
    });
  }
  const removed = new Set<unknown>();
  const checkBase = (where: string, id: string, at: Located, base: unknown): void => {
    const hash = storyletHash(at.list[at.index] as YMap, at.doc, traits);
    if (typeof base !== 'string') {
      errors.push(`${where}: needs base: (the base storylet's hash is ${hash})`);
    } else if (base !== hash) {
      content.warnings.push(
        `${where}: ${id} has changed in the base since this was written (its hash is now ${hash})`,
      );
    }
  };

  for (const [source, doc] of maps) {
    if (!overlaySources.has(source)) continue;
    const edits = doc['edit'];
    if (edits !== undefined && edits !== null) {
      if (!isMap(edits)) errors.push(`${source}: edit: expected a mapping of storylet ids`);
      else {
        for (const [id, spec] of Object.entries(edits)) {
          const where = `${source}: edit ${id}`;
          const at = located.get(id);
          if (at === undefined) {
            errors.push(`${where}: no storylet ${id} in the base`);
            continue;
          }
          if (!isMap(spec)) {
            errors.push(`${where}: expected a mapping`);
            continue;
          }
          checkBase(where, id, at, spec['base']);
          at.list[at.index] = editStorylet(at.list[at.index] as YMap, spec, where, errors);
        }
      }
    }
    const removals = doc['remove'];
    if (removals !== undefined && removals !== null) {
      if (!Array.isArray(removals)) errors.push(`${source}: remove: expected a list`);
      else {
        for (const r of removals as unknown[]) {
          if (!isMap(r) || r['id'] === undefined) {
            errors.push(`${source}: remove: each entry is {id, base}`);
            continue;
          }
          const id = idText(r['id']);
          const where = `${source}: remove ${id}`;
          const at = located.get(id);
          if (at === undefined) {
            errors.push(`${where}: no storylet ${id} in the base`);
            continue;
          }
          checkBase(where, id, at, r['base']);
          removed.add(at.list[at.index]);
        }
      }
    }
    const conds = doc['edit_conditions'];
    if (conds !== undefined && conds !== null) {
      if (!isMap(conds)) errors.push(`${source}: edit_conditions: expected a mapping`);
      else {
        for (const [name, spec] of Object.entries(conds)) {
          const where = `${source}: edit_conditions ${name}`;
          const cond = content.conditions.get(name);
          if (cond === undefined) {
            errors.push(`${where}: no condition ${name}`);
            continue;
          }
          if (cond.ref !== null) {
            // Changed here, only the simulation would see it; the game would keep its own.
            errors.push(
              `${where}: ${name} is lifted (${cond.ref}): give its new code under the top-level conditions:, so that it compiles`,
            );
            continue;
          }
          if (!isMap(spec) || typeof spec['code'] !== 'string' || Object.keys(spec).length !== 1) {
            errors.push(`${where}: expected {code: '...'}`);
            continue;
          }
          try {
            content.conditions.set(
              name,
              makeCondition({ ...cond, code: parse(py.squash(spec['code'])) }),
            );
          } catch (e) {
            if (!(e instanceof ExprError)) throw e;
            errors.push(`${where}: ${e.message}`);
          }
        }
      }
    }
  }
  if (removed.size) {
    for (const [, doc] of maps) {
      if (Array.isArray(doc['storylets'])) {
        doc['storylets'] = (doc['storylets'] as unknown[]).filter((raw) => !removed.has(raw));
      }
    }
  }
}

/** A copy of `raw` with one edit applied. */
function editStorylet(raw: YMap, spec: YMap, where: string, errors: string[]): YMap {
  const out = structuredClone(raw);
  for (const [k, v] of Object.entries(spec)) {
    if (EDIT_OPS.has(k)) continue;
    if (!REPLACEABLE.has(k)) {
      errors.push(`${where}: can't edit ${k}`);
      continue;
    }
    if (v === null) delete out[k];
    else out[k] = structuredClone(v);
  }
  editList(out, 'choices', spec, CHOICE_EDIT, where, errors);
  editList(out, 'outcomes', spec, OUTCOME_EDIT, where, errors);
  return out;
}

/** `remove_<key>`, then `<key>: {id: {...}}`, then `add_<key>`, on a choices or outcomes list. */
function editList(
  out: YMap,
  key: 'choices' | 'outcomes',
  spec: YMap,
  editable: ReadonlySet<string>,
  where: string,
  errors: string[],
): void {
  const removes = spec[`remove_${key}`];
  const changes = spec[key];
  const adds = spec[`add_${key}`];
  if (removes === undefined && changes === undefined && adds === undefined) return;
  let items = expand(out[key], `${where}: ${key}`, errors);
  const ids = (): string[] => items.map((x) => (isMap(x) ? idText(x['id']) : ''));
  if (removes !== undefined) {
    if (!Array.isArray(removes)) errors.push(`${where}: remove_${key}: expected a list of ids`);
    else {
      for (const r of removes as unknown[]) {
        const id = idText(r);
        if (!ids().includes(id)) errors.push(`${where}: remove_${key}: no ${id}`);
        items = items.filter((x) => !(isMap(x) && idText(x['id']) === id));
      }
    }
  }
  if (changes !== undefined) {
    if (!isMap(changes)) errors.push(`${where}: ${key}: expected a mapping of ids`);
    else {
      for (const [id, c] of Object.entries(changes)) {
        const i = ids().indexOf(id);
        if (i < 0 || !isMap(c)) {
          errors.push(
            i < 0 ? `${where}: ${key}: no ${id}` : `${where}: ${key} ${id}: expected a mapping`,
          );
          continue;
        }
        const item = { ...(items[i] as YMap) };
        for (const [k, v] of Object.entries(c)) {
          if (!editable.has(k)) errors.push(`${where}: ${key} ${id}: can't edit ${k}`);
          else if (v === null) delete item[k];
          else item[k] = structuredClone(v);
        }
        items[i] = item;
      }
    }
  }
  if (adds !== undefined) {
    if (!Array.isArray(adds)) errors.push(`${where}: add_${key}: expected a list`);
    else {
      for (const a of adds as unknown[]) {
        if (!isMap(a)) {
          errors.push(`${where}: add_${key}: each entry is a mapping`);
          continue;
        }
        const item = { ...a };
        const before = item['before'];
        const after = item['after'];
        delete item['before'];
        delete item['after'];
        if (key === 'choices' && (before !== undefined || after !== undefined)) {
          errors.push(`${where}: add_choices: before and after are for outcomes`);
        }
        if (before !== undefined && after !== undefined) {
          errors.push(`${where}: add_${key} ${idText(item['id'])}: give before or after, not both`);
        }
        const anchor = before ?? after;
        if (anchor === undefined) {
          items.push(item);
          continue;
        }
        const i = ids().indexOf(idText(anchor));
        if (i < 0) {
          errors.push(`${where}: add_${key} ${idText(item['id'])}: no ${idText(anchor)}`);
          items.push(item);
        } else {
          items.splice(before !== undefined ? i : i + 1, 0, item);
        }
      }
    }
  }
  out[key] = items;
}

/** The overlays in a directory: its `.yaml` files, and its directories with an `overlay.yaml`. */
export function listOverlays(dir: string): string[] {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) =>
      e.isDirectory()
        ? fs.existsSync(path.join(dir, e.name, OVERLAY_FILE))
        : e.isFile() && e.name.endsWith('.yaml'),
    )
    .map((e) => path.join(dir, e.name))
    .sort();
}

/** Whether the overlay changes the content: a `content:` block, or a directory's own files. */
export function hasContentBlock(p: string): boolean {
  return overlayDocs(p).length > 0;
}
