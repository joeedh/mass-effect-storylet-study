# Step 6a.7–8: change sets that change transitions

Steps 7 and 8 of `2026-11-18-effects-and-gating.md`. Step 5 compiles changed conditionals
into a mod. This plan does the same for transitions: a change set names a game transition
and the writes it should make, and the compiler turns that into files a mod ships. The
first test is LE3's `Set_Wrex_Has_Confronted_True` (2125).

## What is already known

- **A DLC mod's own transition map can add ids, but not override them** (step 2 of the
  parent plan, proved in LE3). The base game's definition of an id wins.
- **LE3's base transitions are all in one small package:** `SFXGameInfoSP_SF.pcc` (17.7
  KB). It holds 4159 of the game's 6347 ids; the rest are in official DLC startup
  packages. No other copy of it exists in the game or its DLC.
    - Its exports are `PlotManagerAuto`'s maps (`DataCodexMap`, `QuestMap`,
      `ConsequenceMap`, `OutcomeMap`, `StateTransitionMap`) and two `ObjectReferencer`s.
    - It also has 81 imports of `PlotManagerAuto.VO_*` WwiseEvents, flagged
      `RequireImportsAlreadyLoaded`. They resolve from `SFXGameInfoSP_SF_LOC_INT.pcc`,
      which the mod doesn't ship.
- **Mod Manager's merge mods can't change it.** A merge mod may target only the files
  `EntryImporter.FilesSafeToImportFrom` lists, plus `EntryMenu.pcc`. That list is
  Legendary Explorer's set of always-loaded packages; for LE3 it is `Core`, `Engine`,
  `GameFramework`, `IPDrv`, `GFxUI`, `WwiseAudio`, `SFXOnlineFoundation`, `SFXGame` and
  `Startup`.
- **A DLC copy under the same name should load instead** (the review's evidence; untested
  for this package):
    - Coalesced `[Engine.GameInfo]` gives `defaultgametype=SFXGameContent.SFXGameInfoSP`,
      and maps the map prefix `Bio` to it.
    - `SFXGameInfoSP_SF` is the cooker's seekfree package for that game type, so it loads
      with a `Bio*` map, after DLC is mounted. The entry menu uses `SFXGameInfoEntryMenu`.
    - It isn't in `Engine.StartupPackages`. Nothing in `EntryMenu`, `Startup`, `SFXGame`
      or `BioP_Char` imports it.
    - Official DLC already override 362 base-game packages by file name, including
      non-level ones such as `SFXWeapon_SniperRifle_Indra.pcc`.
    - Unexplained: `BioEngine`'s `[BioResetLoaders] Reset=PlotManager, PlotManagerAuto`.
- **The user doesn't need to coexist with other mods** (2026-11-19). Shipping a whole copy
  of a vanilla package is acceptable.
- **The user's choice of delivery, by purpose** (2026-11-19):
    - changing what a vanilla transition does, for every caller: replace it in place;
    - transitions for new scenes, later: new ids in the mod's own map, which works now.
- **2125:** one element, `me3.bool.19769 = true` (`Wrex_Has_Confronted`). Its callers are
  a Kismet node in `BioD_CitHub_DockWrex.pcc` and a conversation reply in its `_LOC_INT`.
  The content binds it to `me3.citadel.wrex_confrontation`, with the verdict same.
- **What LE3's elements look like** (6347 ids): bool 6258; int `=` 277; int `+=` 143; int
  from the argument 174 (172 as `=`, 2 as `+=`); substate 333; no float, no consequence.
  No game has a bool or substate that takes the argument.
- **LE3 has no transition that writes one target twice. LE1 has 77 that do.**
- **PlotHarness logs changes, not writes:** a write of the value a variable already holds
  doesn't appear. Its `get` and `set` console commands read and write single values.

## Decisions

- **The in-game test comes first** (review 1). The tool's `override-transitions` is built
  and run on a hand-written JSON for 2125, and tested in game, before any compiler work.
  If the route fails, the compiler's output changes, so nothing is built on it until it
  works.
- **Change set form.** A change set gains `transitions:`, keyed by transition ref. One
  change set can hold conditions and transitions together, all for one game.

    ```yaml
    # changes/wrex-confrontation-marked.yaml
    transitions:
        me3.trans.2125:
            effects: ["me3.bool.22008 = true"] # appended; 19769's write is kept
    ```

- **Effects say what changes, not the whole transition.**
    - Each effect writes one raw plot ref of the change set's game. Content var names wait
      until a change needs them; condition change sets also take raw refs.
    - If the game's transition has an element whose own target is the effect's target, the
      effect replaces it in place. The effect sets the element's operator, value,
      `useParam` and `increment`: `x = 5` on an argument element stops it taking the
      argument. A substate keeps its parent, siblings and `parentOr`; only its value
      changes.
    - Otherwise the effect becomes a new element, appended after the game's in the order
      written. A new write to a bool is a `bool` element, even if the bool is a substate
      elsewhere.
    - The game applies elements in order. An effect on a target that one of the game's
      substate elements implies (its parent or a sibling) is refused, because whether it
      lands before or after the implied write is easy to get wrong. It can be allowed when
      a change needs it.
    - Elements no effect touches are kept exactly as the game has them (review 4): the
      tool copies the original element objects, with their instance versions, and builds
      only the elements effects add or replace.
    - A target the game's transition writes more than once is refused as ambiguous. LE3
      has none.
    - An effect equal to the game's own element is an error, so a change set can't claim a
      change it doesn't make. A transition named without effects is an error too.
    - Removing a game element (`remove:`) waits until a change needs it (review 12).
- **What an effect can be:**
    - `x = true|false` for a bool, `x = n` for an int or float;
    - `x += n` and `x -= n` for an int or float (the game stores `-= n` as `+= -n`);
    - `x = argument` and `x += argument` for an int: the element takes the caller's
      argument (`useParam`). Bools can't take it, because no game does and the engine's
      behaviour is unknown (review 8). `argument` is accepted only in change sets.
    - Anything else is a compile error naming the effect: an expression, a story var or
      content var, a ref of another game, a type mismatch (`bool += 1`), or two effects on
      one target.
- **The check, before and after compiling.**
    - As for conditions, a transition is refused unless `force: true` if a content node
      bound to it has the verdict different. Compiling over a mismatch between the content
      and the game would change the game by accident.
    - After compiling, every node bound to the transition is checked again, against the
      new definition. The verdicts are printed, so the author sees when the content no
      longer matches the change. This is information, not an error. `gameWrites` takes the
      definition as a parameter for this (review 13).
- **The compile output lists every caller** of each changed transition (`meplot uses`):
  how many, their kind (Kismet or conversation) and package. A change's reach is visible
  before it ships.
- **Which transitions can be changed.**
    - In LE3, only ids defined in `SFXGameInfoSP_SF.pcc`. An id defined only in an
      official DLC's startup package is refused with the reason: startup packages load
      when the DLC is mounted, so overriding one needs its own test.
    - LE1 and LE2 change sets are refused by `storylet compile` until parent step 9 has a
      route and the tool can write their `function` and `localInt` elements.
- **The tool gains `override-transitions`.**
    - It is
      `GameDataExport override-transitions le3 <game dir> <in.json> <out dir> --vanilla-sha256 <hash>`.
    - It copies `CookedPCConsole/SFXGameInfoSP_SF.pcc` from the game's base folder, never
      from a DLC. The copy must match the hash the export recorded, so a modded file is
      never copied (review 3). The export's manifest gains that hash, and the compile
      writes it into the README's command. `--allow-modded` isn't needed, because the base
      file is checked by hash.
    - It replaces the named events in the copy's `PlotManagerAuto.StateTransitionMap` and
      refuses ids the map doesn't hold.
    - It reads the copy back:
        - each changed event holds its new elements, and its untouched elements equal the
          original's;
        - every other event equals the original;
        - every other export's data, and the import and name tables, are unchanged (review
          5). The file is re-serialized on save, so this is checked rather than assumed.
    - Input elements in `transitions.json`'s form are written as now. An element given as
      `{ "keep": i }` copies the original event's element `i` unchanged.
- **One transition-changing mod at a time** (review 6). Each such mod ships a whole copy
  of the package, so a second one would hide the first's changes. To combine changes, put
  them in one change set. The README says so.
- **New ids (`new:`) wait for new scenes** (review 12). No content can bind a new id yet,
  and `write-transitions` already takes hand-written JSON for one.
- **Compiled files are BioWare data with our changes.** `transitions-input.json` holds
  whole changed definitions, and the copied package holds the whole map. Both go under
  `build/`, never committed. The tool refuses an output folder inside a git work tree
  unless it is under a `build/` folder (review 11), and nothing is written to the
  untracked `mod/`.

## Steps

1. **The tool's `override-transitions`,** with the `keep` form, the hash check and the
   read-back. The exporter records the package's hash. `docs/gamedata.md` documents both.
2. **In game, on a hand-written 2125** (LE3): elements
   `[{ "keep": 0 }, bool 22008 = true]`.
    - Back up saves and record the game folder, as in the parent's step 2. Check that
      `DLC_MOD_StoryletProof` is still uninstalled.
    - Build a starter-kit DLC mod holding only the copied `SFXGameInfoSP_SF.pcc`, with
      mount priority above 4000 and no plot-manager add-in. Install it with Mod Manager,
      which rebuilds the TOCs; a file copied in by hand isn't in the TOC. Start the game
      after installing.
    - Load a save. With the harness, `get` 19769, 22008 and 17700, and `set` any that are
      true to false, so their writes show as changes.
    - Run `BioTransition 2125 0`, then `BioTransition 81 0`.
    - **Pass:** the log shows 19769 and 22008 set by 2125, and 17700 by 81. 22008 can only
      come from the copy, so the copy is loaded and an unchanged transition still runs.
    - Don't save: 81 run from the console leaves `Currently_Open` true.
    - **Fail:** 22008 isn't set. Then try the copy as a basegame file replacement through
      Mod Manager, and check the game still starts. If that fails too, stop and decide
      with the user. The remaining route is a new id plus edits to every caller.
    - Uninstall, check the game folder against the record, and restore saves by hash.
3. **Change set loading:** `transitions:` in `loadChangeSet`, and the effect forms above.
   Tests: each form, each error, and conditions mixed with transitions.
4. **Compiling a transition** (`src/storylet/compile/transitions.ts`): the game's elements
   as `keep` entries, with effects replacing or appended. The `force` check, the verdicts
   after compiling, and the caller list. Tests on the invented LE3 fixture:
    - a substate keeps its family;
    - an argument element is copied;
    - an effect on an argument element clears `useParam`;
    - an effect on an implied target is refused;
    - an ambiguous target is refused;
    - an id outside the base map is refused;
    - a no-op effect is refused.
5. **Mod sources:** `writeModSources` writes `transitions-input.json`, and a README with
   the tool command (hash included), the callers, the one-mod rule and the install steps.
   `storylet compile` prints the callers and verdicts.
6. **The Wrex change set:** `changes/wrex-confrontation-marked.yaml`. Compile it and check
   that `transitions-input.json` matches step 2's hand-written input. Rebuild the copy
   from it and compare it with step 2's: the packages must be identical. No second game
   run is needed if they are.
    - Optional, if the user wants the scene: combine it with `wrex-without-sabotage` and
      play the confrontation through on a save where Wrex lived. The Kismet caller is
      logged.
7. **Record:**
    - `docs/compiling.md`: the transition rules;
    - `docs/modding.md`: the LE3 route and its result;
    - `docs/debugging.md`: anything non-obvious;
    - the README;
    - the Status of this plan and the parent.

## Risks

- **The game may load the base package despite the DLC copy,** or reset the plot manager's
  maps from somewhere else (`[BioResetLoaders]`). Step 2 tests this first. The fallback is
  a basegame replacement.
- **A changed copy goes stale when the game updates.** LE3 is unlikely to update. The hash
  check refuses a changed base file, and the mod is rebuilt from the change set in
  seconds.
- **Re-serializing the package could change something the game cares about** that the
  read-back doesn't compare. The VO imports resolve from the LOC package, which stays the
  game's own. If the game misbehaves with the copy loaded (missing VO lines, a crash on
  map load), that's the first suspect.
- **The console cheat may run transitions by another path than Kismet and conversations
  do.** It looks the id up in the same plot manager, and step 2 of the parent plan saw it
  run the base definition. The optional scene run covers the real callers.

## Review

A fresh-context agent reviewed the first draft against the code, the game exports, Mod
Manager's merge-mod source and Legendary Explorer. Its findings, and how each was
resolved:

1. **The deciding experiment came last again** (high). Resolved: the tool and the in-game
   test are steps 1 and 2, on a hand-written input.
2. **The harness logs changes, so the test could fail falsely** (high). On a save where
   Wrex's confrontation is done, 19769 is already true and its write wouldn't show.
   Resolved: `get` the three variables first and `set` any true ones to false. The save
   isn't kept.
3. **A stale or modded install could be copied** (medium). The install check hashes only
   `PlotManager.pcc`, `.cnd` and `Coalesced.bin`. Resolved: the copy comes from the base
   folder and must match a hash recorded at export.
4. **Rebuilding elements from JSON loses their instance versions,** and LE1 and LE2
   element types can't be written (medium). Resolved: untouched elements are copied as
   objects (`keep`). LE1 and LE2 are refused until step 9.
5. **The package's contents were described wrongly** (medium). It holds the plot maps, two
   `ObjectReferencer`s and VO imports, not game-info defaults, and it is re-serialized on
   save. Resolved: the read-back compares every export, the imports and the names. The LOC
   package isn't shipped.
6. **Two transition-changing mods hide each other's changes** (medium). Resolved: one at a
   time; changes are combined in one change set.
7. **"Replace by target" was underspecified** (medium). Resolved, as above:
    - an ambiguous target is refused;
    - an effect sets every flag;
    - appended elements go last, and implied targets are refused;
    - a new bool write is a `bool` element;
    - a no-op effect is an error.
8. **No game has a bool taking the argument** (low). Resolved: `argument` is for ints
   only.
9. **The argument-int count was off by two** (low). Corrected to 174.
10. **Missing causes of a false fail:** the TOC, and the step 2 mod still being installed
    (low). Resolved: install through Mod Manager and restart; check the old mod is gone.
11. **The untracked `mod/` folder isn't gitignored** (low). Resolved: the tool refuses
    output inside a work tree outside `build/`.
12. **Scope** (medium). Resolved:
    - `new:` waits for new scenes;
    - `remove:` and content-var targets wait for a change that needs them;
    - the Wrex change needs only an appended raw-ref write.
13. **The verdicts after compiling need the new definition** (low). Resolved: `gameWrites`
    takes the definition as a parameter.

## Status

- 2026-11-19: plan written and reviewed; findings applied. The user chose in-place
  replacement for changing vanilla transitions, and new ids for new scenes. Mod Manager's
  merge mods can't target `SFXGameInfoSP_SF.pcc`, so the in-place route is a DLC copy of
  that package, with a basegame replacement as the fallback. Work starts with the tool and
  the in-game test.
- 2026-11-19: **steps 1 and 2 done: the DLC copy works.**
    - The tool's `override-transitions` writes the copy, with `keep`, the hash check and
      the read-back. The export manifest records the package's hash; a re-export of LE3
      left `transitions.json` byte-identical.
    - The tool's refusals were checked: a wrong hash, an id only a DLC defines (7415), a
      `keep` past the event's end, and an output folder in the repo outside `build/`.
    - The test copy kept 2125's write and added bool 22014. The step 2 mod was reused
      (`DLC_MOD_StoryletProof` with the copy added), so its startup map, whose 81 writes
      22008, was still installed. The marker is 22014 rather than 22008 to keep the two
      apart; nothing in the game or the plot database uses 22014.
    - On the Normandy, with 19769, 22014, 17700 and 22008 all read false first:
      `BioTransition 2125 0` set 19769 and 22014 in the same tick; `BioTransition 81 0`
      set 17700 and not 22008.
    - Restored: the game folder matches the record apart from the TOCs Mod Manager
      rewrites, the proxy log and `GamerSettings.ini`; `Local_Profile` was restored from
      the backup, and all 38 saves match it.
- 2026-11-19: **steps 3 to 7 done.**
    - Change sets take `transitions:` (`src/storylet/compile/transitions.ts`), with the
      effect forms and refusals above. `storylet compile` prints each changed transition's
      callers and the bound content's verdicts against the changed definition.
      `writeModSources` writes `transitions-input.json` and the README's tool command,
      with the hash from the export manifest.
    - `gameWrites` and `checkBindings` take overriding definitions, so the bound content
      is checked against the change.
    - Two transitions were added to the LE3 fixture: one only a DLC defines, and one that
      writes a bool twice. `tests/transition-changes.test.ts` has 33 tests, including the
      replay below.
    - `changes/wrex-confrontation-marked.yaml` compiles to the input tested in game, and
      the package the tool builds from it is byte-identical to the tested one, so no
      second game run was needed. Its bound node checks as same for 19769 and "game also
      does" for 22014.
    - The scene run (the change with `wrex-without-sabotage`, played through) wasn't done.
      It was optional, and the user didn't ask for it.
