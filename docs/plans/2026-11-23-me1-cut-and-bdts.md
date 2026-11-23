# Step 8g: ME1's cut plots and Bring Down the Sky

The first ME1 step of step 8 of `2026-11-10-in-game-storylets.md`. ME1 coverage reads 19
of 89 quest plots. This step settles which of the 70 unbound plots the game never plays,
and ports Bring Down the Sky, the DLC whose ending ME2 and ME3 read.

## Goal

- `ME1_CUT` in `src/storylet/porting.ts`, re-derived from the LE1 game data by a test, as
  `ME2_CUT` is.
- Storylets for Bring Down the Sky (`DLC_UNC.UNC52`, its `Missing_Engineers` and its
  `Minefield_Journal`), bound to their plot states and transitions, gated by the galaxy
  map's own conditionals.
- ME2's import of the two BDtS flags it reads.

## The rest of ME1

The later ME1 steps, each with its own reviewed plan (counts are unbound quest plots):

- **8h, the Citadel's side quests** (17): `Asari_Companion` (with `Talk_to_Xeltan`),
  `Gamblatronomatic`, `Help_my_sister`, `Keeper_Secret` (with `Scan_the_Keepers`), and the
  twelve `Roleplaying_Plots` RP103-RP115.
- **8i, Feros, Noveria and the squad** (15): Feros's `Batteries_not_Included`,
  `Dead_Mans_Gun`, `Dry_Lands`, `Meat`; Noveria's `Hot_Labs`, `Infection`,
  `Special_Delivery`, the three `Peak_15_Restoration` sub-plots, `RP101_Rich_Mans_House`,
  `Science_Station`; Garrus's and Tali's personal quests.
- **8j, the uncharted worlds** (25): the `Light_Content_Subplots` assignments and the five
  collection quests, gated by the galaxy map's 2DA tables.

## What is already known

**Cut plots** (scratch `me1/triage.ts`, checked by the review's scripts in `review8g/`):

- Six are never played. Nothing under them is used in a loaded package outside the plot
  manager's tables, and no quest-map record of theirs is switched on by a played
  transition:
    - `DLC_Vegas.PRC2`, `DLC_Vegas.PRC2.Vidinos_Challenge`, `DLC_Vegas.PRC2AA`: Pinnacle
      Station, which the Legendary Edition doesn't include (no `PRC2` or `Vegas` package).
    - `DLC_Caleston.Last_Man_Standing.Journal_Entries`, `DLC_PRC_1B.PRC_AI`: journals no
      package uses.
    - `Light_Content_Subplots.Stunt_Club`: its quest records are conditionals 1270 and
      1271 on int 62, which nothing writes.
- **LE1's quest maps also switch journals on with conditionals**, not only bools: 43 LE1
  quest records are conditionals, and ten plots have only conditional records.
  `DLC_UNC.Minefield_Journal` is one: its record is conditional 1798
  (`Player_knows_of_mine_field`, bool 7405 or 7406), and live Kismet sets both (6130,
  6131). So it is played.
- ME2's rule ignores quest-map conditionals, because in LE2 they only complete journals.
  Counting them in LE2 would wrongly un-cut `Thief_Acquisition`, `Veteran_Acquisition` and
  `DO_NOT_USE_Geth_Acquisition`. So the conditional half is an LE1 option.
- `CH1_Star_Citadel.Asari_Companion.Talk_to_Xeltan` has no usage under it but is played:
  its quest-map bools (4030, 4031) are set by 2214 and 2215, which live conversations run.
- LE1's quest maps are `BIOC_Materials.PlotManagerAuto.QuestMap` and
  `PlotManagerAutoDLC_UNC.QuestMap`. The test's `PLOT_MANAGER` pattern matches both, but
  its `QUEST_MAP` constant names only LE2's.
- ME1 counts nested plots that own journal goals separately (`Talk_to_Xeltan` inside
  `Asari_Companion`), so the derivation runs per plot.

**Bring Down the Sky** (`DLC_UNC.UNC52`, packages `BIOA_UNC52_*` in `CookedPCConsole`):

- **Galaxy map:** LE1's galaxy map is 2DA tables (`BIOG_2DA_GalaxyMap_X` in `Engine.pcc`,
  and the DLC's `BIOG_2DA_UNC_GalaxyMap_X.pcc`). Each cluster, system and planet row has
  `VisibleFunction`, `UsableFunction` and `UsablePlanetFunction` columns naming
  conditionals.
    - Exodus Cluster (row 6) and the Asgard system (2009) use `Utility.Functions.True`
      (974). LE1 has no DLC folder, so there is no installed-DLC gate.
    - Asteroid X57 lands (row 2028, map 200 = `BIOA_UNC52`) under `Asteroid_unstable`
      (1768): none of the four `Plot_Finished` substates set. Row 2032 shows it under
      `Asteroid_stable` (1769) afterwards; row 2033 is an unusable duplicate.
- **Availability window:** from becoming a Spectre until the Normandy is grounded
  (`player_is_spectre && !grounded`, as in `romance.yaml`). In the model, grounding fires
  once the four main missions are done, a little earlier than in the game.
- **The mission:** the surveyor gives the plot (`prc1_surveyor_dlg`, 6139, `Given_Plot`);
  Shepard disables the fusion torches and meets Balak.
- **The finale**, `prc1_batarian_leader_dlg`:
    - Conditional 148 is `Reputation == argument` (Ruthless, Sole Survivor): flavour lines
      that all lead to the same ungated choice.
    - Let Balak go (6036, `Batarian_Leader_Free_To_Go`; `ParagonMajor` 3712), defuse the
      charges in a fight, and free the hostages (`prc1_human_contact_dlg`, 6044,
      `Humans_Rescued`).
    - Or fight him (6037, `Batarian_Leader_Fought`; `RenegadeMajor` 4034). The hostages
      die (Kismet `InitHumans`, cond 1775), and afterwards Shepard kills Balak (6042),
      leaves him to die (6043) or hands him to the Alliance (6051).
    - So four exclusive endings, matching the four `Plot_Finished` substates (7315, 7316,
      7317, 7327). Each ending's transition also sets the parent `Plot_Finished` (7291)
      and `Achievement_Given` (7361). 6014 (`Set_Plot_Finished_True`) and 6013
      (`Plot_Started`) never run.
- **The wrap-up**, `prc1_surveyor_wrapup_dlg`: `Wrap_up_done` (6127), a reward
  (`Reward_selection`, int 138, 6128 with arguments 1-5, two gated by persuasion), and
  `Missing_Engineers`' close (`Plot_Closed`, 6138), offered only when all three corpses
  are found (cond 1795).
- **Missing engineers:** three corpses (bools 7359, 7362, 7364, under `UNC52`), with
  `All_Corpses_Found` set by `TestAllBodiesFound` Kismet (7413, 7418 or 7419) under
  `Missing_Engineers`.
- **Other state:** torches (`int 131`), demolition charges, radio and fuel tanks. Combat
  and puzzle progress.
- **Morality:** ME1 content models Paragon and Renegade as small abstract amounts (+1 to
  +3), and `me1.player.persuasive` (either at 6 or more) gates the Wrex standoff and
  Saren. No ME1 storylet binds a morality transition: 3712 adds 24 points and 4034 adds
  25, on the game's own scale.
- **Later games:**
    - ME3 imports every outcome flag and reads three: `Plot_Finished` (7291;
      `Global.ME1.Played_BDtS`, 515, and batarian conversations on the Citadel),
      `Batarian_Leader_Free_To_Go` (7300) and `Leader_Killed` (7315, `Balak_Dead`). ME3
      content reads ME1 flags by their `me1.*` names, so binding them now makes them
      available.
    - ME2 imports `Plot_Finished` (`me2.bool.5360`, unread) and `Humans_Rescued`
      (`me2.bool.5361`), which the galaxy news conversations and `Time_for_25` read.

## Decisions

- **Coverage:** `ME1_CUT` lists the six with reasons, and `questCoverage` applies it.
  Export `me1QuestPlots(catalog)` from `porting.ts` for the test.
- **Test:** an ME1 block in `tests/porting.test.ts` re-derives the six from
  `build/gamedata/le1`. `played()` takes the game's quest-map nodes and, for LE1, counts a
  quest-map conditional as switching the journal on when a variable it reads is set by a
  played transition. The ME2 block keeps its rule and still derives `ME2_CUT` exactly.
- **Storylets**, in a new `content/me1/bring_down_the_sky.yaml`, area `me1.unc52`:
    - `me1.unc52.x57`: the landing and the torches, to Balak. Requires Spectre status, not
      grounded, and the lifted `Asteroid_unstable`. Sets `Given_Plot` (6139) and the mine
      field's warning flag (6130). Evidence on `UNC52` and `Minefield_Journal`.
    - `me1.unc52.missing_engineers`: optional, after landing and before the finale; sets
      the three corpse flags and `All_Corpses_Found`. Evidence on `Missing_Engineers`.
    - `me1.unc52.balak`: the finale, with four flat choices: let him go (6036 then 6044),
      or fight and kill him (6037, 6042), leave him to die (6037, 6043) or hand him over
      (6037, 6051). Each sets `Plot_Finished` and the achievement flag, as its transition
      does.
    - `me1.unc52.wrap_up`: auto, after the finale. `Wrap_up_done` (6127); `Plot_Closed`
      (6138) when all three engineers were found.
- **Morality:** abstract effects in ME1's scale (paragon or renegade +2 on the finale's
  choice), with 3712 and 4034 named in `notes`, not in `transitions:`.
- **Reward selection** isn't modeled (equipment).
- **ME2 import:** `me2.import.bdts_finished` (5360) and `me2.import.bdts_hostages_saved`
  (5361) in `content/me2/import.yaml`, set by `me2.import.me1_save`.
- **No ME3 content** reads Balak yet; the ME3 Citadel side quests can use the ME1 flags
  when they are ported.

## Steps

1. **Coverage.** `ME1_CUT`, `me1QuestPlots`, and the generalized test.
2. **Bring Down the Sky.** The content file, with `meplot bind`; the ME2 import.
3. **Checks.** validate (0 errors), `meplot lifted`, coverage (ME1 22 of 83, 6 cut),
   tests. Compare `outcomes --start me1 --runs 500` against the baseline, including
   persuasion and Wrex's survival (30.6% dead by ME3 in the baseline); seeded runs will
   diverge and are only checked for reaching the end.
4. **Records.** README, `docs/debugging.md` (LE1's galaxy-map gates are 2DA columns; LE1's
   quest-map conditionals switch journals on), this plan's status, the parent plan.

## Risks

- **Persuasion shifts.** The finale's morality pushes some runs over
  `me1.player.persuasive`, which changes the Wrex standoff and so ME2 and ME3. That is how
  the game works; measure it.
- **The cut rule's two variants.** The LE1 option must not leak into LE2's derivation; the
  ME2 test guards that.

## Review

A fresh-context agent reviewed the first draft. Its findings, and how each was resolved:

1. **High: `Minefield_Journal` is played.** LE1's quest maps switch journals on with
   conditionals; 1798 reads bools that live Kismet sets. Resolved: the LE1 rule counts
   them; six cut; the journal gets evidence in BDtS.
2. **High: 6014 never runs.** Each ending's transition sets `Plot_Finished` as the
   substates' parent, plus the achievement flag. Resolved: set on every ending; 6014 and
   6082 not bound.
3. **Medium: ME2 imports two BDtS flags**, and reads `Humans_Rescued`. Resolved: two
   `me2.import.*` mappings.
4. **Medium: the morality transitions use the game's scale**, which would make every BDtS
   player persuasive. Resolved: abstract +2, transitions in notes.
5. **Medium: the test helpers name only LE2's quest map**, and ME1's plot list is inline.
   Resolved: quest maps per game; `me1QuestPlots` exported.
6. **Low: the finale is four exclusive endings**; 148 is a reputation flavour check; no
   persuasion gates; fighting kills the hostages. Resolved: four flat choices.
7. **Low: the wrap-up and the surveyor**, and the corpse bools sit outside
   `Missing_Engineers`. Resolved: a wrap-up storylet; `All_Corpses_Found` bound.
8. **Medium: seeded runs will diverge; Wrex's survival may move.** Resolved: compare
   distributions; measure persuasion and Wrex.
9. **Confirmed:** galaxy-map gates and the availability window, with the note on
   grounding.
10. **Low: corrections** to Stunt_Club's reason. Resolved in the text.
11. **Confirmed:** ME3 reads 7291, 7300 and 7315 by their ME1 names.
12. **Coverage:** 22 of 83 with six cut. Resolved in step 3.

## Status

- 2026-11-23: planned and reviewed; twelve findings, all resolved.
- 2026-11-23: **step 1 done.** `ME1_CUT` and `me1QuestPlots` in `src/storylet/porting.ts`.
  The test's `played()` takes each game's quest maps; for LE1 it also counts a quest-map
  conditional whose decompiled text reads a variable a called transition sets. It derives
  ME1's six exactly and ME2's six unchanged. Coverage reads ME1 at 19 of 83, 6 cut.
- 2026-11-23: **steps 2 to 4 done; step 8g done.**
    - **Content:** `content/me1/bring_down_the_sky.yaml` has four storylets: the landing,
      the missing engineers, Balak (four endings), and an auto wrap-up whose outcome
      closes the engineers' plot when all three were found. `me2.import.me1_save` carries
      `Plot_Finished` and `Humans_Rescued` into ME2.
    - **Checks:** validate reports 0 errors and all 205 storylets fire. `meplot lifted`:
      the lifted gate is the same as the game's; every bound transition agrees, apart from
      substate siblings and one extra write the game also does. Coverage reads ME1 at 22
      of 83, 6 cut. 308 tests pass. ME1 outcomes over 500 runs move within sampling noise:
      persuasion ends at 100% either way, and Wrex dead by ME3 goes from 30.6% to 27.4%.
    - **Found on the way:** one seeded run played `me3.rannoch.tali_after_rannoch` after
      the Catalyst. It had no closing gate; it now closes after Cronos, and a new test
      checks that nothing fires after the ending (`docs/debugging.md`).
