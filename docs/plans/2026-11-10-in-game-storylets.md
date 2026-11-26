# Storylets in the game

## Goal

Make the storylet content in `content/` the source of truth for the trilogy's plot logic
in the game itself, and use that to make and test plot changes.

- Changes made in the storylet content are compiled into each game's native plot logic and
  delivered as mods (see `docs/modding.md`).
- Plot changes come in two kinds: rerouting existing content, and new unvoiced scenes.
  Each change is checked offline against the storylet graph first and then played in the
  game.

This is a long programme, not one change. The plan fixes the order of work and the checks
that keep each step honest. Steps after milestone A are sketched loosely and will get
their own plans.

## What maps onto the game, and what doesn't

The review (below) corrected the first draft here. Only part of the content corresponds to
something in the game:

- **Lifted conditions** (51: 4 ME1, 25 ME2, 22 ME3). Conditions with a `ref: meN.cond.N`
  are BioWare's conditionals, copied verbatim. These map one-to-one onto game
  conditionals.
- **Observed effects.** Effects that write a real plot variable, such as
  `me3.order.{code} = me3.progress.mission_count`. The game already writes these somewhere
  (a transition, a Kismet node, a conversation); the storylet mirrors that write. No
  content references a transition by id today.
- **Authored logic.** Storylet and choice `requires`, such as
  `me3.order.ProCit > 0 && me3.order.KroGar == 0`. These summarise the game's gating, but
  no single game conditional stands behind them.
- **Simulation-only.** `story.*` variables, player policy (`story.shepard.style`), and
  modeling shortcuts recorded in `notes`. Some effects mix kinds: a real target with a
  simulated right-hand side, such as the paragon bonus in `me3.mission`.

## Decisions

- **Compile, don't host.** The game keeps evaluating its own conditionals and transitions;
  the compiler generates replacements for the ones a change touches. Running the storylet
  engine inside the game through an ASI plugin would need native hooks into three engine
  builds, and is out of scope.
- **The mod is the difference from vanilla.** Unchanged content needs no patch. The
  compiler emits only changed conditionals, new conditionals, new scenes and new
  variables.
- **Changing a lifted condition is the first target.** It maps directly onto a game
  conditional, so it can be compiled and patched before anything else exists.
- **Changing an observed effect or authored logic needs the game's call sites.** Changing
  what a transition does affects every caller, and changing gating means finding the
  conversation node or Kismet sequence that checks it. Neither is compiled until the
  exporter (step 4) has mapped them.
- **The game is the reference, not the plot database.** The plot databases are BioWare's
  development database and include elements that never shipped. Compiled output is checked
  against the game's own compiled conditionals.
- **Delivery per game.** These routes are to be confirmed by step 3:
    - LE1: conditionals live in `PlotManager.pcc`. Plot Manager Sync works for LE1 and
      overrides a vanilla conditional (confirmed in game by step 3). DLC mod for new
      packages and TLK, loaded through ME3Tweaks' `AutoLoad.ini` hook. Config through
      `.m3cd` deltas.
    - LE2: Plot Manager Sync for changed and new conditionals (overriding a vanilla
      conditional confirmed in game by step 3); DLC mod for new packages and TLK.
    - LE3: a DLC mod with its own conditionals file, packages and TLK. Overriding a
      vanilla conditional's ID from the mod's `.cnd` works (step 3, confirmed in game;
      `docs/modding.md`, "LE3").
- **Generated data stays out of git.** Anything read from game packages goes to `build/`.
  Only our own compiler, content and mod sources are committed, per
  `docs/data-sources.md`.

## Steps

### 1. Classify content and define the compilable subset

- Tag every condition and effect as lifted, observed, authored or simulation-only (see
  above). Add a validator report that lists them per storylet.
- Define the subset of the expression language the compiler accepts, and have the
  validator flag conditions outside it when they are marked for compiling. Known gaps:
    - `pycompat.ts` reproduces Python's semantics, not UnrealScript's. `/` is true
      division; UnrealScript `int / int` truncates.
    - `?:`, `count`, `seen`, `total` and string enums have no direct counterpart in the
      game's formats. `seen()` (38 uses) needs a mod-owned plot variable per storylet.
    - Lifted code uses none of `?`, `%` or `/`, so it is already in the subset.
- Write the reverse mapping from canonical refs to each game's local ids. LE3 stores ME1
  variables at plot id +10000 (element id +25000); content uses the canonical
  `me1.bool.N`.
- Files: `src/storylet/validate.ts`, `src/storylet/model.ts`, `src/meplot/catalog.ts`, a
  new `src/storylet/compile/` module.

### 2. In-game test harness

Every later step needs to reach a known plot state in the game and see what the game does.

- Find or build test saves at chosen plot states. Options: edit plot variables in a save
  with a community save editor, or set them from the console.
- Find a way to observe plot reads and writes while playing, such as a plot-logging ASI
  plugin (loaded by the bink proxy, with its launcher-skip option off).
- Record the setup in `docs/modding.md`.

### 3. One manual proof per game

- Use Legendary Explorer's Asset Database by hand to find where one lifted conditional is
  used. Pick one per game with a single, easily reached scene.
- Patch it by hand: LE3 first (DLC conditionals file, overriding the vanilla ID), then LE2
  (Plot Manager Sync), then LE1.
- With the harness, confirm the scene behaves as in vanilla with the conditional rewritten
  unchanged. Then change it on purpose and confirm the behaviour changes as predicted.
- Record results in `docs/modding.md` (corrections) and `docs/debugging.md` (surprises).
  Pin the ME3Tweaks Mod Manager and Legendary Explorer versions used.

### 4. Export from the game packages

A tool that reads a game install and writes JSON to `build/gamedata/<game>/`. This is not
small; the Asset Database's scanner shows what coverage is needed.

GPL code stays out of this repository (see Licensing under risks). Two ways to build the
tool, to be chosen in step 4's own plan:

- **Separate GPL exporter (recommended).** A C# tool on LegendaryExplorerCore, in its own
  repository under GPL-3.0, that only writes JSON files. This repo reads the JSON and
  never links, imports or copies the tool's code. That is the same arrangement as the plot
  databases, which are downloaded from Legendary Explorer at run time and not vendored.
  The tool can reuse the Asset Database's scanning code.
- **Our own reader in TypeScript, with no GPL code.** Written from format documentation
  and inspection of the files, not by transcribing Legendary Explorer's source. Much more
  work: it would need to handle package compression (to check what LE uses), and decompile
  UnrealScript bytecode, conversations and LE3's `.cnd` format. Worth it only if even a
  separate GPL tool is unacceptable.

- **Compiled conditionals**, decompiled: the reference for compiler output.
- **State event maps**: what each transition actually does, including substate rules that
  update parent bools.
- **Call sites**: for each conversation node, Kismet plot node and script call, which
  conditional, transition or plot variable it touches, and where. Match the Asset
  Database's coverage; it misses Coalesced files and arbitrary UnrealScript.
- Load the JSON in `src/meplot` as a layer below the plot graph, with `meplot` commands to
  show what reads or writes a variable. Tests that need it skip without it, like the
  catalog tests without `pnpm meplot fetch`.
- Every check in this repo must pass without the tool or .NET installed.

### 5. Milestone A: lifted conditions

- Compare all 51 lifted conditions with the game's compiled code from step 4. Record
  differences between the database and the game in `docs/debugging.md`.
- Compile all 51 into each game's format, and compare with the exported game code. This is
  the compiler's main test.
- Generate mod sources into `build/mod/<game>/`. Building and installing them stays a
  manual step with ME3Tweaks Mod Manager.
- Make one real plot change per game through the compiler, and play it with the harness.

### 6. Effects and authored logic

Separate plan, after milestone A. Uses the state event maps and call sites to compile
changes to observed effects and to authored gating, at the place the game checks it.

### 7. Minimal new scene

- Extend the schema with scene content: speakers, lines, and choices that map to the
  storylet's choices. Record the change in `docs/schema-evolution.md`.
- Claim and publish a plot ID range per game for mod-owned variables. Teach the validator
  that variables in that range have no plot-database entry. Move the `story.*` variables
  the scene needs into it, plus any `seen()` state it compiles.
- Placement: avoid overriding a vanilla conversation package wholesale, since that
  conflicts with every other mod that touches it. Check first whether a merge mod can add
  a branch, or use an email or terminal.
- Compile one unvoiced scene in LE3, gated by one storylet condition and setting one
  mod-owned variable. Confirm how line timing works without audio.

### 8. Breadth

Port the remaining quests (65 of 176 quest plots bound, `pnpm storylet coverage`). A plot
change can only be traced through storylets that exist.

### 9. Plot-change experiments

- The loop: change the content, compare simulation outcomes and reachability against the
  unchanged baseline, list affected scenes from the call sites, compile, then play.
- Each experiment gets its own short plan.

### 10. Compiling the graph into the game

Compile the whole storylet graph back into the game, not only change sets: a generated
game layer of every plot check and write, mapped to the storylets that stand for them.
Plan and review: `2026-11-24-graph-compile.md`.

## Order of work (the user's decision, 2026-11-25)

The aim is the first large change, Shepard indoctrinated by the Reapers at the start of
ME2, with custom unvoiced conversations as the MVP. Three repositories work in parallel.

- **This repository:**
    1. The digest test and the engine's state (`2026-11-24-storylet-system-review.md`,
       steps 1 and 2).
    2. Overlays and ids (its step 3, with its own plan).
    3. The scene format: several speakers, branching, male and female text (its step 5,
       moved up). It is what the editor's conversation writer reads.
    4. The ME2 route, in a plan still to write:
        - LE2 `mod_ids`, including a TLK range;
        - an overridden LE2 level and LOC package loading, and an LE2 conversation
          playing;
        - a mod ME2 variable reaching LE3 through the save import;
        - one LE2 conversation with a line spoken by a voice (a point of interest), to
          answer three questions from the editor's speaker research: whether a line whose
          speaker resolves to nothing plays or ends the conversation, what name LE2's
          subtitle shows for such a speaker, and whether LE2 holds unvoiced lines for the
          matinee's length as LE3 does;
        - `.pmu` adding a new LE1 and LE2 conditional id, and overriding a DLC-defined
          one.
    5. Editing an existing conversation node, in LE2 and LE3
       (`2026-11-24-graph-compile.md`, step 1).
    6. The path bundle, then the summariser (`2026-11-25-path-summaries.md`, steps 2 and
       3).
    7. The rest of the graph compile, as changes need it: the game layer generated, units
       mapped where a change reaches, and a check that the critical path still plays.
- **me-storylet-level-editor** writes every mod (`2026-11-24-graph-compile.md`,
  Decisions): a package read and write round trip, then one unvoiced LE3 conversation
  replacing `add-conversation`, then LE2.
- **me-gamedata-export** keeps to reading the games: conversation start kinds, plot
  streaming and streaming states (graph compile step 2), then text, speakers and the
  dialogue wheel (path summaries step 1). The editor checks its own reader against these
  instead of rebuilding them.

The reasons:

- Build first what everything else builds on: the engine, overlays and the scene format.
- Prove early what could break the design: LE2 overrides, the ME2-to-ME3 import, and
  `.pmu` for new and DLC-defined conditionals. Each is a cheap yes-or-no test.
- Reach the MVP before covering the whole game. Covering every unit first would spend most
  of the effort before the first ME2 scene could play.

## Risks / open questions

- **Unbound conditionals.** Many game conditionals aren't bound to any storylet. A change
  to a variable they read has effects the storylet graph can't see until the call-site
  export exists.
- **Storylet granularity.** Some storylets compress many game beats into one. Compiling
  changes to them may need finer storylets first.
- **Rules outside plot logic.** ME3's final ending logic is native code, and EMS and war
  assets live partly outside plot logic. Experiments can change the inputs to these but
  not the rules themselves.
- **Cross-game carry-over.** LE2 and LE3 read earlier games' state through the save
  importer. A change in LE1 only reaches LE2 if it lands in variables the importer copies.
- **Tooling churn.** Merge-mod formats, Plot Manager Sync and LE1's DLC support have
  changed across ME3Tweaks Mod Manager versions.
- **Licensing.** The repo has no licence yet; the choice is deferred. Decided 2026-11-10:
  limit or avoid GPL code. Anything linking LegendaryExplorerCore (GPL-3.0) must itself be
  GPL-3.0, so such code lives outside this repo and talks to it only through data files
  (step 4). The FSF treats programs that exchange data at arm's length as separate works.
  ME3Tweaks Mod Manager and Legendary Explorer are used as tools; their output (merge
  mods, packages) is our data, not their code.
- **Legal.** Stay non-commercial and single-player, ship only our own packages and deltas,
  and don't touch copy protection or the launcher (`docs/modding.md`).

## Review

A fresh-context agent reviewed the first draft on 2026-11-10, reading only the plan and
the code and docs it pointed to. Claims marked "checked" were re-verified before resolving
them.

1. **Only lifted conditions have game counterparts** (high; checked: 51 `ref:` conditions,
   no transition refs in content). The first draft said conditions become conditionals and
   effects become transitions. Resolved: new section "What maps onto the game", and
   milestone A covers lifted conditions only.
2. **"Game-backed vs simulation-only" was too coarse** (high). Effects that mirror a game
   write would have been emitted twice. Resolved: four kinds in step 1.
3. **`pycompat.ts` is Python's semantics, not BioWare's** (medium; checked in the file
   header). Resolved: step 1 defines a compilable subset and lists the gaps.
4. **The plot database isn't the game** (high). The planned round trip compared against
   the database, which the validator already does. Resolved: the game's compiled
   conditionals are the reference (Decisions, steps 4 and 5); noted in `docs/modding.md`.
5. **Canonical refs need mapping back to local ids** (medium). Resolved: step 1.
6. **Overriding a vanilla LE3 conditional is unproven** (medium). Resolved: marked
   unconfirmed in Decisions and `docs/modding.md`; step 3 tests it first.
7. **The exporter should dump state event maps** (high). Resolved: step 4.
8. **No in-game test harness** (high). Resolved: new step 2.
9. **`seen()` has no game state** (medium; checked: 38 uses). Resolved: steps 1 and 7.
10. **The planned compiler tests were weak** (medium). An empty mod for unchanged content
    is true by construction, and offline evaluation would compare our parser with itself.
    Resolved: step 5 compiles all 51 and compares with exported game code.
11. **A new branch on an existing conversation overrides a vanilla package** (medium).
    Resolved: step 7 placement rule.
12. **LE1 DLC loading may need the bink proxy** (medium). The legal caution in
    `docs/modding.md` was about the proxy's launcher-skip option, not the proxy. Resolved:
    clarified there.
13. **Some rules can't be compiled** (medium). Resolved: listed under risks.
14. **Licensing** (low). The licence choice is deferred, with GPL to be limited or
    avoided. Resolved for step 4: GPL code stays in a separate tool (see risks).
15. **File names stated as fact** (low). Resolved: marked unconfirmed.
16. **Use Plot Manager Sync instead of hand-written merge mods for LE1/LE2** (high;
    checked: ME3Tweaks blog, June 2021, LE1 not yet supported then). Resolved: delivery
    routes; `docs/modding.md` corrected, since it had said LE2 conditionals can't be
    changed from a DLC at all.
17. **Legendary Explorer's Asset Database already indexes plot usages** (high). Resolved:
    used by hand in step 3, and the model for step 4.
18. **Narrow the first milestone to lifted conditions** (high). Resolved: milestone A,
    with effects deferred to their own plan.

## Status

- 2026-11-10: plan written and reviewed; review findings applied. No steps started.
- 2026-11-10: licence deferred; GPL code kept out of this repo (step 4, risks).
- 2026-11-11: step 1 started, with its own plan and review:
  `docs/plans/2026-11-10-classify-and-subset.md`. Changes to this plan's step 1:
    - The reverse id mapping comes first, because a plot variable only counts as game
      state in a game that holds it. The Genesis storylets (ME2) write `me1.*` variables,
      which LE2 doesn't have.
    - `seen()`/`chose()` are their own input class, not simulation-only.
    - Stand-ins for engine checks (the `persuasive` conditions, invented trait amounts)
      can't be derived. They are flagged in the report, and a schema marker is decided in
      step 6.
- 2026-11-11: step 1 done (`docs/compiling.md`):
    - `pnpm storylet kinds` reports the kinds.
    - `validate --compile` checks marked conditions against the compilable subset, and
      `Catalog.localIds` maps canonical refs to local ids.
    - All 51 lifted conditions are in the subset. So are 189 of the 425 other conditions.
    - The subset is inferred from the plot databases. Step 3 or 4 should confirm it
      against the games.
- 2026-11-14: step 2 started, with its own plan and review:
  `docs/plans/2026-11-14-test-harness.md`. Decided with the user:
    - Saves are read and written by a command-line tool in the user's Trilogy Save Editor
      fork, through JSON.
    - Plot activity is observed by a custom ASI (PlotHarness) in a sibling repository,
      built on LExSDKv2. It also sets and dumps plot state from the console.
- 2026-11-14: step 2 built, not yet run in the game. Setup, workflows and the in-game
  checklist are in `docs/modding.md` ("Test harness"). Step 2 is done once the checklist
  passes for at least LE3.
- 2026-11-17: step 2's first in-game run (LE3): the ASI's hooks install. One attribution
  bug found and fixed in the ASI. Then items 3, 4 and 5 passed: the ASI and the save
  editor read the same values, and values set in game survive save and reload. Left: items
  1, 6 (a story scene) and 7.
- 2026-11-17: item 6 passes on Priority: Thessia. The model's mission bookkeeping matched
  the game's; its trait amounts didn't, as expected. Left: items 1 and 7.
- 2026-11-17: item 7 passes (LE3 reads the ME1 table of the LE2 save it imports). All
  checklist items but 1 pass in LE3; item 1 waits on the user's decision to drop it.
- 2026-11-17: **step 2 done.** Checklist item 1 was dropped (PlotHarness logs the same
  Kismet nodes); every other item passes in LE3. LE1 and LE2 haven't been run in game.
  Step 3 not started.
- 2026-11-17: step 3 started, with its own plan and review:
  `docs/plans/2026-11-17-manual-proof.md`. Changes to this plan's step 3:
    - LE3's DLC override of a vanilla conditional has a precedent: BioWare's
      `DLC_UPD_Patch01` redefines conditional 2078.
    - The mechanism is proved first on a harmless control (a cabin model-ship
      conditional), then on Wrex's Citadel confrontation (`me3.cond.1043`).
- 2026-11-17: step 3's LE3 proof is done: a DLC mod's `.cnd` overrode a vanilla
  conditional, first a harmless control, then Wrex's Citadel confrontation, which played
  as predicted. LE2 and LE1 are next.
- 2026-11-18: step 3's LE2 proof is done: Plot Manager Sync overrode a vanilla
  conditional, first a harmless control, then the Illusive Man's Collector Ship message,
  which played as predicted. LE1 is next.
- 2026-11-18: **step 3 is done.** LE1's proof passed too: Plot Manager Sync overrode a
  harmless control, then Virmire's opening conditional, and the salarian distress call
  opened Virmire in a career with no world done. In all three games, a mod's version of a
  BioWare conditional changed what the game did, and the storylet's modelled effect was
  the write the game made. Each scene also wrote things the storylets lack (journal and
  codex entries, mission counters), recorded in the step 3 plan for later steps.
- 2026-11-18: step 4 started, with its own plan and review:
  `docs/plans/2026-11-18-game-export.md`. It is split into 4a (packages, conditionals and
  a `compile` command: what step 5 needs) and 4b (state event maps and call sites). The
  exporter also compiles, because LE1 and LE2 bytecode can only be compared inside its
  package, and it refuses modded installs.
- 2026-11-18: step 4a is done: the exporter (`C:\dev\me-gamedata-export`, separate,
  GPL-3.0) writes every game's conditionals and package list, and compiles. Every LE1 and
  LE2 conditional and all 51 lifted ones recompile to the game's exact bytes.
  `meplot gamecode` shows the game's code beside the plot database's. Step 5 can start; 4b
  (state event maps and call sites) is for step 6.
- 2026-11-18: step 5 started, with its own plan and review:
  `docs/plans/2026-11-18-lifted-conditions.md`. Changes to this plan's step 5:
    - Step 3's three changes are replayed offline against its proven mod files, not re-run
      in game.
    - One new change is played, in LE3.
- 2026-11-18: step 5's compiler works offline. Each game's conditional syntax is read and
  written exactly (every conditional in the subset round-trips), all 52 lifted conditions
  (739 added) match the game's code, and `pnpm storylet compile` turns a change set in
  `changes/` into mod sources. Step 3's three proven mods come out identical when compiled
  from change sets. Left: one new LE3 change played in game.
- 2026-11-18: **step 5 is done.** A change set compiled by `pnpm storylet compile` played
  in LE3: making Tali's admiralty depend on Shepard presenting the evidence turned her
  into an exile in her conversations on a save where the game makes her an admiral. The
  change was written with `!`, which LE3's own code never uses, so the compiler's rewrite
  of it is now proven in game too. Step 6 is next; it needs step 4b (state event maps and
  call sites).
- 2026-11-18: **step 4 is done** (4b: transitions and call sites). Each export now says
  what every transition sets and every place a conditional, transition or plot variable is
  used, down to the conversation line, and covers every Kismet node the harness logs have
  recorded. `meplot uses` and `meplot effects` show them. Step 6 can start.
- 2026-11-18: step 6 started, with its own plan and review:
  `docs/plans/2026-11-18-effects-and-gating.md`. Split into 6a (observed effects, through
  transitions) and 6b (authored gating, sketched). 6a begins with an in-game control:
  whether a mod's state event map can override a vanilla transition, which nothing in the
  game data or the tools' source answers.
- 2026-11-21: **step 6 done.** 6a (observed effects, through transitions) and 6b (authored
  gating: `2026-11-20-gating.md`). A gate the finder found, lifted and changed by a change
  set, gated its scene in LE1 as the change says. Step 7 (a minimal new scene) is next.
- 2026-11-21: **step 7a done** (`2026-11-21-new-scene.md`). A storylet the game never had,
  Admiral Tali's email, compiled through a change set into an LE3 DLC mod. It was played
  in game: sent when its new conditional held, not sent when it didn't, with our text, and
  a save made with the mod loads without it. 7b, a conversation with choices, needs its
  own plan.
- 2026-11-22: **step 7b done** (`2026-11-21-tali-conversation.md`). A conversation the
  game never had, Tali after peace, compiled through a change set into an LE3 DLC mod:
  unvoiced, with Shepard's line, a wheel of two choices and Tali's answers. It was played
  in game: it starts once from Tali's engineering Kismet, each choice sets its own bool,
  every line lasts its length, and a save made with the mod loads without it. Step 7 is
  done.
- 2026-11-22: **step 8a done** (`2026-11-22-me3-breadth.md`). `storylet coverage` now
  counts ME3's DLC missions and lists 7 cut plots it doesn't count. Every live base-game
  ME3 quest is bound: the asari councilor's briefing gates Thessia, and Jacob's mission is
  ported with Traynor's unlock. ME3 reads 25 of 39. Next in step 8: the Omega, Leviathan
  and Citadel DLC (14 missions), then ME2 and ME1, each with its own plan.
- 2026-11-23: **step 8b done** (`2026-11-23-leviathan.md`). The Leviathan DLC is ported:
  Hackett's message, three visits to Bryson's lab and three missions, gated by the game's
  conditionals, replacing the side-ops stand-in. The lab is a hub, not a mission. ME3
  reads 29 of 39. Next in step 8: the Omega and Citadel DLC, then ME2 and ME1, each with
  its own plan.
- 2026-11-23: **step 8c done** (`2026-11-23-omega.md`). The Omega DLC is ported: Aria in
  Purgatory (base game), her message and offer, then the trip to Omega as one automatic
  chain of four missions and two bunker visits, with Aria's redemption/vengeance score,
  the reactor, Petrovsky's fate and Aria's terms. ME3 reads 34 of 39. Next in step 8: the
  Citadel DLC, then ME2 and ME1, each with its own plan.
- 2026-11-23: **step 8d done** (`2026-11-23-citadel-dlc.md`). The Citadel DLC is ported:
  Hackett's message, the apartment, the four missions and their briefings as one automatic
  chain, the clone's fall, the wrap-up and the party, with the DLC's two war assets. ME3
  reads 39 of 39. Next in step 8: ME2 and ME1, each with its own plan.
- 2026-11-23: **step 8e done** (`2026-11-23-me2-loyalty.md`). ME2's cut plots are derived
  from the game data and left out of coverage; every loyalty mission binds the decision
  its plot records; Kasumi's and Zaeed's DLC recruitments are bound. ME2 coverage reads 28
  of 47. Next in step 8: ME2's 19 N7 assignments (step 8f), then ME1, each with its own
  plan.
- 2026-11-23: **step 8f done** (`2026-11-23-me2-n7.md`). ME2's 19 N7 assignments are
  ported, gated by the galaxy map's own conditionals, which live on its objects rather
  than in Kismet or 2DA tables. ME2 coverage reads 47 of 47. Next in step 8: ME1, with its
  own plan.
- 2026-11-23: **step 8g done** (`2026-11-23-me1-cut-and-bdts.md`). ME1's six cut plots are
  derived from the game data, and Bring Down the Sky is ported. ME1 coverage reads 22
  of 83. Next in step 8: ME1's side quests in three steps (8h the Citadel, 8i Feros,
  Noveria and the squad, 8j the uncharted worlds), each with its own plan.
- 2026-11-23: **step 8h done** (`2026-11-23-me1-citadel-side-quests.md`). The Citadel's 19
  side-quest plots are ported in 40 storylets, and the escape from the grounded Normandy
  is a player storylet, so the two quests placed only while grounded can be played. ME1
  coverage reads 41 of 83. Next in step 8: 8i, Feros, Noveria and the squad.
- 2026-11-23: **step 8i done** (`2026-11-23-me1-feros-noveria-squad.md`). Feros, Noveria
  and Garrus's and Tali's quests are ported in 21 storylets. Feros gains a player-chosen
  trip to ExoGeni and the game's rule for the colony's fate, which corrects a reversed
  binding of the colonist counter; Peak 15 gains three automatic beats. ME1 coverage reads
  55 of 83. Next in step 8: 8j, the uncharted worlds.
- 2026-11-23: **step 8j done** (`2026-11-23-me1-uncharted-worlds.md`). ME1's uncharted
  worlds are ported in 44 storylets: the five collections, gated by where their items are,
  and SP100 to SP126. A count of uncharted landings stands in for time passing in the
  squad's talks. AND-parent substates no longer clear their siblings. ME1 coverage reads
  84 of 84, so every quest plot in the trilogy is bound and step 8's coverage target is
  met. Next: step 9, or the further breadth in the README's roadmap.
- 2026-11-24: step 9 started, with its first experiment's plan and review:
  `2026-11-24-rannoch-peace-experiment.md`. Quarian–geth peace without the Geth Fighter
  Squadrons mission. The model's Rannoch first had to match the game: its peace score and
  Rannoch's landing gate are now the game's.
- 2026-11-24: **step 9's first experiment is done** and its prediction held in game. With
  conditional 157 alone changed, a genuine LE3 save that skipped GthLeg got the peace
  score the model predicted (6) and the peace options; the user chose peace. The loop now
  runs end to end: change, `storylet experiment`, the reach, compile, play.
- 2026-11-24: step 9's second experiment planned and reviewed:
  `2026-11-24-legion-scene-transition.md`. A new Legion scene before Rannoch whose choice
  runs a transition of our own, adding 1 to the peace score the game reads later.
- 2026-11-24: **step 9's second experiment is done.** In game, the Legion scene's
  "prepare" reply ran transition 9000 from the mod's own map, and the peace score moved
  from 0 to 1. New scenes can now write anything a transition can, and
  `storylet experiment` predicts what such writes change (over 2000 careers, peace from
  8.8% to 10.8%).
- 2026-11-24: step 10 added, planned and reviewed: `2026-11-24-graph-compile.md`. Its
  first step proves an edit to an existing conversation node, in an overridden LOC
  package.
- 2026-11-25: the user adopted an order of work across this repository, the editor and the
  exporter ("Order of work"), aimed at the first large change in ME2. Step 10's plan was
  renamed from `2026-11-24-graph-export.md`, so that "export" means only reading the
  games. The editor writes every mod.
