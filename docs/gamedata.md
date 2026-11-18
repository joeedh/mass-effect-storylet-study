# Game data exports

`build/gamedata/<game>/` holds what a game install's own files say about the plot: the
conditionals the game runs, and which copy of each package it loads. It is written by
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
- **An export takes seconds:** about 11 for LE2, 3 for LE1 and LE3.

Nothing in this repo needs an export. `meplot gamecode` says when one is missing, and the
tests that read real exports skip without them.

## Format

Every file is a JSON object with `"schemaVersion": 1`. The loader rejects any other
version. Paths are relative to the game's `BioGame` folder, with forward slashes.

### manifest.json

```json
{
    "schemaVersion"    : 1,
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
        "conditionalIds": 3748
    }
}
```

- `legendaryExplorer` is `git describe --dirty` of the Legendary Explorer checkout the
  tool was built against, plus Core's version. Decompiled text can change between
  versions.
- `vanilla.hashes` holds SHA-256 of `PlotManager.pcc` (LE1, LE2), `Conditionals.cnd` (LE3)
  and the Coalesced files, where present.

### packages.json

```json
{
    "schemaVersion": 1,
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
    "schemaVersion": 1,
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
  `{ "schemaVersion": 1, "game": "le2", "results": [{ "id", "bytes", "matchesGame", "gameFile", "error" }] }`.
- **`--write-cnd <file.cnd>`** (LE3 only) also writes the compiled entries as a `.cnd`
  file, for a DLC mod to ship. It refuses if any entry failed to compile.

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
