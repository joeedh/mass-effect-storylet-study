/**
 * The conversation and Kismet graphs of a game export (schema 3): conversations.json and
 * kismet.json, specified in docs/gamedata.md. They are large (kismet.json is 100 to 215 MB),
 * so they are read on first use and kept as parsed, with paths and reverse links computed
 * per package as needed.
 */
import fs from 'node:fs';
import path from 'node:path';
import { GameDataError, readJson } from './gamedata.ts';
import type { GameData, Obj } from './gamedata.ts';

/** A reference inside a package (an object index) or outside it (an import's path). */
export type Ref = number | string;

export interface KismetObject {
  readonly name: string;
  readonly path?: string;
  readonly class: string;
  readonly parent?: number;
  readonly props?: Readonly<Record<string, unknown>>;
  readonly out?: readonly {
    readonly name: string;
    readonly disabled?: boolean;
    readonly links: readonly (readonly [Ref, number])[];
  }[];
  readonly in?: readonly string[];
  readonly vars?: readonly { readonly name: string; readonly refs: readonly Ref[] }[];
  readonly events?: readonly { readonly name: string; readonly refs: readonly Ref[] }[];
}

/** A link into an object: from which object, by which output, into which input. */
export interface InLink {
  readonly from: number;
  readonly out: string;
  readonly input: number;
}

export class KismetPackage {
  readonly file: string;
  readonly used: boolean;
  readonly package: string;
  readonly objects: readonly KismetObject[];
  #paths: (string | undefined)[] = [];
  #incoming: InLink[][] | null = null;
  #byPath: Map<string, number> | undefined;

  constructor(file: string, used: boolean, pkg: string, objects: readonly KismetObject[]) {
    this.file = file;
    this.used = used;
    this.package = pkg;
    this.objects = objects;
  }

  /** An object's instanced path (without the package). */
  path(i: number): string {
    const cached = this.#paths[i];
    if (cached !== undefined) return cached;
    const o = this.objects[i]!;
    const p = o.path ?? (o.parent === undefined ? o.name : `${this.path(o.parent)}.${o.name}`);
    this.#paths[i] = p;
    return p;
  }

  /** An object's node name, as in usages.json: the package, a dot, its path. */
  node(i: number): string {
    return `${this.package}.${this.path(i)}`;
  }

  /** The links into object `i`, from every object's outputs (disabled ones left out). */
  incoming(i: number): readonly InLink[] {
    if (this.#incoming === null) {
      const inc: InLink[][] = this.objects.map(() => []);
      this.objects.forEach((o, from) => {
        for (const out of o.out ?? []) {
          if (out.disabled === true) continue;
          for (const [to, input] of out.links) {
            if (typeof to === 'number') inc[to]?.push({ from, out: out.name, input });
          }
        }
      });
      this.#incoming = inc;
    }
    return this.#incoming[i] ?? [];
  }

  /** The object with this path, ignoring case, or undefined. */
  find(objectPath: string): number | undefined {
    this.#byPath ??= new Map(this.objects.map((_, i) => [this.path(i).toLowerCase(), i]));
    return this.#byPath.get(objectPath.toLowerCase());
  }
}

export interface LineCheck {
  readonly kind: 'conditional' | 'bool';
  readonly id: number;
  /** A conditional's argument. */
  readonly argument?: number;
  /** The value a checked bool must have. */
  readonly value?: boolean;
}

export interface ConvLine {
  readonly index: number;
  readonly exportId?: number;
  readonly strRef?: number;
  readonly check?: LineCheck;
  readonly transition?: { readonly id: number; readonly argument?: number };
  readonly next: readonly number[];
  readonly type?: string;
  readonly speaker?: number;
}

export interface Conversation {
  readonly path: string;
  readonly copies: readonly {
    readonly file: string;
    readonly used: boolean;
    readonly package: string;
  }[];
  readonly sequence?: string;
  readonly starts: readonly number[];
  readonly entries: readonly ConvLine[];
  readonly replies: readonly ConvLine[];
}

/** A Kismet op that starts a conversation. */
export interface ConversationStart {
  readonly pkg: KismetPackage;
  readonly op: number;
}

export class Graphs {
  readonly packages: readonly KismetPackage[];
  readonly conversations: readonly Conversation[];
  readonly #byFile = new Map<string, KismetPackage>();
  readonly #convByPath = new Map<string, Conversation[]>();
  #starts: Map<string, ConversationStart[]> | null = null;
  #convNodes: Map<string, number[]> | null = null;

  constructor(packages: readonly KismetPackage[], conversations: readonly Conversation[]) {
    this.packages = packages;
    this.conversations = conversations;
    for (const p of packages) this.#byFile.set(p.file.toLowerCase(), p);
    for (const c of conversations) {
      const k = c.path.toLowerCase();
      this.#convByPath.set(k, [...(this.#convByPath.get(k) ?? []), c]);
    }
  }

  /** The Kismet of the package at this path (relative to BioGame), if exported. */
  kismet(file: string): KismetPackage | undefined {
    return this.#byFile.get(file.toLowerCase());
  }

  /**
   * A conversation by a reference to it: its path, or a Kismet `Conv` reference or a usage
   * node, which put a package name in front. The used copy's version first.
   */
  conversation(ref: string): Conversation | undefined {
    const r = ref.toLowerCase();
    const list = this.#convByPath.get(r) ?? this.#convByPath.get(r.slice(r.indexOf('.') + 1));
    return list?.find((c) => c.copies.some((x) => x.used)) ?? list?.[0];
  }

  /** The Kismet ops that start a conversation, in loaded packages. */
  startsOf(conv: Conversation): readonly ConversationStart[] {
    if (this.#starts === null) {
      const m = new Map<string, ConversationStart[]>();
      for (const pkg of this.packages) {
        pkg.objects.forEach((o, op) => {
          if (!o.class.endsWith('StartConversation')) return;
          const ref = o.props?.Conv;
          if (typeof ref !== 'string') return;
          const c = this.conversation(ref);
          if (c === undefined) return;
          const k = c.path.toLowerCase();
          m.set(k, [...(m.get(k) ?? []), { pkg, op }]);
        });
      }
      this.#starts = m;
    }
    return this.#starts.get(conv.path.toLowerCase()) ?? [];
  }

  /**
   * The Kismet events that run after a conversation's line (`BioSeqEvt_ConvNode`), keyed
   * by package and the line's export id.
   */
  convNodeEvents(pkg: KismetPackage, exportId: number): readonly number[] {
    if (this.#convNodes === null) {
      const m = new Map<string, number[]>();
      for (const p of this.packages) {
        p.objects.forEach((o, i) => {
          if (o.class !== 'BioSeqEvt_ConvNode') return;
          const id = o.props?.m_nNodeID;
          if (typeof id !== 'number') return;
          const k = `${p.file.toLowerCase()}#${id}`;
          m.set(k, [...(m.get(k) ?? []), i]);
        });
      }
      this.#convNodes = m;
    }
    return this.#convNodes.get(`${pkg.file.toLowerCase()}#${exportId}`) ?? [];
  }
}

const cache = new WeakMap<GameData, Graphs>();

/** Whether the export has the graph files (schema 3). */
export function haveGraphs(data: GameData): boolean {
  return (
    fs.existsSync(path.join(data.dir, 'kismet.json')) &&
    fs.existsSync(path.join(data.dir, 'conversations.json'))
  );
}

/** The export's graphs, read on first use. */
export function graphsOf(data: GameData): Graphs {
  const hit = cache.get(data);
  if (hit !== undefined) return hit;
  if (!haveGraphs(data)) {
    throw new GameDataError(
      `${data.dir} has no kismet.json or conversations.json; re-export with me-gamedata-export (schema 3)`,
    );
  }
  const k = readJson(path.join(data.dir, 'kismet.json'));
  const c = readJson(path.join(data.dir, 'conversations.json'));
  const packages = list(k, 'packages', 'kismet.json').map((p, i) => {
    const where = `kismet.json: packages[${i}]`;
    if (typeof p.file !== 'string' || typeof p.package !== 'string' || !Array.isArray(p.objects)) {
      throw new GameDataError(`${where}: expected file, package and objects`);
    }
    return new KismetPackage(p.file, p.used === true, p.package, p.objects as KismetObject[]);
  });
  const conversations = list(c, 'conversations', 'conversations.json').map((x, i) => {
    if (typeof x.path !== 'string' || !Array.isArray(x.entries) || !Array.isArray(x.replies)) {
      throw new GameDataError(
        `conversations.json: conversations[${i}]: expected path, entries and replies`,
      );
    }
    return x as unknown as Conversation;
  });
  const g = new Graphs(packages, conversations);
  cache.set(data, g);
  return g;
}

function list(o: Obj, key: string, file: string): Obj[] {
  const v = o[key];
  if (!Array.isArray(v)) throw new GameDataError(`${file}: ${key} must be an array`);
  return v as Obj[];
}
