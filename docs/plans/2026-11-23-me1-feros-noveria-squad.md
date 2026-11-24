# Step 8i: Feros, Noveria and the squad's personal quests

The third ME1 step of step 8 of `2026-11-10-in-game-storylets.md`. It ports the 14 unbound
quest plots on Feros and Noveria and Garrus's and Tali's personal quests. ME1 coverage
reads 41 of 83 before it.

## Goal

- Storylets for each quest's decisions and endings, bound to their plot states and the
  transitions that set them.
- Room in the Feros and Noveria chains for the side quests. Today each mission resolves in
  a chain of automatic storylets, so there's nowhere for a side quest to go.
- A correct Feros colony fate. It is what the Feros side quests change, and ME2 reads it
  in 26 places.
- ME2's import of the outcomes it reads.

## What the game data shows

Three research agents walked the conversations and Kismet (scratch `me1i/`). The claims
the plan depends on were spot-checked: int.40's meaning, the colony-saved rule and Jeong's
conversation.

### Feros

- **int.40 counts survivors, not kills.** `Colonist_Kill_Counter.Update_Count` (WAR00)
  starts at 16 and subtracts one for each colonist killed and not gassed. The content
  binds it as `me1.feros.colonists_killed` and sets 0 (spared) or 13 (killed), which is
  backwards. ME2's import derives `Colony_Survived` from `colonists_killed == 0`, which
  only works because both ends are wrong together.
- **The colony's fate** (`Was_colony_Saved?`, WAR20_03a, on returning after the Thorian):
    - GOOD_PLUS on the Company Man (2491) saves the colony outright.
    - Otherwise the colony is lost (444, `Too_Many_Killed` 2514, and transitions 5949,
      5950 and 5951, which set the three givers' "colony dead" flags) if survivors <
      int.76, or if survivors ≤ int.75 and Shiala was killed (3798).
    - int.76 = 8 − F and int.75 = 12 − F, set once when the colonist counter is enabled
      (`Fudge_Factor_for_side_quests`, from `RE_EnableColonistKilledUI`). F counts the
      side quests finished by then: water (2782), meat (2790), cells (5522) and the
      command post reported to Fai Dan (5519).
- **Julianna's debrief** sets `Colony_Outcome` in order: lost → Give_Fail (5020);
  GOOD_PLUS → Give_Good_Plus (4740); RENEGADE → Renegade (4742); otherwise Give_Good
  (4741, with ParagonMedium).
- **The Company Man** is Hea Jeong in the refugee camp (`war40_heajeong_dlg`, after
  ExoGeni's HQ, WAR50). His choices:
    - GOOD (415), with no skill check.
    - GOOD_PLUS by charm (2576 Charmed, charm ≥ 12, ParagonMajor) or by intimidation (2575
      Intimidated, intimidate ≥ 10, RenegadeMajor).
    - RENEGADE (418, intimidate ≥ 6, RenegadeMajor).
    - EVIL (417) is dead.
    - After GOOD_PLUS or RENEGADE a follow-up reply can add ParagonMinor or RenegadeMinor.
- **The thrall fight's morality** is proportional (`ColonistKilledReward`, WAR30_00):
  paragon points of 2 × survivors and renegade points of 2 × (16 − survivors).
- **The colonist givers** (May O'Connell, Macha Doyle, Davin) offer their quests at Zhu's
  Hope once the tower is clear (4357) and before the colonists turn (2499). After the
  Thorian they offer them again when `Combined_Good` (cond 245: colony not lost and Jeong
  GOOD or GOOD_PLUS) holds. Under `Combined_Bad` (Jeong RENEGADE, or the colony lost) they
  only bark. A quest finished after the Thorian doesn't count toward F.
    - **Batteries Not Included:** the cells' pickup (3884) and delivery (3885, 3883, with
      ParagonMedium). There are no choices.
    - **Dry Lands:** three valves (3931 to 3934, then 4760 Water_Restored), then the
      report (687, 684, with ParagonMedium). There are no choices; 689 has no consequence.
    - **Meat:** the alpha varren (688, 2240, 691, with ParagonMedium), then an optional
      demand for payment (RenegadeMinor). 4260 runs on either path and nothing reads it.
- **Dead Man's Gun:** Gavin Hossle in the refugee camp (841), the X-mod at an ExoGeni
  console (449), and delivery (849, 842), before or after the Thorian, whatever the
  colony's fate. There's no morality and no closing.
- **Shiala:** killing her runs 1969 (3798), after a reply with RenegadeMedium. Sparing her
  runs no morality transition. 4133 (`asari_decided`, 2330) is set either way. The
  content's `thorian` gives +2 paragon for sparing and +2 renegade for killing, which is
  wrong.
- **ME3 reads Feros through the +10000 alias:** `Delivery_Made` (2883) in a Citadel
  conversation; Give_Good_Plus and Give_Good (6252, 6253) and Shiala killed (3798) in two
  Normandy messages (me3.cond.1912, 1913). ME3's `Set_DefaultME1States` (2583) sets 3798
  and 2514 for a game without an import. None of these is in ME3's content yet.
- **Leaving Feros mid-mission:** the plot data has no lock either way.

### Noveria

- **Port Hanshan** can be left at any time. **Peak 15** can only be left by the tram,
  after the queen (`ReturnToNormandy`, which runs 432 and `Closed` 5802/7104). `Closed`
  locks the Port Hanshan garage, so Peak 15 can't be revisited.
- **Special Delivery** (Opold, Port Hanshan; no gate). Every ending is live:
    - Give the package to Opold (654, 655, 656, 659, 1083).
    - Give it to Inamorda (672, 660, 1083, with RenegadeMinor).
    - Give it to Anoleis (816, 661, 1083). Anoleis is gone if the evidence went to Gianna
      or Lorik (cond 339, Anoleis's conversation).
    - Refuse Opold and keep the package (657, 5656), or betray Inamorda (658). Both lead
      to the docks ambush and `Inamorda_Killed` (4412).
- **RP101, Rich Man's House** (Mallene, Port Hanshan; no gate):
    - Accept (3303, 3304, 3305) or deny (3317, ParagonMedium).
    - Vargas's three wiretap nodes (3309, 3310, 3311) need charm or intimidation (8, 11
      and 13) to avoid suspicion.
    - Endings:
        - Job done (3315, RenegadeMinor).
        - Cover blown (3312, 3324).
        - Turned and told Mallene (3313, 3314, 3428, with a Minor reply of either
          morality).
        - Duped her (3313, 3316, RenegadeMedium).
        - Abandoned (3323, ParagonMinor).
- **The Peak 15 sub-plots** (Reactor_Repair, Restore_Network, Decon_Block) sit under
  `Peak_15_Restoration`, which `me1.noveria.benezia` already cites.
    - The reactor's coolant line (5167, 1130) and the landlines (919, 1319, 1202) have no
      choices.
    - The decon block (2092) is a choice: unlock the door (5171, 948) or fire the plasma
      purge (5172, 926).
- **Science_Station** (Rift Station) is on the main path.
    - Arrival: 547, Juleth's defense (2321), and the lead to the Hot Labs (548).
    - The sealed labs (551, 5868) are entered one of three ways:
        - with Talin's card, earned by curing the infection;
        - with the card, by persuading Talin (charm ≥ 5 or intimidate ≥ 4, after learning
          about the labs from the door, 594, or from Han Olar, 2107);
        - by breaking in (5182), which turns the station hostile (2570).
- **Infection** (Talin): 595, 596, 2131, 597, 598, then 599 and the card (549), with
  ParagonMajor. A hostile station closes it.
- **Hot_Labs** is on the main path: Tartakovsky, the VI, and a choice to fire the neutron
  purge (662) or leave it. It can come before or after Benezia, who is with the queen in
  ICE60_12, behind the sealed labs.
- **The station turns hostile** (5177, `Matriarch_Triggered`) after the purge fires, or
  after the queen's decision if it wasn't fired (ICE60_12 `Level_Events`), unless breaking
  in already did it (5182, `PC_Triggered`). Firing the purge only changes when.
- **Han Olar's** first ordinary talk (2041, `Talked_Once` 3860) feeds ME2's
  `Han_Olar.Talked_Once`, which a Normandy message reads.

### Garrus and Tali

- **Garrus** (`cha00_turian_garrus_dlg`):
    - He has five conversation stages (int.18 = 0 to 4). Each after the first needs
      `Time_Has_Passed` (5356) and clears it; the four world-done transitions and every
      uncharted world's rover cutscene (2986) set it.
    - Talks 2, 3 and 4 each move his influence by 1. The fifth stage is the conclusion,
      which sets only a codex entry.
    - The third talk gives Dr. Saleon's transponder (3703, 4637), if Saleon isn't dead.
    - Saleon's ship (FRE34) appears on the galaxy map once 4637 is set. There, Shepard can
      let Garrus shoot him (3692), kill him (3693) or try to arrest him (3694). Without
      Garrus in the squad, 3704 runs.
    - Each talk and the Saleon ending add to Garrus's own paragon (int.37) or renegade
      (int.38) influence. This isn't Shepard's morality: no ME1 morality transition runs
      in any of it.
    - His conclusion branches on int.38 ≥ 4 (cond 1083) first, then int.37 ≥ 4 (cond
      1082).
    - ME2 reads `Pushed_to_Spectres` and `Pushed_back_to_CSec` in two Garrus
      conversations. By meaning, these are the renegade and paragon outcomes.
- **Tali** (`cha00_quarian_tali_dlg`):
    - The geth data is on an uncharted world (UNC55, `Tali_Subplot`), found without any
      gate on Tali or her quest (2850, 4597).
    - UNC55's system unlocks with SP115's `Begin_Plot` (4763), set by a squad comment on
      any of the four other worlds of its cluster (step 8j's ground).
    - Holding the data, Tali's conversation offers two choices: give it (2851, 2849, 4596)
      or keep it (2851, 2854, 4600; she stops talking to Shepard). There's no morality.
    - ME2 reads `Tali_pilgrimmage_completed` (1531) in her Freedom's Progress
      introduction. By meaning, it is 4596.
- ME3 reads none of the squad states.

## Decisions

- **Feros becomes four beats, plus the side quests:**
    - **`zhus_hope`** (player, unchanged) clears the tower (adds 2556). It opens the side
      quests before the reveal.
    - **New `me1.feros.exogeni`** (player): the skyway, ExoGeni's HQ and Jeong.
        - The choices are Jeong's: GOOD (415); charm (2576 Charmed and its parent 2491, +2
          paragon); intimidate (2575 Intimidated and 2491, +2 renegade); and RENEGADE
          (418, +2 renegade). The last three need `persuasive`. The follow-up Minor reply
          goes in notes.
        - Its outcome finds the X-mod (449) when Gavin has told Shepard about it.
        - Shepard chooses when to go, so the side quests fit before it.
        - The review suggested an alternative: auto side-quest beats with do-or-skip
          choices ahead of an auto `exogeni`, which keeps Feros in one piece. We keep the
          player version for three reasons:
            - Each quest stays one storylet across both windows; the reopenings after the
              Thorian need player storylets anyway.
            - The data doesn't lock Feros mid-mission.
            - It matches how 8h handled the grounded window.
        - Its costs, other worlds interleaving and persuasion banked earlier, are
          measured.
    - **`thrall_colonists`** (auto, after `exogeni`):
        - Sets 2499 (420) and F's two thresholds (int.75, int.76).
        - Offers three choices for int.40: gas them all (16, +2 paragon), some killed (10,
          +1 paragon and +1 renegade, following the proportional reward) or shoot through
          (0, +2 renegade).
        - The middle value is ours. It makes F and Shiala matter, as they do in the game.
    - **`thorian`** binds Shiala's fate (1969 and 3798 on a kill; 2330 either way). This
      replaces `story.me1.shiala_spared`. Its morality is corrected: killing her gives +1
      renegade and sparing her gives none.
    - **New `me1.feros.colony_fate`** (auto) applies the Kismet rule and Julianna's
      debrief, as outcomes.
- **Feros side quests:** one player storylet each, for the cells, the water and the meat.
  Each is open before the reveal, and again after the Thorian under `Combined_Good` (cond
  245, lifted) until the grounding.
    - The meat has two choices: thank Davin, or demand payment (+1 renegade).
    - Fai Dan's command post (2526, 2531, 3882) gets a small storylet before the reveal,
      because it counts toward F.
    - Dead Man's Gun: Gavin (before the reveal), and a delivery storylet (once 449 is set,
      until the grounding).
    - The givers' own deaths in the thrall fight aren't modeled; a lost colony closes all
      three.
- **Noveria:** Port Hanshan's two side quests are player storylets from `begin` until the
  grounding.
    - In the model they come after the queen, since Peak 15 plays out automatically. Their
      outcomes don't depend on that order.
    - Peak 15 stays a chain of auto storylets, because Shepard can't leave it before the
      queen. The chain gets three new beats before `benezia`:
        - **`me1.noveria.peak15_restoration`:** the reactor, the landlines, and the decon
          choice.
        - **`me1.noveria.han_olar`:** a choice to talk to Olar (2041, and learning about
          the labs, 2107) or not. It feeds an ME2 message.
        - **`me1.noveria.rift_station`:** arrival, then the sealed-labs choice. The
          choices are: cure the infection and get the card (+2 paragon); persuade Talin
          for the card (persuasive); or break in (5182, so the station turns hostile).
            - Infection folds into this choice, because curing it is one of the ways in.
        - **`me1.noveria.hot_labs`:** fire the neutron purge (662, with 5177) or leave it.
          The notes say the labs open onto Benezia, and the Hot Labs always come first in
          the model.
        - **`rachni_queen`** gains an outcome that runs 5177 when the station isn't
          hostile yet.
- **Garrus:** three player storylets, all closing at the grounding.
    - **`me1.garrus.talks`:** talks 1 to 3 and the lead (3703). It needs Garrus in the
      squad and two worlds done; the choices lean his influence by 2 one way, or 1 each
      way.
    - **`me1.garrus.saleon`:** the three endings, plus leaving Garrus behind.
    - **`me1.garrus.last_talk`:** talk 4 and the conclusion together, after three worlds
      done, with a lean of 1 either way. In the game the conclusion needs a fourth time
      pass, which worlds alone can't give before the grounding; the notes say so.
    - Time passing is modeled as worlds done. Uncharted landings also count in the game;
      step 8j can add them.
    - Influence uses the game's ints. ME2's two flags map from the lifted conds 1083 and
      1082, with the renegade branch first, as in the conclusion. They read the ints, so
      they don't depend on the conclusion having played.
- **Tali:** two player storylets.
    - **`me1.tali.geth_data`** finds the data. It needs Spectre status and closes at the
      grounding; step 8j adds UNC55's galaxy-map gate.
    - **`me1.tali.pilgrimage`:** give or keep. It needs Tali in the squad and closes at
      the grounding.
- **Closing gates:** every new player storylet closes at the grounding
  (`!me1.citadel.grounded`), including `exogeni`, Gavin's two, the command post and Port
  Hanshan's quests. Feros's first-window quests also close at the reveal.
- **Morality:** as in 8h, charm and intimidate on one choice keep a shared morality and
  drop a differing one. Minor and Medium count +1, Major +2, Huge +3. Morality transitions
  are named in notes.
- **ME2 import:**
    - `Colony_Survived` = !2514.
    - `Colony_Outcome`'s four substates map from ME1's.
    - `Shiala_Lived` = !3798.
    - `Han_Olar.Talked_Once` maps from 3860.
    - Garrus's two flags map from the lifted conds.
    - `Tali_pilgrimmage_completed` maps from 4596.
    - The exports have no import table, so the Garrus and colony mappings follow meaning;
      the bridge's notes say so.
    - ME3's reads of 6252, 6253 and 3798 are recorded; ME3's content doesn't use them yet.

## Simplifications (to go in notes)

- Feros: credits and rewards; the givers' deaths; Gavin's X-mod being findable without his
  quest; Meat's automatic completion under GOOD_PLUS after the Thorian; the gas grenades
  (Julianna, 4657, 1941).
- Noveria: Opold's `Stalling` (leaving with the job open); the credit adjustments; RP101's
  three graded thresholds, which become `persuasive`; Hot Labs before or after Benezia
  (always before); Tartakovsky's two paths; Han Olar's execution; `Both_Complete`;
  Infection failing after a purge (it can't arise once Infection folds into the labs
  choice).
- Feros: Julianna's debrief is assumed to play (it only checks that the Thorian is dead),
  so `Colony_Outcome` is always set.
- Squad: Garrus's influence per talk, folded into lean choices; time passing as worlds
  done; the conclusion merged with talk 4; Tali's other talks.

## Steps

1. **The Feros rework:**
    - Rename int.40's var to `me1.feros.colonists_alive`.
    - Add `exogeni` and `colony_fate`, and update `thrall_colonists` and `thorian`.
    - Fix the ME2 import's Feros lines.
    - Add a test for the colony rule: all gassed always survives; all shot survives only
      with GOOD_PLUS.
2. **The Feros side quests.**
3. **Noveria:** Port Hanshan's two quests and Peak 15's three beats.
4. **Garrus and Tali.**
5. **The rest:**
    - The ME2 import mappings and `debugging.md` (int.40).
    - The README counts.
    - The outcome comparison against `me1/s3/outcomes_me1.txt`.

Each step runs `meplot bind` for the vars, then `validate`, `meplot lifted` (no new
"different" verdicts) and the tests.

## Risks

- **ME2's colony outcome changes.** Before, the colony survived in about half of runs, the
  spared half. Now it depends on Jeong, F and Shiala. The rule is the game's; measure it.
- **The Feros window lets other worlds interleave.** That's allowed in the model, and may
  or may not be in the game. The trilogy tests should still pass.
- **More persuasion before Virmire.** About 20 new storylets with morality move
  `me1.player.persuasive` earlier, as in 8h. Measure it.
- **Garrus's window** (three worlds done, before the fourth) is narrow until uncharted
  landings count.

## Review

A fresh-context agent reviewed the first draft. It confirmed int.40, the colony rule, F,
the debrief order, Jeong's gates, conds 245 and 246, and the ME2 reads. Its findings, and
how each was resolved:

1. **High: Garrus has five stages, not four**, and the conclusion needs four time passes,
   which completed worlds can't give before the grounding. Talk 4's influence point was
   missing, so neither threshold could be reached without Saleon. Resolved: `talks` (1 to
   3), `last_talk` (talk 4 and the conclusion, ±1); the off-by-one is noted.
2. **High: `pilgrimage` had no closing gate.** Resolved: every new player storylet closes
   at the grounding, listed in Decisions.
3. **Medium: ME3 reads Colony_Outcome and Shiala through the alias.** Resolved: recorded;
   ME3's content doesn't read them yet.
4. **Medium: the station turns hostile after the queen anyway.** Resolved: `rachni_queen`
   runs 5177 when needed, and the purge isn't presented as the cause.
5. **Medium: Shiala's morality is wrong in the existing content.** Resolved: kill +1
   renegade, spare none.
6. **Medium: a simpler alternative to a player-chosen `exogeni`.** Kept the player
   version, with the reasons in Decisions.
7. **Low: the thrall fight's morality is proportional.** Resolved: the middle choice gives
   +1 each.
8. **Low: Jeong's follow-up reply and the GOOD_PLUS substates.** Resolved: the substates
   are named; the follow-up is in notes.
9. **Low: tying Han Olar's talk to the labs choice was arbitrary.** Resolved: its own
   choice storylet.
10. **Low: the Hot Labs' place in the chain.** Resolved: noted.
11. **Low: the ME2 mappings by meaning can't be verified.** Resolved: noted in the bridge.
12. **Low: corrections.** Resolved: the thresholds' timing is fixed; Julianna's debrief is
    listed as a simplification.

## Status

- 2026-11-23: planned and reviewed; research by three agents, spot-checked; twelve review
  findings, all resolved.
- 2026-11-23: done. 21 new storylets and five reworked ones across `hub_missions.yaml`,
  `feros_side_quests.yaml`, `noveria_side_quests.yaml` and `squad_quests.yaml`, with eight
  new ME2 import mappings and two corrected ones. ME1 coverage reads 55 of 83. Results:
    - `validate`: 0 errors; 266 of 266 storylets fire. `meplot lifted`: 158 same, 2 mod;
      561 bound transitions with no "different" verdicts. 311 tests pass, including a new
      one that checks the colony's fate against the game's rule.
    - Outcomes over 500 ME1 runs: the Feros colony survives in 75% (it was the spared half
      before); Jeong is talked down in 49%. Garrus's ME2 flags are set in 5% (Spectres)
      and 3% (C-Sec) of runs. Tali gets the data in 40% and is refused in 41%. The
      trilogy-wide outcomes moved within noise; Wrex survives Virmire in 10.4% (12.6%
      before).
    - Changes from the plan:
        - `zhus_hope` doesn't bind Tower_Clear's transition (2556). It runs from tower
          Kismet that doesn't read the node's gate, which broke the node report's
          lifted-gate test; the effect stays and the notes name it.
        - The Dry Lands valve counter (int.44, 3934) and Opold's package carrying
          (656, 1083) aren't bound, since one transition runs three times and the other
          pair cancels out.
        - Garrus's influence transitions (3696, 3697) take an argument, so they are named
          in notes rather than bound.
    - Persuading Talin is rare (7 of 105 runs reaching Noveria were persuasive by then),
      because Peak 15 plays straight after Port Hanshan; `validate` warned once that it
      went unchosen in 300 runs.
