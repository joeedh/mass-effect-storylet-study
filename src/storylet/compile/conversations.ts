/**
 * `conversations:` in a change set: a storylet with a conversation scene, compiled into the
 * spec me-gamedata-export's `add-conversation` builds from, and its TLK strings.
 *
 *     conversations:
 *       me3.scenes.tali_after_peace:
 *         package: talitalks_D          # the new conversation's package; the conversation is
 *                                       # talitalks_dlg
 *         res_ref: 90010                # its m_nResRefID
 *         node_ids: 9001100             # entries from +1, replies from +101
 *         strings: 61250010             # the first TLK id; the rest follow, in scene order,
 *                                       # then one no TLK holds (Shepard's lines' paraphrase)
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
 *   entry, then each of Shepard's opening lines, then each reply that runs a transition),
 *   from that id, so the log times every line.
 *   They must be mod-owned and bound to no variable.
 * - The structure is BioWare's, as the 7b probes found it: the owner's lines are entries,
 *   unskippable because they have no VO (an unvoiced skippable line waits to be skipped). A
 *   Shepard line between two of them is the entry's only reply, a standard one whose
 *   paraphrase no TLK holds, so no wheel shows and the line plays. (An auto-continue reply
 *   is a silent pass-through: the game never plays its line.) The last opening entry
 *   carries the wheel, and each reply leads to an answer entry with no replies, which ends
 *   the conversation. A line lasts its InterpData, which is set from its length.
 */
import type { TransitionElement } from '../../meplot/gamedata.ts';
import type { Content, ConversationScene } from '../model.ts';
import { isModRef } from '../modids.ts';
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

/** The spec `GameDataExport add-conversation` reads (see me-gamedata-export's README). */
export interface ConversationSpec {
  readonly level: string;
  readonly template: string;
  readonly templateConversation: string;
  readonly package: string;
  readonly name: string;
  readonly resRefId: number;
  readonly sequence: string;
  readonly after: number | null;
  readonly afterOutput: string | null;
  /** Present, and true, when the start goes in front of `startLike`'s. */
  readonly beforeStart?: true;
  readonly startLike: string;
  readonly stage: 'copy' | 'owner';
  readonly conditional: number;
  readonly played: number;
  readonly diagnostics: {
    readonly out: number;
    readonly failed: number;
    readonly preloadDone: number;
  } | null;
  readonly entries: readonly {
    readonly id: number;
    readonly text: number;
    readonly seconds: number;
    readonly sets: number | null;
    readonly skippable: false;
    readonly replies: readonly {
      readonly reply: number;
      readonly paraphrase: number;
      readonly category: string;
    }[];
  }[];
  readonly replies: readonly {
    readonly id: number;
    readonly text: number;
    readonly type: 'REPLY_STANDARD';
    readonly entries: readonly number[];
    readonly seconds: number;
    readonly sets: number | null;
    /** A transition the reply's node runs; absent if none. */
    readonly transition?: number;
  }[];
}

/** A new transition a choice's effects compile into, for `write-transitions`. */
export interface NewTransition {
  readonly id: number;
  readonly choice: string;
  readonly elements: readonly TransitionElement[];
}

export interface ConversationChange {
  readonly storylet: string;
  /** The content condition whose conditional starts it. */
  readonly condition: string;
  readonly strings: readonly { readonly id: number; readonly text: string }[];
  /** The paraphrase of Shepard's opening lines: an id no TLK may hold. */
  readonly silent: number | null;
  readonly transitions: readonly NewTransition[];
  readonly spec: ConversationSpec;
}

const CATEGORY = {
  neutral : 'REPLY_CATEGORY_DEFAULT',
  agree   : 'REPLY_CATEGORY_AGREE',
  disagree: 'REPLY_CATEGORY_DISAGREE',
  friendly: 'REPLY_CATEGORY_FRIENDLY',
  hostile : 'REPLY_CATEGORY_HOSTILE',
} as const;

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
): ConversationChange[] {
  if (!isMap(raw)) {
    throw new CompileError(`${where}: conversations must be a mapping of storylet ids`);
  }
  const entries = Object.entries(raw);
  if (entries.length > 1) {
    throw new CompileError(
      `${where}: one conversation per change set (each rebuilds its level from a clean copy)`,
    );
  }
  const ranges = content.modRanges.get('me3');
  const tlk = ranges?.tlk ?? null;
  if (ranges === undefined || tlk === null) {
    throw new CompileError(`${where}: conversations need a tlk range in me3's mod_ids`);
  }
  return entries.map(([sid, spec]) => {
    const at = `${where}: ${sid}`;
    const st = content.storylets.get(sid);
    if (st === undefined) throw new CompileError(`${at}: unknown storylet`);
    if (st.scene === null || !('conversation' in st.scene)) {
      throw new CompileError(`${at}: the storylet has no conversation scene`);
    }
    if (!isMap(spec)) {
      throw new CompileError(
        `${at}: must be a mapping {package, res_ref, node_ids, strings, host}`,
      );
    }
    keysOnly(
      spec,
      ['package', 'res_ref', 'node_ids', 'strings', 'diagnostics', 'transitions', 'host'],
      at,
    );
    const scene = st.scene.conversation;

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
    const transitionIds = transitionsOf(spec['transitions'], st.choices, content, at);
    const sets = new Map<string, number>();
    const transitions: NewTransition[] = [];
    const taken = new Set([played]);
    for (const c of st.choices) {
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
      const ids = (['out', 'failed', 'preload_done'] as const).map((k) =>
        intOf(d, k, `${at}: diagnostics`),
      );
      if (d['nodes'] !== undefined) {
        nodeSets = intOf(d, 'nodes', `${at}: diagnostics`);
        // Every entry and Shepard's opening lines: the owner's lines, the answers, Shepard's.
        const owners = scene.lines.filter((l) => l.speaker === 'owner').length;
        const count = owners + scene.replies.length + (owners - 1) + transitions.length;
        ids.push(...Array.from({ length: count }, (_, i) => nodeSets! + i));
      }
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
      diagnostics = { out: ids[0]!, failed: ids[1]!, preloadDone: ids[2]! };
    }

    const texts = sceneTexts(scene);
    const first = intOf(spec, 'strings', at);
    const silent = scene.lines.some((l) => l.speaker === 'shepard') ? first + texts.length : null;
    const count = texts.length + (silent === null ? 0 : 1);
    if (first < tlk[0] || first + count - 1 > tlk[1]) {
      throw new CompileError(
        `${at}: its ${count} string ids from ${first} must fit the TLK range ${tlk[0]}-${tlk[1]}`,
      );
    }
    const strings = texts.map((text, i) => ({ id: first + i, text }));
    const host = hostOf(spec['host'], at);
    return {
      storylet : sid,
      condition: cond.name,
      strings,
      silent,
      transitions,
      spec: buildSpec(scene, strings, silent, sets, transitionIds, {
        host,
        pkg,
        resRefId   : intOf(spec, 'res_ref', at),
        nodeIds    : intOf(spec, 'node_ids', at),
        conditional: Number(cond.ref.split('.')[2]),
        played,
        diagnostics,
        nodeSets,
      }),
    };
  });
}

/** The scene's text, in TLK order: the lines, then each reply's paraphrase, line and answer. */
function sceneTexts(scene: ConversationScene): string[] {
  return [
    ...scene.lines.map((l) => l.text),
    ...scene.replies.flatMap((r) => [r.paraphrase, r.line, r.answer]),
  ];
}

function buildSpec(
  scene: ConversationScene,
  strings: readonly { id: number; text: string }[],
  silent: number | null,
  sets: ReadonlyMap<string, number>,
  transitions: ReadonlyMap<string, number>,
  o: {
    host: ConversationHost;
    pkg: string;
    resRefId: number;
    nodeIds: number;
    conditional: number;
    played: number;
    diagnostics: ConversationSpec['diagnostics'];
    nodeSets: number | null;
  },
): ConversationSpec {
  const str = (i: number): { id: number; text: string } => strings[i]!;
  // Owner lines are entries 0..k-1, Shepard's between them replies 0..k-2; then one answer
  // entry and one wheel reply per choice.
  const opening = scene.lines.map((l, i) => ({ ...l, s: str(i) }));
  const owner = opening.filter((l) => l.speaker === 'owner');
  const shepard = opening.filter((l) => l.speaker === 'shepard');
  const k = owner.length;
  const n = scene.lines.length;
  const entryId = (i: number): number => o.nodeIds + 1 + i;
  const replyId = (i: number): number => o.nodeIds + 101 + i;

  const entries: ConversationSpec['entries'][number][] = owner.map((l, i) => ({
    id       : entryId(i),
    text     : l.s.id,
    seconds  : lineSeconds(l.s.text),
    sets     : null,
    skippable: false,
    replies:
      i < k - 1
        ? // A paraphrase with no text: no wheel, and the line plays, as in vanilla.
          [{ reply: i, paraphrase: silent!, category: CATEGORY.neutral }]
        : scene.replies.map((r, j) => ({
            reply     : k - 1 + j,
            paraphrase: str(n + 3 * j).id,
            category  : CATEGORY[r.wheel],
          })),
  }));
  const replies: ConversationSpec['replies'][number][] = shepard.map((l, i) => ({
    id     : replyId(i),
    text   : l.s.id,
    type   : 'REPLY_STANDARD',
    entries: [i + 1],
    seconds: lineSeconds(l.s.text),
    sets   : null,
  }));
  scene.replies.forEach((r, j) => {
    const line = str(n + 3 * j + 1);
    const answer = str(n + 3 * j + 2);
    const transition = transitions.get(r.choice);
    replies.push({
      id     : replyId(k - 1 + j),
      text   : line.id,
      type   : 'REPLY_STANDARD',
      entries: [k + j],
      seconds: lineSeconds(line.text),
      sets   : sets.get(r.choice) ?? null,
      ...(transition === undefined ? {} : { transition }),
    });
    entries.push({
      id       : entryId(k + j),
      text     : answer.id,
      seconds  : lineSeconds(answer.text),
      sets     : null,
      skippable: false,
      replies  : [],
    });
  });

  if (o.nodeSets !== null) {
    let next = o.nodeSets;
    entries.forEach((e, i) => (entries[i] = { ...e, sets: next++ }));
    shepard.forEach((_, i) => (replies[i] = { ...replies[i]!, sets: next++ }));
    // A reply that runs a transition sets no bool of its own: a diagnostic one tells
    // "played, but the transition didn't run" from "never played".
    replies.forEach((r, i) => {
      if (r.transition !== undefined) replies[i] = { ...r, sets: next++ };
    });
  }

  return {
    level               : o.host.level,
    template            : o.host.template,
    templateConversation: o.host.conversation,
    package             : o.pkg,
    name                : `${o.pkg.slice(0, -2)}_dlg`,
    resRefId            : o.resRefId,
    sequence            : o.host.sequence,
    after               : o.host.after,
    afterOutput         : o.host.output,
    ...(o.host.beforeStart ? { beforeStart: true as const } : {}),
    startLike  : o.host.startLike,
    stage      : o.host.stage,
    conditional: o.conditional,
    played     : o.played,
    diagnostics: o.diagnostics,
    entries,
    replies,
  };
}
