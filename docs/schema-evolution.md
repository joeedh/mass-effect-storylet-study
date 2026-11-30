# Storylet schema evolution

The storylet system is grown game by game: each game's port adds only the features that
game's narrative structure demands. Each entry records what was added, the narrative
evidence that forced it, and what was considered and rejected.

## v1: Mass Effect 1

**Core model.** A _storylet_ is a self-contained narrative beat with

- `requires`: a boolean expression over world state (when it can happen),
- `effects`: state assignments applied when it fires,
- `choices`: optional player decisions, each with its own `requires` and `effects`,
- `trigger`: `auto` (a forced beat, such as a cutscene or a critical-path consequence) or
  `player` (an agency point, such as picking the next mission from the galaxy map),
- `priority`, `repeatable`, `tags`, `evidence`, `notes`.

There are no "next" pointers. The narrative graph is derived from data flow (A writes what
B reads), which is what makes ME1's open middle act (Therum, Feros and Noveria in any
order) representable without special cases.

**State is the game's own plot table.** Variables bind to canonical plot refs
(`me1.bool.3828` = `CH2_Virmire.The_Choice.Rescued_Kaidan`) with the database path kept
alongside and checked by the validator. `story.*` variables cover state the plot tables
don't expose (Shepard's sex) or that hasn't been located yet (Shiala, Fist). Each such
variable is documented as a gap to close.

**Lifted conditions.** ME1's mission gating is already encoded as conditionals in
BioWare's plot database (`Time_For_Virmire_Open`: any two of Therum/Feros/Noveria). Rather
than re-deriving those rules, `conditions:` lift them verbatim, rewritten from
`PE{elementid}` to canonical refs, and the validator re-checks them against the database.
BioWare's parameterized conditionals (`argument`) become one-argument functions:
`me1.world.completed_at_least(2)`.

**Expression language.** It is a superset of BioWare's conditional syntax
(`&& || ! == != < <= > >=`, arithmetic, `?:`), plus `count/any/all/min/max` and the engine
forms `seen(storylet)` and `chose(storylet, choice)`. `seen()` is for structural
sequencing where the game has no variable (the beats inside a mission).

**Abstractions** (documented in `notes`/`doc`): Charm/Intimidate skill checks become the
`me1.player.persuasive` condition over paragon/renegade points; multi-step romance
conversations become commit + consummation; per-colonist kill tracking becomes
all-or-nothing.

Rejected for v1:

- Explicit act/phase state machines: lifted world-progress conditionals already gate acts.
- Per-line dialogue modeling: the plot databases don't record which conversation calls
  which conditional/transition (that lives in the game packages), so storylets work at the
  plot-beat level.

## v2: Mass Effect 2

ME2's narrative is organized very differently from ME1's: it is roster-driven (twelve
squadmates with identical recruit/loyalty/death flag families), counter-driven
(critical-path events fire after N missions), and ends in a rule system that kills or
spares each squadmate. Each v2 feature below is the smallest addition that let that
structure be ported without hand-unrolling it.

| Feature                                                           | Forced by                                                                                                                                                                                                | Shape                                                                                                                                                                                                                                                |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Campaign gating + `kind: bridge`**                              | ME2 can be reached by importing an ME1 save _or_ starting fresh with the Genesis comic                                                                                                                   | Declaring `story.game` gates every `game: meN` storylet on `story.game == N`. Bridge storylets are exempt and move the campaign (`campaign.start`, `me2.import.me1_save`).                                                                           |
| **Explicit import mapping**                                       | LE2's `ME1_Plots_for_ME2` variables are ME2-native, filled by the importer (unlike LE3's aliased tables)                                                                                                 | The bridge's effects copy ME1 state into them (`me2.import.ash_died = me1.virmire.rescued_kaidan`). Genesis writes the same variables _and_ the ME1 table, because ME3 reads ME1 decisions from the ME1 table (224 reads, zero from the ME2 copies). |
| **`traits`**                                                      | Every ME2 mission advances `Missions_Total`, `Missions_Since_Last_Event` and `Missions_Count_Before_EndGame`, which the lifted `Time_for_CR2_message` / `Time_for_CR3` / crew-survival conditionals read | Named bundles of `requires`/`effects`/`tags` applied with `traits: [me2.mission]`.                                                                                                                                                                   |
| **`foreach` templates**                                           | Twelve squadmates × the same loyalty-mission pattern and suicide-mission role checks                                                                                                                     | Storylets, choices, outcomes and declaration entries (`me2.sm.alive.{who}: {foreach: ...}`) expand at load time; `{key}` placeholders are substituted, booleans as `true`/`false`. YAML anchors (`*roster`) share the binding table.                 |
| **`outcomes` + `resolve: all\|first`**                            | Suicide-mission deaths are computed by the game, not chosen by the player                                                                                                                                | System-resolved branches, evaluated in order against the post-choice state. `first` gives priority lists ("the first living squadmate in this order dies"). Resolved outcomes are recorded like choices, so `chose(storylet, outcome)` works.        |
| **`derived` numeric values**                                      | Hold-the-line casualties come from an averaged defence score                                                                                                                                             | Named numeric expressions (conditions are coerced to bool; derived values aren't). New builtin `sum()`.                                                                                                                                              |
| **`enum` story variables**                                        | Specialist / fireteam-leader / escort assignments                                                                                                                                                        | `{type: enum, values: [...]}`, compared with string literals and validated on assignment.                                                                                                                                                            |
| **`trigger: idle`**                                               | `Available_Missions_Complete`: when nothing else is left, the game forces the crew-abduction event                                                                                                       | Idle storylets fire only when no auto or player storylet is available.                                                                                                                                                                               |
| **Repeatable outcome loops** _(superseded by `limit`, see below)_ | "N defenders die", with N computed                                                                                                                                                                       | `me2.sm.hold_the_line` is `repeatable`, decrementing a pending-casualty counter until 0.                                                                                                                                                             |

**Lifted gating, again.** 25 conditionals were lifted verbatim, including all twelve
`Ready_to_open_<Codename>` loyalty gates, Horizon (`Time_for_CR1_message`: Mordin, Garrus
and Jack recruited and Grunt's tank retrieved), the Collector Ship (party size ≥ 8 and ≥ 5
missions since the last event) and crew survival
(`Missions_Count_Before_EndGame == 0 / 1..3 / > 3`).

**Morality.** ME2 gates persuasion on Paragon/Renegade relative to `*_Potential`, which
grows with progress. Hundreds of dialogue choices sit below storylet granularity, so the
model takes a declared `story.shepard.style` and lets the mission trait accrue points
accordingly.

**Known gaps** (tracked as `story.*` vars with docs): Legion's heretic decision, Mordin's
genophage data, Sidonis, Kasumi's graybox and Morinth. ME3 reads these from ME2 variables,
so the ME3 port should reveal which ones (see v3).

## v3: Mass Effect 3

ME3 is where the trilogy's state converges. Its plot table _contains_ the earlier games'
tables, its key rules are cross-game fate conditions, and its ending is a numeric
threshold over a war effort assembled from every arc. v3 is deliberately small, because
most of what ME3 needs was already expressible:

| Feature                               | Forced by                                                                                                                                                                                                                 | Shape                                                                                                                                                                                              |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Parameterized traits**              | Every ME3 mission stamps its own `Mission_Completion_Order.<Code>` and bumps `Mission_Count`, and LE3's timing rules read those (`Tuchanka_bomb_exploded`: KroN7a done, KroN7b not, `Mission_Count >= order(KroN7a) + 3`) | `traits: [{me3.mission: {code: Kro002}}]`; trait bodies use `{code}`. A missing parameter is a load error.                                                                                         |
| **Tagged aggregates: `total('tag')`** | EMS (`Ending_Options.Current_Rating`) is the sum of war assets contributed by every arc, several conditional on earlier games (the Destiny Ascension exists only if ME1's Council was saved)                              | Vars may carry `tags: [war_asset]`. `total('war_asset')` sums them, and dataflow analysis expands it to every tagged var.                                                                          |
| **Import without copying**            | LE3 aliases ME2's table (same ids) and ME1's table (+10000)                                                                                                                                                               | The ME2→ME3 bridge only sets `story.game = 3` and the import flags. ME3 storylets read `me1.*`/`me2.*` directly, and the validator rejects binding an LE3 alias instead of its canonical variable. |

What did **not** need new schema:

- **Cross-game fates** are lifted verbatim. `Wrex_is_dead` reads ME1's `Krogan_conundrum`
  failure flags and ME3's confrontation; `Kaiden_Is_Dead` reads ME1's `Rescued_Kaidan`;
  `Legion_is_Dead` reads ME2's roster and ME3's Rannoch progress. 23 LE3 conditionals in
  all.
- **Expiring opportunities** (the Tuchanka bomb, side ops closing at Cronos) are ordinary
  `requires` over completion-order ints and lifted conditions. A dedicated "expires"
  construct was considered and rejected.
- **The Illusive Man persuasion** lifts the exact formula
  (`(Reputation + Paragon + Renegade) × (1 + PersuadeMultiplier) > ReputationValues.Level5`).
  Only its inputs are modeled.
- **Endings** are `outcomes` over EMS, using LE3's `Rating_Level_*` boundaries plus
  community- documented Extended Cut thresholds (the final ending logic is native code,
  not plot data).

### Porting ME3 corrected ME1 and ME2

Reading what LE3's conditionals reference turned up better bindings for earlier ports,
which were fixed in place:

| Earlier binding                                                                                        | Evidence from LE3                                                                                                                        | Fix                                               |
| ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| ME1 roster bound to `Utility.Henchman.<Race>`                                                          | `Wrex_is_present` / `Check_Wreav` test `Utility.Henchman.InParty.Krogan` as "Wrex was recruited"                                         | rebound the roster to `InParty.*`                 |
| ME1 Kirrahe survival as `Incursion_40.Kirrahe_Dead`                                                    | `Kirrahe_is_Dead := !GethFlyers_Disabled \|\| !GethFlyers_Reported`                                                                      | Virmire's support choice now sets those two flags |
| ME1 Wrex death set only the specific failure substate                                                  | `Wrex_is_present` tests the parent `Krogan_conundrum.Failure`                                                                            | both are set                                      |
| ME2 placeholders `story.me2.legion.heretics`, `story.me2.mordin.kept_maelon_data`, `story.me2.morinth` | ME3 reads `Heretic_Resolution.Rewrite_Them/Blow_Them_Up`, `Professor_Loyalty...Saved_Data/Destroyed_Data`, `In_Party.Morinth_not_Samara` | rebound to the real variables                     |
| ME2 Legion handed to Cerberus not recorded                                                             | `Check_Is_Legion_Hologram` reads `Geth_Acquisition.Gave_Geth`                                                                            | bound                                             |
| ME2 Tali's trial generic                                                                               | `Check_Tali_Admiral` reads the three `Trial_Resolution` outcomes                                                                         | written out as three choices                      |
| ME2 LotSB / Arrival completion via early-level flags                                                   | ME3 reads `LiaraDLC_Completed`, `ArvLvl5.MissionComplete`                                                                                | rebound                                           |

The general lesson: **a later game's conditionals are the best documentation of an earlier
game's variables.** For each ME1/ME2 decision, the variable ME3 actually tests is the
authoritative binding.

### Tooling added alongside v3

- Coverage-guided simulation: the validator weights options towards rarely-taken branches,
  like a fuzzer. Uniform random play essentially never completed chains such as Rannoch
  peace (ME2 Legion activated, loyal, heretics rewritten, Tali loyal, both alive, Koris
  saved, the Consensus mission done, enough reputation). Guided play reaches them.
- `pnpm storylet outcomes`: end-of-campaign distributions (ending, EMS band, Earth,
  cross-game fates) over many simulated careers.
- `tests/trilogy.test.ts`: a golden ME2→ME3 career that must reach peace, persuade the
  Illusive Man and get EMS ≥ 4000, plus checks that ME3's fate conditions read ME1/ME2
  state.

## Post-v3 review: rules the validator now enforces

A review of the three ports (`docs/plans/2026-11-09-storylet-structure-review.md`) found
that two engine behaviours were documented as rules for authors to follow rather than
checked. Content had broken both. The schema is unchanged. The engine semantics are kept,
and the validator now checks them:

- **Choices are offered before the storylet's own effects apply.** A choice whose
  `requires` reads a variable the storylet itself writes is now an error. The engine
  change that would remove the need for the check (evaluate choices after effects) was
  rejected. Mission traits write morality and counters on every mission, so it would have
  shifted every persuasion check, and a choice testing its own mission's
  `me3.order.<code> == 0` would have flipped. To tell trait writes apart, the loader
  records how many of a storylet's effects came from traits.
- **Equal-priority auto storylets fire in file order.** Simulation now records pre-empted
  auto storylets (available, never fired, then unavailable) as warnings, and ties as info.
  Priorities express order. A tie-break rule in the engine was not added: any rule would
  be as arbitrary as file order.

The same review replaced the derived `story.me3.wreav_leads` with LE3's lifted
`Wrex_is_present` (`me3.me1.wrex_present`). It is another instance of the v3 lesson: the
later game's conditional is the authority.

## Post-v3: `transitions` on storylets, choices and outcomes

Step 6 of the in-game plan binds effects to the game transitions that make them, as
conditions were bound to conditionals. `transitions: [me3.trans.2125]` on a storylet,
choice or outcome names the transitions its effects mirror.

- The key carries no behaviour: the engine ignores it, and simulation still runs the
  effects. It exists so `meplot lifted` can compare the effects with the game's writes,
  and so a change set can later name a transition to change.
- It sits on all three node kinds because transitions run from all three places in the
  games: a scene's Kismet, a conversation reply, and a system-resolved branch.
- A storylet compresses a scene, so a node's effects needn't cover a transition's writes,
  nor the other way round. Both gaps are reported, never errors; only a write that
  contradicts an effect is one.
- Traits get no `transitions:` yet. Their effects model writes the game makes on level
  load or exit, which no single transition runs.

## Post-v3: `limit` on outcomes

Hold the line kills "the first N defenders in this priority list" (disloyal first), with N
computed from the defence score. v2 expressed this as a loop. `hold_the_line` was a
`repeatable` auto storylet that applied the first matching outcome and decremented a
pending-casualty counter. The loop needed:

- the counter variable;
- a `-= 1` in every outcome;
- a catch-all outcome for running out of defenders;
- a counter guard on the next storylet.

`limit: "<expr>"` states the rule directly: outcomes are evaluated in order, each against
the state the previous ones left, and evaluation stops once `limit` of them have applied.
The limit is evaluated once, before the first outcome (after the storylet's and the
choice's effects), then truncated to an int and floored at 0. `resolve: first` is now
loaded as `limit: 1`, so the engine has a single code path.

A single limited pass gives the same result as the loop as long as applying an outcome
never makes an _earlier_ outcome start matching. Here outcomes only kill defenders, so
that holds. This was checked on 20,000 constructed pre-battle states (0–3 deaths,
including passes that run out of disloyal defenders): deaths and Shepard's fate were
identical.

The 2026-11-09 review had deferred this, because the loop already expressed the structure
and CLAUDE.md asks for schema changes only when a game forces them. It was added at the
user's request. `repeatable` is kept as a general feature (with an engine test), although
no content uses it now.

## Post-v3: `scene` on storylets, and mod-owned ids

Step 7 of the in-game plan compiles a storylet the game never had into LE3: an email on
the Normandy's terminal (`docs/plans/2026-11-21-new-scene.md`). Two additions, each only
as much as that needs:

- **`scene: {email: {title, body}}`** on a storylet: what the game shows when it fires.
  The engine ignores it, so simulation is unchanged. A storylet with a scene can't be
  repeatable (an email is sent once), and only ME3's are accepted, since only LE3's mail
  list is compiled. Speakers, lines and choices wait for a conversation, which needs a
  level file overridden (7b).
- **`mod_ids:`** in a content file: per game, the plot ids this project's mods own
  (`content/campaign.yaml`; `docs/modding.md`). A variable or condition bound into a range
  needs no plot-database entry, and is added to the catalog as `Mod.<name>`. It is
  otherwise an ordinary binding: the new email's state is `me3.int.30000` and its send
  condition `me3.cond.9000`, whose code is written in raw refs like a lifted condition's.
- The storylet records that it fired with an explicit effect (`me3.mod.tali_mail = 1`),
  mirroring the game setting the mail int when it sends. `seen()` isn't bound to the int:
  the compiler doesn't accept `seen()`, and nothing here needs it to.

## Post-v3: `scene.conversation`

Step 7b compiles an unvoiced conversation into LE3: Tali, after Rannoch ends in peace
(`docs/plans/2026-11-21-tali-conversation.md`). `scene` now takes a `conversation:` in
place of an `email:`.

- **Shape:** `with:` names the NPC. `lines:` alternate `{<with>: ...}` and
  `{shepard: ...}`, the NPC's first and last. `replies:` maps each of the storylet's
  choice ids to `{wheel, paraphrase, line, answer}`. That is the game's own structure: an
  NPC line is an entry, a Shepard line between two of them is the entry's only reply, with
  no paraphrase text so no wheel shows (as in Tali's R2), and the wheel follows the last
  entry. Two NPC lines in a row have no vanilla structure behind them, so the loader
  rejects them.
- **The wheel:** `wheel` is BioWare's reply category, which fixes the slot: `agree` upper
  right, `disagree` lower right, `friendly` upper left, `hostile` lower left, `neutral`
  middle right. Two replies can't share a slot (the game hides the second).
- **The effects stay in the storylet:** each choice's `effects` are what its reply's node
  writes, and the storylet's own effects what the start writes (the played bool). The
  scene holds only text, so the engine ignores it. Seeded runs where the conversation
  fires are identical with and without it, final state included.
- **Validator rules:** the storylet must be ME3, `trigger: player`, not repeatable, and
  have choices but no outcomes. Its replies must be exactly its choices.
- **Text:** lines are single paragraphs. The loader collapses YAML's wrapping, as it does
  an email's body.
- **Changed since:** the scene format replaced the alternation rule and the one answer per
  reply; see "Post-v3: the scene format" below.

Modelling the conversation's condition (9001) needed two variables the content didn't
have, both now bound and their writers modelled:

- Tali in the squad (`me3.squad.tali.in_party`), set by the dreadnought's new
  `tali_rejoins` outcome through transition 250, gated by the lifted
  `me3.rannoch.tali_present` (178);
- her R2 (`me3.normandy.tali.had_r2`), set by a new `me3.rannoch.tali_after_rannoch`
  through transition 2035, gated by the lifted 847.

Without them the storylet could never fire in simulation.

## Post-v3: overlays

A change set may now carry content of its own: a `content:` block that adds variables,
conditions, traits and storylets, edits storylets, changes conditions, and removes
storylets (`plans/2026-11-25-overlays.md`). It is then an overlay on `content/`.

Why: a large narrative change can't be a handful of compiled conditions. It changes the
model itself, and the experiment has to compare it against the unchanged model. Edited
directly, `content/` would stop being the vanilla model that every experiment's baseline
is. So `content/` stays vanilla, and each change lives in its overlay.

- **Form.** `changes/NAME.yaml` with a `content:` block, or a directory `changes/NAME/`
  holding `overlay.yaml` (the change set's keys, and optionally `content:`) plus content
  files with the same keys at their top level.
- **Additions** (`vars:`, `conditions:`, `traits:`, `storylets:`) have the same form as in
  `content/`, and load with it, so every validator rule applies to them.
- **`edit:`** replaces storylet fields: `{<id>: {base: <hash>, <field>: ...}}`, with
  `null` removing a field. `id` can't be edited. Choices and outcomes can also be edited
  one at a time: `remove_choices: [id]`, `choices: {id: {<field>: ...}}`, and
  `add_choices: [...]`, likewise for outcomes. A new outcome may say `before:` or `after:`
  an existing one, since outcome order matters.
- **`edit_conditions:`** changes an unlifted condition's code. A lifted condition is
  refused there. Its new code goes under the change set's top-level `conditions:`, which
  compiles it, so the game and the model can't part.
- **`remove:`** removes storylets, each given as `{id, base}` with the same hash as an
  edit.
- **The hash.** `base:` is the edited storylet's hash when the edit was written: `h` and
  16 hex digits of its expanded mapping, traits included, notes, summaries and evidence
  not. If the base storylet changes later, the hash no longer matches and validation
  warns, so an edit can't silently apply to a storylet it wasn't written against.
  `pnpm storylet hash <id>` prints the current hash.
- **Edits apply to the raw mappings**, after `foreach` expansion and before the storylets
  load. Traits, the per-game checks and error messages then work as for any content.
- **Variables can't be redeclared or edited** in this version.
- **The id ledger.** `allocations:` in `content/campaign.yaml` gives each overlay its
  state, conditional, transition, TLK, resource and node ids, and its packages. Entries
  are never deleted, because shipped ids end up in save games. `compile`, `experiment` and
  `validate --overlays` refuse an id the overlay wasn't given, including ids derived from
  a start id (a diagnostic run, a node range).

The three mod scenes that were in `content/me3/scenes.yaml` moved into the `content:`
blocks of `tali-writes`, `talitalks` and `legion-ceasefire`. That changed the seeded
output, so the engine digest was re-recorded.

## Post-v3: the scene format

`docs/plans/2026-11-25-scene-format.md` widened `scene.conversation` so a storylet can
write the scenes large narrative changes need, starting with Shepard's indoctrination at
the start of ME2: several speakers, lines in any order, branches, conditional lines, a
second decision in the same moment, and male and female text.

Why this shape: each construct is one the game's conversations already have, so it lowers
to nodes the game plays without new machinery. The rules below come from vanilla LE3,
measured over 20 LOC packages (`docs/debugging.md`), and from what the game checks on a
node. Anything with no vanilla structure behind it is refused at load, not discovered in
game.

### Speakers and lines

- `speakers:` adds speakers beside the owner and Shepard: `{party: <in-party variable>}`
  for a squadmate, `{existing: <actor tag>}` for an actor in the host level, or `voice`
  for a speaker with no actor (a voice in Shepard's head).
    - A speaker the game can't find when their line comes up ends the conversation, so a
      `party` speaker's in-party variable must be in the storylet's `requires`.
    - Every speaker must speak or be spoken to, and no two may share an actor tag; vanilla
      has neither. `compile` refuses both.
    - `existing` and `party` speakers build and play in LE3; `voice` waits on the level
      editor (`docs/compiling.md`).
- Lines come in any order, and a spoken line may say `to:` whom. Vanilla joins two spoken
  lines with an auto-continue reply, and so does the lowering. Shepard speaking first, or
  twice in a row, goes through a silent entry: an entry with no text, which the game
  passes straight through.
- Scenes may be ME2 or ME3. Only LE3 compiles until the ME2 route exists.

### Replies

- A reply may lead on to `then:` lines, in any order, as the scene's lines are. `answer:`
  is short for one line by the owner, and a reply may have neither. A choice's reply ends
  the conversation after its lines.
- `{investigate: true, back: true, paraphrase, line}` is an investigate reply.
    - Its key is a name of its own, not a choice, so it has no effects: asking a question
      decides nothing.
    - It goes in the wheel's investigate slot, and its lines come back to the wheel, so
      every way through takes exactly one choice.
    - A wheel has at most 5, because no vanilla wheel has more than 5 unconditional
      investigate replies. A wheel can't be investigate replies only, because no vanilla
      wheel is.

### Checks and variants

- A line may have `if:`. `one_of:` lists variants, all Shepard's or all spoken, and the
  first whose `if:` holds plays; only the last may have none. An investigate reply may
  have `if:`, and a choice's `requires` is its reply's check.
- Each check is one bool, either polarity, or a condition bound to a conditional. That is
  all the game checks on a node. A mod-owned conditional a node checks compiles with the
  change set.
- "First passing plays" is the game's order rule for reply entry lists, starting lists and
  sibling Shepard lines, measured in vanilla. Variants rely on it.
- The engine ignores line checks: they choose text, not what the storylet does.
- A conversation's storylet needs a choice with no `requires`. The game plays the
  conversation whenever its conditional holds, so some choice must always be offered.
- When only one reply on a wheel passes its check, the game plays it without showing the
  wheel, on a spoken or a silent entry alike. So a choice whose `requires` hides every
  other one is taken without the player choosing it, and the engine's offering it as a
  choice is the one place the model and the game differ. Confirmed in game
  (`docs/debugging.md`).

### Follow-ons

- `continues: <storylet>/<choice>` makes a storylet a follow-on: the second decision of
  the same moment. It is a storylet key, not a scene key, because the engine reads it.
- The engine makes a follow-on available once that choice has been made, until it fires,
  and fires it ahead of every other storylet, so its choices see the state the parent
  choice left.
- The validator keeps that "straight after". A follow-on has no `requires`, `trigger` or
  `priority` of its own, has a choice with no `requires`, is in its parent's game, and
  neither repeats.
- A conversation's follow-on repeats its parent's `with:` and `speakers:`. It has no
  effects of its own, since it has no start to write them. It compiles as part of its
  parent's conversation, after the choice's lines.

### Text

- Any text (a line, a paraphrase, a reply's line, an answer) may be
  `{male: ..., female: ...}`, for a male or a female Shepard. The two must differ.
- Both go under one string id, in the TLK's male and female sections, and the line lasts
  as long as the longer text needs. `compile` lowers them, but won't write the mod until
  the level editor's TLK writer can write the female section.

### What it compiles to

- The scene lowers to a node-level conversation graph
  (`src/storylet/compile/convgraph.ts`): entries and replies, their checks, the starting
  list, the strings and the silent id. Every id the level editor's writer needs is in it,
  allocated from the overlay's ledger entry; the writer allocates nothing.
- `compile` writes it as `conversation-graph.json` (version 2), grouped by host level, so
  a change set may hold several conversations (`docs/compiling.md`). Its spoken entries
  are skippable non-text lines, which the version 1 spec can't say, so compiled scenes
  build only from the graph.
- The graph is the starting point for the format in the graph compile plan's step 3
  (`docs/plans/2026-11-24-graph-compile.md`), which models existing conversations.
