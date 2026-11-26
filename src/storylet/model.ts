/** Storylet data model (schema v1; see docs/schema-evolution.md for later additions). */
import { names, parse } from './expr.ts';
import type { Effect, Node } from './expr.ts';
import type { Value } from './pycompat.ts';

export type VarType = 'bool' | 'int' | 'float' | 'enum';
export const STATE_TYPES: readonly VarType[] = ['bool', 'int', 'float', 'enum'];
export const DEFAULTS: Readonly<Record<VarType, Value>> = {
  bool : false,
  int  : 0,
  float: 0,
  enum : '',
};
export const GAME_INDEX: ReadonlyMap<string, number> = new Map([
  ['me1', 1],
  ['me2', 2],
  ['me3', 3],
]);
export const CAMPAIGN_VAR = 'story.game'; // declaring it turns on per-game gating (schema v2)

export function isVarType(t: unknown): t is VarType {
  return typeof t === 'string' && (STATE_TYPES as readonly string[]).includes(t);
}

/**
 * A named state variable.
 *
 * `ref` is either a canonical plot-table ref (`me1.bool.3828`), meaning the variable is the
 * game's own state, or a `story.*` ref for state the games keep somewhere the plot databases
 * don't show (or that this model abstracts).
 */
export interface VarDecl {
  readonly name: string;
  readonly ref: string;
  readonly type: VarType;
  readonly path: string | null;
  readonly default: Value | null;
  readonly doc: string;
  readonly source: string;
  readonly values: readonly Value[]; // enum members (v2)
  readonly tags: readonly string[]; // (v3) aggregated with total('tag')
}

export function isPlotVar(decl: VarDecl): boolean {
  return !decl.ref.startsWith('story.');
}

export function initialValue(decl: VarDecl): Value {
  return decl.default ?? DEFAULTS[decl.type];
}

/**
 * A named boolean expression, usually lifted verbatim from a plot-database conditional.
 *
 * `code` is written in canonical refs (`me1.bool.2506`); `meplot bind` produces it and the
 * validator checks it still matches the database. Conditions whose code uses BioWare's
 * `argument` are called like functions: `me1.world.completed_at_least(2)`.
 */
export interface ConditionDecl {
  readonly name: string;
  readonly code: Node;
  readonly ref: string | null;
  readonly path: string | null;
  readonly doc: string;
  readonly source: string;
  readonly numeric: boolean; // `derived:` values (v2) are not coerced to bool
  readonly takesArgument: boolean;
}

export function makeCondition(c: Omit<ConditionDecl, 'takesArgument'>): ConditionDecl {
  return { ...c, takesArgument: [...names(c.code)].includes('argument') };
}

export interface Choice {
  readonly id: string;
  readonly label: string;
  readonly requires: Node;
  readonly effects: readonly Effect[];
  /** Transitions whose writes these effects mirror (`me3.trans.2125`); see `meplot lifted`. */
  readonly transitions: readonly string[];
  readonly summary: string;
}

/** A system-resolved branch (v2): applied when `when` holds, no player involvement. */
export interface Outcome {
  readonly id: string;
  readonly when: Node;
  readonly effects: readonly Effect[];
  /** Transitions whose writes these effects mirror (`me3.trans.2125`); see `meplot lifted`. */
  readonly transitions: readonly string[];
  readonly summary: string;
}

/** 'auto' fires as soon as available; 'player' is an agency point; 'idle' (v2) fires only when
 * nothing else is available. */
export type Trigger = 'auto' | 'player' | 'idle';
/** 'bridge' (v2) is exempt from per-game gating. */
export type StoryletKind = 'beat' | 'bridge';

/** An email the game sends (LE3's Normandy terminal): its subject line and its text. */
export interface EmailScene {
  readonly title: string;
  readonly body: string;
}

/**
 * A conversation's wheel slot, by BioWare's reply category: `agree` is upper right,
 * `disagree` lower right, `friendly` upper left, `hostile` lower left and `neutral` middle
 * right (LE3's `BioSFHandler_Conversation` config).
 */
export type WheelCategory = 'neutral' | 'agree' | 'disagree' | 'friendly' | 'hostile';

export const WHEEL_CATEGORIES: readonly WheelCategory[] = [
  'neutral',
  'agree',
  'disagree',
  'friendly',
  'hostile',
];

/**
 * A conversation's text: one text, or `{male, female}`, which go under one string id in the
 * TLK's male and female sections, for a male or female Shepard.
 */
export type ConversationText = string | { readonly male: string; readonly female: string };

/** A text's male form (the only one, if it isn't gendered) and female form, or null. */
export function textForms(t: ConversationText): { male: string; female: string | null } {
  return typeof t === 'string' ? { male: t, female: null } : t;
}

/** One line outside the wheel (Shepard's show no wheel). */
export interface ConversationLine {
  /** `owner`, `shepard`, or a name from the scene's `speakers`. */
  readonly speaker: string;
  readonly text: ConversationText;
  /** Whom it is spoken to: `owner` or a speaker's name; null for Shepard. */
  readonly to: string | null;
  /** The line plays only if this holds (`if:`); null for always. The engine ignores it. */
  readonly if: Node | null;
}

/**
 * `one_of:` lines, all Shepard's or all spoken: the first whose `if:` holds plays, as the
 * game tries a list of nodes, and none if none does. Only the last may have no `if:`.
 */
export interface ConversationVariants {
  readonly oneOf: readonly ConversationLine[];
}

/** One step of a scene's lines: a line, or variants. */
export type ConversationStep = ConversationLine | ConversationVariants;

/** A step's lines: the line itself, or its variants in order. */
export function variantsOf(step: ConversationStep): readonly ConversationLine[] {
  return 'oneOf' in step ? step.oneOf : [step];
}

/**
 * How the game finds a speaker other than the owner and Shepard, by actor tag:
 * - `party`: a squad member, spawned at run time. `target` is their in-party variable, whose
 *   plot path names them (`Utility.Henchmen.In_Party.Tali` is `hench_tali`).
 * - `existing`: an actor already in the host's levels; `target` is its tag.
 * - `voice`: an invisible actor the editor's writer adds; `target` is null.
 */
export interface ConversationSpeaker {
  readonly name: string;
  readonly binding: 'party' | 'existing' | 'voice';
  readonly target: string | null;
}

/** An in-party variable's plot path: the squad member's name is the tag's (`hench_tali`). */
export const IN_PARTY_PATH = /^(?:me2|me3):Utility\.Henchmen\.In_Party\.([A-Za-z]+)$/;

/** Names no speaker may take: line keys, and the owner's and Shepard's own. */
export const RESERVED_SPEAKER_NAMES: readonly string[] = [
  'owner',
  'shepard',
  'if',
  'to',
  'one_of',
  'then',
  'back',
  'investigate',
];

/** Investigate replies a wheel may show at once: vanilla LE3 never shows more. */
export const MAX_INVESTIGATE_REPLIES = 5;

/**
 * One wheel reply: its paraphrase, Shepard's line, and the lines it leads on to.
 * - A choice's reply is keyed by the storylet's choice id, and has a wheel slot. The
 *   conversation ends after its lines.
 * - An investigate reply (`investigate: true, back: true`) is keyed by a name of its own,
 *   and isn't one of the storylet's choices, so it has no effects. It goes on the wheel's
 *   investigate slot, and its lines lead back to the wheel.
 */
export interface ConversationReply {
  readonly key: string;
  readonly investigate: boolean;
  /** The wheel slot; null for an investigate reply. */
  readonly wheel: WheelCategory | null;
  /**
   * An investigate reply shows only if this holds; null for always. A choice's reply is
   * checked by the choice's `requires` instead.
   */
  readonly if: Node | null;
  readonly paraphrase: ConversationText;
  readonly line: ConversationText;
  /** The lines after Shepard's, in any order (`answer:` is one line by the owner). */
  readonly then: readonly ConversationStep[];
}

/**
 * An unvoiced conversation owned by one NPC (`with`, as written in the YAML), with any other
 * `speakers`: lines in any order, then the wheel.
 */
export interface ConversationScene {
  readonly with: string;
  readonly speakers: readonly ConversationSpeaker[];
  readonly lines: readonly ConversationStep[];
  readonly replies: readonly ConversationReply[];
}

/**
 * What the player sees when a storylet fires in the game, for the compiler. The engine
 * ignores it (`docs/schema-evolution.md`).
 */
export type Scene = { readonly email: EmailScene } | { readonly conversation: ConversationScene };

export interface Storylet {
  readonly id: string;
  readonly title: string;
  readonly game: string;
  readonly area: string;
  readonly summary: string;
  readonly requires: Node;
  readonly trigger: Trigger;
  readonly kind: StoryletKind;
  readonly repeatable: boolean;
  readonly priority: number;
  readonly effects: readonly Effect[];
  /** Transitions whose writes these effects mirror (`me3.trans.2125`); see `meplot lifted`. */
  readonly transitions: readonly string[];
  readonly choices: readonly Choice[];
  readonly outcomes: readonly Outcome[];
  /** Outcomes stop after this many have applied (null: all matches). `resolve: first` (v2)
   * loads as limit 1. */
  readonly limit: Node | null;
  readonly traits: readonly string[];
  /** How many of `effects` (the last ones) came from traits. */
  readonly traitEffects: number;
  readonly tags: readonly string[];
  /** Plot-db refs/paths grounding this storylet. */
  readonly evidence: readonly string[];
  readonly scene: Scene | null;
  /**
   * A follow-on's parent choice (`continues: <storylet>/<choice>`), or null. A follow-on has
   * no requires, trigger or priority of its own: it fires straight after that choice, ahead
   * of every other storylet, as the second decision of the same moment.
   */
  readonly continues: { readonly storylet: string; readonly choice: string } | null;
  readonly notes: string;
  readonly source: string;
}

export const ALWAYS: Node = parse(true);

/** Effects written on the storylet itself, excluding those its traits contribute. */
export function ownEffects(st: Storylet): readonly Effect[] {
  return st.effects.slice(0, st.effects.length - st.traitEffects);
}

export function storyletChoice(st: Storylet, cid: string): Choice {
  const c = st.choices.find((x) => x.id === cid);
  if (c === undefined) throw new Error(`${st.id} has no choice '${cid}'`);
  return c;
}

/** Plot ids a mod owns, inclusive: `[first, last]`. */
export type IdRange = readonly [number, number];

/**
 * One game's mod-owned id ranges (`mod_ids:`): plot variables, conditionals, transitions,
 * and optionally TLK string ids.
 */
export interface ModRanges {
  readonly state: IdRange;
  readonly cond: IdRange;
  readonly trans: IdRange;
  readonly tlk: IdRange | null;
  readonly source: string;
}

/** The kinds of id the ledger (`allocations:`) gives out. */
export const ALLOCATION_KINDS = ['state', 'cond', 'trans', 'tlk', 'res_ref', 'node_ids'] as const;
export type AllocationKind = (typeof ALLOCATION_KINDS)[number];

/** One range of ids the ledger gives an overlay, in one game. */
export interface Allocation {
  readonly overlay: string;
  readonly game: string;
  readonly kind: AllocationKind;
  readonly range: IdRange;
  readonly source: string;
}

export class Content {
  readonly vars = new Map<string, VarDecl>();
  /** Game (`me3`) to the ids its mod owns, which have no plot-database entry. */
  readonly modRanges = new Map<string, ModRanges>();
  /** The id ledger: every range ever given to an overlay. Never shrinks. */
  readonly allocations: Allocation[] = [];
  /** Package names the ledger reserves, to the overlay that owns each. */
  readonly packages = new Map<string, string>();
  readonly conditions = new Map<string, ConditionDecl>();
  readonly storylets = new Map<string, Storylet>();
  readonly byRef = new Map<string, VarDecl>();
  readonly errors: string[] = [];
  /** Problems that don't stop the content loading, such as an overlay edit gone stale. */
  readonly warnings: string[] = [];

  ordered(): Storylet[] {
    return [...this.storylets.values()];
  }

  get gated(): boolean {
    return this.vars.has(CAMPAIGN_VAR);
  }

  /** The same declarations, with only the storylets that `keep` accepts. */
  filtered(keep: (st: Storylet) => boolean): Content {
    const sub = new Content();
    for (const [k, v] of this.vars) sub.vars.set(k, v);
    for (const [k, v] of this.conditions) sub.conditions.set(k, v);
    for (const [k, v] of this.byRef) sub.byRef.set(k, v);
    for (const [k, v] of this.modRanges) sub.modRanges.set(k, v);
    sub.allocations.push(...this.allocations);
    for (const [k, v] of this.packages) sub.packages.set(k, v);
    sub.errors.push(...this.errors);
    sub.warnings.push(...this.warnings);
    for (const [k, v] of this.storylets) if (keep(v)) sub.storylets.set(k, v);
    return sub;
  }
}
