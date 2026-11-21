# Step 7b: a new conversation with choices, Tali after peace

Step 7 of `2026-11-10-in-game-storylets.md`, second half. 7a (`2026-11-21-new-scene.md`)
compiled a storylet into an LE3 email. 7b compiles one into a conversation: speakers,
lines and a choice whose replies write plot state. Picked with the user, 2026-11-21: the
host is Tali's own level files, and the scene is Tali after peace.

## Goal

- A storylet the game never had plays as a conversation with Tali in engineering, after
  Rannoch ends in peace, and Shepard's reply sets a mod-owned bool.
- Find out how an unvoiced line's timing works.
- Compile it from the content, as 7a did: the conditional, strings and the conversation
  come from a change set.

## What is already known

- **No config route places a conversation** (7a step 8). BioWare's DLC place content by
  overriding level files.
- **Tali's level files:** `BioD_Nor_405Engineering.pcc` (Kismet) and its LOC packages,
  which hold the conversations. LOC packages exist for INT, DEU, FRA and ITA only.
    - Three copies of each exist. The game loads Leviathan's (`DLC_EXP_Pack001`, mount
      priority 2999). The others are the base game's and the Extended Cut's
      (`DLC_CON_END`, 2900). The Kismet in Leviathan's and the Extended Cut's copies
      differs only in four anim-set names.
    - Our mod mounts at 4610, so its copies replace Leviathan's and are built from them.
    - The level refers to each conversation by import (`norhen_..._D.<conv>`), resolved
      against whichever LOC package is loaded. Every one of the export's 3,561
      conversation copies sits in a LOC package.
- **How talking to Tali works** (Leviathan's copy; `kismet.json`, sequence `Tali`):
    - Shepard can talk to her only once her `Used` event is attached. That needs
      `RE_BioH_Tali_Visible` from the `BioH_Tali_*` levels, and conditional 848 at
      LevelIsLive. 848 includes `int.10173 != 0` (`Mission_Completion_Order.Gth002`):
      Rannoch is finished.
    - `SeqEvent_Used_1` → `SeqAct_Gate_3` (with a delay: a debounce) →
      `BioSeqAct_InterruptAmbientConversation_1` → `BioSeqAct_PMCheckConditional_4` (847:
      `Had_R2` (19696) false and Tali in the party (17838)).
    - 847 true: R2, BioWare's own post-Rannoch scene.
        - `SeqAct_Teleport_0` → cinematic mode → an intro (`SeqAct_Interp_0`, 7.96 s, with
          two of R2's voiced lines) → cinematic mode off → `SFXSeqAct_StartConversation_1`
          (`norhen_tali_relationship2_d`, `m_bBlackOut` true).
        - After R2: conditional 227 picks a 10 s outro, or `BlackScreen_1` turns the black
          screen off. R2 itself checks peace (entry 5 reads 17789).
    - 847 false: the `Lev_Ambients` sequence, then transition 126 →
      `SFXSeqAct_StartAmbientConv_0` (`norhen_tali_ambs_a`). Ambient conversations have no
      standard replies, so the hub can't host a choice.
    - `re_KillAmbChoices` stops only Ken and Gabby's ambient choice. It doesn't interfere.
    - Adams' starts in the same level (`Give_Quest`, `Intro_Dialog`) are bare
      `SFXSeqAct_StartConversation` nodes, with Out and Failed both wired.
- **A conversation's parts** (R2, read with LegendaryExplorerCore):
    - one `BioConversation` in a `_D` package;
    - a `Node_Data_Sequence` with a `BioSeqEvt_ConvNode`, an `SeqAct_Interp` with its
      `InterpData`, and an `EndCurrentConvNode` per node;
    - tracks, FaceFX animsets, a WwiseBank and Wwise events and streams. R2 is 605 KB.
    - Each ConvNode's `m_nConvResRefID` is the conversation's `m_nResRefID`, and its
      `m_nNodeID` is the node's `nExportID`. There is no speaker list: Owner is −1, the
      player −2.
- **Nodes can be built, not only cloned.** Entries and replies are structs in
  `m_EntryList`/`m_ReplyList` (`ConversationExtended.SerializeNodes`). Legendary
  Explorer's app has the recipe, built on Core helpers (`SequenceObjectCreator`,
  `MatineeHelper`, `KismetHelper`):
    - `DialogueEditorExperimentsE.CreateDialogueNodeSequence`: a node's ConvNode, Interp,
      EndCurrentConvNode, and a 3 s `InterpData` with a "Conversation" group and a
      VOElements track;
    - `PackageEditorExperimentsO.CleanConvoDonor`, `ChangeConvoIDandConvNodeIDs` and
      `RenameConversation`.
- **Plot writes:**
    - A node can check a bool directly (`bFireConditional` false, as R2 does with 17789).
      Its only write is `nStateTransition`.
    - Kismet writes directly: `SeqAct_SetBool` into a `BioSeqVar_StoryManagerBool` (814 in
      the loaded game files), and this level has `SeqAct_SetInt` into StoryManagerInt.
      Node_Data_Sequences hold SetBools too.
    - So no transition and no PlotManager map is needed. (A conversation running a mod-map
      transition was never proved: 2026-11-18 ran one from the console.)
- **Mod-owned ids and strings** work as 7a proved: state ids 30000-30099, conditionals
  9000-9099, strings 61250000-61250099 (below 2^27).
- **The test save:** the Tali career's `Save_0038` (dumped 2026-11-21) is after Rannoch,
  with peace. Its values:
    - 848 true and 847 false: Tali can be talked to, and R2 is done.
    - 216's terms (40, 2935) and 17789 are true.
    - Nothing is at an id of 30000 or above.

    Saves 35-41 and the chapter save have the same flags.

- **The harness** logs Kismet conditionals and plot writes. Our SetBools should appear, as
  writes from Kismet.

## Decisions

- **Host: Tali's level files, overridden from Leviathan's copies.**
- **Start: on 847's false output**, before `Lev_Ambients`: a new
  `BioSeqAct_PMCheckConditional` (9001).
    - True: a `SeqAct_SetBool` sets `me3.bool.30003` (played), then a bare
      `SFXSeqAct_StartConversation` with our conversation. It follows Adams' pattern:
      Owner `hench_tali`, Stage `BioStage_1`, Node3 and Node4 as on 610, and `m_bBlackOut`
      false.
    - Out and Failed both end the branch, as after Adams' conversations. Setting 30003
      first means a failed start can't loop.
    - False: `Lev_Ambients`, as now.
    - R2 is untouched, because the branch runs only where 847 is false.
- **9001:** 216's terms, peace (17789), `Had_R2` (19696) true, Tali in the party (17838),
  and 30003 false. Written in raw refs, as 9000 was.
- **The conversation is built, not cloned:** a new `_D` package with a few nodes, no audio
  and no FaceFX.
    - Its name, `m_nResRefID` and node ids are declared in the content, as every other id
      is, so nothing it uses can be confused with R2's.
    - Cameras: first try none. If the stage gives no usable shot, copy a few of R2's
      camera tracks.
- **Where the `_D` package goes:** a probe decides (step 2).
    - (b) In `BioD_Nor_405Engineering.pcc` itself, so one 0.9 MB file is overridden and
      every language works. No vanilla precedent.
    - (a) Otherwise, in all four of Leviathan's LOC copies (INT, DEU, FRA, ITA). Unvoiced,
      it is identical in each, and the text comes from the eight TLKs as in 7a.
    - Either way, no language guard.
- **Replies write through Kismet:** each reply's ConvNode "Started" → a `SeqAct_SetBool`
  on its mod bool (30001, 30002). No transitions, no PlotManager add-in.
- **The scene** (`content/me3/scenes.yaml`): `me3.scenes.tali_after_peace`,
  `trigger: player`. Its effects include `me3.bool.30003 = true`, so simulation matches
  the Kismet. Two choices each set their bool. The text is ours: Tali speaks two or three
  lines, Shepard picks a reply, Tali answers it.
- **Schema: `scene: {conversation: ...}`** alongside `email`:
    - the speaker;
    - the opening lines;
    - per choice: the reply's paraphrase, its full line, its wheel `Category`, and the
      answer.

    The storylet's `choices` hold each reply's effects. The validator requires a
    player-triggered, non-repeatable ME3 storylet whose effects set mod-owned bools to
    true. The engine ignores the scene.

- **A new mod**, `talitalks`, separate from `taliwrites`, so each run installs one thing.
- **Building: a new me-gamedata-export command** (`add-conversation`), fed by a JSON spec
  from `storylet compile`. It copies the files into the mod, builds the `_D` package and
  edits the Kismet. The `.cnd` and strings go in as in 7a.

## Steps

1. **Study** (offline):
    - The `StartConversation` node's properties on 610 and Adams' nodes.
    - The LEX recipe's code. What a minimal node needs: `InterpData` length, the
      "Conversation" group, `bNonTextLine`, `ReplyListNew` and its `Category`.
    - How `SeqAct_SetBool` addresses a StoryManager bool.
2. **Probe, in game:** one entry and one reply, built by a first version of
   `add-conversation`, in the level file (b). It answers:
    - whether a `_D` package in the level file resolves;
    - what the stage does without camera tracks;
    - how long an unvoiced line shows.

    Plan the probe run, with a review. If (b) fails, rebuild for (a).

3. **Schema and storylet:**
    - `scene.conversation`, validator rules, the storylet and tests;
    - a `schema-evolution.md` entry;
    - check seeded simulations are unchanged.
4. **Compiler:** a change set's `conversations:` gives conditional 9001, the strings and
   the spec JSON. Tests.
5. **Tool:** `add-conversation` in full. It reads the result back: the conversation's
   nodes, strings and ids, and the Kismet links. It also compares the files with
   Leviathan's, export by export (not bytes: LEX re-serialises), and shows only our
   additions.
6. **Build the mod:** a new starter-kit mod, no add-ins, then the `.cnd`, strings and
   level files.
7. **In game.** Plan the run with a review. Use `Save_0038`, with subtitles on.
    - Baseline: `plot set bool 30003 true`, then talk to Tali. Her usual ambient talk
      should play.
    - Each reply: `plot set bool 30003 false`, talk to her and take the reply. Reload
      between the two replies, since the scene plays once.
    - Check the line timing.
    - Check the save dependency: the save should keep only harmless 300xx values.
    - Restore, as in 7a, including Mod Manager's TOC rewrite.
8. **Records:** `docs/compiling.md`, `docs/modding.md`, `docs/gamedata.md`,
   `docs/debugging.md`, `docs/schema-evolution.md`, both plans.

## Step 2: the probe run

- **The probe:** `build/mod/tali-talks-probe/` (local; `changes/tali-talks-probe.yaml` and
  `spec.json`). One entry and one reply, built by `add-conversation` into a copy of
  Leviathan's `BioD_Nor_405Engineering.pcc`, plus conditional 9001 in
  `ConditionalsDLC_MOD_talitalks.cnd`.
    - The lines are existing game strings: Tali's entry 624427, the paraphrase 624435 and
      Shepard's reply 624430. Each node's `InterpData` is 3 s, with no camera, audio or
      FaceFX tracks.
    - Kismet: 847's false output → the new check of 9001. On true: SetBool 30003 → start
      "Begin PreLoad"; the start's "PreLoad Done" → its own "Play" (the wiring of 95 of
      the game's starts). On false: `Lev_Ambients`, as before. The reply's ConvNode also
      runs a SetBool of 30001.
    - Against Leviathan's file, export by export:
        - 23 exports and 5 imports added;
        - 847's check and the `Tali` sequence's object list changed;
        - `SeekFreeShaderCache` re-serialised;
        - nothing removed.
- **The mod:** a new starter-kit mod, `talitalks` (`DLC_MOD_talitalks`), with:
    - mount priority 4620 and Internal Name TLK ID 61250200 (below 2^27, clear of the
      string range);
    - no add-ins;
    - the `.cnd` and the level file in `CookedPCConsole`.
- **The save:** `Save_0038`, the Tali career after Rannoch, with peace (848 true, 847
  false, 9001's terms true but 30003).
- **What the log can show:** 9001 is a Kismet check, so its result is logged. So are
  847's, and the SetBool writes to 30003 and 30001.

### Procedure

1. **Record** the saves and game folder, as in 7a. No LE3 mod is installed.
2. **Install** `talitalks`. Check:
    - the installed `.cnd` and level file hash as built;
    - `config` and `tlk` aren't needed (no strings, no config).
3. Start the game with subtitles on, and stop at the main menu. The log should say "all
   hooks installed". Load `Save_0038` and go to engineering on deck 4.
4. **Baseline.**
    - `plot mark baseline`, then `plot set bool 30003 true`.
    - Talk to Tali. Her usual talk should play.
    - The log should show 847 false and 9001 false.
5. **Probe.**
    - `plot mark probe`, then `plot set bool 30003 false`.
    - Talk to Tali. The log should show 847 false, 9001 true, and 30003 written true.
    - Expected: Tali's line on screen, then a wheel with one choice. Take it: Shepard's
      line, then the conversation ends, and 30001 is written true.
    - Note the camera, how long each line stays up, and anything that hangs. If it hangs,
      quit the game; nothing is saved.
6. **Quit without saving,** delete the mod, and restore as in 7a.

### Pass

- **Resolves:** the conversation plays from the level file (decides (b)).
- **Writes:** 30003 before the start, and 30001 on the reply, from Kismet.
- **Notes for the full scene:** the camera, the line timing and the wheel.
- **Fail modes:**
    - Tali's usual talk plays with 9001 true: the start failed, so (a) is next.
    - The game hangs or crashes when talking: the node structure is missing a part.

## Risks

- **Building a conversation is new.** A node missing a part may crash the scene or skip
  it. The probe (step 2) finds that out with one node of each kind, before the compiler
  and schema work.
- **Cameras.** With no camera tracks, the scene may play from an odd angle. The fix is
  copying R2's tracks.
- **Unvoiced timing.** Lines may flash past or hang. The probe measures it, and the fix is
  the `InterpData` length per line.
- **Overriding Leviathan's files** ties the mod to Leviathan's version. Every LE install
  has it, but another mod that edits engineering would conflict.
- **(a)'s four LOC copies** are 4.4 MB each, overridden for an unvoiced scene. That is
  only if (b) fails.

## Sources

- 7a's plan and its Sources (`2026-11-21-new-scene.md`).
- Legendary Explorer wiki: "Mass Effect 2 & 3: Redirecting, Replacing and Adding Audio to
  Conversations".
- The Kismet, conversation, conditional and usage exports in `build/gamedata/le3/`.
- Legendary Explorer source: `LegendaryExplorerCore/Dialogue/ConversationExtended.cs`, and
  the app's `DialogueEditorExperimentsE` and `PackageEditorExperimentsO`.

## Review

By a fresh-context agent, 2026-11-21. It was given the first draft and pointers to the
exports, the game's code and Legendary Explorer's source. It opened the game's packages
read-only with LegendaryExplorerCore. Sixteen findings, all folded into the plan above.
The load-bearing ones (847, 848, the saves) were rechecked here against the exports and
the save dumps.

1. **`Save_0010` can't reach Tali** (high): 848 needs Rannoch finished. Resolved:
   `Save_0038`, a real post-Rannoch peace save (checked: 848 true, 847 false).
2. **A check before 847 would pre-empt R2**, BioWare's own post-Rannoch scene, which
   checks peace itself (high). Resolved: the branch sits on 847's false output, and 9001
   requires `Had_R2`.
3. **847's teleport and cinematic nodes belong to R2's intro**, and 610's `m_bBlackOut`
   needs the black screen turned off after (high). Resolved: a bare `StartConversation` in
   Adams' pattern, `m_bBlackOut` false.
4. **A failed start would retry forever** (high). Resolved: Kismet sets 30003 before
   starting, and Out and Failed both end the branch.
5. **A clone keeps R2's ids and bank** (medium). Resolved: no clone. The conversation's
   name, ResRefID and node ids are declared in the content.
6. **Nodes can be built** with Core helpers, following the LEX app's recipe (medium).
   Resolved: build a minimal `_D` package.
7. **"English only" meant English voice-over**, and other voice languages would get an
   unresolved import (medium). Resolved: the level-file probe, or all four LOC copies; no
   guard.
8. **Kismet `SetBool` writes plot state directly** (medium). Resolved: no transitions and
   no PlotManager add-in.
9. **New mod-owned transitions were an unbuilt compiler path**, and unproven from a
   conversation (medium). Resolved by 8.
10. **The fallback ("unused copies") didn't exist** (low). Resolved: removed. The fallback
    for cameras is R2's tracks.
11. **The only Tali `_d` with choices in this file is R2** (low). Resolved by 6.
12. **7a's step 8 said Citadel Party ships a copy; only the Extended Cut does** (low).
    Resolved: corrected in 7a's plan.
13. **Compare exports, not bytes** (low). Resolved: step 5.
14. **Replies need a wheel `Category`, and unvoiced lines need subtitles on** (low).
    Resolved: the schema and step 7.
15. **`re_KillAmbChoices` and the gate don't interfere, and the ambient hub can't host
    choices** (low). Recorded under What is already known.
16. **Missing steps** (low): 30003 in the storylet's effects, a reload between the two
    replies, new mod or not, the TOC rewrite, and what a save keeps. Resolved: all in
    Decisions and step 7.

## Status

- 2026-11-21: plan written, reviewed, and revised with the review's findings. Step 1 is
  next.
- 2026-11-21: **step 1 done: the study.**
    - Start nodes in Leviathan's `BioD_Nor_405Engineering`:
        - R2's (export 610) sets Owner and Node3 to `hench_tali`
          (`BioSeqVar_ObjectFindByTag`, object 168), Stage to object 517, Node4 to object
          521, and `m_nbNodes` 4.
        - Adams' two starts wire Out and Failed to the same next node, and leave
          `m_bBlackOut` unset.
    - Plot writes: `BioSeqVar_StoryManagerBool`/`Int` name a plot id by `m_nIndex`, and
      this level's `SeqAct_SetInt`s write through them (Target, Value). A `SeqAct_SetBool`
      into a StoryManager bool is the same pattern.
    - A `BioConversation`'s properties (R2):
        - `m_StartingList` (entry indices), `m_EntryList`, `m_ReplyList`;
        - `m_aStageDirections`, the male and female face sets, `m_pNonSpeakerFaceFXSet`;
        - `MatineeSequence` (its `Node_Data_Sequence`) and `m_nResRefID`.
    - An entry (`BioDialogEntryNode`):
        - `ReplyListNew` (`nIndex`, `srParaphrase`, `Category`);
        - `nSpeakerIndex` (Owner −1) and `nListenerIndex` (player −2);
        - `srText`;
        - `nConditionalFunc`/`Param` and `bFireConditional`;
        - `nStateTransition`/`Param` (−1 when unused);
        - `nExportID`, which links it to its ConvNode;
        - `nCameraIntimacy`, `bSkippable`, `bNonTextLine`, `bAmbient`.
    - A node's sequence, after LEX's `CreateDialogueNodeSequence`:
        - a `BioSeqEvt_ConvNode` (`m_nNodeID`, `m_nConvResRefID`);
        - its "Started" output going to an `SeqAct_Interp` with a "Conversation" variable
          link;
        - an `InterpData` with `InterpLength` (3 s by default), a "Conversation" group and
          a `BioEvtSysTrackVOElements` track carrying the string ref;
        - an `EndCurrentConvNode`, reached from "Completed" and "Reversed".
    - The builder copies one real entry struct and one real reply struct from R2 as
      templates and edits their fields, rather than assembling structs from defaults.
    - The probe can use existing game strings for its lines. Our own strings were proved
      in 7a, so the probe tests only the structure, the cameras and the timing.
