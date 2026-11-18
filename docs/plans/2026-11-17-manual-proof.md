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

## LE2 and LE1 (sketch)

- **LE2.** Candidates come from the 25 lifted ME2 conditionals that the PlotHarness log
  shows being checked by Kismet in a scene the user can reach. Two routes to try: Plot
  Manager Sync, and the starter kit's DLC plot manager (`PlotManager<DLCName>` with a
  `BioAutoConditionals` class, registered through `ConditionalClasses`). Needs an LE2 save
  at the right point and PlotHarness in LE2, which hasn't run in game yet.
- **LE1.** Same approach with the 4 lifted ME1 conditionals; delivery as the parent plan
  says (Plot Manager Sync if it works for LE1, else a merge mod). PlotHarness hasn't run
  in LE1 either.
- Each gets its own section in this plan before work starts.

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
