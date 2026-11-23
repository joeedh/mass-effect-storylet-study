# Step 8h: ME1's Citadel side quests

The second ME1 step of step 8 of `2026-11-10-in-game-storylets.md`. It ports the 19
unbound Citadel quest plots: four named quests (two with a nested plot) and the thirteen
`Roleplaying_Plots`, RP103 to RP115. ME1 coverage reads 22 of 83 before it.

## Goal

- Storylets for every Citadel side quest's decisions and endings, bound to their plot
  states and the transitions that set them, gated by the game's own conditionals where one
  exists.
- A window for the two quests that only appear while the Normandy is grounded.
- ME2's import of the Citadel outcomes it reads, where the ME1 source is clear.

## What the game data shows

Three research agents walked the quests' conversations and Kismet (scratch `me1h/`); the
claims below that the plan depends on were spot-checked.

**Shared structure:**

- **Rewards:** the `⇒` entries in the outlines (for example
  `Asari_Companion.Plot_Complete`, 4766) are consequence-map rewards: XP, credits,
  medi-gel, salvage. They aren't modeled.
- **Closing:** transition 5829 (`Set_Citadel_Plots_Locked_True`) sets the side quests'
  lockoff flags. It runs from the Normandy airlock's Kismet (`STA30_08_PLC`, with copies
  in `ICE20_13_PLC` and `WAR20_08_PLC`) once `Timer_begins` (4392) is set, which only
  Anderson's escape conversation in Flux does (2588). So the quests stay open while the
  Normandy is grounded and close at the escape. The lockoffs and the `*_undone`
  conditionals that read them are journal-only (the quest map). RP103, RP104, RP114 and
  RP115 aren't in 5829's list. Only RP112 (1397) and RP115 (1398) close at grounding,
  through their own gates.
- **Skill checks:** charm and intimidate thresholds (3 to 9) are written into the
  conversations. ME1 content abstracts them as `me1.player.persuasive`.
- **Morality:** choices run `ParagonMinor` (4029), `ParagonMedium` (4030), `RenegadeMinor`
  (4032) or `RenegadeMedium` (4033). No Citadel side quest uses Major or Huge.
- **Credits:** some choices need credits (RP106's permit, 150; RP111, 20; RP113, 500). The
  model doesn't track credits.
- **Gate inputs** already bound: Council meeting one (4398), Spectre (3916), Fist defeated
  (4414), quarian saved (3721), grounded (4388), escape over (4393), the four main worlds
  (2506-2509), childhood (int 1).

**Per quest** (choices are the game's; transitions in brackets):

- **The consort** (`Asari_Companion`, nested `Talk_to_Xeltan`):
    - Nelyna books the appointment (2208). Sha'ira asks Shepard to deal with General
      Septimus (2724, 2210): accept (2211) or refuse twice (2213 `Plot_failed`).
    - Septimus, in Chora's Den: talk him round, by charm, intimidation or plainly (2212
      `Septimus_Good`), optionally offering more help (2214 `Helping_Septimus`); or walk
      away (2213).
    - Xeltan (only after 2214): convince him (2215, ParagonMinor).
    - Back with Sha'ira: `Plot_Complete` (4278); her boon (2216 `Received_Boon`) only if
      Xeltan was convinced. ME2 reads the boon; ME3 reads `Plot_Complete`.
    - Dead: 5771.
- **Rita's sister** (`Help_my_sister`):
    - Rita, in Flux, asks for help (2064-2066). Jenna (2067), then Chellick in C-Sec
      (2068, 2069).
    - Chellick: persuade him to release Jenna (2070, 2074; charm ≥ 7 or intimidate ≥ 6),
      and then help him or not (2071, or 2206 `Plot_Done`); or help him without persuading
      (2071).
    - Jax, in the Markets: take the shipment (2072) or kill him (2073).
    - Payoff at Chellick: shipment gives 4847 and ParagonMedium, killing gives
      RenegadeMedium; Jenna is released (2074) if she wasn't already; 2206.
    - ME3 reads `Jenna_Released`. Dead: 5907, 5908, 5944.
- **Schells the gambler** (`Gamblatronomatic`): only after Rita's quest is accepted (Flux
  Kismet positions Schells only then).
    - Schells gives Shepard the cheating tool (2170, 2077-2079, 2186).
    - Resolve: record the wins (2171), get caught by Doran (2172) or hand the tool to
      Doran (2173); each with 2187 and 2083 `Quest_Completed`. No morality.
    - Dead: 2220, 2735.
- **The Keepers** (`Keeper_Secret`, nested `Scan_the_Keepers`):
    - Jahleed, at C-Sec, fears Chorban (2168, 2056-2058).
    - Or Chorban on the Presidium offers the scanning job directly (3646, 5530), but only
      while Jahleed's quest isn't accepted.
    - Presidium Chorban's offer is pre-Spectre only (his accept reply needs
      `Player_Is_Spectre` false); his presence is cond 1129/1130.
    - Jahleed also gives the scanning job (5529) after a bribe or persuasion, if
      `Plot_Terminated` is false. `Scan_the_Keepers.Accepted_Quest` (5317) is set only
      through its substates 6921 and 6922 (3647 is dead).
    - Chorban in the Markets (after Jahleed's quest): kill him (2059, RenegadeMedium),
      scare him off (2060), or take over the scanning (5530, 5945). If he already gave
      Shepard the scanning job: let him go (5945, 4931 `Plot_Terminated`, ParagonMedium).
      Then 4813 `Chorban_dealt_with`.
    - Back at Jahleed: friendly (5617) if Shepard took the scanning and Chorban lives;
      otherwise arrest (2063), take a bribe (2061) or persuade (2062).
    - Scanning sets one bool per keeper and int 39 in Kismet; 20 completes the quest.
    - Dead: 3647, 4812.
- **RP103, the reporter's interview** (Khalisah, `sta30_khalisah_dlg`):
    - Appears when one main world is done (cond 1086).
    - Refuse (3078), excuse himself (3079, ParagonMinor), punch her (3080, RenegadeMinor),
      or answer: each question can be charmed (3082) or intimidated (3094), which count in
      ints 23-25. Completing runs 3096; 3081 if Shepard names Saren.
    - Hackett calls afterwards (4937, cond 1389) and reacts to two charms (ParagonMedium)
      or two intimidations (RenegadeMedium).
    - ME2 reads `Punched_Her`, `Walked_Away` and `Shepard_Looked_Bad`; ME3 reads
      `Shepards_Punch_Out`.
- **RP104, Saracino** (grounded only, cond 1403): endorse Terra Firma (3158,
  RenegadeMinor) or decline (4341, ParagonMinor or plainly); both 3151. ME2 reads both
  outcomes.
- **RP105a, Emily's exposé:**
    - Emily asks for Fist's data (3270), either before Spectre status and before Fist, or
      after the data is found (cond 1353). The first branch is true from ME1's start.
    - Fist's terminal (4816) is usable once Fist is defeated (cond 1356); it doesn't read
      whether Emily asked, and stays usable after the quarian ambush.
    - Give it (3273), haggle for more (5774 then 3273; by intimidation, RenegadeMinor) or
      keep it (3274). Handing it over without having been asked runs 3270 first.
    - 4827 (received but not found by the ambush) is journal-only.
- **RP105b, the bugs:** Emily again, after giving the data and a main world (cond 1400).
  Accept (3293) or decline (3298). Then plant the bugs (3301, 3302), convince her to drop
  it (3296, ParagonMedium), trick her (3297, RenegadeMedium) or give up (3298).
- **RP106, the Presidium prophet:** the hanar and the turian (after Council meeting one).
  Convince the hanar (3059) or pay the permit (3060), or convince the turian (3061). The
  epilogue substate follows (5352, 5354, 5353). Dead: 3062.
- **RP107, Keeler** (grounded only, cond 1381): Keeler asks for a drug (4929, 3098). Give
  the right one (3102), the wrong one (3103, RenegadeMedium), or talk him into treatment
  (3104, 3112). The drugs come from Dr Michel's store; the export doesn't show how buying
  them sets the `Have_Drug_*` flags. Dead: 3099, 4332, 4932, 4933.
- **RP109, the rogue AI:** three signals (3134, 3133, 3132) lead to the machine (3131).
  Shoot it or override it before a timer; both 4333 `Plot_Done`. The colour bands are only
  reward tiers.
- **RP110, Samesh Bhatia** (after the quarian is saved, cond 1371): Samesh asks (3136).
  Bosker (3137) gives up the body if persuaded (3139); Samesh is told (4334). Or Shepard
  convinces Samesh to let it go (3152, 3140) or gives up (3141). ME2 reads `Got_Body` and
  `Convinced_Husband`.
- **RP111, Zabaleta** (spacer, cond 1346): meet him (3247), call Shepard's mother from the
  Normandy (3248), then buy him a sandwich (3251, ParagonMedium), talk him into rehab
  (3252), buy him a drink (3249) or blow him off (3250).
- **RP112, Talitha** (colonist, cond 1397): notified (3164), Girard (3173). With Talitha:
  talk her down (3174, ParagonMedium), sedate her (3175, RenegadeMedium), or push too hard
  and she kills herself (3177, then Girard's suicide, 3180). Walking away (3179) lets
  Shepard kill her through Girard (3178, RenegadeMedium). A saved Talitha reported to
  Girard saves him (3181). Leaving the Citadel unresolved lapses the quest (5981) or costs
  Girard (3180).
- **RP113, Finch** (earthborn, cond 1387): Finch (3165); the turian guard (5014): free the
  prisoner by persuasion (3166, RenegadeMedium), rat Finch out (4943, ParagonMinor) or
  refuse (4944). Then Finch: convince him (3167), kill him (3169, RenegadeMedium) or pay
  him (3168).
- **RP114, Sarah and Michael** (cond 1385): side with Sarah (3194) or Michael (3195) by
  persuasion, or walk away (3196). ME3 reads `Completed_Plot`.
- **RP115, the admiral** (cond 1398): deny the inspection (3153, RenegadeMinor) or allow
  it (3156, 3154); four successful persuasions in a row convince him (5484, the
  `Convinced_Admiral` bool 6875). Int 27 counts them.

## Decisions

- **One file**, `content/me1/citadel_side_quests.yaml`, area `me1.citadel_side`. About 38
  storylets, ids `me1.citadel.<quest>.<beat>`.
- **Granularity:** one storylet per beat where the game's state or gate changes between
  beats (an offer, a step elsewhere, a resolution); one storylet when a quest is offered
  and resolved in one place. Choices are the endings. Talk-only flags (rudeness, chatter,
  barks, question counters) aren't modeled.
- **Gates:** each start lifts the game's own conditional where there is one (1086, 1127,
  1346, 1353, 1356, 1371, 1381, 1385, 1387, 1390, 1397, 1398, 1400, 1403); otherwise
  Council meeting one. Every quest closes at the escape (`!me1.citadel.escape_over`),
  where 5829 locks them off; RP112 and RP115 also close at grounding through their lifted
  gates.
- **The grounded window:** `me1.citadel.escape` becomes a player storylet, so the side
  quests, and RP104 and RP107, which only appear while grounded, can be played before it.
  In the game Shepard chooses when to go to Anderson. Player storylets that would wrongly
  open in that window get a closing gate: Bring Down the Sky's engineers and finale
  (`!grounded`, since the galaxy map is locked), Conrad (`!escape_over`). RP107 adds
  `!escape_over` to its lifted gate.
- **Skill checks:** `me1.player.persuasive`. When charm and intimidation run the same
  morality transition, the choice keeps it; when they differ, the choice gets none. A
  choice with a single morality transition gets +1 (Minor or Medium). Morality transitions
  are named in notes, not in `transitions:`, as in Bring Down the Sky; every other
  transition is bound.
- **Parents:** the game sets a substate's parent through `parentOr`, and lifted gates read
  the parents, so every effect that sets a substate also sets its parent (for example
  RP106's `Plot_Finished`, 4752, though 3062 is dead).
- **Credits and items** aren't modeled; credit-gated choices are ungated, with a note.
- **Simplifications, each in notes:**
    - RP105a: three storylets: Emily's offer (lifted 1353, Council meeting one, before
      Fist), Fist's terminal (lifted 1356), and the hand-in.
    - RP107: the drug purchase isn't a storylet; the resolution offers the three endings.
    - RP109: the signals and the machine are one storylet; shoot or override.
    - RP112: Talitha's step and tension counters are folded into the endings; leaving the
      Citadel (5981, the departure suicide) isn't modeled.
    - The Keepers: scanning is one storylet (lifted 1127) that sets int 39 to 20. The
      Presidium offer is pre-Spectre. Jahleed's resolution includes taking the scanning
      job.
    - Schells: the game's gate (802) reads Flux Kismet flags; the model uses Rita's quest
      being accepted, which is what positions Schells.
    - RP115: the four persuasions are one choice.
- **ME2 import**, in `content/me2/import.yaml`, set by `me2.import.me1_save`. Same-named
  sources: `Asari_Companion` (`Plot_Complete`, `Received_Boon`), RP104 (`Endorsement`,
  `No_Support`), RP105a (`Quest_Completed`, `Gave_Info`), RP110 (`Quest_Complete`,
  `Got_Body`, `Convinced_Husband`), RP111 (`Spoke_to_Mom`), RP112 (`Resolved`,
  `Talked_Her_Down`, `Bait_and_Switch`), RP113 (`Met_Finch`, `Plot_Complete`,
  `Killed_Finch`), the Keepers (`Chorban_dealt_with`, `Killed`, `Scared_Off`, and
  `NumKeepersScanned`). ME2's `Scan_the_Keepers.Accepted_Quest` comes from ME1 5317 and
  its `Chorbin_Gave_Quest` from 6922. `Biased_Reporter.Punched_Her` from RP103's
  `Shepards_Punch_Out`. `Walked_Away`, `Shepard_Looked_Good` and `Shepard_Looked_Bad` have
  no clear source and stay unmapped, with a note.

## Steps

1. **Escape window.** `me1.citadel.escape` to `trigger: player`; closing gates on Bring
   Down the Sky and Conrad; a test that no ME1 storylet fires after ME1 ends.
2. **Content.** The file, bound with `meplot bind`; the `chora_den` outcome; the ME2
   imports.
3. **Checks.** validate (0 errors, every storylet fires), `meplot lifted` (no
   `different`), coverage (ME1 41 of 83), tests, and ME1 outcomes over 500 runs against
   the step 8g baseline (`me1/s2/outcomes_me1.txt`), including the Wrex standoff and Saren
   on Virmire.
4. **Records.** README, `docs/debugging.md` if anything surprising turns up, this plan's
   status, the parent plan.

## Risks

- **Run length.** About 38 more player storylets lengthen ME1 for the uniform random
  player, and runs could change ME2 and ME3 distributions through morality and timing. ME1
  persuasion already ends at 100%, so the checked effect is small; measure it.
- **Earlier persuasion.** About 38 storylets with morality make `me1.player.persuasive`
  arrive before Virmire more often, which changes the Wrex standoff and Saren there. That
  follows the game; measure it.
- **Lifted gates read unbound state.** Any raw ref a lifted gate reads must be bound, or
  it reads false (`Emily_Available` reads Spectre, Fist and `Received_Quest`), and parents
  must be set (see Decisions).

## Review

A fresh-context agent reviewed the first draft. Its findings, and how each was resolved:

1. **High: 5829 runs at the escape, not at grounding.** It needs `Timer_begins`, set only
   by Anderson's escape conversation (checked). Resolved: quests close at `!escape_over`.
2. **High: a player-triggered escape opens Bring Down the Sky while grounded**, and
   RP107's gate has no escape term. Resolved: closing gates on BDtS and Conrad (found by
   an audit of ME1's player storylets), `!escape_over` on RP107, and a test that nothing
   from ME1 fires after ME1 ends.
3. **High: the `chora_den` change rested on a wrong premise.** Fist's terminal checks only
   1356 (checked), and the data can be handed over unasked. Resolved: a terminal storylet
   and a split Emily; `chora_den` unchanged.
4. **Medium: the Keepers miss Jahleed's scanning route and the Presidium offer's Spectre
   gate.** Resolved: both added; 1127 lifted.
5. **Medium: ME2's Keepers imports pointed at the wrong ME1 states.** Resolved: 5317
   and 6922. The other same-name mappings and `Punched_Her` were verified; ME3's four
   reads confirmed.
6. **Medium: the morality rule contradicted the game** (RP113's release, Finch, Jahleed,
   RP105a and RP105b). Resolved: same morality on both skill paths is kept; Wrex and Saren
   are measured.
7. **Low: parents set through `parentOr` must be bound and set.** Resolved in Decisions.
8. **Low: the golden career starts in ME2**, so that risk was moot. Removed.
9. **Low: Schells' gate** is approximated by Rita's acceptance. Noted.
10. **Low: the `transitions:` sentence** now says only morality transitions go in notes.

## Status

- 2026-11-23: planned and reviewed; research by three agents, spot-checked; ten review
  findings, all resolved.
- 2026-11-23: **done.**
    - **Escape window:** `me1.citadel.escape` is a player storylet. Bring Down the Sky's
      engineers and finale close at grounding and Conrad at the escape; before that, BDtS
      fired while grounded in 9 of 149 runs. Two new tests in `tests/trilogy.test.ts`:
      only Citadel storylets while grounded, and nothing from an earlier game once the
      next has begun.
    - **Content:** `content/me1/citadel_side_quests.yaml`, 40 storylets. The ME2 import
      carries 23 Citadel outcomes.
    - **Changed on the way:** RP103's counter transitions (3082, 3094) add one per
      question, so they are named in notes; RP106 sets only the hanar's substate, because
      the two talk flags are exclusive siblings. `meplot lifted` flagged both.
    - **Checks:** validate reports 0 errors and all 245 storylets fire. `meplot lifted`:
      155 same, 2 mod, no differences. Coverage reads ME1 at 41 of 83. 310 tests pass; all
      20 seeded runs reach the Catalyst. Over 500 ME1 runs, outcomes move within a few
      points: Wrex survives Virmire in 12.6% (10.2% before) and Saren is convinced in
      50.2% (47.6%).
