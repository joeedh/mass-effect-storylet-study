# Storylet system review: what has to change for large-scale changes

## Goal

The end goal is large-scale narrative changes, made in the storylet system and exported
back to the game (`2026-11-24-graph-compile.md`). This review asks which parts of the
storylet system (`src/storylet/`, the content schema, change sets) stand in the way, and
sorts the changes into three groups:

- **Now:** needed before the graph compile plan's later steps, or before more content
  piles up on the current shape.
- **Soon:** needed for large changes, but best decided together with a step of the graph
  compile plan.
- **Later:** coupling to Mass Effect, to be recorded and left. Nothing in this group is
  done until the system is used for another game.

## What the system is today

- **Engine** (`engine.ts`, `expr.ts`, `model.ts`): storylets with `requires`, `effects`,
  choices and outcomes over typed variables; `auto`, `player` and `idle` triggers;
  `seen()` and `chose()`; seeded, coverage-guided simulation. The expression language
  resolves names through a callback and knows nothing of plot tables.
- **Content** (`content/`): 312 storylets and 1030 variables: 971 of the games' own plot
  variables, 7 mod-owned, and 52 `story.*`.
- **Change sets** (`changes/*.yaml`): lifted conditions with new code, game transitions
  with changed writes, and new conversations and emails whose storylets live in
  `content/`. One game per change set (`compile/changes.ts:174`).
- **Experiments** (`experiment.ts`): a change set against the content, as paired seeded
  careers. New scenes stay in both contents, so both runs are offered the same options;
  the base drops the scenes' writes to the game (`withoutGameWrites`).

## Now

1. **No test pins seeded output.** `tests/trilogy.test.ts` checks invariants per seed, not
   the output itself. Before the engine changes, commit a digest test: a hash of the
   steps, final state keys, ties and pre-empted sets of a fixed set of seeded runs, and of
   `explore`'s keys from one start.
2. **The engine copies the whole state on every evaluation.** Profiling
   `storylet validate`'s 300 careers: `State.asMap` takes 23% of the time, `pack`
   (re-sorting every value after each firing) 21–22%, their tuple comparisons 7%. 200
   paired careers of `legion-ceasefire` with `--start me1` took 18–32 s.
    - Keep values in a map the state owns, sort only when `key` is asked for, and drop
      values back at their default only for refs written in that firing. The review's
      prototype ran 300 careers in 2.7 s instead of 6.1 s, with the digest unchanged.
    - **Not now:** re-checking a storylet only when its reads change. `names()` skips
      `seen()`'s, `chose()`'s and `total()`'s arguments (`expr.ts:117-121`), and
      availability also reads `fired` and `story.game` (`engine.ts:264-275`). It needs an
      explicit dependency set first: variables, fired ids, chosen pairs, the campaign
      variable and tags.
3. **A change can't change a storylet.** A change set names only lifted conditions and
   transitions. A large change rewrites storylets: new `requires`, new choices, new
   storylets, removed ones. Editing `content/` for that loses the vanilla baseline that
   experiments compare against. So a change set grows into an **overlay**: the same one
   file per mod, with a `content:` block the content loader parses, applied on top of
   `content/`.
    - **Operations at field level:** set a storylet's `requires`, add or remove a choice
      or an outcome, add a storylet, remove one. A replaced or edited storylet records a
      hash of the base storylet it was written against; the validator reports when the
      base has since changed, because `content/` is still being bound and ported.
    - **Removals** report every `seen()` and `chose()` that reads the removed id.
    - **Order:** content order breaks auto ties and orders options (`loader.ts:804-806`,
      `engine.ts:423-436`). An edited storylet keeps its position; added ones follow the
      base, in overlay order.
    - **Today's keys stay:** `conditions:` (with its `force:`), `transitions:`,
      `conversations:` and `emails:`. The graph compile plan's `sites:` (its step 8) is an
      overlay section too.
    - **Effects are the source of truth.** An overlay's storylet effects are what the
      simulation runs; a `transitions:` change is checked against them. Today `experiment`
      refuses change sets that change transitions (`cli.ts:553-557`); with overlays it
      runs the effects.
    - **One overlay at a time** in v1. Only one installed mod can change transitions or
      override a level (`changes.ts:393-394`, `changes.ts:500`), so stacking needs merged
      builds first ("one build for many changes").
    - **Multi-game:** an overlay may change any of the three games; `compile` writes one
      mod per game.
    - **Rejected:** git branches of `content/` (base and mod can't be loaded in one
      process for paired runs, and merges hurt); text patches (they break whenever the
      formatter rewraps the YAML).
4. **The experiment baseline.** Paired runs need both sides offered the same options, or
   the same random draws pick from different lists and the pair stops being a pair
   (`experiment.ts:15-18`).
    - The base runs the overlay's **new** storylets with no effects on anything, and its
      edited storylets as the base had them. This generalises `withoutGameWrites`, which
      drops only writes to the game.
    - The warm-up runs on base plus overlay. Run on the base, a new option has count 0 and
      weight 1 against about 1/(1+n)² for well-used vanilla options
      (`experiment.ts:115-121`), so it is picked almost every time it is offered.
5. **Mod scenes live in the base content.** `content/me3/scenes.yaml` holds three
   storylets the game never had (Tali's email, Tali's conversation, Legion's ceasefire).
   They move into their overlays.
    - It changes every seeded output (validate, atlas, outcomes), so it is its own commit,
      after the engine change, with the digest re-recorded.
    - `storylet validate --overlay <file>` validates base plus overlay, and the checks run
      it for every overlay in `changes/`, so moved scenes stay validated.
6. **Ids: allocation and stability.**
    - Mod-owned ids are allocated by hand in `content/campaign.yaml`'s `mod_ids` (state
      30000–30023, conditionals 9000–9002, transition 9000, TLK 612500xx), and they end up
      in save games. Each overlay declares its own sub-range; the loader rejects overlaps;
      an id that shipped in a mod is never reused.
    - Storylet, choice and outcome ids are what overlays, `seen()`, `chose()`, warm-up
      counts and the export mapping key on. Once an overlay or a mapping names an id,
      renaming it is refused; a rename needs an explicit alias.

## Soon

7. **`seen()` doesn't compile.** The compiler rejects it (`compile/analyze.ts:170`), and
   33 ordinary storylets read it, so the graph compile plan's step 9 (story-layer changes
   through the mapping) is blocked for them, not only for re-entrant ones. Decide before
   that step: `seen()` compiles to a mod-owned variable the storylet writes when it fires,
   or to the game variable the storylet's mapping already writes.
8. **Re-entrant storylets need semantics.** No storylet is repeatable today (0 of 312),
   `seen()` is a boolean with no count, and the validator refuses repeatable scenes.
   Decide with the graph compile plan's step 3: a repeatable storylet's count, if needed,
   is an explicit int, not engine state.
9. **The scene schema is one NPC and one wheel** (moved up to step 5, 2026-11-25)
   (`model.ts:121-144`). Large changes need branches inside a conversation, more than one
   speaker, replies that lead on, and text per language with male and female variants of
   Shepard's lines. TLK ids are assigned by hand. The graph compile plan's game layer also
   describes conversations as node graphs (its step 3): decide one conversation-graph
   format for both there.
    - **What the editor's conversation writer needs from it** (the editor session,
      2026-11-25; today's input is `ConversationBuilder.Spec` in me-gamedata-export):
        - every id allocated here, never by the writer, per game from `mod_ids`: res ref,
          node ids, string ids, the played bool, diagnostic bools, the start conditional;
          LE2 needs a TLK range;
        - an ordered speaker list (actor tags), each entry's speaker and listener as
          indices into it, and how each is bound at the start (by tag, or copied from the
          host start's stage). Today the owner speaks every entry, to Shepard. The user
          confirmed (2026-11-25) that the indoctrination scenes need both of the cases
          this doesn't cover: Shepard speaking an entry, and a speaker who isn't in the
          host level (such as a Reaper voice in Shepard's head, or a hologram);
        - from the editor session's speaker research (2026-11-25, its
          `docs/conversation-speakers.md`, over 1,147 LE2 and 2,396 LE3 conversations):
            - each line names its speaker: `player`, `owner` or a named speaker. The
              format doesn't model entries and replies. The writer turns a Shepard line
              outside a choice into a reply with no wheel, as the games do (no vanilla
              entry is Shepard's), and adds the silent entries between Shepard lines;
            - each named speaker has a tag, prefixed from `mod_ids` so it is unique in the
              level set, and a binding: an actor already in the host's levels; a voice (an
              invisible point of interest the writer adds with the tag, the games' usual
              way for comms, radio and a voice in the head, and the default for an
              off-screen voice); the start's owner; or a real pawn, as holograms are,
              which needs level editing beyond the MVP;
            - a no-wheel Shepard line's paraphrase id has no string, and is allocated
              here;
            - variants of a line are exclusive siblings with conditions and no wheel text;
            - only face-only VO can change the speaker name a subtitle shows.
        - per node, one shared string or male and female text under one id; per-language
          text or "English everywhere"; a reply's paraphrase id, or none for no wheel;
        - entry-to-reply links with paraphrase and category, reply-to-entry links, reply
          type, and a condition on a node or link (a conditional or a bool check), which
          today's spec can't express; each node's bool and transition, as now;
        - seconds per line and skippable, with seconds derived here from the text, as now;
        - the host level and template conversation, the game, and the splice (after a
          check's output, or before a host start). Kismet targets must be unambiguous in
          every copy of the level: a sequence path, a class and a distinguishing property,
          not an `ObjectName_N` index;
        - several conversations, or several splices into one host, in one request, so each
          level is built once;
        - a schema version.
    - Out of the MVP: cameras, gestures, animations, VO, cinematic stage marks.
10. **The player model is a fuzzer.** Simulation weights options towards those least taken
    (`engine.ts:561-567`), with `story.shepard.style` as the only persona
    (`content/me2/_world.yaml:162`). That reaches rare chains, which validation needs, but
    an experiment's percentages ("peace from 8.8% to 10.8%") are shares of these careers,
    not of how people play. Report predictions per player profile (paragon completionist,
    renegade, critical path only), with the profile a policy rather than a content
    variable. Before the first large change is predicted.
11. **Reports name Mass Effect content in tool code.** `storylet outcomes`' columns are
    expressions in `cli.ts:83-110`. Move them into content (`reports:`), so an overlay can
    add its own. With overlays.

## Later: coupling to Mass Effect

Recorded here, with no code comments. Each becomes part of a "game backend" interface that
Mass Effect implements first.

- **Game identity and the campaign.**
    - `GAME_INDEX` (`me1`–`me3`, `model.ts:14`), `story.game` as the campaign variable,
      and `kind: bridge` (`engine.ts:264`).
    - `graph.ts:87-90`: a later game can't enable an earlier one, by `GAME_INDEX`.
    - `cli.ts:527-531`, `cli.ts:600`, `cli.ts:656` and `atlas.ts:24`: `--start` with
      `me1`–`me3`, and the `campaign.start` id.
- **Refs.**
    - `refOf`'s raw-ref rule, `meN.bool|int|float.N` (`engine.ts:149-165`), and `pack`
      reading a type from a ref's middle segment (`engine.ts:399-400`).
    - The `story.` prefix: `isPlotVar` (`model.ts:44`) and the loader's rules
      (`loader.ts:269-281`).
    - `TRANSITION_REF` (`loader.ts:169`), `mod_ids`' game regex (`loader.ts:331`), the TLK
      limit, 2^27, LE3's (`loader.ts:376`), and `isModRef` (`experiment.ts`).
- **Scenes.** The `shepard` speaker keyword (`loader.ts:729-748`, `model.ts:121-125`),
  BioWare's wheel categories, emails as LE3's Normandy terminal (`model.ts:100-144`), and
  the validator's "compiles to LE3 only" rules (`validate.ts:253-261`).
- **The core imports `meplot` and the compiler.** `validate.ts` checks bindings, paths,
  aliases and lifted code against the plot-database catalog and imports
  `compile/analyze.ts` and `compile/marks.ts`; `modids.ts:6-7` and `plotpatch.ts` import
  `meplot` too. These become the backend's checks.
- **Quest coverage** (`porting.ts`), per game and plot database.
- **Python semantics.** `pycompat.ts` and `pyrandom.ts` keep the Python version's rules
  (`true == 1`, floored `%`, CPython's RNG) so seeded runs matched it. Python is gone, so
  this is now only history; replacing them changes every seeded output, so it waits for a
  reason. BioWare's own semantics, which compiled conditions must match, are the
  compiler's concern.
- **Tests.** `tests/engine.test.ts` is written against `meN.*` refs (24 lines).
- **Compiler and exporter** (`compile/`, `meplot/`) are the backend by nature; the
  coupling to fix is the core importing them.

## Steps

1. **Digest test** (Now 1).
2. **Engine state** (Now 2): the state representation only; digest unchanged.
3. **Overlays** (Now 3, 4, 6), with their own plan and review: the format, the loader's
   merge, ids, `experiment`'s baseline, `compile` across games, `validate --overlay`, and
   today's change sets converted. Record in `schema-evolution.md`. Report columns into
   content (Soon 11) with it.
4. **Move the mod scenes** (Now 5), in its own commit; re-record the digest.
5. **The scene format** (Soon 9), right after overlays: the MVP is custom unvoiced
   conversations, and the editor's conversation writer reads this format. Decide the
   conversation-graph format here; the graph compile plan's step 3 adopts it.
6. **`seen()` and re-entry** (Soon 7, 8) with the graph compile plan's step 3.
7. **Player profiles** (Soon 10), its own plan.

## Risks / open questions

- **Overlays against bindings.** An edited storylet keeps its `transitions:` and mapping
  unless the overlay changes them; `meplot lifted` reports any contradictions with the
  game.
- **Seeded reproducibility** is the test of the engine change. An optimisation that can't
  keep the digest isn't taken.
- **The graph compile plan** must follow this one: its step 8's `sites:` is an overlay
  section, and its step 9 waits for `seen()` (Soon 7).

## Review

A fresh-context reviewer read the first draft with the code, re-profiled, and prototyped
the engine change. Findings and resolutions:

1. **Availability caching would break seeded runs** (high): `seen()`, `chose()` and
   `total()` reads are invisible to `names()`, and availability reads `fired` and
   `story.game`. The state change alone was 2.2× faster with an identical digest.
   Resolved: step 2 is the state change only; caching waits for a dependency set (Now 2).
2. **A bare `content/` baseline breaks pairing** (high), and a warm-up on the base makes
   new options near-certain picks. Resolved: Now 4. The first draft's claim that the
   baseline would need no approximation was wrong, and is gone.
3. **Ids: allocation and stability were missing** (high). Resolved: Now 6.
4. **Whole-storylet replacement drifts from the base** (medium). Resolved: field-level
   operations, a base hash, and the change-set file extended rather than a new format; git
   branches and text patches recorded as rejected (Now 3).
5. **Overlay ordering** (medium). Resolved: the order rule in Now 3; the scene move is its
   own commit with the digest re-recorded (Now 5).
6. **No test pins seeded output** (medium). Resolved: Now 1, step 1.
7. **Stacking overlays** (medium). Resolved: one at a time in v1 (Now 3).
8. **Disagreement with the graph compile plan** (medium). Resolved: `sites:` is an overlay
   section, effects are the source of truth, `force:` carries over (Now 3, risks).
9. **`seen()` blocks the graph compile plan's step 9 generally** (medium). Resolved:
   Soon 7.
10. **Moved scenes stop being validated** (medium). Resolved: `validate --overlay` in the
    checks (Now 5).
11. **The coupling list missed places** (low). Resolved: added.
12. **Text and localisation** (low). Resolved: in Soon 9.
13. **Figures** (low). Resolved: the variable counts are split out, and the timing given
    as the range the two machines measured.

## Status

- 2026-11-24: review written and reviewed; the findings are folded in. Step 1 is next.
- 2026-11-25: the scene format moved up to step 5, in the order of work the user adopted
  (`2026-11-10-in-game-storylets.md`, "Order of work").
- 2026-11-25: **step 1 is done.** `tests/digest.test.ts` hashes 20 guided careers from
  each of the three starts (seed 20261125: steps, final state key, ties, pre-empted sets
  and whether a run got stuck) and a 3000-state `explore` from the ME3 start. The ME1
  start covers 304 of the 312 storylets and has 15 ties; no run in the sample pre-empts an
  auto storylet, so that part is pinned only as empty. Stopping the engine from recording
  ties changed the ME1 digest, as it should. It runs in about 2 seconds. Step 2 is next.
- 2026-11-25: **step 2 is done.** A state owns a map of its non-default values; readers
  use it without copying, the sorted list and `key` are built only when asked for, and a
  firing checks for a return to the default only on the refs it wrote. The digest is
  unchanged, and `validate --verbose` and a 200-career `legion-ceasefire` experiment from
  ME1 print byte-identical output to the old engine's. `validate` takes 3.0 s instead of
  7.6 s, the experiment 14 s instead of 33 s, and `pnpm test` 25 s instead of 46 s. Step
  3, overlays, is next, with its own plan.
- 2026-11-25: step 3's plan is written and reviewed: `2026-11-25-overlays.md`. Report
  columns (Soon 11) are now a separate change after it.
- 2026-11-25: **steps 3 and 4 are done** (`2026-11-25-overlays.md`). Change sets are
  overlays: a `content:` block adds, edits and removes content on top of `content/`, with
  base hashes and an id ledger. `validate --overlays` is in the checks; `experiment` has
  its overlay baseline; `compile` splits by game and lists what it can't compile. The mod
  scenes moved into their overlays, and the digest was re-recorded. Report columns into
  content (Soon 11) didn't come with it and stays open. Step 5, the scene format, is next.
