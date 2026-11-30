/**
 * `conversations:` in a change set: a storylet with a conversation scene, compiled into the
 * spec the level editor's `melevel add-conversation` builds from, and its TLK strings.
 *
 *     conversations:
 *       me3.scenes.tali_after_peace:
 *         package: talitalks_D          # the new conversation's package; the conversation is
 *                                       # talitalks_dlg
 *         res_ref: 90010                # its m_nResRefID
 *         node_ids: 9001100             # optional: the first node id (see below)
 *         strings: 61250010             # optional: the first TLK id; the rest follow, in
 *                                       # scene order, then one no TLK holds (Shepard's
 *                                       # lines' paraphrase)
 *         diagnostics: {out: 30004, failed: 30005, preload_done: 30006, nodes: 30007}   # optional
 *         transitions: {home: 9000}     # optional: choices whose effects run a new transition
 *         host:                         # where it starts (paths under BioGame)
 *           level: DLC/DLC_EXP_Pack001/CookedPCConsole/BioD_Nor_405Engineering.pcc
 *           template: DLC/DLC_EXP_Pack001/CookedPCConsole/BioD_Nor_405Engineering_LOC_INT.pcc
 *           conversation: norhen_tali_relationship2_d_D.norhen_tali_relationship2_d_dlg
 *           sequence: Tali
 *           after: {conditional: 847, output: 'False'}   # or before_start: true
 *           start_like: norhen_tali_relationship2_d_dlg
 *           stage: copy                 # optional: copy (start_like's speakers, stage and
 *                                       # marks) or owner (only its owner)
 *
 * - String and node ids come in order from the overlay's `tlk` and `node_ids` allocations,
 *   across its ranges as the ledger lists them, from `strings` and `node_ids` or, without
 *   them, from the first id. A graph that fits the version 1 spec keeps that spec's layout:
 *   entries from the first node id +1, replies from +101. Other graphs number entries, then
 *   replies, straight through.
 * - The start is spliced onto `after`'s output, or with `before_start` in front of
 *   `start_like`'s start: every link into it goes to our check, and our start's Out and
 *   Failed then lead where its Out leads, so the host's cleanup runs after ours.
 * - The storylet requires exactly one mod-owned condition: the check spliced onto the host's
 *   conditional output. It is compiled with the change set's conditions.
 * - The storylet's effects set exactly one mod-owned bool to true: the played bool, which
 *   the start sets before it starts the conversation. Each choice's effects set exactly one
 *   other mod-owned bool to true, which its reply's node sets; or, for a choice named in
 *   `transitions:`, they compile into a new transition with that id (in `mod_ids`' trans
 *   range), which the reply's node runs. Each such effect sets a plot variable to a
 *   constant or adds one to it, in the forms a transition change takes.
 * - Diagnostics are bools the start's Out, Failed and PreLoad Done outputs set, so a plot
 *   log shows how far it got; and, with `nodes`, one bool per line that sets none (each
 *   spoken entry, then each standard reply that sets none: Shepard's lines, investigate
 *   replies, and choices that run a transition), from that id, so the log times every line.
 *   They must be mod-owned and bound to no variable.
 * - The structure is BioWare's, as the 7b probes found it: the owner's lines are entries,
 *   skippable. An unvoiced skippable line waits to be skipped unless it is also a
 *   non-text line, so the level editor's graph writer sets bNonTextLine on every skippable
 *   spoken entry; the line then ends after its InterpData and can be skipped. A
 *   Shepard line between two of them is the entry's only reply, a standard one whose
 *   paraphrase no TLK holds, so no wheel shows and the line plays. (An auto-continue reply
 *   is a silent pass-through: the game never plays its line.) The last opening entry
 *   carries the wheel, and each choice's reply leads on to its lines, the last of which
 *   ends the conversation. An investigate reply's last entry carries the wheel's links
 *   again, as vanilla's do. A line lasts its InterpData, which is set from its length.
 */
import type { TransitionElement } from '../../meplot/gamedata.ts';
import type { Node } from '../expr.ts';
import { IN_PARTY_PATH, textForms, variantsOf } from '../model.ts';
import type {
  Content,
  ConversationScene,
  ConversationSpeaker,
  ConversationStep,
  ConversationText,
  IdRange,
  Storylet,
} from '../model.ts';
import { allocatedRanges, isModRef, takeIds } from '../modids.ts';
import { sceneCheck } from '../scenecheck.ts';
import { graphProblems, OWNER, PLAYER, specMisfit, specOf } from './convgraph.ts';
import type {
  ConversationGraph,
  ConversationSpec,
  GraphCheck,
  GraphEntry,
  GraphLink,
  GraphReply,
  GraphSpeaker,
} from './convgraph.ts';
import { elementFor, parseTransitionEffect } from './transitions.ts';
import { CompileError } from './tree.ts';

/**
 * Where a conversation starts: a host level, and the check its start is spliced onto
 * (`after` and `output`), or the host start it goes in front of (`beforeStart`).
 */
export interface ConversationHost {
  readonly level: string;
  readonly template: string;
  readonly conversation: string;
  readonly sequence: string;
  readonly after: number | null;
  readonly output: string | null;
  readonly beforeStart: boolean;
  readonly startLike: string;
  readonly stage: 'copy' | 'owner';
}

/** A new transition a choice's effects compile into, for `write-transitions`. */
export interface NewTransition {
  readonly id: number;
  readonly choice: string;
  readonly elements: readonly TransitionElement[];
}

export interface ConversationChange {
  readonly storylet: string;
  /** The follow-ons stitched in after its choices, and theirs, in the order they lower. */
  readonly followOns: readonly string[];
  /** The content condition whose conditional starts it. */
  readonly condition: string;
  /** Content conditions its nodes check that are bound to the mod's own conditionals. */
  readonly checked: readonly string[];
  /** Each string: its text, and its female text for a gendered one (else null). */
  readonly strings: readonly SceneString[];
  /** The text of silent entries and of lines that show no wheel: an id no TLK may hold. */
  readonly silent: number | null;
  readonly transitions: readonly NewTransition[];
  /** The conversation's nodes, with every id: the editor's writer's input. */
  readonly graph: ConversationGraph;
  /**
   * The version 1 spec, derived from the graph, for `melevel add-conversation`; null for
   * a graph that needs the editor's writer (`specMisfit` says why).
   */
  readonly spec: ConversationSpec | null;
}

export type { ConversationSpec } from './convgraph.ts';

/** A conversation string: one id, with a male (or only) text and a female text or null. */
export interface SceneString {
  readonly id: number;
  readonly text: string;
  readonly female: string | null;
}

/** How long a string's line lasts: as long as its longer text needs. */
const secondsOf = (s: SceneString): number =>
  lineSeconds(s.female !== null && s.female.length > s.text.length ? s.female : s.text);

const CATEGORY = {
  neutral : 'REPLY_CATEGORY_DEFAULT',
  agree   : 'REPLY_CATEGORY_AGREE',
  disagree: 'REPLY_CATEGORY_DISAGREE',
  friendly: 'REPLY_CATEGORY_FRIENDLY',
  hostile : 'REPLY_CATEGORY_HOSTILE',
} as const;

/** An investigate reply's category: the wheel's middle-left slot, which opens its own wheel. */
const INVESTIGATE = 'REPLY_CATEGORY_INVESTIGATE';

/** How long a line stays up: about 15 characters a second, and at least 2.5 s. */
export function lineSeconds(text: string): number {
  return Math.max(2.5, Math.round((text.length / 15 + 1) * 10) / 10);
}

type YMap = Record<string, unknown>;
const isMap = (v: unknown): v is YMap => typeof v === 'object' && v !== null && !Array.isArray(v);

function keysOnly(m: YMap, allowed: readonly string[], at: string): void {
  for (const k of Object.keys(m)) {
    if (!allowed.includes(k)) throw new CompileError(`${at}: unknown key ${k}`);
  }
}

function intOf(m: YMap, key: string, at: string): number {
  const v = m[key];
  if (typeof v !== 'number' || !Number.isInteger(v) || v <= 0) {
    throw new CompileError(`${at}: ${key} must be a positive integer`);
  }
  return v;
}

function strOf(m: YMap, key: string, at: string): string {
  const v = m[key];
  if (typeof v !== 'string' || v.trim() === '') {
    throw new CompileError(`${at}: ${key} must be text`);
  }
  return v.trim();
}

/** A mod-owned bool an effect list sets to true, as its only effect. */
function modBoolSet(
  content: Content,
  effects: readonly { target: string; op: string; expr: unknown }[],
): number | null {
  if (effects.length !== 1) return null;
  const e = effects[0]!;
  const v = content.vars.get(e.target);
  const expr = e.expr as { op?: string; value?: unknown };
  if (v === undefined || v.type !== 'bool' || !isModRef(content, v.ref)) return null;
  if (e.op !== '=' || expr.op !== 'lit' || expr.value !== true) return null;
  return Number(v.ref.split('.')[2]);
}

/** `transitions:`: the choices whose effects compile into a new transition, by id. */
function transitionsOf(
  raw: unknown,
  choices: readonly { readonly id: string }[],
  content: Content,
  at: string,
): Map<string, number> {
  const out = new Map<string, number>();
  if (raw === undefined) return out;
  if (!isMap(raw)) throw new CompileError(`${at}: transitions must map choice ids to ids`);
  for (const [choice, id] of Object.entries(raw)) {
    if (!choices.some((c) => c.id === choice)) {
      throw new CompileError(`${at}: transitions: no choice ${choice}`);
    }
    if (typeof id !== 'number' || !Number.isInteger(id) || !isModRef(content, `me3.trans.${id}`)) {
      throw new CompileError(
        `${at}: transitions: ${choice}'s id must be in me3's mod_ids trans range`,
      );
    }
    if ([...out.values()].includes(id)) {
      throw new CompileError(`${at}: transitions: ${id} is given twice`);
    }
    out.set(choice, id);
  }
  return out;
}

/** A content effect as a transition element: its target must be bound to an me3 plot ref. */
function elementOf(
  content: Content,
  e: { readonly target: string; readonly op: string; readonly src: string },
  at: string,
): TransitionElement {
  const ref = content.vars.get(e.target)?.ref;
  if (ref === undefined || !/^me3\.(bool|int|float)\.\d+$/.test(ref)) {
    throw new CompileError(`${at}: ${e.src}: a transition can only write me3 plot variables`);
  }
  const rhs = e.src.slice(e.src.indexOf(e.op) + e.op.length).trim();
  return elementFor(parseTransitionEffect(`${ref} ${e.op} ${rhs}`, 'me3', at), undefined);
}

function hostOf(raw: unknown, at: string): ConversationHost {
  if (!isMap(raw)) throw new CompileError(`${at}: host must be a mapping`);
  keysOnly(
    raw,
    [
      'level',
      'template',
      'conversation',
      'sequence',
      'after',
      'before_start',
      'start_like',
      'stage',
    ],
    `${at}: host`,
  );
  const stage = raw['stage'] ?? 'copy';
  if (stage !== 'copy' && stage !== 'owner') {
    throw new CompileError(`${at}: host stage must be copy or owner`);
  }
  const beforeStart = raw['before_start'] ?? false;
  if (typeof beforeStart !== 'boolean') {
    throw new CompileError(`${at}: host before_start must be true or false`);
  }
  const after = raw['after'];
  if (beforeStart === (after !== undefined)) {
    throw new CompileError(`${at}: host needs either after or before_start: true`);
  }
  let spliced: { after: number | null; output: string | null } = { after: null, output: null };
  if (!beforeStart) {
    if (!isMap(after)) throw new CompileError(`${at}: host after must be {conditional, output}`);
    keysOnly(after, ['conditional', 'output'], `${at}: host after`);
    spliced = {
      after : intOf(after, 'conditional', `${at}: host after`),
      output: strOf(after, 'output', `${at}: host after`),
    };
  }
  return {
    level       : strOf(raw, 'level', `${at}: host`),
    template    : strOf(raw, 'template', `${at}: host`),
    conversation: strOf(raw, 'conversation', `${at}: host`),
    sequence    : strOf(raw, 'sequence', `${at}: host`),
    ...spliced,
    beforeStart,
    startLike: strOf(raw, 'start_like', `${at}: host`),
    stage,
  };
}

/** `conversations:`: at most one storylet's conversation (the tool rebuilds its level). */
export function loadConversations(
  raw: unknown,
  where: string,
  content: Content,
  overlay: string,
): ConversationChange[] {
  if (!isMap(raw)) {
    throw new CompileError(`${where}: conversations must be a mapping of storylet ids`);
  }
  const entries = Object.entries(raw);
  const ranges = content.modRanges.get('me3');
  const tlk = ranges?.tlk ?? null;
  if (ranges === undefined || tlk === null) {
    throw new CompileError(`${where}: conversations need a tlk range in me3's mod_ids`);
  }
  // A conversation's ids follow the previous one's, unless the change set gives its own.
  let after: { strings: IdAfter; nodes: IdAfter } | null = null;
  const out: ConversationChange[] = [];
  for (const [sid, spec] of entries) {
    const at = `${where}: ${sid}`;
    const st = content.storylets.get(sid);
    if (st === undefined) throw new CompileError(`${at}: unknown storylet`);
    if (st.scene === null || !('conversation' in st.scene)) {
      throw new CompileError(`${at}: the storylet has no conversation scene`);
    }
    if (st.continues !== null) {
      throw new CompileError(
        `${at}: a follow-on compiles as part of the conversation it continues, ${st.continues.storylet}`,
      );
    }
    if (st.game !== 'me3') {
      throw new CompileError(
        `${at}: only LE3 conversations compile; LE2 waits for the ME2 route to prove one in game`,
      );
    }
    if (!isMap(spec)) {
      throw new CompileError(
        `${at}: must be a mapping {package, res_ref, host}, with node_ids and strings optional`,
      );
    }
    keysOnly(
      spec,
      ['package', 'res_ref', 'node_ids', 'strings', 'diagnostics', 'transitions', 'host'],
      at,
    );
    const root = partOf(content, st, true, at);
    const parts = allParts(root);
    const scene = root.scene;

    const pkg = strOf(spec, 'package', at);
    if (!/^[A-Za-z][A-Za-z0-9_]*_D$/.test(pkg)) {
      throw new CompileError(`${at}: package must be a name ending in _D, as BioWare's are`);
    }

    // Started when one mod-owned condition holds.
    const req = st.requires;
    const cond = req.op === 'name' ? content.conditions.get(req.name) : undefined;
    if (cond === undefined || cond.ref === null || !isModRef(content, cond.ref)) {
      throw new CompileError(
        `${at}: a conversation's storylet must require exactly one condition bound to a mod-owned conditional`,
      );
    }
    const played = modBoolSet(content, st.effects);
    if (played === null) {
      throw new CompileError(
        `${at}: a conversation's storylet must set exactly one mod-owned bool to true, its played bool`,
      );
    }
    const allChoices = parts.flatMap((part) =>
      part.storylet.choices.map((c) => ({ ...c, id: part.key(c.id) })),
    );
    const transitionIds = transitionsOf(spec['transitions'], allChoices, content, at);
    const sets = new Map<string, number>();
    const transitions: NewTransition[] = [];
    const taken = new Set([played]);
    for (const c of allChoices) {
      const id = transitionIds.get(c.id);
      if (id !== undefined) {
        const elements = c.effects.map((e) => elementOf(content, e, `${at}: choice ${c.id}`));
        for (const el of elements) {
          if (el.type !== 'bool' || el.value !== true || typeof el.id !== 'number') continue;
          if (taken.has(el.id)) {
            throw new CompileError(
              `${at}: choice ${c.id} sets bool ${el.id}, which another node sets`,
            );
          }
          taken.add(el.id);
        }
        transitions.push({ id, choice: c.id, elements });
        continue;
      }
      const b = modBoolSet(content, c.effects);
      if (b === null) {
        throw new CompileError(
          `${at}: choice ${c.id} must set exactly one mod-owned bool to true, or be given a transition`,
        );
      }
      if (taken.has(b)) {
        throw new CompileError(`${at}: choice ${c.id} sets bool ${b}, which another node sets`);
      }
      taken.add(b);
      sets.set(c.id, b);
    }

    let diagnostics: ConversationSpec['diagnostics'] = null;
    let nodeSets: number | null = null;
    if (spec['diagnostics'] !== undefined) {
      const d = spec['diagnostics'];
      if (!isMap(d)) {
        throw new CompileError(`${at}: diagnostics must be {out, failed, preload_done, nodes}`);
      }
      keysOnly(d, ['out', 'failed', 'preload_done', 'nodes'], `${at}: diagnostics`);
      const [out, failed, preloadDone] = (['out', 'failed', 'preload_done'] as const).map((k) =>
        intOf(d, k, `${at}: diagnostics`),
      );
      diagnostics = { out: out!, failed: failed!, preloadDone: preloadDone! };
      if (d['nodes'] !== undefined) nodeSets = intOf(d, 'nodes', `${at}: diagnostics`);
    }

    // Without an allocation (a change set the ledger doesn't know yet), ids run from the
    // given first id through the game's string range, or without limit for nodes; the
    // ledger check then refuses them.
    const stringRun = idRun(
      content,
      overlay,
      'tlk',
      spec,
      'strings',
      () => [tlk],
      after?.strings ?? null,
      at,
    );
    const nodeRun = idRun(
      content,
      overlay,
      'node_ids',
      spec,
      'node_ids',
      (from) => [[from, Number.MAX_SAFE_INTEGER]],
      after?.nodes ?? null,
      at,
    );
    const texts = sceneTexts(root);
    const ids = takeRun(stringRun, texts.length, 'string ids', at);
    const strings = texts.map((t, i) => {
      const { male, female } = textForms(t);
      return { id: ids[i]!, text: male, female };
    });
    // The paraphrase with no string comes after the text, taken once a link needs it.
    const silent: { id: number | null } = { id: null };
    const silentId = (): number =>
      (silent.id ??= takeRun(stringRun, texts.length + 1, 'string ids', at)[texts.length]!);
    const host = hostOf(spec['host'], at);
    const voice = scene.speakers.find((sp) => sp.binding === 'voice');
    if (voice !== undefined) {
      throw new CompileError(
        `${at}: speaker ${voice.name} is a voice, whose actor the editor's writer will add; until it can, use existing: with a tag in the host's levels`,
      );
    }
    // Each check is one bool or one conditional; a mod's conditional compiles with the rest.
    const checked = new Set<string>();
    const checkOf = (n: Node | null, what: string): GraphCheck | null => {
      if (n === null) return null;
      const c = sceneCheck(content, st.game, n);
      if (typeof c === 'string') throw new CompileError(`${at}: ${what} ${c}`);
      if ('bool' in c) return { bool: c.bool, value: c.value };
      if (isModRef(content, content.conditions.get(c.condition)!.ref!)) checked.add(c.condition);
      return { conditional: c.conditional };
    };
    const choiceChecks = new Map(
      allChoices.map((c) => [
        c.id,
        c.requires.op === 'lit' && c.requires.value === true
          ? null
          : checkOf(c.requires, `choice ${c.id}'s requires, its reply's check:`),
      ]),
    );
    const choices = { sets, transitions: transitionIds, checks: choiceChecks };
    const lowered: ConversationGraph = {
      ...lowerScene(root, strings, silentId, choices, checkOf, {
        host,
        speakers: scene.speakers.map((sp) => speakerOf(content, sp)),
        pkg,
        resRefId   : intOf(spec, 'res_ref', at),
        conditional: Number(cond.ref.split('.')[2]),
        played,
        diagnostics,
      }),
      silent: silent.id,
    };
    const timed = nodeSets === null ? null : withNodeDiagnostics(lowered, nodeSets);
    if (diagnostics !== null) {
      const ids = [diagnostics.out, diagnostics.failed, diagnostics.preloadDone];
      ids.push(...(timed?.ids ?? []));
      const bound = new Set([...content.vars.values()].map((v) => v.ref));
      for (const id of ids) {
        const ref = `me3.bool.${id}`;
        if (!isModRef(content, ref) || bound.has(ref) || taken.has(id)) {
          throw new CompileError(
            `${at}: diagnostic bool ${id} must be mod-owned and otherwise unused`,
          );
        }
      }
      if (new Set(ids).size !== ids.length) {
        throw new CompileError(`${at}: diagnostic bools must differ`);
      }
    }
    const graph = numberNodes(timed?.graph ?? lowered, nodeRun, at);
    const problems = graphProblems(graph);
    if (problems.length) throw new CompileError(`${at}: ${problems.join('; ')}`);
    const nodeIds = [...graph.entries, ...graph.replies].map((n) => n.id);
    after = {
      strings: { last: silent.id ?? strings.at(-1)!.id, ranges: stringRun.ranges },
      nodes  : { last: Math.max(...nodeIds), ranges: nodeRun.ranges },
    };
    out.push({
      storylet : sid,
      followOns: parts.slice(1).map((part) => part.storylet.id),
      condition: cond.name,
      checked  : [...checked],
      strings,
      silent: silent.id,
      transitions,
      graph,
      spec: specMisfit(graph) === null ? specOf(graph) : null,
    });
  }
  return out;
}

/** The last id a conversation took, and the ranges it took it from. */
interface IdAfter {
  readonly last: number;
  readonly ranges: readonly IdRange[];
}

/** The id after `last` in `ranges`, in the order they are listed; null if none is left. */
function idAfter(a: IdAfter): number | null {
  const i = a.ranges.findIndex(([lo, hi]) => a.last >= lo && a.last <= hi);
  if (i === -1) return null;
  if (a.last < a.ranges[i]![1]) return a.last + 1;
  return a.ranges[i + 1]?.[0] ?? null;
}

/** Where a conversation's ids of one kind come from: a first id, and the ranges it runs on. */
export interface IdRun {
  readonly from: number;
  readonly ranges: readonly IdRange[];
}

const rangesText = (ranges: readonly IdRange[]): string =>
  ranges.map(([a, b]) => (b === Number.MAX_SAFE_INTEGER ? `${a}-` : `${a}-${b}`)).join(', ');

/**
 * The run for `kind`: the overlay's allocation, from `spec[key]`, or the id after the previous
 * conversation's (`after`), or the allocation's first id. With no allocation, the first
 * conversation needs `spec[key]`, and the ids run on `fallback`'s ranges.
 */
function idRun(
  content: Content,
  overlay: string,
  kind: 'tlk' | 'node_ids',
  spec: YMap,
  key: string,
  fallback: (from: number) => IdRange[],
  after: IdAfter | null,
  at: string,
): IdRun {
  const ranges = allocatedRanges(content, overlay, 'me3', kind);
  if (spec[key] !== undefined) {
    const from = intOf(spec, key, at);
    return { from, ranges: ranges.length > 0 ? ranges : fallback(from) };
  }
  if (after !== null) {
    const from = idAfter(after);
    if (from === null) {
      throw new CompileError(
        `${at}: the conversations before it took every ${kind} id up to ${after.last}; give ${key}`,
      );
    }
    return { from, ranges: after.ranges };
  }
  if (ranges.length === 0) {
    throw new CompileError(`${at}: needs ${key}: the ledger gives ${overlay} no me3 ${kind} ids`);
  }
  return { from: ranges[0]![0], ranges };
}

/** The next `count` ids of a run, or an error saying how many it has. */
function takeRun(run: IdRun, count: number, what: string, at: string): number[] {
  const got = takeIds(run.ranges, count, run.from);
  if (got === null) {
    throw new CompileError(
      `${at}: ${what} start at ${run.from}, in none of ${rangesText(run.ranges)}`,
    );
  }
  if (got.ids.length < count) {
    throw new CompileError(
      `${at}: its ${count} ${what} from ${run.from} don't fit ${rangesText(run.ranges)}: ${got.left} left`,
    );
  }
  return got.ids;
}

/**
 * Give a lowered graph its node ids from `run`, in the version 1 spec's layout (entries from
 * the first id +1, replies from +101) when it has at most 100 entries and the layout's ids
 * are all in the run, so the shipped scenes keep their ids. Otherwise its entries, then its
 * replies, are numbered straight through the run.
 */
export function numberNodes(g: ConversationGraph, run: IdRun, at: string): ConversationGraph {
  const layout = [
    ...g.entries.map((_, i) => run.from + 1 + i),
    ...g.replies.map((_, i) => run.from + 101 + i),
  ];
  const inRun = (id: number): boolean =>
    id >= run.from && run.ranges.some(([a, b]) => id >= a && id <= b);
  const ids =
    g.entries.length <= 100 && layout.every(inRun)
      ? layout
      : takeRun(run, g.entries.length + g.replies.length, 'node ids', at);
  const n = g.entries.length;
  return {
    ...g,
    entries: g.entries.map((e, i) => ({ ...e, id: ids[i]! })),
    replies: g.replies.map((r, i) => ({ ...r, id: ids[n + i]! })),
  };
}

/**
 * One part of a conversation: the storylet the change set names, or a follow-on, which
 * plays after its parent's choice's lines (`follow`, by choice id).
 */
interface Part {
  readonly storylet: Storylet;
  readonly scene: ConversationScene;
  /** A choice's key in `transitions:`: the root's choice ids, a follow-on's `<id>/<choice>`. */
  readonly key: (choice: string) => string;
  readonly follow: ReadonlyMap<string, Part>;
}

function partOf(content: Content, st: Storylet, root: boolean, at: string): Part {
  const follow = new Map<string, Part>();
  for (const f of content.storylets.values()) {
    if (f.continues?.storylet !== st.id) continue;
    if (f.scene === null || !('conversation' in f.scene)) {
      throw new CompileError(`${at}: follow-on ${f.id} has no conversation scene`);
    }
    if (f.effects.length) {
      throw new CompileError(`${at}: follow-on ${f.id} has no start to write its own effects`);
    }
    follow.set(f.continues.choice, partOf(content, f, false, at));
  }
  if (st.scene === null || !('conversation' in st.scene)) {
    throw new CompileError(`${at}: ${st.id} has no conversation scene`);
  }
  return {
    storylet: st,
    scene   : st.scene.conversation,
    key     : (c) => (root ? c : `${st.id}/${c}`),
    follow,
  };
}

/** A part and every part after it, in the order they lower. */
function allParts(part: Part): Part[] {
  return [
    part,
    ...part.scene.replies.flatMap((r) => {
      const f = r.investigate ? undefined : part.follow.get(r.key);
      return f === undefined ? [] : allParts(f);
    }),
  ];
}

/**
 * A conversation's text, in TLK order: the lines (each variant in turn), then each reply's
 * paraphrase, line and the lines it leads on to, then the text of the follow-on after it.
 */
function sceneTexts(part: Part): ConversationText[] {
  const texts = (steps: readonly ConversationStep[]): ConversationText[] =>
    steps.flatMap((st) => variantsOf(st).map((l) => l.text));
  return [
    ...texts(part.scene.lines),
    ...part.scene.replies.flatMap((r) => {
      const f = r.investigate ? undefined : part.follow.get(r.key);
      return [r.paraphrase, r.line, ...texts(r.then), ...(f === undefined ? [] : sceneTexts(f))];
    }),
  ];
}

/**
 * Give each node that plays and sets nothing a bool of its own, counting from `from`, so a
 * plot log times every line: the spoken entries, then the standard replies (Shepard's lines,
 * investigate replies, and choices that run a transition, so a log tells "played, but the
 * transition didn't run" from "never played"). Silent entries and pass-throughs never play.
 */
function withNodeDiagnostics(
  g: ConversationGraph,
  from: number,
): { graph: ConversationGraph; ids: number[] } {
  const ids: number[] = [];
  const next = (): number => {
    ids.push(from + ids.length);
    return ids.at(-1)!;
  };
  const entries = g.entries.map((e) =>
    e.text === null || e.sets !== null ? e : { ...e, sets: next() },
  );
  const replies = g.replies.map((r) =>
    r.type !== 'REPLY_STANDARD' || r.sets !== null ? r : { ...r, sets: next() },
  );
  return { graph: { ...g, entries, replies }, ids };
}

/** A speaker's tag, as the game looks it up. */
function speakerOf(content: Content, sp: ConversationSpeaker): GraphSpeaker {
  if (sp.binding === 'party') {
    const m = IN_PARTY_PATH.exec(content.vars.get(sp.target!)?.path ?? '');
    if (m === null) {
      throw new CompileError(`speaker ${sp.name}: ${sp.target} isn't an in-party bool`);
    }
    return { tag: `hench_${m[1]!.toLowerCase()}`, binding: 'party' };
  }
  return { tag: sp.target!, binding: sp.binding };
}

/**
 * Where the lines so far go on from: what the next step follows.
 * - `entries`: entries that end there; the next node is their reply, or a pass-through to it.
 * - `replies`, and the starting list with `start`: lists the game tries in order, the first
 *   node whose check passes playing. The next entry joins them, after any already there,
 *   so it plays when they all fail (a step that may play nothing leaves them open).
 */
interface Exits {
  readonly entries: readonly number[];
  readonly replies: readonly number[];
  readonly start: boolean;
}

/** How a scene's choices lower: the bool each sets, the transition each runs, its check. */
interface ChoiceNodes {
  readonly sets: ReadonlyMap<string, number>;
  readonly transitions: ReadonlyMap<string, number>;
  readonly checks: ReadonlyMap<string, GraphCheck | null>;
}

/**
 * Lower a scene to the game's nodes. A spoken line is an entry. Shepard's is a reply, with the
 * paraphrase that has no string (`silent`), so no wheel shows. Where Shepard's line has no
 * entry to hang on, a silent entry carries it; between two spoken lines, an auto-continue
 * reply passes through. A line with `if:` is a node with a check, and variants are sibling
 * nodes, which the game tries in order, as vanilla's are. When all may fail, what comes next
 * follows them as a fallback: the next entry joins the list, or after Shepard lines an
 * auto-continue sibling passes on. The last nodes carry the wheel. Each wheel reply leads on
 * to its lines, lowered the same way: a choice's end the conversation, and an investigate
 * reply's come back to the wheel.
 */
function lowerScene(
  root: Part,
  strings: readonly SceneString[],
  silent: () => number,
  choices: ChoiceNodes,
  checkOf: (n: Node | null, what: string) => GraphCheck | null,
  o: {
    host: ConversationHost;
    pkg: string;
    speakers: readonly GraphSpeaker[];
    resRefId: number;
    conditional: number;
    played: number;
    diagnostics: ConversationSpec['diagnostics'];
  },
): Omit<ConversationGraph, 'silent'> {
  let at = 0;
  const nextString = (): SceneString => strings[at++]!;
  // A follow-on has its root's owner and speakers (the validator checks).
  const index = (name: string): number =>
    name === 'owner' ? OWNER : root.scene.speakers.findIndex((sp) => sp.name === name);

  // Ids are placeholders (each node's index); `numberNodes` gives the real ones.
  const entries: (Omit<GraphEntry, 'replies'> & { replies: GraphLink[] })[] = [];
  const replies: (Omit<GraphReply, 'entries'> & { entries: number[] })[] = [];
  const starts: number[] = [];
  const newEntry = (
    speaker: number,
    listener: number,
    text: SceneString | null,
    check: GraphCheck | null,
  ): number => {
    if (text === null) silent();
    entries.push({
      id: entries.length,
      speaker,
      listener,
      text     : text?.id ?? null,
      seconds  : text === null ? 0 : secondsOf(text),
      // Every entry is skippable. A silent one is written with the silent id, as vanilla's
      // are; the editor's writer gives a spoken one bNonTextLine, so it still ends by itself.
      skippable: true,
      check,
      sets      : null,
      transition: null,
      replies   : [],
    });
    return entries.length - 1;
  };
  const newReply = (
    type: GraphReply['type'],
    text: SceneString | null,
    check: GraphCheck | null,
  ): number => {
    replies.push({
      id: replies.length,
      type,
      text   : text?.id ?? null,
      seconds: text === null ? 0 : secondsOf(text),
      check,
      sets      : null,
      transition: null,
      entries   : [],
    });
    return replies.length - 1;
  };
  const noWheel = (reply: number): GraphLink => ({
    reply,
    paraphrase: silent(),
    category  : CATEGORY.neutral,
  });
  // The next entries join every list left open.
  const join = (x: Exits, es: readonly number[]): void => {
    for (const r of x.replies) replies[r]!.entries.push(...es);
    if (x.start) starts.push(...es);
  };
  // Entries a reply can hang on: those that end here, and one silent entry for the lists.
  const hangers = (x: Exits): number[] => {
    const hs = [...x.entries];
    if (x.replies.length > 0 || x.start) {
      const e = newEntry(OWNER, PLAYER, null, null);
      join(x, [e]);
      hs.push(e);
    }
    return hs;
  };
  const step = (x: Exits, st: ConversationStep, what: string): Exits => {
    const vs = variantsOf(st).map((l, j) => ({
      l,
      text : nextString(),
      check: checkOf(l.if, 'oneOf' in st ? `${what} variant ${j + 1}'s if:` : `${what}'s if:`),
    }));
    const always = vs.at(-1)!.check === null;
    if (vs[0]!.l.speaker === 'shepard') {
      const hs = hangers(x);
      const rs = vs.map((v) => newReply('REPLY_STANDARD', v.text, v.check));
      if (!always) rs.push(newReply('REPLY_AUTOCONTINUE', null, null));
      for (const h of hs) entries[h]!.replies.push(...rs.map((r) => noWheel(r)));
      return { entries: [], replies: rs, start: false };
    }
    const es = vs.map((v) =>
      newEntry(index(v.l.speaker), v.l.to === null ? PLAYER : index(v.l.to), v.text, v.check),
    );
    const open = [...x.replies];
    if (x.entries.length > 0) {
      const a = newReply('REPLY_AUTOCONTINUE', null, null);
      for (const e of x.entries) entries[e]!.replies.push(noWheel(a));
      open.push(a);
    }
    join({ entries: [], replies: open, start: x.start }, es);
    return { entries: es, replies: always ? [] : open, start: !always && x.start };
  };
  const steps = (ss: readonly ConversationStep[], x: Exits, what: string): Exits =>
    ss.reduce((acc, st, i) => step(acc, st, `${what} ${i + 1}`), x);

  // A part: its lines after `x`, then the wheel, on every node they may end on, and each
  // reply's lines. A choice's end the conversation, or lead on to the follow-on that
  // continues it. An investigate reply's last nodes carry the wheel's links again, as
  // vanilla's do (rather than linking back to the wheel's entry, which would play its line
  // again).
  const lowerPart = (part: Part, x: Exits): void => {
    const where = part === root ? '' : `${part.storylet.id}: `;
    const carriers = hangers(steps(part.scene.lines, x, `${where}line`));
    const wheel: GraphLink[] = [];
    for (const r of part.scene.replies) {
      const key = part.key(r.key);
      const paraphrase = nextString();
      const check = r.investigate
        ? checkOf(r.if, `${where}reply ${r.key}'s if:`)
        : (choices.checks.get(key) ?? null);
      const k = newReply('REPLY_STANDARD', nextString(), check);
      if (!r.investigate) {
        replies[k] = {
          ...replies[k]!,
          sets      : choices.sets.get(key) ?? null,
          transition: choices.transitions.get(key) ?? null,
        };
      }
      wheel.push({
        reply     : k,
        paraphrase: paraphrase.id,
        category  : r.wheel === null ? INVESTIGATE : CATEGORY[r.wheel],
      });
      const end = steps(
        r.then,
        { entries: [], replies: [k], start: false },
        `${where}reply ${r.key}: then: line`,
      );
      const f = r.investigate ? undefined : part.follow.get(r.key);
      if (r.investigate) carriers.push(...hangers(end));
      else if (f !== undefined) lowerPart(f, end);
    }
    for (const c of carriers) entries[c]!.replies.push(...wheel);
  };
  lowerPart(root, { entries: [], replies: [], start: true });

  return {
    game       : 'le3',
    package    : o.pkg,
    name       : `${o.pkg.slice(0, -2)}_dlg`,
    resRefId   : o.resRefId,
    host: {
      level       : o.host.level,
      template    : o.host.template,
      conversation: o.host.conversation,
      sequence    : o.host.sequence,
      after       : o.host.after,
      afterOutput : o.host.output,
      beforeStart : o.host.beforeStart,
      startLike   : o.host.startLike,
      stage       : o.host.stage,
    },
    conditional: o.conditional,
    played     : o.played,
    diagnostics: o.diagnostics,
    speakers   : o.speakers,
    strings    : strings.map((x) => ({ id: x.id, text: x.text, female: x.female })),
    starts,
    entries,
    replies,
  };
}
