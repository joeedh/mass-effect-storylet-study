# Step 5: milestone A, lifted conditions

Step 5 of `2026-11-10-in-game-storylets.md`. The content holds 51 conditions lifted
verbatim from the plot databases (`ref: meN.cond.N`, with their code in `code:`). This
step:

- checks them against the code the games actually run;
- compiles them into each game's format, and checks the result through the game's own
  compiler;
- turns a change to them into mod files;
- plays a real plot change with PlotHarness.

## What is already known

- **Step 1 defined the target** (`docs/compiling.md`, `src/storylet/compile/`):
    - the compilable subset per game;
    - the four kinds;
    - `validate --compile lifted`, which passes for all 51;
    - canonical refs to local ids, with `Catalog.localId(ref, game)`.
- **Step 3 proved delivery by hand** in each game (`2026-11-17-manual-proof.md`). Its
  proven mod files are still in `build/proof/le{1,2,3}/changed/`:
    - LE3: 1043 without the cure-sabotaged term;
    - LE2: 738 and 739 without `GetInt(23) >= 5`;
    - LE1: 1065 reduced to `GetBool(4104) == FALSE`.
- **Step 4a exports what the games run** (`docs/gamedata.md`): every conditional
  definition, as decompiled text and bytes. `GameDataExport compile` turns text into game
  bytes. All 51 lifted conditionals recompile from their decompiled text to the game's
  exact bytes, so text that equals the decompiled text compiles to the game's bytes.
- **The decompiled text, as the review measured it on the exports:**
    - **LE1 and LE2:** every body is `return <expression>;`. The
      `local BioGlobalVariableTable gv; gv = bioWorld.GetGlobalVariables();` preamble
      appears only when `gv` is used (27 LE1 and 17 LE2 functions have none). Bare bools
      occur: 15 LE1 functions (244 is lifted) and 3 LE2.
    - **LE3:**
        - Leaves are `plot.bools[n]`, `plot.ints[n]` and `plot.floats[n]`, and the
          literals `Bool true`/`Bool false`, `iN` and `fN`. No fractional float literal
          appears anywhere.
        - The parameter `Argument` prints as `a-1`.
        - Every group is fully parenthesized, with a chain of one operator flattened into
          one group.
        - No LE3 conditional uses `!`. Bare bools do occur (954:
          `(plot.bools[20069] || plot.bools[20068])`), though the review's sample missed
          them.
        - Literal kind isn't implied by the other operand: 2562 compares a float product
          with `i43`, and 2928 a float with `f0`.
- **A minimal-parenthesis emitter reproduces the decompiled text exactly.** The review
  emitted from `expr.ts`-style trees: 1,083 of 1,083 LE1 and 1,660 of 1,660 LE2 subset
  texts, and 3,692 of 3,699 LE3. None of the 7 misses is lifted.
- **Content and game differ in term order** (1043), and the database can differ from the
  game (2078). So lifted code, compiled as written, needn't give the game's bytes even
  when it means the same thing.
- **739 copies 738's terms** and isn't lifted. Step 3's LE2 change needed both.

## Design

### A tree that keeps literal kinds

`expr.ts` turns `1.0` into `1`, so the int-versus-float kind is lost, and LE3 bytes depend
on it. Game text is therefore parsed into a small tree of our own, kept beside the dialect
code in `src/storylet/compile/`. It has the subset's operators, plus leaves for plot
variables (canonical ref and type), `argument`, and typed literals.

- **From game text:** each dialect's parser.
- **From content:** converted from an `expr.ts` node. A literal takes its kind from the
  variable it is compared with: int for int and bool variables, float for floats. A
  literal compared with arithmetic or `argument` is an int unless the content writes a
  decimal point. Where content and game disagree on a kind, the check below reports it.
- **To `expr.ts`:** for evaluation, and for printing in the content's form.

Local ids become canonical refs **through the catalog**: the element at that game's id
(`me3.bool.13021`), then its canonical ref (`me1.bool.3021`). Subtracting 10000 would be
wrong for 39 LE3-native ids that sit at 10000 plus an existing ME1 id (`me3.bool.17662`
`Female_Player` against `me1.bool.7662`). A test covers that collision.

### Dialects

One module per dialect, holding its parser and emitter, which are tested as inverses:
`le3.ts` for the `.cnd` syntax, and `unreal.ts` for LE1 and LE2.

- **LE1 and LE2 emitter:**
    - minimal parentheses: around a lower-precedence child, and around a right child of
      equal precedence;
    - `!(…)`, except on leaves;
    - `== TRUE` kept or a bare bool kept, as the tree has it;
    - the whole `F<id>` function, with the `gv` preamble only when `gv` is read.
- **LE3 emitter:**
    - full parentheses, with chains of one operator flattened;
    - `Bool`, `i` and `f` literal prefixes from the literal kind; `a-1` for `argument`;
    - `!x` and a bare bool become comparisons (`x == Bool false`, `x == Bool true`), and
      `!` on a group is pushed inward. LE3 game code never uses either form; the rewrite
      is checked through the tool.

### Checks

1. **The dialects round-trip.** For every lifted conditional in each export,
   `emit(parse(text)) == text`. By step 4a, that means the emitter reproduces the game's
   bytes. This is a real-data test; it needs no .NET.
2. **The content means what the game runs** (`pnpm meplot lifted`):
    - **Structurally:** normalize both trees (`x == false` to `!x`, `x == true` to `x`,
      comparisons with the variable on the left, flattened and sorted `&&`, `||` and `+`),
      then compare. Equal means equal.
    - **Otherwise by evaluation,** treating `argument` as an int variable: every
      assignment of the bools involved, and each int at its literals and one either side.
      A difference prints a counterexample state.
    - **Otherwise "unproven",** rather than "equal": comparisons between two variables or
      with arithmetic (1064 and 1065 compare `plot.ints[10165]` with
      `plot.ints[10180] + i3`) are sampled, not proven.
    - Literal-kind disagreements are reported too.
    - Differences go in `docs/debugging.md`, with an allow-list in the command. It passes
      cleanly with no export, saying the check was skipped.
3. **The content's own code compiles in the game** (`--tool`): all 51 conditions, emitted
   from the content, go through `GameDataExport compile`. Each must compile; where the
   term order matches the game's, the bytes must match too. This is the path check 1
   doesn't cover.

### Change sets

- **Location:** `changes/<name>.yaml`, a top-level folder. It can't go under `content/`,
  which the loader reads in full. It is not the user's untracked `mod/`. Documented in
  `docs/compiling.md` and the README.
- **What it names:** lifted conditions only. Each has optional new `code:` in the
  content's language. The game comes from the condition's ref, and all conditions in one
  change set must be for one game.
- **739 is lifted into the content** as `me2.progress.time_for_any_message`, so a change
  set can name it. This follows the house rule of lifting BioWare's conditionals verbatim.
- **An unchanged condition is emitted from the game's parsed tree,** not the content's, so
  it comes out byte-identical. With new code, the content's tree is used. `compile`
  refuses a condition `meplot lifted` flags as different unless the change set says
  `force: true`.
- **`pnpm storylet compile changes/<name>.yaml -o build/mod/<name>/`** writes:
    - LE1 and LE2: `PlotManagerUpdate.pmu`;
    - LE3: `cnd-input.json`. The tool's new `compile --write-cnd <file>` turns it into
      `Conditionals<DLC>.cnd`.
    - always: `compile-input.json` for the tool, and `README.txt` with the install steps.
- **Repo contents:** change sets hold our code. The generated sources are BioWare's code
  with our edits, so they go to `build/`, never to git.

### In game

- **Step 3's three changes are replayed offline.** Each is written as a change set. Its
  output is compared with step 3's proven file: text for the `.pmu` files, bytes for the
  `.cnd` through the tool. Identical output means the in-game result carries over, so no
  run is repeated.
- **One genuinely new change is played,** in LE3, the cheapest to run: a change the
  content motivates, chosen when the pipeline works and agreed with the user before the
  run. Step 3's procedure applies: backups, an installed-file check, and restore by hash.
  LE1 and LE2 get a new run only if the user wants one.

### Ordering

1. The tree; both dialect modules; tests with invented ids. Then the real-data round trip,
   check 1.
2. The equivalence check and `meplot lifted`; differences recorded.
3. Lift 739.
4. Change sets, and `storylet compile`; the tool's `--write-cnd`; check 3.
5. Step 3's three changes replayed offline.
6. The new LE3 change in game.
7. **Record:** `docs/compiling.md`, `docs/debugging.md`, the README, and this plan's and
   the parent plan's Status.

## Risks

- **The LE3 rewrite of `!` and bare bools** has no game precedent. Check 3 and the tool
  catch a form LE3's compiler rejects; a form it accepts but evaluates differently would
  show only in game. The single LE3 run should use one if the change needs it.
- **Literal kinds** are inferred for content code. Check 2 reports where they disagree
  with the game's.
- **Licence:** game text and bytes, and generated mod sources, stay in `build/`. Tests use
  invented ids and code, or assert ids and outcomes on real exports.

## Review

By a fresh-context agent, 2026-11-18, given only this plan and pointers to the code. It
tested the plan's claims on the real exports with throwaway scripts. Ten findings:

1. **Non-lifted conditionals: the plan contradicted itself** (high). Resolved: 739 is
   lifted into the content; change sets stay lifted-only; the "only our code" wording is
   fixed.
2. **The in-game runs would re-prove step 3** (high). Resolved: replayed offline against
   step 3's proven files; one new change, in LE3.
3. **The equivalence check wasn't complete** (medium). Resolved: structural normalization
   proves equality; evaluation finds differences; anything else is "unproven". `argument`
   is an int variable.
4. **The LE3 dialect was misdescribed** (medium). Resolved: `a-1`; `fN` only; literal kind
   kept in our own tree; the emitter's `!` and bare-bool rewrite is checked through the
   tool.
5. **Check 1 through the tool was redundant; the content's path was untested** (medium).
   Resolved: the round trip is a text test, and check 3 sends the content's emissions
   through the tool.
6. **Unchanged conditions compiled from the content were risky** (medium). Resolved: they
   are emitted from the game's tree; flagged differences need `force: true`.
7. **The round trip works, under conditions** (low). Resolved: the emitter rules, the
   preamble only when used, and the `== true` fold confined to the equivalence check.
8. **The inverse of `localId`** (low). Resolved: via the catalog, with a test on a
   colliding id.
9. **The `changes/` folder** (low). Kept top-level, because the loader reads all of
   `content/`. Documented. The game comes from the ref, so there's no `game:` key.
10. **Where the code lives** (low). Resolved: `storylet compile` in `storylet`; dialects
    in `src/storylet/compile/`; `meplot lifted` passes without an export.

## Status

- 2026-11-18: plan written and reviewed; findings applied.
- 2026-11-18: **parts 1 to 3 done** (tree, dialects, equivalence, `meplot lifted`).
    - The dialects round-trip every conditional in the subset exactly: LE1 1,083, LE2
      1,663, LE3 3,693. The rest use engine functions.
    - LE3 does use bare bools, contrary to the review, so the LE3 emitter keeps them and
      rewrites only `!`.
    - `meplot lifted`: all 51 lifted conditions are structurally the same as the game's
      code, literal kinds included, once a literal beside a float in arithmetic is read as
      a float (2711's `1.0`). No difference to record.
    - The copies search finds 739 for 737 and 738 (as step 3 found by hand), plus copies
      of 238, 194, 1065 and 1764's terms.
- 2026-11-18: **739 lifted** as `me2.progress.time_for_any_message`; `meplot lifted` finds
  all 52 the same as the game's.
- 2026-11-18: **parts 4 and 5 done** (change sets, `storylet compile`, `--write-cnd`,
  check 3, the replays).
    - Two decisions changed from the plan:
        - LE3 gets no separate `cnd-input.json`: `compile-input.json` serves both the
          tool's check and `--write-cnd`.
        - Check 3 is `meplot lifted --emit DIR` followed by `GameDataExport compile`, not
          a `--tool` flag. The repo can't know where the tool or the game is.
    - Check 3: all 52 lifted conditions compile from the content's code. LE1's 4 and LE2's
      26 give the game's exact bytes; LE3's 22 give 6. The other 16 differ only in term
      order, which the plot databases have in a different order from the game. Unchanged
      conditions come from the game's code, so change sets aren't affected.
    - Replays: `virmire-early` and `collector-ship-call-early` give step 3's `.pmu` text
      exactly (tested when `build/proof` exists); `wrex-without-sabotage` gives step 3's
      `.cnd` byte for byte. Step 3's in-game results carry over.
    - Next: part 6, one new LE3 change in game, chosen with the user.
- 2026-11-18: **part 6 done: a compiled change played in LE3.**
    - Change set `changes/tali-admiral-needs-evidence.yaml`: `me3.rannoch.tali_admiral`
      (216) is true only if Shepard presented the evidence at Tali's ME2 trial. Written
      with `!` over a group, so the run tests the LE3 rewrite of `!` (the plan's main
      risk). It compiles to
      `(plot.bools[40] && (plot.bools[2935] == Bool false) && (plot.bools[2936] == Bool false) && (plot.bools[2933] == Bool true))`.
    - 216 is read only by dialogue (Tali's geth-arc conversations, the cabin invitation,
      the Rannoch briefing), so the evidence is what Tali says; the harness can't see LE3
      conversation conditionals.
    - The user's save 10 (Tali recruited, trial won by charm) gives 216 true under the
      game's code and false under the change.
    - The `.cnd` from `--write-cnd` went into step 3's library mod,
      `DLC_MOD_StoryletProof`, installed through Mod Manager.
    - Results: the changed run (played first, by accident) had Tali as an exile in her
      conversation and in the cabin invitation; the baseline had her as an admiral in
      both. The rewritten `!` behaves as the content's code says.
    - Restore: the mod is uninstalled, no TOC lists it, and the game folder differs from
      the record taken before the runs only in rewritten TOCs, the game's settings and the
      proxy's log. The one save the runs changed (the career's autosave) was restored from
      `C:\dev\backups\le3-saves-2026-11-18.zip`; all 38 save files match it.
- 2026-11-18: **step 5 is done.**
