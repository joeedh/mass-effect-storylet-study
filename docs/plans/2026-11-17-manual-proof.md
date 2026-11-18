# Step 3: one manual proof per game

Sub-plan for step 3 of `2026-11-10-in-game-storylets.md`. Prove by hand, once per game,
that a lifted conditional can be found, replaced from a mod, and observed in the game, so
that steps 4 and 5 automate something known to work. LE3 is planned in detail; LE2 and LE1
are sketched and get detail once LE3 is done.

## What is already known

Found while preparing this plan (2026-11-17):

- **LE3 conditionals live in `.cnd` files.** The base game has
  `BioGame/CookedPCConsole/Conditionals.cnd`; each official DLC adds
  `Conditionals<DLCName>.cnd` in its own `CookedPCConsole`, and most also carry a shared
  `ConditionalsDLC_Shared.cnd`.
- **A DLC can override a base-game conditional by id.** BioWare does it:
  `DLC_UPD_Patch01`'s one-entry `.cnd` redefines conditional 2078
  (`Time_for_eng_ambient`). Base game: `ints[10314] + ints[10330] >= 8 || bools[19724]`;
  the patch: `bools[22080] == false`. That this override takes effect in game is assumed,
  not observed: 2078 is evaluated by conversations, which the harness can't see.
- **2078 is the only id defined twice** across the base file (2,507 entries) and every
  official DLC `.cnd`. So a mod defining 1043 competes only with the base game.
- **A DLC's own `.cnd` is found by name.** `DLC_UPD_Patch01`'s coalesced file lists only
  `ConditionalsDLC_Shared.cnd` under `conditionalsfiles`, yet its
  `ConditionalsDLC_UPD_Patch01.cnd` loads: the game looks for
  `Conditionals<DLCFolderName>.cnd`. Mod Manager's squadmate merge relies on the same
  rule.
- **Tools.** Legendary Explorer (`C:\dev\legendaryexplorer`, built from commit
  `9e3cdfbee`) reads and writes `.cnd` files (`CNDFile`) and compiles and decompiles their
  code (`ME3ConditionalsCompiler`); its Conditionals Editor is the GUI for both. ME3Tweaks
  Mod Manager (built from `1c98d93e`) has a starter kit that creates an LE3 DLC mod.
- **The story-level candidate.** `me3.cond.1043`,
  `Citadel.CitHub.WrexWreav_Confront.Time_For_Contront`, bound in content as
  `me3.citadel.time_for_wrex_confrontation` and required by the storylet
  `me3.citadel.wrex_confrontation`.
    - The game's compiled code has the same five terms as the plot database's, in another
      order and with ME1 ids at +10000:
      `bools[13021] == false && bools[13942] == true && ints[10173] > 0 && bools[19769] == false && bools[18927] == true`.
    - Kismet checks it at two sites, both seen in the PlotHarness log on the user's
      Citadel visit, both false: `BioP_CitHub` (`Main_Sequence.Streaming_Setup`) and
      `BioD_CitHub_DLC` (`Main_Sequence`, a package the Citadel DLC overrides).
      Conversations that check it natively wouldn't show.
    - In the user's latest save (after Thessia) every term is true except
      `bools[18927] == true` (`Genophage_Cure_Sabotaged`): the cure was real.
- **The control.** `me3.cond.1660` (`Normandy.Cabin.Model_Ships.Find_Ship7_Quar`) and
  `1664` (`Find_Ship_LotSB`) are checked by Kismet in `BioD_Nor`
  (`Main_Sequence.Ship_Models`) whenever the Normandy loads, and read true (8 times each
  in the log). They only decide whether a model ship can be found in Shepard's cabin.

## LE3 procedure

The mechanism is proved first on the control, with no travel and no story consequence.
1043 then shows a story-level change.

### Before any run

- **Back up the ME3 career folder** to a zip outside OneDrive (for example
  `C:\dev\backups\`). Arriving at a hub autosaves into the career's one autosave slot, and
  OneDrive syncs every change, so deleting single saves afterwards isn't enough. The
  folder is restored after the last run.
- **Record the game folder's state**: a hash list of `BioGame` (or Mod Manager's own
  check), to compare against after uninstalling. The bink proxy and PlotHarness are
  already installed, so "matches vanilla" is the wrong test. Confirm Mod Manager has a
  vanilla backup of LE3.
- **Find 1043's other users** with Legendary Explorer's Asset Database (plot usages of
  conditional 1043 and of bool 19769), as the parent plan's step 3 says. That covers
  conversations, which the harness can't see.

### Build the proof mod

- A DLC mod named `DLC_MOD_StoryletProof`, made with the starter kit and **no add-ins**:
  the plot-manager add-in also generates a startup package, plot-manager maps and
  coalesced entries, none of which a `.cnd` override needs.
    - Mount priority between 4001 and 4800: above every official DLC (the highest is
      `DLC_METR_Patch01` at 4000), inside Mod Manager's suggested range.
    - The single-player load flag (official single-player DLC use `0x8`, `0x9` or `0xC`).
      A wrong flag makes the mod silently not load.
    - Record the priority, flag and TLK id chosen.
- Its one data file is `ConditionalsDLC_MOD_StoryletProof.cnd`, named exactly after the
  folder. It is written with a small throwaway program on LegendaryExplorerCore, kept in
  the scratchpad and out of this repository (it links GPL code).
- **Variants**, each made by decompiling the base game's entry, editing the text, and
  compiling it again:
    - **Control:** 1660 as `Bool false`.
    - **Unchanged:** 1043 as decompiled. Its compiled bytes are compared with the base
      game's entry, which tests the compiler round trip; the vanilla bytes are used if
      they differ.
    - **Changed:** 1043 without the `bools[18927] == Bool true` term.
- The mod's files go to `build/proof/le3/`, which is gitignored: the `.cnd` holds
  BioWare's logic. Every variant is installed through Mod Manager, so the TOC is rebuilt;
  the `.cnd` is never swapped by hand.

### Runs

Restart the game after each install: `.cnd` files are presumably read at startup, and
saves hold only plot tables.

1. **Control.** Install the control variant. Load the latest Normandy save. Expect 1660 to
   read false in the log while 1664 still reads true. Quit without saving. If 1660 still
   reads true, the mod didn't load or didn't win, and nothing else is tried until that's
   understood.
2. **Baseline (no mod).** Uninstall, load the same save, travel to the Citadel. Expect
   1043 false at both sites, and no confrontation.
3. **Unchanged.** Install the unchanged variant; same trip. Expect the same results and
   writes as the baseline, apart from noise (ambient barks, cursor positions).
4. **Changed.** Install the changed variant; same trip. Expect 1043 true at both sites,
   and the confrontation to begin: Wrex appears on the Citadel. A narrative scene can't be
   quit partway, so the run plays it through; its outcome isn't the subject of the test.
   If nothing happens, check the Asset Database's list of users for other gates on the
   scene.
5. **Restore.** Uninstall the mod, compare the game folder with the recorded state, and
   restore the career folder from the zip.

### Record

- `docs/modding.md`: the LE3 delivery route as confirmed, replacing "to be confirmed by
  step 3" in the parent plan's decisions; tool versions; the mod's mount settings.
- `docs/debugging.md`: surprises.
- This plan's Status; the parent plan's Status.

## LE2

### What is already known

Found 2026-11-17, after the LE3 proof:

- **PlotHarness works in LE2.** Checklist items 2 and 3 pass: all four hooks install
  beside six other ASIs (two of the hook sites were already detoured by another plugin,
  and PlotHarness chains onto them), and the live table matched `tse-plot`'s dump of the
  loaded save exactly. In LE2 the log also has every `BioAutoConditionals.F<id>` call
  (`conditional-script`), so conditionals checked by conversations are visible too.
- **Plot Manager Sync** (`PlotManagerMerge.cs` in ME3TweaksCore) is the route. A DLC mod
  ships `PlotManagerUpdate.pmu` in its `CookedPCConsole`: UnrealScript functions, each
  starting on a line `public function bool F<id>(BioWorldInfo bioWorld, int Argument)`.
  Mod Manager compiles them into a copy of vanilla `PlotManager.pcc` it carries (identical
  to the installed one) and writes that into the base game. A function with a vanilla id
  replaces the vanilla one; higher mount priority wins. With no `.pmu` installed, it
  writes vanilla `PlotManager.pcc` back.
- **The story-level candidate.** `me2.cond.738`,
  `Global.Game_Progress.IM_Messages.Time_for_CR2_message`: the Illusive Man's message that
  opens the Collector Ship mission. Bound in content as
  `me2.progress.time_for_cr2_message`.
    - The vanilla function decompiles to exactly the plot database's code:
      `GetBool(313) == FALSE && GetBool(312) == TRUE && GetInt(22) >= 8 && GetInt(23) >= 5 && GetBool(3429) == FALSE`.
    - Kismet checks it in `BioP_Nor` (`SetStreamingMode.Check_Message_in_Comm_Room`; the
      game uses a DLC copy of the package), and in three Normandy packages. Its true and
      false outputs leave the sequence by different exits.
    - In the Sarah career's latest save (`Save_0006`, on the Normandy) every term is true
      except `GetInt(23) >= 5`: `Missions_Since_Last_Event` is 1.
    - **`F739` (`Time_for_any_message`, which Kelly's Kismet checks) repeats 737's and
      738's code inline instead of calling them.** Overriding 738 alone would leave Kelly
      silent. A coherent change overrides both.
- **The control.** The captain's cabin photo: Kismet in `biod_nor_000cabin` checks `F1517`
  (`Picture_Kaidan`, `GetBool(1529) == TRUE`) and `F1325` (`Picture_Ashley`,
  `GetBool(1528) == TRUE`). The baseline log has each checked once, on the visit to the
  cabin: 1517 true, 1325 false.
- **Where 738 leads.** A true result sends `Check_Message_in_Comm_Room` out of its "Time
  for Prime Crit" exit, which sets the streaming state `stream_primeCR`: the Illusive
  Man's call waiting in the comm room. That is chosen as `BioP_Nor` loads, the same
  pattern as LE3's Citadel streaming, where a save made on the spot kept its own streaming
  state.
- **Nothing else defines these functions.** Of the base game's 1,356 conditional
  functions, only `F739` repeats 738's terms. DLC conditionals live in each DLC's
  `Startup_*_INT.pcc` as `PlotManagerDLC_<name>.BioAutoConditionals`: 343 functions, none
  with a base-game id.
- **The compiler round-trips.** Decompiling `F738`, `F739`, `F1517` and `F1325` and
  compiling the text again gives the vanilla script bytes for all four.

### Procedure

- **Saves** are zipped to `C:\dev\backups\le2-saves-2026-11-17.zip`, made before the
  baseline walk. That walk already overwrote Sarah's autosave, so the zip is restored at
  the end whatever happens. The game folder is recorded in
  `build/proof/le2/game-files-before.tsv` (12,901 files).
- **Mod:** a starter-kit LE2 DLC mod `DLC_MOD_StoryletProof2`, no add-ins, with one file,
  `PlotManagerUpdate.pmu`. Mount priority only orders `.pmu` files against each other, so
  any free value does.
- **Variants**, each compiled first with a scratchpad tool that does what Mod Manager's
  merge does:
    - **Control:** `F1517` returns `FALSE` and `F1325` returns `TRUE`. It also carries
      `F738` and `F739` unchanged, which replaces a separate unchanged run: the round trip
      already shows they compile to vanilla bytes.
    - **Changed:** `F738` and `F739` without the `GetInt(23) >= 5` term (in `F739`, only
      in its 738 half).
- **After each install,** with the game closed: check that `PlotManager.pcc`'s hash
  changed, find `PlotSync: Adding function` lines in Mod Manager's log, and decompile the
  four functions from the installed file. A failed compile leaves the previous
  `PlotManager.pcc` in place with only an error dialog to show it, and Mod Manager's
  LegendaryExplorerCore is a different commit from the one the scratchpad tool uses.
- **Runs**, from `Save_0006`, restarting the game after each install:
    1. **Control.** Load the save and go up to the cabin. Pass: the log has 1517 false and
       1325 true, and 738 and 739 false as in the baseline. Ashley's photo on the desk is
       a bonus, not the test: the photo may have other gates.
    2. **Baseline** is the run already logged: 738 false.
    3. **Changed.** Load the save, then land at the nearest hub and come back aboard, so
       `BioP_Nor` loads from travel rather than from a save. Pass: 738 and 739 true in the
       log and the call waiting in the comm room. The call is a narrative scene and is
       played through. It probably leads straight into the Collector Ship mission; the run
       stops once that mission's first level has loaded, and the game is quit without
       saving.
    4. **Restore.** With the game closed, delete the mod in Mod Manager's Installation
       Information (other routes may skip the sync). Then check that `PlotManager.pcc` is
       vanilla again by hash (SHA-256 prefix `0511a3b7a6c7118d`; its timestamp will
       differ). Compare the rest of the folder with the record, expecting the same
       leftovers as LE3: `PCConsoleTOC.bin` files rewritten and Mod Manager's AutoTOC ASI.
       Restore the saves from the zip.

### Review

By a fresh-context agent, 2026-11-17, given only this plan and pointers to the code. Ten
findings; each was checked before it was applied.

1. **A save made on the Normandy may keep its own streaming state** (high). The 738 check
   picks a streaming state, as 1043's did in LE3. Resolved: the changed run arrives from a
   hub.
2. **A failed merge leaves the previous variant installed** (medium). Resolved: check the
   installed file after every install.
3. **The scratchpad compiler is a different commit from Mod Manager's** (medium). Resolved
   by the same check: the installed file is what gets decompiled.
4. **Other functions may repeat 738's terms** (medium). Checked: only `F739`.
5. **The control may not be observable** (medium). Checked: the baseline log has both
   functions checked on the cabin visit. The photo is no longer a pass criterion.
6. **The call may lead straight into the Collector Ship mission** (medium). Resolved: the
   run's end point is stated.
7. **The restore check needs its expected differences** (low). Resolved: listed, and the
   uninstall route is named.
8. **Mount priority doesn't matter here** (low). Resolved: dropped as a requirement.
9. **The unchanged run adds little** (low). Resolved: folded into the control.
10. **The log doesn't name the class that answered a call** (low). Checked: no DLC class
    defines any of the four ids.

## LE1

### What is already known

Found 2026-11-18, after the LE2 proof:

- **PlotHarness works in LE1.** Checklist items 2 and 3 pass: all four hooks install
  beside nine other ASIs (three hook sites were already detoured, and PlotHarness chains
  onto them), and the live table matched `tse-plot`'s dump of the loaded save exactly.
- **Plot Manager Sync covers LE1.** Mod Manager's `SupportsPlotManagerSync` is true for
  both Game 1 and Game 2, so the LE2 route applies unchanged: a `.pmu` in a DLC mod,
  compiled into the base game's `PlotManager.pcc` on every install and delete. Mod
  Manager's vanilla copy is identical to the installed file (SHA-256 prefix
  `2857097a8325760a`).
- **LE1 has no `BioGame\DLC` folder;** official DLC is merged into `CookedPCConsole`. DLC
  mods load through an autoload ASI, which this install has (`LE1AutoloadEnabler.asi`).
  Bring Down the Sky's plot manager (`PlotManagerDLC_UNC.pcc`, 71 functions) reuses no
  base-game id.
- **The story-level candidate.** `me1.cond.1065`,
  `Global_Plots.World_Progress.Time_For_Virmire_Open`, bound in content as
  `me1.world.time_for_virmire_open` and required by the storylet for the salarian distress
  call.
    - Vanilla: `GetBool(4104) == FALSE && (two of 2506, 2507, 2508 TRUE)`: Virmire not yet
      open, and two of Therum, Feros and Noveria done. No other function tests those
      terms.
    - Kismet checks it once, first in `BIOA_NOR10_03_DSG`'s `GalaxyMap.Comm_Room_Dialogs`,
      which runs when the galaxy map is used, not when the level loads. True starts a
      conversation (3649 is only `Dialog.SelectLine`) and activates the comm terminal. The
      story write is transition 2302, which sets `Virmire_Open` (4104), in the
      conversation `nor20_virmire_open_dlg`.
    - The John career's save is aboard the Normandy, docked at the Citadel (`BIOA_STA00`
      with the Normandy's levels streamed in), a Spectre with no world done. Choosing a
      destination on the galaxy map would leave the Citadel and autosave.
- **The control.** `me1.cond.1411`, `Global_Plots.Normandy.Salarians_on_board`
  (`GetBool(2509) == TRUE && GetBool(6383) == FALSE`). Something polls it about once a
  second while the Normandy is loaded, so every result is in the log. Its one Kismet site,
  `BIOA_NOR10_11_DSG` `Main_Sequence.salarians`, spawns five salarians when that level
  loads; no salarians are expected unless it does.
- **The compiler round-trips** `F1065`, `F1066` and `F1411` to the vanilla script bytes.

### Procedure

As for LE2, with these differences:

- **Saves:** `C:\dev\backups\le1-saves-2026-11-18.zip` (5 files). Game folder:
  `build/proof/le1/game-files-before.tsv` (9,145 files, recorded before PlotHarness was
  installed, so its ASI will show as added), plus hashes of the nine `BIOG_2DA_*_X`
  packages.
- **LE1 installs run more merges.** Every install and delete also runs Mod Manager's
  Coalesced, 2DA and shader merges. `Coalesced_INT.bin` matches Mod Manager's vanilla copy
  (SHA-256 prefix `faea7471d285c72c`), and is written back vanilla if no console keybinds
  are set in Mod Manager. Mod Manager creates `BioGame\DLC` and leaves it.
- **Mod:** a starter-kit LE1 DLC mod `DLC_MOD_StoryletProof1`, no add-ins, with one file,
  `PlotManagerUpdate.pmu`.
- **Variants:**
    - **Control:** `F1411` returns `TRUE`; `F1065` carried unchanged.
    - **Changed:** `F1065` reduced to `GetBool(4104) == FALSE`.
- **Runs**, from `John00_02` aboard the Normandy:
    1. **Control.** Load, use the galaxy map and close it without choosing a destination.
       Pass: 1411 true, and 1065 false as in the baseline.
    2. **Baseline** is the run already logged: on the galaxy map 1065 read false as the
       first check in `Comm_Room_Dialogs`, then 898, 1389 and 1557 false.
    3. **Changed.** Same route. Pass: 1065 true, and 4104 written true by transition 2302,
       the storylet's effect `me1.world.virmire_open = true`; other writes are recorded.
       The conversation is played through; the run stops once it ends, with no destination
       chosen, and the game is quit without saving.
    4. **Restore.** Delete the mod in Installation Information. Check `PlotManager.pcc`
       (`2857097a8325760a`) and `Coalesced_INT.bin` (`faea7471d285c72c`) by hash, and the
       2DA packages against their recorded hashes. Compare the folder, expecting the TOC
       and AutoTOC leftovers, `BioGame\DLC`, the PlotHarness ASI and the config files.
       Restore the saves, delete any save not in the zip, and compare every file.

### Review

By a fresh-context agent, 2026-11-18, given only this plan and pointers to the code. It
confirmed that only `PlotManager.pcc` and Bring Down the Sky's plot manager define
`BioAutoConditionals` (so nothing shadows the override), that the mod needs no autoload
setup because the merge writes into the base game, and that a save made on the spot can't
block 1065, which is checked on use. Five findings, none high:

1. **The changed run's pass test was vague** (medium). Resolved: pass on 4104 written by
   transition 2302; the run's end point stated.
2. **LE1's extra merges** (medium). Resolved: Coalesced and 2DA files hashed beforehand
   and checked after the delete; `BioGame\DLC` listed.
3. **The baseline already exists** (low). Resolved: run 2 is the logged run.
4. **The note on 1411 was wrong** (low). Resolved: corrected.
5. **The save is docked at the Citadel; the save restore was loose** (low). Resolved: no
   destination is chosen; saves not in the zip are deleted.

## Risks

- **Story consequences.** Hub arrivals autosave and the changed run triggers a scene the
  career shouldn't have. The career folder is zipped before run 1 and restored after
  run 5.
- **The confrontation may need more than 1043.** Other Citadel logic may assume a
  sabotaged cure. The test only claims that 1043 gates the start of the scene; the control
  carries the proof of the mechanism.
- **EA's terms.** `docs/modding.md` ("What EA allows"): single-player, no copy protection
  touched. The proof mod is a data file in a DLC folder that Mod Manager manages.

## Review

By a fresh-context agent, 2026-11-17, given only this plan and pointers to the code. Nine
findings; the key facts were rechecked against the PlotHarness log before applying them.

1. **Nothing proved the mod's `.cnd` loaded** (high). The unchanged variant looks the same
   loaded or not. Resolved: the control run on 1660, first.
2. **Content's code can't be compared byte for byte** (medium). It is in our language,
   with canonical refs and another term order. Resolved: decompile the vanilla entry,
   recompile, compare; edit the decompiled text for the changed variant.
3. **The plot-manager add-in is unnecessary surface** (medium). A DLC's `.cnd` is found by
   folder name. Resolved: no add-ins; exact file name; always install through Mod Manager
   so the TOC is rebuilt.
4. **Mount priority isn't the question for 1043** (medium). No DLC defines it; only 2078
   is defined twice. The 2078 precedent isn't observed in game. Resolved: corrected under
   "What is already known"; priority range given.
5. **1043 has two Kismet sites, and conversations aren't covered** (medium). Resolved:
   both sites listed; Asset Database search added before the runs.
6. **Save protection was incomplete** (medium). Hub autosaves happen in every run, and
   OneDrive syncs. Resolved: zip the career folder outside OneDrive and restore it.
7. **A wrong mount flag would fail silently** (low). Resolved: flag, priority and TLK id
   recorded.
8. **Restarting is probably enough** (low). Kept.
9. **The uninstall check would flag the bink proxy and ASI** (low). Resolved: compare
   against a recorded state, not vanilla.

## Status

- 2026-11-17: plan written and reviewed; findings applied.
- 2026-11-17: prepared. The three `.cnd` variants are in `build/proof/le3/`; decompiling
  and recompiling 1660 and 1043 reproduced the base game's bytes exactly. Game files
  recorded; ME3 saves zipped to `C:\dev\backups\le3-saves-2026-11-17.zip`. The asset
  database search is still to do. The starter kit's mod: mount priority 4555,
  `LoadsInSingleplayer`, TLK id 112412, no add-ins.
- 2026-11-17: **run 1 (control) passes.** With the mod installed, 1660 read false on the
  Normandy (true in all 8 earlier checks) and 1664 read true. A DLC mod's
  `Conditionals<DLCName>.cnd` overrides a base-game conditional by id.
- Run 2 (baseline) can be the user's earlier Citadel trip from the same story state (after
  Thessia): 1043 read false at both sites, and there was no confrontation.
- 2026-11-17: **run 3 (unchanged) passes.** With vanilla 1043 in the mod, the Citadel's
  `Streaming_Setup` check read false and Wrex didn't appear; 1660 was back to true. The
  `BioD_CitHub_DLC` site wasn't reached before the user quit.
- 2026-11-17: the asset-database search, done with a scratchpad scanner on
  LegendaryExplorerCore that applies the asset database's plot-usage rules to the 496
  packages named `*CitHub*`:
    - 1043 is checked by Kismet in `BioP_CitHub` (`Streaming_Setup`), `BioD_CitHub`
      (`Return_to_Normandy`) and `BioD_CitHub_DLC`. Three official DLCs ship their own
      `BioP_CitHub`, all with the same check. No conversation uses 1043.
    - The scene is its own level, `BioD_CitHub_DockWrex`: its Kismet fires transition 2125
      (`Set_Wrex_Has_Confronted_True`), and its conversation (`citprs_confront_wrexwreav`)
      fires 2125 and 3295.
    - A Citadel news conversation reads 19769 (`Wrex_Has_Confronted`).
    - So run 4 should go back towards the Normandy after arriving: that is where
      `Return_to_Normandy` checks 1043.
- 2026-11-17: **run 4, first attempt: the override works, the scene didn't play.** Loaded
  from a save already on the Citadel. 1043 read true at `Streaming_Setup` and, three
  times, at `Return_to_Normandy`; travel back to the Normandy was blocked and nothing
  played. From the packages (scratchpad tools on LegendaryExplorerCore):
    - At load, `Streaming_Setup` picks the streaming state `Phase3_Docks_Confront` when
      1043 is true (`Phase3_Docks` otherwise). It keeps the docks visible and loads
      `BioD_CitHub_DockWrex` in the background (`BioTriggerStream_24` in `BioD_CitHub`).
    - On the way back, `Return_to_Normandy` runs `Wrex_Confront` instead of travelling: it
      sets `Phase3_Docks_Confront_On` (DockWrex visible) and waits for
      `RE_WrexConfront_Done` from the scene.
    - DockWrex's Kismet starts on `LevelIsLive`, checks conditional 194
      (`Wrex_is_present`), runs the conversation and fires 2125. It doesn't check the
      sabotage bool.
    - 194 never appears in the log, so DockWrex never went live. Likely cause, not proven:
      a save made on the Citadel restores its own streaming state after `Streaming_Setup`
      runs, undoing the background load. Next attempt: travel to the Citadel from a
      Normandy save.
- 2026-11-17: **run 4 passes**, travelling to the Citadel from a Normandy save. 1043 read
  true; on the way back to the Normandy, `BioD_CitHub_DockWrex` went live (its check of
  194, `Wrex_is_present`, read true), the confrontation played, and the return to the
  Normandy completed after it. So a save made on the Citadel was what blocked the first
  attempt.
    - The scene's writes: `Wrex_Has_Confronted` (19769) true, as the storylet's effect
      `me3.citadel.wrex_confronted = true` predicts; LE3's `Wrex_is_dead` (1630) reads the
      same bool. Also `Said_Wrex_Went_Nuts` (21139), renegade +12 in three steps, a docks
      signage index and an email.
    - The scene has choices (the renegade points came from them); the storylet has none.
    - The war-asset change is a Kismet action (`AwardGAWAsset`), not a plot write, so the
      storylet's `story.me3.asset.krogan` can't be checked from the log.
    - Correction to the plan: a narrative scene can't be quit partway, so a run that
      triggers one has to play it through.
- 2026-11-17: **run 5 (restore) passes. The LE3 proof is done.** The mod is uninstalled
  and no TOC lists it. The four save files run 4 changed (John's autosave and chapter
  save, two profiles) were restored from the zip; all 37 files in the save folder now
  match it. The game folder differs from the recorded state only where expected:
  PlotHarness was rebuilt, the game wrote its settings and the proxy its log, and Mod
  Manager left `AutoTOCLE-v2.asi` and rewrote every `PCConsoleTOC.bin`. `docs/modding.md`
  ("LE3") has the confirmed route. Next: LE2, which needs PlotHarness run in LE2 first.
- 2026-11-18: LE2 section written and reviewed; findings applied. PlotHarness passes
  checklist items 2 and 3 in LE2, and the baseline (738 false) is logged.
- 2026-11-18: **LE2 run 1 (control) passes.** After install, `PlotManager.pcc` had a new
  hash and decompiled to the control's functions. In game, 1325 read true at the cabin's
  photo frame (false in the baseline) and the desk showed Ashley's photo; 1517 was never
  checked, because the Kismet tests 1325 first and stops on true. 738 and 739, carried
  unchanged, read false as in the baseline. No writes.
- 2026-11-18: **LE2 run 3 (changed) passes.** The installed file decompiled to the changed
  738 and 739, with 1517 and 1325 back to vanilla: each merge starts from a clean copy.
  738 read true as the Normandy loaded from `Save_0006` itself, so the hub trip wasn't
  needed: unlike LE3, a save made on the spot didn't block the streaming. 739 read true at
  the galaxy map, whose message notification then blocked the map until the call was
  taken. The call wrote `Told_about_Crit2` (3429) true, the storylet
  `me2.crit.collector_ship_message`'s effect, plus three things the storylet lacks:
  `Collector_Ship_Begin` (2413) true, `Missions_Count_Before_CR2` (int 39) 1, and
  `Missions_Since_Last_Event` (int 23) reset to 0 at the call, where content resets it
  only when the mission is done. The call went straight into the Collector Ship
  (`BioP_ShpCr2`); the game was quit there without saving.
- 2026-11-18: **LE2 run 4 (restore) passes. The LE2 proof is done.** Deleting the mod
  wrote vanilla `PlotManager.pcc` back (hash prefix `0511a3b7a6c7118d`); no TOC lists the
  mod. The game folder differs from the record where expected (TOCs rewritten, the AutoTOC
  ASI added, logs), plus every config file, which the game rewrites when it quits. The
  merged `BIOEngine.ini` still names the deleted mod's folder (`docs/debugging.md`).
  `steam_appid.txt` was also added. Four save files were restored from the zip; all 42 now
  match it. `docs/modding.md` ("LE2") has the confirmed route. Next: LE1.
- 2026-11-18: LE1 section written and reviewed; findings applied. PlotHarness passes
  checklist items 2 and 3 in LE1, and the baseline (1065 false) is logged.
- 2026-11-18: **LE1 run 1 (control) passes.** After install, `PlotManager.pcc` had a new
  hash and decompiled to the control's functions; `Coalesced_INT.bin` stayed vanilla. In
  game, 1411 read true all 35 times it was polled (false in the baseline), and 1065,
  carried unchanged, read false at the galaxy map as in the baseline.
- 2026-11-18: **LE1 run 3 (changed) passes.** The installed file decompiled to the changed
  1065, with 1411 back to vanilla. On the galaxy map 1065 read true (false in the
  baseline), and Joker's line set `Joker_gave_Virmire_message` (5331). In the comm room
  `Message_waiting_in_comm` (1066) read true, and the call set `Virmire_Open` (4104) true,
  the storylet `me1.virmire.unlock`'s effect. Then came Virmire's journal entry
  (`Begin_Plot`, 5247) and codex entries, which the storylet lacks. Transition 2302 never
  appears in the log: LE1 conversations run their transitions natively, and PlotHarness
  blamed both writes on transition 3649 (`Dialog.SelectLine`), the last Kismet transition
  in the same tick (`docs/debugging.md`). The pass test is met on the write itself. No
  destination was chosen; the game was quit without saving.
- 2026-11-18: **LE1 run 4 (restore) passes. Step 3 is done for all three games.** Deleting
  the mod wrote vanilla `PlotManager.pcc` and `Coalesced_INT.bin` back, and the 2DA
  packages are unchanged, all checked by hash. The rest of the folder differs as expected:
  TOC and AutoTOC, the PlotHarness ASI, logs, config files, and `BioGame\DLC` with a stale
  `LoadOrder.Txt`. Mod Manager also added its own `LE1AutoloadEnabler-v13.asi` beside the
  autoloader already installed. The runs didn't change any save; all 5 match the zip.
