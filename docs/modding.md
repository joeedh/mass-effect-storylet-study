# Modding the Legendary Edition

How mods for LE1, LE2 and LE3 get their changes into the game, how the three games differ,
and what EA's terms allow. This is groundwork for running storylet content inside the
game. Checked against community documentation and EA's terms on 2026-11-10. The community
tools change often, so re-check a detail before building on it. Sources are listed at the
end.

## What a mod edits

The three games share one updated Unreal Engine 3 build, based on ME3's, but each kept
much of its original game's structure. A mod changes some of these:

- **Packages (`.pcc`)**: maps, scripts, dialogue and assets. A package has a name table, a
  list of objects it defines (exports) and a list of references to objects in other
  packages (imports). Most mods are edits to exports.
- **Texture caches (`.tfc`)**: most texture data. Packages point into them.
- **Coalesced files**: the game's INI-style config, compiled into one file.
- **Talk tables (TLK)**: all text. Packages and conversations refer to lines by string ID.
- **Scripts**: compiled UnrealScript inside packages, and Kismet, BioWare's node graphs
  for level scripting.
- **Plot state**: plot bools, ints and floats, read by conditionals and written by
  transitions. Plot variables aren't declared anywhere; a variable "exists" once something
  sets it to a non-default value.
- **`PCConsoleTOC.bin`**: lists each file and its size. A wrong size can crash the game,
  so the mod manager rebuilds it after every install ("AutoTOC").

## Tools

- **Legendary Explorer** (formerly ME3Explorer) is the authoring tool: package editor,
  Kismet sequence editor, dialogue editor, an UnrealScript compiler that can recompile one
  function inside a package, TLK and plot editors, and editors for cutscenes, pathfinding
  and audio. This project's plot databases come from it (see `data-sources.md`). Its Asset
  Database indexes where each plot element is used across conversations, Kismet sequences,
  conditionals files and the ME1/ME2 UnrealScript conditionals.
- **ME3Tweaks Mod Manager (M3)** installs mods, detects conflicts, and compiles merge mods
  and config deltas. Its Starter Kit generates an empty DLC mod for any of the three
  games, optionally with stubs for plot data.
- **Mass Effect Modder (MEM)** replaces textures. The ALOT installer is built on it.

## How changes reach the game

**Other mods aren't a constraint** (the user's call, 2026-11-24). This project's mods
rewrite the plot, so other content mods will likely break alongside them anyway. Shipping
a whole package, such as LE3's `SFXGameInfoSP_SF.pcc` for transition changes or a level
file, and re-pointing vanilla callers to new ids are fine. Where this doc lists a conflict
with other mods as a cost, that cost doesn't apply here. Installs should still be clean
and easy to undo, for testing.

### DLC mods

The preferred form. The mod is a folder such as `DLC_MOD_Something/`, shaped like official
DLC, and the base game's files are never touched.

- Each DLC has a mount priority in its `Mount.dlc`. A file in a higher-priority DLC
  replaces a same-named file from the base game or a lower DLC.
- Mods register their folder names and priorities with ME3Tweaks. Its guide suggests an
  unused priority between 3300 and 4800. Two installed DLCs with the same priority give
  undefined behaviour.
- A DLC mod can ship its own packages and TLK files. ME3Tweaks suggests TLK string IDs
  picked at random between 1 and 2 billion, so they don't collide with other mods.
- Uninstalling means deleting the folder.

### Base-game replacement

The mod overwrites game files directly. It's the simplest form, but two mods that replace
the same file can't both be installed. M3 tracks replaced files and warns about conflicts.

### Merge mods (`.m3m`)

M3 patches specific objects inside a game file instead of replacing the whole file, so
several mods can change the same file. Used for heavily shared files such as `SFXGame.pcc`
and the Startup packages.

### Config deltas (`.m3cd`)

A DLC mod ships a description of changes to the Coalesced file, and M3 merges every
installed mod's deltas into it. Added for LE1 in M3 8.1; LE2 and LE3 mods can use it too.
Removing a mod means M3 re-merges the Coalesced file.

### ASI plugins

Native-code plugins, loaded by ME3Tweaks' replacement `bink2w64.dll` (LEBinkProxy). The
same proxy also unlocks the console and can skip the launcher. Plugins hook engine
functions, for things packages can't do, such as logging Kismet and plot activity. M3 has
an ASI manager for installing them.

### Textures

MEM matches textures by hash and writes replacements into the packages. It must run after
all content mods. A content mod installed after textures breaks the texture references,
and the fix is to restore the game files and reinstall in order.

## The three games

### LE1

- LE1 is built on the 2011 PS3 port of ME1, which had most of the PC DLC system removed.
  ME3Tweaks rebuilt DLC loading in July 2021 (M3 7.0.3):
    - It hooks the game's `AutoLoad.ini` parser so each DLC's own `AutoLoad.ini` is read.
      That lets a DLC register startup packages, TLK files and 2DA tables.
    - It added a mount priority: a DLC's files replace the base game's entries in the TOC.
      Because movies are in the TOC, DLC can override movies too.
- The INI-merge code was removed in the PS3 port, so a DLC can't change config on its own.
  `.m3cd` deltas fill that gap. Before them, the only option was replacing the base game's
  Coalesced file, which no other mod could share.
- Conditionals are compiled UnrealScript functions, `BioAutoConditionals.F<id>`, in
  `CookedPCConsole\PlotManager.pcc` (1,066 functions; `PlotManager.u` in the original
  ME1). LE1 has no `BioGame\DLC` folder: official DLC is merged into `CookedPCConsole`,
  and Bring Down the Sky's conditionals are in `PlotManagerDLC_UNC.pcc` (71 functions,
  none reusing a base-game id).
- **Plot Manager Sync works for LE1** and overrides a vanilla conditional (confirmed in
  game, 2026-11-18; `plans/2026-11-17-manual-proof.md`). The mod is the same as for LE2: a
  starter-kit DLC mod with `PlotManagerUpdate.pmu`. Differences:
    - Every install and delete also runs Mod Manager's Coalesced, 2DA and shader merges.
      With no mod needing them, `Coalesced_INT.bin` and the `BIOG_2DA_*_X` packages are
      written back vanilla.
    - Mod Manager installs its own autoload ASI (`LE1AutoloadEnabler-v13.asi`) even when
      another build of the autoloader is already there, and creates `BioGame\DLC` with a
      `LoadOrder.Txt` that still lists a deleted mod.
- **Transitions** are in `BIOC_Materials.pcc` (`PlotManagerAuto.StateTransitionMap`), and
  Bring Down the Sky's in `PlotManagerAutoDLC_UNC.pcc`, registered in the base
  `Autoload.ini`.
- **A DLC mod changes a vanilla transition by shipping its own copy of
  `BIOC_Materials.pcc`,** as in LE3 (proved in game, 2026-11-20;
  `plans/2026-11-19-le2-le1-transitions.md`).
    - The mount goes through the autoloader. Its log,
      `Binaries\Win64\Logs\AutoloadEnabler.log`, names each mod's `AutoLoad.ini` it found
      and mounted.
    - A copy over the base game's own file isn't loaded while the mod is installed. On
      install, Mod Manager's AutoTOC rebuilt LE1's single TOC with the DLC's copy and no
      entry for the base one.
    - A mod's own map (the starter kit's "Add PlotManager data", in
      `PlotManagerAutoDLC_<name>.pcc`, registered in its `AutoLoad.ini`) can add ids but
      not override a base one, as in LE3.
    - `BioTransition <id> <argument>` works in LE1 too, including for a DLC map's new ids.
- The LE1 Community Patch changes many shared files. Most LE1 mods have to stay compatible
  with it, and it publishes technical notes for mod authors.

### LE2

- Native DLC loading with mount priority.
- Conditionals are compiled UnrealScript functions, `BioAutoConditionals.F<id>`, in
  `PlotManager.pcc`. Official DLC add their own under new ids, in a
  `PlotManagerDLC_<name>.BioAutoConditionals` class in each DLC's `Startup_*_INT.pcc` (343
  functions across the installed DLC, none reusing a base-game id). ME3Tweaks Mod
  Manager's Plot Manager Sync lets a mod change base-game ones. The 2021 announcement
  covers ME1, ME2, LE1 and LE2, but says it didn't yet work for LE1; check whether it does
  now.
- **Plot Manager Sync overrides a vanilla conditional** (confirmed in game, 2026-11-18;
  `plans/2026-11-17-manual-proof.md`). What it takes:
    - A starter-kit DLC mod with no add-ins, plus `PlotManagerUpdate.pmu` in its
      `CookedPCConsole`: UnrealScript functions, each starting on a line
      `public function bool F<id>(BioWorldInfo bioWorld, int Argument)`.
    - On every install and every delete, Mod Manager compiles all installed mods' `.pmu`
      functions into its own clean copy of vanilla `PlotManager.pcc` and writes the result
      over the game's. With no `.pmu` installed it writes vanilla back. Mount priority
      only orders `.pmu` files against each other.
    - A compile error stops the merge before it writes, leaving the previous
      `PlotManager.pcc` in place; the only sign is an error dialog. Check the installed
      file after each install.
    - Legendary Explorer's UnrealScript compiler round-trips the game's functions:
      decompiling and recompiling gave the vanilla script bytes.
    - The game also merges the mod's `BIOEngine.ini` into its generated
      `BioGame\Config\BIOEngine.ini`, and the line naming the mod's folder stays after the
      mod is deleted.
- Before Plot Manager Sync, new conditionals needed a hand-built Startup package with some
  hex editing. Legendary Explorer's script editor can now add them directly to the
  `BioAutoConditionals` class.
- **Transitions** are in `Startup_INT.pcc` (`PlotManagerAuto.StateTransitionMap`), and in
  each official DLC's `Startup_*_INT.pcc`. Each language has its own `Startup_<lang>.pcc`
  with its own copy of the map.
- **A vanilla transition changes only by replacing the base `Startup_INT.pcc`** (proved in
  game, 2026-11-19; `plans/2026-11-19-le2-le1-transitions.md`).
    - A copy of `Startup_INT.pcc` in a DLC mod is ignored, unlike LE3 and LE1. A mod's own
      map can add ids but not override a base one.
    - Shipping it means a Mod Manager basegame job (or a merge mod), which also updates
      the base TOC. The test copied the file in by hand and set its size in
      `BioGame\PCConsoleTOC.bin`.
    - Only the English file was tested. A game set to another language loads its own
      `Startup_<lang>.pcc`.

### LE3

- Native DLC loading, and the most mature of the three. DLC is unpacked folders; the
  original ME3 shipped DLC as packed `.sfar` archives.
- A DLC mod carries its own config as `Default_DLC_MOD_<name>.bin`, which must exist even
  if empty.
- Conditionals are in a compiled conditionals file, `Conditionals.cnd`, edited in
  Legendary Explorer's Conditionals editor. DLC can add its own, so mods avoid IDs just
  past the last vanilla conditional.
- **A DLC mod can override a vanilla conditional by ID** (confirmed in game, 2026-11-17;
  `plans/2026-11-17-manual-proof.md`). What it takes:
    - A starter-kit DLC mod with no add-ins, plus one file,
      `Conditionals<DLCFolderName>.cnd`, in its `CookedPCConsole`. The game finds it by
      name; no Coalesced entry is needed. BioWare's own `DLC_UPD_Patch01` overrides
      conditional 2078 the same way.
    - Mount priority above every official DLC (the highest is 4000; the proof used 4555)
      and the single-player flag.
    - Install through Mod Manager, which rebuilds the TOCs; restart the game after each
      change.
    - Mod Manager also installs `AutoTOCLE-v2.asi` and rewrites every DLC's
      `PCConsoleTOC.bin`. Uninstalling the mod leaves both.
    - **Without the GUI** (2026-11-24): a small console program can call the starter kit's
      own generator, `DLCModGenerator.CreateStarterKitMod` in `ME3TweaksCore.dll`, with
      `StarterKitOptions` (`ModGame = LE3`, the folder suffix, priority, TLK id,
      `LoadsInSingleplayer`). It writes `Mount.dlc`, `Default_DLC_MOD_<name>.bin` and the
      TLKs. Then copy the `.cnd` in and write a `moddesc.ini` with a `[CUSTOMDLC]` job.
      Mod Manager's library is `mods\LE3\` beside its exe. Running
      `ME3TweaksModManager.exe --game LE3 --installmod <moddesc.ini>` passes the path to a
      running instance, which installs the mod and rebuilds the TOCs.
    - `GameDataExport export --allow-modded` reads only official DLC, so it doesn't show a
      mod's override (`debugging.md`). Check the installed `.cnd`'s hash and its
      `PCConsoleTOC.bin` entry instead.
- Legendary Explorer's conditional compiler round-trips the game's own code: decompiling
  and recompiling 1660 and 1043 gave identical bytes.
- Transitions are in `SFXGameInfoSP_SF.pcc` (`PlotManagerAuto.StateTransitionMap`), and in
  each DLC's `PlotManagerAuto<DLC>.StateTransitionMap`.
- **A DLC mod can add transitions, but not override a vanilla one** (proved in game,
  2026-11-18; `plans/2026-11-18-effects-and-gating.md`).
    - Mod Manager's starter-kit add-in "Add PlotManager data" gives the mod a startup
      package (`Startup_<name>_INT.pcc`) holding `PlotManagerAutoDLC_<name>` and its maps,
      registered in the mod's Coalesced under `Engine.StartupPackages`
      (`DLCStartupPackage`, `dlcstartuppackagename`, `Package`), as official DLC are. It
      also writes an empty `Conditionals<DLC>.cnd`, replacing any there.
    - A new id in the mod's map runs. The mod's definition of a vanilla id doesn't: the
      base game's definition wins.
    - `me-gamedata-export write-transitions` writes events into that map.
    - **A conversation can run a mod-map id** (proved in game, 2026-11-24;
      `plans/2026-11-24-legion-scene-transition.md`). A reply's `nStateTransition` named
      9000, a new id in the mod's map, and the game ran it. The writes came when the reply
      ended and the next node began, in the same tick as that node's own Kismet, not when
      the reply started. PlotHarness logs them with no cause.
    - The "Add PlotManager data" add-in can run without the GUI: with a `GameTarget` for
      LE3, `StarterKitOptions.AddPlotManagerData` makes `CreateStarterKitMod` call
      `StarterKitAddins.GeneratePlotData`, which uses only the game type.
- **A DLC mod can change a vanilla transition by shipping its own copy of
  `SFXGameInfoSP_SF.pcc`** (proved in game, 2026-11-19;
  `plans/2026-11-19-transition-change-sets.md`).
    - That package holds the base game's map (4159 of 6347 ids). It is the seekfree
      package of the single-player game type, loaded with a `Bio*` map after DLC is
      mounted, so the highest-mounted copy by file name is the one loaded.
    - Mod Manager's merge mods can't change it: they only target the packages loaded
      before DLC is mounted (`Core`, `Engine`, `SFXGame`, `Startup` and a few more).
    - The run: transition 2125 changed to also set the unused bool 22014. With the mod
      installed, `BioTransition 2125 0` set 19769 and 22014, and `BioTransition 81 0`
      still set only 17700.
    - Each such mod ships the whole map, so only one can be installed at a time; the
      highest-mounted copy hides the others.
    - `me-gamedata-export override-transitions` builds the copy (`docs/gamedata.md`).
- **A DLC mod can add a Normandy email with a new conditional, a new plot int and new
  strings** (proved in game, 2026-11-21; `plans/2026-11-21-new-scene.md`).
    - The mod's Coalesced adds a type-3 value to BioUI's
      `sfxgamecontent.sfxguidata_mail_normandy` `maillist`:
      `(MailTitle=<strref>, MailBody=<strref>, MailStatePlot=<int>, SendConditional=<cond>, SmallImage="")`.
      The strings go in the mod's TLKs, and the conditional in its
      `Conditionals<DLC>.cnd`. A new conditional id works as an override does.
    - The game sends the email when the Normandy goes live, or when mail is opened at a
      private terminal, if its int is 0 and its conditional holds. It sets the int to 1
      when it sends the email and to 2 once it has been open for a second. A `plot set`
      that makes the conditional true takes effect the next time mail opens.
    - **String ids must be below 2^27** (134217728). Ids at 1.6 billion showed as `$<id>`;
      the same strings at 61 million showed correctly. The starter kit's Internal Name TLK
      ID must be below it too.
    - Mount flags `LoadsInSingleplayer` alone: a save made with the mod, after the email
      arrived, loaded without the mod and with no warning. The int stays in the save.
    - Building it: `storylet compile` for a change set's `emails:` (`docs/compiling.md`),
      then me-gamedata-export's `add-emails`.
- **A DLC mod can add a conversation with a wheel, unvoiced, by shipping its own copy of
  the level that starts it** (proved in game, 2026-11-22;
  `plans/2026-11-21-tali-conversation.md`).
    - The conversation goes in the level file, in its own `_D` package, and its start
      (`SFXSeqAct_StartConversation`) points straight at it. It needs no LOC file. Its
      strings go in the mod's TLKs.
    - The start is spliced onto an existing check in the level's Kismet, behind the mod's
      own conditional, and sets a played bool first, so the conversation plays once.
    - Unvoiced lines: a skippable entry waits to be skipped unless it is also a non-text
      line (`bNonTextLine`), which the level editor's `build-conversations` sets on every
      skippable spoken entry. A line lasts its `InterpData`. Shepard's lines without a
      wheel are standard replies with no paraphrase text; auto-continue replies are silent
      pass-throughs (`docs/debugging.md`).
    - Each node's Kismet can set bools, which is how the choices and the diagnostics reach
      the plot table. Bools past the save's table are grown by the game's setter.
    - A save made inside the overridden level loaded without the mod and with no warning.
    - Only one installed mod can override a level file.
    - Building it: `storylet compile` for a change set's `conversations:`
      (`docs/compiling.md`), then me-gamedata-export's `add-strings` and the level
      editor's `melevel add-conversation`.
- **The console cheat `BioTransition <id> <argument>`** runs a transition directly. With
  the bink proxy, `~` opens the console. Useful for testing a transition without its
  scene.

### Plot IDs for new state

There is no official reserved range for modders. Mods claim unused plot and conditional
IDs and publish them so others avoid them.

This project's LE3 mods own these ids (declared in `content/campaign.yaml`, `mod_ids:`):

| Kind                | Ids               | LE3's highest (database and export)                             |
| ------------------- | ----------------- | --------------------------------------------------------------- |
| bools, ints, floats | 30000-30099       | bool 25139, int 11228, float 10076                              |
| conditionals        | 9000-9099         | 4232                                                            |
| transitions         | 9000-9099         | 7416                                                            |
| TLK strings         | 61250000-61250199 | in the mod's own TLK: below 2^27 and below its internal-name id |

- The TLK range was 61250000-61250099 until 2026-11-26, when it grew to take the level
  editor's probe strings (61250100-61250199, reserved in the ledger). A mod's strings must
  stay below its own internal-name id: the early kits used 61250100, the later
  ones 61250200.
- Checked 2026-11-21: nothing in the plot database or the game export uses an id in them
  (`storylet validate` checks the database on every run), and no published LE3 mod range
  found overlaps them. Published ranges are scattered: an LE2 mod uses bools 8400-8412 and
  26000 and transitions 89999995-89999998.
- LE3 keeps ints and floats in sparse maps and bools in a bit array, so these ids don't
  grow a save.
- A variable or condition bound into a range needs no plot-database entry. The tools add
  it to the catalog as `Mod.<name>` (`src/storylet/modids.ts`), and `meplot lifted`
  reports a mod's conditional as `mod`, with no game code to compare.
- **Each change set gets its ids from the ledger** (`allocations:` in
  `content/campaign.yaml`; `docs/plans/2026-11-25-overlays.md`). The ledger lists every
  range given to a change set, by game and kind (state, cond, trans, tlk, res_ref,
  node_ids), and the packages it builds. `storylet compile` and `experiment` refuse an id
  or package that the ledger doesn't give the change set. That includes ids derived from a
  scene's length, such as diagnostic bools and string runs.
    - Entries are never deleted, because their ids may be in players' saves.
    - A change set that needs more ids gets another range, rather than widening one into a
      neighbour's.
    - A conversation takes its string and node ids from its allocation, in order across
      the ranges (`compiling.md`), so it needs no ids of its own in the change set.

## What this means for this project

- Running storylet content in-game would be a DLC mod. LE3 is the easiest target: a DLC
  can add and override conditionals, config and TLK strings without touching shared files.
- LE2 can't load conditionals from a DLC, so changed or new gating logic goes through Plot
  Manager Sync, or into `BioAutoConditionals` directly.
- LE1 needs the most workarounds: config through `.m3cd` deltas, and compatibility with
  the Community Patch.
- The plot databases give the conditional IDs and BioWare's code for each game, but they
  are BioWare's development database, not the shipped game: Legendary Explorer's wiki says
  they include many elements that aren't in the game at all. Anything a mod patches has to
  be checked against the game's own compiled conditionals.

## Test harness

How to put a game into a chosen plot state and record what it reads and writes. Built in
step 2 of `plans/2026-11-10-in-game-storylets.md`; the design and review are in
`plans/2026-11-14-test-harness.md`. **Checked in game for LE3** (2026-11-17); LE1 and LE2
haven't been run. See the checklist's results below.

### The pieces

| Piece                     | Where                                                                                             | What it does                                                                                                                                               |
| ------------------------- | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tse-plot`                | the Trilogy Save Editor fork (`plot-cli/` in its `main`)                                          | dumps a save's plot tables to JSON; applies JSON plot values to a save                                                                                     |
| PlotHarness ASI           | `C:\dev\me-plot-harness`, on GitHub as `joeedh/me-plot-harness` (its `README.md` has the details) | logs plot writes and plot activity while playing; console commands to get, set, dump and load                                                              |
| `meplot plot`             | this repo                                                                                         | names the values in dumps and logs; diffs two dumps                                                                                                        |
| `storylet plotstate`      | this repo                                                                                         | turns a simulated career into a patch for one game's save                                                                                                  |
| me-gamedata-export        | `C:\dev\me-gamedata-export` (GPL-3.0; how to run it is in `docs/gamedata.md`)                     | exports a game's conditionals, transitions and call sites; `meplot uses` finds a logged node. Its mod builders are interim, until the editor replaces them |
| level and storylet editor | `C:\dev\me-storylet-level-editor` (C++, MIT; planned, no code yet)                                | will own every mod write: conversations (unvoiced first), Kismet, transitions, TLK strings and packages (the user's decision, 2026-11-25)                  |

They share two formats:

- **Plot state file** (`plot-state/1` JSON): a game's plot table by local plot id, plus
  the ME1 table an LE2 or LE3 save carries (`me1Record`). A snapshot lists every
  non-default value; a patch lists only the values to set. `src/meplot/plotstate.ts`
  documents it.
- **Plot log** (JSON Lines), written by the ASI. Its README lists the events.

Local ids are the game's own: LE3 keeps ME1 variables at +10000. Only this repo converts
them to canonical refs.

### Setup

1. Build `tse-plot`: `cargo build -p tse-plot` in the save editor fork (merged into its
   `main` on 2026-11-17). The exe is `target\debug\tse-plot.exe`.
2. Build the ASI: see the PlotHarness README (CMake, Visual Studio 2026).
3. Install the bink proxy, which loads ASIs, with ME3Tweaks Mod Manager's ASI Manager: its
   loader button, or installing any ASI (Kismet Logger, say), puts it in place. Leave the
   proxy's launcher-skip option off (see "What EA allows").
4. Copy `PlotHarness-LE<n>.asi` into `Game\ME<n>\Binaries\Win64\ASI\`.
5. Start the game. `%LOCALAPPDATA%\PlotHarness\LE<n>\PlotHarness.log` should end with "all
   hooks installed". If a hook site doesn't match this exe, it says so and installs
   nothing.

Commands can be typed at the console, if one is bound, or written one per line to
`%LOCALAPPDATA%\PlotHarness\LE<n>\commands.txt`, which the ASI reads once a second.

### Choose a test save

Look for a genuine save before patching one: a test that depends on imported history, such
as a real ME2 Legion, can't be patched in.

- **Where saves are:** `Documents\BioWare\Mass Effect Legendary Edition\Save\ME<n>\`, one
  folder per career (`John_13_Infiltrator_031126_…`), each with `Save_NNNN.pcsav`,
  `AutoSave.pcsav` and `ChapterSave.pcsav`. On this machine `Documents` is under OneDrive.
- **Where a save was made:** the first readable strings in its header are the persistent
  level and area. `BioP_Nor` is the Normandy.

```sh
for f in Save_*.pcsav; do printf "%s " $f; head -c 300 "$f" | tr -c '[:print:]' '\n' \
  | grep -E '^[A-Za-z_0-9]{6,}$' | head -2 | tr '\n' ' '; echo; done
```

- **What state it holds:** dump it and grep the values the test needs, by id or name.
  ME3's `Mission_Completion_Order.*` ints place a save in the campaign; 0 means the
  mission isn't done.

```sh
tse-plot dump Save_0026.pcsav -o save26.json
pnpm meplot plot show save26.json --grep '\b(198|1499|10174|10176|10212)\b'
```

- **What happened next:** a later save in the same career shows the game's own result.
  Step 9a checked its predicted peace score against a later save that had played Rannoch.
- **Is the game showing it:** with PlotHarness loaded, `plot get` after loading checks the
  live table against the dump (step 9a did this before its run).

### Reach a plot state

Patch a save made just before the scene under test. Don't lay a whole career over an
unrelated save.

```sh
pnpm storylet plotstate --game le3 --seed 3 --until me3.citadel.coup \
  --only 'citadel|thane|kirrahe' -o patch.json
tse-plot apply Shepard.pcsav patch.json -o Shepard_patched.pcsav   # prints every value it changes
```

- The patch holds only variables the career wrote and the game holds. Writes back to a
  default are included.
- **Use `--only`.** A career's trait amounts (paragon, reputation, EMS) and stand-ins like
  `persuasive` are the model's inventions. Patched in, they overwrite the save's real
  values: a seeded ME2 career set a sample save's ME1 paragon points from 209 to 12.
- In game, `plot load patch.txt` (from `--text`) applies the same values. Then save and
  reload: a level's load logic doesn't rerun when a value changes mid-level.
- `--me1-record` also writes the save's ME1 table. LE3 copies an LE2 save's ME1 table to
  its own ME1 range (+10000) when a new game imports it (checklist item 7). So to give an
  LE3 test an ME1 history, patch the LE2 save it imports, then start a new LE3 game. Real
  saves have an empty ME1 table; LE3 then derives a few ME1 values from LE2's own
  variables.

### Record a scene

1. In game: `plot mark before <scene>`, play the scene, `plot mark after`.
2. `pnpm meplot plot log plot-log.jsonl --writes` lists the writes per mark, by name.
   Leave out `--writes` to see the Kismet plot nodes and conditionals too.
3. Without the ASI, dump a save before and after the scene, and compare:

```sh
tse-plot dump before.pcsav -o before.json
tse-plot dump after.pcsav -o after.json
pnpm meplot plot diff before.json after.json --bound   # --bound: only storylet variables
```

### What isn't observed

- Reads through Kismet's StoryManager variables, and LE3 conditionals evaluated by
  conversations, which run natively.
- A value changed and changed back within one tick.
- What causes an LE3 conversation's writes: the log gives only the map and time.
- Bools past the end of the save's plot table: `plot get` returns the default, false, and
  `plot set` refuses, since the game's setter isn't known to grow the table. Writes the
  game makes there are logged as usual.

### In-game checklist

Step 2 was done once this passed for LE3. Record results and surprises for other games
here and in `debugging.md`, with the Mod Manager version used.

1. Dropped: the stock Kismet Logger logs `BioSeqAct_PM*` nodes. PlotHarness logs the same
   nodes, and a second hook on the same functions would only add risk.
2. PlotHarness loads and its hooks install.
3. `plot get` agrees with `tse-plot dump` of the same save, bools included. This confirms
   the bit layout; `plot get` also reports if its two ways of reading disagree.
4. `plot set`, save, reload: `tse-plot dump` shows the value.
5. LE3: a value set at an ME1 id +10000 survives save and reload, and `plot info`'s copy
   rules agree with the catalog's alias range.
6. A known scene logs the expected writes, and the Kismet results look right.
7. ME1 record: start LE3 from an LE2 save whose ME1 record was patched, and check whether
   the patched values reach LE3.

### Checklist results

LE3, 2026-11-17. ME3Tweaks Mod Manager built from source (commit `1c98d93e`); the bink
proxy is the prebuilt one it ships. PlotHarness `37c971d` after the fix below.

- **Item 1:** dropped (see the item).
- **Item 2:** passes. All four hook sites matched the running exe, and the game quit
  cleanly with the ASI detached.
- **Item 3:** passes. With a save loaded on the Normandy, `plot dump` and `tse-plot dump`
  of that save were identical (4138 true bools, 650 ints, 21 floats), and six `plot get`
  reads agreed. `plot info` confirms the bools are a bit array.
- **Item 4:** passes. Four ids that LE3's plot database doesn't use, unset in the save,
  were set with `plot set`: bools 9000 and 17001, int 11300, float 100. In the new save
  `tse-plot dump` showed exactly those four changes, plus the galaxy map's cursor. After
  reloading that save, `plot get` read them back. After loading the earlier save they read
  false and 0 again, so a load does replace the table, even though the game keeps the same
  table object.
- **Item 5:** passes. Bool 17001 (ME1 id 7001) survived save and reload like the others.
  `plot info`'s ME1 range ends at bool 17655, int 10148 and float 10039, exactly the
  catalog's highest ME1-aliased ids.
- **Item 6:** passes. The two ASI fixes it needed were confirmed on a later launch: a trip
  to the Citadel and back carried a write across each level change, and no write was
  blamed on a read.
    - **Galaxy map.** Opening and closing it logs `Set_Currently_Open_True` and `_False`
      with those transitions as the cause, and the map's own writes with none. The first
      run blamed these writes on the conditional checked just before them.
    - **Priority: Thessia**, played through from the Normandy and back (slot 38 to slot
      40). The live table at the end matched the save exactly. Of the 103 values the
      mission changed, the log recorded 102, most with a Kismet transition as the cause.
      The Kismet checks agree with the writes around them: the cathedral puzzle's
      `ProtheanObject_<n>_Active` checks read false, the bool is set, and the next check
      reads true.
    - **Two attribution bugs**, both fixed in the ASI (`4c8bd0f`; see `debugging.md`).
      Writes through StoryManager variables and conversations were blamed on the state
      check that had just read them. And `Mission_Count` changed without a logged write,
      because it changes in the tick the level changes.
    - **Against the model** (`me3.thessia` and the `me3.mission` trait):
        - `Mission_Count` 26 → 27 and `Mission_Completion_Order.Cat002` 0 → 27, as
          predicted. The game stamps the order while the mission's level loads, and bumps
          the count as the player leaves.
        - Paragon +4, renegade +12, reputation +15: the model's amounts (+20 reputation,
          paragon and renegade by play style) are invented, as expected.
        - `How_Persuaded` didn't change. No Charm or Intimidate option was taken with the
          Illusive Man, so this matches the model's `threaten_tim`. Whether taking one
          raises it, as `challenge_tim` assumes, is untested.
        - Not modeled: `Mission_Completion_Order.NorHub` and `Time_Has_Passed_Mission`
          also advance, squad members' mission counters go up, and the rest is
          mission-local (62 values under `Catalyst.Cat002`), mail, codex and store flags.
        - Hubs keep a completion order too, but don't count as missions. Entering the
          Citadel stamped `Mission_Completion_Order.CitHub` with the count plus one and
          cleared `NorHub`; returning swapped them back. `Mission_Count` didn't move.
- **Item 7:** passes: LE3 reads the ME1 table. Two flags from a deleted ME1 mission
  (`me1.bool.2105`, `2106`) were written into the ME1 table of a copy of a finished LE2
  save, which a new LE3 game then imported. Both read true in LE3, at `12105` and `12106`;
  in the real ME3 career they are false. The new game's ME1 range held only those two and
  two values LE3 derives at import (Save the Council, chose Anderson).

## What EA allows

This is a summary of public documents, not legal advice.

### EA's own terms

- **No Mass Effect mod policy.** EA's content policy says: "In general, we don't allow any
  modifications to our games." It publishes mod guidelines only for Command & Conquer and
  The Sims 4.
- **User Agreement, section 2** (updated 2026-05-14): "You may not access, copy, modify or
  distribute any EA Service, Content or Entitlements … unless expressly authorized by EA
  or permitted by law. You may not reverse engineer or attempt to extract or otherwise use
  source code or other data from EA Services, unless expressly authorized by EA or
  permitted by law." EA hasn't authorized Mass Effect modding, so the only exception left
  is what local law permits.
- **Section 7A**: "Attempting to circumvent, disable or tamper with [technical or content
  protection] measures shall terminate this license."
- **Section 7C**: names a "mod" as one kind of "Unauthorized Third-Party Program", meaning
  one that lets users "modify or hack the game interface, environment, protections and/or
  experience in any way not expressly authorized by EA". The enforcement it describes is
  anti-cheat software that runs when you launch an "online-capable" game, and termination
  "if we determine you have been cheating". LE has no multiplayer.
- **Fair use**: the content policy says some uses "for editorial or educational purposes"
  may be permitted under fair use or similar laws.

### BioWare and actual practice

- Before LE launched (February 2021), project director Mac Walters said BioWare had
  contacted modders to help them prepare. No official mod support followed. The modding
  community describes LE as not officially supported.
- LE modding happens openly: Legendary Explorer, M3, the ME3Tweaks site and a large Nexus
  Mods section. I found no report of EA acting against LE single-player modders. That is
  tolerance, not permission, and EA's content policy reserves the right to enforce later.

### What the law permits

The User Agreement's "permitted by law" exception depends on where you live:

- **EU**: the Software Directive (2009/24/EC) lets a lawful user observe, study and test a
  program to understand its underlying ideas (Art. 5(3)). It also allows decompiling to
  make an independently created program interoperate with it (Art. 6). Contract terms
  overriding either are void (Art. 8).
- **US**: there's no general right to reverse engineer. Courts treated it as fair use in
  _Sega v. Accolade_ (1992) and _Sony v. Connectix_ (2000), but enforced contract bans on
  it in _Bowers v. Baystate_ (2003) and _Davidson v. Jung_ (2005). The DMCA has an
  interoperability exception for getting around copy protection (17 U.S.C. §1201(f)).
- **Distributing mods** is a separate question from reverse engineering. A mod that
  contains BioWare's files or extends their story can be a derivative work (_Micro Star v.
  FormGen_, 1998, about user-made levels). Community practice is to stay non-commercial.

### Practical rules for this repository

- **No permission is needed to use the games' data structures and logic** as Legendary
  Explorer and the other community tools have reverse-engineered them: file formats,
  package and Kismet structures, plot maps, conditional and transition semantics. That is
  the user's decision (2026-11-24). It is the knowledge every LE mod is built on, and the
  EU's Software Directive allows studying a program and interoperating with it (above). We
  implement it in our own code. A tool's licence governs only copying or linking its code,
  and this repository does neither with GPL code (`plans/2026-11-10-in-game-storylets.md`,
  "Licensing").
- Keep following `data-sources.md`: don't commit plot-database data or game files.
- Any mod should be non-commercial and single-player, and should ship only its own
  packages and deltas.
- Don't touch the EA app or any copy protection. Skipping the launcher through the bink
  proxy is the closest standard tooling comes to section 7A, so leave that option off. The
  proxy itself is still needed: it loads ASI plugins, which LE1 DLC loading and
  plot-logging tools rely on.

## Sources

- ME3Tweaks: [Creating DLC mods](https://me3tweaks.com/guides/creating_dlc_mods),
  [LE1 DLC support (July 2021)](https://www.me3tweaks.com/blog/2021/07/),
  [ASI mods](https://me3tweaks.com/mods/asi),
  [Plot Manager Sync (June 2021)](https://me3tweaks.com/blog/?p=214),
  [M3 changelog](https://www.softpedia.com/progChangelog/ME3Tweaks-Mod-Manager-Changelog-268357.html)
  (merge mods, `.m3cd`)
- Legendary Explorer wiki:
  [Introduction to Plot Management](https://github.com/ME3Tweaks/LegendaryExplorer/wiki/Introduction-to-Plot-Management),
  [Asset Database](<https://github.com/ME3Tweaks/LegendaryExplorer/wiki/Finding-in-game-assets-quickly-(Asset-Database)>),
  [Custom conditionals for ME2 mods](https://github-wiki-see.page/m/ME3Tweaks/LegendaryExplorer/wiki/Creating-Startup-Files-and-Adding-Custom-Conditionals-for--ME2-Mods)
- [LE1 Community Patch notes for mod developers](https://www.moddb.com/mods/le1-community-patch/features/le1cp-technical-information-for-mod-developers)
- [Texture install-order guidance (Nexus)](https://www.nexusmods.com/masseffectlegendaryedition/mods/363)
- EA: [User Agreement](https://www.ea.com/terms-of-service),
  [Content policy](https://help.ea.com/en/articles/security-and-rules/ea-content-policy/)
- BioWare and modders, 2021:
  [PC Gamer](https://www.pcgamer.com/uk/bioware-is-working-with-the-modding-community-on-mass-effect-legendary-edition-compatibility),
  [GameSpot](https://www.gamespot.com/articles/bioware-has-reached-out-to-mass-effect-modders-about-legendary-edition/1100-6487227/)
