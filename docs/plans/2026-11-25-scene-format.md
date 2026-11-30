# The scene format: conversations with several speakers and branches

Status: done (2026-11-26). This is step 5 of `2026-11-24-storylet-system-review.md` (its
Soon 9 and review item 12), and stage 3 of the order of work in
`2026-11-10-in-game-storylets.md`.

## Goal

- A storylet's conversation scene can express what large narrative changes need, starting
  with the indoctrination scenes at the start of ME2:
    - several speakers, including Shepard speaking outside a choice and a speaker who
      isn't in the host level (a voice in Shepard's head);
    - lines in any speaker order, conditional lines and exclusive variants;
    - wheel replies that lead on to more lines, investigate replies that return to the
      wheel, and a second decision later in the same conversation;
    - male and female text for a line.
- The scene lowers to a node-level conversation graph, which is the editor's writer's
  input. Every id the writer needs is in it, allocated here; the writer allocates nothing.
- The MVP stays custom unvoiced conversations. Cameras, gestures, animations, VO and
  cinematic stage marks are out.

## What exists today

- `ConversationScene` (`model.ts:140`): `with:` (the owner), `lines:` alternating owner
  and Shepard, the owner's first and last, then `replies:` keyed by the storylet's choice
  ids, each `{wheel, paraphrase, line, answer}`. Each answer ends the conversation. Lines
  are one-key maps (`loader.ts:810`); two replies can't share a wheel slot
  (`loader.ts:850-852`).
- The validator (`validate.ts:257-275`): ME3 only, `trigger: player`, not repeatable,
  choices and no outcomes, replies exactly the choices.
- `compile/conversations.ts` lowers the scene to entries and replies in `buildSpec`
  (`:440`), and writes `conversation-spec.json` for me-gamedata-export's
  `add-conversation`.
    - String ids follow from `strings:` in scene order. Node ids follow from `node_ids:`,
      entries at +1 and replies at +101.
    - One string id with no text is the paraphrase of every no-wheel Shepard line. Each
      scene today has exactly one such line.
    - A change set has one conversation (`:287`).
    - Diagnostics put one bool on each node that sets none, counted for alternating lines
      (`:381-384`).
- The ids are tight. `talitalks` and `legion-ceasefire` each use all 10 TLK ids they were
  given, and each has one conditional id. The whole me3 TLK range is 100 ids. There are no
  me2 `mod_ids` yet; the ME2 route (stage 4) adds them.
- `tlk-strings.xml` holds the Male section only (`compiling.md:490`). The interim builders
  get no new features (`2026-11-24-graph-compile.md`, "The editor writes mods"). The
  editor's milestone 1 rebuilds today's spec exactly, and leaves TLK writing and the new
  needs for later
  (`me-storylet-level-editor/docs/plans/2026-11-25-conversation-round-trip.md`).
- The editor's speaker research (`me-storylet-level-editor/docs/conversation-speakers.md`)
  measured how vanilla LE2 and LE3 bind speakers. The facts this plan relies on:
    - speaker indices: -2 the player, -1 the owner, 0 and up a list of actor tags;
    - no entry is the player's. A Shepard line outside a choice is a standard reply that
      is its entry's only reply, whose paraphrase id has no string;
    - two Shepard lines in a row, or Shepard first, pass through a silent entry;
    - variants are conditional sibling replies with no paraphrase;
    - a speaker with no visible actor is usually an invisible point of interest carrying
      the speaker's tag;
    - most speaker tags are the party (`hench_*`), spawned at run time; LE3's named
      characters mostly come from archetypes.
- Silent entries and auto-continue replies never fire their nodes (`debugging.md:479`,
  `:519`), so they can't set a bool or run a transition.
- The game's checks are per node: each entry and reply has one (`gamedata.md:258-262`). A
  bool check has a polarity, so `b` and `!b` are both bool checks.
- The engine ignores scenes. Each choice's effects are what its reply's node writes; the
  storylet's own effects are what the start writes (the played bool). A storylet with
  choices is available only while one of them is (`engine.ts:295`). An `auto` storylet can
  have choices; 43 do.
- Shepard's gender is `story.shepard.female`, a story variable with no plot ref, so no
  scene condition can compile against it.

## Decisions

- **Two levels, lowered here.**
    - **The authored scene** stays line-level YAML in the storylet. It names speakers and
      lines, never entries or replies.
    - **The conversation graph** is node-level: entries and replies with speaker and
      listener indices, string ids, each node's check, the bool it sets and the transition
      it runs, and the links. It also carries what the writer needs to splice it in: the
      package, `res_ref`, the host level and target, the start conditional, the played
      bool, `stage`, and the diagnostics. It is a typed TypeScript model with a versioned
      JSON form.
    - This repository lowers the scene to the graph, so it can allocate every id. The
      editor's research proposed that the writer add the silent entries and no-wheel
      replies itself. That moves here, and the editor session is told so.
- **The graph is the writer's contract, not yet the game layer's.** Vanilla nodes need
  things authored scenes never use (transition parameters, conditional arguments,
  dialogue-end replies, export ids, several copies). The graph compile plan's step 3
  adopts this model or extends it, once it has prototyped vanilla units.
- **One decision per storylet, with follow-ons.** A storylet is one agency point. A second
  decision in the same conversation is a follow-on storylet:
    - it says `continues: <storylet>/<choice>`, has no `requires`, `trigger` or `priority`
      of its own, and no played bool;
    - the engine treats it as an auto storylet available exactly when its parent's choice
      was the last step, ahead of every priority. So it fires straight after its parent,
      and its choices are evaluated on the state after the parent choice's effects, as the
      game evaluates the second wheel (done in step 6 without a "last step" in the state;
      see its status);
    - this is an engine change. No shipped content uses it, so the digest doesn't change;
    - the compiler stitches the parts into one conversation, after the parent reply's
      lines.
- **The engine and the game must agree on when a conversation plays.** The game starts it
  whenever its conditional holds. The engine skips a storylet whose choices all fail. So
  every conversation storylet, follow-ons included, needs at least one choice with no
  `requires`. The validator enforces it.
- **Investigate replies are explicit.** A reply marked `investigate: true` has no effects,
  must say `back: true` (it returns to the same wheel), and isn't one of the storylet's
  choices. Every other key must be one of the storylet's choices, and every choice must
  have a reply, as now. So every path takes exactly one choice. Investigate replies have a
  slot of their own, apart from the five (measured in step 4; see its status).
- **Conditions are on nodes.**
    - A choice's `requires` becomes its reply node's check. A node reached from several
      places has one check.
    - A line may have `if:`. A false check skips the line. `one_of:` lists variants, of
      which the first that passes plays, or none (changed in step 5: no final
      unconditional variant is needed; only a variant after an unconditional one is
      refused).
    - A skip never leaves an entry with no reply, strands the wheel, or ends the
      conversation early: the lowering gives every step that may play nothing a fallback
      (changed in step 5, from a validator rule).
    - Checks read bound variables only (not `story.*`), and the engine doesn't evaluate
      them. Lines carry no effects, so this can't change what the simulation sees.
    - A check on one bool, either polarity, lowers to a bool check. A condition bound to a
      conditional lowers to that conditional (changed in step 5: no conditional is
      allocated for an unnamed expression; see its status).
- **Bools only on nodes that play.** A choice's bool, a transition, or a diagnostic can't
  go on a silent entry or an auto-continue reply. Diagnostics are part of the graph, one
  per playing node that sets nothing.
- **Speakers.**
    - `with:` stays the owner (-1). `shepard` is the player (-2).
    - `speakers:` declares the rest, in order; the order is the speaker list's. Each has a
      binding:
        - `party: <henchman>`: a squad member, spawned at run time. The storylet's
          `requires` must contain that member's in-party variable as a conjunct, since a
          speaker who resolves to nothing may end the conversation;
        - `existing: <tag>`: another actor in the host's levels, archetype-spawned
          characters included. It is checked against the export when one is present, and
          for syntax otherwise;
        - `voice`: an invisible point of interest the writer adds, with the tag
          `mod_<overlay>_<speaker>`. Adding an actor to a level is the editor's work, and
          an agreed dependency: until its writer does it, `compile` refuses `voice`;
        - `pawn` (a hologram, a streamed-in character) is refused: it needs level editing
          beyond the MVP.
    - `stage: copy` copies the host start's stage and marks; our speaker list is ours.
      Step 2 checks that a copied stage doesn't bind indices we use.
    - Each line is spoken to Shepard unless it says `to: <speaker>`.
    - `if`, `to`, `one_of`, `then`, `back` and `investigate` are reserved, so no speaker
      can use those names.
- **Text.**
    - Any line may be `{male: ..., female: ...}`. Both go under one string id, in the
      TLK's male and female sections. Writing the female section is the editor's work (an
      agreed dependency). Until then, `compile` refuses gendered text. The alternative, a
      gender check on the node, needs each game's way of reading the player's gender,
      which the content doesn't bind.
    - A gendered line lasts as long as its longer text needs.
    - One language in this version: every language's TLK gets the English text, as
      `add-strings` does now.
    - Seconds per line are derived from the text, as now. Unvoiced lines stay unskippable.
- **Ids.**
    - String ids and node ids are taken in order from the overlay's `tlk` and `node_ids`
      allocations. An allocation is a list of ranges, used in the order listed, so adding
      a range later extends it.
    - A graph that fits the version 1 spec keeps today's layout (entries +1, replies +101
      from the start of the first range), so today's scenes compile byte-identical. Other
      graphs number entries and replies straight through.
    - `strings:` and `node_ids:` in a change set become optional; they default to the
      allocation's first id, which is what both conversations use today.
    - The ids aren't in saves, so they may move between versions of a mod. Plot ids stay
      explicit in the content, because they are in saves.
    - Ranges are sized before the indoctrination scenes are written. A scene's needs (one
      string per text, one node per entry and reply, one conditional per non-bool check)
      are reported by `compile`.
- **What `compile` writes.**
    - `conversation-graph.json`: the graph, schema version 2. A change set may have
      several conversations; the file groups them by host level, so each level is built
      once. This lifts the one-conversation rule.
    - `conversation-spec.json` (version 1), as now, only when the graph fits it: the owner
      and Shepard alternating, no checks, no gendered text, no voice, no follow-ons. Then
      the interim builder still works. Otherwise `compile` says the graph needs the
      editor's writer.
    - Host targets are unambiguous in every copy of a level: a sequence path, plus the
      checked conditional's id or the host conversation's start, never `ObjectName_N`.
      Today's `host:` already has that form.
- **Games.** The format is game-neutral. The validator accepts ME2 and ME3 conversation
  scenes. `compile` refuses LE2 until the ME2 route proves an LE2 conversation. LE1 is
  out.

## The format

```yaml
- id: me2.indoc.voice
  trigger: player
  requires: "me2.indoc.time_for_voice && me2.squad.jacob.in_party"
  effects: ["me2.indoc.voice_played = true"]
  choices:
      - { id: resist, effects: ["me2.indoc.resisted = true"] }
      - { id: listen, effects: ["me2.indoc.listened = true"] }
  scene:
      conversation:
          with: jacob
          speakers:
              voice: voice
          lines:
              - voice: You hear it too.
              - shepard: Who's there?
              - shepard: { male: ..., female: ... }
              - one_of:
                    - {
                          jacob: Commander? Everything all right?,
                          if: "me2.squad.jacob.loyal",
                      }
                    - { jacob: Commander? }
          replies:
              resist:
                  { wheel: hostile, paraphrase: ..., line: ..., then: [{ voice: ... }] }
              listen: { wheel: friendly, paraphrase: ..., line: ... }
              ask:
                  {
                      investigate: true,
                      back: true,
                      paraphrase: ...,
                      line: ...,
                      then: [{ jacob: ... }],
                  }

- id: me2.indoc.voice_answers
  choices: [...] # at least one without requires
  scene:
      conversation:
          continues: me2.indoc.voice/listen
          lines: [...]
          replies: { ... }
```

- `answer:` stays, as shorthand for `then:` with one line by the owner, so today's scenes
  load unchanged.
- `then:` lines play after the reply's line. Without `back:`, the conversation ends after
  them, unless a follow-on continues from that choice.

## Steps

1. **The graph model, with no behaviour change.**
    - Add the typed model, its JSON form, and the splice fields.
    - Lower today's scenes into it, and build the version 1 spec from the graph.
    - Check: `talitalks` and `legion-ceasefire` compile byte-identical mod sources, and
      every graph round-trips through its JSON form.
2. **Ids across ranges.** Take ids in order across an allocation's ranges; keep the
   version 1 layout for graphs that fit it; make `strings:` and `node_ids:` optional;
   report each scene's id needs. Check every id against the ledger, as `allocationErrors`
   does now.
3. **Speakers and line order.** `speakers:` with `party`, `existing` and `voice`; lines in
   any order. Lowering adds silent entries between Shepard lines and auto-continue replies
   between two entries; `to:` sets the listener. Lift the validator's ME3-only rule to ME2
   and ME3. Check how a copied stage binds indices.
4. **Replies that lead on.** `then:`, explicit investigate replies with `back:`, and the
   rule that every path takes exactly one choice. Measure from the LE3 export which
   category vanilla's investigate replies use, and whether they share the five slots.
5. **Conditions and variants.** `if:`, `one_of:`, a choice's `requires` on its reply node,
   bool checks and conditionals, and the validator's rules: a final unconditional variant,
   no stranded wheel, and at least one choice with no `requires`. Diagnostics move into
   the graph, on playing nodes only.
6. **Follow-ons.** `continues:` in the loader, validator and engine. Every caller that
   picks the next step (`run`, the explorer, coverage) goes through the one rule. The
   compiler stitches the parts. The digest must not change.
7. **Gendered text.** `{male, female}` in the format and the graph; `compile` refuses it
   until the editor writes the female TLK section.
8. **Output.** `conversation-graph.json` grouped by host level, several conversations per
   change set, and the version 1 spec only when the graph fits. The graph carries the
   `silent` string id, for silent entries' text (see the 2026-11-26 notes with the
   editor). Send the graph's schema to the editor session, with the two dependencies
   (`voice` and the female section), as input to its writer after milestone 1.
9. **Docs.** `schema-evolution.md` (the format, and why), `compiling.md`, and a line in
   the graph compile plan's step 3 that this model is the starting point for its format.

Each step adds tests. Except where step 6 says otherwise, the engine is untouched, and the
digest must not change at any step.

## Risks / open questions

- **Nothing new is proven in game until the editor's writer builds it.** Each of these
  needs an in-game test once it can:
    - an auto-continue reply between two of our entries;
    - silent entries carrying a Shepard line, and carrying the wheel, written as vanilla's
      are: no ConvNode or InterpData, and the `silent` id as their text (the editor plays
      one before relying on it);
    - a `party:` speaker's line, and `stage: copy` with speakers of our own;
    - several no-wheel Shepard lines sharing one paraphrase id;
    - a voice speaker on a point of interest we add, and the name its subtitle shows;
    - a bool check and a mod conditional on our nodes;
    - a skipped conditional line, and a Shepard variant with a final unconditional reply;
    - male and female text in a mod's TLK;
    - a follow-on stitched after a reply's lines. The ME2 route's LE2 voice-speaker test
      covers the voice speaker for LE2;
    - `then:` lines after a reply, and a choice's reply that ends on Shepard's line (a
      standard reply with no entry);
    - an investigate reply: the investigate wheel and its Return, and an answer entry that
      carries the wheel's links. One with owner and Shepard lines only fits the version 1
      spec, so the interim builder can test it now;
    - a skipped Shepard line's auto-continue sibling, a starting list of several entries,
      and a wheel on several entries.
- **Two dependencies on the editor** (`voice`, the female TLK section). The indoctrination
  scenes need both. If the writer can't provide them, the fallbacks are a vanilla voice
  tag through `existing:`, or the owner bound to the player as some vanilla briefings do,
  and no gendered lines.
    - The editor session's answer (2026-11-25): both fit after its milestone 1, but taking
      them on is the user's decision, asked in that session. Until a yes, scenes use the
      fallbacks.
    - Gendered text would come with the editor's own TLK writer: a new file format, with
      no package editing.
    - For the voice speaker, the editor prefers spawning the tagged actor from Kismet at
      run time over appending to the level's actor list. The actor list is native data it
      hasn't parsed yet. The Kismet route needs an in-game test of its own: whether the
      game's lookup by tag finds an actor spawned at run time.
- **A speaker that resolves to nothing** may stop the conversation. `existing:` tags are
  checked only when an export is present.
- **Order rules,** measured in step 5 from how vanilla uses them: every list of nodes the
  game picks one from has its checked nodes first and one unchecked last. That only works
  if the first that passes plays, which the lowering relies on. The graph compile plan's
  unexplained start entries are still open.
- **Id budget.** The me3 TLK range is 100 ids and both conversations used all of theirs.
  Long conversations need larger allocations, sized before they are written.
- **Localisation** is deferred. A mod written now ships English text in every language.

## Review

A subagent with fresh context reviewed the plan against the code, the docs and the
editor's speaker research (2026-11-25). Its findings, and how each was resolved:

1. **The engine and the game disagree when no choice is available** (high). The game
   starts the conversation whenever its conditional holds; the engine skips a storylet
   whose choices all fail (`engine.ts:295`), and investigate-only wheels would loop.
   Resolved: every conversation storylet needs a choice with no `requires`.
2. **Follow-ons leaked through bools and a global priority** (high). The example's
   priority 1000 tied `me2.import.me1_save`. Nothing in the game would set a follow-on's
   played bool. Overlays' autos are never validated together, and the simulation check
   only covered runs that reached the parent. Resolved: `continues` is native in the
   engine. A follow-on is available exactly after its parent choice, ahead of every
   priority, with no `requires`, priority or played bool of its own.
3. **Gendered text and `voice` had no owner** (high). `add-strings` writes only the Male
   section, the interim builders are frozen, and adding a point of interest is level
   editing. Resolved: both are agreed dependencies on the editor, and `compile` refuses
   them until then. The review's suggested gender check isn't available: gender is a
   `story.*` variable. Fallbacks are recorded in the risks.
4. **The ledger is too small, and the id rule ignored multiple ranges** (medium).
   Resolved: ids flow across an allocation's ranges in order. The version 1 layout is kept
   only for graphs that fit it. Ids are step 2, before the scene features. Ranges are
   sized before the indoctrination scenes.
5. **Conditions belong on nodes, not links** (medium). Resolved: a choice's `requires` is
   its reply node's check. A bool check of either polarity needs no conditional.
6. **`if:` skips and Shepard variants relied on unmeasured rules** (medium). Resolved: a
   variant set ends with an unconditional variant (or provably exclusive checks); the
   validator rejects stranding skips; both cases are on the in-game list.
7. **Bools and diagnostics need nodes that play** (medium). Resolved: they never go on
   silent entries or auto-continue replies, and diagnostics are part of the graph.
8. **Implicit investigate replies hid errors** (medium). Resolved: `investigate: true` is
   explicit and needs `back: true`. Every other key must still match a choice. Wheel slots
   for investigate replies are measured in step 4.
9. **`existing:` would reject the most common speakers** (medium). Resolved: a `party:`
   binding, with the in-party variable required in the storylet's `requires`.
   Archetype-spawned characters count as existing.
10. **One graph for both layers was premature** (medium). Resolved: the graph is the
    writer's contract, with the splice fields the system review lists. The graph compile
    plan's step 3 adopts or extends it.
11. **Smaller corrections** (low). Resolved:
    - 43 auto storylets with choices, not 35;
    - `tali-writes` is an email with explicit ids and no `strings:`;
    - the one-conversation rule is lifted in step 8;
    - line keys are reserved;
    - the ME3-only rule changes in step 3;
    - `stage: copy` is checked in step 3;
    - a gendered line lasts as long as its longer text needs;
    - a shared no-wheel paraphrase id is on the in-game list.

## Status

- 2026-11-25: written and reviewed; the findings are folded in. Awaiting the user's go
  ahead.
- 2026-11-25: the user approved the plan, and that the editor takes on voice speakers and
  gendered text (passed to the editor session). Until its writer supports them, `compile`
  refuses both.
- 2026-11-25: **step 1 is done.**
    - `compile/convgraph.ts` holds the graph model, its JSON form (`graphFile`,
      `readGraphFile`), the structure checks (`graphProblems`), and the version 1 spec
      derived from a graph that fits it (`specMisfit`, `specOf`).
    - `lowerScene` replaces `buildSpec`: today's scenes lower to the graph, and the spec
      comes from the graph. Each conversation change carries both.
    - All ten change sets compile byte-identical mod sources. Both conversations
      round-trip through the JSON form (`tests/convgraph.test.ts`, 6 tests).
    - `conversation-graph.json` isn't written yet (step 8).
- 2026-11-26: **step 2 is done.**
    - String and node ids are taken in order across the overlay's `tlk` and `node_ids`
      ranges (`takeIds`, `allocatedRanges` in `modids.ts`). `strings:` and `node_ids:` are
      optional, and both shipped change sets now leave them out.
    - `numberNodes` keeps the version 1 layout for a graph that fits the spec and whose
      layout is allocated, and numbers any other graph straight through.
    - The ledger check reads the graph, including node checks and entry transitions.
    - `compile` prints each scene's id needs (`idNeeds`) beside the ledger's ranges:
      talitalks and legion-ceasefire each need 10 strings, 7 nodes and 1 conditional.
    - All ten change sets compile byte-identical mod sources. 374 tests pass (11 new in
      `tests/conversation-ids.test.ts`, 1 in `compile-changes`).
- 2026-11-26: **step 3 is done.**
    - `speakers:` loads `party`, `existing` and `voice` bindings; lines come in any order,
      and a spoken line may say `to:`. Lowering adds a silent entry before a Shepard line
      that has no entry to hang on (and before a wheel that follows Shepard), and an
      auto-continue reply between two spoken lines.
    - The validator accepts ME2 and ME3 scenes; `compile` refuses LE2, and refuses `voice`
      until the editor's writer adds the actor.
    - A graph that doesn't fit the version 1 spec now has no spec (`spec: null`), and
      writing the mod refuses it, naming the misfit, until step 8 writes the graph.
    - Diagnostics go only on nodes that play (part of step 5, done here because the new
      nodes needed it).
    - Changes to the plan, decided while doing it:
        - `party:` names the member's in-party variable, not the member. The variable must
          be bound to `Utility.Henchmen.In_Party.<name>` in the storylet's game, and the
          tag is `hench_<name>`. That gives the tag without a table kept by hand, and the
          validator can check the variable is one of the storylet's requires. The ME3 tags
          match LegendaryExplorer's; the ME2 ones (`hench_vixen`, `hench_leading` and so
          on) follow the same plot names, and are confirmed with the ME2 route.
        - `to:` is for spoken lines only. Shepard's lines are replies, and the graph gives
          replies no listener; the interim builder keeps its template's.
        - `existing:` tags are checked for syntax only. The export doesn't record actor
          tags, and the exporter takes no new features; the editor's writer reads the
          level and can check them.
    - The copied stage, checked: the editor's speaker research found that a start binds
      only the owner (-1), and its puppet and stage-node links; speakers 0 and up are
      never linked on the start, but found by tag. So `stage: copy` can't bind any index
      in our speaker list. Whether a copied puppet link moves one of our speakers to a
      mark goes on the in-game list.
    - All ten change sets compile byte-identical mod sources. 383 tests pass (5 new in
      `tests/conversation-order.test.ts`, 4 in `modids.test.ts`).
- 2026-11-26: **step 4 is done.**
    - A reply's `then:` lines lower as the scene's lines do, after Shepard's line;
      `answer:` is one line by the owner, so today's scenes load unchanged and compile
      byte-identical. A reply may have no lines: a choice's reply then ends on Shepard's
      line.
    - An investigate reply is `{investigate: true, back: true, paraphrase, line}`, with
      `then:` or `answer:` or neither. It sets nothing, and its last entry carries the
      wheel's links; after a Shepard line, or with no lines, a silent entry carries them.
    - The loader refuses `back:` on a choice, an investigate reply without `back: true` or
      with `wheel:`, `answer:` with `then:`, and more than 5 investigate replies. The
      validator refuses an investigate reply keyed by a choice id; the choices' replies
      must still be exactly the choices.
    - Diagnostics go on every node that plays and sets nothing, investigate replies
      included; for today's scenes that is the order they had.
    - Measured from vanilla LE3, with the exporter's read-only `dump` of 20 LOC packages
      (193 conversations, 680 wheels). The conversation export doesn't record a link's
      category, and the exporter takes no new features, so the dump was read in the
      scratchpad and only counts were kept:
        - Investigate replies have their own category, `REPLY_CATEGORY_INVESTIGATE`. The
          config (`BioSFHandler_Conversation` in `BioUI.xml`) puts it at the wheel's
          middle left, and numbers six positions on an investigate wheel, and has a Return
          string. So investigate replies don't share the five slots.
        - A wheel had up to 7 investigate links, but never more than 5 unconditional ones;
          hence the limit. No wheel had investigate links only.
        - Every investigate link has a paraphrase.
        - 696 of the 1615 investigate replies reach an entry that carries the wheel's own
          links, and 76 link back to the wheel's entry, replaying its line. 757 lead to a
          reply with several entries first, which are variants (step 5's ground), and 86
          to a different wheel. The lowering uses the common shape.
        - Wheels repeat a category 125 times (49 are two `DEFAULT`s), likely conditional
          variants; the loader's one-reply-per-slot rule stays until step 5 measures it.
    - Changes to the plan: a reply may have no lines (vanilla has 128 standard replies
      with no entry in those packages), and `back:` is required on an investigate reply
      and refused elsewhere, as written; it records no more than `investigate:` does.
    - All ten change sets compile byte-identical mod sources. 392 tests pass (9 new in
      `tests/conversation-replies.test.ts`).
- 2026-11-26: **step 5 is done.**
    - Lines take `if:`, and `one_of:` lists variants; investigate replies take `if:`; a
      choice's `requires` is its reply's check. `scenecheck.ts` lowers each to a bool
      check or a conditional, for the validator and the compiler alike.
    - Lowering tracks what the lines so far may end on: entries, and lists (a reply's
      entries, the starting list) that try the next entry after theirs. A step whose
      checks may all fail leaves its lists open, so what follows becomes the fallback;
      after Shepard lines an auto-continue sibling passes on. The wheel goes on every node
      the opening may end on. The graph gains `starts`, the starting list, for a first
      line that may be skipped; the version 1 spec fits only `starts: [0]`.
    - The validator refuses a check the game can't make, and a conversation storylet whose
      choices all have `requires`. The loader refuses `one_of:` with fewer than two
      variants, with both Shepard's and others' lines, or with a variant after one that
      has no `if:`; and `if:` on a choice's reply.
    - The paraphrase with no string is now taken once a link needs it, rather than
      predicted from the scene, so a string run that is too short reports the text's
      count.
    - Measured from vanilla LE3 (the same 20 dumped packages; counts only):
        - a reply's entry lists of two or more: `CU` 709, `CCU` 162, `CCCU` 86, and so on,
          C a checked node and U an unchecked one; `UU` 42;
        - starting lists of two or more: `CU` 26, `CCU` 21, `UU` 18, `CCCU` 8;
        - sibling Shepard lines that show no wheel: checked then unchecked 42 times,
          checked then an auto-continue 7 (the skip shape the lowering uses), and an
          auto-continue then a Paragon or Renegade reply 33 (interrupts, which aren't
          lowered here).
        - So the first node that passes plays, as `convgraph.ts` assumed.
    - Changes to the plan, decided while doing it:
        - No conditional is allocated for an unnamed expression. A check that isn't one
          bool must name a condition bound to a conditional, as a conversation's start
          does. That keeps conditional ids in the content, as every other one is, and lets
          a node check a vanilla conditional lifted verbatim. Allocating ids would have
          put explicit and allocated ids in the same one-id ledger ranges.
        - Variants needn't end with an unconditional one: when none passes, none plays, as
          an `if:` line. With fallbacks built in, no skip strands the wheel or leaves an
          entry with no way on, so those validator rules hold by construction. What the
          loader refuses is a variant that can never play.
    - All ten change sets compile byte-identical mod sources. 407 tests pass (15 new in
      `tests/conversation-checks.test.ts`).
- 2026-11-26: **step 6 is done.**
    - `continues: <storylet>/<choice>` is loaded on the storylet. In the engine a
      follow-on is available once that choice is in `chosen` and until it has fired, and
      `stepOptionsFrom`, which `run`, `explore` and `coverage` all pick by, fires an
      available follow-on ahead of every other storylet. The digest is unchanged, and so
      are seeded runs and every check's output.
    - The validator's rules make "available" mean "straight after": no `requires`,
      `trigger` or `priority` (the loader refuses them; traits can't add `requires`), a
      choice with no `requires`, the parent's game, neither repeatable, one follow-on per
      choice, no cycle, choices rather than outcomes.
    - A conversation's follow-on is stitched in after its choice's lines, as a part with
      its own wheel; parts nest. Its choices set bools or run transitions as the root's
      do, keyed `<follow-on>/<choice>` in `transitions:`; the change set names only the
      root. The storylet graph (`graph.ts`) draws a follow-on as a `chose` edge from its
      parent.
    - Changes to the plan, decided while doing it:
        - `continues:` is a storylet key, not a key of the conversation (as the format's
          example had it): the engine reads it, and the engine ignores scenes. So a
          follow-on with no scene, after a storylet with none, works too.
        - A follow-on's conversation repeats `with:` and `speakers:`, and the validator
          checks they are the parent's. The loader reads each storylet alone, and needs a
          scene's names to read its lines.
        - No "last step" goes in the state. Given the rules above, "the choice has been
          made and the follow-on hasn't fired" holds exactly while the follow-on is next.
          So the state, its key, and `explore`'s counts are as they were.
    - 416 tests pass (9 new in `tests/follow-ons.test.ts`); all ten change sets compile
      byte-identical mod sources.
- 2026-11-26: **compared notes with the editor session** (on the user's request, before
  step 7):
    - The editor's milestone 1 is done to step 9: its writer builds both conversations
      from today's spec, matching `add-conversation`'s levels export by export (bar one
      editor-only property), and both played in game. Step 10, pointing `compiling.md` at
      its `melevel add-conversation`, waits for the user's decision; this repo's docs stay
      as they are until then.
    - Against the graph as it is now:
        - one reply node linked from several entries: already built by both tools (one
          ConvNode per node);
        - checks on nodes and a starting list of several: small additions to its writer. A
          conditional check passes parameter -1. It will measure which starts vanilla
          gives `aSpeakerList` before deciding what extra starts get;
        - silent entries: it asked for a measurement first. Measured here (20 LOC
          packages; the full export for the first point):
            - no LE3 entry has string id -1 or 0 (0 of 49,523);
            - 1,740 of 7,272 entries have an id no TLK holds, mostly between
              auto-continues (524), as a start (209 into an auto-continue, 74 into a
              Shepard line), or between two Shepard lines (113);
            - 1,505 of those have no ConvNode; 232 have one with a matinee (camera or
              animation beats). Entries with text: 5,513 of 5,532 have both.
        - So a silent entry is written with no ConvNode or InterpData, and with an id no
          TLK holds as its text; the graph will carry the scene's `silent` id for that
          (step 8).
    - `existing:` tags: the editor will check them against the host's streamed levels with
      its speaker and voice work, not in milestone 1. The syntax check stays until then.
    - Gendered text: one string id with male and female text fits the TLK's two tables.
      How LE3 falls back when an id has no female text is unmeasured; the editor measures
      it with its TLK writer. Voice and the female section aren't scheduled; LE2 is the
      editor's next milestone.
- 2026-11-26: the user approved the editor's step 10, through the editor session:
  `compiling.md`, `modding.md` and the README `compile` writes now build the level with
  `melevel add-conversation`. The exporter's builder stays in its repo; removing it is a
  separate decision.
- 2026-11-26: **step 7 is done.**
    - Every scene text (lines, paraphrases, reply lines, answers) may be `{male, female}`,
      as `ConversationText`. The loader refuses a mapping that isn't exactly those two
      keys, either text empty, and two texts the same.
    - Lowering gives a gendered text one string id. `compile`'s strings carry both texts
      (`SceneString`: `text`, and `female` or null), and the node lasts as long as the
      longer text needs.
    - Writing the mod refuses a gendered string, naming its id, until the editor's TLK
      writer exists: `add-strings` writes the male section only. The refusal is at write
      time, after lowering, so the graph is built and tested.
    - All ten change sets compile byte-identical mod sources. 420 tests pass (4 new in
      `tests/conversation-gender.test.ts`).
- 2026-11-26: the editor changed course before step 8: `melevel build-conversations` will
  read `conversation-graph.json` (version 2) directly, rather than new version 1 spec
  fields. Agreed with it:
    - each conversation carries `silent`, allocated whenever any node is silent (before,
      only a no-wheel paraphrase took it, so a silent entry carrying the wheel had none);
    - silent entries are `skippable: true`, as all 134 ConvNode-less entries in the two
      template packages are;
    - each conversation carries `strings: [{id, text, female}]`, and only its own: a
      conversation's strings never come from another's run;
    - the editor's reader refuses, for now: games other than le3, speakers, reply types
      other than STANDARD and AUTOCONTINUE, empty or unsorted starts, a checked last
      start, and negative check ids. The lowering produces none of these: the last start
      is unchecked, because a step that may play nothing leaves the list open for what
      follows.
- 2026-11-26: **step 8 is done.**
    - `compile` always writes `conversation-graph.json`, and `conversation-spec.json` only
      for one conversation that fits it. The README names `melevel add-conversation` for
      the spec, or `melevel build-conversations` for the graph, saying why.
    - A change set may name several conversations. Their ids run on from the one before
      unless given; they may share no package, res ref, node id, bool or transition.
    - `graphProblems` checks the strings: every text and wheel paraphrase listed, none
      twice, the silent id never listed, and every silent entry skippable with a silent
      id.
    - Recompiling the ten change sets adds `conversation-graph.json` to the two
      conversation mods, and changes their README's silent-id line; nothing else changes.
      426 tests pass (6 new in `tests/conversation-graph-file.test.ts`).
    - The schema went to the editor through the notes above, rather than as a separate
      message.
- 2026-11-26: **step 9 is done, and so is the plan.**
    - `schema-evolution.md` has a section for the format, giving the reason for each rule;
      the 7b section's "Changed since" bullets moved into it.
    - `compiling.md` was kept current step by step.
    - The graph compile plan's step 3 now starts from the conversation graph.
    - Left to the editor: `melevel build-conversations` (reading the graph file) and the
      TLK writer's female section. Until they exist, a scene that doesn't fit version 1, a
      change set with several conversations, and gendered text can't be built.
- 2026-11-26: the level editor's play test of the graph features passed on Tali's save:
  checked and silent starts, silent entries carrying the wheel, bool and conditional
  checks, and Shepard's line with `if:` all played as the graph says. The one surprise is
  a game rule: a wheel with one passing reply isn't shown, and that reply is taken. No
  lowering change; recorded for authors in `schema-evolution.md`. Two conversations on one
  level are not yet tested in game.
- 2026-11-26: two conversations at one splice played in game (`changes/tali-two.yaml`, on
  Save_0038): the first when both conditionals held, the second on the next interaction,
  then neither. Every feature of the graph has now played in game.
- 2026-11-29: the level editor builds `existing` and `party` speakers, played in game on
  Tali's level (its plan `2026-11-26-speakers.md`). `compile` now runs `graphProblems` on
  every graph it lowers. That adds two refusals the writer has, since vanilla never does
  either: a speaker on no entry, and two speakers whose tags differ only in case. `voice`
  speakers wait on the editor.
