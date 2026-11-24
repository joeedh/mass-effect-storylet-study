/**
 * Porting progress: how much of each game's extracted plot structure the storylets bind to.
 *
 * What counts as a *quest plot* follows each game's own organization:
 *
 * - ME1: Plot nodes that directly own journal entries (JournalGoal); ME1 files quests that way.
 * - ME2: the mission plots under the mission regions (Act_1-3, Acquisition/Legacy/Loyalty/N7
 *   missions); ME2 keeps its journal in Global.Journals.
 * - ME3: plots named by a mission code in one of the three Mission_Completion_Order lists
 *   (the base game's, Leviathan and the Citadel DLC's, and Omega's), directly under a region
 *   of that list;
 *   ME3 keeps journals in Global.Critpath_Journals/Side_Journals.
 *
 * A quest plot is *bound* when a storylet variable or evidence entry points into its subtree.
 * A plot that isn't counted is shown with the reason: *cut* (ME1_CUT, ME2_CUT, ME3_CUT), when the game
 * never plays it, or *not a quest* (ME2_NOT_QUESTS), when it sits among the missions but holds
 * something else.
 */
import type { Catalog, Element } from '../meplot/catalog.ts';
import { isPlotVar } from './model.ts';
import type { Content } from './model.ts';
import * as py from './pycompat.ts';

const ME2_MISSION_REGIONS = new Set([
  'Act_1',
  'Act_2',
  'Act_3',
  'Acquisition_Missions',
  'Legacy_Missions',
  'Loyalty_Missions',
  'N7_Missions',
]);

/** ME3's mission lists, and the regions whose plots each list's codes name. */
const ME3_MISSION_LISTS: readonly { list: string; region: (label: string) => boolean }[] = [
  {
    list  : 'me3:Global.Game_Progress.Mission_Completion_Order',
    region: (r) => !r.startsWith('DLC_'),
  },
  {
    list  : 'me3:DLC_Shared.Game_Progress.Mission_Completion_Order',
    region: (r) => r === 'DLC_EXP_Pack001' || r === 'DLC_EXP_Pack003',
  },
  {
    list  : 'me3:DLC_EXP_Pack002.Global.Game_Progress.Mission_Completion_Order',
    region: (r) => r === 'DLC_EXP_Pack002',
  },
];

/**
 * ME3 quest plots the game never plays, by path, and why. Each mission's order int has a
 * Kismet reference in a loaded package; these plots' ints have none (tests/porting.test.ts
 * re-derives the list from the game data). docs/plans/2026-11-22-me3-breadth.md has the
 * triage.
 */
export const ME3_CUT: ReadonlyMap<string, string> = new Map([
  [
    'Omega.OmgHub',
    "the base game's Omega hub: the Omega DLC's same-named packages replace its levels",
  ],
  ['Omega.OmgZae', 'no level, and none of its 38 transitions runs'],
  [
    'Geth_Quarian.GthN7b',
    "Kal'Reegar's mission: no level, and its landable conditional (59) is `false`",
  ],
  ['Cerberus.CerN7a', 'an empty plot node'],
  ['Cerberus.CerN7b', 'an empty plot node'],
  ['Omega.OmgMor', 'an empty plot node'],
  ['DLC_EXP_Pack002.Omg02b', 'no level, and its one transition never runs'],
]);

/**
 * ME1 quest plots the game never plays, by path, and why. No element under them is used in a
 * loaded package except by the plot manager's own tables, and no quest-map record of theirs
 * (a bool, or a conditional over state) is switched on by a transition anything calls
 * (tests/porting.test.ts re-derives the list from the game data). The triage is in
 * docs/plans/2026-11-23-me1-cut-and-bdts.md.
 */
export const ME1_CUT: ReadonlyMap<string, string> = new Map([
  ['DLC_Vegas.PRC2', "Pinnacle Station, which the Legendary Edition doesn't include"],
  [
    'DLC_Vegas.PRC2.Vidinos_Challenge',
    "Pinnacle Station, which the Legendary Edition doesn't include",
  ],
  ['DLC_Vegas.PRC2AA', "Pinnacle Station, which the Legendary Edition doesn't include"],
  ['DLC_Caleston.Last_Man_Standing.Journal_Entries', 'a journal no package uses'],
  ['DLC_PRC_1B.PRC_AI', 'a journal no package uses'],
  ['Light_Content_Subplots.Stunt_Club', 'its journal reads an int nothing writes'],
]);

/** ME1's quest plots: the plots that own journal goals directly, outside test areas. */
export function me1QuestPlots(catalog: Catalog): Element[] {
  const db = catalog.dbs.get('me1');
  if (db === undefined) return [];
  return [...db.elements.values()].filter(
    (el) =>
      el.typeName === 'Plot' &&
      el.importRegion === null &&
      el.children.some((c) => db.elements.get(c)!.typeName === 'JournalGoal') &&
      !isTestArea(el.path),
  );
}

/**
 * A plot in a test region, or one marked deleted. Test regions carry the word in their first
 * path segment (`TEST_Sanle1x`, `DLC_00_Test`); a later segment can contain it by accident
 * (ME1's `SP122_CerberusTheTest` is a real quest).
 */
function isTestArea(path: string): boolean {
  const [region = ''] = path.toUpperCase().split('.');
  return (
    ['TEST', 'DELETED', 'DEBUG', 'SANDBOX'].some((t) => region.includes(t)) ||
    path
      .toUpperCase()
      .split('.')
      .some((seg) => seg.startsWith('DELETED'))
  );
}

/**
 * ME2 quest plots the game never plays, by path, and why. No element under them is used in a
 * loaded package except by the plot manager's own tables, and no journal-activating state of
 * theirs is set by a transition anything calls (tests/porting.test.ts re-derives the list from
 * the game data). Kasumi's and Zaeed's real missions are in their DLC regions. The triage is in
 * docs/plans/2026-11-23-me2-loyalty.md.
 */
export const ME2_CUT: ReadonlyMap<string, string> = new Map([
  ['Acquisition_Missions.Thief_Acquisition', 'a rooftop chase for Kasumi; her DLC replaced it'],
  [
    'Acquisition_Missions.Veteran_Acquisition',
    "a journal for Zaeed's recruitment; his DLC replaced it",
  ],
  ['Loyalty_Missions.Thief_Loyalty', "Kasumi's loyalty; her DLC replaced it"],
  ['Loyalty_Missions.Veteran_Loyalty', "Zaeed's loyalty; his DLC replaced it"],
  ['Legacy_Missions.<Plot>', 'an unnamed journal with no states'],
  [
    'Legacy_Missions.DO_NOT_USE_Geth_Acquisition',
    "an old journal for Legion's recruitment, marked not to use",
  ],
]);

/** ME2 plots under the mission regions that aren't quests, by path, and what they are. */
export const ME2_NOT_QUESTS: ReadonlyMap<string, string> = new Map([
  [
    'Act_2.Presidium_Writer_States',
    "writer states: four conditionals that one of Anderson's conversations reads",
  ],
]);

/** ME2's quest plots: the plots directly under the mission regions. */
export function me2MissionPlots(catalog: Catalog): Element[] {
  const db = catalog.dbs.get('me2');
  if (db === undefined) return [];
  return [...db.elements.values()].filter((el) => {
    if (el.typeName !== 'Plot' || el.importRegion !== null) return false;
    const region = db.regionOf(el);
    return db.elements.get(el.parentEid) === region && ME2_MISSION_REGIONS.has(region.label);
  });
}

/** ME3's quest plots, each with the mission code's order int that names it. */
export function me3MissionPlots(catalog: Catalog): { plot: Element; order: Element }[] {
  const db = catalog.dbs.get('me3');
  if (db === undefined) return [];
  const out: { plot: Element; order: Element }[] = [];
  const plots = [...db.elements.values()].filter(
    (e) => e.typeName === 'Plot' && e.importRegion === null,
  );
  for (const { list, region } of ME3_MISSION_LISTS) {
    for (const listEl of catalog.resolvePath(list)) {
      for (const c of listEl.children) {
        const order = db.elements.get(c)!;
        if (order.kind !== 'int') continue;
        for (const plot of plots) {
          // A mission plot sits directly under its region. Deeper plots can share its label:
          // the galaxy map's Lev002, the Citadel hub's Cat002 briefing.
          const r = db.regionOf(plot);
          if (
            plot.label === order.label &&
            db.elements.get(plot.parentEid) === r &&
            region(r.label)
          ) {
            out.push({ plot, order });
          }
        }
      }
    }
  }
  return out;
}

export interface PlotCoverage {
  readonly game: string;
  readonly ref: string;
  readonly path: string;
  readonly goals: readonly string[];
  readonly boundBy: ReadonlySet<string>;
  /** Why it isn't counted, for a cut plot or one that isn't a quest. */
  readonly notCounted: NotCounted | null;
}

export interface NotCounted {
  readonly kind: 'cut' | 'not a quest';
  readonly why: string;
}

function notCounted(game: string, path: string): NotCounted | null {
  const lists: Record<string, ReadonlyMap<string, string>> = {
    me1: ME1_CUT,
    me2: ME2_CUT,
    me3: ME3_CUT,
  };
  const cut = lists[game]?.get(path);
  if (cut !== undefined) return { kind: 'cut', why: cut };
  const other = game === 'me2' ? ME2_NOT_QUESTS.get(path) : undefined;
  return other === undefined ? null : { kind: 'not a quest', why: other };
}

/** Every Plot ancestor (in the owning game's DB) of the element with `ref`. */
function ownerPlots(catalog: Catalog, ref: string): Element[] {
  const el = catalog.get(ref);
  if (el === undefined) return [];
  const db = catalog.dbs.get(el.db)!;
  const out: Element[] = [];
  for (let cur: Element | undefined = el; cur !== undefined; cur = db.elements.get(cur.parentEid)) {
    if (cur.typeName === 'Plot') out.push(cur);
  }
  return out;
}

export function questCoverage(content: Content, catalog: Catalog): Map<string, PlotCoverage[]> {
  const touched = new Map<string, Set<string>>(); // plot ref -> storylets/vars touching it
  const touch = (ref: string, by: string): void => {
    let s = touched.get(ref);
    if (s === undefined) touched.set(ref, (s = new Set()));
    s.add(by);
  };
  for (const decl of content.vars.values()) {
    if (isPlotVar(decl)) {
      for (const p of ownerPlots(catalog, decl.ref)) touch(p.ref, `var:${decl.name}`);
    }
  }
  for (const st of content.storylets.values()) {
    for (const ev of st.evidence) {
      const els = ev.includes(':') ? catalog.resolvePath(ev) : [catalog.get(ev)];
      for (const el of els) {
        if (el === undefined) continue;
        for (const p of [
          ...ownerPlots(catalog, el.canonical),
          ...(el.typeName === 'Plot' ? [el] : []),
        ]) {
          touch(p.ref, st.id);
        }
      }
    }
  }
  const me1Plots = new Set(me1QuestPlots(catalog));
  const me2Plots = new Set(me2MissionPlots(catalog));
  const me3Plots = new Set(me3MissionPlots(catalog).map((m) => m.plot));
  const out = new Map<string, PlotCoverage[]>();
  for (const [game, db] of catalog.dbs) {
    const rows: PlotCoverage[] = [];
    for (const el of db.elements.values()) {
      if (el.typeName !== 'Plot' || el.importRegion !== null) continue;
      const goals = el.children
        .map((c) => db.elements.get(c)!)
        .filter((c) => c.typeName === 'JournalGoal')
        .map((c) => c.label);
      if (game === 'me1') {
        if (!me1Plots.has(el)) continue;
      } else if (game === 'me2') {
        if (!me2Plots.has(el)) continue;
      } else if (game === 'me3') {
        if (!me3Plots.has(el) || el.label.startsWith('MP')) continue;
      } else if (!goals.length) {
        continue;
      }
      if (isTestArea(el.path)) continue;
      rows.push({
        game,
        ref : el.ref,
        path: el.path,
        goals,
        boundBy   : touched.get(el.ref) ?? new Set(),
        notCounted: notCounted(game, el.path),
      });
    }
    out.set(
      game,
      py.sortedBy(rows, (r) => [r.path]),
    );
  }
  return out;
}

export function coverageMarkdown(cov: ReadonlyMap<string, readonly PlotCoverage[]>): string {
  const lines = ['# Porting coverage (quest plots bound by storylets)', ''];
  for (const [game, rows] of cov) {
    const live = rows.filter((r) => r.notCounted === null);
    const bound = live.filter((r) => r.boundBy.size).length;
    const cut = rows.filter((r) => r.notCounted?.kind === 'cut').length;
    const other = rows.length - live.length - cut;
    lines.push(
      `## ${game}: ${bound}/${live.length} quest plots bound${cut ? `, ${cut} cut` : ''}${other ? `, ${other} not a quest` : ''}`,
      '',
    );
    for (const r of rows) {
      if (r.notCounted !== null) {
        lines.push(`- [-] \`${r.path}\`: ${r.notCounted.kind}, ${r.notCounted.why}`);
        continue;
      }
      const mark = r.boundBy.size ? 'x' : ' ';
      const extra = r.goals.length ? ` (${r.goals.length} journal goals)` : '';
      lines.push(`- [${mark}] \`${r.path}\`${extra}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}
