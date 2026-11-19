# Game data exports

`build/gamedata/<game>/` holds what a game install's own files say about the plot: the
conditionals the game runs, what each transition does, every place the game checks or
changes a plot id, and which copy of each package it loads. It is written by
**me-gamedata-export**, a separate tool on Legendary Explorer's LegendaryExplorerCore, and
read by `src/meplot/gamedata.ts`.

The tool is GPL-3.0, because LegendaryExplorerCore is. This repo never links, imports or
copies its code. It reads only the JSON, whose format this document defines. The exports
are derived from EA's game files, so they stay in `build/` and are never committed (see
`data-sources.md`).

## Making an export

The tool lives in its own repository (`C:\dev\me-gamedata-export` locally); its README
says how to build it. Then, for each game:

```sh
GameDataExport export le3 "<library>\Mass Effect Legendary Edition\Game\ME3" build/gamedata/le3
```

- **It refuses an install that looks modded:** non-official DLC folders, or a
  `PlotManager.pcc` that isn't the shipped file. Mod Manager's Plot Manager Sync rewrites
  that file in place, so an export taken with a mod installed would record the mod's
  conditionals as BioWare's. `--allow-modded` overrides this, and the manifest says so.
- **Only INT files are read.** The other languages carry the same plot data.
- **An export takes seconds:** about 13 for LE2, 10 for LE3 and 6 for LE1.

Nothing in this repo needs an export. `meplot gamecode` says when one is missing, and the
tests that read real exports skip without them.

## Format

Every file is a JSON object with `"schemaVersion": 2`. The loader rejects any other
version; version 1 exports lack `transitions.json` and `usages.json`, so re-export. Paths
are relative to the game's `BioGame` folder, with forward slashes.

### manifest.json

```json
{
    "schemaVersion"    : 2,
    "game"             : "le3",
    "language"         : "INT",
    "tool"             : "me-gamedata-export 0.1.0",
    "legendaryExplorer": "9e3cdfbee-dirty (Core 6.5.0.0)",
    "exportedAt"       : "2026-11-18T22:10:04.0000000+00:00",
    "vanilla": {
        "ok"           : true,
        "problems"     : [],
        "allowModded"  : false,
        "skippedModDlc": [],
        "hashes"       : { "Conditionals.cnd": "…" }
    },
    "counts": {
        "files"         : 4472,
        "filesUsed"     : 3725,
        "conditionals"  : 3749,
        "conditionalIds": 3748,
        "transitions"   : 6347,
        "transitionIds" : 6347,
        "usages"        : 115557,
        "scanErrors"    : 0
    },
    "scanErrors"       : []
}
```

- `legendaryExplorer` is `git describe --dirty` of the Legendary Explorer checkout the
  tool was built against, plus Core's version. Decompiled text can change between
  versions.
- `vanilla.hashes` holds SHA-256 of `PlotManager.pcc` (LE1, LE2), `Conditionals.cnd`
  (LE3), the package holding the base transition map (LE1 `BIOC_Materials.pcc`, LE2
  `Startup_INT.pcc`, LE3 `SFXGameInfoSP_SF.pcc`) and the Coalesced files, where present.
  `override-transitions` checks that package against this hash.
- `scanErrors` lists packages the usage scan couldn't read. It is empty for all three
  games.

### packages.json

```json
{
    "schemaVersion": 2,
    "files": [
        { "path": "CookedPCConsole/BioP_Example.pcc", "size": 1000, "used": false },
        {
            "path"         : "DLC/DLC_EXAMPLE/CookedPCConsole/BioP_Example.pcc",
            "size"         : 1200,
            "dlc"          : "DLC_EXAMPLE",
            "mountPriority": 3000,
            "used"         : true
        }
    ]
}
```

- **Coverage:** every `.pcc` and `.cnd` file in the base game and each official DLC,
  except other languages.
- **`used`:** when several files share a name, the game loads the copy from the DLC with
  the highest mount priority. That copy is `used: true`; the others are listed with
  `used: false`. In LE2, for example, the game loads a DLC copy of `BioP_Nor.pcc` whose
  Kismet the base copy lacks.
- **`dlc` and `mountPriority`** are absent for base-game files.

### conditionals.json

```json
{
    "schemaVersion": 2,
    "conditionals": [
        {
            "id"   : 9001,
            "file" : "CookedPCConsole/Conditionals.cnd",
            "text" : "(plot.bools[1] == Bool true)",
            "bytes": "0a0b0c",
            "wins" : false
        },
        {
            "id"   : 9001,
            "file" : "DLC/DLC_EXAMPLE/CookedPCConsole/ConditionalsDLC_EXAMPLE.cnd",
            "text" : "(plot.bools[2] == Bool false)",
            "bytes": "0d0e",
            "wins" : true
        }
    ]
}
```

- **One record per definition.** Exactly one definition of each id has `wins: true`: the
  one the game uses.
    - **LE3:** `Conditionals.cnd` plus one `Conditionals<DLC>.cnd` per DLC, read in mount
      order; a later definition of an id replaces an earlier one. Several DLCs ship a
      `ConditionalsDLC_Shared.cnd`, of which only the used copy counts. Today only 2078 is
      defined twice, by `DLC_UPD_Patch01`.
    - **LE1 and LE2:** the `F<id>` functions of every `BioAutoConditionals` class, in
      `PlotManager*.pcc` and the DLC `Startup*.pcc` packages. `class` names the class (in
      LE2, DLC classes are `PlotManagerDLC_<name>.BioAutoConditionals`). No id is defined
      twice in the shipped games, and the tool fails rather than guess if one is.
- **`text` is the decompiled code,** in the game's dialect.
    - **LE3:** a `.cnd` expression, like `(plot.bools[13021] == Bool false)`. ME1 and ME2
      variables appear at their LE3 ids (+10000).
    - **LE1 and LE2:** the whole UnrealScript function. Its body is
      `return gv.GetBool(313) == FALSE && …;`.
- **`bytes`** are the compiled form, in lowercase hex: the `.cnd` entry for LE3, and the
  function's script bytecode for LE1 and LE2. LE1 and LE2 bytecode refers to names and
  objects by index into its own package, so it only compares within that package.
- **`error`,** when present, says why `text` is missing.

### transitions.json

Every state event (transition) in every `BioStateEventMap` the export reads, one record
per line:

```json
{
    "schemaVersion": 2,
    "transitions": [
        {
            "id"      : 9100,
            "file"    : "CookedPCConsole/SFXGameInfoSP_SF.pcc",
            "used"    : true,
            "node"    : "SFXGameInfoSP_SF.PlotManagerAuto.StateTransitionMap",
            "elements": [
                { "type": "bool", "id": 2, "value": true, "useParam": false },
                {
                    "type"     : "int",
                    "id"       : 3,
                    "value"    : 1,
                    "useParam" : false,
                    "increment": true
                },
                { "type": "consequence", "id": 9101 }
            ],
            "wins"    : true
        }
    ]
}
```

- **Where the maps are:**
    - **LE3:** `SFXGameInfoSP_SF.pcc` (`PlotManagerAuto.StateTransitionMap`), and a
      `PlotManagerAutoDLC_<name>.StateTransitionMap` in each DLC's `Startup_*_INT.pcc`.
    - **LE2:** `Startup_INT.pcc`, and the DLC `Startup*` packages.
    - **LE1:** `BIOC_Materials.pcc` holds both `StateTransitionMap` and `ConsequenceMap`;
      `PlotManagerAutoDLC_UNC.pcc` holds Bring Down the Sky's. The two LE1 maps share no
      ids.
- **`elements`,** in order. `useParam` means the value comes from the transition's
  argument.
    - `bool`, `int`, `float`: set `id` to `value`; `increment` adds instead.
    - `substate`: set bool `id`, with `parent` (-1 for none), `parentOr`, and `siblings`,
      the bools the game clears.
    - `consequence`: run transition `id`.
    - `function`, `localBool`, `localInt`, `localFloat`: call script, or set a value on a
      tagged object. Their fields are exported but nothing here reads them yet.
- **`wins`:** the used definition earliest in mount order, base game first. That is the
  opposite of conditionals. In LE3 a DLC map's definition of a base transition id never
  runs, while a new id in the same map does (proved in game, 2026-11-18;
  `plans/2026-11-18-effects-and-gating.md`). Only LE2 defines an id twice among the maps
  it loads: `PlotManagerAutoDLC_00_Shared` is in both `Startup_00_Shared_INT.pcc` and
  `DLCSharedPlot.pcc`, and its 26 transitions are identical in the two.

### usages.json

Every place the game touches a plot id, one record per line, sorted by kind and id:

```json
{
    "schemaVersion": 2,
    "usages": [
        {
            "kind"   : "conditional",
            "id"     : 9001,
            "how"    : "checked",
            "context": "kismet",
            "file"   : "DLC/DLC_EXAMPLE/CookedPCConsole/BioP_Example.pcc",
            "used"   : true,
            "node": "BioP_Example.TheWorld.PersistentLevel.Main_Sequence.BioSeqAct_PMCheckConditional_0"
        },
        {
            "kind"    : "transition",
            "id"      : 9100,
            "how"     : "executed",
            "context" : "conversation",
            "file"    : "DLC/DLC_EXAMPLE/CookedPCConsole/BioD_Example_LOC_INT.pcc",
            "used"    : true,
            "node"    : "BioD_Example_LOC_INT.example_d.example_dlg",
            "argument": 2,
            "line"    : "reply",
            "index"   : 1,
            "strRef"  : 1235
        }
    ]
}
```

- **`kind`** is `conditional`, `transition`, `bool`, `int` or `float`; `id` is the game's
  own id (LE3 sees ME1 bools at +10000).
- **`how`:**
    - `checked`: read to decide something.
    - `executed`: a transition run.
    - `set`: written by a transition (`context: transition`, `owner` is the transition).
    - `referenced`: a Kismet `BioSeqVar_StoryManager*` variable, or the variable a quest
      task list watches. Which way a Kismet variable is used needs its links followed, so
      it isn't decided here.
- **`context`,** and what the record adds:
    - `kismet`: the plot nodes `BioSeqAct_PMCheckConditional`, `PMCheckState`,
      `PMExecuteTransition`, `PMExecuteConsequence`, and the StoryManager variables. A
      Kismet check's argument arrives through a variable link, so it isn't recorded;
      PlotHarness logs it at run time.
    - `conversation`: a `BioConversation` entry or reply. `line` is `entry` or `reply`,
      `index` its position in that list, `strRef` its line's string id, and `argument` the
      node's parameter (-1, the default, means none). A node with `bFireConditional` false
      checks a plot bool, not a conditional.
    - `shop`: `SFXSceneShopNodePlotCheck`.
    - `worldInfo`: a level's `BioWorldInfo` conditional.
    - `quest`, `taskEval`, `codex`: the quest and codex maps; `owner` is the quest, task
      list or codex page.
    - `conditional`: a variable a conditional's body reads; `owner` is the conditional.
    - `transition`: an element of a state event; `owner` is the transition.
- **`node`:** the package name and the export's instanced path, as PlotHarness names
  Kismet nodes. PlotHarness gives the map name as the game loaded it (`Biop_Nor` for
  `BioP_Nor.pcc`), so match without case. Base and DLC copies of a package share node
  names; `used` says which copy the game loads, and the loader puts used copies first.
- **Shadowed copies** (`used: false`) are scanned too, because a DLC copy can differ from
  the base one: LE2's base `BioP_Nor.pcc` lacks Kismet that the copy the game loads has.
- **Not covered:** Coalesced files, arbitrary UnrealScript, and 2DA tables. The 2DA tables
  gate the galaxy map and shops through their `PlotID`, `c_transition`, `VisibleFunction`,
  `UsableFunction` and `c_shopcondition` columns.
- **Checked against the game:** every Kismet node the PlotHarness logs from steps 2, 3 and
  5 recorded (43 in LE1, 408 in LE2, 1,239 in LE3) is in `usages.json`.
- **Size:** about 12 MB for LE1, 30 MB for LE2 and 33 MB for LE3, so the loader reads
  `transitions.json` and `usages.json` only when asked.

## Compiling

`GameDataExport compile <game> <game dir> <in.json> <out.json>` compiles conditionals the
way they would reach the game, and compares them with the game's own definitions. This is
how this repo's compiler output gets checked: it emits text, and only the tool can turn
text into game bytes.

- **Input** is an array of `{ "id": 738, "text": "…" }`.
    - **LE3:** the text is a `.cnd` expression.
    - **LE1 and LE2:** the text is a whole function, compiled into an in-memory copy of
      the package that holds the game's definition, as Mod Manager's Plot Manager Sync
      does.
- **Output:**
  `{ "schemaVersion": 2, "game": "le2", "results": [{ "id", "bytes", "matchesGame", "gameFile", "error" }] }`.
- **`--write-cnd <file.cnd>`** (LE3 only) also writes the compiled entries as a `.cnd`
  file, for a DLC mod to ship. It refuses if any entry failed to compile.

### Writing transitions

Two commands write state events (transitions) for a mod to ship. Both take a JSON array of
`{ "id", "elements" }`, with elements in `transitions.json`'s form.

- **`write-transitions <game> <game dir> <in.json> <mod package.pcc>`** adds events to a
  DLC mod's own `PlotManagerAuto<DLC>.StateTransitionMap`. This is for new ids: in LE3,
  the base game's definition of an id beats a DLC map's (`docs/modding.md`).
- **`override-transitions <game> <game dir> <in.json> <out dir> --vanilla-sha256 <hash>`**
  changes base-game transitions in place, for every caller.
    - It copies the package holding the game's base map into `<out dir>` and replaces the
      named events in its `PlotManagerAuto.StateTransitionMap`. The packages are LE3
      `SFXGameInfoSP_SF.pcc`, which a DLC mod ships under the same name, LE2
      `Startup_INT.pcc` and LE1 `BIOC_Materials.pcc`. How the LE2 and LE1 copies reach the
      game is being tested (`plans/2026-11-19-le2-le1-transitions.md`).
    - The copy comes from the base folder, never a DLC, and must match `--vanilla-sha256`
      (the export manifest's hash), so a file a mod replaced is never copied.
    - An element `{ "keep": i }` copies element `i` of the game's event unchanged,
      instance version included. Other elements are written new.
    - It refuses an id that isn't in the base map. Ids that only an official DLC defines
      are in that DLC's startup package, which this route doesn't reach.
    - Before changing anything, it parses the map and writes it back unchanged, and the
      bytes must equal the game's. A serializer that is wrong the same way in both
      directions would otherwise pass the read-back.
    - It reads the copy back. Changed events must hold what was asked, every other event
      must equal the game's, and the name table, imports and every other export's data
      must be unchanged. If anything differs, the copy is deleted.
    - One exception: a `ShaderCache` export holds absolute file offsets, which Legendary
      Explorer rewrites on save when the export moves. LE2's `Startup_INT.pcc` has one
      after the map. It may differ only by int32s that moved by the export's own move.
    - It refuses an output folder inside a git work tree unless it is under a `build/`
      folder, because the copy is BioWare data.

### How faithful the decompiled text is

Recompiling each export's decompiled text, with Legendary Explorer `9e3cdfbee`, on
2026-11-18:

- **LE1:** all 1,137 conditionals give the game's exact bytes.
- **LE2:** all 1,699 do.
- **LE3:** 3,707 of 3,748 do. The other 41 are all in DLC `.cnd` files:
    - **35 lose an operand:** an int comparison decompiles as `(plot.ints[10796] <= ())`.
    - **6 don't compile:** the decompiler writes `== false` where its compiler wants
      `== Bool false`.
- **All 52 conditionals the content lifts** (`ref: meN.cond.*`) are among the exact
  matches.

## Commands

- `meplot gamecode me3.cond.1043`: every definition of a conditional in the game, which
  one is used, and the plot database's code beside it.
- `meplot lifted`: each lifted condition against the game's code (`docs/compiling.md`).
- `meplot uses me1.bool.3021 [--all]`: every place each game that holds the variable
  checks or changes it. An ME1 bool is looked up in LE1 and, at its +10000 id, in LE3.
  `--all` lists shadowed copies too.
- `meplot effects me1.trans.2302`: what a transition does, with the plot database's names.
