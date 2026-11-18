# Step 4: export from the game packages

Step 4 of `2026-11-10-in-game-storylets.md`. A tool reads a game install and writes JSON
to `build/gamedata/<game>/`; this repo loads the JSON below the plot graph. Step 5 then
compares and compiles the lifted conditions against what the export holds.

The step is split, so that step 5 isn't held up by work only step 6 needs:

- **4a**: the package list, conditionals and a compile command. This is what step 5 needs.
- **4b**: state event maps and call sites, for step 6 and for joining harness logs with
  the game's own code.

## What is already known

From step 3 (`2026-11-17-manual-proof.md`), which did all of this by hand with throwaway
scratchpad tools:

- **LegendaryExplorerCore reads everything needed, and builds headless.** It targets
  net10.0 on x64 without WPF. It provides:
    - packages: `MEPackageHandler`;
    - LE3 `.cnd` files: `CNDFile`, with `ME3ConditionalsCompiler` to compile and decompile
      them;
    - LE1 and LE2 conditional functions: `UnrealScriptCompiler` with a `FileLib`;
    - state event maps: `BioStateEventMap`.
- **The game's own file list is already implemented.**
  `MELoadedFiles.GetFilesLoadedInGame(game, gameRootOverride: …, additionalExtensions: ["*.cnd"], includeModDLC: false)`
  returns, for each file name, the copy the game loads, ordered by mount priority. It
  knows quirks such as LE3's unused `DLC_METR_Patch01\CookedPCConsole\Startup.pcc`.
    - Step 3 showed why this matters: in LE2 the game used a DLC copy of `BioP_Nor.pcc`
      holding Kismet the base copy lacks.
- **The plot usage rules exist** in Legendary Explorer's Asset Database
  (`LegendaryExplorer/Tools/AssetDatabase/Scanners/PlotUsageScanner.cs`, in the WPF app).
    - It covers Kismet plot nodes, `BioSeqVar_StoryManager*` variables, plot maps,
      conversations and LE1/LE2 conditional functions.
    - It misses Coalesced files, arbitrary UnrealScript and 2DA tables (its 2DA case is
      commented out).
    - It doesn't record whether a StoryManager variable is read or written.
    - Running the Asset Database itself is no shortcut: it is GUI-only, scans every copy
      of every file, and saves only file keys and export indices in a binary format.
- **Where conditionals live differs by game.**
    - **LE3:** base `Conditionals.cnd` (2,507 entries), plus a `Conditionals<DLCName>.cnd`
      per DLC, which can redefine a base id (only 2078 does).
    - **LE2:** `PlotManager.pcc` (1,356 functions), plus a
      `PlotManagerDLC_<name>.BioAutoConditionals` class in each DLC's
      `Startup_*_<lang>.pcc` (343 functions, none redefining a base id).
    - **LE1:** `PlotManager.pcc` (1,066 functions) and `PlotManagerDLC_UNC.pcc` (71).
      There is no `BioGame\DLC` folder.
- **Compiled bytes are package-specific for LE1 and LE2.** A compiled function refers to
  names and objects by index into its package. Step 3's round trip matched because it
  compiled into a copy of `PlotManager.pcc` itself. Byte comparison therefore needs the
  compiler and the vanilla package together; hex alone can't be compared in this repo.
- **The decompiler round-trips** every function tried in all three games.
- **A mod changes the base game's code in place.** Plot Manager Sync rewrites
  `PlotManager.pcc`. An export from a modded install would record the mod as the game.
- **PlotHarness logs Kismet nodes by full path:** the package name, then the export's
  instanced path (`Package.TheWorld.PersistentLevel.…`).

## Decisions

- **A separate GPL exporter,** as the parent plan recommends. A TypeScript reader would
  have to re-derive package compression, UnrealScript bytecode and the `.cnd` format.
    - Repository `C:\dev\me-gamedata-export`, a sibling of this repo, GPL-3.0. It stays
      local until the user creates a remote.
    - A .NET console app with a project reference to a Legendary Explorer checkout, whose
      path is an MSBuild property (default `C:\dev\legendaryexplorer`). Every output
      records `git describe --always --dirty` of that checkout; today it is
      `9e3cdfbee-dirty`, because of a locally modified `TexConverter.dll`.
    - It may reuse `PlotUsageScanner`'s code, since both are GPL. This repo never links,
      imports or copies the tool's code; it reads only JSON.
- **Two commands:**
    - `export <game> <install> <out>` writes the files below.
    - `compile <game> <install> <in.json> <out.json>` takes conditionals as text, in the
      game's dialect, and compiles them as Mod Manager would: into a copy of the vanilla
      `PlotManager.pcc` for LE1 and LE2, with `ME3ConditionalsCompiler` for LE3. It writes
      their bytes, and whether each matches the game's own definition. This is how step 5
      tests the TypeScript compiler, which emits text.
- **Unmodded installs only.**
    - The exporter skips non-official DLC (`includeModDLC: false`), and lists any it
      found.
    - It records hashes of `PlotManager.pcc`, `Conditionals.cnd` and the Coalesced files.
    - It refuses to run unless the install is unmodded: no non-official DLC folder, and
      `PlotManager.pcc` matching the vanilla hash step 3 recorded (LE1 `2857097a…`, LE2
      `0511a3b7…`). `--allow-modded` overrides this, and the manifest says so.
- **One language:** INT. The others repeat every DLC conditional and conversation usage.
  Files are matched by exact name, so `_LOC_` variants of other languages are skipped.
- **Overlapping conditional ids:** LE3 resolves by mount priority, as 2078 shows. LE1 and
  LE2 have no overlaps today, so the exporter fails on one rather than guess a rule.
- **Text, not expression trees.** The decompiled text is exported as is. Step 5 writes
  parsers for the two small dialects in TypeScript: `gv.GetBool(n) == TRUE` for LE1 and
  LE2, and `plot.bools[n] == Bool true` for LE3. Exporting the decompiler's tree would put
  a second, bigger format in the spec.
- **The JSON format belongs to this repo,** specified in `docs/gamedata.md` with a
  `schemaVersion` the loader checks.
- **Output goes to `build/gamedata/<game>/`** (gitignored). It is derived from EA's game
  files and never committed (`docs/data-sources.md`). Tests on real exports assert ids,
  counts and paths, never code text.
- **Every check in this repo still passes without the tool, .NET or a game install.**
  Loader tests use a small hand-written fixture with invented ids and code. Real-data
  tests skip without an export, like the catalog tests.

## Format (4a)

One directory per game, `build/gamedata/<le1|le2|le3>/`:

- **`manifest.json`:**
    - `schemaVersion`, `game`, language, tool version, Legendary Explorer version and
      export time;
    - the vanilla-check hashes and their result, and any skipped mod folders;
    - counts, and packages that failed to open, with the error.
- **`packages.json`:** every file scanned. For each, its path relative to `BioGame`, size,
  and DLC folder with that folder's mount priority. Copies that lose to another copy of
  the same name are listed with `used: false`, and aren't scanned in 4a.
- **`conditionals.json`:** every conditional definition, with:
    - its id;
    - its source: `.cnd` file, or package and class;
    - its decompiled text and compiled bytes (hex);
    - `wins`, which says whether the game uses this definition for its id.

## Format (4b)

- **`transitions.json`:** every state event from every `BioStateEventMap`: id, source, and
  each element in order. Elements are bool, int and float sets, consequences, and substate
  rules with their parent and sibling bools.
- **`usages.json`:** call sites. Each records:
    - **what is touched:** a conditional, transition, bool, int or float, with its
      argument where there is one;
    - **how:** checked, executed, set by a transition, or referenced. "Referenced" is for
      `BioSeqVar_StoryManager*` variables, whose direction isn't known without walking the
      Kismet links. A conversation node with `bFireConditional = false` checks a bool, not
      a conditional.
    - **where:** the package; the node path in the harness form, as the package name plus
      the export's instanced path; the context (Kismet, conversation, codex, quest, task
      evaluation, world info, conditional body or transition); and, for conversations, the
      entry or reply index and its line's string id.
    - Shadowed copies are scanned too and marked `used: false`. A lookup by node path
      prefers the used copy, since base and DLC copies of a package share runtime paths.
- **Known gaps,** stated in the spec: Coalesced files, arbitrary UnrealScript, and 2DA
  tables. The 2DA tables gate the galaxy map and shops through their `PlotID`,
  `c_transition`, `VisibleFunction`, `UsableFunction` and `c_shopcondition` columns, and
  may be added if step 6 needs them.

## Steps

### 4a

1. **Exporter for LE3:** repo, licence, README, the vanilla check, `packages.json` and
   `conditionals.json` (base and DLC `.cnd` files, and 2078's override). Then the
   `compile` command. The spec is drafted from this first real output, so its shape
   follows the data.
2. **LE2 and LE1:** conditional functions from base and DLC classes; `compile` into a
   vanilla package copy; the no-overlap check.
3. **Spec and loader in this repo.**
    - `docs/gamedata.md` for the 4a files and the `compile` input and output, with worked
      examples using invented ids.
    - The fixture `tests/fixtures/gamedata/`.
    - `src/meplot/gamedata.ts`, which loads and checks one game's directory.
    - `meplot gamecode <ref>`: the game's code for a conditional, with every definition
      and which one wins. It says plainly when there is no export for that game.
    - Tests on the fixture.
4. **Check against step 3, as real-data tests:**
    - 2078 defined twice, with `DLC_UPD_Patch01` winning;
    - the lifted conditionals 738, 739, 1043, 1065 and 1660 present, with `wins` set;
    - `compile` of each decompiled text reproducing the game's bytes. That is step 3's
      round trip, over every conditional in each game rather than a handful;
    - an install with a mod present refused.

### 4b

5. **Exporter:** state event maps and usages, LE3 first, following `PlotUsageScanner`'s
   rules with the additions above.
6. **Loader:** `meplot uses <ref>` and `meplot effects <transition>`; spec and fixture
   extended (`schemaVersion` 2).
7. **Check against step 3:**
    - 1043's three Kismet sites;
    - 738 in the DLC copy of `BioP_Nor` with `used: true`;
    - 1065 in `BIOA_NOR10_03_DSG`'s `Comm_Room_Dialogs`;
    - transition 2302 setting 4104;
    - 1411 in `BIOA_NOR10_11_DSG`.

    Then every Kismet node path in the step 2 and 3 PlotHarness logs should be found in
    `usages.json`. Misses go in `docs/debugging.md`.

### Both

8. **Record:**
    - `README.md` and `docs/modding.md`: how to run the exporter.
    - `docs/debugging.md`: surprises.
    - This plan's and the parent plan's Status.

## Risks

- **Licence boundary.** Nothing from the tool lands in this repo: no generated types, no
  copied code, no submodule. The spec is ours, and the tool follows it. EA's code (the
  decompiled text and bytes) stays in `build/`.
- **Size.** If `usages.json` grows past what loads comfortably, split it per id kind, with
  a spec change.
- **Decompiler output can change** between Legendary Explorer versions. The manifest
  records the version, and `compile` compares bytes as well as text.
- **The vanilla check covers only the files mods change through Mod Manager's merges.** A
  mod that replaced a base-game package by hand would get through. A full check needs Mod
  Manager's vanilla database, which is more than this step needs.

## Review

By a fresh-context agent, 2026-11-18, given only this plan and pointers to the code.
Eleven findings; the ones the design rests on (`GetFilesLoadedInGame`'s signature, the
`Startup.pcc` quirk, the dirty checkout) were checked before applying them.

1. **An export from a modded install records the mod as the game** (high). Resolved: the
   vanilla check, `includeModDLC: false`, and `--allow-modded`.
2. **LE1 and LE2 bytes can't be compared from hex** (high). Resolved: the exporter's
   `compile` command.
3. **Step 5's text comparison needs a parser** (medium). Resolved: text is exported, and
   step 5 budgets two small parsers.
4. **Language variants need a filter, not shadowing rules** (medium). Resolved: INT only,
   with exact file names.
5. **Mount priority is already implemented** (medium). Resolved: `GetFilesLoadedInGame`;
   fail on an LE1 or LE2 overlap.
6. **The scanner can't tell reads from writes** (medium). Resolved: "referenced", and the
   `bFireConditional` rule, in the spec.
7. **2DA tables are a gap** (medium). Resolved: listed as a known gap.
8. **The scope can be split; spec-first invites churn** (medium). Resolved: 4a and 4b,
   with the spec drafted from the first real output.
9. **Running the Asset Database isn't simpler** (low). Recorded under "What is already
   known".
10. **The licence boundary is sound; record the dirty checkout** (low). Resolved:
    `git describe --dirty`; tests never assert code text.
11. **Node paths need the package prefix, and base and DLC copies share them** (low).
    Resolved in the 4b format.

## Status

- 2026-11-18: plan written and reviewed; findings applied. 4a starts with the LE3
  exporter.
- 2026-11-18: **4a done.** `C:\dev\me-gamedata-export` (local, GPL-3.0) exports
  `manifest.json`, `packages.json` and `conditionals.json` for all three games in seconds,
  and compiles. Spec in `docs/gamedata.md`; loader in `src/meplot/gamedata.ts`;
  `meplot gamecode`; fixture and real-data tests.
    - Counts match step 3: LE3 3,748 ids with only 2078 redefined (once the shared `.cnd`
      copies were deduplicated, `docs/debugging.md`), LE2 1,699, LE1 1,137.
    - Recompiling every winning definition's decompiled text with `compile` gives the
      game's exact bytes for all of LE1 and LE2, and for 3,707 of 3,748 LE3 conditionals.
      The 41 that don't are Legendary Explorer round-trip gaps in DLC `.cnd` files
      (`docs/gamedata.md`). All 51 lifted conditionals match exactly. The round trip needs
      .NET and the tool, so it isn't a test in this repo; it is recorded here and in the
      spec.
    - Changed from the plan: the spec was written after the exporter, from its output. The
      refusal of a modded install hasn't been exercised yet, as all three installs are
      vanilla; step 5 installs a mod and will.
- 2026-11-18: **4b done; step 4 is done.** The exporter writes `transitions.json` and
  `usages.json` (schema version 2) for all three games, in 6 to 13 seconds each, with no
  scan errors. The loader reads them lazily; `meplot uses` and `meplot effects` show them.
    - Counts: LE1 4,001 transitions and 46,130 usages; LE2 5,072 transition ids and
      105,760 usages; LE3 6,347 and 115,557.
    - Step 3's sites are all found, as real-data tests: 1043 in `BioP_CitHub`,
      `BioD_CitHub` and `BioD_CitHub_DLC`; 738 in the used DLC copy of `BioP_Nor` (and in
      the shadowed base copy); 1065 in `Comm_Room_Dialogs`; 1411 in `BIOA_NOR10_11_DSG`;
      2302 setting 4104.
    - Every Kismet node in the PlotHarness logs of steps 2, 3 and 5 (43 in LE1, 408 in
      LE2, 1,239 in LE3) is in `usages.json`, so there are no misses to record. This was
      run once rather than as a test, because the logs live outside the repo and change.
    - Changed from the plan or found on the way:
        - A Kismet check's argument comes through a variable link, not a property, so
          Kismet usages have no `argument`. Conversations do; -1 is their default.
        - LE1 keeps consequences in a `ConsequenceMap` beside its `StateTransitionMap`;
          the ids don't collide.
        - LE2 loads `PlotManagerAutoDLC_00_Shared` from two packages; its 26 transitions
          are identical in both, so which one `wins` doesn't matter.
        - The refusal of a modded install still hasn't been exercised: no export was taken
          while step 5's mod was installed.
