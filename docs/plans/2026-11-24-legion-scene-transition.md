# Step 9b: a new scene whose choice runs our own transition

The second experiment of step 9 of `2026-11-10-in-game-storylets.md`, after
`2026-11-24-rannoch-peace-experiment.md` (9a). 9a changed a condition the game reads. This
one adds a scene, and the scene's choice writes through a transition we define, into a
variable the game reads later.

## Goal

- **A new conversation with Legion on the Normandy, before Rannoch.** Shepard asks whether
  the geth would accept a ceasefire if the quarians offered one. One reply asks Legion to
  prepare the geth for it; the other puts it off.
- **The "prepare" reply runs a new transition, `me3.trans.9000`**, from the mod's own
  transition map. It sets the reply's mod bool and adds 1 to Rannoch's peace score
  (`me3.int.10212`).
- **The game reads that score later**, in Rannoch's final conversation: entries 13 to 17
  add the score's sources with `me3.trans.217` (`+= argument`), and cond 156
  (`10212 >= 5`) gates the peace options at entries 64 and 82. So a career whose sources
  total 4 reaches the peace options only with the scene.
- **The tooling this needs, kept general:**
    - a conversation's choice whose effects aren't a single bool compiles to a new
      mod-owned transition, called from its reply node;
    - a host can splice our start in before a vanilla conversation's start, not only after
      a conditional check;
    - `storylet experiment` takes a change set with new scenes, and compares the content
      with the scenes' writes to game variables against the content without them.

## What the research found

- **The score is written in one place and never reset.** `me3.int.10212` is written only
  by `me3.trans.217`, which only `gth002_bigchoice_m_dlg` entries 13 to 17 run. No Kismet
  object refers to 10212 or 217, and no transition's substate touches an int. Cond 156 is
  its only reader (entries 64 and 82, argument 5). 9a's run logged 0 → 5 → 6 at the start
  of the final conversation. A value of 1 set before Rannoch should end at 7 on the same
  save.
- **Legion's room hosts it.** Legion is aboard only between the Geth Dreadnought (Gth001)
  and Rannoch (Gth002). The level that wins is
  `DLC/DLC_METR_Patch01/CookedPCConsole/BioD_Nor_204Gth.pcc` (and its `_LOC_INT`),
  sequence `Legion` (object indices from `kismet.json`):
    - `SFXSeqEvt_LevelIsLive` → streaming → cond 219 (`10173 == 0 && 10172 != 0`) →
      `SetActive` on Legion (`global_legion`, `SFXStuntActor_68`).
    - `SeqEvent_Used` (236) → `PMCheckState` 22098 (26),
      `Finished_legion_investigate_on_action_mode`.
        - True → cond 1265 (not in full decision mode). True starts the ambient
          `norgth_legion_d` (456); false goes to `re_Stop_Looping_Ambients` (70).
        - False → straight to 70.
    - From 70: `Get_Entry_Node_0` (250) → `SFXSeqAct_StartConversation` (461) with
      `norgth_legion_d` → `SetInt` 10209 (154) → `Teleport` (168) and
      `re_Start_Looping_Ambients` (69).
    - 22098 is set by transition 3997, which `norgth_legion_d` runs at entries 63 and 66.
      Once Shepard has had that talk, a use with 1265 true plays only the ambient line.
    - No other start of a Legion conversation is in the used Normandy packages, except the
      post-Rannoch wrap-up in `204bXen`.
- **Conversation nodes call transitions natively.** Each entry and reply has
  `nStateTransition` and `nStateTransitionParam`; the builder writes -1 today
  (`ConversationBuilder.cs`). Vanilla replies use them (1734 calls in used files), and a
  parameterless call passes -1.
- **A mod's transition map runs new ids** (2026-11-18, `docs/modding.md`): transition
  90000 in `DLC_MOD_StoryletProof`'s map ran from the console. It needs the starter kit's
  "Add PlotManager data" add-in: a `Startup_<name>_INT.pcc` with
  `PlotManagerAutoDLC_<name>`, registered in the mod's Coalesced.
  `me-gamedata-export write-transitions` writes events into it. Never proved: a
  conversation calling a mod-map id. This is the first.
- **What PlotHarness shows.** It doesn't log which transitions a conversation runs, only
  the writes, with no reliable cause. So a diagnostic bool on the reply's node tells "the
  reply played but the transition didn't run" apart from "the reply never played".
- **Ids.**
    - `campaign.yaml`'s `mod_ids.me3.trans` is 9000-9099. The export's highest vanilla id
      is 7415, so the range is free. This plan takes 9000.
    - State: 30000-30011 are used or reserved by earlier scenes. This plan takes 30012
      onwards, as many as the scene's diagnostics need (out, failed, preload done, one per
      line), within 30000-30099.
    - Cond 9002.
    - TLK strings from 61250020 (talitalks ended at 61250019), inside the declared range.
      The mod's Internal Name TLK id is 61250400. Earlier mods used 61250100, 61250200 and
      61250300 for theirs, and the kit writes four entries from that id.
    - Mount priority 4640: above every official DLC (4000) and unlike 4555, 4610, 4620
      and 4630.
- **Transition elements** in the export are bool sets, int sets and int increments (with a
  constant or the caller's argument), and substates. Effects of the forms
  `x = true|false`, `n = K` and `n += K` map onto them.
- **The test save.** The John career's `Save_0032` (dumped 2026-11-24), on the Normandy:
    - Gth001 done (10172 at 13), GthLeg done (10176 at 25), Rannoch not done (10173 at 0),
      so Legion is aboard and vanilla cond 157 holds;
    - ME2 Legion alive and loyal, Tali in ME2's party. The score sources are those of
      `Save_0026` (757, 2935 and 18184 true, 10174 set, 1585 false): 6, or 7 with the
      scene;
    - 22098 false, so a use goes straight to Legion's full conversation;
    - nothing at an id of 30000 or above; 10212 unset.
- **9a's mod stays out of this run.** On `Save_0032` cond 157 already holds, so
  `DLC_MOD_rannochpeacewithoutconsensus` is uninstalled first and only this mod is tested.

## Steps

1. **Host design**, from the export and Legendary Explorer reads of the winning
   `BioD_Nor_204Gth.pcc`:
    - confirm the Used path above and that 250's Out is the only link into 461;
    - the stage: `copy` from 461 or `owner`;
    - whether `Get_Entry_Node_0` (250) has to run before our start too.
2. **Host rule "before `start_like`"** (me-gamedata-export and this repo):
    - a new host form, `before: <the vanilla start node>`, next to
      `after: {conditional, output}`. Every link into that node is redirected to our
      check. False goes on to the vanilla start; true sets the played bool and starts our
      conversation;
    - our start's Out and Failed link to the same targets as the vanilla start's Out, so
      vanilla's cleanup runs after ours (here `SetInt` 10209, then the teleport and the
      looping ambients);
    - the builder's `Check` and `Compare` passes verify both forms;
    - `talitalks` keeps `after`.
3. **Builder: replies call transitions** (me-gamedata-export):
    - an entry or reply can carry a transition id and argument (-1 for none), written to
      `nStateTransition` and `nStateTransitionParam`, and checked by the verify pass;
    - a node can still set a bool through Kismet, so a transition reply can also carry a
      diagnostic bool.
4. **Compiler: choices become transitions** (this repo):
    - a choice whose effects are exactly one mod bool set to true keeps today's SetBool;
    - otherwise its effects compile into a new transition. The change set gives its id, as
      it gives `res_ref`, `node_ids` and `strings`: `transitions: { prepare: 9000 }` in
      the conversation's entry. Content isn't bound to it, so the loader, validator,
      gating and `meplot lifted` are untouched;
    - the id must be in `mod_ids.trans`, used once, and not a game id. Each effect must
      map to a transition element; anything else is a compile error;
    - `compile` writes `new-transitions-input.json` for `write-transitions`.
      `transitions-input.json` stays the input for `override-transitions`;
    - the conversation spec gets each reply's transition;
    - tests for each rule.
5. **Experiment with new scenes:** `storylet experiment` takes a change set with
   `conversations:` (and `emails:`):
    - both contents keep the scenes, so every run sees the same options and the pairs stay
      together until a scene's write matters;
    - in the base, each scene's effects on variables that aren't mod-owned are removed.
      What's measured is what the scene's writes to the game change;
    - condition changes apply to the changed content, as in 9a;
    - report as in 9a. Tests.
6. **Content:**
    - `me3.mod.time_for_legion_talk` (`me3.cond.9002`): Gth001 done, Rannoch not done, ME2
      Legion alive and loyal (198 false, 1499 true), 22098 false, and the played bool
      false;
    - `me3.scenes.legion_ceasefire`: player storylet, owner Legion. Played bool 30012.
      Choices `prepare` (bool 30013, `me3.rannoch.peace_chance += 1`) and `later` (bool
      30014);
    - lines written for this project, short and in Legion's voice. No game text is quoted;
    - notes: why the score is the variable; that the model's Rannoch adds its sources on
      top; that the model doesn't track 22098, which the vanilla talk sets.
    - Golden career and seeded tests updated for the new storylet.
7. **Predict:**
   `pnpm storylet experiment changes/legion-ceasefire.yaml --start me2 --runs 2000`, with
   `--expr me3.rannoch.peace` and the score, and `--within` the population where peace is
   possible and the sources total 4. Record the prediction here. The in-game prediction on
   `Save_0032`: 30013 and the diagnostic bool set, and 10212 0 → 1, when "prepare" is
   chosen; 10212 ends at 7 after Rannoch's final conversation.
8. **Build the mod:**
    - the starter kit with the "Add PlotManager data" add-in. First check that
      `CreateStarterKitMod` can apply it without the GUI
      (`StarterKitAddins. GeneratePlotData`); if it can't, use the GUI. Check the
      Coalesced has the startup package's entries;
    - then the `.cnd` (cond 9002) copied in, after the add-in, which writes an empty one;
    - `write-transitions` into `Startup_MOD_<name>_INT.pcc`; the level file and the LOC
      package from `add-conversation`; the strings;
    - uninstall 9a's mod; install; check each installed file's hash and TOC entry.
9. **In-game run (LE3), by the user:**
    - **Part 1, the scene:** load `Save_0032`; `plot mark before-legion`; talk to Legion.
      Expected: 30012 set, our lines, the wheel. Choosing "prepare" sets the diagnostic
      bool, 30013, and 10212 0 → 1. After the conversation, Legion is back at his spot.
      `plot mark after-legion`. The next use plays Legion's own conversation. Save.
    - **Part 2, Rannoch (optional, the user's call):** from that save, play Priority:
      Rannoch to the final conversation. Expected: 10212 ends at 7, not 6. The outcome on
      this save doesn't change (6 already reaches 5).
    - If the diagnostic bool is set and 30013 or 10212 isn't, the reply played but the
      transition didn't run. The fallback is to run it from Kismet instead: a
      `BioSeqAct_PMExecuteTransition` on the reply's ConvNode. Use one route or the other,
      never both, or the score rises by 2.
10. **Close:** docs (`compiling.md`'s conversations and experiments sections, `modding.md`
    on conversations calling mod transitions, `schema-evolution.md` if the schema changes,
    `debugging.md` for anything non-obvious), this plan's status, the parent plan's
    status.

## Risks

- **A conversation might not reach a mod-map transition.** The 2026-11-18 run proved the
  console path only. The diagnostic bool shows it, and the Kismet route is the fallback.
- **Splicing before the vanilla start.** A missed link into it would let a use bypass our
  check; step 1 confirms there's one. The cleanup our start rejoins must not run twice.
- **The PlotManager add-in and the `.cnd`.** The add-in writes an empty
  `Conditionals<DLC>.cnd`, so the order of build steps matters; step 8 checks hashes after
  install.
- **Seeded runs move.** A new player storylet changes the golden career and seeded tests,
  as `tali_after_peace` did. Expected; tests are updated in step 6.
- **The visible outcome on the test save doesn't change.** A save with sources totalling 4
  would show peace appear; none exists in the user's careers. The score's final value
  shows the change, and the simulation states the population effect.
- **The `--within` population is small.** In 9a, 5 of 2000 runs were in its population.
  The prediction is stated as counts of pairs, not rates.

## Review

A fresh-context agent reviewed the first draft against the code, the LE3 exports and the
test save's dump. It confirmed the score claims (one writer, never reset, one reader),
that nothing else starts a Legion talk before Rannoch, the save's state, and that the
model's `peace_scored` adds with `+=`. Its findings, and how each was resolved:

1. **The planned splice is never reached** (high). On `Save_0032` 22098 is false, and that
   path reaches Legion's conversation with no conditional check, while the builder can
   only splice after one. Resolved: step 2's `before` host rule, which redirects the links
   into the vanilla start.
2. **Nothing runs vanilla's cleanup after our conversation** (medium). Resolved: our
   start's Out and Failed rejoin the vanilla start's Out targets (step 2).
3. **After Legion's own talk, uses play only the ambient line** (medium). 22098 is set by
   that talk. Resolved: cond 9002 requires 22098 false; the notes say the model doesn't
   track it.
4. **Dropping the scene from the base breaks the pairing** (high). An extra option changes
   the weighted choice's total, so pairs split at Gth001; and the frozen weights would
   favour the new options. Resolved: both contents keep the scene, and the base strips its
   writes to game variables (step 5).
5. **TLK ids from 61250100 collide with the email mod's Internal Name id** (medium).
   Resolved: strings from 61250020, inside the declared range; Internal Name id 61250400;
   mount priority 4640.
6. **Binding `me3.trans.9000` in content breaks validation, `checkBindings` and
   `meplot lifted`** (medium). Resolved: the change set gives the id
   (`transitions: { prepare: 9000 }`), and content isn't bound to it.
7. **PlotHarness doesn't log conversations' transitions, and Legion's sequence has no
   `PMExecuteTransition`** (medium). Resolved: a diagnostic bool on the reply's node, the
   expectations restated as writes, and the fallback described as what it is.
8. **Vanilla passes -1 for no argument** (low). Resolved: step 3 uses -1.
9. **The GUI-less starter kit had no add-ins** (low). Resolved: step 8 checks
   `GeneratePlotData` first, falls back to the GUI, and checks the Coalesced.
10. **`transitions-input.json` is taken, and 30012-30019 may be too few** (low). Resolved:
    `new-transitions-input.json`; state ids from 30012 as the diagnostics need.

Simpler alternatives taken: the single `before` rule, ids in the change set, the stripped
base. Not taken: running the transition from Kismet. The node's own transition is how the
game does it, and it's the thing not yet proved; Kismet stays the fallback.

## Status

- 2026-11-24: planned and reviewed.
- 2026-11-24: **steps 2-5 done** (step 1's host reads are folded into step 2's checks).
    - Step 1: 250's Out (`Get_Entry_Node_0`) is the only link into 461, so 250 still runs
      first and our check takes its place before 461. Stage: `copy` from 461 (Owner and
      Node2 are Legion, Node1 a mark).
    - me-gamedata-export `084be93`: `add-conversation` nodes run a transition
      (`nStateTransition`, argument -1), and `beforeStart` splices in before a host start
      and rejoins its Out. `talitalks`' level rebuilds byte-identical.
    - This repo: a conversation's `transitions: {choice: id}` compiles that choice's
      effects into a new transition (`new-transitions-input.json`); `host.before_start`;
      `storylet experiment` keeps a change set's scenes in both contents and strips the
      base's writes to game variables (`withoutGameWrites`). 11 new tests.
- 2026-11-24: **steps 6-7 done.**
    - Content: `me3.scenes.legion_ceasefire` and `me3.mod.time_for_legion_talk`
      (`me3.cond.9002`) in `content/me3/scenes.yaml`; the change set is
      `changes/legion-ceasefire.yaml`. Validate: 0 errors. Two warnings are new: 22098 is
      read and never written (the model has no Legion talk to set it, as the notes say),
      and Thane's ME2 romance went unchosen in 300 runs once the seeds moved.
    - Compiled: transition 9000 is two elements (30013 = true, 10212 += 1); "prepare"'s
      reply (9001402) runs it and sets diagnostic bool 30023. Strings 61250020-61250028,
      with 61250029 as the silent paraphrase. Diagnostics 30015-30023.
    - **Prediction** (`--start me2 --runs 2000`): "prepare" is chosen in 196 runs (9.8%).
      Peace rises from 8.8% to 10.8% (+2.1 points, 95% 1.4 to 2.7): 41 runs gain it and
      none lose it. Tali's email and post-peace conversation follow in 40 and 33 of them.
    - **Within the target population** (peace possible, sources totalling 4 in the base):
      96 runs. 50 chose "prepare"; 41 of those reached peace, from none in the base. The
      other 9 failed the model's persuasion check. The quarians survive in 41 more runs,
      and the geth in 8 more (runs whose last choice moved once the peace option was
      offered).
    - **In game, on `Save_0032`:** choosing "prepare" sets 30023, 30013 and 10212 0 → 1;
      after Rannoch's final conversation 10212 is 7.
- 2026-11-24: **step 8 done: the mod is installed.**
    - `DLC_MOD_legionceasefire`: mount priority 4640, Internal Name TLK id 61250400,
      `LoadsInSingleplayer`, made with Mod Manager's generator and its "Add PlotManager
      data" add-in, run without the GUI (`GeneratePlotData` needs only the game type for
      LE3). Its Coalesced registers `Startup_MOD_legionceasefire` and
      `PlotManagerAutoDLC_MOD_legionceasefire` exactly as `DLC_MOD_StoryletProof`'s did.
      In Mod Manager's library as `legionceasefire`.
    - `ConditionalsDLC_MOD_legionceasefire.cnd` (cond 9002) was copied in after the
      add-in's empty one. `write-transitions` wrote 9000 (2 elements, a new id) into the
      startup package.
    - `add-conversation`: Legion's `Get_Entry_Node_0` now leads to our check; false goes
      on to Legion's own start; our Out and Failed go to `SeqAct_SetInt_1`, as Legion's
      start's Out does. 80 exports added; only `Legion`, `Get_Entry_Node_0` and the shader
      cache changed.
    - Installed through Mod Manager. The level file, startup package and `.cnd` hash as
      built and are in the DLC's TOC; `config` shows the startup entries. 9a's mod was
      removed first (its folder deleted; it stays in the library).
- 2026-11-24: **step 9 part 1 done: a conversation ran a mod-map transition.** From
  `Save_0032`, PlotHarness marks `before-legion` and `after-legion` (launch 28):
    - before: 10172 13, 10173 0, 10176 25, 10212 0, 198 false, 1499 true, 22098 false.
      Bools from 30000 were past the end of the bool table (25120), as before 7b's first
      write;
    - the use ran `Get_Entry_Node_0` (10209 → 3), then our check: 30012 (played) at 109.66
      s, and each line's diagnostic bool in order: 30018 (Legion), 30022 (Shepard), 30019
      (the wheel entry), 30023 ("prepare"'s reply, at 133.35 s);
    - at 140.08 s, as the answer entry started: 30013 true and **10212 0 → 1**, transition
      9000's two writes, with the answer's 30020 in the same tick. So a node's own
      transition runs when the node ends and the next begins, not when it starts;
    - at 145.63 s our start's Out (30015), then 10209 3 → 0: Legion's own cleanup
      (`SeqAct_SetInt_1`) ran after our conversation, as `before_start` wires it.
    - PlotHarness gave no cause for 30013 and 10212, as expected for a conversation's
      transition.
    - The user saw our lines and the wheel. Later talks played Legion's own conversation,
      with its usual openings chosen by plot state (the server geth, then an admiral).
- 2026-11-24: **part 2 skipped** (the user's call). That the score survives to Rannoch
  rests on the data: only 217 writes it, with `+=`, and no Kismet or transition resets it.
- 2026-11-24: **step 10 done.** `compiling.md` (`transitions:`, `before_start`,
  experiments with new scenes, and this run), `modding.md` (a conversation runs a mod-map
  transition, when it fires, and the add-in without the GUI), README (counts, roadmap),
  the parent plan's status. The mod is still installed; remove it in Mod Manager before
  playing that career on without it.
