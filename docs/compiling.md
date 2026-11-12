# Compiling storylets into the games

How storylet content relates to the games' own plot logic, and which parts of it a
compiler can turn into game conditionals. This is step 1 of
`docs/plans/2026-11-10-in-game-storylets.md`. Nothing is compiled yet. The code is in
`src/storylet/compile/`.

```sh
pnpm storylet kinds                       # every condition and effect, by kind, per storylet
pnpm storylet kinds --game me3 -v         # one game, trait effects listed in full
pnpm storylet validate --compile lifted   # fail if a marked condition can't be compiled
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

Today, all 51 lifted conditions are in the subset, and so are 189 of the 425 other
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
