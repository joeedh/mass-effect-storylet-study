/**
 * The conversation graph (`docs/plans/2026-11-25-scene-format.md`): a conversation scene
 * lowered to the game's nodes, with every id it needs. It is the input of the editor's
 * conversation writer (`conversation-graph.json`, schema version 2). Today's
 * `conversation-spec.json` (version 1, for the level editor's `melevel add-conversation`) is
 * derived from it when the graph fits that spec.
 *
 * - Speaker indices are the games': -2 the player, -1 the conversation's owner, 0 and up
 *   the graph's `speakers` list.
 * - `starts` indexes the entries the conversation may start on, in the order the game tries
 *   them, as it tries every list of nodes: the first whose check passes plays.
 * - An entry's `replies` index the graph's `replies`; a reply's `entries` index its
 *   `entries`, in the order the game tries them (the first whose check passes plays).
 * - A node's `check` is the one the game makes before it plays: a bool, with the value it
 *   must have, or a conditional.
 * - `sets` is a bool the node sets when it plays, and `transition` one it runs. Only nodes
 *   that play may have them: a silent entry or an auto-continue reply never fires its node.
 * - `text` is a string id, or null for a silent entry. A reply's `paraphrase` is its wheel
 *   text; one with no string shows no wheel and plays the line.
 * - `strings` holds the text of every string id a node uses, male and female (null when
 *   the text isn't gendered). `silent` is the id no TLK holds: the text a silent entry is
 *   written with, and every no-wheel paraphrase. It is null when no node is silent.
 * - A silent entry is skippable, as vanilla's are, and the writer gives it no ConvNode. A
 *   skippable spoken entry gets bNonTextLine from the level editor's writer, so it ends
 *   after its InterpData instead of waiting to be skipped. The version 1 builders don't set
 *   it, so version 1 takes only unskippable entries.
 */
import { CompileError } from './tree.ts';

export const GRAPH_VERSION = 2;

/** The player's speaker index, as the games number speakers. */
export const PLAYER = -2;
/** The conversation owner's speaker index. */
export const OWNER = -1;

/** The check the game makes before a node plays. */
export type GraphCheck =
  { readonly bool: number; readonly value: boolean } | { readonly conditional: number };

export interface GraphSpeaker {
  /** The actor tag the game looks the speaker up by. */
  readonly tag: string;
  readonly binding: 'existing' | 'party' | 'voice';
}

/** A link from an entry to a reply, as the wheel shows it. */
export interface GraphLink {
  /** Index into the graph's `replies`. */
  readonly reply: number;
  readonly paraphrase: number;
  readonly category: string;
}

export interface GraphEntry {
  readonly id: number;
  readonly speaker: number;
  readonly listener: number;
  readonly text: number | null;
  readonly seconds: number;
  readonly skippable: boolean;
  readonly check: GraphCheck | null;
  readonly sets: number | null;
  readonly transition: number | null;
  readonly replies: readonly GraphLink[];
}

export type ReplyType = 'REPLY_STANDARD' | 'REPLY_AUTOCONTINUE' | 'REPLY_DIALOGEND';

export interface GraphReply {
  readonly id: number;
  readonly type: ReplyType;
  readonly text: number | null;
  readonly seconds: number;
  readonly check: GraphCheck | null;
  readonly sets: number | null;
  readonly transition: number | null;
  /** Indices into the graph's `entries`. */
  readonly entries: readonly number[];
}

/** A string a node uses: one id, its male (or only) text, and its female text or null. */
export interface GraphString {
  readonly id: number;
  readonly text: string;
  readonly female: string | null;
}

/** Where the conversation starts, in the host level (paths under BioGame). */
export interface GraphHost {
  readonly level: string;
  readonly template: string;
  readonly conversation: string;
  readonly sequence: string;
  /** The conditional whose output the start is spliced onto, or null with `beforeStart`. */
  readonly after: number | null;
  readonly afterOutput: string | null;
  /** True when the start goes in front of `startLike`'s start. */
  readonly beforeStart: boolean;
  readonly startLike: string;
  readonly stage: 'copy' | 'owner';
}

export interface ConversationGraph {
  readonly game: 'le2' | 'le3';
  readonly package: string;
  readonly name: string;
  readonly resRefId: number;
  readonly host: GraphHost;
  /** The mod conditional the start checks. */
  readonly conditional: number;
  /** The bool the start sets before it starts the conversation. */
  readonly played: number;
  /** Bools the start's Out, Failed and PreLoad Done outputs set, for a plot log. */
  readonly diagnostics: {
    readonly out: number;
    readonly failed: number;
    readonly preloadDone: number;
  } | null;
  readonly speakers: readonly GraphSpeaker[];
  /** The string id no TLK holds, for silent entries and no-wheel paraphrases; or null. */
  readonly silent: number | null;
  readonly strings: readonly GraphString[];
  /** Indices into `entries`. */
  readonly starts: readonly number[];
  readonly entries: readonly GraphEntry[];
  readonly replies: readonly GraphReply[];
}

/** `conversation-graph.json`: a change set's conversations, grouped by host level. */
export interface GraphFile {
  readonly version: typeof GRAPH_VERSION;
  readonly levels: readonly {
    readonly level: string;
    readonly conversations: readonly ConversationGraph[];
  }[];
}

/** The spec `melevel add-conversation` reads, as me-gamedata-export's builder did (see its README). */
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
  readonly diagnostics: ConversationGraph['diagnostics'];
  readonly entries: readonly {
    readonly id: number;
    readonly text: number;
    readonly seconds: number;
    readonly sets: number | null;
    readonly skippable: false;
    readonly replies: readonly GraphLink[];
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

/**
 * Why the graph doesn't fit the version 1 spec, or null if it does. Version 1 knows only
 * LE3, the owner speaking every entry to Shepard, Shepard every reply, standard replies
 * with text, unskippable entries with text, no checks, and no transitions on entries.
 */
export function specMisfit(g: ConversationGraph): string | null {
  if (g.game !== 'le3') return `it is for ${g.game}`;
  if (g.speakers.length) return 'it has speakers other than the owner and Shepard';
  if (g.starts.length !== 1 || g.starts[0] !== 0) return 'it starts other than on its first entry';
  for (const e of g.entries) {
    if (e.speaker !== OWNER || e.listener !== PLAYER) {
      return `entry ${e.id} isn't the owner's, to Shepard`;
    }
    if (e.text === null) return `entry ${e.id} is silent`;
    if (e.skippable) return `entry ${e.id} is skippable`;
    if (e.check !== null) return `entry ${e.id} has a check`;
    if (e.transition !== null) return `entry ${e.id} runs a transition`;
  }
  for (const r of g.replies) {
    if (r.type !== 'REPLY_STANDARD') return `reply ${r.id} is ${r.type}`;
    if (r.text === null) return `reply ${r.id} has no text`;
    if (r.check !== null) return `reply ${r.id} has a check`;
  }
  return null;
}

/** The version 1 spec for a graph that fits it (`specMisfit`). */
export function specOf(g: ConversationGraph): ConversationSpec {
  const misfit = specMisfit(g);
  if (misfit !== null) {
    throw new CompileError(
      `${g.package}: the conversation needs the editor's writer (conversation-graph.json): ${misfit}`,
    );
  }
  // The key order is the spec's as it has always been written.
  return {
    level               : g.host.level,
    template            : g.host.template,
    templateConversation: g.host.conversation,
    package             : g.package,
    name                : g.name,
    resRefId            : g.resRefId,
    sequence            : g.host.sequence,
    after               : g.host.after,
    afterOutput         : g.host.afterOutput,
    ...(g.host.beforeStart ? { beforeStart: true as const } : {}),
    startLike  : g.host.startLike,
    stage      : g.host.stage,
    conditional: g.conditional,
    played     : g.played,
    diagnostics: g.diagnostics,
    entries: g.entries.map((e) => ({
      id       : e.id,
      text     : e.text!,
      seconds  : e.seconds,
      sets     : e.sets,
      skippable: false as const,
      replies: e.replies.map((l) => ({
        reply     : l.reply,
        paraphrase: l.paraphrase,
        category  : l.category,
      })),
    })),
    replies: g.replies.map((r) => ({
      id     : r.id,
      text   : r.text!,
      type   : 'REPLY_STANDARD' as const,
      entries: [...r.entries],
      seconds: r.seconds,
      sets   : r.sets,
      ...(r.transition === null ? {} : { transition: r.transition }),
    })),
  };
}

/** The graph file for a change set's conversations, grouped by host level in first-seen order. */
export function graphFile(graphs: readonly ConversationGraph[]): GraphFile {
  const levels: { level: string; conversations: ConversationGraph[] }[] = [];
  for (const g of graphs) {
    let at = levels.find((l) => l.level === g.host.level);
    if (at === undefined) {
      at = { level: g.host.level, conversations: [] };
      levels.push(at);
    }
    at.conversations.push(g);
  }
  return { version: GRAPH_VERSION, levels };
}

/** The ids a conversation takes from its overlay's allocation. */
export interface IdNeeds {
  /** TLK ids: each line's text and each paraphrase, a shared one counted once. */
  readonly strings: number;
  /** Node ids: one per entry and reply. */
  readonly nodes: number;
  /** Conditionals: the start's, and one per check that isn't on a single bool. */
  readonly conditionals: number;
}

export function idNeeds(g: ConversationGraph): IdNeeds {
  const strings = new Set<number>();
  const conditionals = new Set([g.conditional]);
  const check = (c: GraphCheck | null): void => {
    if (c !== null && 'conditional' in c) conditionals.add(c.conditional);
  };
  for (const e of g.entries) {
    if (e.text !== null) strings.add(e.text);
    for (const l of e.replies) strings.add(l.paraphrase);
    check(e.check);
  }
  for (const r of g.replies) {
    if (r.text !== null) strings.add(r.text);
    check(r.check);
  }
  return {
    strings     : strings.size,
    nodes       : g.entries.length + g.replies.length,
    conditionals: conditionals.size,
  };
}

// -- reading the JSON form back ---------------------------------------------------------------

type Obj = Record<string, unknown>;

class Reader {
  private readonly where: string;

  constructor(where: string) {
    this.where = where;
  }

  fail(at: string, what: string): never {
    throw new CompileError(`${this.where}: ${at}: ${what}`);
  }

  obj(v: unknown, at: string, keys: readonly string[]): Obj {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) {
      this.fail(at, 'expected an object');
    }
    const o = v as Obj;
    for (const k of Object.keys(o)) if (!keys.includes(k)) this.fail(at, `unknown key ${k}`);
    return o;
  }

  list(v: unknown, at: string): readonly unknown[] {
    if (!Array.isArray(v)) this.fail(at, 'expected a list');
    return v as unknown[];
  }

  int(v: unknown, at: string): number {
    if (typeof v !== 'number' || !Number.isInteger(v)) this.fail(at, 'expected an integer');
    return v;
  }

  num(v: unknown, at: string): number {
    if (typeof v !== 'number' || !Number.isFinite(v)) this.fail(at, 'expected a number');
    return v;
  }

  str(v: unknown, at: string): string {
    if (typeof v !== 'string') this.fail(at, 'expected a string');
    return v;
  }

  bool(v: unknown, at: string): boolean {
    if (typeof v !== 'boolean') this.fail(at, 'expected true or false');
    return v;
  }

  nullable<T>(v: unknown, read: (x: unknown) => T): T | null {
    return v === null ? null : read(v);
  }

  oneOf<T extends string>(v: unknown, at: string, values: readonly T[]): T {
    const s = this.str(v, at);
    if (!(values as readonly string[]).includes(s)) {
      this.fail(at, `expected ${values.join(' or ')}`);
    }
    return s as T;
  }

  check(v: unknown, at: string): GraphCheck | null {
    if (v === null) return null;
    const o = this.obj(v, at, ['bool', 'value', 'conditional']);
    if ('conditional' in o) {
      if ('bool' in o || 'value' in o) this.fail(at, 'a check is a bool or a conditional');
      return { conditional: this.int(o['conditional'], `${at}.conditional`) };
    }
    return { bool: this.int(o['bool'], `${at}.bool`), value: this.bool(o['value'], `${at}.value`) };
  }
}

const GRAPH_KEYS = [
  'game',
  'package',
  'name',
  'resRefId',
  'host',
  'conditional',
  'played',
  'diagnostics',
  'speakers',
  'silent',
  'strings',
  'starts',
  'entries',
  'replies',
] as const;

function readGraph(r: Reader, v: unknown, at: string): ConversationGraph {
  const o = r.obj(v, at, GRAPH_KEYS);
  const h = r.obj(o['host'], `${at}.host`, [
    'level',
    'template',
    'conversation',
    'sequence',
    'after',
    'afterOutput',
    'beforeStart',
    'startLike',
    'stage',
  ]);
  const host: GraphHost = {
    level       : r.str(h['level'], `${at}.host.level`),
    template    : r.str(h['template'], `${at}.host.template`),
    conversation: r.str(h['conversation'], `${at}.host.conversation`),
    sequence    : r.str(h['sequence'], `${at}.host.sequence`),
    after       : r.nullable(h['after'], (x) => r.int(x, `${at}.host.after`)),
    afterOutput : r.nullable(h['afterOutput'], (x) => r.str(x, `${at}.host.afterOutput`)),
    beforeStart : r.bool(h['beforeStart'], `${at}.host.beforeStart`),
    startLike   : r.str(h['startLike'], `${at}.host.startLike`),
    stage       : r.oneOf(h['stage'], `${at}.host.stage`, ['copy', 'owner'] as const),
  };
  const d = o['diagnostics'];
  let diagnostics: ConversationGraph['diagnostics'] = null;
  if (d !== null) {
    const dd = r.obj(d, `${at}.diagnostics`, ['out', 'failed', 'preloadDone']);
    diagnostics = {
      out        : r.int(dd['out'], `${at}.diagnostics.out`),
      failed     : r.int(dd['failed'], `${at}.diagnostics.failed`),
      preloadDone: r.int(dd['preloadDone'], `${at}.diagnostics.preloadDone`),
    };
  }
  const speakers = r.list(o['speakers'], `${at}.speakers`).map((s, i) => {
    const so = r.obj(s, `${at}.speakers[${i}]`, ['tag', 'binding']);
    return {
      tag    : r.str(so['tag'], `${at}.speakers[${i}].tag`),
      binding: r.oneOf(so['binding'], `${at}.speakers[${i}].binding`, [
        'existing',
        'party',
        'voice',
      ] as const),
    };
  });
  const entries = r.list(o['entries'], `${at}.entries`).map((e, i): GraphEntry => {
    const w = `${at}.entries[${i}]`;
    const eo = r.obj(e, w, [
      'id',
      'speaker',
      'listener',
      'text',
      'seconds',
      'skippable',
      'check',
      'sets',
      'transition',
      'replies',
    ]);
    return {
      id        : r.int(eo['id'], `${w}.id`),
      speaker   : r.int(eo['speaker'], `${w}.speaker`),
      listener  : r.int(eo['listener'], `${w}.listener`),
      text      : r.nullable(eo['text'], (x) => r.int(x, `${w}.text`)),
      seconds   : r.num(eo['seconds'], `${w}.seconds`),
      skippable : r.bool(eo['skippable'], `${w}.skippable`),
      check     : r.check(eo['check'], `${w}.check`),
      sets      : r.nullable(eo['sets'], (x) => r.int(x, `${w}.sets`)),
      transition: r.nullable(eo['transition'], (x) => r.int(x, `${w}.transition`)),
      replies: r.list(eo['replies'], `${w}.replies`).map((l, j) => {
        const lo = r.obj(l, `${w}.replies[${j}]`, ['reply', 'paraphrase', 'category']);
        return {
          reply     : r.int(lo['reply'], `${w}.replies[${j}].reply`),
          paraphrase: r.int(lo['paraphrase'], `${w}.replies[${j}].paraphrase`),
          category  : r.str(lo['category'], `${w}.replies[${j}].category`),
        };
      }),
    };
  });
  const replies = r.list(o['replies'], `${at}.replies`).map((e, i): GraphReply => {
    const w = `${at}.replies[${i}]`;
    const ro = r.obj(e, w, [
      'id',
      'type',
      'text',
      'seconds',
      'check',
      'sets',
      'transition',
      'entries',
    ]);
    return {
      id        : r.int(ro['id'], `${w}.id`),
      type: r.oneOf(ro['type'], `${w}.type`, [
        'REPLY_STANDARD',
        'REPLY_AUTOCONTINUE',
        'REPLY_DIALOGEND',
      ] as const),
      text      : r.nullable(ro['text'], (x) => r.int(x, `${w}.text`)),
      seconds   : r.num(ro['seconds'], `${w}.seconds`),
      check     : r.check(ro['check'], `${w}.check`),
      sets      : r.nullable(ro['sets'], (x) => r.int(x, `${w}.sets`)),
      transition: r.nullable(ro['transition'], (x) => r.int(x, `${w}.transition`)),
      entries: r.list(ro['entries'], `${w}.entries`).map((x, j) => r.int(x, `${w}.entries[${j}]`)),
    };
  });
  const graph: ConversationGraph = {
    game    : r.oneOf(o['game'], `${at}.game`, ['le2', 'le3'] as const),
    package : r.str(o['package'], `${at}.package`),
    name    : r.str(o['name'], `${at}.name`),
    resRefId: r.int(o['resRefId'], `${at}.resRefId`),
    host,
    conditional: r.int(o['conditional'], `${at}.conditional`),
    played     : r.int(o['played'], `${at}.played`),
    diagnostics,
    speakers,
    silent : r.nullable(o['silent'], (x) => r.int(x, `${at}.silent`)),
    strings: r.list(o['strings'], `${at}.strings`).map((x, j) => {
      const w = `${at}.strings[${j}]`;
      const so = r.obj(x, w, ['id', 'text', 'female']);
      return {
        id    : r.int(so['id'], `${w}.id`),
        text  : r.str(so['text'], `${w}.text`),
        female: r.nullable(so['female'], (f) => r.str(f, `${w}.female`)),
      };
    }),
    starts : r.list(o['starts'], `${at}.starts`).map((x, j) => r.int(x, `${at}.starts[${j}]`)),
    entries,
    replies,
  };
  const problems = graphProblems(graph);
  if (problems.length) r.fail(at, problems.join('; '));
  return graph;
}

/** Read `conversation-graph.json` back, checking its shape and its links. */
export function readGraphFile(json: unknown, where = 'conversation-graph.json'): GraphFile {
  const r = new Reader(where);
  const o = r.obj(json, 'file', ['version', 'levels']);
  if (o['version'] !== GRAPH_VERSION) r.fail('version', `expected ${GRAPH_VERSION}`);
  const levels = r.list(o['levels'], 'levels').map((l, i) => {
    const lo = r.obj(l, `levels[${i}]`, ['level', 'conversations']);
    const level = r.str(lo['level'], `levels[${i}].level`);
    const conversations = r
      .list(lo['conversations'], `levels[${i}].conversations`)
      .map((g, j) => readGraph(r, g, `levels[${i}].conversations[${j}]`));
    for (const g of conversations) {
      if (g.host.level !== level) r.fail(`levels[${i}]`, `${g.package} starts in ${g.host.level}`);
    }
    return { level, conversations };
  });
  return { version: GRAPH_VERSION, levels };
}

/**
 * What is wrong with a graph's structure: links out of range, speakers that don't exist,
 * bools or transitions on nodes that never fire, and node ids used twice.
 */
export function graphProblems(g: ConversationGraph): string[] {
  const out: string[] = [];
  const speaker = (i: number): boolean =>
    i === PLAYER || i === OWNER || (i >= 0 && i < g.speakers.length);
  const ids = new Set<number>();
  for (const n of [...g.entries, ...g.replies]) {
    if (ids.has(n.id)) out.push(`node id ${n.id} is used twice`);
    ids.add(n.id);
  }
  const strings = new Set<number>();
  for (const x of g.strings) {
    if (strings.has(x.id)) out.push(`string ${x.id} is listed twice`);
    strings.add(x.id);
  }
  if (g.silent !== null && strings.has(g.silent)) {
    out.push(`silent ${g.silent} is a string, but no TLK may hold it`);
  }
  const hasText = (id: number | null, what: string): void => {
    if (id !== null && !strings.has(id)) out.push(`${what}: string ${id} isn't in strings`);
  };
  // Vanilla never lists a speaker who isn't on an entry, or one tag twice (tags are found
  // ignoring case), and the level editor's writer refuses both.
  const tags = new Map<string, number>();
  g.speakers.forEach((sp, i) => {
    const seen = tags.get(sp.tag.toLowerCase());
    if (seen !== undefined) out.push(`speakers ${seen} and ${i} have the same tag, ${sp.tag}`);
    else tags.set(sp.tag.toLowerCase(), i);
    if (!g.entries.some((e) => e.speaker === i || e.listener === i)) {
      out.push(`speaker ${i} (${sp.tag}) neither speaks nor is spoken to on any entry`);
    }
  });
  if (g.starts.length === 0) out.push('no starting entry');
  for (const i of g.starts) {
    if (i < 0 || i >= g.entries.length) out.push(`starts: no entry ${i}`);
  }
  for (const e of g.entries) {
    if (!speaker(e.speaker)) out.push(`entry ${e.id}: no speaker ${e.speaker}`);
    if (!speaker(e.listener)) out.push(`entry ${e.id}: no listener ${e.listener}`);
    if (e.speaker === PLAYER) {
      out.push(`entry ${e.id}: Shepard speaks through replies, not entries`);
    }
    if (e.text === null && (e.sets !== null || e.transition !== null)) {
      out.push(
        `entry ${e.id} is silent, so it never fires its node: it can't set a bool or run a transition`,
      );
    }
    if (e.text === null && g.silent === null) {
      out.push(`entry ${e.id} is silent, with no silent id`);
    }
    if (e.text === null && !e.skippable) out.push(`entry ${e.id} is silent, so it is skippable`);
    hasText(e.text, `entry ${e.id}`);
    for (const l of e.replies) {
      if (l.reply < 0 || l.reply >= g.replies.length) {
        out.push(`entry ${e.id}: no reply ${l.reply}`);
      }
      if (l.paraphrase !== g.silent) hasText(l.paraphrase, `entry ${e.id}'s paraphrase`);
    }
  }
  for (const r of g.replies) {
    if (r.type !== 'REPLY_STANDARD' && r.text !== null) {
      out.push(`reply ${r.id}: a ${r.type} reply has no text`);
    }
    if (r.type === 'REPLY_AUTOCONTINUE' && (r.sets !== null || r.transition !== null)) {
      out.push(
        `reply ${r.id} is a pass-through, so it never fires its node: it can't set a bool or run a transition`,
      );
    }
    hasText(r.text, `reply ${r.id}`);
    for (const i of r.entries) {
      if (i < 0 || i >= g.entries.length) out.push(`reply ${r.id}: no entry ${i}`);
    }
  }
  return out;
}
