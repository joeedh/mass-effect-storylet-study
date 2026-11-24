# Step 8j: ME1's uncharted worlds

The last ME1 step of step 8 of `2026-11-10-in-game-storylets.md`. It ports the 28 unbound
`Light_Content_Subplots` plots: the five collections and the uncharted-world assignments
SP100 to SP126. ME1 coverage reads 55 of 83 before it.

## Goal

- Storylets for each assignment's decisions and endings, gated by the LE1 galaxy map's own
  gates where it has them.
- A count of uncharted landings, which the squad's talks use as time passing.
- ME2's import of the outcomes it reads, and the states ME3 reads.
- Coverage that counts SP122, a real quest the test-area filter hides.

## What the game data shows

Three research agents walked the plots (scratch `me1j/`); the claims below that the plan
depends on were spot-checked where noted.

### Shared structure

- **The galaxy map** (`BIOG_2DA_GalaxyMap_X`): most clusters and systems are always open.
  The gated rows are:
    - the main worlds;
    - the Maroon Sea cluster (Feros done, 2507);
    - Styx Theta (Noveria done, 2508);
    - one row per assignment that unlocks a world: SP101's debris (4626), SP103's Begin
      (4681), SP109's coordinates (5007) and crime lords (5881), SP111 (4890), SP115
      (4763), sp119 (4898), SP122 (4539), SP123 (4846), SP124 (7201), SP105 and SP106
      (cond 1237), SP107 (cond 1717), SP125 and SP126 (cond 1669), and Garrus's
      transponder (4637).
    - No row reads Spectre status; the galaxy map can't be reached before it.
- **Offers** come four ways:
    - Galaxy-map messages, fired by conditionals that test the system being viewed
      (`Current_Galaxy_Viewing`, int.105). The model can't test that part.
    - Citadel givers: Garoth (SP101), Helena Blake (SP109), Nassana (SP108) and Kahoku
      (SP122).
    - News vids (SP100, SP111).
    - Nothing: some assignments start on landing (SP104, SP106, SP116).
- **Time passing.** Every rover landing on the 28 UNC worlds runs 4057, which counts up
  int.57. On every third landing (cond 1226) it runs 2986, which sets the squad's
  `Time_Has_Passed` flags (Garrus 5356, Tali 7143) and resets the count. The freighters
  (FRE31 to FRE35) don't count. The note in `squad_quests.yaml` that every landing counts
  is wrong.
- **Substates with an AND parent** (`parentOr: false`): SP109's crime lords (5882 and 5883
  under 5881) and SP118's ambush (6840 and 6842 under 4642). The repo models a substate as
  clearing its siblings and setting only an OR parent. The game must set 5881 once both
  crime lords die, since Amaranthine opens on it. How the native code does it isn't
  exported (LegendaryExplorer only serializes the flag).
- **Closing:** the grounding locks the galaxy map. SP101's and SP108's journals also lock
  off with the Citadel quests (5829).
- **SP122 is hidden from coverage.** `isTestArea` drops any path containing `TEST`, and
  `SP122_CerberusTheTest` contains it. Every other path it drops starts with a test region
  (`TEST_Sanle1x`, `TEST_Sandbox`, `DLC_00_Test`, `DLC_Test*`).

### The collections

- They have no giver, gate or decision. A journal opens when a counter reaches 1 and
  completes at a threshold. Items come from planet scans and landed artifacts on 15 to 30
  worlds.
- **Thresholds:**
    - Asari Writings: int.54 = 10.
    - League of One: int.43 = 10 medallions and int.56 = 3 ID tags.
    - Prothean Data Discs: int.53 = 7.
    - Turian Emblems: int.55 = 13.
    - Minerals: ints 48, 50 and 52 = 20 each, and int.51 = 6.
- **Sources and gates** (scans and landed artifacts, joined to the galaxy-map rows; a
  planet scan's own one-shot conditional counts as open):
    - Medallions: 10 of 12. Seven are open; the others are behind 7201, 4763, 5007, cond
      1669 and Noveria (2508).
    - ID tags: 3 of 4. One is open; the others are behind 5007, 4539 and 7201.
    - Turian Emblems: 13 of 17. Nine are open; the others are behind Noveria, 5007, 5881
      (two), Feros (two), 4626 and 4898.
    - Discs: 7 of 10. Five are open; the others are behind Feros (two), Noveria and 4846
      (two).
    - Asari Writings: 10 of 16. Eight are open; the others are behind 5007, Feros,
      Noveria, 4763 and cond 1669 (four, on Chohe and Nonuel).
    - Minerals: about 10 of the 49 scan sources are gated, and the landed deposits aren't
      typed in the export; the totals (34 to 46 sources of each solid type against 20, and
      10 open gas sources against 6) leave room either way.
- ME3 reads Asari Writings at 10 or more (`me3.cond.612`, one Citadel conversation).

### The assignments, briefly

- **SP100** (Trebin):
    - A news vid starts it (2944, Spectre).
    - The camp (3184, 2945) and the fight (5705, 2946).
    - No choice.
- **SP101** (Garoth, then Xawin):
    - Accept (2878) or refuse (2881, RenegadeMinor). Refusal can be reconsidered.
    - The MSV Majesty debris (2882) unlocks Xawin, where the brother is found dead (2879).
    - Reporting back runs 2880; it works without accepting first.
- **SP102** (Eletania): the message (2955), then the monkey: shoot it (5479, 5478) or
  catch it (5478). There's no morality and nothing reads the choice. Then 2957.
- **SP103** (Luna):
    - The message needs player level 20 (cond 1094) and sets 4681, which opens the whole
      Local Cluster.
    - Three cores (5443 to 5445), then 2972.
    - ME2 and ME3 read 2972's state.
- **SP104** (MSV Worthington): logs, then the comatose man. Either disconnect him (3027),
  which brings a biotic attack (3025), or take the reply that ends it without a fight.
  Both end in 3026.
- **SP105 and SP106** (Nepmos and Altahe, Noveria done):
    - LP Alpha: waves, then Marie (3227, 5865 Attacks_Done), and an optional hive (5500,
      4353).
    - LP Theta: the supplies (4597, 4749).
    - The order is free. The queen's fate isn't read.
- **SP107** (the depot, cond 1717, after both): the datalog (3239 Cerberus_Culpable, and
  4534 when SP122's 5885 is unset), the charge (5879) and the exit (5878). ME3 reads 4917.
- **SP108:**
    - The diplomat's message (3564, cond 1014: Therum, Feros or Noveria done), then
      Nassana at the embassy (2874, accept 2869).
    - On Sharjila, the sister dies (5454) and her datapad is read (2870).
    - The hand-in to Nassana (2871) can be by charm (2872, 5782), intimidation (2873,
      5782), a Paragon reply (ParagonMinor), a neutral reply, or a threat (2873,
      RenegadeMinor).
    - ME2 imports `Player_Killed_Sister` (6848) and `Player_Met_Nassana` (4621, by name).
- **SP109:**
    - Helena Blake on the Citadel (cond 1566): 3327, with a Renegade or Paragon reply.
    - The two crime lords on Klensal and Mavigon (4305, 4304).
    - Helena on Amaranthine (5881). She can take the money (3333, RenegadeMinor), be
      persuaded (3334, charm 10 or intimidate 7, with different morality), or refuse; a
      refusal means a fight (5930, 3332, ParagonMinor).
    - ME2's `Blake_Agreed` and `Blake_Persuaded` are `Accepted_Money` (5014) and
      `Persuaded_Criminal` (5015).
- **SP110** (Nodacrux, Feros done): the distress call (3120). The researcher gets justice
  (3123, by a Paragon or a Renegade reply) or is paid off (3122).
- **SP111** (MSV Ontario):
    - The message or a news vid (3218).
    - The biotics surrender to charm 6 or intimidate 5 (3210), or are killed (3211).
    - The chairman dies (3209) if they kill him or the timer runs out; otherwise he lives
      (4758).
    - The debrief is 3212. ME2 imports all four outcome states.
- **SP114** (four Armstrong Nebula bases, any order): each base is cleared (4286 to 4289);
  the fourth runs 3071 and SP115's Begin (3073, 4763).
- **SP115** (Solcrum, 4763): the bunker (3432), then Hackett's message (3072). Tali's geth
  data is in the same level, so it can only be found after SP114.
- **SP116** (MSV Cornucopia, Feros done): 3206, then 3163. No choice.
- **SP117** (Chasca, Feros done): the colony and its logs (Found_Colony 4605). ME3
  reads 4605.
- **SP118** (Metgos): the trap (`me1.trans.5881`, Trap_Sprung, which sets 7184) and the
  ambush (`me1.trans.5446` and 5447). No choice.
- **sp119** (Presrop):
    - Hackett's message: 3258 for a Ruthless Shepard, 3257 otherwise. Both set 4898.
    - The gate opens (5451, 3222) for a Ruthless reputation, a biotic, charm 3 or
      intimidate 5. Otherwise it is hacked open and the camp turns hostile (5450, 5453,
      5452, 3223).
    - Major Kyle surrenders (3224) to persuasion, or it ends in violence (3230).
    - Hackett's wrap-up is 3322.
- **SP120** (Ontarom):
    - The message (3364); no decline.
    - The standoff: convince the soldier (3365, charm 10, ParagonMedium); kill the
      scientist (3366, intimidate 8, RenegadeMedium); let the soldier kill him (3371); or
      kill the soldier (3370, RenegadeMinor; not for a Sole Survivor).
    - It sets `Heard_of_Cerberus` (4307) unless SP124's files are found, and
      `Not_Survivor` (3376) for a War Hero or Ruthless Shepard. The debrief is 3372.
    - ME2 imports three states; ME3 reads 5037.
- **SP121** (Agebinium): Hackett's offer, accept (3393) or refuse (3396), then the mine
  (3394), the trap (3395), the bomb (5807) and the fight (4320).
- **SP122** (Edolus):
    - Kahoku on the Citadel (4322, under `Heard_Quest` 4539), or a beacon message (4321).
    - The marines' beacon (2774), then the report to Kahoku (3374, 5047).
    - ME3 reads 5047.
- **SP123** (Binthu, 4846):
    - Kahoku's call (3188, after SP122).
    - Three bases. Kahoku's body is in the last one visited; finding it runs 3193 and
      SP124's `Plot_Active` (5909, 7201).
    - The base substates are inconsistent (3191 has no parent), so `Quest_Complete` (4848)
      is the reliable record. ME3 reads 4848.
- **SP124** (Nepheron, 7201):
    - The files (2886).
    - The Shadow Broker's call: destroy them (2887, ParagonMedium) or hand them over
      (2888, RenegadeMedium).
    - `Found_Base` (2885) is dead, though ME3 reads it.
- **SP125** (Chohe):
    - The offer needs 275 Paragon points (cond 1110, int.47).
    - Researchers killed decide Total_Win (4808, ParagonMajor at the debrief), Win (4807,
      ParagonMedium) or Failure (4806, RenegadeMedium).
    - ME2 imports `Outcome`, `Total_Win` and `Win`.
- **SP126** (Nonuel):
    - The offer needs 275 Renegade points (cond 1111).
    - A treaty (3399, ParagonMedium at the debrief), or Darius dies (3398, RenegadeMajor).
    - ME2 imports three states.
- **ME2's Cerberus_Plots:**
    - `Heard_of_Cerberus` maps to SP122's 5885.
    - `Fought_Cerberus` has no ME1 state of its name. The nearest by meaning is ME3's own
      `Dealt_with_Cerberus` (me3.cond.2229): 4605, 5037, 4917, 5047, 4848 or 4607.
- **ME3** reads 4682, 4917, 4605, 5037, 5047, 4848, 4607 and int.54, all in ambient lines.

## Decisions

- **Step 1 fixes coverage.** `isTestArea` tests only the first path segment, plus any
  segment starting with `DELETED`. SP122 becomes a counted ME1 plot, which makes 84; a
  test pins it. Across the three games the quest and coverage sets change only by SP122.
- **Step 2 fixes AND parents.** In `src/storylet/compile/effects.ts`, a substate clears
  its siblings only under `parentOr`. An AND parent whose children cleared each other
  could never be true, and Amaranthine's galaxy-map row reads SP109's AND parent (5881).
  LE1 has 26 AND parents and LE2 33. RP101's wiretap nodes (3309 to 3311, under 4984) are
  one, so all three get bound and its note is corrected. Effects set an AND parent
  explicitly when its children are all set.
- **Gates:**
    - Every galaxy-map storylet needs Spectre status and closes at the grounding
      (`!me1.citadel.grounded`).
    - Citadel-located storylets (Garoth, Helena, Nassana, Kahoku) close at the escape
      (`!me1.citadel.escape_over`) and use the `me1.citadel_side` area, as in 8h. An offer
      whose follow-up needs the galaxy map also closes at the grounding.
    - The galaxy map's own gates are bound or lifted (conds 1237, 1717, 1669, 1014, 1044,
      1566).
    - Message conditionals that read the galaxy view aren't lifted. The model uses their
      other terms, with a note.
- **Landings:**
    - A documented `story.me1.uncharted_landings` counts the UNC worlds each storylet
      lands on: 1 for most, 4 for SP114, 2 for SP109's crime lords. Bring Down the Sky
      (UNC52) and Wrex's armor (UNC61 Tuntau) add 1 each. Freighters count 0. Tali's geth
      data is on SP115's world, found on the same visit, so it adds nothing.
    - Garrus's gates count a time pass for each finished main world and for every third
      landing: `3 × worlds done + landings ≥ 3 × passes`, with 2 passes for
      `me1.garrus.talks` and 3 for `me1.garrus.last_talk`.
    - Tali's time flag (7143) gates only her talks 2 to 4, which aren't modeled, so no
      Tali storylet reads it.
    - In the game a pass is a flag, so passes don't stack between talks. The model's do;
      noted.
    - Garrus's conclusion stays merged with his fourth talk.
- **Tali's geth data** needs SP115's Begin (4763), set in SP114's fourth base by
  `sp114_triggers_dlg` (3073). That gate goes in with SP114 (step 4); the note in
  `squad_quests.yaml` that says any of the four other worlds sets it is corrected.
- **Collections:**
    - One storylet each, which sets the counters to their thresholds.
    - Each gate counts the open sources plus those behind gates already passed, against
      the threshold. For example, Turian Emblems needs
      `9 + noveria + sp109_coordinates + 2 × crimelords + 2 × feros + debris + presrop ≥ 13`.
      League of One needs both its medallion sum and its ID-tag sum.
    - Minerals have no gate beyond Spectre status, noted as unverified.
    - Item-by-item collection isn't modeled. ME3's Asari check reads int.54.
- **Level 20** (SP103) is modeled as two main worlds done; the model has no XP.
- **275 morality points** (SP125, SP126): calibrated once the content is in, at the
  grounding, so the offer can be finished before the galaxy map locks. The cut is the 75th
  percentile of abstract paragon (or renegade) there, standing for a Shepard who leans one
  way; the measured value and share go in the notes. (Today's median at the grounding is
  9.) Cond 1669 also gates five Asari Writings and a medallion, so this feeds the
  collections.
- **AND parents:** with step 2, both children are bound (SP109's 4305 and 4304, which
  record the first and second kill in whichever order; SP118's 5447 and 5446), and effects
  set the parent. The inference goes in `debugging.md`.
- **SP123:** bind 3188, 3193 and 5909, set 4848 and `Bases_Complete` (int.114 = 3), and
  leave the three base substates unbound.
- **Morality:** as in 8h and 8i. Charm and intimidate on one choice keep a shared morality
  and drop a differing one. Minor and Medium count +1, Major +2, Huge +3. Debrief morality
  goes on the outcome choice.
- **ME2 import:** only the states ME2 reads.
    - SP108 `Player_Killed_Sister`; SP109 `Blake_Agreed` (5014) and `Blake_Persuaded`
      (5015); SP111 `chairman_died`, `Killed_Biotics` and `Biotics_surrendered`; SP103
      `Plot_Complete`; SP120 `Convinced_Soldier` and `Killed_Scientist`; SP125 `Outcome`;
      SP126 `Killed_Darius` and `Negotiated_Treaty`.
    - SP125's ME1 `Outcome` (6288) is an OR parent that Failure also sets; ME2's has only
      the two wins under it. The mapping copies ME1's parent, noted.
    - Cerberus: `Heard_of_Cerberus` = 5885, which only SP120 (4307) and SP107 (4534) set,
      though SP122 owns it. `Fought_Cerberus` = ME3's six-term condition, which includes
      learning Cerberus was culpable (4917) and the dead 4607; noted.
    - Not mapped, because ME2 never reads them: `Player_Met_Nassana`, SP125's `Total_Win`
      and `Win`, SP120's `Quest_Complete`, SP111's `Situation_Resolved`, SP126's
      `Quest_Completed`, and `Got_Elkoss_Combine`.
- **Files:**
    - `uncharted_worlds.yaml`: the collections, SP100 to SP104, SP114 to SP116, SP118 and
      sp119.
    - `uncharted_rachni_crime.yaml`: SP105 to SP111.
    - `uncharted_cerberus.yaml`: SP117 and SP120 to SP126.
- **Storylet shapes** (about 45 in all):
    - Assignments without decisions are one storylet.
    - A Citadel giver gets an offer storylet.
    - Decisions are choices.
    - Debriefs fold into the deciding storylet, unless they carry a later choice (SP124's
      Shadow Broker).

## Simplifications (to go in notes)

- Galaxy-view conditions; credits and XP rewards; collection items; the monkey's cosmetic
  choice.
- Time passes stacking.
- SP111's timer and the chairman's exact survival path, modeled as "surrender: he lives; a
  fight: either".
- SP119's thresholds, which depend on how the gate opened; SP121's bomb failure; SP125's
  researcher count, modeled as three choices.
- SP101's reconsidered refusal; SP108's message and meeting, merged into one offer, and
  Sharjila being playable before meeting Nassana (cond 1240).

## Steps

1. **Coverage:** fix `isTestArea`, add a test that pins SP122, and an entry in
   `debugging.md`.
2. **AND parents:** the `effects.ts` change, RP101's rebinding, `meplot lifted` on the
   existing AND-parent bindings, and `debugging.md`.
3. **The landings counter and Garrus's gates,** with BDtS's and Wrex's landings.
4. **`uncharted_worlds.yaml`,** with Tali's 4763 gate.
5. **`uncharted_rachni_crime.yaml`.**
6. **`uncharted_cerberus.yaml`.**
7. **Calibrate** SP125's and SP126's thresholds.
8. **The rest:**
    - The ME2 import mappings.
    - The README counts and the plan statuses.
    - The outcome comparison against `me1/s4/outcomes_me1.txt`, including ME2's Tali
      pilgrimage, which gating the data behind SP114 will lower.

Each step runs `meplot bind`, `validate`, `meplot lifted` and the tests.

## Risks

- **About 45 player storylets** dilute the sampler, which picks uniformly over (storylet,
  choice) pairs. Runs are 41 to 227 steps against a 2000-step cap, so the risk is shifted
  outcomes, not truncation. Deep chains (SP122 to SP124; SP125 and SP126) may draw "never
  fired" warnings, which are warnings, not errors.
- **Persuasion and morality** arrive earlier again, which moves Virmire's outcomes.
  Measure it.
- **The trilogy tests** (nothing from an earlier game after the next has begun; Citadel
  only while grounded) must hold for every new storylet.

## Review

A fresh-context agent reviewed the first draft. It confirmed the landing mechanics (4057,
2986, cond 1226), the shared cond 1669, the Rachni Rebirth gates, the ID-tag gate, the ME3
read list and that ME2 never reads `Got_Elkoss_Combine`. Its findings, and how each was
resolved:

1. **High: the collection gates were wrong.** Its source counts show other gates and
   different thresholds. Resolved: gates are sums of open and gated sources against each
   threshold; minerals are noted as unverified.
2. **High: the 275-point mapping was measured at the end of ME1, not when the offer must
   come.** At the grounding the median is 9, and 8j adds morality. Resolved: calibrated
   after the content, at the grounding, at the 75th percentile.
3. **Medium: the landings counter missed Bring Down the Sky and Wrex's armor, and could
   double-count Solcrum.** Resolved: both add a landing; the geth data adds none; each
   Garrus storylet's pass count is stated.
4. **Medium: AND parents have a simpler fix.** An AND parent over mutually clearing
   children could never be true. Resolved: `effects.ts` clears siblings only under
   `parentOr`; RP101 rebinds its wiretaps; 4305 and 4304 are kill order, not worlds.
5. **Medium: Tali's step-2 parts.** No Tali storylet reads time; the 4763 gate needs
   SP114's storylet first; the squad note on 4763 was wrong. Resolved: all three, and the
   pilgrimage is measured.
6. **Low: ME2 import inconsistencies.** Resolved: only states ME2 reads are mapped;
   SP125's parent and the Cerberus proxies are noted.
7. **Low: the isTestArea fix changes only SP122,** and there was no count assertion.
   Resolved: a test pins SP122.
8. **Low: the sampler won't truncate.** Resolved: the risk is reworded.
9. **Low: Citadel offers could fire while grounded with off-world follow-ups.** Resolved:
   those offers close at the grounding.
10. **Low: factual points** (cond 1014 excludes Virmire; Sharjila before Nassana;
    transition ids written as bare numbers). Resolved.

## Status

- 2026-11-23: planned and reviewed; research by three agents, spot-checked; ten review
  findings, all resolved.
- 2026-11-23: steps 1 and 2 done. SP122 is counted (55 of 84), and AND-parent substates
  keep their siblings.
- 2026-11-23: **steps 3 to 8 done.** 44 storylets in three files, and 14 ME2 import
  mappings. ME1 coverage reads 84 of 84.
    - **Changed along the way:**
        - SP108's message gate (cond 1014) also reads a journal hookup the model never
          sets, so it is written out without that term instead of lifted.
        - Garrus's talks count 3 passes per completed world plus 1 per landing. Passes
          stack between talks here; in the game a pass is a flag. Noted on the storylets.
        - `Fought_Cerberus` leaves out the dead 4607.
    - **Calibration:** SP125 and SP126 open at 13 abstract points.
        - That is the 75th percentile of paragon and of renegade at the grounding.
        - Measured with both offers off: 696 ME1 runs from 2000 seeds.
        - The medians there are 10 (paragon) and 11 (renegade).
        - The offers fire in 13% of ME1 runs.
    - **Outcomes,** 500 ME1 runs against the committed 8i content:
        - Tali's pilgrimage (ME2 import) drops from 34% to 20%, as expected from SP115's
          gate.
        - Garrus's talks rise from 24% to 26%, his last talk from 18% to 23%.
        - Kirrahe survives in 49% of runs (was 50%); the Feros colony in 79% (was 76%).
        - Over the trilogy (`outcomes --start me1`), refusals rise from 24.2% to 26.6%,
          and the quarians win in 63% of runs (was 69%).
    - **Landings:** median 18 per ME1 run.
