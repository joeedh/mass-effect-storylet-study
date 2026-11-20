# Step 6a.9: changing transitions in LE2 and LE1

Step 9 of `2026-11-18-effects-and-gating.md`. LE3 can now change a vanilla transition: a
DLC mod ships a copy of `SFXGameInfoSP_SF.pcc`, which holds the base map
(`2026-11-19-transition-change-sets.md`). This plan finds the route in LE2 and LE1, with
one install and one console session per game. A story-level change in either game comes
after, if the user wants one.

## What is already known

- **Where the base maps are:**

    | Game | Package                              | Map export                           | Ids  | Size  |
    | ---- | ------------------------------------ | ------------------------------------ | ---- | ----- |
    | LE2  | `CookedPCConsole/Startup_INT.pcc`    | `PlotManagerAuto.StateTransitionMap` | 4021 | 37 MB |
    | LE1  | `CookedPCConsole/BIOC_Materials.pcc` | `PlotManagerAuto.StateTransitionMap` | 3751 | 13 MB |
    - LE1's `BIOC_Materials.pcc` also holds `PlotManagerAuto.ConsequenceMap` (166 ids).
      Bring Down the Sky's 84 transitions are in `PlotManagerAutoDLC_UNC.pcc`, registered
      through `PlotManagerStateTransitionMap1` in `CookedPCConsole/Autoload.ini`.
    - LE2's DLC maps are in each DLC's `Startup_*_INT.pcc`. No LE2 DLC redefines a base
      id; only the 26 shared ids repeat, identically. LE2 has eight localized
      `Startup_<lang>.pcc` files.

- **Whether a DLC copy of either package would load is unknown.**
    - Both are on Legendary Explorer's list of always-loaded packages, which Mod Manager's
      merge mods target. That list says nothing about mount order.
    - LE2's DLC startup packages are declared in DLC config, so DLC is mounted by the time
      startup packages load. LE1's autoloader adds DLC files to the TOC by mount priority.
      Either could let a DLC copy win.
- **DLC maps in these games:**
    - LE2: Mod Manager's email merge adds new ids (from 90000) to its merge DLC's map, so
      LE2 reads new ids from a DLC map. Whether a DLC definition of a base id overrides
      the base's is unknown. In LE3 it doesn't.
    - LE1: the starter kit's plot-manager add-in registers a mod's map through autoload,
      at `PlotManagerAuto<DLC>.StateTransitionMap` (`TransitionWriter`'s path). LE1's
      autoload path has never been exercised on this install: the LE1 conditional proof
      used Plot Manager Sync.
- **`BioTransition` is in all three games'** `SFXGame.pcc`
  (`BioCheatManager.BioTransition`). Whether LE1's version reads DLC maps the same way is
  unchecked; LE3's run is the only precedent.
- **PlotHarness in LE1 and LE2:** checklist items 2 and 3 pass (the hooks install, writes
  are logged), but `plot set` hasn't been run in either game. It logs changes, not writes,
  and refuses to `set` past the end of the bool array.
- **A merge mod also re-saves the whole package** (`MergeFile1.ApplyChanges`:
  `package.Save(savePath, compress: true)`), with the same serializer
  `override-transitions` uses. Merge mods into LE2's `Startup_INT.pcc` are routine, so
  that re-save is well exercised.
- **The install:** LE1 has two autoload ASIs (`LE1AutoloadEnabler.asi` and `-v13`), and
  `BioGame\DLC\LoadOrder.Txt` still lists the deleted `DLC_MOD_StoryletProof1`. Both games
  have `AutoTOCLE-v2.asi` and a console extension ASI.
- **The user doesn't need to coexist with other mods,** and has used Mod Manager's starter
  kit and its plot-manager add-in for LE3.

## Decisions

- **Three probes, tested together, per game.** One session answers which package copy
  loads, whether a DLC map overrides a base id, and whether new ids run:
    - **A, the base package replaced in the game folder.** A copy the tool builds, with
      control transition A writing marker a, is copied over the game's own file by hand. A
      Mod Manager basegame job is only needed when shipping (review 10).
    - **C, a DLC copy of the base package.** A second copy, built from vanilla with
      control transition C writing marker c, ships in the DLC mod's `CookedPCConsole`.
      Exactly one copy loads, so exactly one of a and c fires (review 3). If c fires, a
      DLC copy is enough, as in LE3, and nothing in the base game changes.
    - **B, the mod's own DLC map,** made by the starter kit's plot-manager add-in and
      filled by `write-transitions`.
        - It redefines control transition B to write only marker b, leaving out B's own
          bool (review 1).
        - It adds the new id 90100, writing marker n.
- **Each package copy keeps all of the game's other events.** A and C each change one
  event, so whichever copy loads, the other transitions behave as the game's.
- **Controls** are transitions nothing calls, each writing one bool that nothing reads and
  no other transition writes, all in the base map (review 5):

    | Game | A               | B               | C               | Markers a, b, n, c     |
    | ---- | --------------- | --------------- | --------------- | ---------------------- |
    | LE2  | 106 (bool 82)   | 107 (bool 83)   | 108 (bool 84)   | 3876, 3877, 3878, 3879 |
    | LE1  | 208 (bool 2033) | 209 (bool 2032) | 217 (bool 2064) | 3903, 3904, 3905, 3912 |
    - The LE2 controls are unused "Legacy_Missions" flags; the LE1 ones are Eden Prime
      conversation flags no conversation sets.
    - The markers are in neither the plot database nor any export (transitions, usages,
      conditionals), and sit in the middle of the range the games use (LE2's highest bool
      is 7600, LE1's 7797).
    - The new id is 90100 in both games, clear of the games' ids (LE2's highest is 7170,
      LE1's 6540) and of Mod Manager's email merge (from 90000).

- **Before the commands, every marker and control bool is `set` to false,** whatever it
  reads (review 2). This clears them, so their writes show as changes. It also checks
  their range: a refused `set` means the id is past the save's bool array, and another
  marker is chosen. Each `set`'s reply is checked in the log (review 11). A late save is
  used, whose bool array is longest.
- **The tool's `override-transitions` gains LE2 and LE1.**
    - Package and map path come from the game: LE3 `SFXGameInfoSP_SF.pcc`, LE2
      `Startup_INT.pcc`, LE1 `BIOC_Materials.pcc`, each at
      `PlotManagerAuto.StateTransitionMap`.
    - The export manifest records each package's hash.
    - **An identity check, always** (review 9). The tool parses the map and writes it back
      unchanged, and the bytes must equal the game's before any event is changed. A
      serializer bug that is wrong the same way in both directions (LE2's float field
      order, LE1's function elements) is caught there, not by the read-back.
- **Restoring is ours.**
    - Before the run, I record the game folder and copy aside the vanilla package and
      every `PCConsoleTOC.bin`, with hashes.
    - After the run, the user deletes the mod in Mod Manager. I copy back the package and
      the TOCs, check them by hash, and check the game folder against the record.
    - Expected differences (review 6): the proxy log, `GamerSettings.ini`, LE2's leftover
      `BIOEngine.ini` line, and, in LE1, `Coalesced_INT.bin` and the `BIOG_2DA_*_X`
      packages Mod Manager rewrites vanilla on each install.
- **LE1's autoloaders are tidied first** (review 7). With the user's agreement, the older
  `LE1AutoloadEnabler.asi` is moved out of the ASI folder, leaving Mod Manager's `-v13`.
  The run needs a sign that the mod mounted which doesn't depend on 90100, such as the
  autoloader's log naming the mod or its packages. If there is none, a failed 90100 can't
  be told apart from a failed mount.
- **LE2 only replaces `Startup_INT.pcc`.** The game's language is checked to be English
  first (review 8). For shipping, a merge mod's `ApplyToAllLocalizations` covers the other
  seven.
- **The compiler's refusal for LE2 and LE1 stays** until a route is proved. Then
  `storylet compile` accepts that game, with its package and route in the README.

## Steps

1. **Tool:** `override-transitions` for LE2 and LE1, with the identity check for all three
   games and each package's hash in the manifest. Re-export LE2 and LE1, and check that
   `transitions.json` is unchanged. Rerun LE3's build, which must still give the
   in-game-tested bytes.
2. **Inputs:** A's and C's override inputs and B's map input per game. Build both copies
   per game and check the read-backs.
3. **LE2:**
    - The user builds a starter-kit mod with the plot-manager add-in.
    - I fill its map with `write-transitions` and add copy C to it.
    - I record the game folder, back up saves, the vanilla `Startup_INT.pcc` and the TOCs,
      and check the language.
4. **LE2 run:**
    - The user installs the mod. I copy A over `Startup_INT.pcc`.
    - The user starts the game and loads a late save.
    - I `set` every marker and control bool to false, and check each reply.
    - The user runs `BioTransition 106 0`, `BioTransition 107 0`, `BioTransition 108 0`
      and `BioTransition 90100 0`.
    - Don't save. Quit, delete the mod, then restore and check.
5. **LE1:** the same, after the autoloader tidy, with 208, 209, 217 and 90100. Before the
   commands, find the sign that the mod mounted.
6. **Compiler:** accept each game with a proved route, naming that game's package. Tests
   on the fixtures, and a replay of each control input.
7. **Record:**
    - `docs/modding.md`: each game's route;
    - `docs/gamedata.md`: the tool;
    - `docs/compiling.md`: which games compile;
    - `docs/debugging.md`: anything surprising;
    - both plans' Status.

## Reading the results

| Log after the four commands                 | Meaning                                                                          |
| ------------------------------------------- | -------------------------------------------------------------------------------- |
| a set, c not                                | the base-folder copy loads; a DLC copy doesn't. Route: replace the base package  |
| c set, a not                                | the DLC copy loads, as in LE3. Route: a DLC copy                                 |
| neither a nor c (but A's and C's bools set) | neither copy loaded; something else holds the map                                |
| b set, B's bool not                         | a DLC map overrides a base id: the simplest route                                |
| B's bool set, b not                         | the base definition wins, as in LE3                                              |
| both b and B's bool set                     | both maps run: a DLC map can add writes but not change or remove the game's      |
| n set                                       | new ids in a DLC map run                                                         |
| nothing from 90100                          | the map isn't registered, or new ids don't run; the mount sign separates the two |

## Risks

- **Re-serializing a 37 MB startup package** could change something neither the identity
  check nor the read-back compares (package header fields, the dependency table). Merge
  mods re-save the same file the same way, which is some reassurance. If the game
  misbehaves with A installed, that's the first suspect, and restoring takes seconds.
- **LE1's DLC map and DLC copy need the autoloader,** never used here before. The mount
  sign is there to separate a registration failure from an engine answer.
- **The LE1 Community Patch** isn't installed, so `BIOC_Materials.pcc` should be vanilla.
  The hash check would catch it if not.
- **`BioTransition` in LE1 might not read DLC maps.** Then 90100 fails while the mod is
  mounted. That would need a real caller (a conversation or Kismet node) to separate the
  cheat from the engine; this plan stops there and reports it.

## Review

A fresh-context agent reviewed the first draft against the tool, the exports, Mod
Manager's and Legendary Explorer's source, the harness README and the install. Its
findings, and how each was resolved:

1. **"B's marker set" didn't prove an override** (high). If the engine ran both maps'
   definitions, it would read as an override. Resolved: B's DLC definition writes only the
   marker; a row for "both run" is in the table.
2. **A marker past the end of the bool array could fail falsely** (high). The plan only
   `set` markers that read true, so an out-of-range marker would never be checked.
   Resolved: every marker is `set` false first, as a range check, on a late save.
3. **"Both packages load before DLC is mounted" had no evidence** (medium). The
   always-loaded list says nothing about mount order. Resolved: probe C, a DLC copy, runs
   beside probe A.
4. **A merge mod also re-saves the whole package** (medium). The plan claimed it changes
   only one export in place. Resolved: corrected; the merge mod's real advantages
   (localizations, coexistence) are noted.
5. **LE1's control B (4116) is called by the game,** and its bool is read on Noveria
   (medium). Resolved: all controls are now uncalled transitions writing one unread bool
   that no other transition writes.
6. **The restore check would flag known leftovers,** and a hand restore leaves the TOC
   wrong (medium). Resolved: the TOCs are backed up and restored with the package, and the
   expected differences are listed.
7. **LE1's autoload path was never exercised here, and two autoloaders are installed**
   (medium). Resolved: the older one is moved out, with the user's agreement, and a mount
   sign independent of 90100 is required.
8. **LE2 has eight localized startup files** (low). Resolved: the language is checked;
   localizations are a shipping concern.
9. **The read-back compares through the same deserializer it writes with** (low).
   Resolved: an identity check, map bytes unchanged by a parse and write, for all games.
10. **A Mod Manager basegame job isn't needed for the experiment** (low). Resolved: A is
    copied in by hand; a basegame job is for shipping.
11. **`plot set` hasn't been run in LE1 or LE2** (low). Resolved: each reply is checked.
12. **LE1's `BioTransition` and DLC maps are unchecked** (low). Resolved: recorded as a
    risk, with what a failure would mean.

## Status

- 2026-11-19: plan written and reviewed; findings applied.
- 2026-11-19: steps 1 and 2 done (tool, copies built and read back, docs).
- 2026-11-19: **LE2 run done.** The log after the four commands:
    - `106`: 82 and marker 3876. The copy in the base folder loads.
    - `107`: 83 only. The mod's map doesn't override a base id; the base definition wins,
      as in LE3.
    - `108`: 84 only. A DLC copy of `Startup_INT.pcc` is ignored, unlike LE3.
    - `90100`: marker 3878. New ids in a DLC map run, which also shows the mod mounted.
    - **Route for LE2: replace the base `Startup_INT.pcc`** (a basegame job or merge mod
      when shipping). New scenes use new ids in the mod's own map.
- LE2 run notes:
    - Copy A is 37 bytes smaller than vanilla, so the base `PCConsoleTOC.bin` entry was
      set to its size by hand (old size checked first). A shipped mod gets this from Mod
      Manager's AutoTOC.
    - Loading the save rewrote the autosave and two profile files, before the markers were
      cleared. They were restored from the backup; all 42 save files match.
    - Mod Manager rewrites `PlotManager.pcc` on every install and uninstall; it matches
      Mod Manager's own vanilla copy.
    - The game's generated `BIOEngine.ini` and `BIOGame.ini` kept the mod's
      startup-package and conditionals lines after the uninstall. They were removed, and
      the files are back to their recorded sizes. A `SeekFreePCPaths` line naming the mod
      remains. The sizes say it took the place of a line of the same length, probably the
      stale line an earlier test left (the file wasn't backed up, so this can't be
      checked). It is left, since it names a folder that no longer exists.
- 2026-11-20: **LE1 run done.** The older `LE1AutoloadEnabler.asi` was moved out first (to
  `C:\dev\backups\le1-asi-2026-11-19\`), with the user's agreement. The mount sign:
  `Logs\AutoloadEnabler.log` names the mod's `AutoLoad.ini` as found and mounted. The log
  after the four commands:
    - `208`: 2033 only. The copy in the base folder doesn't load.
    - `209`: 2032 only. The mod's map doesn't override a base id, as in LE2 and LE3.
    - `217`: 2064 and marker 3912. The DLC copy of `BIOC_Materials.pcc` loads.
    - `90100`: marker 3905. New ids in a DLC map run.
    - **Route for LE1: a DLC copy of `BIOC_Materials.pcc`,** as in LE3. Nothing in the
      base game changes.
- LE1 run notes:
    - Mod Manager's AutoTOC, on install, rebuilt LE1's single TOC with the DLC's
      `BIOC_Materials.pcc` and no entry for the base one. It seems to keep only the
      highest-mounted copy of each name, which fits the result. No TOC edit was needed.
    - No late save was available. An earlier one did: its bool array reached id 7808.
    - The user played between the record and the run, making new saves. Those, the
      autosave and the two profile files were left as they are. The package, the TOC, the
      Coalesced and `BIOG_2DA_*_X` files match the record by hash; `PlotManager.pcc`
      matches Mod Manager's vanilla copy; the generated config has no mod lines.
- 2026-11-20: **steps 6 and 7 done; the plan is done.**
    - `storylet compile` accepts LE1 and LE2 change sets (`BASE_MAP` in
      `src/storylet/compile/transitions.ts`). The README says where each game's copy goes.
    - Tests: LE1 and LE2 compiles on the fixture, the README for each route, and a replay
      of the four control inputs against the real exports.
    - Records: `docs/modding.md` (each game's route), `docs/gamedata.md`,
      `docs/compiling.md` (the delivery table) and `docs/debugging.md` (TOC sizes, LE2's
      leftover config lines).
