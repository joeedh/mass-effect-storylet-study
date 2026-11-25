# Step 9a: the first plot-change experiment (Rannoch's peace)

The first experiment of step 9 of `2026-11-10-in-game-storylets.md`. Step 9's loop is:

1. Change the content.
2. Compare simulated outcomes and reachability against the unchanged baseline.
3. List the affected scenes from the call sites.
4. Compile, then play.

Steps 3, 5, 6 and 7 compiled and played changes. Nothing yet does step 2 of the loop.

## Goal

- A `storylet experiment` command that runs a change set against the content and reports
  what it changes offline, run by run.
- One new rerouting, played in LE3 after the offline report predicts it. The change:
  quarian–geth peace becomes possible without the optional Geth Fighter Squadrons mission
  (`GthLeg`).
    - The game's check (`me3.cond.157`, `Check_Peace_Possible_in_Theory`) reads four
      things:
        - ME2's Legion alive (`me2.bool.198 == false`).
        - Tali in ME2's party (`me2.bool.40`).
        - Legion's ME2 loyalty mission done (`me2.bool.1499`).
        - `GthLeg` done in ME3 (`me3.int.10176 != 0`).
    - The change drops the fourth term. Legion and Tali still have to be there, so every
      scene the peace branch plays still has its speakers.
    - Its reach: one conversation line, entry 12 of `gth002_bigchoice_m_dlg` in
      `BioD_Gth002_400Resolution_LOC_INT.pcc`. Nothing else in that conversation
      reads 10176.
    - Rannoch can only be landed on after `GthLeg` or Admiral Koris's mission (`GthN7a`)
      (cond 56). So the runs the change affects are the ones that did `GthN7a` and skipped
      `GthLeg`.

## What the research found

The model has to match the game before the experiment's prediction means anything.

- **Rannoch's peace score is computed in the conversation, not over the missions.**
  `Peace_Chance_Score` (`me3.int.10212`) is written only by `me3.trans.217`
  (`Adjust_Peace_Chance`, `+= argument`). It is run only by entries 13 to 17 of
  `gth002_bigchoice_m_dlg`. Each of those entries is reached only through entry 12 (cond
  157). Each reply in the chain leads to the first passing entry after it, so every
  passing entry adds its argument:

    | Entry | Check                                                  | Adds |
    | ----- | ------------------------------------------------------ | ---- |
    | 13    | ME2 heretics destroyed (`me2.bool.757`, Blow_Them_Up)  | 2    |
    | 14    | Admiral Koris's mission done (cond 483, `GthN7a`)      | 1    |
    | 15    | Tali is an admiral (cond 216, lifted)                  | 2    |
    | 16    | Koris saved (`me3.bool.18184`, set by `me3.trans.578`) | 1    |
    | 17    | ME2's Tali–Legion conflict resolved (`me2.bool.1585`)  | 1    |
    - Entries 64 and 82 check cond 156 with argument 5. Their peace replies check
      `Charm_Level_4` (cond 121) or `Intimidate_Level_4` (cond 127). Both compare
      reputation against `me3.int.10643`, which the game sets natively.
    - **The model differs on almost every term.** It adds +1 at the dreadnought for
      rewritten heretics, +1 for Tali loyal, +1 for Koris and +1 for `GthLeg`. It gates on
      3, not 5. Today peace is possible in theory in 15.2% of ME2-started runs and reached
      in 5.8%; cond 156 at 5 holds in none.

- **The model lets Priority: Rannoch run without either optional mission.** The game
  doesn't (cond 56: `(10176 != 0 || 10174 != 0) && 10173 == 0`). In 500 ME2-started runs,
  111 play it with neither mission.
- **The reach report has false positives.** `compile`'s report for cond 157 and 216 lists
  `me3.citadel_dlc.normandy.offer_hand` and `let_fall` as gated by Rannoch.
    - Those choices bind `me3.trans.2562` and `2565`, the general paragon and renegade
      awards, which the game runs in 24 places, two of them in the big choice.
    - `gating.ts` already skips setters with more than 20 callers for one-hop gates, but
      not for direct ones.
    - Four bound ME2 transitions (`me2.trans.611`, `659`, `1324`, `1369`, 73 to 76 callers
      each) would give the same noise in ME2 change sets.
- **In the model, a recruited Legion nearly always gets his loyalty mission** (189 of 190
  runs). So dropping the loyalty term instead would show no simulated effect, and the
  `GthLeg` term is the one to change.

## Steps

1. **The reach report's general-purpose setters.**
    - In `src/storylet/compile/gating.ts`, apply `SETTER_CALLERS` to direct gates as it
      already applies to one-hop gates. Report the skipped nodes on the existing "not
      followed" line. The bindings stay.
    - A test: a node bound only through a setter with more than 20 callers isn't listed as
      gated.
    - Rerun `compile` on the draft change set and on the committed change sets; record any
      report that changes.
2. **Rannoch, as the game gates and scores it.**
    - Lift cond 56 into `me3.rannoch.reaper_base`'s `requires`.
    - Bind the score's sources:
        - `me2.bool.757` is bound already (`me2.legion.heretics_destroyed`).
        - Lift cond 483.
        - Bind `me3.bool.18184` on `admiral_koris`'s `save_koris`, with `me3.trans.578`.
        - Bind `me2.bool.1585` on the `resolved` choice of `me2.conflict.tali_legion`,
          with `me2.trans.1473`.
    - Split the big choice from the mission, because choices are evaluated before their
      storylet's effects (`docs/debugging.md`, "Rannoch peace could never be chosen"):
        - `reaper_base` (the mission) computes the score in an outcome gated on cond 157:
          `2·[757] + [483] + 2·[216] + [18184] + [1585]`.
        - A new auto storylet, `me3.rannoch.big_choice`, carries the three choices. Peace
          requires `peace_chance_at_least(5)`.
    - Remove the model's accruals in `dreadnought`, `admiral_koris` and `geth_consensus`.
    - `me3.trans.217` takes an argument, so it is named in notes, not bound.
    - Persuasion stays `me3.player.persuasive`. The peace choice's notes name conds 121
      and 127 and their native threshold.
    - Note on `geth_consensus` that the game's own gate (cond 57) has no Legion term.
    - `tests/trilogy.test.ts`'s golden career asserts peace; under the game's scoring it
      reaches exactly 5 (GthN7a 1, Tali admiral 2, Koris 1, Kept_The_Peace 1). It must
      still pass.
    - Measure peace before and after, over ME2-started and ME1-started runs.
    - Add `docs/debugging.md` entries for the score and the cond-56 gap.
3. **`storylet experiment changes/NAME.yaml`.**
    - Clone the content (`content.filtered(() => true)`) and replace each changed
      condition with `makeCondition`, so `takesArgument` is recomputed.
    - Refuse a change set's transition changes for now: the simulation would need each
      bound node's effects changed too.
    - **Paired runs.** Run _i_ gets its own `PyRandom(seed + i)` and a uniform policy, in
      both contents. A pair stays identical until the change first matters, so the
      difference is counted from discordant pairs, not from two independent samples.
      Coverage-guided sampling isn't used, because its weights adapt across runs and to
      the change.
    - For each expression (`--expr`, repeatable, defaulting to `outcomes`' list): both
      distributions, the number of discordant runs, and a 95% interval on the paired
      difference.
    - Storylets and choices: list those whose firing differs in more pairs than a
      Bonferroni-adjusted threshold over the nodes tested. Name the rest "fired in
      neither" or "never fired in N runs", not "unreachable".
    - `--within EXPR` restricts the tables to runs where an expression held in the
      baseline, so a small population can be read directly.
    - Print `compile`'s reach report for each changed condition.
    - Run `validate`'s checks on the changed content, excluding the "code differs from the
      database" check for the changed conditions, and report new errors.
    - Tests: an unchanged change set gives no discordant runs; a condition made always
      false stops its storylet firing.
    - Document it in `docs/compiling.md` and the README's quick start.
4. **The experiment.**
    - `changes/rannoch-peace-without-consensus.yaml`, with a comment giving the
      prediction.
    - Run `experiment` with 2000 runs from ME2 and from ME1, and with `--within` on the
      target population. Record the prediction in this plan.
    - Expected: peace possible in theory in more runs; peace reached where the score and
      persuasion also pass; Tali's fate and the geth war asset move with it. ME2's Legion
      dies on Rannoch whatever the outcome (cond 1633), so his fate doesn't move.
    - List every read of cond 485 (`GthLeg_Completed`) or 10176 in the Gth002 packages,
      not only the big choice: `gth002_legion_intro_m_dlg`, the radio lines,
      `turret_askhelp` and the `GAW_Assets` Kismet.
    - `compile` it, and build the `.cnd` as in step 5.
    - **The prediction** (`storylet experiment`, 2000 paired runs each):
        - **ME2 start:** 5 runs change, exactly the population where Legion was alive and
          loyal, Tali was in ME2's party, and Geth Fighter Squadrons wasn't played. In all
          5, peace becomes possible and a score is added up (3, 4, 5, 6 and 6). Peace is
          reached in 3. In those 3 the quarians survive, and Tali in 2. In the other 2 the
          score or persuasion falls short, and the outcome doesn't change. Overall: peace
          possible +0.2 points (20.6% to 20.9%), peace +0.1 (9.8% to 10.0%).
        - **ME1 start:** 5 runs change, and peace is reached in all 5 (9.2% to 9.4%).
        - Our own scenes follow the outcome: Tali's email and the Tali-after-peace
          conversation (step 7) fire only with the change, in the runs that reach peace.
        - The population is small because the model nearly always plays Geth Fighter
          Squadrons when its other terms hold. The change matters in the game for exactly
          the players who skip that mission.
    - **Other reads of Geth Fighter Squadrons in Priority: Rannoch** (cond 485,
      `GthLeg_Completed`): `gth002_legion_intro_m_dlg` entries 6 and 17, the radio lines
      `gth002_radioreact0_a_dlg` and `radioreact2_a_dlg` (entry 1 each),
      `gth002_turret_askhelp_a_dlg` entry 3, and the `GAW_Assets` Kismet in
      `BioD_Gth002_400Resolution`. None is in the peace branch. The lines before it change
      with the mission, as in vanilla.
    - **Built:** `build/mod/rannoch-peace-without-consensus/`, with
      `ConditionalsDLC_MOD_rannochpeacewithoutconsensus.cnd` (one entry). The compiled
      code reads bools 198, 40 and 1499 and no longer 10176.
5. **In-game run (LE3), by the user.**
    - **The save:** `Save_0026.pcsav` in the career folder `John_13_Infiltrator_031126_…`,
      on the Normandy with Priority: Rannoch open (bools 18853 and 17821 true, int 10173
      at 0). It is genuine, not patched. Its dump (`tse-plot`, 2026-11-24) has:
        - GthN7a done (int 10174 at 20) and GthLeg not played (10176 at 0), so cond 157 is
          false in vanilla;
        - ME2's Legion alive (bool 198 false) and loyal (1499 true), and Tali in ME2's
          party (40 true);
        - the score's sources: heretics destroyed (757, 2), GthN7a (1), Tali an admiral
          (40 and 2935, 2) and Koris saved (18184, 1); Kept_The_Peace (1585) false. The
          predicted score is 6;
        - reputation (10380 + 10159 + 10160) × (1 + float 10065) = 804 × 1.12 ≈ 900, above
          Level4 (10643, 840), so conds 121 and 127 pass.
    - **The same career confirms the score.** It later played GthLeg (`Save_0032`: 10176
      at 25) and then Rannoch (`Save_0041`). There the game wrote 10212 = 6, the sum step
      2 models; GthLeg isn't a source. Peace was reached by intimidation (17811 and 17789
      true).
    - **What can be observed.** PlotHarness doesn't log conditionals checked by
      conversations, or transitions they run (`docs/modding.md`), and several writes in
      one tick merge. So the checks are on writes and the wheel.
    - **Modded run** (the DLC mod installed, game restarted): `plot mark before rannoch`,
      fly to Rannoch, play the mission through the Reaper fight and the big choice,
      `plot mark after`.
        - `me3.int.10212` is written, ending at 6;
        - the peace options appear on the wheel;
        - choosing one writes 17810 or 17811 (charmed or intimidated) and 17789 (peace).
    - **Vanilla run** (the mod uninstalled, game restarted; reload `Save_0026`, same
      marks):
        - no write to `me3.int.10212`;
        - no peace option on the wheel;
        - the logged `GAW_Assets` Kismet checks cond 485 as false, which is vanilla.
    - The whole mission is replayed in each run, since a scene can't be left partway.
    - Record any line in the peace branch that refers to the Consensus visit Shepard
      didn't make.
6. **Close.** README (counts, the experiment command), `docs/compiling.md`, this plan's
   status, the parent plan's status. Done; see Status.

## Risks

- **The simulated effect on peace reached is small**: about 10 runs in 1000 meet the
  target population with a score of 5 or more, before persuasion. Paired runs and
  `--within` make it readable; the prediction is stated for the population, not just
  overall.
- **The score's sources may be set in ways the model doesn't track.** Where the model
  can't produce a source, it goes in notes.
- **Splitting the big choice moves seeded runs.** Expected; the baseline for the
  experiment is taken after step 2.

## Review

A fresh-context agent reviewed the first draft against the code, the LE3 exports and live
runs. Thirteen findings:

1. **The model plays Priority: Rannoch without either optional mission** (high). Cond 56
   forbids it, and 20 of the 25 runs the draft counted as affected had neither. Resolved:
   step 2 lifts cond 56; the goal states the real population.
2. **The score can't be computed in the storylet that offers the choice** (high), since
   choices are evaluated before effects. Resolved: step 2 splits the big choice into its
   own storylet.
3. **Same seeds with coverage-guided sampling don't give paired runs** (high), and
   per-node intervals over about 1000 nodes give false hits. Resolved: step 3 uses a
   per-run RNG, a uniform policy, discordant-pair counts and a Bonferroni threshold.
4. **The effect on peace reached is probably too small to detect as planned** (medium).
   Resolved: paired runs and `--within`; risks updated.
5. **Most of the draft's in-game checklist isn't observable in PlotHarness logs** (high).
   Resolved: step 5's checklist rewritten around observable writes, the wheel and the
   logged Kismet.
6. **The save setup was shaky** (medium): a cleared 10176 leaves other state, and Legion
   can't be patched in. Resolved: a genuine save, with the state step 5 lists.
7. **The persuasion check isn't the game's** (medium). Resolved: kept as
   `me3.player.persuasive`, with conds 121 and 127 named in notes. Lifting them needs a
   value for the native Level4 threshold, which isn't in the plot data.
8. **Unbinding the morality transitions fixes only part of the false positives** (medium);
   four ME2 transitions would cause the same. Resolved: step 1 applies the setter
   threshold to direct gates instead, and keeps the bindings.
9. **The golden career test asserts peace** (medium). Resolved: named in step 2; it
   reaches exactly 5 under the game's scoring.
10. **Legion's fate doesn't move** (low). Resolved: step 4's expectation corrected.
11. **`validate` on the changed content always reports the changed condition** (low).
    Resolved: step 3 excludes it.
12. **Other `GthLeg` reads are in the mission, outside the big choice** (low). Resolved:
    step 4 lists every read in the Gth002 packages.
13. **`geth_consensus`'s gate has a Legion term the game's doesn't** (low). Resolved:
    noted in step 2; left as is, since it doesn't touch the target population.

## Status

- 2026-11-24: planned and reviewed; thirteen findings, all resolved.
- 2026-11-24: steps 1 and 2 done.
    - **Step 1:** the reach report leaves out a bound node whose transitions are all
      general-purpose and names it. For the draft change set, the Citadel DLC's two nodes
      move from "gated" to "not followed". The committed change sets lose no gate they
      had.
    - **Step 2, changed along the way:** the split goes the other way round. The new
      storylet is the mission, `me3.rannoch.reaper` (with the `Gth002` trait, cond 56 and
      the score). The three choices stay in `me3.rannoch.reaper_base`, now automatic, so
      their ids, the tests and the docs that name them don't change. The golden career
      holds the mission back, because it closes Koris's mission.
    - **Step 2, measured** (1000 runs each):

        | Start | Peace possible | Peace       | Quarians dead | Tali dead     |
        | ----- | -------------- | ----------- | ------------- | ------------- |
        | ME2   | 14.9% → 19.8%  | 5.9% → 9.7% | 29.1% → 25.4% | 33.9% → 31.3% |
        | ME1   | 15.1% → 19.4%  | 6.4% → 8.9% | 29.5% → 22.9% | 35.0% → 30.4% |
- 2026-11-24: step 3 done: `storylet experiment` (`src/storylet/experiment.ts`).
    - **Changed along the way:** the paired runs don't sample uniformly by default.
      Uniform choices reached peace in none of 300 ME2-started runs, where `outcomes`
      reaches it in about 9%. A warm-up of coverage-guided runs on the unchanged content
      now counts each option, and both contents use those weights frozen; the base rates
      then match `outcomes`. `--uniform` remains.
    - `compile` and `experiment` share the reach printer.
- 2026-11-24: step 4 done. The change set is
  `changes/rannoch-peace-without-consensus.yaml`; the prediction and the in-game checklist
  are in steps 4 and 5. The `.cnd` is built. Step 5 waits on an in-game run by the user.
- 2026-11-24: **step 5's save chosen:** `Save_0026` (John career). Every term holds and
  the predicted score is 6. The career's later `Save_0041`, after GthLeg and Rannoch, has
  10212 = 6 written by the game, which confirms step 2's sum on a real save.
- 2026-11-24: **the mod is installed:** `DLC_MOD_rannochpeacewithoutconsensus`, mount
  priority 4630, TLK id 61250300, `LoadsInSingleplayer`. It's the starter kit with no
  add-ins, made with Mod Manager's generator (`docs/modding.md`), in its library as
  `rannochpeacewithoutconsensus`. The installed `.cnd` hashes as built (`abbdb071…`) and
  is in the DLC's TOC. No other DLC mod is installed.
- 2026-11-24: **step 5 done: the modded run matched the prediction.** From `Save_0026`,
  PlotHarness marks `before-rannoch` and `after` (launch 27 in
  `%LOCALAPPDATA%\PlotHarness\LE3\plot-log.jsonl`):
    - before: the live table matched the save (10174 at 20, 10176 at 0, 10212 at 0, bools
      198, 1499 and 40 as dumped);
    - `me3.int.10212` written 0 → 5 → 6, both in one tick, as the final conversation
      began. The final value is the predicted 6;
    - the peace options were on the wheel. The user took the paragon one: 17809
      (Using_Persuade) and 17810 (Charmed), then 17786 (Final_Decision) and 17789 (Peace),
      then the codex entry Battle_of_Rannoch_Peace (21728);
    - no line the user noticed referred to a Consensus visit Shepard didn't make.
    - The run stopped after the decision, before the return to the Normandy. The checklist
      needs nothing later.
- 2026-11-24: **the vanilla run was skipped.** Without the mod, cond 157 is false on this
  save (GthLeg at 0), and the database has 157 as the only gate on entry 12, where the
  score begins. `Save_0041` is the career's own real run with GthLeg done: there the score
  was written. A replay would show only what the data already says.
- 2026-11-24: **step 6 done.** `docs/compiling.md`'s experiments section points here as
  the first prediction checked in game. The mod is still installed; remove it in Mod
  Manager before playing Rannoch in a career that should stay vanilla.
- 2026-11-24: the mod was uninstalled (its DLC folder deleted) to build step 9b's. It is
  still in Mod Manager's library.
