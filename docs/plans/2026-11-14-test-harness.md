# In-game test harness

Step 2 of `2026-11-10-in-game-storylets.md`: reach a chosen plot state in each game, and
see what the game reads and writes while playing. Every later step relies on this.

## Starting point

Checked on 2026-11-14:

- LE is installed through Steam, unmodded: no bink proxy and no `ASI` folder. There are 67
  local saves.
- No published tool logs plot activity or sets plot variables from the console. The
  ME3Tweaks ASIs come closest:
    - Kismet Logger logs each activated sequence op, by object path.
    - Function Logger logs every script function call, unfiltered and heavy.
    - Console Extension adds camera and remote-event commands, nothing for plot state.
- The user's fork of Trilogy Save Editor (TSE, `C:\dev\trilogy-save-editor`, CeCILL-2.1)
  reads and writes all three LE save formats. It only has a GUI, and its Raw Plot tab sets
  variables one at a time.
- Saves hold more than one plot table:
    - every save has the game's own table. LE1 and LE2 store ints and floats as dense
      arrays, LE3 as id-to-value maps; bools are a bit array in all three;
    - LE2 and LE3 saves also carry the ME1 table they were imported with, in ME1's layout
      (TSE: `me1_plot` in `mass_effect_2/mod.rs`, `_me1_plot` in `mass_effect_3/mod.rs`).
- LExSDKv2, the SDK the ME3Tweaks ASIs are built on, exposes what a plot ASI needs, in all
  three games:
    - the plot table, `BioWorldInfo.GetGlobalVariables()` (`UBioGlobalVariableTable`);
    - native `Get`/`Set` for bools, ints and floats by plot id;
    - `BioWorldInfo.CheckConditional(id, param)`, and `CheckState`, which is an event;
    - the Kismet plot nodes (`BioSeqAct_PMCheckConditional`, `PMCheckState`,
      `PMExecuteTransition`, and in LE1/LE2 `PMExecuteConsequence`), which hold the
      element's id in `m_nIndex`;
    - LE3's ME1/ME2 copy rules (`ME1ToME3PlotCopy`, `ME2ToME3PlotCopy`,
      `ME1PlotTable_IndexOffset` and cutoffs), which are config, not fixed;
    - per-game addresses for hooking `ProcessEvent`, `ProcessInternal`, the engine tick
      and the console's `UEngine::Exec`. They are fixed offsets into the exe.
- LExSDKv2 has no licence. Its author leaves that open on purpose.

## Decisions

Made by the user on 2026-11-14:

- **Saves:** a command-line tool in the TSE fork dumps a save's plot tables to JSON and
  applies JSON plot values to a save. This repo reads and writes only the JSON.
- **Observation:** a custom ASI, built now, in a new sibling repository
  (`C:\dev\me-plot-harness`) on LExSDKv2.
- Copyleft and unlicensed code may be read as a reference for formats and APIs. New code
  is written, not copied.

Mine:

- Nothing is installed into the game by me. Installing the bink proxy, ME3Tweaks Mod
  Manager and the ASI is the user's step, documented in `docs/modding.md`.
- No remote repositories are created and nothing is pushed.
- The first in-game check uses the stock Kismet Logger, before anything of ours runs in
  the game.

## Design

Three programs share two file formats.

### Plot state file (JSON)

Written and read by the TSE tool and this repo. The ASI writes it (`plot dump`) but reads
the plain-text patch below instead.

```json
{
    "format"   : "plot-state/1",
    "game"     : "le3",
    "complete" : true,
    "source"   : "Shepard_03.pcsav",
    "bools"    : { "13828": true },
    "ints"     : { "10165": 2 },
    "floats"   : {},
    "me1Record": { "bools": {}, "ints": {}, "floats": {} }
}
```

- Keys are the game's **local** plot ids. Canonical refs exist only in this repo.
- `me1Record` is the ME1 table an LE2 or LE3 save carries, keyed by ME1 plot id. It is
  absent for LE1 and for the ASI's dumps.
- `complete: true` (a snapshot) lists every non-default value; anything absent is false or
  0, and applying a snapshot clears what it doesn't list. `complete: false` (a patch)
  lists only the values to set, defaults included.
- Applying grows LE1/LE2's dense arrays when an id is past the end, and removes LE3 map
  entries set to 0. Floats are 32-bit and are written with enough digits to round-trip.

### Plain-text patch

`bool 13828 1`, one value per line, for the ASI's `plot load`. This repo writes it from a
plot state file.

### Plot log (JSON Lines)

Written by the ASI, one event per line:

- `write`: a plot variable changed: type, id, old and new value;
- `conditional`, `state`, `transition`, `consequence`: a Kismet plot node fired: id, param
  where the node has one, and the result for checks;
- `conditional-script`, `transition-script`: an LE1/LE2 conditional or transition script
  function ran, with a conditional's result;
- `check-state`: `BioWorldInfo.CheckState` was called;
- `mark`: a label typed at the console, to split a log into scenes;
- `load`: a level finished loading. Writes before it are the game's load-time setup
  (entitlements, canon plots, timed unlocks) and are tagged as such.

A `write` carries its likely cause: the LE1/LE2 plot script function running at the time,
else the last plot event in the same tick, else none. LE3 conversations set plot state
natively, so their writes have only the map and time.

### PlotHarness ASI (`C:\dev\me-plot-harness`)

- C++20, CMake, MSVC (Visual Studio 2026 is installed), one DLL per game from shared
  source. LExSDKv2 is a git submodule, not copied.
- **Safety:**
    - Everything runs on the game thread.
    - Before installing a hook, compare the first bytes at each fixed offset with what the
      targeted exe has there. On a mismatch, log it and install nothing.
    - Hooks never look up object names. They compare cached `UFunction*` and `UClass*`
      pointers, resolved once.
    - The log is buffered and flushed each tick, not each line.
- **Writes:** from the engine-tick hook, compare a copy of the plot table with the live
  one and log the differences. Diff every tick if that measures cheap, else every few
  ticks. A value changed and restored within one tick is missed.
- **Kismet plot nodes:** hook both `ProcessEvent` (`SequenceOp.Activated`) and
  `ProcessInternal`, as the stock Kismet Logger does, for the four node classes. Read the
  result after the original call returns.
- **LE1/LE2 script functions:** `ProcessInternal` sees conditionals (`F<id>` on any
  `BioAutoConditionals`, including DLC plot managers) and transitions, by class.
- **Not observed:** reads through `BioSeqVar_StoryManager*` variables, and LE3
  conditionals evaluated natively by conversations. Both are documented gaps, closed only
  if step 3 needs them.
- **Commands**, typed at the console (an `UEngine::Exec` hook) or written to a command
  file that is polled once a second, for when the console isn't bound:
    - `plot get <bool|int|float> <id>`;
    - `plot set <bool|int|float> <id> <value>`, through the game's setter with achievement
      evaluation off;
    - `plot dump <file>` writes a snapshot;
    - `plot load <file>` applies a plain-text patch;
    - `plot info` logs LE3's copy rules and cutoffs, to check against the catalog;
    - `plot log on|off`, `plot mark <label>`.
- Files go to `%LOCALAPPDATA%\PlotHarness\<game>\`, not the game folder.
- Workflow for setting state: set, save, reload. A level's load logic doesn't rerun when a
  value changes mid-level.
- The logic that doesn't touch the game (diffing, command parsing, patch parsing, JSON
  writing) is kept apart from the SDK and has native unit tests.

### TSE command-line tool

- `tse-plot dump <save>` and `tse-plot apply <save> <state.json> -o <out>`. `apply` prints
  every value it changes, old and new, so a patch's conflicts with the save are visible.
- `deserialize`/`serialize` are private to the Yew component `SaveHandlerProvider`, and
  `serialize` returns a base64 RPC file. They move into a module with no UI code, and the
  crate gets a `src/lib.rs` that the GUI and the tool both use.
- Tests:
    - LE2 and LE3: dump, apply the dump, and the save is byte-identical.
    - LE1 (recompressed with zlib, so never byte-identical): a second dump is equal and a
      second write is identical to the first.
    - A value set by `apply` appears in a fresh dump, in each table.

### This repo

- `src/meplot/plotstate.ts`: read and write the formats. Local ids map to canonical refs
  through the existing `Catalog.canonical`; ids the database doesn't have keep their raw
  local ref.
- `pnpm meplot plot show <state.json>`: values with labels, canonical refs and the
  storylet variables bound to them.
- `pnpm meplot plot diff <a.json> <b.json>`: what changed, by name.
- `pnpm meplot plot log <log.jsonl>`: the log with names, grouped by `mark`.
- `pnpm storylet plotstate`:
    - runs a career with the `simulate` options and a new `--until <storylet>`;
    - the engine records each write while it does, including writes back to a default,
      which `State` can't show;
    - writes a patch for one game (JSON for TSE, text for the ASI): only variables the
      game holds and the career wrote.
    - The intended use is patching a known baseline save from just before the scene, not
      laying a whole career over an arbitrary save; the docs say so.
- Tests use synthetic files and, where the catalog is needed, skip without it.

### Docs

- `docs/modding.md`: a test-harness section: install, build, the two workflows (reach a
  state; record a scene), and what isn't observed.
- `docs/debugging.md`: whatever turns out to be surprising.

## Verification

- Everything I can run: unit tests in all three repos, and builds of the ASI for LE1, LE2
  and LE3.
- TSE tool against the fork's sample saves, and a read-only dump of one local save per
  game (output to the scratchpad, never written back).
- In-game, by the user, with a checklist in `docs/modding.md`:
    1. the stock Kismet Logger logs `BioSeqAct_PM*` nodes;
    2. our ASI loads and its hooks install (its log says so);
    3. `plot get` agrees with TSE's dump of the same save, including bools, which confirms
       the bit layout;
    4. `plot set`, save, reload: TSE's dump shows the value;
    5. LE3: a value set at an ME1 id +10000 survives save and reload, and `plot info`
       agrees with the catalog's alias range;
    6. a known scene logs the expected writes.
- Step 2 is done when the checklist passes for at least LE3. Until then its status is
  "built, not checked in game".

## Order

1. This plan, with review.
2. This repo: formats, engine write recording, `meplot plot`, `storylet plotstate`, tests.
3. TSE tool.
4. ASI.
5. Docs; parent plan Status.

## Review

A fresh-context agent reviewed the first draft on 2026-11-14, reading the plan, the TSE
fork, LExSDKv2 and the ME3Tweaks ASIs. Findings marked "checked" were re-verified before
resolving them.

High:

1. **LE3 has its own ME1 table and copy rules** (checked: `_me1_plot` in TSE's ME3 save).
   A value patched at an ME1 id +10000 might be overwritten from it, and the copy rules
   are config. Resolved: TSE dumps and applies `me1Record`; `plot info`; in-game check 5.
2. **LE2 saves carry the ME1 table too** (checked: `me1_plot`). Resolved: `me1Record`.
3. **The engine can't tell which variables a career wrote** (checked: `State` omits
   defaults, `Trace` keeps only steps). Resolved: write recording in the engine and
   `--until`; patching a baseline save is the documented use, and `apply` prints
   conflicts.
4. **Kismet hook assumptions** (`PMCheckState` has no `Param`; `PMExecuteConsequence`
   missing; StoryManager variables bypass PM nodes; native ops may not pass
   `ProcessEvent`). Resolved: four classes, both hooks, results read after the call,
   StoryManager reads listed as a gap, stock Kismet Logger checked first.
5. **LE1 saves can't round-trip byte for byte** (recompressed). Resolved: separate LE1
   test.

Medium:

6. **TSE's save code is inside a Yew component.** Resolved: stated in the design.
7. **Hook cost and threading.** Resolved: cached pointers, game-thread tick, buffered log.
8. **"Last Kismet node" misattributes writes.** Resolved: the running LE1/LE2 plot
   function first, `CheckState` events, and no claimed cause for LE3 conversation writes.
   Swapping `UFunction::Func` on native setters is left for later.
9. **Fixed hook offsets and console binding.** Resolved: byte check before hooking, and a
   command file.
10. **Setter side effects.** Resolved: achievements off; set, save, reload.
11. **Load-time writes.** Resolved: `load` events.

Low:

12. **Reverse mapping exists** (checked: `Catalog.canonical`). Resolved: used.
13. **Apply semantics.** Resolved: in the format section.
14. **Who reads the JSON.** Resolved: corrected.
15. **Output folder.** Resolved: `%LOCALAPPDATA%`.
16. **Bool layout unverified at runtime.** Resolved: in-game check 3.

Simpler alternatives taken: diff on the tick; stock Kismet Logger first; existing
`Catalog.canonical`.

## Status

- 2026-11-14: plan written, reviewed, findings applied.
- 2026-11-14: built; not yet run in the game.
    - This repo: `plotstate.ts`, `meplot plot show|diff|log`, `storylet plotstate` (with
      `--until`, and `--only`, added after a sample patch overwrote real paragon points
      with the model's invented ones), engine write recording. Seeded `simulate` output is
      unchanged.
    - TSE fork, branch `plot-cli`: save code moved into a library module, `tse-plot` as a
      new workspace member, 18 tests. A seeded LE2 career patch applied to a sample save
      and dumped again: all 159 values landed, and `meplot plot diff` named the 42 that
      changed.
    - `C:\dev\me-plot-harness`: the ASI for all three games, 38 unit tests.
- Changes from the design:
    - The exes are encrypted on disk, so the hook check can't compare bytes from the file.
      It checks each site's length and unwind codes from the exe's unencrypted function
      table, and the code bytes in memory against published patterns.
    - Only LE1 has transition script functions; their id is known only inside a Kismet
      node, otherwise the log gives the function name.
    - `plot set`/`plot load` refuse ids past the end of a table: it's unknown whether the
      game's setters grow it, and writing past the end would corrupt memory.
    - Every real LE2/LE3 save had an empty ME1 record, so `--me1-record` waits on
      checklist item 7 (`docs/modding.md`). No LE1 saves were available.
- Next: the in-game checklist in `docs/modding.md`, run by the user.
- 2026-11-17: first LE3 run. The hooks installed (item 2). Kismet transition writes were
  attributed to the previous event, because the game does a node's plot work before its
  `Activated` event; fixed in the ASI (`37c971d`) and reinstalled. Items 3 to 7 still to
  run; results in `docs/modding.md` ("Checklist results").
- 2026-11-17: items 3, 4 and 5 pass in LE3, and the galaxy map passes item 6. Left: item 1
  (the stock Kismet Logger; PlotHarness already logs the same nodes), item 6 for a story
  scene, and item 7 (needs an LE2 save imported into LE3). `meplot plot log` now starts a
  new section at each launch, since the ASI appends every launch to one log.
- 2026-11-17: item 6 passes on Priority: Thessia, played through: the log has 102 of the
  mission's 103 net changes, and the Kismet checks agree with the writes. Two attribution
  bugs were fixed in the ASI (`4c8bd0f`): reads blamed for StoryManager writes, and the
  write lost at a level change. Both fixes still need a game run to confirm. Left: item 1
  (suggest dropping it: PlotHarness logs the same nodes) and item 7.
- 2026-11-17: both ASI fixes confirmed in game (a Citadel trip and back). Left: item 1
  (suggest dropping it) and item 7.
- 2026-11-17: item 7 passes: LE3 copies an LE2 save's ME1 table into its ME1 range when a
  new game imports it, so `--me1-record` works. Every item but 1 now passes in LE3. Item 1
  (the stock Kismet Logger) is skipped, pending the user's decision to drop it.
- 2026-11-17: item 1 dropped with the user: PlotHarness logs the same Kismet nodes.
  **Done**: the checklist passes for LE3. LE1 and LE2 haven't been run in game.
- 2026-11-17: the save editor fork's `plot-cli` branch fast-forwarded into its `main` (not
  pushed).
- 2026-11-17: the user pushed `me-plot-harness` to GitHub (`joeedh/me-plot-harness`). It
  references LExSDKv2 only as a submodule, so no SDK code is in it; the repository has no
  licence file yet.
