/**
 * Change sets: which lifted conditions and game transitions to compile into a mod, and
 * their new code or writes.
 *
 *     # changes/wrex-without-sabotage.yaml
 *     conditions:
 *       me3.citadel.time_for_wrex_confrontation:
 *         code: 'me3.bool.19769 == false && me3.int.10173 > 0'
 *       me3.me1.wrex_present: {}        # compiled unchanged
 *     transitions:                      # see transitions.ts
 *       me3.trans.2125:
 *         effects: ['me3.bool.22014 = true']
 *     emails:                           # LE3: storylets with an email scene, and its TLK ids
 *       me3.scenes.tali_writes: {title: 61250000, body: 61250001}
 *     conversations:                    # LE3: a storylet with a conversation scene; see
 *       me3.scenes.tali_after_peace: ...  # conversations.ts
 *     force: false                      # see below
 *
 * - Only lifted conditions (`ref: meN.cond.N`) can be named. Each replaces the game's
 *   conditional of that id. All of a change set's conditions must be for one game.
 * - A condition without `code:` is compiled from the game's own code, parsed from a game
 *   data export, so it comes out exactly as the game has it. A condition with `code:` is
 *   compiled from that code, in the content's expression language.
 * - A condition whose content code differs from the game's (`meplot lifted`) is refused
 *   unless `force: true`: compiling it would change the game by accident. So is a
 *   transition whose bound content differs from the game's.
 * - A condition bound to a mod-owned conditional (`mod_ids:`) has no game code, so it is
 *   compiled from the content's code.
 * - An email's storylet requires exactly one mod-owned condition, its `SendConditional`, and
 *   sets one mod-owned int to 1, its `MailStatePlot`. That condition is compiled with the
 *   rest. The TLK ids are the change set's, inside the game's `mod_ids` `tlk` range.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import type { Catalog } from '../../meplot/catalog.ts';
import type { GameData } from '../../meplot/gamedata.ts';
import type { Game } from '../../meplot/plotstate.ts';
import { ExprError, parse } from '../expr.ts';
import type { Content } from '../model.ts';
import { allocatedTo, isModRef } from '../modids.ts';
import type { AllocationKind } from '../model.ts';
import { expand } from '../loader.ts';
import { hasContentBlock, overlayDocs, overlayMainFile, overlayName } from '../overlay.ts';
import { loadConversations } from './conversations.ts';
import type { ConversationChange } from './conversations.ts';
import { graphFile, specMisfit } from './convgraph.ts';
import type { GraphCheck } from './convgraph.ts';
import { compare } from './equiv.ts';
import * as le3 from './le3.ts';
import { BASE_MAP, compileTransitions, parseTransitionChanges } from './transitions.ts';
import type { CompiledTransition, TransitionChange } from './transitions.ts';
import { parseGameText } from './lifted.ts';
import { CompileError, catalogIdMap, fromExpr } from './tree.ts';
import type { IdMap, Tree } from './tree.ts';
import * as unreal from './unreal.ts';

/** A storylet compiled into an LE3 email on the Normandy's terminal. */
export interface EmailChange {
  readonly storylet: string;
  readonly title: string;
  readonly body: string;
  readonly titleId: number;
  readonly bodyId: number;
  /** The content condition whose conditional sends it. */
  readonly condition: string;
  readonly sendId: number;
  /** The plot int the mail list keeps its state in. */
  readonly stateId: number;
}

export interface ChangeSet {
  readonly name: string;
  readonly game: Game;
  readonly force: boolean;
  readonly conditions: readonly { readonly name: string; readonly code: string | null }[];
  readonly transitions: readonly TransitionChange[];
  readonly emails: readonly EmailChange[];
  readonly conversations: readonly ConversationChange[];
}

/** One compiled conditional. */
export interface Compiled {
  readonly name: string;
  readonly id: number;
  /** Whether the change set gave new code. */
  readonly changed: boolean;
  /** In the game's dialect: a whole function for LE1 and LE2, a `.cnd` expression for LE3. */
  readonly text: string;
}

const gameOfRef = (ref: string): Game => `le${ref.slice(2, 3)}` as Game;

/** Load and check a change set for one game against the content. */
export function loadChangeSet(file: string, content: Content): ChangeSet {
  const where = path.basename(file);
  const parts = loadChangeSetParts(file, content);
  if (parts.length === 0) {
    throw new CompileError(`${where}: nothing to compile: it has only a content: block`);
  }
  if (parts.length > 1) {
    throw new CompileError(
      `${where}: changes for more than one game (${parts.map((p) => p.game).join(', ')})`,
    );
  }
  return parts[0]!;
}

/**
 * Load and check a change set against the content, split by game: one part per game it
 * changes, in game order. An overlay with only a `content:` block has none.
 */
export function loadChangeSetParts(file: string, content: Content): ChangeSet[] {
  const where = path.basename(file);
  let raw: unknown;
  try {
    raw = parseYaml(fs.readFileSync(overlayMainFile(file), 'utf8'));
  } catch (e) {
    throw new CompileError(`${where}: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new CompileError(`${where}: expected a mapping with conditions: or transitions:`);
  }
  const obj = raw as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (
      !['conditions', 'transitions', 'emails', 'conversations', 'force', 'content'].includes(key)
    ) {
      throw new CompileError(`${where}: unknown key ${key}`);
    }
  }
  const force = obj.force ?? false;
  if (typeof force !== 'boolean') throw new CompileError(`${where}: force must be true or false`);
  const conds = obj.conditions ?? {};
  if (typeof conds !== 'object' || conds === null || Array.isArray(conds)) {
    throw new CompileError(`${where}: conditions must be a mapping of condition names`);
  }

  const conditions: { name: string; code: string | null }[] = [];
  const games = new Set<Game>();
  for (const [name, spec] of Object.entries(conds as Record<string, unknown>)) {
    const decl = content.conditions.get(name);
    if (decl === undefined) throw new CompileError(`${where}: unknown condition ${name}`);
    if (decl.ref === null) {
      throw new CompileError(
        `${where}: ${name} isn't lifted (no ref), so it has no conditional to replace`,
      );
    }
    games.add(gameOfRef(decl.ref));
    let code: string | null = null;
    if (spec !== null && spec !== undefined) {
      if (typeof spec !== 'object' || Array.isArray(spec)) {
        throw new CompileError(`${where}: ${name} must be a mapping (code:), or {}`);
      }
      const s = spec as Record<string, unknown>;
      for (const key of Object.keys(s)) {
        if (key !== 'code') throw new CompileError(`${where}: ${name}: unknown key ${key}`);
      }
      if (s.code !== undefined) {
        if (typeof s.code !== 'string') {
          throw new CompileError(`${where}: ${name}: code must be a string`);
        }
        code = s.code;
      }
    }
    conditions.push({ name, code });
  }
  const transitions =
    obj.transitions === undefined ? [] : parseTransitionChanges(obj.transitions, where);
  for (const t of transitions) games.add(gameOfRef(t.ref));
  const emails = obj.emails === undefined ? [] : loadEmails(obj.emails, where, content);
  for (const e of emails) {
    games.add('le3');
    if (!conditions.some((c) => c.name === e.condition)) {
      conditions.push({ name: e.condition, code: null });
    }
  }
  const conversations =
    obj.conversations === undefined
      ? []
      : loadConversations(obj.conversations, where, content, overlayName(file));
  for (const c of conversations) {
    games.add('le3');
    for (const name of [c.condition, ...c.checked]) {
      if (!conditions.some((x) => x.name === name)) conditions.push({ name, code: null });
    }
  }
  const tlkIds = [
    ...emails.flatMap((e) => [e.titleId, e.bodyId]),
    ...conversations.flatMap((c) => [
      ...c.strings.map((x) => x.id),
      ...(c.silent === null ? [] : [c.silent]),
    ]),
  ];
  if (new Set(tlkIds).size !== tlkIds.length) {
    throw new CompileError(`${where}: the emails and conversations use a TLK id twice`);
  }
  const once = (what: string, values: readonly (number | string)[]): void => {
    const seen = new Set<number | string>();
    for (const v of values) {
      if (seen.has(v)) throw new CompileError(`${where}: two conversations share ${what} ${v}`);
      seen.add(v);
    }
  };
  if (conversations.length > 1) {
    once(
      'the package',
      conversations.map((c) => c.graph.package),
    );
    once(
      'the res ref',
      conversations.map((c) => c.graph.resRefId),
    );
    once(
      'the node id',
      conversations.flatMap((c) => [...c.graph.entries, ...c.graph.replies].map((n) => n.id)),
    );
    once(
      'the bool',
      conversations.flatMap((c) => {
        const g = c.graph;
        const d = g.diagnostics;
        return [
          g.played,
          ...(d === null ? [] : [d.out, d.failed, d.preloadDone]),
          ...[...g.entries, ...g.replies].flatMap((n) => (n.sets === null ? [] : [n.sets])),
        ];
      }),
    );
    once(
      'the transition',
      conversations.flatMap((c) => c.transitions.map((t) => t.id)),
    );
  }
  if (conditions.length === 0 && transitions.length === 0) {
    if (hasContentBlock(file)) return [];
    throw new CompileError(`${where}: no conditions, transitions, emails or conversations`);
  }
  const gameOfCondition = (name: string): Game => gameOfRef(content.conditions.get(name)!.ref!);
  return [...games].sort().map((game) => ({
    name: overlayName(file),
    game,
    force,
    conditions   : conditions.filter((c) => gameOfCondition(c.name) === game),
    transitions  : transitions.filter((t) => gameOfRef(t.ref) === game),
    emails       : game === 'le3' ? emails : [],
    conversations: game === 'le3' ? conversations : [],
  }));
}

/** One id a change set uses, and what for (for error messages). */
export interface UsedId {
  readonly game: string;
  readonly kind: AllocationKind;
  readonly id: number;
  readonly what: string;
}

/**
 * Every mod-owned id the change set uses, including the derived ones: a conversation's
 * node ids, string runs and diagnostic bools, counted from its scene. Game ids are left out.
 */
export function usedIds(changes: ChangeSet, content: Content): UsedId[] {
  const out: UsedId[] = [];
  const game = `me${changes.game.slice(2)}`;
  const plot = (ref: string | null, what: string): void => {
    if (ref === null || !isModRef(content, ref)) return;
    const [g, kind, id] = ref.split('.') as [string, string, string];
    out.push({
      game: g,
      kind: kind === 'cond' || kind === 'trans' ? kind : 'state',
      id  : Number(id),
      what,
    });
  };
  const add = (kind: AllocationKind, id: number | null | undefined, what: string): void => {
    if (id === null || id === undefined) return;
    if (kind === 'state' || kind === 'cond' || kind === 'trans') {
      plot(`${game}.${kind === 'state' ? 'int' : kind}.${id}`, what);
    } else {
      out.push({ game, kind, id, what });
    }
  };
  for (const c of changes.conditions) {
    plot(content.conditions.get(c.name)?.ref ?? null, `condition ${c.name}`);
  }
  for (const t of changes.transitions) plot(t.ref, `transition ${t.ref}`);
  for (const e of changes.emails) {
    add('tlk', e.titleId, `${e.storylet}'s title`);
    add('tlk', e.bodyId, `${e.storylet}'s body`);
    add('cond', e.sendId, `${e.storylet}'s send conditional`);
    add('state', e.stateId, `${e.storylet}'s mail state`);
  }
  for (const c of changes.conversations) {
    const g = c.graph;
    const w = c.storylet;
    add('res_ref', g.resRefId, `${w}'s res ref`);
    add('cond', g.conditional, `${w}'s start conditional`);
    add('state', g.played, `${w}'s played bool`);
    if (g.diagnostics !== null) {
      add('state', g.diagnostics.out, `${w}'s diagnostics`);
      add('state', g.diagnostics.failed, `${w}'s diagnostics`);
      add('state', g.diagnostics.preloadDone, `${w}'s diagnostics`);
    }
    const check = (k: GraphCheck | null, what: string): void => {
      if (k === null) return;
      if ('conditional' in k) add('cond', k.conditional, what);
      else add('state', k.bool, what);
    };
    for (const e of g.entries) {
      add('node_ids', e.id, `${w}'s entry ${e.id}`);
      add('tlk', e.text, `${w}'s entry ${e.id} text`);
      add('state', e.sets, `${w}'s entry ${e.id} bool`);
      add('trans', e.transition, `${w}'s entry ${e.id} transition`);
      check(e.check, `${w}'s entry ${e.id} check`);
      for (const r of e.replies) add('tlk', r.paraphrase, `${w}'s paraphrase`);
    }
    for (const r of g.replies) {
      add('node_ids', r.id, `${w}'s reply ${r.id}`);
      add('tlk', r.text, `${w}'s reply ${r.id} text`);
      add('state', r.sets, `${w}'s reply ${r.id} bool`);
      add('trans', r.transition, `${w}'s reply ${r.id} transition`);
      check(r.check, `${w}'s reply ${r.id} check`);
    }
    for (const s of c.strings) add('tlk', s.id, `${w}'s string`);
    add('tlk', c.silent, `${w}'s silent paraphrase`);
    for (const t of c.transitions) {
      add('trans', t.id, `${w}'s new transition`);
      for (const el of t.elements) {
        if (['bool', 'int', 'float'].includes(el.type) && typeof el['id'] === 'number') {
          add('state', el['id'], `${w}'s transition ${t.id} write`);
        }
      }
    }
  }
  return out;
}

/**
 * Ids the change set uses that the ledger (`allocations:` in the content) doesn't give it,
 * and packages it builds that the ledger doesn't reserve for it. Includes the mod-owned
 * variables and conditions its own `content:` declares.
 */
export function allocationErrors(changes: ChangeSet, content: Content): string[] {
  const out: string[] = [];
  const name = changes.name;
  const ours = (source: string): boolean =>
    source === `${name}: content` || source.startsWith(`${name}/`);
  const used = usedIds(changes, content);
  for (const v of content.vars.values()) {
    if (ours(v.source) && isModRef(content, v.ref)) {
      const [g, kind, id] = v.ref.split('.') as [string, string, string];
      used.push({
        game: g,
        kind: kind === 'cond' || kind === 'trans' ? kind : 'state',
        id  : Number(id),
        what: `var ${v.name}`,
      });
    }
  }
  for (const c of content.conditions.values()) {
    if (ours(c.source) && c.ref !== null && isModRef(content, c.ref)) {
      used.push({
        game: c.ref.split('.')[0]!,
        kind: 'cond',
        id  : Number(c.ref.split('.')[2]),
        what: `condition ${c.name}`,
      });
    }
  }
  const seen = new Set<string>();
  for (const u of used) {
    const key = `${u.game}.${u.kind}.${u.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (!allocatedTo(content, name, u.game, u.kind, u.id)) {
      out.push(
        `${name}: ${u.what} uses ${u.game} ${u.kind} ${u.id}, which the ledger doesn't give ${name}`,
      );
    }
  }
  for (const c of changes.conversations) {
    const owner = content.packages.get(c.graph.package);
    if (owner !== name) {
      out.push(
        `${name}: package ${c.graph.package} ${owner === undefined ? "isn't reserved in the ledger" : `is ${owner}'s`}`,
      );
    }
  }
  return out;
}

/** What `storylet validate --overlay` adds to the merged content's own report. */
export interface OverlayReport {
  readonly errors: string[];
  readonly info: string[];
}

/**
 * The change-set checks for an overlay, on the merged content: its keys load, the ledger
 * gives it every id it uses, and each changed transition agrees with the effects bound to
 * it (which needs the game's export; skipped without one).
 */
export function overlayChecks(
  file: string,
  content: Content,
  canonical: (ref: string) => string,
  dataFor: (game: Game) => GameData | null,
): OverlayReport {
  const rep: OverlayReport = { errors: [], info: [] };
  let parts: ChangeSet[];
  try {
    parts = loadChangeSetParts(file, content);
  } catch (e) {
    if (!(e instanceof CompileError)) throw e;
    rep.errors.push(e.message);
    return rep;
  }
  if (parts.length === 0) rep.info.push('content only: nothing to compile');
  for (const changes of parts) {
    for (const e of allocationErrors(changes, content)) {
      if (!rep.errors.includes(e)) rep.errors.push(e);
    }
    transitionChecks(changes, content, canonical, dataFor, rep);
  }
  return rep;
}

/** Each changed transition against the content bound to it (`overlayChecks`). */
function transitionChecks(
  changes: ChangeSet,
  content: Content,
  canonical: (ref: string) => string,
  dataFor: (game: Game) => GameData | null,
  rep: OverlayReport,
): void {
  if (changes.transitions.length > 0) {
    const data = dataFor(changes.game);
    if (data === null) {
      rep.info.push(`transitions against effects: skipped, no ${changes.game} game export`);
    } else {
      try {
        const compiled = compileTransitions(
          changes.transitions,
          changes.game,
          changes.force,
          content,
          canonical,
          data,
        );
        const prefix = `me${changes.game.slice(2)}`;
        const modelled = new Set([...content.byRef.keys()].map(canonical));
        for (const t of compiled) {
          // The writes the change set changes or adds, to variables the content models: each
          // bound node must make them too, or the simulation can't see them. A write to a
          // variable no content binds can't change anything the simulation reads.
          const change = changes.transitions.find((c) => c.ref === t.ref)!;
          const changed = new Set<string>();
          for (const e of change.effects) {
            const ref = canonical(`${prefix}.${e.type}.${e.id}`);
            if (modelled.has(ref)) changed.add(ref);
            else {
              rep.info.push(
                `${t.ref} writes ${ref}, which no content variable binds: not simulated`,
              );
            }
          }
          for (const r of t.after) {
            for (const b of r.bindings) {
              for (const el of b.elements ?? []) {
                const mine = el.write.ref !== null && changed.has(el.write.ref);
                if (el.verdict === 'different' || (mine && el.verdict !== 'same')) {
                  rep.errors.push(
                    `${changes.name}: ${t.ref} as changed writes ${el.write.ref ?? '?'} (${el.verdict}) in ${b.node}, which is bound to it; make that node's effects match in content:`,
                  );
                }
              }
            }
          }
        }
      } catch (e) {
        if (!(e instanceof CompileError)) throw e;
        rep.errors.push(e.message);
      }
    }
  }
}

/**
 * Where an overlay's `content:` operation goes: into the mod, into the simulation only (no
 * compile path yet), or nowhere either side runs (a description).
 */
export type Reach = 'compiled' | 'simulated' | 'description';

/** One operation of an overlay's `content:`, and where it goes. */
export interface ContentOperation {
  readonly what: string;
  readonly reach: Reach;
  readonly why: string;
}

/** Storylet keys that change nothing the game or the simulation runs. */
const DOC_ONLY = new Set(['base', 'title', 'summary', 'notes', 'evidence', 'tags']);
const NO_PATH =
  "no compile path for a storylet's requires and effects yet (graph compile plan, steps 8 and 9)";

/**
 * Every operation in an overlay's `content:`, with where it goes and why. Nothing is dropped silently: a large overlay is simulated before all of
 * it can be compiled.
 */
export function contentOperations(file: string, parts: readonly ChangeSet[]): ContentOperation[] {
  const out: ContentOperation[] = [];
  const scenes = new Map<string, string>();
  for (const p of parts) {
    for (const e of p.emails) scenes.set(e.storylet, 'as an email');
    for (const c of p.conversations) scenes.set(c.storylet, 'as a conversation');
  }
  const compiledConditions = new Set(parts.flatMap((p) => p.conditions.map((c) => c.name)));
  const isMap = (v: unknown): v is Record<string, unknown> =>
    typeof v === 'object' && v !== null && !Array.isArray(v);
  for (const [, doc] of overlayDocs(file)) {
    for (const raw of expand(doc['storylets'], 'storylets', [])) {
      if (!isMap(raw) || raw['id'] === undefined) continue;
      const id = String(raw['id']);
      const how = scenes.get(id);
      out.push({
        what : `new storylet ${id}`,
        reach: how === undefined ? 'simulated' : 'compiled',
        why  : how ?? NO_PATH,
      });
    }
    if (isMap(doc['conditions'])) {
      for (const name of Object.keys(doc['conditions'])) {
        const on = compiledConditions.has(name);
        out.push({
          what : `new condition ${name}`,
          reach: on ? 'compiled' : 'simulated',
          why  : on ? 'into its conditional' : 'nothing in the change set compiles it',
        });
      }
    }
    if (isMap(doc['edit'])) {
      for (const [id, spec] of Object.entries(doc['edit'])) {
        const keys = isMap(spec) ? Object.keys(spec) : [];
        const docOnly = keys.every((k) => DOC_ONLY.has(k));
        out.push({
          what : `edit ${id} (${keys.filter((k) => k !== 'base').join(', ')})`,
          reach: docOnly ? 'description' : 'simulated',
          why  : docOnly ? 'changes only its description' : NO_PATH,
        });
      }
    }
    if (isMap(doc['edit_conditions'])) {
      for (const name of Object.keys(doc['edit_conditions'])) {
        out.push({
          what : `edit condition ${name}`,
          reach: 'simulated',
          why  : "it isn't lifted, so the game has no conditional to replace",
        });
      }
    }
    if (Array.isArray(doc['remove'])) {
      for (const r of doc['remove'] as unknown[]) {
        const id = isMap(r) ? String(r['id']) : String(r);
        out.push({ what: `remove ${id}`, reach: 'simulated', why: NO_PATH });
      }
    }
  }
  return out;
}

/** `emails:`: each storylet's email, from its scene, requires and effects. */
function loadEmails(raw: unknown, where: string, content: Content): EmailChange[] {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new CompileError(`${where}: emails must be a mapping of storylet ids`);
  }
  const tlk = content.modRanges.get('me3')?.tlk ?? null;
  if (tlk === null) {
    throw new CompileError(`${where}: emails need a tlk range in me3's mod_ids`);
  }
  const used = new Set<number>();
  const out: EmailChange[] = [];
  for (const [sid, spec] of Object.entries(raw as Record<string, unknown>)) {
    const at = `${where}: ${sid}`;
    const st = content.storylets.get(sid);
    if (st === undefined) throw new CompileError(`${at}: unknown storylet`);
    if (st.scene === null || !('email' in st.scene)) {
      throw new CompileError(`${at}: the storylet has no email scene`);
    }
    const email = st.scene.email;
    if (typeof spec !== 'object' || spec === null || Array.isArray(spec)) {
      throw new CompileError(`${at}: must be a mapping {title, body} of TLK ids`);
    }
    const s = spec as Record<string, unknown>;
    for (const key of Object.keys(s)) {
      if (key !== 'title' && key !== 'body') throw new CompileError(`${at}: unknown key ${key}`);
    }
    const tlkId = (key: string): number => {
      const v = s[key];
      if (typeof v !== 'number' || !Number.isInteger(v) || v < tlk[0] || v > tlk[1]) {
        throw new CompileError(`${at}: ${key} must be a TLK id in ${tlk[0]}-${tlk[1]}`);
      }
      if (used.has(v)) throw new CompileError(`${at}: TLK id ${v} is used twice`);
      used.add(v);
      return v;
    };

    // Sent when one mod-owned condition holds.
    const req = st.requires;
    const cond = req.op === 'name' ? content.conditions.get(req.name) : undefined;
    if (cond === undefined || cond.ref === null || !isModRef(content, cond.ref)) {
      throw new CompileError(
        `${at}: an email's storylet must require exactly one condition bound to a mod-owned conditional`,
      );
    }
    // Its state: one mod-owned int the storylet sets to 1.
    const states = st.effects.filter((e) => {
      const v = content.vars.get(e.target);
      return (
        v !== undefined &&
        v.type === 'int' &&
        isModRef(content, v.ref) &&
        e.op === '=' &&
        e.expr.op === 'lit' &&
        e.expr.value === 1
      );
    });
    if (states.length !== 1) {
      throw new CompileError(
        `${at}: an email's storylet must set exactly one mod-owned int to 1, its mail state`,
      );
    }
    const stateRef = content.vars.get(states[0]!.target)!.ref;
    out.push({
      storylet : sid,
      title    : email.title,
      body     : email.body,
      titleId  : tlkId('title'),
      bodyId   : tlkId('body'),
      condition: cond.name,
      sendId   : Number(cond.ref.split('.')[2]),
      stateId  : Number(stateRef.split('.')[2]),
    });
  }
  return out;
}

/** A game's plot ids, and canonical refs: the catalog's, or invented ones in tests. */
export interface PlotIds {
  ids(game: Game): IdMap;
  canonical(ref: string): string;
}

export function catalogPlotIds(catalog: Catalog): PlotIds {
  return {
    ids      : (game) => catalogIdMap(catalog, `me${game.slice(2)}`),
    canonical: (ref) => catalog.canonical(ref),
  };
}

/** Compile a change set into its game's dialect. */
export function compileChangeSet(
  changes: ChangeSet,
  content: Content,
  plot: PlotIds,
  data: GameData | null,
): Compiled[] {
  const ids = plot.ids(changes.game);
  const canonical = (r: string): string => plot.canonical(r);
  const out: Compiled[] = [];
  for (const c of changes.conditions) {
    const decl = content.conditions.get(c.name)!;
    const id = Number(decl.ref!.split('.')[2]);

    // The game's own code, to emit unchanged conditions from and to check the content against.
    const def = data?.conditional(id);
    let theirs: Tree | null = null;
    if ((def?.text ?? null) !== null) theirs = parseGameText(changes.game, def!.text!, ids);

    let tree: Tree;
    const mod = isModRef(content, decl.ref!);
    if (c.code === null && mod) {
      // A mod's own conditional: the content's code is all there is.
      tree = fromExpr(decl.code, canonical);
    } else if (c.code === null) {
      if (theirs === null) {
        throw new CompileError(
          `${c.name} is unchanged, which compiles from the game's own code: export ${changes.game} first (docs/gamedata.md)`,
        );
      }
      tree = theirs;
    } else {
      if (theirs !== null && !changes.force) {
        const mine = fromExpr(decl.code, canonical);
        const v = compare(mine, theirs).verdict;
        if (v === 'different') {
          throw new CompileError(
            `${c.name}: the content's code differs from the game's (meplot lifted); set force: true to compile over it`,
          );
        }
      }
      let node;
      try {
        node = parse(c.code);
      } catch (e) {
        if (!(e instanceof ExprError)) throw e;
        throw new CompileError(`${c.name}: ${e.message}`);
      }
      tree = fromExpr(node, canonical);
    }
    const text =
      changes.game === 'le3' ? le3.emitConditional(tree, ids) : unreal.emitFunction(id, tree, ids);
    out.push({ name: c.name, id, changed: c.code !== null || mod, text });
  }
  return out;
}

/** The DLC folder name a change set's mod uses. */
export function modFolder(changes: ChangeSet): string {
  return `DLC_MOD_${changes.name.replace(/[^A-Za-z0-9]/g, '')}`;
}

/** Write a compiled change set's mod sources into `dir`. Returns the files written. */
export function writeModSources(
  changes: ChangeSet,
  compiled: readonly Compiled[],
  dir: string,
  transitions: readonly CompiledTransition[] = [],
  baseMapSha256: string | null = null,
): string[] {
  fs.mkdirSync(dir, { recursive: true });
  const written: string[] = [];
  const write = (name: string, text: string): void => {
    fs.writeFileSync(path.join(dir, name), text, 'utf8');
    written.push(name);
  };
  const folder = modFolder(changes);
  const lines = [
    `Mod sources for change set ${changes.name} (${changes.game}), from \`pnpm storylet compile\`.`,
    '',
    'These files hold BioWare code with our changes: keep them local.',
    '',
  ];
  if (transitions.length > 0) {
    const input = transitions.map((t) => ({ id: t.id, elements: t.input }));
    write('transitions-input.json', JSON.stringify(input, null, 2) + '\n');
    const { package: pkg, route } = BASE_MAP[changes.game];
    const hash =
      baseMapSha256 ?? `<the ${changes.game} export manifest has no hash for it: re-export first>`;
    const dirName = { le1: 'ME1', le2: 'ME2', le3: 'ME3' }[changes.game];
    lines.push(
      'Transitions changed, with every caller (each one runs the changed version):',
      ...transitions.flatMap((t) => [
        `  ${t.ref}: ${t.callers.length} caller${t.callers.length === 1 ? '' : 's'}`,
        ...t.callers.map(
          (c) =>
            `    ${c.context.padEnd(12)} ${c.file}${c.argument === null ? '' : `  (argument ${c.argument})`}`,
        ),
      ]),
      '',
      `Build the copy of ${pkg} with me-gamedata-export (docs/gamedata.md):`,
      `  GameDataExport override-transitions ${changes.game} <${dirName} game dir> transitions-input.json CookedPCConsole --vanilla-sha256 ${hash}`,
      '',
      ...(route === 'dlc'
        ? [
            `Then put CookedPCConsole/${pkg} in the CookedPCConsole folder of a starter-kit DLC`,
            `mod named ${folder}${changes.game === 'le3' ? ' (mount priority above 4000)' : ''} and install it with Mod Manager.`,
            ...(changes.game === 'le1'
              ? ["LE1 mounts DLC mods through Mod Manager's autoloader ASI."]
              : []),
          ]
        : [
            `Then ship CookedPCConsole/${pkg} in a Mod Manager mod's basegame job, replacing`,
            `BioGame/CookedPCConsole/${pkg}. A copy in a DLC mod is ignored. Only the English`,
            'startup file is changed: a game set to another language loads its own Startup_<lang>.pcc.',
          ]),
      'The copy holds the whole base transition map, so install only one transition-changing',
      'mod at a time: put changes that belong together in one change set.',
      '',
    );
  }
  if (compiled.length === 0) {
    write('README.txt', lines.join('\n') + '\n');
    return written;
  }
  const input = compiled.map((c) => ({ id: c.id, text: c.text }));
  write('compile-input.json', JSON.stringify(input, null, 2) + '\n');
  lines.push(
    'Conditions:',
    ...compiled.map((c) => `  ${c.changed ? 'changed  ' : 'unchanged'} ${c.id}  ${c.name}`),
    '',
  );
  if (changes.game === 'le3') {
    lines.push(
      'Build the .cnd with me-gamedata-export (docs/gamedata.md):',
      `  GameDataExport compile le3 <ME3 game dir> compile-input.json compile-output.json --write-cnd Conditionals${folder}.cnd`,
      '',
      `Then put Conditionals${folder}.cnd in the CookedPCConsole folder of a starter-kit DLC mod named`,
      `${folder} (ME3Tweaks Mod Manager, no add-ins, mount priority above 4000) and install it with`,
      'Mod Manager. Restart the game after installing.',
    );
    const strings = [
      ...changes.emails.flatMap((e) => [
        { id: e.titleId, text: e.title },
        { id: e.bodyId, text: e.body },
      ]),
      ...changes.conversations.flatMap((c) => c.strings),
    ];
    if (strings.length > 0) write('tlk-strings.xml', tlkStrings(strings));
    const top = Math.max(
      ...strings.map((x) => x.id),
      ...changes.conversations.flatMap((c) => (c.silent === null ? [] : [c.silent])),
    );
    if (changes.emails.length > 0) {
      write('bioui-maillist.xml', emailMailList(changes.emails));
      lines.push(
        '',
        'Emails (the Normandy terminal):',
        ...changes.emails.map(
          (e) =>
            `  ${e.storylet}: sent by ${e.sendId} (${e.condition}), state in int ${e.stateId}, strings ${e.titleId} and ${e.bodyId}`,
        ),
        '',
        `Create the starter-kit mod with an Internal Name TLK ID above ${top} and below 134217724`,
        '(2^27 - 4). In LE3, strings after that id are split into male and female versions; the',
        'kit writes its own entries at that id and the three after it; and the game finds no',
        'string at or above 2^27. Then, before installing, add the strings to its TLKs and',
        'the mail-list entries to its Coalesced file with me-gamedata-export:',
        `  GameDataExport add-emails <mod folder>\\${folder}\\CookedPCConsole tlk-strings.xml bioui-maillist.xml`,
        '(By hand: drag each .tlk and the Default_*.bin onto Mod Manager to decompile them, put',
        'tlk-strings.xml\'s lines in the TLK\'s Male section above the final "Female" entry, merge',
        "bioui-maillist.xml's section into BioUI.xml, and drag the .xml files back to recompile.)",
        'The game sends an email when the Normandy goes live and when mail is opened at the',
        'private terminal, if its int is 0 and its conditional holds; it sets the int to 1.',
      );
    }
    const convs = changes.conversations;
    for (const c of convs) {
      const gendered = c.strings.find((x) => x.female !== null);
      if (gendered !== undefined) {
        throw new CompileError(
          `${c.storylet}: string ${gendered.id} has male and female text, which needs the TLK's female section; the editor's TLK writer will write it, and until it can, give one text`,
        );
      }
    }
    if (convs.length > 0) {
      // The graph is the level editor's input; the version 1 spec, when one conversation fits
      // it, is add-conversation's.
      const only = convs.length === 1 ? convs[0]!.spec : null;
      write(
        'conversation-graph.json',
        JSON.stringify(graphFile(convs.map((c) => c.graph)), null, 2) + '\n',
      );
      if (only !== null) write('conversation-spec.json', JSON.stringify(only, null, 2) + '\n');
      const newTransitions = convs.flatMap((c) => c.transitions);
      if (newTransitions.length > 0) {
        const input = newTransitions.map((t) => ({ id: t.id, elements: t.elements }));
        write('new-transitions-input.json', JSON.stringify(input, null, 2) + '\n');
      }
      for (const c of convs) lines.push('', ...conversationLines(c));
      for (const w of sharedStarts(convs)) lines.push('', `Warning: ${w}`);
      const levels = [...new Set(convs.map((c) => c.graph.host.level))];
      lines.push(
        '',
        `Create the starter-kit mod with an Internal Name TLK ID above ${top} and below 134217724.`,
        ...(newTransitions.length === 0
          ? []
          : [
              'Give it the "Add PlotManager data" add-in: a startup package with the mod\'s own',
              'transition map. The add-in writes an empty Conditionals .cnd, so copy ours in after it.',
            ]),
        `Then add the strings to its TLKs, and build the level file${levels.length === 1 ? '' : 's'} into its CookedPCConsole:`,
        `  GameDataExport add-strings <mod folder>\\${folder}\\CookedPCConsole tlk-strings.xml`,
        ...(only !== null
          ? [
              `  melevel add-conversation conversation-spec.json <mod folder>\\${folder}\\CookedPCConsole --game <ME3 game dir>`,
            ]
          : [
              `  melevel build-conversations conversation-graph.json <mod folder>\\${folder}\\CookedPCConsole --game <ME3 game dir>`,
              convs.length === 1
                ? `(from the graph file: the conversation doesn't fit the version 1 spec, since ${specMisfit(convs[0]!.graph)})`
                : '(from the graph file: a change set with several conversations has no version 1 spec)',
            ]),
        ...(newTransitions.length === 0
          ? []
          : [
              'and write the new transitions into its startup package:',
              `  GameDataExport write-transitions le3 <ME3 game dir> new-transitions-input.json <mod folder>\\${folder}\\CookedPCConsole\\Startup_${folder.slice(4)}_INT.pcc`,
            ]),
        levels.length === 1
          ? "The level file replaces the host's, so install only one mod that overrides it."
          : "Each level file replaces the host's, so install only one mod that overrides it.",
      );
    }
  } else {
    write('PlotManagerUpdate.pmu', compiled.map((c) => c.text).join('\n') + '\n');
    lines.push(
      'Check the functions compile, and see which match the game, with me-gamedata-export:',
      `  GameDataExport compile ${changes.game} <game dir> compile-input.json compile-output.json`,
      '',
      'Then put PlotManagerUpdate.pmu in the CookedPCConsole folder of a starter-kit DLC mod named',
      `${folder} (ME3Tweaks Mod Manager, no add-ins) and install it with Mod Manager, which`,
      "compiles it into the game's PlotManager.pcc (Plot Manager Sync).",
    );
  }
  write('README.txt', lines.join('\n') + '\n');
  return written;
}

/**
 * A warning for each place two or more of the change set's conversations start. The game
 * plays one per interaction, and when several conditionals hold, the earliest in
 * `conversations:` wins (the level editor builds the splices so in both modes).
 */
export function sharedStarts(conversations: readonly ConversationChange[]): string[] {
  const at = new Map<string, ConversationChange[]>();
  for (const c of conversations) {
    const h = c.graph.host;
    const where = h.beforeStart
      ? `${h.level}, sequence ${h.sequence}, in front of the start of ${h.startLike}`
      : `${h.level}, sequence ${h.sequence}, after conditional ${h.after}'s ${h.afterOutput} output`;
    at.set(where, [...(at.get(where) ?? []), c]);
  }
  return [...at]
    .filter(([, cs]) => cs.length > 1)
    .map(([where, cs]) => {
      const [first, ...rest] = cs.map((c) => c.storylet);
      return `${cs.map((c) => c.storylet).join(' and ')} start at the same place (${where}). If more than one conditional holds, ${first} plays, as the earliest in conversations:; ${rest.join(' and ')} play${rest.length === 1 ? 's' : ''} on a later visit if ${rest.length === 1 ? 'its conditional still holds' : 'their conditionals still hold'}.`;
    });
}

/** A conversation's lines in the README: what it is, where it starts, what it sets. */
function conversationLines(c: ConversationChange): string[] {
  const g = c.graph;
  const h = g.host;
  const sets = g.replies.flatMap((r) => (r.sets === null ? [] : [r.sets]));
  const from = h.beforeStart
    ? `in front of the start of ${h.startLike}`
    : `from ${h.after}'s ${h.afterOutput} output`;
  return [
    `Conversation (${c.storylet}${c.followOns.length ? `, with ${c.followOns.join(', ')}` : ''}):`,
    `  ${g.package}.${g.name}: ${g.entries.length} entries, ${g.replies.length} replies, strings ${c.strings[0]!.id}-${c.strings.at(-1)!.id}`,
    ...(c.silent === null
      ? []
      : [
          `  ${c.silent}: the text of silent entries and of lines that show no wheel; keep it out of every TLK`,
        ]),
    `  started in ${h.level}, sequence ${h.sequence}, ${from} when ${g.conditional} (${c.condition}) holds`,
    `  sets ${g.played} before it starts; its replies set ${sets.join(', ')}`,
    ...c.transitions.map(
      (t) =>
        `  choice ${t.choice}'s reply runs the new transition ${t.id} (${t.elements.length} element${t.elements.length === 1 ? '' : 's'})`,
    ),
    ...(g.diagnostics === null
      ? []
      : [
          `  diagnostics: Out sets ${g.diagnostics.out}, Failed ${g.diagnostics.failed}, PreLoad Done ${g.diagnostics.preloadDone}`,
        ]),
  ];
}

/** Text for an XML element or attribute. */
function xmlText(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Strings, as lines for the Male section of a decompiled TLK XML file. */
export function tlkStrings(strings: readonly { id: number; text: string }[]): string {
  return strings.map((x) => `<String id="${x.id}">${xmlText(x.text)}</String>`).join('\n') + '\n';
}

/** The emails' Normandy mail-list entries, as a section of a DLC's BioUI.xml. */
export function emailMailList(emails: readonly EmailChange[]): string {
  return [
    '<Section name="sfxgamecontent.sfxguidata_mail_normandy">',
    '  <Property name="maillist">',
    ...emails.map(
      (e) =>
        `    <Value type="3">(MailTitle=${e.titleId}, MailBody=${e.bodyId}, MailStatePlot=${e.stateId}, SendConditional=${e.sendId}, SmallImage="")</Value>`,
    ),
    '  </Property>',
    '</Section>',
    '',
  ].join('\n');
}
