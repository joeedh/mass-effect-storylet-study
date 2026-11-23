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
    - Our mod mounts above 2999 (4620), so its copies replace Leviathan's and are built
      from them.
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
  the Kismet. Two choices each set their bool. The text is ours: Tali's lines alternate
  with Shepard's, her first and last, then Shepard picks a reply and Tali answers it.
  (Changed in step 3 from "Tali speaks two or three lines": consecutive lines by one
  speaker have no vanilla structure; R2 alternates.)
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

- **The probe:** sources in `build/mod/tali-talks-probe/` (local). The spec is
  `spec.json`; the conditional comes from `changes/talitalks.yaml`.
    - One entry and one reply, built by `add-conversation` into a copy of Leviathan's
      `BioD_Nor_405Engineering.pcc`. Conditional 9001 goes in
      `ConditionalsDLC_MOD_talitalks.cnd`.
    - Lines: existing game strings. Tali's entry is 624427, the paraphrase 624435 and
      Shepard's reply 624430.
    - `InterpData`: 3 s for the entry and 6 s for the reply, so a line's time on screen
      can be traced to our length. No camera or audio tracks.
    - The conversation uses R2's FaceFX sets, as imports from its `_D` package, which
      loads with every LOC copy. Every non-ambient conversation in the game has face sets.
    - Flags as vanilla's: the conversation `0xF000400080000`, its node sequence
      `0xF000500080000`, the `_D` package `0x20000005`. `bClientSideOnly` is set on
      ConvNodes and Interps, and the Interp's Conversation link has `MinVars` 0.
    - Kismet:
        - 847's false output → the new check of 9001;
        - true: SetBool 30003 → the start's "Begin PreLoad" and "Play", from separate
          links, as this level's own starts are fired;
        - false: `Lev_Ambients`, as before.
    - Diagnostic bools, so every outcome shows in the log:
        - the start's Out → 30004, Failed → 30005, PreLoad Done → 30006;
        - the entry's ConvNode "Started" → 30007;
        - the reply's ConvNode → 30001, as the scene will.
    - Against Leviathan's file, export by export: 35 exports and 10 imports added (the
      face sets among them). 847's check and the `Tali` sequence's object list changed,
      `SeekFreeShaderCache` re-serialised, and nothing was removed.
- **What a conversation in the level file tests.** `SFXSeqAct_StartConversation.Conv`
  points straight at the conversation object, so nothing is looked up by name. Vanilla
  needs an import only because its conversations live in LOC files. Packages exported
  inside a level are normal (this one has 25). What the probe tests is whether the native
  conversation code accepts a conversation that isn't in a LOC file.
- **The mod:** a new starter-kit mod, `talitalks` (`DLC_MOD_talitalks`): mount priority
  4620, Internal Name TLK ID 61250200 (below 2^27, clear of the string range), no add-ins,
  with the `.cnd` and the level file in `CookedPCConsole`.
- **The save:** `Save_0038`, the Tali career after Rannoch, with peace: 848 true, 847
  false, and every term of 9001 true but 30003.
- **What the log shows:**
    - 9001 is a Kismet check, and the hook matches by class, so its result is logged.
    - Its node path (`…Tali.BioSeqAct_PMCheckConditional_35`) exists only in our file, so
      seeing it proves the override loaded.
    - SetBool writes through a StoryManager bool show as writes with a null cause, as on
      Thessia.
- **No control build** (the review's finding 3). A failure, in the level file or in the
  structure, needs a second run anyway. The diagnostics say which part failed, and that
  decides the next build: the same conversation in Leviathan's INT LOC copy, or R2 cloned
  under a new ResRefID.

### Procedure

1. **Record** the saves and game folder, as in 7a. No LE3 mod is installed.
2. **Install** `talitalks`. The installed `.cnd` and level file must hash as built.
3. **Start the game** with subtitles on and stop at the main menu. The log should say "all
   hooks installed". Load `Save_0038`, go to engineering on deck 4, and stand away from
   Tali.
4. **Pre-checks.** `plot get` the terms of 9001: 40, 2933, 2935, 2936, 17789, 19696, 17838
   and 30003.
5. **Baseline.**
    - `plot mark baseline`, `plot set bool 30003 true`, `plot get bool 30003`. This is the
      first bool written at 30000 or above.
    - Talk to Tali. Her usual talk should play.
    - The log should show 847 false and 9001 false (at `_35`).
6. **Probe.**
    - Wait a few seconds for the use debounce to reopen. Then `plot mark probe`,
      `plot set bool 30003 false`, `plot get bool 30003`.
    - Talk to Tali. Expected log:
        - 9001 true;
        - writes of 30003, then 30006 (preloaded);
        - 30007 (the entry ran);
        - after the reply, 30001, then 30004 (Out).
    - Expected on screen: Tali's line for about 3 s, then a wheel with one choice. Take
      it: Shepard's line for about 6 s, then the end.
    - Note the camera, how long each line stays up, and whether the actors walk to marks.
    - If the wheel never appears, press skip once and note whether it advances. If the
      game hangs, quit it: nothing is saved.
7. **Loop check.** Wait out the debounce and talk to Tali again. Expect 9001 false and her
   usual talk.
8. **Quit without saving.** Delete the mod and restore as in 7a: compare the saves, and
   restore `Local_Profile`, which also undoes the subtitle setting.

### Pass

- **Pass:** the conversation plays from the level file, with 30003, 30006, 30007, 30001
  and 30004 written in that order. That decides (b).
- **Notes for the full scene:** the camera, the line timing (3 s and 6 s, or not) and the
  wheel.
- **Fail modes:**
    - No `_35` line at all: the override isn't loaded.
    - 30005: the start failed.
    - 30003 but no 30006: the preload stalled.
    - 30006 but no 30007: the node Kismet didn't run.
    - 30007 but no 30001 after the reply: the reply's SetBool didn't run. No vanilla node
      sequence writes a StoryManager bool, so the fallback is a remote event from the node
      to a SetBool in the level's Kismet.

### Review

By a fresh-context agent, 2026-11-21. It was given this section and pointers to the built
file, the builder, the harness and LEX's source. It inspected the built file read-only and
surveyed all of LE3's files. Its findings:

1. **The failure modes couldn't be told apart, and one was wrong** (high): with 9001 true,
   a failed start shows nothing, not her usual talk. Resolved: diagnostic bools on Out,
   Failed and PreLoad Done, and on the entry; fail modes rewritten.
2. **No non-ambient conversation lacks face sets** (medium). Resolved: R2's sets, as
   imports.
3. **A failure couldn't separate the level file from the structure** (medium). Resolved:
   no control build; the diagnostics pick the next build (above).
4. **Firing only from PreLoad Done differed from this level's starts** (medium). Resolved:
   Begin PreLoad and Play from separate links; PreLoad Done feeds 30006 only.
5. **The timing couldn't be attributed** (medium). Resolved: the reply is 6 s.
6. **Pre-checks** (low–medium): bools at 30000 and above were unproved, and 9001's terms
   unread. Resolved: steps 4 to 6.
7. **Flags and fields differed from vanilla** (low). Resolved: vanilla flags,
   `bClientSideOnly`, `MinVars` 0. `IsLocalized` is left unset and is a suspect if the
   start fails.
8. **No vanilla node sequence writes a StoryManager bool** (low). Resolved: the fallback
   is listed in the fail modes.
9. **No loop check** (low). Resolved: step 7.
10. **No instructions for a stall** (low). Resolved: step 6.
11. **Inconsistent names** (low). Resolved: the change set is `changes/talitalks.yaml`, so
    its README names `DLC_MOD_talitalks`; the priority is 4620 throughout.

- The question the plan asked, whether a level-file conversation resolves, is settled
  offline: `Conv` is a direct object reference.

## Step 7: the in-game run

- **The mod:** the `talitalks` starter kit in Mod Manager's library: priority 4620,
  internal name TLK id 61250200, flag `LoadsInSingleplayer` only, no add-ins. Its
  `CookedPCConsole` gets:
    - `ConditionalsDLC_MOD_talitalks.cnd`: 9001, byte-identical to the probes';
    - the strings 61250010-61250018, added to all eight TLKs by `add-strings`, replacing
      the probes' 61250010-61250014;
    - `BioD_Nor_405Engineering.pcc`, built by `add-conversation` from
      `build/mod/talitalks/conversation-spec.json`.
- **Two builds, made up front:** `build/mod/talitalks/out/` with `stage: owner` (sha256
  `d5eb76a32648…`) and `out-copy/` with `stage: copy` (`977105a57fd8…`). Both pass the
  read-back, and both add 80 exports and 10 imports to Leviathan's file, changing only
  847's check, the `Tali` sequence and the shader cache.
- **The conversation** (`me3.scenes.tali_after_peace`), with the bool each node sets:

    | Node                                           | Line                                                  | Length | Sets  |
    | ---------------------------------------------- | ----------------------------------------------------- | ------ | ----- |
    | entry 9001101                                  | Tali: "Shepard. I came down to check the drive core…" | 8.5 s  | 30007 |
    | reply 9001201, auto-continue                   | Shepard: "Good thoughts, I hope."                     | 2.5 s  | 30011 |
    | entry 9001102, the wheel                       | Tali: "The landing teams found a valley…"             | 9.1 s  | 30008 |
    | reply 9001202, agree: "Build a house there."   | Shepard: "Save yourself a spot…"                      | 5.2 s  | 30001 |
    | entry 9001103                                  | Tali: "With a window…"                                | 6.6 s  | 30009 |
    | reply 9001203, disagree: "The war isn't over." | Shepard: "Hold on to that…"                           | 6.1 s  | 30002 |
    | entry 9001104                                  | Tali: "I know. But for the first time…"               | 7.9 s  | 30010 |

    30001 and 30002 are the storylet's choices. 30007-30011 are diagnostics.

- **Start diagnostics:** the start sets 30003 before it starts. Its Out sets 30004, Failed
  30005 and PreLoad Done 30006.
- **New in game since the probes:**
    - an auto-continue reply;
    - an entry after a reply;
    - a conversation ending on an entry;
    - line lengths other than 3 s and 6 s;
    - the owner-only staging.

    Each has vanilla precedent (Review, below).

- **Staging: `stage: owner` first.** With R2's bindings (`copy`, proven by the probes),
  Shepard walks to R2's mark by the drive core while Tali stays at her console. With only
  `Owner` bound, nothing should move Shepard. Nine vanilla wheel conversations start this
  way. Any failure under `owner` is rerun with `copy` before the structure is blamed.
- **The save:** `Save_0038`, the Tali career after Rannoch with peace (848 true, 847
  false, every term of 9001 true but 30003).

### Procedure

Never save, except in step 9, and then only to a new slot.

1. **Record** the saves (zip) and the game folder, as before. No LE3 mod is installed.
2. **Build:** `add-strings`, and copy `out/BioD_Nor_405Engineering.pcc` (owner) and the
   `.cnd` into the kit. Hash the `.cnd`, the level file and the INT TLK. Read the TLK back
   for the nine strings.
3. **Install** `talitalks`. The installed files must hash as built.
4. **Start** the game with subtitles on and stop at the main menu. The log should say "all
   hooks installed". Load `Save_0038` and go to engineering, away from Tali.
5. **Baseline:** `plot mark baseline`, `plot set bool 30003 true`, `plot get bool 30003`.
   Talk to Tali: her usual talk, with 847 and 9001 false in the log. Then wait a few
   seconds for the use debounce.
6. **Run 1, the agree reply:**
    - `plot mark run1`, `plot set bool 30003 false`, `plot get bool 30003`.
    - Talk to Tali. Press nothing until the wheel, then take "Build a house there."
    - Expected log, with the gaps between writes:

        | Writes                            | Gap                                              |
        | --------------------------------- | ------------------------------------------------ |
        | 9001 true; 30003, 30006 and 30007 | 0                                                |
        | 30011                             | 8.5 s, or less if the auto-continue starts early |
        | 30008                             | 2.5 s                                            |
        | 30001, when you choose            | —                                                |
        | 30009                             | 5.2 s                                            |
        | 30004                             | 6.6 s                                            |

        Never 30002 or 30005.

    - Note where Shepard and Tali stand, and what the camera does.
7. **Loop check:** wait out the debounce and talk to Tali again. Expect 9001 false and her
   usual talk.
8. **Run 2, the disagree reply:**
    - Reload `Save_0038` (the scene plays once). `plot get bool` 30001 and 30002: both
      false, so the reload cleared run 1.
    - Do as in run 1, and take "The war isn't over." Expect 30002, then 30010 6.1 s later,
      then 30004 7.9 s after that. Never 30001.
9. **The save dependency:**
    - After run 2, save to a **new** slot.
    - Quit, delete the mod in Mod Manager, start the game, and load that save. It should
      load with no missing-content warning. The save is made inside the overridden level,
      so this is a stronger test than 7a's.
    - `plot get bool` 30001-30011. Expected true: 30002, 30003, 30004, 30006, 30007,
      30008, 30010 and 30011. Expected false: 30001, 30005 and 30009. Nothing reads them
      without the mod.
    - Talk to Tali: her usual talk, from Leviathan's level.
    - Quit without saving.
10. **Restore:**
    - delete the new save;
    - compare the saves with the record, and restore `Local_Profile` from the zip;
    - check the game folder against the record. Rewritten TOCs, `GamerSettings.ini` and
      the proxy's log are expected; no TOC may name the mod.

### Pass

- Both runs play the whole conversation: four lines, the wheel with both choices, the
  chosen reply and Tali's answer.
- Each reply writes only its own bool. 30004 comes after the answer, and 30005 never.
- The gaps between writes match the lengths, to within a second.
- A save made with the mod loads without it.

### Fail modes

- **Under `owner`, any failure:** install `out-copy/` and rerun from step 6 before blaming
  the structure. That includes the conversation playing like an ambient one: no wheel, the
  player keeps control, or replies taken by themselves.
- **30005 (Failed), or 30003 but no 30006:** the start failed or stalled.
- **A line won't end** (every entry is unskippable, so it can't be skipped): wait 30 s,
  then quit with Alt+F4 or Task Manager, and never save. In the log: 30006 but neither
  30004 nor 30005, and the last node bool names the line.
- **The conversation stops after Tali's first line** (30007 but no 30011): the
  auto-continue link. First suspect: its paraphrase. Ours is the line's own id, where
  vanilla's are ids no TLK holds. `nListenerIndex` already matches R2's -3.
- **No answer after a reply** (30001 or 30002 but no 30009 or 30010): the reply-to-entry
  link.
- **No end after the answer** (30009 or 30010 but no 30004): the replyless entry.
- **Shepard or Tali walks off, or the camera is unusable:** note it. Staging is a quality
  question, not a pass condition, and it goes in the records. Our start leaves
  `m_bLookAtActive` at its default (true), where R2's sets it false.

### Review

By a fresh-context agent, 2026-11-22. It was given this section and pointers to the built
file, the compiler, the builder and the game. It inspected the build read-only and
surveyed LE3's level files: 1,945 conversation starts in level files, 3,561 `_LOC_INT`
conversations.

- **The build matches the spec,** node by node, with the Kismet as planned.
- **Precedent:**
    - R2 itself opens entry → auto-continue reply → entry. (The run found this reply is a
      silent pass-through; see Status.)
    - Entries reached from replies are common.
    - 22,938 entries end a conversation, 190 of them unskippable.
    - Nine non-ambient wheel conversations are started with only `Owner` bound, e.g.
      `cithub_donnelly_recruit_d_dlg`. So an unbound stage is unlikely to fail the start.

Its findings:

1. **Line timing couldn't be measured from the log** (medium). Resolved: diagnostic bools
   on every line without one (`diagnostics: nodes`, 30007-30011), and the expected gaps in
   steps 6 and 8.
2. **No stall instructions, and an impossible fail mode** (medium): every entry is
   unskippable. Resolved: the stall instruction and its log signature replace it.
3. **Owner-only staging confounded the structure tests** (medium). Resolved: both builds
   are made up front, and any failure under `owner` is rerun with `copy`. Ambient-style
   play is a fail mode.
4. **The auto-continue link's paraphrase was 0** (low): no vanilla link of 43,331 uses 0.
   Resolved: it is the line's own id, and it is the first suspect if the conversation
   stops there.
5. **No loop check** (low–medium). Resolved: step 7, and Tali's usual talk in step 9.
6. **No expected values for the save check** (low). Resolved: listed in step 9. A check
   before run 2 confirms that the reload cleared run 1.
7. **The line-length rule** (low): BioWare's voiced lines run at about 13-17 characters a
   second, and ours are 0.5-1 s longer, which suits read subtitles. No change.
8. **`m_bLookAtActive`** (low): left at its default. Noted in the fail modes.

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
- 2026-11-21: **step 2 built and reviewed** ("Step 2: the probe run"). Eleven findings,
  all resolved: diagnostic bools, R2's face sets, vanilla flags, both start inputs, a 6 s
  reply. Waiting on the `talitalks` starter-kit mod.
- 2026-11-22: **probe 1 run.** The override loaded, and the conversation started from the
  level file and ended cleanly. 30003, 30001 and 30004 were written, and with 30003 set,
  Tali's usual talk played. Tali's line never ran (no 30007) and no wheel appeared: her
  line and the paraphrase were R2 strings that no TLK holds (`docs/debugging.md`). Probe 2
  is the same build with the mod's own strings, 61250010 to 61250012, added by the new
  `add-strings` command.
- 2026-11-22: **probe 2 run** (twice, on reloads of `Save_0038`). Every node ran: 30003,
  30007, 30001 and 30004 in order. Both lines showed as conversation subtitles. Tali's
  line waited until skipped, with no wheel: a skippable line with no VO never ends
  (`docs/debugging.md`). Shepard's reply ended after its 6 s, so a reply's length is its
  `InterpData`. Shepard walked to R2's mark by the drive core; Tali stayed at her console,
  and the camera stayed in the normal view.
- 2026-11-22: **probe 3 built:** the entry unskippable, and two replies, "You earned it"
  (AGREE, 30001) and "Don't get comfortable" (DISAGREE, 30002), the scene's own shape.
- 2026-11-22: **probe 3 passed; step 2 done, (b) decided.** Tali's line ended by itself,
  and the wheel showed both choices. "Don't get comfortable" wrote 30002, and its line
  ended after its 6 s (30004 6.05 s later). The conversation lives in the level file, with
  the mod's own strings in its TLK. For the full scene:
    - **Entries:** unskippable when unvoiced.
    - **Length:** a line lasts its `InterpData`.
    - **Wheel slots:** by category. `AGREE` is upper right and `DISAGREE` lower right
      (`BioSFHandler_Conversation` config).
    - **Staging:** the stage moves Shepard to R2's mark, but not Tali, and there's no
      camera. Placing Tali and adding a camera is open work for step 5.
- 2026-11-22: **probe runs restored.** The mod is deleted. The game folder matches the
  record except for rewritten TOCs (none names the mod), `GamerSettings.ini` and the
  proxy's log, as in 7a. All 38 saves match the record after `Local_Profile` was restored
  from the zip.
- 2026-11-22: **step 3 done.**
    - **Schema:** `scene.conversation` (`with`, alternating `lines`, `replies` keyed by
      choice id with `wheel`, `paraphrase`, `line` and `answer`), with validator rules and
      tests. Recorded in `docs/schema-evolution.md`.
    - **Storylet:** `me3.scenes.tali_after_peace`, with choices `home` (30001,
      `me3.mod.tali_talk_home`) and `war` (30002, `me3.mod.tali_talk_war`). The reply
      bools are renamed from `reply_a` and `reply_b`.
    - **New model:** the storylet couldn't fire in simulation, because nothing wrote
      Tali's in-party bool (17838) or `Had_R2` (19696). Now the dreadnought's
      `tali_rejoins` outcome (transition 250, gated by the lifted 178) and a new
      `me3.rannoch.tali_after_rannoch` (transition 2035, gated by the lifted 847) write
      them. `meplot lifted` finds both conditions and both transitions the same as the
      game's.
    - **Simulation:** with all 148 storylets firing, seeded runs where the conversation
      fires (7, 8 and 13, choosing peace) are identical with and without its `scene`. The
      new storylets change other seeds' runs, as any new storylet does.
- 2026-11-22: **step 4 done.** A change set's `conversations:`
  (`compile/conversations.ts`) takes the storylet, the conversation's package, `res_ref`,
  node ids, first TLK id, optional diagnostic bools, and the host: level, template
  conversation, sequence, the check and output to splice onto. It checks the storylet's
  one mod-owned condition, its one played bool and each choice's one bool. It writes
  `tlk-strings.xml` and `conversation-spec.json`, and adds the condition to the `.cnd`.
    - **Structure:** Tali's lines become unskippable entries, and Shepard's line between
      them an auto-continue reply. The wheel is on the last opening entry, and each reply
      leads to an answer entry that ends the conversation.
    - **Line length:** about 15 characters a second, at least 2.5 s.
    - **Ids:** `changes/talitalks.yaml` uses `res_ref` 90011 (the probe used 90010), node
      ids from 9001101 and 9001201, and strings 61250010-61250018. Its diagnostics are
      30004-30006 on the start's outputs.
    - **Change from the plan:** the Decisions put the ids "in the content". They are in
      the change set, as the email's TLK ids are.
    - **For step 5:** the spec's paths are under BioGame, so the tool now takes the game
      dir and an output folder. It copies the template's face sets, and replies have a
      `type`.
- 2026-11-22: **step 5 done.** `add-conversation <ME3 game dir> <spec> <out dir>` builds
  the compiled spec.
    - **Read-back:** it checks each node's struct and links, its line, length and bool,
      and the start branch against the spec.
    - **Comparison:** it compares the copy with Leviathan's file export by export, and
      fails on anything removed or changed outside the splice. Tali's build adds 65
      exports and 10 imports. It changes only 847's check, the `Tali` sequence and the
      shader cache.
    - **Face sets:** they now come from the template conversation.
    - **Staging:** the probes showed `stage: copy` (R2's bindings) walks Shepard to R2's
      mark by the drive core while Tali stays at her console. `stage: owner` binds only
      Tali and is untested in game. It's a change-set option (`host: stage`), to be chosen
      in step 7's plan.
- 2026-11-22: **step 7 planned and reviewed** ("Step 7: the in-game run"). Eight findings,
  all resolved: per-line diagnostic bools, stall instructions, both staging builds up
  front, a nonzero paraphrase on the auto-continue link, a loop check, and expected values
  for the save check.
- 2026-11-22: **step 7 run** ("Step 7: the in-game run"), with the `owner` build.
    - **The baseline was skipped.** PlotHarness can't `plot set` bool 30003: it lies past
      the end of the save's plot table (25,120 bools). Reads there return the default,
      false, which is what run 1 needs, and the loop check tests the same thing.
    - **Run 1:** everything played but Shepard's opening line, "Good thoughts, I hope."
      Tali's second line started 8.51 s after her first, and 30011 was never written.
      Rerun with the `copy` build (Shepard walked to the drive core), then with the reply
      unskippable (a one-off builder option, since removed): the same each time.
    - **Cause:** an auto-continue reply is a silent pass-through. None of LE3's 21,179
      auto-continue reply strings is in any TLK, and R2's Shepard lines without a wheel
      are standard replies with no paraphrase text (`docs/debugging.md`). The Review's
      precedent was wrong: R2 opens entry, pass-through, entry.
    - **Fix:** the compiler makes Shepard's opening lines standard replies whose
      paraphrase is the id after the scene's strings, which no TLK holds (61250019 here).
      The rebuilt level is `b5c17671`.
    - **PreLoad Done (30006) never fired,** in this run or in the probes. Expected true in
      the plan; it isn't a failure.
- 2026-11-22: **step 7 passed** with the fixed build, `stage: owner`.
    - **Run 1** ("Build a house there."): 30003 and 30007, then 30011 8.51 s later, 30008
      2.54 s after that, 30001 when chosen, 30009 5.23 s later and 30004 6.63 s after
      that. Never 30002 or 30005.
    - **Loop check:** 9001 false, and Tali's usual talk.
    - **Run 2** ("The war isn't over."), after a reload that cleared run 1: the same
      opening gaps, then 30002, 30010 6.13 s later and 30004 7.95 s after that. Never
      30001, 30005 or 30009.
    - **Save dependency:** a save made after run 2 loaded with the mod deleted, with no
      warning. 30002-30004, 30007, 30008, 30010 and 30011 read true; 30001, 30005, 30006
      and 30009 false. Tali's usual talk played, from Leviathan's level.
    - **Staging:** with `owner`, Shepard and Tali stayed at her console, and the camera
      cut to close-ups. `owner` stays the change set's choice.
    - **Restored:** the test save deleted, all 38 saves match the record after
      `Local_Profile` was restored from the zip, and the game folder matches except for
      rewritten TOCs (none names the mod), `GamerSettings.ini` and the proxy's log.
- 2026-11-22: **step 8 done.** `docs/compiling.md` (new conversations, and the run),
  `docs/modding.md`, `docs/gamedata.md`, `docs/debugging.md` and
  `docs/schema-evolution.md`, and both plans.
