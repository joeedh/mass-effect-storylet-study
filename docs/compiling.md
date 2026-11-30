# Compiling storylets into the games

How storylet content relates to the games' own plot logic, which parts of it a compiler
can turn into game conditionals, and how lifted conditions and changed transitions are
compiled into mods. Steps 1, 5 and 6 of `docs/plans/2026-11-10-in-game-storylets.md`. The
code is in `src/storylet/compile/`.

```sh
pnpm storylet kinds                       # every condition and effect, by kind, per storylet
pnpm storylet kinds --game me3 -v         # one game, trait effects listed in full
pnpm storylet validate --compile lifted   # fail if a marked condition can't be compiled
pnpm meplot lifted                        # lifted conditions vs. the game's code (needs exports)
pnpm storylet compile changes/NAME.yaml   # a change set's mod sources, in build/mod/NAME
```

## Four kinds

Every condition and effect gets a kind, derived from what the loader already knows: `ref:`
on named conditions, the refs variables are bound to, and `story.*` names. Nothing in the
YAML records it.

| Kind            | What it is                                                                                     | Game counterpart                             |
| --------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------- |
| lifted          | a named condition with `ref: meN.cond.N`                                                       | that conditional, one to one                 |
| observed        | an effect on a plot variable the storylet's game holds                                         | a write the game makes somewhere             |
| authored        | `requires`, `when`, `limit`, named conditions without a ref                                    | gating the game does somewhere, in some form |
| simulation-only | effects on `story.*` or another game's variables; expressions with only simulation-only inputs | none                                         |

Inputs fall into four classes:

- **plot**: variables the target game holds;
- **cross-game**: plot variables it doesn't hold. LE2 holds no `me1.*` variables, and LE3
  lacks 418 of ME1's 4,513;
- **story**: `story.*` variables, including those summed by `total('tag')`;
- **history**: `seen()` and `chose()`.

Story and cross-game inputs are simulation-only. History isn't: it encodes real ordering
(Saren after Sovereign), which the game enforces with state the model doesn't track. To
compile it, a storylet needs a mod-owned variable (parent plan, step 7).

An item is **mixed** (reported as `observed + simulation-only` or
`authored + simulation-only`) when its kind isn't simulation-only but some inputs are. The
mission traits are the common case: `me3.player.paragon += story.shepard.style == ...`
writes a real variable, but the amount comes from the declared play style.

Details that matter when reading the report:

- A lifted condition counts as a single plot input. Its reads aren't listed, since its
  code is BioWare's and the validator checks it against the database.
- `seen(self)` in a non-repeatable storylet's own `requires` is ignored as an input. The
  engine fires such a storylet once anyway (18 storylets have one).
- A `requires` that is exactly one lifted condition is a **lifted gate** (13 today).
  Milestone A's changes to lifted conditions show up there first.
- Literal `requires` and `when` (`true`, or none given) are left out.
- The Genesis storylets write `me1.*` variables from ME2. That is simulation-only: the
  model's stand-in for what LE3's importer and Genesis 2 set up. The import bridge's
  writes to `me2.import.*` are observed, because LE2's importer makes them, and its inputs
  are cross-game.

### What the kinds can't see

Some content reads and writes only plot variables but is still a model:

- `me1.player.persuasive`, `me2.player.persuasive` and `me3.player.persuasive` stand in
  for the game's Charm/Intimidate checks (`Player.CharmCheck` and similar engine values);
- trait effects such as `me3.player.reputation += 20` make up the amount.

Only the prose says so. The report flags every named condition with a `doc` ("check doc"),
every storylet with `notes` ("check notes") and every trait effect ("check the trait
docs"). Whether to add a schema marker is decided in step 6 of the parent plan, when
authored logic and effects are first compiled. Until then, nothing but lifted conditions
gets compiled.

## The compilable subset

What a compiler may emit for each game, defined by what that game's own plot database code
uses. From all 6,964 conditionals:

- There are no function calls, no `?:`, `/` or `%`, and no strings. No conditional
  references another.
- `!`, `&&` and `||` take bools. Bools are compared only with `==`/`!=`, and only with
  bools. Ints and floats are compared only with numbers. An int is never used as a truth
  value.
- `+`, `*` and unary `-` appear only in LE3, and unary `-` only on literals. LE1 and LE2
  have no arithmetic.

So, per target game:

- leaves: bool, int and float literals; plot variables that game holds; `argument` in a
  parameterized condition;
- `!`, `&&`, `||` on bools; `==`, `!=` between two bools or two numbers; `<`, `<=`, `>`,
  `>=` between numbers;
- in LE3 only: `+` and `*` on numbers, and negative literals.

The subset is a floor, not the game compilers' limit. Widen it when steps 3 and 4 of the
parent plan show a game accepts more (binary `-` in LE3, say).

Everything else is outside, with a reason in the report:

| Construct                                    | Why it can't be compiled                                                                             |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `?:`, builtins (`count`, `sum`, `min`, ...)  | no counterpart in the game's conditionals                                                            |
| `/`                                          | Python's true division; UnrealScript's `int / int` truncates                                         |
| `%`                                          | Python's floored modulo; UnrealScript's doesn't floor                                                |
| `seen()`, `chose()`                          | the game has no variable for the engine's history                                                    |
| `total()`                                    | no counterpart; sums variables, most of them `story.*`                                               |
| strings, enum variables                      | the game's plot state is bools, ints and floats                                                      |
| `story.*`, variables the game doesn't hold   | no game variable to read                                                                             |
| `me2.flag == 1`, `count && flag`, `flag > x` | only type-check under Python's rules (`true == 1`, truthiness); `pycompat.ts` reproduces those rules |

Named conditions are inlined, because the game's conditionals can't call each other:

- A reference is in the subset if the inlined body is, checked under the caller's game.
  `me3.horizon` reads `me2.sm.alive.miranda`, so that body has to be valid for LE3.
- A condition used as a truth value needs a bool body. The engine would coerce a number
  with Python truthiness.
- Cycles are reported rather than followed.
- A lifted condition inlined into a caller is a copy. When milestone A changes it, every
  compiled caller has to be recompiled. The analysis records lifted calls for that.

The target game is a lifted condition's ref game. For a storylet's `requires`, choices and
outcomes it is the storylet's `game`. For a named condition without a ref, it is the game
its name starts with, else the folder it is in. Campaign storylets have none.

Today, all 52 lifted conditions are in the subset, and so are 189 of the 425 other
conditions. All 17 `derived` values are outside it, as each uses `?:`, a builtin or `/`.
The most common reasons are `story.*` inputs and enum comparisons (ME2's suicide mission),
then LE2's lack of arithmetic (ME2's persuasion ratio).

`tests/kinds.test.ts` checks every database conditional against its own game's subset. It
passes for all 6,955 that parse and have code, except 119 that use engine names
(`Player.*`, `Speaker.*`, `Owner.*`, `Listener.*`) or LE3's capitalized
`True`/`False`/`Argument`. Content can't express either.

## Marking conditions for compiling

`validate --compile X` (repeatable) marks conditions, and a marked condition outside the
subset is an error. `X` is one of:

- `lifted`: every lifted condition;
- a named condition;
- a storylet id: its `requires` and its outcomes' `when`;
- `storylet/choice` or `storylet/outcome`.

An unknown name is an error, and so is a name that is both a condition and a storylet.
Nothing is marked by default.

Marks aren't a YAML key, because what gets compiled is the compiler's input (a change
set), not a property of the content.

## Canonical refs to local ids

Content uses canonical refs (`me1.bool.3828`). A game addresses a variable by its own plot
id, and its plot database by element id. `Catalog.localIds(ref)` lists every game that
holds the variable, owning game first. `Catalog.localId(ref, game)` gives one.

| Canonical ref | LE1                 | LE2                 | LE3                               |
| ------------- | ------------------- | ------------------- | --------------------------------- |
| `me1.*`       | plot id, element id | not held            | plot id +10000, element id +25000 |
| `me2.*`       | not held            | plot id, element id | same plot id and element id       |
| `me3.*`       | not held            | not held            | plot id, element id               |

- LE2's `ME1_Plots_for_ME2` variables are LE2's own (`me2.*`), filled by the save
  importer. They are not ME1's variables, and LE3 doesn't hold them.
- LE3's import regions don't contain every variable: 4,095 of ME1's 4,513 state variables
  have an LE3 copy.
- 18 import-region elements are not treated as copies (`build/anomalies.txt`), so they
  belong only to LE3:
    - 14 have no source element at the offset id at all.
    - 4 have a different label from the source. An example is LE3's `me3.bool.7012`,
      `Atrium_Combat_Complete`, where ME2's is `Liara_Ambient_Spoken`. The game copies by
      id, but a different label suggests LE3 reused the id, so a compiled read fails
      instead of guessing.
    - Two of the four are false negatives: two of ME1's `DLC_Caleston` labels were
      corrupted by a find-and-replace (`EndBossUnion` → `Enle1ssUnion`; see
      `docs/debugging.md`). Bind them by hand if a storylet ever needs them.
- Conditionals and transitions are never shared between games.

## Emitting each game's code

`src/storylet/compile/` turns content code into each game's own conditional syntax, and
reads the game's syntax back.

- **`tree.ts`** is the shared form: canonical refs, `argument`, typed literals, `!`, `&&`,
  `||`, comparisons, `+` and `*`. A literal takes its kind (int or float) from the
  variable it is compared with, or from a float beside it in arithmetic, so `1.0` in
  2711's `(1.0 + me3.float.10065)` stays a float.
- **`unreal.ts`** is LE1 and LE2: a whole `F<id>` function, with the fewest parentheses
  that keep the tree. The `gv` preamble is written only when the body reads a plot
  variable, as the decompiler does.
- **`le3.ts`** is LE3's `.cnd` text: every operator group in parentheses, a chain of one
  operator as one group. LE3's own code never uses `!`, so the emitter pushes it inward
  (De Morgan, flipped comparisons) until it reaches a bool, which becomes
  `x == Bool false`. Bare bools stay bare, as in the game's 954.
- **Engine calls are outside the subset.** `bioWorld.GetXPLevel()` (LE1, LE2) and
  `Function :InFullDecisionMode` (LE3) are reported as errors, not guessed.

Reading the game's code and writing it back gives the original text for every conditional
in the subset, from the exports of 2026-11-18:

| Game | Exact round trips | Outside the subset (engine calls) |
| ---- | ----------------- | --------------------------------- |
| LE1  | 1,083             | 54                                |
| LE2  | 1,663             | 36                                |
| LE3  | 3,693             | 55                                |

## Checking lifted conditions against the game

`pnpm meplot lifted` compares each lifted condition's code with the code the game runs,
from a game data export (`docs/gamedata.md`).

- **Same:** equal after normalizing (`x == true` to `x`, literals on the right, chains
  sorted).
- **Equivalent:** different trees, but equal in every state that matters. This needs every
  comparison to be a variable against a literal, so that testing each variable at its
  literals and one either side is exhaustive.
- **Unproven:** agreed in every state tried, but the comparisons involve two variables or
  arithmetic, or there were too many states to try them all.
- **Different:** the row gives a state where the two disagree, and the command fails
  unless the condition is in `KNOWN_DIFFERENCES` (`src/storylet/compile/lifted.ts`) with a
  reason.
- **Repeated in:** other conditionals in the game whose code contains all of this one's
  terms. LE2's 739 repeats 737 and 738, so changing either means changing 739 too.

On 2026-11-18 all 52 lifted conditions are the same as the game's, literal kinds included.
Without an export the command says so and passes.

`meplot lifted --emit DIR` also writes `compile-input-<game>.json`: every lifted condition
emitted from the content's code. Compiled with `GameDataExport compile`, all 52 compile;
LE1's 4 and LE2's 26 give the game's exact bytes. LE3's 22 give 6 exact. The other 16
differ only in term order: the plot databases list terms in a different order from the
compiled game code. That is why an unchanged condition in a change set is emitted from the
game's own code, not the content's.

## Checking bound transitions against the game

A storylet, choice or outcome can name the game transitions its effects mirror:

```yaml
- id: me3.citadel.wrex_confrontation
  effects: ["me3.citadel.wrex_confronted = true", "story.me3.asset.krogan = 100"]
  transitions: [me3.trans.2125]
```

The loader requires transition refs of the storylet's own game, and `storylet validate`
requires them to be in the plot database. `meplot lifted` then lists each bound transition
below the lifted conditions, one row per write the transition makes
(`src/storylet/compile/effects.ts`).

- **Writes are expanded first.** A consequence element contributes the writes of the
  transition it runs. Setting a substate also clears its siblings and, under `parentOr`,
  sets its parent; each of those is a row.
- **Only the node's own effects are compared,** not those its traits add.
- **same:** an effect writes the target with the same operator and value. `x -= 1` matches
  the game's `+= -1`.
- **different:** an effect writes it otherwise, including `=` against an increment. The
  command fails unless the binding is in `KNOWN_DIFFERENCES`, with a reason.
- **game also does:** no effect writes the target. Never an error, because a storylet
  compresses a scene.
- **depends on the caller:** the element writes the argument its caller passes. When every
  caller is a conversation and they all pass the same argument, that argument is used and
  the row becomes same or different. Kismet's arguments aren't exported, so a Kismet
  caller leaves the row undecided.
- **not comparable:** the effect's value is an expression, not a constant.
- **not modelled:** `function` and `local*` elements.
- **unbound:** a node effect on a real plot variable that no bound transition writes.
  Information only: binding is done a node at a time.
- A ref missing from the export fails the command. A game with no export is listed as not
  compared and passes.

A transition id names one event in each game. LE1 keeps transitions in two maps,
`StateTransitionMap` and `ConsequenceMap`, but no id is in both (checked 2026-11-18), so
the ref needs no map.

### Finding and adding bindings

`pnpm meplot suggest` lists, for each node with observed effects not yet bound, the
transitions that make each effect's exact write (same target, operator and value).

- Substate parents and siblings count as writes, and a conversation caller's argument
  fills in a `useParam` element, as in the check.
- **cover:** the fewest transitions found, greedily, that make every effect with a
  candidate.
- **uncalled:** a candidate that no exported Kismet node or conversation runs. The game
  may make that write some other way, so an uncalled transition is never bound.
- `--only` keeps the nodes one called transition makes, with no other candidate. Those are
  the safe ones to bind without reading the scene.

`pnpm meplot bind NODE=me3.trans.2125` prints a node's `transitions:` and `effects:` for
pasting into its YAML.

- The node's effects that the transition writes are replaced by the game's write, so the
  simulation never writes a target twice.
- The transition's other writes are listed as left out; `--all` adds them, with a note for
  each ref no content var binds yet.
- Writes from a caller's argument that can't be resolved are left out, with the reason.

A template binds its expansions through a field of each binding. In the suicide mission,
each squadmate's death transition is in the `roster`:

```yaml
roster: &roster
    - {
          who: miranda,
          tech: false,
          leader: true,
          biotic: false,
          htl: 1,
          death: me2.trans.212,
      }
...
- foreach: *roster
  id: "{who}_shot_in_vents"
  effects: ["me2.squad.{who}.dead = true"]
  transitions: ["{death}"]
```

On 2026-11-18, 139 nodes are bound and all 139 are the same as the game's writes. They are
every node `--only` listed, after the first binding by hand: 53 written out and 86
generated from suicide mission templates. The transitions make 310 writes the nodes don't
model, mostly journal entries and substate siblings. Three single-candidate nodes are left
unbound because their transition is uncalled: `me1.citadel.saren_final/persuade`,
`me2.genesis.shepard/female` and `me3.cronos`.

## Gates: what the game checks before a node

A bound node's transition runs only where the game reaches its callers. What the game
checks on the way is the node's **gate**: an OR of paths, each an AND of checks.
`src/meplot/gates.ts` finds it by walking back from each caller through the Kismet and
conversation graphs (`kismet.json`, `conversations.json`, `docs/gamedata.md`).

- **What a check can be:** a plot conditional (`PMCheckConditional`, or a line's
  conditional), a plot bool (`PMCheckState`, or a bool compare on one plot bool), an
  earlier conversation entry that must fail, a Kismet compare on plot variables, or an
  opaque branch (a compare or switch on the level's own variables).
- **Where a path stops:** at an event the walk can't go back through (level load, trigger,
  use, a remote event, a conversation nobody starts in Kismet).
- **Start checks are decided** where the starting path set the variable they read: a comm
  terminal's Kismet runs 3649 with no `Param`, so the entry checking `1060(1)` drops out.
- **Paths are tidied** at every step: repeats merged, contradictions dropped, and a path
  that includes another's checks dropped, its stops kept. At most 48 paths are kept per
  object; the rest stand as one path with a `limit` stop and the checks they all share.
  "Every path" for a capped gate means every listed path.
- **One hop back:** for a check on every path, the transitions that set what it reads,
  with their own gates. A setter with more than 20 callers (LE1's 3649 records every
  dialogue choice) is general-purpose and isn't followed.

`pnpm meplot gates <transition|node id>` prints the gate. Given a node id, it first prints
the node's report: each check, on every path or some, and how far the content has it.

| Status        | Meaning                                                                 |
| ------------- | ----------------------------------------------------------------------- |
| `lifted`      | a lifted condition; "in this node" if its `requires` or `when` names it |
| `not lifted`  | a plot-database conditional, with its path and code                     |
| `scene state` | conditional code that reads the scene or skills, not plot state         |
| `bool`        | a bool check; the content's variable if one is bound                    |
| `entry order` | an earlier entry that must fail                                         |
| `compare`     | a Kismet compare on plot variables                                      |
| `branch`      | an opaque branch; repeats at other sites are counted on one line        |

- For the unlifted conditionals on every path, the report prints the `meplot bind` line
  that writes their `conditions:` entries.
- `pnpm meplot lifted --gates` prints one line per bound node (about 20 seconds for all
  three games).
- On 2026-11-21: 16 of 16 bound storylets, 28 of 30 choices and all 93 outcomes have a
  check found; 130 distinct conditionals gate them, 32 of them lifted.
- Lifting goes only as far as the content already meant: a gate is lifted where the
  finder's every-path check says what the node's `requires` said, so validation and seeded
  simulations don't change (`docs/plans/2026-11-20-gating.md`, step 6).

## Change sets

A change set names lifted conditions to compile into a mod, with new code for the ones it
changes, and game transitions with the writes that change (below). It lives in
`changes/<name>.yaml`, or in a directory `changes/<name>/` with an `overlay.yaml`. That
folder is outside `content/`, because the loader reads all of `content/`.

A change set can also carry content: a `content:` block of new variables, conditions and
storylets, and edits and removals (`schema-evolution.md`'s overlays). Every command that
reads a change set loads its content on top of `content/` first. The new scenes' storylets
live there: `changes/tali-writes.yaml` holds the email's storylet beside its `emails:`
entry.

```yaml
# changes/collector-ship-call-early.yaml
conditions:
    me2.progress.time_for_cr2_message:
        code:
            "me2.bool.313 == false && me2.bool.312 == true && me2.int.22 >= 8 &&
            me2.bool.3429 == false"
    me2.progress.time_for_any_message:
        code: "..." # 739 repeats 738's terms, so it changes too
```

- Only lifted conditions can be named. The game comes from the refs. A change set for
  several games compiles into one mod per game, in `build/mod/<name>/<game>/`.
- Every mod-owned id it uses must be given to it in `content/campaign.yaml`'s
  `allocations:`; `compile` refuses one that isn't.
- A condition given as `{}` is compiled unchanged, from the game's own code. That needs an
  export.
- New code is in the content's expression language.
- `compile` refuses new code for a condition whose content code differs from the game's
  (`meplot lifted`), unless the change set says `force: true`. Otherwise the content's
  idea of the condition and the game's would silently part.

`pnpm storylet compile changes/<name>.yaml [-o DIR]` writes the mod's sources to
`build/mod/<name>/` by default:

- `compile-input.json`, for `GameDataExport compile`;
- LE1 and LE2: `PlotManagerUpdate.pmu`, for Plot Manager Sync;
- `transitions-input.json`, for `GameDataExport override-transitions`, when the change set
  changes transitions;
- LE3 emails: `tlk-strings.xml` and `bioui-maillist.xml` (below);
- `README.txt`: the remaining steps. For LE3, that is building the `.cnd` with
  `GameDataExport compile ... --write-cnd`; for all three, installing a starter-kit DLC
  mod with Mod Manager (`docs/modding.md`).

After the files, `compile` lists every operation in the `content:` block:

- **compiled**: a new storylet compiled as an email or conversation, or a new condition
  compiled into its conditional;
- **simulation only**: the rest of the new storylets, edits and removals. Nothing compiles
  a storylet's `requires` or effects directly yet, so only `experiment` sees them;
- **description only**: an edit of titles, summaries, notes or evidence.

An overlay with only `content:` has nothing to compile, and `compile` says so. It can
still be validated and experimented with.

`pnpm storylet validate --overlays` validates the content with each change set on top in
turn (`--overlay <path>` for one). It adds the change-set checks: the keys load, the
ledger gives every id, and a changed transition agrees with the content bound to it. It
runs in the checks before every commit.

The generated sources contain BioWare's code with our changes, so they stay in `build/`.
The change sets are ours and are committed.

### A changed condition's reach

Under each `changed` line, `compile` reports what the change touches, when the exports are
present:

- **Where the game checks it,** in loaded, non-debug copies: conversation lines (and how
  many conversations), Kismet nodes, and the packages.
- **The bound nodes it gates:** must hold or must fail, on every path or some, and whether
  the node's own `requires` names it. A node that doesn't check it directly is followed
  one hop back, through what its every-path checks read.
- **Inline repeats:** conditionals that repeat its terms, split into those the change set
  changes too and those it leaves.
- **What it doesn't follow:** a transition the game runs from more than 20 places is
  general-purpose, and its gate says nothing about one node. Hops through one aren't
  followed. A bound node whose transitions are all general-purpose isn't checked and is
  named instead. ME3's Citadel DLC binds the paragon and renegade awards
  (`me3.trans.2562`, `2565`), which Rannoch's big choice also runs; without this they
  would read as gated by Rannoch.

```text
changed   671  me1.feros.spectre_not_mentioned
  checked at 6 places in 5 packages: 4 conversation lines (1 conversation), 2 Kismet nodes
  gates these bound nodes:
    me1.feros.zhus_hope: must hold, every path, named in its requires
  not followed: hops through 2 general-purpose setters (more than 20 callers each)
  repeated inline in: me1.cond.672, me1.cond.1345, which this mod leaves unchanged
```

It takes 2 seconds for an LE1 or LE3 change set and about 35 for LE2's, whose suicide
mission setters have about a thousand callers each.

### New emails (LE3)

A change set's `emails:` names storylets with an email scene (`docs/schema-evolution.md`),
each with the TLK string ids for its title and body:

```yaml
# changes/tali-writes.yaml
emails:
    me3.scenes.tali_writes: { title: 61250000, body: 61250001 }
```

- The storylet must require exactly one condition bound to a mod-owned conditional
  (`mod_ids:`, `docs/modding.md`). That is the email's `SendConditional`, and it is
  compiled with the change set's conditions, from the content's code: the game has none.
- It must set exactly one mod-owned int to 1. That is the `MailStatePlot`, which the game
  sets to 1 when it sends the email.
- The TLK ids must lie in the game's `mod_ids` `tlk` range, and each is used once.
- The body's paragraphs are unwrapped when the content loads: lines join with a space, and
  a blank line separates paragraphs.

`compile` writes two more files for it:

- `tlk-strings.xml`: the strings, as `<String id="...">` lines for the Male section of the
  mod's decompiled TLK;
- `bioui-maillist.xml`: the `sfxgamecontent.sfxguidata_mail_normandy` section with one
  `maillist` entry per email, for the mod's decompiled `BioUI.xml`.

To build the mod:

- Create a starter-kit LE3 mod in Mod Manager with an Internal Name TLK ID above the `tlk`
  range and below 2^27 - 4 (Admiral Tali's used 61250100). In LE3, strings after that id
  are split into male and female versions, and the kit writes its own entries at that id
  and the three after it.
- Keep every string id below 2^27 (134217728). LE3 found no string at
  1612500000-1612500001 (`debugging.md`), and BioWare's TLKs put nothing there but the
  male/female marker, 134217731. The loader rejects a `tlk` range that reaches it.
- Put the `.cnd` from `GameDataExport compile ... --write-cnd` in the mod's
  `CookedPCConsole`.
- Run `GameDataExport add-emails` on that folder with the two files (me-gamedata-export's
  README). It does what the LegendaryExplorer wiki's "Make a new email" does by dragging
  files onto Mod Manager, with the same code: the strings go into every language's TLK,
  ahead of the kit's final "Female" entry, and the entries into `BioUI.xml`. A single
  entry decompiles as `<Property name="maillist" type="3">`, the same form as Leviathan's
  (`DLC_EXP_Pack001`).

### New conversations (LE3)

A change set's `conversations:` names a storylet with a conversation scene
(`docs/schema-evolution.md`), its ids, and the level it starts in:

```yaml
# changes/talitalks.yaml
conversations:
    me3.scenes.tali_after_peace:
        package: talitalks_D # the conversation is talitalks_D.talitalks_dlg
        res_ref: 90011
        diagnostics: { out: 30004, failed: 30005, preload_done: 30006, nodes: 30007 }
        host:
            level: DLC/DLC_EXP_Pack001/CookedPCConsole/BioD_Nor_405Engineering.pcc
            template: DLC/DLC_EXP_Pack001/CookedPCConsole/BioD_Nor_405Engineering_LOC_INT.pcc
            conversation: norhen_tali_relationship2_d_D.norhen_tali_relationship2_d_dlg
            sequence: Tali
            after: { conditional: 847, output: "False" }
            start_like: norhen_tali_relationship2_d_dlg
            stage: owner
```

- **The start:** the storylet's one mod-owned condition is compiled into the `.cnd` and
  checked in the host's `sequence`, at one of two places:
    - `after: {conditional, output}`: on that check's output. If ours holds, the start
      sets the storylet's played bool, then starts the conversation; if not, the output
      goes where it went before.
    - `before_start: true`: in front of `start_like`'s start. Every link into that start
      goes to our check instead; if it fails, the host's conversation starts as before.
      Our start's Out and Failed then lead where the host start's Out leads, so the host's
      own cleanup runs after ours. Use it where no conditional check sits on the path, as
      in Legion's room (`changes/legion-ceasefire.yaml`).
- **The bools:** each choice sets one other mod-owned bool, from its reply's node.
- **Transitions** (optional): `transitions: {choice: id}` compiles that choice's effects
  into a new transition with that id, in `mod_ids`' trans range, and its reply's node runs
  it.
    - Each effect must set a plot variable to a constant, or add a constant to it, in the
      forms a transition change takes. A story variable, or a value read from another
      variable, is refused.
    - With `nodes` diagnostics, the reply also gets a diagnostic bool, so a log tells "the
      reply played but its transition didn't run" from "the reply never played".
    - The game runs a node's transition when the node ends and the next begins
      (`modding.md`).
- **Diagnostics** (optional): bools set by the start's outputs, and with `nodes` one per
  line that sets none, so a plot log shows how far a run got and how long each line
  lasted. PreLoad Done never fired in game, so it only shows a start that preloads.
- **The conversation** goes in the level file, next to its start, so nothing is looked up
  by name. The structure is the game's:
    - the NPC's lines are entries, skippable. An unvoiced skippable line waits to be
      skipped unless it is also a non-text line, so the level editor's graph writer sets
      `bNonTextLine` on each; the line then ends after its `InterpData`, shows the wheel
      while it is still up, and can be skipped (`debugging.md`);
    - Shepard's line between two of them is the entry's only reply, a standard one whose
      paraphrase id has no string, so no wheel shows (`debugging.md`);
    - the last opening entry carries the wheel. Each choice's reply leads on to its lines,
      the last of which ends the conversation. An investigate reply's last entry carries
      the wheel's links again, as vanilla's do, so the wheel's own line doesn't play
      twice;
    - a check (`if:`, a choice's `requires`) is the node's: a bool check, or a
      conditional. A mod-owned conditional a node checks compiles with the change set.
      Variants are sibling nodes, which the game tries in order. When a step may play
      nothing, what follows joins the list after it (or, after Shepard lines, an
      auto-continue sibling passes on), so a skip never strands the wheel. Such a silent
      entry is skippable, as vanilla's are, and is written with the silent id;
    - a follow-on (`continues:`) of a choice plays after that choice's lines, with its own
      wheel, in the same conversation. Name only the root conversation in
      `conversations:`. In `transitions:`, a follow-on's choices are
      `<follow-on>/<choice>`;
    - a text with `{male, female}` is one string with two texts. `add-strings` writes the
      male section only, so writing the mod refuses it until the level editor's TLK writer
      exists;
    - a line lasts its `InterpData`: about 15 characters a second, at least 2.5 s.
- **`stage`:** `copy` binds the speakers, stage and marks of `start_like`'s start, and
  `owner` only the NPC. In Tali's engineering, `copy` walks Shepard to R2's mark by the
  drive core, and `owner` leaves both where they stand. Neither adds a camera.
- **Ids:** string and node ids come from the overlay's `tlk` and `node_ids` allocations in
  the ledger (`allocations:` in `content/campaign.yaml`).
    - They are taken in order across the allocation's ranges, as the ledger lists them, so
      adding a range later extends it.
    - The strings are the scene's text in order, then the silent id, taken only when a
      node is silent: a silent entry, or Shepard's line that shows no wheel. It has no
      string and must stay out of every TLK.
    - A change set may name several conversations. Each one's ids run on from the one
      before it (after its silent id, and after its highest node id), unless it gives its
      own `strings:` and `node_ids:`. No two may share a package, a res ref, a node id, a
      bool they set or a transition.
    - Node ids keep the version 1 layout, entries from the first node id +1 and replies
      from +101, when the graph has at most 100 entries and the layout's ids are all in
      the run. Otherwise its entries, then its replies, are numbered straight through.
    - `strings:` and `node_ids:` (optional) start the run at a given id instead of the
      first. A change set the ledger doesn't know yet needs both.
    - `compile` prints each scene's needs (strings, nodes, conditionals) beside what the
      ledger gives the overlay, so ranges can be sized before a scene is written.
    - No id may be used twice in the change set.

`compile` writes `tlk-strings.xml`, `conversation-graph.json`, and, with transitions,
`new-transitions-input.json`. It writes `conversation-spec.json` only for a single
conversation that fits the version 1 spec, which no compiled scene now does: version 1 has
no skippable spoken entries.

- `conversation-graph.json` (version 2) holds every conversation, grouped by host level.
  Each carries its `strings` (`{id, text, female}`, female null unless gendered) and its
  `silent` id (null when no node is silent). `convgraph.ts` defines it, and
  `readGraphFile` reads it back and checks it.
- The README names `build-conversations`, or `add-conversation` if there is a version 1
  spec (both below).

To build the mod:

- Create a starter-kit LE3 mod with an Internal Name TLK ID above every id (the README
  gives the bound), and put the `.cnd` in its `CookedPCConsole`.
- With transitions, give it the "Add PlotManager data" add-in, for a startup package with
  the mod's own transition map. The add-in writes an empty `.cnd`, so copy ours in after
  it. Then
  `GameDataExport write-transitions le3 <ME3 game dir> new-transitions-input.json <CookedPCConsole>\Startup_MOD_<name>_INT.pcc`
  writes the transitions into it.
- `GameDataExport add-strings <CookedPCConsole> tlk-strings.xml` adds the strings to every
  language's TLK.
- `melevel add-conversation conversation-spec.json <CookedPCConsole> --game <ME3 game dir>`
  copies the host level and adds the conversation and its start. `melevel` is the level
  editor's CLI (`me-storylet-level-editor`); it replaced the exporter's builder, whose
  levels it matches export by export.
    - The game folder may come from `MELEVEL_LE3_DIR` instead of `--game`. The spec comes
      first, unlike the exporter's command.
    - It writes `<CookedPCConsole>/<host file name>`, uncompressed (the game loads
      uncompressed levels).
    - It reads the level back against the spec, compares it with the host by value, and
      fails on any difference outside the splice. It prints one JSON document: a failed
      check gives `"ok": false` and exit 1, and leaves the level in the folder to look at;
      an error gives `{"error": {"message"}}` and exit 1.
    - It reads version 1 specs only, whose entries are unskippable. The exporter's own
      `add-conversation` doesn't set `bNonTextLine` either, so skippable spoken lines are
      built only by `build-conversations`.
    - The binary is `build\native-clang\source\cli\RelWithDebInfo\melevel.exe` in that
      repo, built with `cmake --preset native-clang` and
      `cmake --build --preset native-clang-release` from
      `extern\coredcc\tools\devshell.cmd`.
- `melevel build-conversations conversation-graph.json <CookedPCConsole> --game <ME3 game dir>`
  builds from the graph file instead, for a graph that doesn't fit the version 1 spec or a
  change set with several conversations. It is the same binary, and takes the game folder,
  writes its levels and reports failures in the same way.
    - It builds each level once, with its conversations in file order, and checks each
      conversation on the level as it stood after it was added.
    - It then checks the whole level: it reads back equal to the one in memory, every
      change to the host is one some conversation makes, and undo and redo are exact.
    - Where two conversations start at the same place, the earlier in the file wins when
      both conditionals pass, whether the start goes `after` a check or `before_start`.
      The game plays one conversation per interaction; the other plays on a later visit if
      its conditional still holds. Nothing checks that two such conditionals exclude each
      other, so `compile` warns, and the README says, which conversations start at the
      same place and which of them plays. The same place is the same level, sequence and
      mode: two `after` starts on the same conditional and output, or two `before_start`
      starts in front of the same host start. An `after` start never shares a place with a
      `before_start` one, whatever their `start_like`.
    - It refuses, for now: LE2, `voice` speakers, and gendered strings (as `compile`
      does).
    - Speakers bound `existing` or `party` build and play (melevel 2b9a6ba): subtitles
      name each speaker, and the camera frames the speaker on their line.
        - A speaker must be in the level when their line comes up; a line whose speaker no
          actor has is dropped, and the conversation ends there. So a `party` speaker's
          in-party variable must be in the storylet's `requires` (the validator checks).
        - Each speaker needs a FaceFX set pair, `FXA_<conversation>_<tag>_M` and `_F`, in
          the host's LOC package (`template`). The build is refused without one, naming
          the tag. Tali's engineering has sets only for `hench_tali`, `nor_adams`,
          `nor_gabby`, `nor_ken` and the `radio_` tags of EDI, Ashley, Garrus, Kaidan, Ken
          and Liara, so other party members can't speak there yet.
        - As vanilla never does, `compile` refuses a speaker who neither speaks nor is
          spoken to on any entry, and two speakers whose tags differ only in case.
        - A `radio_` speaker's lines show the camera aimed at that tag's point of
          interest: on the Normandy, a starfield.
    - It built the two shipped conversations into the same levels as `add-conversation`,
      byte for byte. A test graph with checks, two starts and silent entries played in
      game as built (`debugging.md`, "A wheel with one passing reply never showed").
    - Two conversations at one splice played as the warning says: `changes/tali-two.yaml`,
      on Tali's level. The first played when both conditionals held, the second on the
      next interaction, and then neither.
    - The exporter's `compile` needs `--allow-modded` while the project's mods are
      installed. It reads only the official DLC either way.
- The level file replaces the host's, so only one installed mod may override it.

### Experiments: a change set against the content

`pnpm storylet experiment changes/<name>.yaml` runs the content with and without a change
set's condition changes and reports the difference. It is step 2 of step 9's loop: compare
outcomes before compiling and playing.

```sh
pnpm storylet experiment changes/<name>.yaml --start me2 --runs 2000   --expr me3.rannoch.peace --within 'me2.squad.legion.recruited'
```

- **First, as `compile` prints it:** each changed condition's reach. Then any validation
  error the change adds. A changed condition's code differing from the database isn't
  counted, since that is the point of the change.
- **Paired runs.** Run _i_ of both contents uses the seed `seed + i`, so the two runs stay
  identical until the change first matters. Differences are counted from discordant pairs:
  runs where a value held in one content and not the other.
- **Sampling.** `outcomes` samples coverage-guided, and its weights adapt from run to run,
  which would also adapt to the change. Here a warm-up of guided runs on the unchanged
  content counts each option, and both contents use those weights frozen. The base rates
  then match `outcomes`. An option only the changed content has, such as a choice an
  overlay adds, takes its count from a second warm-up on the changed content; otherwise
  its count of 0 would make it the likeliest option every time it was offered. `--uniform`
  picks options uniformly instead; it seldom reaches outcomes that need many choices to
  line up.
- **Expressions** (`--expr`, repeatable; `outcomes`' list by default): each value's rate
  in both contents, the change in points with a 95% interval for paired proportions, and
  the discordant pairs as lost/gained. The interval is a normal approximation, rough for a
  few dozen pairs or fewer, and clipped to the change that is possible.
- **Storylets and choices** that fire in more discordant pairs than a Bonferroni-adjusted
  threshold over all those tested, and those that fired in one content's runs and never in
  the other's.
- **`--within EXPR`** keeps only the pairs where `EXPR` held at the end of the baseline
  run, to read a small population directly.
- **Transitions:** the simulation runs the content's effects, so a changed transition must
  agree with the content bound to it: every write it changes or adds to a variable the
  content binds must be in the bound node's effects, made so by the overlay's `content:`
  edits. A change set where they disagree is refused. A write to a variable no content
  binds can't change anything the simulation reads; it is reported as not simulated
  (`changes/wrex-confrontation-marked.yaml`'s marker bool).
- **An overlay's new storylets** (`content:`; `plans/2026-11-25-overlays.md`) run in both
  contents, so every run is offered the same options. In the base they keep only their
  writes to variables the overlay declares that are mod-owned or `story.*`, and the report
  lists what it dropped. Edited and removed storylets are as the base has them.
- **Why the new storylets run on both sides:** removing a scene from the base instead
  would change the options' weights, and pairs would part as soon as the scene could play.
  What's measured is what its writes to the game change. A scene still in the base content
  (none are, since the overlays step) is kept on both sides the same way.
- **The Legion experiment, before and after its scene moved into its overlay.**
  `changes/legion-ceasefire.yaml --start me2 --runs 2000`:
    - **9b, with all three mod scenes in the base content**
      (`plans/2026-11-24-legion-scene-transition.md`): peace 8.8% → 10.8% (+2.1 points,
      95% 1.4 to 2.7); 41 runs gain it, none lose it.
    - **With each scene in its own overlay** (`plans/2026-11-25-overlays.md`, step 6):
      peace 7.8% → 9.9% (+2.1 points, 95% 1.5 to 2.8); 43 runs gain it, none lose it, and
      47 pairs take different steps.
    - Same effect, different base rates. The Tali email and conversation are no longer in
      either side's content, so the seeds walk other careers. The same command at
      `--start me1 --runs 200` went from 2 differing pairs to 5.
- **Checked in game:** `changes/rannoch-peace-without-consensus.yaml` was the first
  prediction played (`plans/2026-11-24-rannoch-peace-experiment.md`). On a real save in
  its target population, the game wrote the predicted peace score and offered peace.

### Changing transitions

A change set's `transitions:` names game transitions, each with the writes that change.
Every caller then runs the changed version.

```yaml
# changes/wrex-confrontation-marked.yaml
transitions:
    me3.trans.2125:
        effects: ["me3.bool.22014 = true"] # added; 2125's own write is kept
```

- **Effects say what changes, not the whole transition.**
    - If the game's transition has an element whose own target is the effect's variable,
      the effect replaces it in place. A substate keeps its parent, siblings and
      `parentOr`; only its value changes.
    - Otherwise the effect is a new element, appended after the game's, in the order
      written.
    - Elements no effect touches are kept as the game's own objects (`{ "keep": i }` in
      the tool's input), instance versions included.
- **Forms.** Targets are raw plot refs of the transition's game, as in condition code.
    - `x = true|false` for a bool;
    - `x = n`, `x += n`, `x -= n` for an int or float (the game stores `-= n` as `+= -n`);
    - `x = argument` and `x += argument` for an int: the element takes the caller's
      argument. No game has a bool that takes it, so a bool can't.
- **Refused:**
    - content and story vars, refs of another game, expressions, type mismatches, and two
      effects on one target;
    - a target the game's transition writes more than once (none in LE3, 77 transitions in
      LE1);
    - a target a substate of the transition writes as a side effect (its parent or a
      sibling), since the order of the writes would decide the result;
    - an effect equal to the game's element, which would claim a change it doesn't make;
    - a transition whose bound content differs from the game's (the check above), unless
      `force: true`;
    - a transition defined anywhere but the base game's map: an official DLC's startup
      package, or LE1's Bring Down the Sky map. The route changes only the base map.
- **What `compile` prints:** every caller of each changed transition (Kismet or
  conversation, with its package and argument), and every node bound to it, checked
  against the changed definition. A change usually makes the content's verdicts change
  too: that is information, not an error.
- **Delivery.** The tool builds a copy of the package holding the game's base map. Each
  game's route was tested in game (`docs/modding.md`); the README says which:

    | Game | Package                | The copy goes                                 |
    | ---- | ---------------------- | --------------------------------------------- |
    | LE1  | `BIOC_Materials.pcc`   | in a DLC mod's `CookedPCConsole` (autoloader) |
    | LE2  | `Startup_INT.pcc`      | over the base game's file, in a basegame job  |
    | LE3  | `SFXGameInfoSP_SF.pcc` | in a DLC mod's `CookedPCConsole`              |
    - LE2's copy is English only.
    - Each copy holds the whole base map, so only one transition-changing mod can be
      installed at a time. Changes that belong together go in one change set.

`wrex-confrontation-marked` compiles to the input tested in game (2026-11-19), and the
package built from it is byte-identical to the tested one.
`tests/transition-changes.test.ts` checks the input when `build/proof` is present. It also
replays step 9's four LE1 and LE2 control changes (2026-11-19 and 20), and each compiles
to the input tested in game.

### Step 3's changes, replayed

Step 3 of the in-game plan proved one hand-made change in each game. Each is now a change
set in `changes/`, and compiling it gives the proven file exactly:

- `virmire-early` (LE1) and `collector-ship-call-early` (LE2): the `.pmu` text is
  identical. `tests/compile-changes.test.ts` checks this when `build/proof` is present.
- `wrex-without-sabotage` (LE3): the `.cnd` from `--write-cnd` is byte-identical.

So the in-game results carry over to compiled output without replaying them.

### A new change, played in LE3

`changes/tali-admiral-needs-evidence.yaml` makes `me3.rannoch.tali_admiral` (216) true
only if Shepard presented the evidence at Tali's ME2 trial. It is written with `!` over a
group, the one form with no precedent in LE3's own code.

- On a save where Tali's trial was won by charm, the game makes her an admiral, and with
  the compiled mod she is an exile: in her own conversation and in the cabin invitation.
- 216 is read only by dialogue, so what Tali says was the evidence.

So the compiler's output, including its rewrite of `!`, does what the content's code says
in the game. Step 3's three changes cover LE1 and LE2 (above).

### A new conversation, played in LE3

`changes/talitalks.yaml` adds a conversation the game never had: Tali, after Rannoch ends
in peace, on the first visit to engineering
(`docs/plans/2026-11-21-tali-conversation.md`).

- On the Tali save, talking to her plays her first line, Shepard's, and her second, then
  the wheel. Each choice plays its line and her answer, writes only its own bool, and ends
  the conversation.
- Every line lasted its length to within 0.05 s.
- Talking to her again plays her usual talk: the played bool closes it.
- A save made inside the overridden level loads without the mod and keeps the bools.

### A scene that writes to the game, played in LE3

`changes/legion-ceasefire.yaml` adds a conversation with Legion before Rannoch whose
"prepare" reply runs a new transition, 9000, from the mod's own map: its bool, and
Rannoch's peace score + 1 (`docs/plans/2026-11-24-legion-scene-transition.md`).

- **Predicted** over 2000 ME2-started careers: peace rises from 8.8% to 10.8%. Among the
  96 careers whose sources total 4, 41 reach peace with the scene and none without it.
- **In game,** on a save between the Geth Dreadnought and Rannoch: talking to Legion
  played our lines and the wheel. "Prepare" set its bool and moved the score from 0 to 1,
  and Legion's own cleanup ran after the conversation. Later talks played Legion's own
  conversation.

### A gating change, played in LE1

`changes/udina-spectre-greeting-repeats.yaml` drops the second term of
`me1.feros.spectre_not_mentioned` (671), Zhu's Hope's lifted gate. As vanilla, Udina and
Anderson greet the new Spectre once, in the docking bay; with the change, every time the
docking bay loads.

- Vanilla, from a save after the greeting: 671 false at the docking bay's level load and
  trigger, and the bay empty.
- With the compiled mod (byte-checked against the merged `PlotManager.pcc`): 671 true at
  both and in the conversation, both characters there, the greeting played, and Paragon up
  by 2 on its reply.

So a lifted gate the finder found, changed and compiled, gates the scene the content's
node stands for (`docs/plans/2026-11-20-gating.md`, step 8).
