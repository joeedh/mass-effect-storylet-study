# Step 7b: a new conversation with choices, Tali after peace

Step 7 of `2026-11-10-in-game-storylets.md`, second half. 7a (`2026-11-21-new-scene.md`)
compiled a storylet into an LE3 email. 7b compiles one into a conversation: speakers,
lines and a choice whose replies write plot state. Picked with the user, 2026-11-21: the
host is Tali's own level files, and the scene is Tali after peace.

## Goal

- A storylet the game never had plays as a conversation with Tali in engineering, after
  Rannoch ends in peace, and Shepard's reply sets a mod-owned bool.
- Find out how an unvoiced line's timing works.
- Compile it from the content, as 7a did: the conditional, transitions, strings and the
  conversation itself come from a change set.

## What is already known

- **No config route places a conversation** (7a step 8, from the game's files):
    - `BioWorldInfo.PlotStreaming` and `StreamingLevels` are per-level properties, not
      `config`.
    - BioWare's DLC place content by overriding level files.
    - The base game's DLC slot levels are either taken (`BioD_Nor_100CabinDLC`) or never
      streamed (`BioD_Nor_203DLC`).
- **Tali's level.** Her Normandy conversations and their Kismet are in
  `BioD_Nor_405Engineering.pcc` and `BioD_Nor_405Engineering_LOC_INT.pcc`.
    - Three copies exist: the base game's; the Extended Cut's (`DLC_CON_END`, mount
      priority 2900); and Leviathan's (`DLC_EXP_Pack001`, 2999). The game loads
      Leviathan's, 0.92 MB and 4.36 MB.
    - Our mod mounts at 4610, so its copies replace Leviathan's and must be built from
      them.
- **How talking to Tali starts a conversation** (Leviathan's copy, Kismet export, sequence
  `Tali`):
    1. `SeqEvent_Used_1` → `SeqAct_Gate_3` → `BioSeqAct_InterruptAmbientConversation_1`.
    2. Then `BioSeqAct_PMCheckConditional_4` (847):
        - true: `SeqAct_Teleport_0` → cinematic mode → `SFXSeqAct_StartConversation_1`
          (`norhen_tali_relationship2_d`) → conditional 227 → cinematic mode off;
        - false: the `Lev_Ambients` sequence, then transition 126 →
          `SFXSeqAct_StartAmbientConv_0` (`norhen_tali_ambs_a`, her ambient hub: 2 starts,
          95 entries, 66 replies).
    - So BioWare's gate for a full dialogue is a conditional in front of
      `SFXSeqAct_StartConversation`. Ours can be another, checked before 847.
- **Writing plot state from a conversation** takes a transition: entries and replies run a
  state transition by id. A new transition id in a mod's own map runs (proved 2026-11-18,
  `2026-11-18-effects-and-gating.md`). The map comes from the starter kit's "Add
  PlotManager data" add-in. That add-in also writes an empty `Conditionals<DLC>.cnd`,
  replacing any there, so it runs before our `.cnd` goes in.
- **Mod-owned ids, strings and the conditional** work as 7a proved: state ids 30000-30099,
  conditionals and transitions 9000-9099, strings 61250000-61250099 (below 2^27), all in
  `content/campaign.yaml`.
- **Tooling** (7a "What is already known"):
    - `LegendaryExplorerCore` reads and writes conversations (`ConversationExtended`) but
      has no add-node API.
    - Cloned nodes share their `InterpData` unless the whole tree is cloned.
    - me-gamedata-export already writes `.cnd` files, transition maps
      (`write-transitions`) and TLK and config entries (`add-emails`).
- **Unvoiced lines:** a node lasts as long as its `InterpData`. The Dialogue Editor's
  `bNonTextLine` keeps an empty node from being skipped. Placeholder FaceFX needs a track
  as long as the line, "or it may get cut off". No subtitle timing rule is documented.
- **The harness** logs Kismet conditionals and transitions, and plot writes. It doesn't
  log conversation-evaluated conditionals in LE3. A transition a conversation runs should
  appear as its writes.

## Decisions

- **Host: override Tali's two files**, built from Leviathan's copies. This is the smallest
  override that reaches her. It conflicts only with mods that change the same files. Our
  copies carry Leviathan's and the Extended Cut's changes, since Leviathan's already does.
- **Start: a new Kismet branch in front of 847.**
  `BioSeqAct_InterruptAmbientConversation_1` goes to a new `BioSeqAct_PMCheckConditional`
  (9001):
    - true: the same teleport and cinematic nodes as 847's branch, then a new
      `SFXSeqAct_StartConversation` with our conversation, then cinematic mode off;
    - false: on to 847, as now.
- **The conversation: a clone of a short Tali dialogue**, with its whole tree cloned
  (nodes, `InterpData`, FaceFX). Then set its strings, speaker, conditionals and
  transitions. Building nodes from nothing has no API, and a clone keeps the camera and
  timing structures the game expects. Step 1 picks the template.
- **The scene** (content, `content/me3/scenes.yaml`):
    - `me3.scenes.tali_after_peace`, `trigger: player`.
    - Requires a new mod condition (`me3.cond.9001`): 216's terms, peace (17789), and a
      mod bool `me3.bool.30003` false. Its first line runs transition `me3.trans.9003`,
      which sets 30003, so it plays once.
    - Two choices. Each sets its own mod bool (`me3.bool.30001`, `me3.bool.30002`) through
      a new transition (`me3.trans.9001`, `9002`).
    - The text is ours: Tali speaks two or three lines, Shepard picks a reply, and Tali
      answers each.
- **Schema: `scene: {conversation: ...}`** alongside `email`. Its fields: the speaker, the
  opening lines, and per choice the reply's paraphrase, its full line and the answer. The
  storylet's existing `choices` hold each reply's effects. The engine ignores the scene,
  as it does an email.
    - The validator requires a player-triggered, non-repeatable ME3 storylet whose choice
      effects set mod-owned bools to true.
    - `seen()` isn't needed: the once-only flag is an explicit mod bool, like the email's
      int.
- **English only.** The conversation is in `_LOC_INT`. A game set to another language
  loads its own `_LOC_<lang>` copy, which lacks it, so the new branch must not fire there.
  Step 1 checks what the `StartConversation` does with a conversation it can't find, and
  the plan adds a language guard if that is unsafe.
- **Building: a new me-gamedata-export command** (`add-conversation`), fed by a JSON spec
  that `storylet compile` writes. It copies the two files into the mod, clones the
  template and edits the Kismet. The transitions go through `write-transitions`, and the
  `.cnd` and strings as in 7a.

## Steps

1. **Study the template and the Kismet** (offline):
    - Pick the template: a short Tali dialogue (`_d`) with one choice of two replies. List
      its exports (conversation, `InterpData`s, FaceFX, Wwise events) and what cloning its
      tree takes.
    - Decompile `SFXSeqAct_StartConversation` and the conversation start path. What does a
      missing conversation do?
    - Read how an entry's line, speaker, `InterpData` length and `bNonTextLine` interact,
      and how a reply's transition and its argument are stored.
    - Check 847's and 227's code, and what `SeqAct_Teleport_0` and the cinematic nodes
      need.
2. **Schema and storylet:** `scene.conversation`, validator rules, the storylet, tests,
   and a `schema-evolution.md` entry. Seeded simulations unchanged.
3. **Compiler:** a change set's `conversations:` gives conditional 9001, transitions
   9001-9003, strings, and the spec JSON. Tests.
4. **Tool:** `add-conversation` in me-gamedata-export. It reads its result back:
    - the new conversation's nodes, strings, transitions and conditionals;
    - the Kismet links;
    - a diff of the two files against Leviathan's showing only our additions.
5. **Build the mod:** a new starter-kit mod with the PlotManager add-in, then the
   transitions, `.cnd`, strings, mail list unchanged and the two level files.
6. **In game.** Plan the run with a review:
    - `Save_0010`, `plot set` peace, then talk to Tali in engineering;
    - each reply, in two runs;
    - the line timing;
    - the baseline (peace false: her usual conversation);
    - the save dependency;
    - restore.
7. **Records.** `docs/compiling.md`, `docs/modding.md`, `docs/gamedata.md`,
   `docs/debugging.md`, `docs/schema-evolution.md`, both plans.

## Risks

- **The clone is the hard part.** Conversations reference many exports. A missed one
  crashes or silences the scene. Step 4's read-back and diff are the guard. If cloning
  stalls, fall back to editing an unused copy of a Tali conversation in the same file (the
  base game's unused copies show some exist).
- **Unvoiced timing.** Lines may flash past or hang. The run tests it, and the fix is the
  `InterpData` length per line.
- **The PlotManager add-in** replaces our `.cnd` and adds a startup package. The order is
  fixed in step 5.
- **Overriding Leviathan's files** ties the mod to Leviathan's version. Every LE install
  has it, but another mod that edits engineering would conflict.
- **The teleport and cinematic nodes** may assume 847's scene. Step 1 checks, and the
  branch may need its own.
- **Other languages** (Decisions).

## Sources

- 7a's plan and its Sources (`2026-11-21-new-scene.md`).
- Legendary Explorer wiki: "Mass Effect 2 & 3: Redirecting, Replacing and Adding Audio to
  Conversations".
- The Kismet and conversation exports in `build/gamedata/le3/`.

## Status

- 2026-11-21: plan written. Not yet reviewed.
