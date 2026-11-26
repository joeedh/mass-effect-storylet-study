# Compiling the storylet graph into the game

## Goal

Make the storylet graph, not only change sets, compile back into each game's plot logic.

- A change anywhere in the graph, to a storylet or to one game check or write, compiles
  into a mod through proven routes (`docs/modding.md`, `docs/compiling.md`).
- Every place the game checks or writes plot state is known to the tools, and the content
  says which storylet stands for it, or that none does.
- This is step 10 of `2026-11-10-in-game-storylets.md`. That plan's "compile, don't host"
  and "the mod is the difference from vanilla" decisions still hold.

## Why the current content can't do this alone

`storylet kinds` on 2026-11-24:

| Part of the content                                 | Count              | Known place in the game                                 |
| --------------------------------------------------- | ------------------ | ------------------------------------------------------- |
| Lifted conditions                                   | 163 (+3 mod-owned) | yes: BioWare's conditionals, matched by `meplot lifted` |
| Observed effects                                    | 1735               | partly: 469 storylets, choices, outcomes bound to calls |
| Authored `requires` and `when` not bound to a gate  | 571 (446 + 125)    | no; 31 more are bound to the game's gate                |
| Simulation-only (`story.*`, policy, war-asset sums) | 220                | none                                                    |

- **The storylets are coarser than the game.** ME1's romance is a chain of Normandy
  conversations with their own gates and a counter; the content has one choice. A coarse
  `requires` has no single game gate to compile to, and the chain's middle steps can't be
  changed because the model doesn't have them.
- **Splitting by hand doesn't scale.** Counted from `conversations.json`, with a start
  entry or node counted when it has a check or a transition:

    | Game | Conversations (touching plot) | Start entries (with a check or transition) | Nodes with a check or transition |
    | ---- | ----------------------------- | ------------------------------------------ | -------------------------------- |
    | LE1  | 490 (431)                     | 1712 (1308)                                | 6971                             |
    | LE2  | 1224 (858)                    | 3963 (2624)                                | 10549                            |
    | LE3  | 2239 (1830)                   | 7821 (4722)                                | 21612                            |

    Kismet adds 1825–7868 conditional checks and 8791–20639 transition calls per game
    (`usages.json`).

- **Many edits need no new machinery.** A conditional or transition used at one site only
  can be changed through the existing routes, and that changes exactly that site: 898 of
  2053 conditionals and 3357 of 4660 transitions in LE3 (the review's count). Sites that
  share an id need the package rewritten.

## Decisions

- **Two layers.**
    - **The game layer:** one unit per plot op, a check or a transition call, at its site,
      with its backward gate. `src/meplot/gates.ts`'s `GateFinder` already walks this (the
      Kismet path, the starting list, the node graph); the game layer is its output for
      every op, grouped by conversation or Kismet sequence. It is written to
      `build/gamelayer/<game>/`, never committed, and regenerated from each user's own
      exports.
    - **The story layer** is today's `content/`: storylets that name arcs, and carry what
      the game doesn't have (player policy, simulation choices, `notes`). It stays the
      simulation's model.
    - **The mapping links them:** each storylet, choice and outcome names the units it
      stands for. A story-layer change compiles through the mapping; a unit change
      compiles directly.
- **Units are named without packages.** A unit is the conversation's path with case
  folded, plus node kind and index, or a Kismet op's path inside its sequence. An edit
  goes to every used copy; copies with no used flag are dropped. LE3 has 307 conversations
  with several used copies, and paths that differ only in case (`norgth_legion_d_D` and
  `_d`).
- **Unchanged units export as themselves.** A unit's check is the conditional or bool it
  checks, and its effect the transition it runs, each also decoded into the expression
  language for analysis. Only changed units are compiled.
- **Opaque elements are kept, not modelled.** Conditionals that read scene state or
  skills, Kismet branches on level variables, and transition elements that aren't plot
  writes stay references to the game's objects. A change that needs one edited is refused,
  naming it.
- **Edits go to every language.** Conversations live in `*_LOC_<lang>.pcc` packages (all
  2589 used copies in LE3 are `_LOC_INT`). An edited node is written into each language's
  copy, as `add-strings` writes every language's TLK. In-game proofs use INT.
- **What may be committed** (written into `docs/data-sources.md` before step 6):
    - mapping refs a person accepted, per storylet, as unit names only;
    - change sets naming units;
    - never strRefs, check code, element lists or the game layer's proposals and coverage
      lists, which stay in `build/`.
- **Validation works without exports.** The loader checks mapping refs' syntax only.
  Whether a unit exists is checked when an export is present, as `meplot lifted` does.
- **The simulation doesn't run the game layer** in this plan. It would need a model of
  where and when the player reaches each unit (open questions).
- **No text.** Units carry string ids only; nothing prints or commits game text.
- **LE3 and LE2 first** (the order of work, 2026-11-25): the first large change is in ME2,
  so step 1 is proven in both. LE1 follows.
- **Map as changes reach.** The game layer is generated whole, since it is cheap, but
  units are mapped only where a change or its reach touches them. Coverage is reported,
  not aimed at.
- **The editor writes mods** (the user's decisions, 2026-11-24 and 2026-11-25): the C++
  level and storylet editor in `C:\dev\me-storylet-level-editor` owns every write to a
  package. That covers Kismet edits, conversation authoring (its MVP is custom unvoiced
  conversations), conditionals (LE3's `.cnd`, and LE1's and LE2's compiled UnrealScript),
  transitions, TLK strings, a mod's Coalesced file and package building.
    - me-gamedata-export keeps the reading side: the JSON export and the inspection
      commands.
    - Its builders (`add-conversation`, `write-transitions`, `override-transitions`,
      `add-strings`, `add-emails`, `compile --write-cnd`) are interim. They stay in use
      until the editor replaces them, and get no new features, such as an LE2 route.
    - This plan stays in this repository. Its steps are this repository's TypeScript and
      the exporter's reading side. Step 1's proof is made by hand in Legendary Explorer;
      the command for that edit, and step 8's package edits, are the editor's.

## Steps

1. **Prove an edit to an existing node, in LE3.** Change one start entry's check to a
   mod-owned conditional, in an overridden `_LOC_INT` package, and play it. Nothing has
   overridden a LOC package yet: the Legion and Tali mods added conversations to the level
   file, which needs no LOC file. The proof doesn't need a command: make the edit by hand
   in Legendary Explorer's dialogue editor. The command belongs to the editor, checked as
   `add-conversation` is: read back, and compared export by export with the original
   outside the edit.
2. **Every way a conversation starts.** `src/meplot/graphs.ts` recognises only
   `*StartConversation` (1490 in LE3's used Kismet). In LE3, 704 of the 1662 used
   conversations that touch plot have no start the review could resolve. Target: every
   such conversation started, or listed with the reason.
    - **The export first.** `kismet.json` holds only packages with one of the exporter's
      11 relevant classes (`Graphs.cs`, checked 2026-11-24), and neither
      `SFXSeqAct_StartAmbientConv` nor `BioSeqAct_FaceOnlyVO` is one. It has no Matinee
      tracks either. Add the start kinds to the exporter, and bump the schema.
    - **Start kinds:** `SFXSeqAct_StartAmbientConv` (1318) and `BioSeqAct_FaceOnlyVO`
      (2904) in Kismet.
    - **Leads from the level tool's review, to verify:**
        - 543 of the 704 have only ambient starts.
        - `SFXInterpTrackPlayFaceOnlyVO` in Matinee is the only start of 18, and a
          `SeqVar_Object`'s `ObjValue` the only start of 13.
        - `BioSeqEvt_Conversation` fires from a conversation, so it isn't a start.
        - Searching every property leaves 2 conversations with no start reference.
        - Remote events over-connect (a Normandy walk) unless scoped to the levels loaded
          together.
    - **Plot streaming:** `BioWorldInfo.PlotStreaming` maps virtual chunk names to chunks
      behind conditionals (133 elements in four `BioP_Global*` packages, by the level
      tool's count). `usages.json` doesn't record those conditionals' checks yet.
3. **The unit, on four prototypes.** Legion's room (`norgth_legion_d`, re-entered with
   state), Tali's engineering talk (one start), one Kismet-only op in LE3, and one LE1
   conversation with several used copies.
    - **The order rules:** the first passing entry wins, in start lists and in reply entry
      lists (`gates.ts`, `debugging.md`); a reply shows if its check passes. Check a few
      of the start entries that sit after an unchecked one and so could never play under
      that rule (28 in LE1, 39 in LE2, 138 in LE3). Either they are dead content or the
      rule is incomplete.
    - **The format:** storylet YAML with a `site:` scene, or a typed JSON model beside the
      content. Record it in `docs/schema-evolution.md`. Start from the scene format's
      conversation graph (`src/storylet/compile/convgraph.ts`, `conversation-graph.json`
      version 2), which already models entries, replies, checks and starting lists.
4. **Generate LE3's game layer** from `GateFinder` over every plot op, grouped by
   conversation and sequence. Report counts per kind and per opaque reason, and the gates
   capped at 48 paths.
5. **Check it against the game.** Test what can fail, not a re-emit of the game's own ids
   (the parent plan's review, finding 10). The conditional byte round trip already exists
   (3707 of 3748 in LE3, `compiling.md`).
    - **Against real runs:** the order of checks and writes in PlotHarness logs from the
      Legion, Tali and Rannoch runs, against what each unit's gate and the order rules
      predict.
    - **Against edits:** step 1's exporter check, on every edit compiled.
6. **The mapping.** Add the commit rule to `docs/data-sources.md`. A tool proposes each
   storylet's, choice's and outcome's units from what it reads and writes, into `build/`;
   accepted ones go into the content (a schema change, recorded).
   `storylet coverage --units` reports per storylet (mapped, partly, unmapped) and per
   plot-touching unit (covered or not), as counts.
7. **Coarse against fine.** For each mapping, compare the storylet's `requires` with its
   units' gates (every-path checks, as `docs/plans/2026-11-20-gating.md` does). Each
   disagreement is a content error to fix, or a simplification for `notes`.
8. **Compile unit changes.** A change set's `sites:` edits a unit's check or transition. A
   single-site id goes through the existing routes; a shared id rewrites the site's
   packages with step 1's command, in the editor. Two edits to one package merge into one
   copy, including the packages our mods already override (`BioD_Nor_405Engineering`,
   `BioD_Nor_204Gth`).
9. **Compile story-layer changes through the mapping.** A storylet's changed `requires`
   becomes a gate at each mapped unit's entry point; a changed effect becomes a transition
   change. Refuse what the mapping can't carry, naming the units. Prove one in LE3 on a
   storylet mapped to several units.
10. **Reach.** Extend the existing reach report and `meplot uses` from changed
    conditionals to changed variables and transitions, through the game layer. Add a check
    that every critical-path unit keeps a gate that can pass under the overlay (every-path
    gates; a capped gate counts as unknown).
11. **LE2 and LE1.** Steps 1–5 for each. Neither has a proven level or LOC override, so
    step 1's proof comes first there too. LE1's difference to watch is how PlotHarness
    attributes conversation writes (`debugging.md`).

Each step gets its own short plan if it outgrows a paragraph here.

## Risks / open questions

- **Size.** LE3 alone has about 21600 plot nodes, and its Kismet 7868 conditional checks
  and 9947 transition calls, besides bool checks. The generator and reports must run in
  minutes and summarise, not list.
- **Game patches.** Unit names are stable for one game version. The export manifest hashes
  only the plot files; `packages.json` records sizes. Hash the packages the mapping and
  edits name, so a patch is detected.
- **Gate walks are capped** at 48 paths per object. A capped gate can't be checked
  exactly; it is listed as such.
- **Native rules stay native.** ME3's ending logic and war-asset totals are outside plot
  logic; the game layer reaches their inputs only.
- **The mapping may be many to many.** A hub conversation can serve several storylets.
  Step 6 has to say which storylet owns a unit's change when two map to it.
- **A model of visits**, for simulating the game layer later. From the exports today:
    - where a unit is: the level package of its Kismet sequence, grouped by map (`BioP_`,
      with its `BioD_` and `BioA_` levels);
    - how it starts: the event the gate walk stops at, `SeqEvent_Used` (2522 in LE3: the
      player's choice), `SeqEvent_Touch` (1072) and `SeqEvent_LevelLoaded` (1092), roughly
      automatic, and the galaxy map's events;
    - when a level is in: `BioSeqAct_SetStreamingState` and
      `SFXSeqAct_SetMultipleStreamingStates` behind plot checks.

    Missing: which levels each streaming state loads (each map's `StreamingStates`, not
    exported yet), and how travel between maps works. Whether the player goes stays
    policy.

## Review

A fresh-context reviewer read the first draft with the code, docs and exports, and counted
from the exports with its own scripts. Findings and resolutions:

1. **Editing a node in place overrides a LOC package, which is unproven** (high).
   Confirmed: all 2589 used copies in LE3 are `_LOC_INT`; the Legion mod overrode only the
   level. Resolved: step 1 is now that proof; edits go to every language's copy; the wrong
   "as the Legion mod did" is gone.
2. **Many conversations have several used copies** (high). Resolved: units are named
   without packages, case folded; edits go to every used copy.
3. **`StartConversation` is not the only start** (high). Confirmed: 1318
   `StartAmbientConv` and 2904 `FaceOnlyVO` in LE3's used Kismet. Resolved: step 2.
4. **A simpler route without a generated layer** (medium). Partly taken. The game layer is
   now `GateFinder`'s output, not a new extraction, and single-site ids use the existing
   routes (step 8). It isn't deferred, because exporting the whole graph needs coverage
   over every unit (step 6).
5. **The round trip passed by construction** (medium). Resolved: step 5 tests against
   PlotHarness logs and edits instead; the conditional round trip already exists.
6. **The order rule has unexplained cases** (medium). Resolved: step 3 states it for entry
   lists too and checks the starts that could never play.
7. **The Kismet unit was undefined** (medium). Resolved: a unit is one plot op and its
   backward gate; step 3 adds a Kismet-only prototype.
8. **Validation would need the exports** (medium). Resolved: syntax only without them.
9. **The mapping could become an index of the game** (medium). Resolved: only accepted
   refs per storylet are committed, no strRefs or code; the rule goes into
   `data-sources.md` before step 6.
10. **Two counts couldn't be reproduced** (low). Resolved: each column now says what it
    counts; "gated" starts are those with a check or a transition.
11. **Native transitions aren't LE1's difference** (low). Resolved: the LE1 prototype is a
    conversation with several used copies; step 11 names PlotHarness attribution.
12. **Patches to level and LOC packages wouldn't be detected** (low). Resolved: hash the
    packages the mapping and edits name (risks).
13. **Housekeeping** (low). Resolved: step 10 added to the parent plan; edits merge with
    our own overriding mods (step 8); reach extends the existing reports (step 10).

### Cross-plan review (2026-11-25)

A second fresh-context reviewer read this plan with `2026-11-25-path-summaries.md`,
`2026-11-24-storylet-system-review.md` and the editor's milestone 1 plan, against the
user's goal: large narrative changes, such as Shepard indoctrinated by the Reapers at the
start of ME2. Findings, and where each stands:

- **Gaps against the goal:**
    1. **Every route is LE3-first, but the example is ME2** (high). Checked:
       `ConversationBuilder.cs` hard-codes LE3, and `mod_ids` has only `me3`. Open: an LE2
       plan (level and LOC override proof, conversations, `mod_ids`, TLK strings), in the
       editor for the package writes.
    2. **Nothing carries mod state from ME2 to ME3** (high). LE3's import regions don't
       copy every id. Open: prove one mod ME2 bool reaches LE3 before choosing LE2 mod
       ids.
    3. **The scene format is the MVP but scheduled late** (high). Open: move
       multi-speaker, branching scenes with male and female text up to "Now" in the system
       review.
    4. **ME2's story layer is too coarse for companion reactions** (medium). Open:
       generate ME2's Normandy units when a change needs them.
    5. **Nothing checks the critical path** (medium). Open: a check that every
       critical-path unit keeps a gate that can pass under an overlay.
    6. **ME2's opening is voiced cinematics** (low). Open: the first beat is a new scene,
       not an edit to the prologue.
- **Ownership:**
    1. **The editor's plan didn't match its MVP** (high). Resolved by the user: the editor
       owns conversation authoring and every mod write (Decisions). Relayed to the
       editor's session to update its plan.
    2. **Two tools would write one package** (high). Resolved by the same decision: one
       writer.
    3. **The contract has no single owner** (medium). Open: document the edit request the
       editor reads (today's `conversation-spec.json`) in `docs/gamedata.md`, versioned.
    4. **Start kinds, plot streaming and gates are planned twice** (medium). Open: the
       exporter emits start kinds and plot streaming (step 2); the editor verifies them;
       gates stay in `gates.ts`.
- **Where this plan lives** (the user's question): stays here, as above. Its outputs are
  used here, and the editor's part is carrying out edits.
- **Order:**
    1. **Whole-graph coverage comes before the MVP** (high). Open: the reviewer's order is
       the system review's steps 1 and 2, overlays, the scene format, the LE2 route and
       the ME2-to-ME3 proof, step 1 here, the path-summary export and summariser, then
       steps 4–10 as changes need them.
    2. **The summariser needn't wait for this plan** (medium). Open: the user decided it
       waits; the reviewer notes it needs only the bundle.
- **Simpler alternatives:**
    1. **Full mapping coverage isn't needed** (medium). Open: generate the game layer, but
       map units as changes reach them, and report coverage without targeting it.
    2. **The editor's milestone 1 rebuilds visit data the exporter could emit** (medium).
       Relayed to the editor's session.
    3. **Several edits will land in one ME2 level early** (low). Open: move step 8's
       per-package merge up, with the LE2 route.
    4. **The path-summary export is all at once** (low). Open: the first bundle needs only
       conversations, strings, speakers and the wheel.

## Status

- 2026-11-24: plan written and reviewed; the review's findings are folded in. Step 1 is
  next.
- 2026-11-24: `2026-11-24-storylet-system-review.md` turns change sets into overlays. Step
  8's `sites:` becomes an overlay section, and step 9 waits for `seen()` to compile (that
  plan's Soon 7).
- 2026-11-25: `2026-11-25-path-summaries.md` adds text, speakers, the wheel, the journal
  and actors to the export (its step 1), sharing step 2's schema bump if they land close
  together. Its summariser is built after this plan.
- 2026-11-25: the user decided the editor writes every mod, and that this plan stays here.
  The cross-plan review is recorded under Review.
- 2026-11-25: renamed from `2026-11-24-graph-export.md`: "export" now means reading the
  games only. The user adopted the cross-plan review's order (the parent plan, "Order of
  work"): step 1 in LE2 and LE3 after the ME2 route, mapping as changes reach, the
  critical-path check in step 10, and the summariser right after the path bundle.
- 2026-11-26: the scene format plan is done. Its conversation graph is the starting point
  for step 3's format (noted there).
