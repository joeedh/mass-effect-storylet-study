# Step 1 of the in-game storylets plan: classify content, define the compilable subset

Parent plan: `docs/plans/2026-11-10-in-game-storylets.md`, step 1.

## Goal

Prepare the content for compiling without compiling anything yet:

- Every condition and effect in `content/` gets one of the parent plan's four kinds:
  lifted, observed, authored or simulation-only. Mixed cases keep a primary kind and list
  the inputs that make them mixed.
- A report lists the kinds per storylet.
- The compilable subset of the expression language is defined in code. The validator
  checks conditions against it only when they are marked for compiling, so nothing is
  flagged yet.
- Canonical refs can be mapped back to each game's local plot and element ids.

Not in scope: reading game files (steps 2-4), emitting mod files, compiling effects.

## What the data shows

Counted from the content and the three plot databases on 2026-11-10. The reviewer
re-checked every count.

- **Content.** 145 storylets, 362 vars, 917 effects (292 of them from traits, 157 with a
  `story.*` target). Named conditions: 51 with a `ref:` (4 ME1, 25 ME2, 22 ME3), 32
  without, and 17 `derived:` values.
- **Cross-game state.** The Genesis storylets (ME2) make 20 writes to `me1.*` variables,
  and `me2.import.me1_save` reads `me1.*`. LE2 has no `me1.*` variables. Of 4,513 ME1
  state variables, 418 have no copy in LE3.
- **BioWare's conditional language**, from all 6,964 conditionals:
    - No function calls, no `?:`, `/` or `%`, no string literals. No conditional
      references another.
    - `+`, `*` and unary `-` appear only in LE3, and `-` only on literals (35 uses). LE1
      and LE2 have no arithmetic at all.
    - Typing is strict. `!`, `&&` and `||` only take bools. Bools are compared only with
      `==`/`!=`, and only against bools. Ints and floats are compared only with numbers.
      An int is never used as a truth value.
    - `argument` is the parameter of a parameterized conditional, compared with ints.
    - Engine names (`Player.CharmCheck`, `Speaker.InParty` and others, about 490 uses)
      can't be expressed in content.
    - Four LE3 conditionals don't parse: they group with `{ }` or chain `a == b == 0`.
      Five more use `True`, `False` or `Argument`, which our parser reads as unknown
      names. None of them is lifted. Goes into `docs/debugging.md`.

## Design

### One analysis pass

`src/storylet/compile/analyze.ts` walks an expression once, for a given target game, and
returns a record that both the kinds report and the subset check use:

- inputs, by class:
    - **plot**: plot variables the target game holds;
    - **cross-game**: plot variables it doesn't hold, such as `me1.*` read in LE2;
    - **story**: `story.*` variables, including those reached through `total('tag')`;
    - **history**: `seen()` and `chose()`;
- lifted conditions called;
- the expression's type (bool or number);
- subset violations, each with its path through inlined conditions.

Named conditions without a `ref:` are followed into (inlined). Lifted conditions are
recorded as calls and also inlined for the subset check. `seen(self)` in a non-repeatable
storylet's own `requires` is ignored as an input: the engine already fires a storylet once
(18 storylets have it).

"Held by the target game" comes from `Catalog.localId` when the catalog is loaded. Without
it, a prefix rule stands in: each game holds its own refs, and LE3 also holds `me1.*` and
`me2.*`. The prefix rule misses the 418 ME1 variables that LE3 lacks.

### Kinds

Derived from the analysis and the expression's position. Nothing new goes in the YAML.

- Simulation-only inputs: story and cross-game. History is a class of its own, because it
  encodes real ordering that the game enforces some other way. It compiles to a mod-owned
  variable (parent plan, step 7).
- Rules:

| Expression                                                            | Kind                                                              |
| --------------------------------------------------------------------- | ----------------------------------------------------------------- |
| named condition with `ref: meN.cond.N`                                | lifted                                                            |
| effect whose target the storylet's game holds                         | observed; mixed if the right-hand side has simulation-only inputs |
| effect whose target is `story.*`, or a variable the game doesn't hold | simulation-only                                                   |
| storylet/choice `requires`, outcome `when`, `limit`                   | authored; simulation-only if every input is simulation-only       |
| named condition or `derived` value with no `ref:`                     | authored or simulation-only, by the same rule                     |

- Genesis writing `me1.*` from LE2 is simulation-only: the model's shortcut for state the
  LE3 save importer and Genesis 2 set up. The import bridge's writes to `me2.import.*` are
  observed with cross-game inputs, which matches what LE2's importer does.
- Literal `requires`/`when` (`true` or absent) are left out: 96 choice and outcome items,
  plus storylets with no `requires`.
- A `requires` that is exactly one lifted condition is reported as a lifted gate (13
  today), since that is where milestone A's changes show up.
- **Stand-ins aren't derivable** (decided with the user, 2026-11-11). The three
  `*.player.persuasive` conditions read only plot variables but stand in for the game's
  Charm/Intimidate checks, and trait effects such as `me3.player.reputation += 20` make up
  the amount. The rules call them authored and observed. The report flags every item with
  a `doc` (named conditions), `notes` (storylets) or a trait origin as "check notes". A
  marker in the schema is decided in step 6, when authored logic and effects are first
  compiled.

### The report: `pnpm storylet kinds`

A subcommand, not a validator section. `validate` prints problems and its exit code means
pass or fail. A per-storylet listing is a report, like `coverage`.

- A count table (kind × game), a section for named conditions and derived values, then one
  block per storylet with one line per item: kind, location, inputs by class, lifted
  calls, "check notes", and whether it is in the subset for its target game (with the
  first reason if not).
- Trait effects are collapsed into one line per storylet with counts by kind, and listed
  in full with `-v`. The loader records only how many effects came from traits, not which
  trait, so the line names the storylet's traits without attributing effects to them.
- Uses the catalog if it can be loaded, else the prefix rule, and says which.
- Options: `--game meN`, `--json`, `-v`.

### The compilable subset

- For conditions only. Effects compile to transitions (step 6). `limit` and `derived`
  values are numeric: the subset check expects a number for them, and a bool everywhere
  else.
- Per target game, defined by what that game's own database code uses. It widens only when
  steps 3 and 4 show the game accepts more:
    - Leaves: bool, int and float literals; plot variables the target game holds;
      `argument` inside a parameterized condition.
    - `!`, `&&`, `||` on bools. `==`, `!=` between two bools or two numbers. `<`, `<=`,
      `>`, `>=` between numbers.
    - LE3 only: `+` and `*` on numbers, and negative literals.
- Inlining:
    - The game's conditionals never call each other, so a reference to a named condition
      is in the subset if its inlined body is.
    - The body is checked under the caller's target game. `me3.horizon` calls
      `me2.sm.alive.miranda`, which must then be valid for LE3.
    - A condition used as a truth value must have a bool body. The engine coerces with
      Python truthiness, which the game doesn't.
    - `cond(arg)` needs `arg` to be an int expression in the subset.
    - Cycles are reported. Today the engine only stops at a recursion depth of 32.
- Outside, each with a reason:
    - `?:`;
    - `/`: Python true division, while UnrealScript's `int / int` truncates;
    - `%`: Python floors, UnrealScript doesn't;
    - builtins (`count`, `sum`, `any`, `all`, `min`, `max`, `abs`, `int`, `bool`);
    - `seen`, `chose` (a redundant `seen(self)` gets its own reason);
    - `total`, string literals and enum variables;
    - `story.*` variables and variables the target game doesn't hold;
    - anything that only type-checks under Python's `true == 1`;
    - binary `-`, which no game uses.
- All 17 `derived` values fall outside (each uses `?:`, a builtin or `/`). That is
  expected.
- The target game: a lifted condition's `ref` game; a storylet's `game` for its `requires`
  and outcomes; for a named condition without a `ref`, the game its name starts with, else
  its folder. Campaign storylets have no target game and can't be compiled.
- Inlining a lifted condition copies BioWare's code into the caller. The analysis records
  the lifted calls so that the compiler (milestone A) can recompile dependents when a
  lifted condition changes.

### Marking for compiling

- No schema change. `validate()` takes an options object instead of positional arguments
  (four call sites), including `compile: string[]`. The CLI takes `validate --compile X`,
  repeatable.
- `X` is `lifted` (all lifted conditions), a named condition, a storylet id (its
  `requires` and outcome `when`s), or `storylet/choice` or `storylet/outcome`. A name that
  is both a condition and a storylet is an error. So is an unknown name.
- Nothing is marked by default, so `pnpm storylet validate` output does not change.
  `--compile lifted` must report nothing, since all 51 are BioWare's own code.
- Why not a YAML key: what gets compiled is the compiler's input (a change set), not a
  property of the content.

### Reverse id mapping

- `Catalog.localIds(ref)` returns one entry per game that holds the variable: game, local
  ref, plot id, element id and import region. The owning game comes first. An alias ref is
  canonicalized first. `Catalog.localId(ref, game)` returns the entry for one game, or
  undefined.
- Built from `Catalog.aliases`. Plot ids are what compiled game code addresses. Element
  ids are what database code (`PE{eid}`) addresses, so both are kept.
- Policy for import-region elements whose label doesn't match the source (4 of the 18
  unaliased ones, for example `me3.bool.7012` against `me2.bool.7012`): no alias, so no
  LE3 entry. The game copies by id, but a different label means LE3 may have reused the
  id. Compiling a read of such a variable for LE3 then fails loudly instead of guessing.
- Tests check facts, not the construction:
    - Known pairs by label: `me1.bool.3828` and `me3.bool.13828` are both
      `Rescued_Kaidan`, with element ids 25000 apart. One ME2 variable and its LE3 copy,
      at the same ids.
    - `me2.import.*` variables (LE2-native) have no LE3 entry, and ME1 variables have no
      LE2 entry.
    - A label-mismatch element maps only to its own game.
    - Conditionals and transitions map only to their own game.
    - Totals: the number of ME1 state variables with an LE3 entry (4,095).

## Steps

1. Commit this plan with its review.
2. `Catalog.localIds` / `localId`, plus catalog tests. Commit.
3. `src/storylet/compile/analyze.ts` and `src/storylet/compile/kinds.ts`, plus tests:
   synthetic content for each kind rule, input class and subset rule; and, against the
   catalog, every parseable database conditional in its own game's subset, except those
   with engine names or `True`/`False`/`Argument`, whose count the test asserts.
4. `pnpm storylet kinds` in `src/storylet/cli.ts`. Add it to the README. Commit.
5. `validate()` options object and `--compile`, plus tests: no flags without marks;
   `--compile lifted` clean; a marked violation is an error; unknown and ambiguous marks
   are errors. Commit.
6. Docs: `docs/compiling.md` (kinds, subset, marking, id mapping), the debugging entry for
   the unparseable LE3 conditionals, and the parent plan's Status. Commit.

Run every check in CLAUDE.md before each commit.

## Risks / open questions

- **The subset is inferred from the plot databases, not from the game's compiler.** The
  database is the source the game was compiled from, so it is a fair floor. Step 3 or 4
  may show the game accepts more (binary `-` in LE3, arithmetic in LE1 and LE2), and
  widening is a small change.
- **Numeric semantics.** UnrealScript floats are 32-bit and ints wrap. The subset allows
  float arithmetic in LE3 (`me3.player.persuasive` multiplies by a float). Comparing a
  compiled condition against the engine at boundary values is step 5's job.
- **Engine names** (`Player.*`, `Speaker.*`) can't be expressed in content. When a
  storylet needs one, that takes a schema change.
- **Observed is an assumption** that the game writes the variable somewhere. Stand-ins are
  flagged "check notes", not reclassified (see Kinds). Step 4's state event maps are the
  real check.
- **Trait `requires`** are merged into the storylet's `requires` by the loader. No trait
  has one today. If one appears, it is classified as part of the storylet's `requires`.

## Review

A fresh-context agent reviewed the first draft on 2026-11-10. It read only this plan, the
parent plan and the code, content and data they point to, and checked its claims with
probe scripts. It confirmed all the counts and database facts in the draft. Findings, with
the ones re-checked before resolving marked "checked":

1. **Plot variables were assumed to exist in the target game** (high; checked: 20 Genesis
   writes to `me1.*`, LE2 has no `me1.*` variables, 418 ME1 variables have no LE3 copy).
   The draft would call the Genesis writes observed and accept `me1.*` leaves in LE2
   conditions. Resolved: the id mapping moves first; a cross-game input class; a target
   the game doesn't hold is simulation-only; subset leaves must be held by the target
   game.
2. **Stand-ins for engine checks look authored and compilable** (medium-high; checked: the
   three `persuasive` docs). Not derivable from refs, bindings or `story.*`, so the user
   was asked. Resolved by the user's choice: no schema change now; the report flags items
   with a `doc`, `notes` or a trait origin; a marker is decided in step 6.
3. **`seen()`/`chose()` were treated as `story.*`** (medium). Resolved: a separate history
   class; redundant `seen(self)` ignored; single lifted gates reported.
4. **The database test would fail as written** (medium): engine names and
   `True`/`False`/`Argument`. Resolved: excluded, with the excluded count asserted.
5. **Inlining was underspecified** (medium). Resolved: the caller's target game, cycle
   detection, bool bodies for truth values, recorded lifted dependencies, and a statement
   that all derived values fall outside.
6. **The id-mapping tests were tautological, and one claim was false** (low-medium;
   checked: 418 of 4,513 ME1 variables have no LE3 entry, and `me2.import.*` has none).
   Resolved: tests on known pairs, absent entries, label mismatches and totals, plus a
   written policy for label mismatches. Element ids are kept because database code uses
   them.
7. **Loose positions** (low): literal choice and outcome `requires`, trait `requires`,
   numeric `limit`. Resolved in Kinds, the subset and Risks.
8. **Marking** (low): ambiguous names, 51 flags for milestone A, positional `validate()`
   arguments. Resolved: an error on ambiguity, the `lifted` selector, an options object.
9. **Arithmetic details** (low): `-` appears only on literals; 32-bit floats. Resolved:
   negative literals only; numeric semantics added to Risks.
10. **Simpler alternative: one analysis record per expression** instead of separate
    walkers for kinds and the subset. Adopted (Design, "One analysis pass").

## Status

- 2026-11-10: plan written and reviewed.
- 2026-11-11: review findings applied; the stand-in question decided with the user. Work
  starts.
- 2026-11-11: done. Commits: the id mapping; the analysis, kinds and
  `pnpm storylet kinds`; `validate --compile`; docs (`docs/compiling.md`, a debugging
  entry). Corrections made during the work:
    - A named condition's target game comes from its name before its folder. The folder
      rule gave test content outside a game folder no target game.
    - 13 lifted gates, not 12: 12 storylet `requires` plus one choice,
      `me3.earth.illusive_man/persuade`.
    - The 18 unaliased import-region elements are 4 label mismatches and 14 with no source
      element. Two of the mismatches are ME1's corrupted labels (`Enle1ssUnion`), so the
      label rule misses them. Documented, not special-cased.
    - The excluded count in the database test is 119 conditionals (the review's "about
      490" counted uses of engine names).
