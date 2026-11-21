# Step 6: observed effects and authored gating

Step 6 of `2026-11-10-in-game-storylets.md`. Step 5 compiles changes to lifted conditions.
This step reaches the other two kinds of content that have a game counterpart: observed
effects, which mirror writes the game makes, and authored gating, which summarises checks
the game makes.

The step is split, as step 4 was:

- **6a: observed effects, through transitions.** First prove in game that a mod's state
  event map can override a vanilla transition. Then bind effects to the game's
  transitions, check them, and compile changed transitions into the mod's map.
- **6b: authored gating.** Sketched here; it gets its own plan once 6a is done, because it
  needs the Kismet graph, which the exporter doesn't read yet.

## What is already known

- **Many observed effects have a game transition behind them, but one at a time.** A
  survey of the content against the step 4b exports, 2026-11-18:
    - The content has 740 observed effects: 448 on storylets, choices and outcomes, and
      292 that traits add (ME2's paragon, renegade and mission counters; ME3's
      `me3.order.*` and mission bookkeeping). `docs/modding.md` records that the trait
      writes happen at level load or exit, not in a scene's transition.
    - For 559 of the 740, some transition sets the target variable; for 345, to the same
      literal value.
    - By node (the review's survey): 277 nodes have observed effects of their own. 141
      have exactly one candidate transition, and every one of those has a single observed
      effect. No node with two or more observed effects is covered by one transition; 62
      are covered by several (`me1.eden_prime.briefing` by 3350, one of 1992/2120/2127,
      and 3090). 124 have no candidate.
    - Some misses are bools set indirectly, as the parent of a substate, which the survey
      didn't follow. Others are written by Kismet `SetStoryManager*` actions or by the
      save importer (`me2.import.*`).
- **No content names a transition today.** Step 3 found 2125 behind
  `me3.citadel.wrex_confronted` by hand.
- **A transition can do more than the storylet models:** journal entries, codex entries
  and mission counters (step 3).
- **What transition elements the games use** (step 4b exports): bool, int, float, substate
  and localInt in all; function elements in LE1. No exported map contains a `consequence`
  element, and LE2 and LE3 have no Kismet `PMExecuteConsequence` node. Elements with
  `useParam` take the caller's argument: 23 in LE1, 77 in LE2, 174 in LE3. Negative
  increments exist (3, 2 and 7).
- **LE1 has two maps:** `StateTransitionMap` (3,751 events) and `ConsequenceMap` (166),
  with disjoint ids. A ref `me1.trans.N` doesn't say which map holds N; the export's
  `node` does.
- **How a mod adds transitions** (ME3Tweaks Mod Manager's source):
    - Plot Manager Sync (`.pmu`) merges conditionals only. Nothing merges transitions into
      a vanilla map.
    - The starter kit's plot-manager add-in gives a DLC mod a
      `PlotManagerAuto<DLC>.StateTransitionMap`: through autoload's
      `PlotManagerStateTransitionMap` (and `PlotManagerConsequenceMap`) keys in LE1, which
      needs Mod Manager's LE1 autoload ASI, and through a startup package in LE2 and LE3.
      It also writes other things: for LE3, an empty `Conditionals<DLC>.cnd`,
      unconditionally; for LE2, a `BioAutoConditionals` class, a 2DA package and a
      `ConditionalClasses` entry.
    - **Precedent for new ids:** Mod Manager's LE2 email merge writes new transitions (ids
      from 90000) into its merge DLC's `StateTransitionMap`, registered with
      `DLCStartupPackage` and `Package=PlotManagerAuto<DLC>` in its config
      (`M3MergeDLC.AddPlotDataToConfig`). So LE2 reads new ids from a DLC map.
    - **No evidence either way on overriding:** no official map redefines a base id (LE3
      defines no id twice; LE2's only duplicates are 26 identical copies of one shared DLC
      map). Neither Mod Manager nor Legendary Explorer says whether the first or the last
      map to define an id wins; the engine decides that natively.
- **What the harness sees:** it logs Kismet `PMExecuteTransition` nodes and every plot
  write, but not transitions a conversation runs (step 3: 2302 never appeared). A write
  made by a conversation's transition still appears as a write.
- **Call sites are exported** (step 4b): `meplot uses me3.trans.2125` lists its two
  callers, one Kismet node and one conversation reply. Generic setters have many: LE2's
  1369 has 75 usages.

## Decisions

- **The override control comes first,** before any schema or compiler work, as step 3
  proved conditionals by hand before step 5 built on them.
    - A minimal `write-transitions` in the tool builds the control's map. Everything else
      in 6a waits for the answer.
    - The control is a transition Kismet runs without a scene, so the harness logs both
      the run and the write: LE3's galaxy map `Set_Currently_Open_True`
      (`docs/modding.md`, checklist item 6). The overriding definition keeps the original
      elements and adds a write to an unused bool, which shows in the log.
    - The same mod also defines a new id, so the run answers both questions at once (new
      ids are what step 7 needs).
    - If the vanilla definition wins, stop and decide with the user (see Risks).
- **The story-level change is chosen right after the control,** with the user, before the
  change-set rules are designed. A transition change alters every caller, and most
  candidates are generic setters. Criteria:
    - few callers, all known from `meplot uses`;
    - reachable from the user's existing LE3 saves;
    - a change that really needs the transition changed rather than a call site;
    - if the transition is run by a conversation (which the harness doesn't log), the
      check is the write it makes.
- **Delivery without the add-in's side effects.** The tool's `write-transitions` creates
  the map and its ObjectReferencer entry in the mod's startup package itself, and checks
  the map's name against the DLC folder. The registration each game needs (Coalesced
  entries in LE2 and LE3, autoload keys in LE1) is written down from Mod Manager's merge
  DLC and starter kit, and set up once per mod. If the add-in is used after all, it runs
  before any `.cnd` is written, and the tool refuses to proceed if the mod's `.cnd` is
  empty while the change set has conditions.
- **Lift transitions as conditions were lifted.** A storylet, choice or outcome can name
  the transitions its effects mirror: `transitions: [me3.trans.2125]`. LE1 refs are
  resolved to their map (`StateTransitionMap` or `ConsequenceMap`) from the export, and
  the map travels with the ref through checking and compiling.
- **Each bound transition is checked on its own.** For each element of the transition,
  compared with the node's own effects (trait effects excluded):
    - **same:** an effect writes the target with the same value and operator;
    - **different:** an effect writes the target differently, including `=` against an
      increment. An error unless allow-listed with a reason;
    - **game also does:** no effect writes the target. Listed, never an error, because
      storylets compress scenes;
    - **depends on the caller:** a `useParam` element. Resolved to same or different when
      every conversation caller passes the same argument; otherwise listed as unknown,
      because Kismet arguments aren't exported;
    - **not modelled:** `function` and `local*` elements;
    - substates are expanded first: setting one also sets its parent (under `parentOr`)
      and clears its siblings, and those implied writes are compared too.
- **The node's own effects that no bound transition writes are reported as unbound.** They
  are information, not an error: binding is incremental. Effects with a simulated
  right-hand side (`me3.order.{code} = me3.progress.mission_count`) are "not comparable".
- **Trait effects are left out of node checks.** Traits may carry their own `transitions:`
  later; the writes they model happen at level load or exit.
- **Suggestions are a covering set.** For each node, effect by effect, the transitions
  that write that target with that value. Bindings are added by hand from the report,
  starting with the 141 single-candidate nodes, checked one by one.
- **`meplot bind` lifts a transition.** Given a transition ref, it prints the
  `transitions:` entry and the effects written from the game's elements, with canonical
  refs. Its effects replace the node's matching effects, never sit beside them, or the
  simulation would write a target twice (a `+=` would count double). It lifts only
  elements the node already models unless asked to include the rest (journal, codex).
- **Change sets gain `transitions:`.** A bound transition is named with new `effects`.
    - Element forms: `x = <constant>`, `x += <constant>`, `x -= <constant>`, and
      `x = argument`. The effect language gains `argument` for this, as conditions have
      it. Anything else is a compile error naming the effect.
    - Elements the change doesn't touch are copied from the game's definition, including
      substate parents and siblings, `function` elements and `useParam` flags.
    - A transition the check flags as different is refused unless `force: true`.
    - One change set can hold conditions and transitions, all for one game.
    - The compile output lists every caller of each changed transition (`meplot uses`), so
      a change's reach is visible.
- **Consequence elements:** followed in the check, but no game uses them, so that code
  stays minimal and is tested on invented ids only.
- **The export's `wins` assumes the last-mounted map wins.** If the control shows
  otherwise, the exporter and loader are corrected first.

## Steps

### 6a

1. **The tool's minimal `write-transitions`:** create the map in a mod's startup package,
   write the given events, read them back. The per-game registration written down.
2. **LE3 control in game:** override `Set_Currently_Open_True` with an extra write to an
   unused bool, and add one new id. Backups, an installed-file check and restore by hash,
   as in step 3. Record the answer in this plan and `docs/modding.md`.
3. **Choose the story-level change** with the user, by the criteria above.
4. **Schema and loader:** `transitions:` on storylets, choices and outcomes; the validator
   checks that each ref is a transition of the node's game. `docs/schema-evolution.md`.
5. **The binding check,** in `src/storylet/compile/`, reported by `meplot lifted` beside
   the conditions. Tests on invented ids (consequences, substates, `useParam`), and
   real-data tests on 2125 (LE3), 2302 (LE1) and 3568 (LE2, the single candidate for
   `me2.crit.collector_ship_message`).
6. **Suggestions and `meplot bind` for transitions;** the first bindings, counts recorded.
7. **Change sets with transitions:** `argument` in effects; the compile rules;
   `transitions-input.json`; the caller list; tests.
8. **The story-level change in LE3,** built by `storylet compile` and the tool.
9. **LE2 and LE1 controls in game,** then a change in each if the user wants one. LE1's
   autoload route, and its ConsequenceMap, are the least certain.
10. **Record:** `docs/compiling.md`, `docs/modding.md`, `docs/debugging.md`, the README,
    and both plans' Status.

### 6b (sketch)

- **Find where a storylet's scene is gated.** Its bound transitions give the conversation
  lines and Kismet nodes that run them (`meplot uses`). The gate is upstream: the
  conditional a Kismet sequence checks before it starts the conversation, or the
  conversation's own entry conditions. Kismet upstream needs the exporter to follow
  sequence links, which it doesn't do yet.
- **Choice gating is closer to hand.** A conversation reply that a storylet choice stands
  for carries its own conditional or bool check (`usages.json` records it per reply), so
  binding a choice to its reply gives the gate without any Kismet work.
- **Compile a gating change by changing the gate conditional,** after lifting it. That
  reuses step 5. A gate that is a direct bool check (`PMCheckState`, or a conversation
  node with `bFireConditional` false) has no conditional to replace; changing it would
  mean editing the package, which conflicts with other mods, so it is reported as not
  compilable.
- **Most story changes are call-site changes** ("this scene writes something else"), which
  6a's transition overrides can't express without touching every caller. 6b should say
  which of those have a compilable form.

## Risks

- **A mod's map may not override a vanilla id.** Then a changed transition can't ship as a
  replacement. The fallbacks are poor: replacing the base package that holds the map
  (`SFXGameInfoSP_SF.pcc` in LE3), which no other mod could then touch, or a new id plus
  edits to every call site. The control answers this first; if it fails, stop and decide
  with the user.
- **A Kismet control doesn't prove the conversation path.** 2125 runs from a Kismet node
  and from a conversation reply. The story-level run has to check the write a
  conversation's transition makes.
- **A transition has many callers.** The compile output lists them.
- **Effects written outside transitions** (Kismet `SetStoryManager*` actions, the save
  importer, native code) can't be bound or compiled this way. The suggestions report shows
  how many there are.
- **The add-in's side effects** (LE3's empty `.cnd`, LE2's extra classes) would break a
  mixed change set. The tool writes the map itself to avoid them.
- **LE1's route** depends on the autoload ASI. LE1 currently has two autoload ASIs
  installed, a leftover from step 3 that the user hasn't settled.
- **Licence:** transition elements are game data. Bindings and lifted effects in the
  content are single facts, like lifted conditions; the export and generated mod sources
  stay in `build/`.

## Review

By a fresh-context agent, 2026-11-18, given only this plan and pointers to the code and
data. Twelve findings. The ones the plan's shape rests on were checked before applying
them: the trait split (292 of 740), the harness not logging conversation transitions (its
README), and the add-in's unconditional empty `.cnd` (`StarterKitAddins.cs`).

1. **The binding unit and suggestion rule didn't fit the data** (high). No multi-effect
   node is covered by one transition, so "content also does" as an error would block every
   real binding. Resolved: each bound transition is checked on its own; uncovered effects
   are reported as unbound; suggestions are a covering set.
2. **Trait effects weren't addressed** (high). 292 of the 740 come from traits and are
   written at level load or exit. Resolved: left out of node checks; the count corrected.
3. **The deciding experiment came last** (high). Resolved: the LE3 control is step 2,
   built by a minimal `write-transitions`, and the story-level change is chosen before the
   compiler rules.
4. **The harness doesn't log conversation transitions** (medium). Resolved: the control is
   a Kismet transition plus an observable write; the story-level run checks writes.
5. **The add-in has side effects; Mod Manager's email merge is a precedent** (medium).
   Resolved: the tool writes the map itself, following the merge DLC's registration; the
   empty `.cnd` is guarded against.
6. **LE1's ConsequenceMap** (medium). Resolved: the map travels with the ref.
7. **Consequence elements are untestable on real data** (medium). Resolved: minimal code,
   invented-id tests.
8. **`useParam` elements can't be decided** (medium). Resolved: a "depends on the caller"
   category, resolved from conversation callers when they agree; `argument` added to the
   effect language for change sets.
9. **The check's categories were underspecified** (medium). Resolved: operator mismatch is
   "different"; `-=` compiles; substates are expanded; simulated right-hand sides are "not
   comparable".
10. **Overriding a transition is blunt** (medium). Resolved: the story-level change is
    chosen early, by criteria including few callers, and 6b notes that most story changes
    are call-site changes.
11. **`bind`'s output would duplicate effects** (low). Resolved: it replaces the node's
    matching effects and lifts only modelled elements by default.
12. **Smaller points** (low). Resolved: `wins` corrected if the control disagrees; the LE2
    test transition named (3568); the map name checked against the folder; the LE1
    autoload ASI listed under risks.

## Status

- 2026-11-18: plan written, from a survey of the content against the step 4b exports and a
  reading of Mod Manager's starter kit and Plot Manager Sync. Reviewed; findings applied.
  6a starts with the tool's minimal `write-transitions` and the LE3 control.
- 2026-11-18: **step 1 done:** the tool's `write-transitions` writes events into a mod's
  `PlotManagerAuto<DLC>.StateTransitionMap`, copying instance versions from the game, and
  reads them back. The registration the starter kit's plot-manager add-in writes for LE3
  matches the official DLC: Coalesced `Engine.StartupPackages` entries
  `DLCStartupPackage=Startup_<name>`, `dlcstartuppackagename=Startup_<name>_INT` and
  `Package=PlotManagerAuto<DLC>`.
- 2026-11-18: **step 2, LE3 control: the override didn't take.**
    - The mod (`DLC_MOD_StoryletProof`, plot-manager data added) carried step 3's control
      conditional (1660 as false) and transition 81 (`Set_Currently_Open_True`) redefined
      to also set the unused bool 22008.
    - On save 10, 1660 read false, so the mod was loaded. Opening the galaxy map ran 81
      (logged from its Kismet node) and wrote 17700, but 22008 was never written: the game
      ran its own definition.
    - Two explanations remain, which this run can't separate: the game keeps the base
      definition of an id that a DLC map redefines, or the mod's map isn't read at all.
      Separating them needs a transition with a new id run in game, and nothing calls a
      new id; the harness can't run transitions.
    - Per the plan, work stops here until the user decides how to go on.
- 2026-11-18: **step 2 answered: a mod's map adds transitions but can't override them.**
    - The user chose to test new ids first. The mod's map gained transition 90000, a new
      id setting the unused bool 22013. Both were run from the console with LE3's
      `BioTransition <id> <argument>` cheat, which needs no scene.
    - `BioTransition 81 0` wrote 17700 and not 22008, again. `BioTransition 90000 0`
      wrote 22013. So the mod's map is read, a new id in it runs, and the base game's
      definition of an id wins over the mod's.
    - The exporter's `wins` for transitions is corrected to the earliest used definition
      in mount order (it assumed the latest, as for conditionals). `docs/gamedata.md` and
      `docs/modding.md` record the route.
    - Changing a vanilla transition therefore needs another delivery. Candidates, for the
      user to choose: a new id plus edits to every caller; a Mod Manager merge mod that
      replaces the base map export in `SFXGameInfoSP_SF.pcc`; or bindings and checks only,
      with delivery left to later steps. Steps 4 to 6 (schema, check, bindings) don't
      depend on the choice and go ahead.
- 2026-11-18: **steps 4 and 5 done**, while the delivery question waits for the user.
    - `transitions:` on storylets, choices and outcomes; the loader requires refs of the
      storylet's game, and `storylet validate` requires them in the plot database.
      `docs/schema-evolution.md` has the entry.
    - The binding check is `src/storylet/compile/effects.ts`, reported by `meplot lifted`
      after the conditions. Invented-id tests cover consequences, substates, `useParam`
      from conversation and Kismet callers, and `-=`. The real-data test binds 2125 (LE3),
      2302 (LE1) and 3568 (LE2): all three are "same".
    - LE1's two maps share no id, so a ref needs no map; the "map travels with the ref"
      decision is dropped.
    - The first content binding: `me3.citadel.wrex_confrontation` to `me3.trans.2125`,
      same.
- 2026-11-18: **step 6 done.**
    - `meplot suggest` lists the transitions that make each node's observed effects, with
      a greedy cover, and marks candidates nothing calls. `meplot bind NODE=meN.trans.ID`
      prints the node's `transitions:` and its effects in the game's form (`--all` adds
      the writes the node doesn't model).
    - Before binding: 273 nodes with observed constant effects not yet bound; 153 made by
      one transition, 141 of them with no other candidate (the survey's count); 67 made by
      several, 32 partly, 21 by none.
    - 138 of the 141 bound, each checked against its transition's name and callers. 52
      written out, and 86 suicide mission outcomes through a `death` field in each
      template binding (the shared `roster` carries it for its 12 squadmates). The other
      three are left unbound because nothing calls their transition.
    - Result: 139 bound nodes, all same; 310 writes the game also makes. Loaded content,
      `storylet validate` and seeded `simulate` runs are identical before and after apart
      from the new key.
    - After binding: 135 nodes left; 15 made by one transition, none of them a safe single
      candidate; 67 by several, 32 partly, 21 by none.
- 2026-11-19: **step 3 answered, and the delivery question.**
    - The user picked LE3's `Set_Wrex_Has_Confronted_True` (2125) as the first test.
    - Changing a vanilla transition replaces it in place, for every caller. New scenes
      will get new ids in the mod's own map.
    - Mod Manager's merge mods can't target `SFXGameInfoSP_SF.pcc`, so the in-place route
      is a DLC copy of that package.
    - Steps 7 and 8 have their own plan, `2026-11-19-transition-change-sets.md`.
- 2026-11-19: **steps 7 and 8 done** (`2026-11-19-transition-change-sets.md`).
    - A DLC copy of `SFXGameInfoSP_SF.pcc` changes a vanilla transition, proved in LE3
      with 2125.
    - Change sets take `transitions:`, compiled by `storylet compile` into the input of
      the tool's `override-transitions`.
    - `wrex-confrontation-marked` compiles to the change tested in game.
    - Left: step 9 (the LE2 and LE1 controls) and step 10 (the records, partly done with
      each step).
- 2026-11-20: **step 9 done** (`2026-11-19-le2-le1-transitions.md`).
    - LE2: a vanilla transition changes only by replacing the base `Startup_INT.pcc`. A
      DLC copy is ignored.
    - LE1: a DLC copy of `BIOC_Materials.pcc` changes it, as in LE3. A copy over the base
      file isn't loaded while the mod is installed.
    - In all three games a mod's own map adds ids but can't override a base one, and new
      ids in it run.
    - `storylet compile` accepts LE1 and LE2 change sets, and each README names that
      game's package and route. The four control changes compile to the inputs tested in
      game.
    - No story-level change was made in LE2 or LE1; the plan left that to the user.
    - Step 10's records are done for every step: `docs/compiling.md`, `docs/modding.md`,
      `docs/gamedata.md` and `docs/debugging.md`.
- 2026-11-20: 6b started, with its own plan and review: `2026-11-20-gating.md`. The review
  corrected step 3's LE1 and LE2 gates: 1065 gates 2302 only through a second level and
  bool 5331, and LE2's deciding 738 check is in `BioD_Nor_104aCommIM`, not `BioP_Nor`.
- 2026-11-21: **6b done** (`2026-11-20-gating.md`).
    - `meplot gates` finds what the game checks before a bound node, through Kismet and
      conversations; the node report says how far the content has each check, and
      `compile` reports a changed condition's reach.
    - Four gates the content already meant were lifted, with validation and seeded
      simulations unchanged.
    - In LE1, `udina-spectre-greeting-repeats` changed Zhu's Hope's lifted gate (671), and
      the docking-bay scene replayed in game as the change says.
    - Step 6 of the parent plan is done.
