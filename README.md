# Mass Effect storylet study

Extract the narrative graph of the Mass Effect Legendary Edition trilogy from BioWare's
own plot data, and port it, one game at a time, to a storylet system that is evolved to
represent it.

```
 BioWare plot databases (LE1/LE2/LE3)          content/me{1,2,3}/*.yaml
 ── bools, ints, floats, conditionals,          ── storylets bound to plot variables
    transitions, journal quests                    (requires / effects / choices)
            │  meplot (extraction)                        │  storylet (engine)
            ▼                                             ▼
 Layer 0: extracted plot graph  ◀── validated against ── Layer 1: pnpm storylet graph
 (state skeleton, cross-game aliases)                     (emergent narrative graph, simulation)
```

- **Layer 0** (`src/meplot`): the _extracted_ graph. 58k plot elements from the three
  games' plot databases, with conditionals (what reads state), transitions (what writes
  state) and the save-carryover aliases between games.
- **Layer 1** (`src/storylet`): the _curated_ graph. Storylets whose preconditions and
  effects are expressed over the extracted variables, so every narrative beat is grounded
  in, and validated against, the real game state.

## Quick start

```sh
pnpm install                      # Node 24 or later; the TypeScript runs directly, no build step
pnpm meplot fetch                 # download the pinned plot databases into build/plotdb (not vendored)
pnpm meplot build                 # build/catalog.json, build/plotgraph.json, build/outlines/<game>/<region>.md
pnpm storylet validate            # content vs. plot DB + 300 simulated playthroughs
pnpm storylet simulate --seed 4   # one random playthrough
pnpm storylet graph --format dot -o build/storylets.dot
pnpm storylet coverage            # which quest plots are bound by storylets
pnpm storylet kinds               # lifted / observed / authored / simulation-only, and what compiles
pnpm storylet outcomes --start me1 --runs 500   # ending / EMS / cross-game fate distributions
pnpm storylet atlas               # build/atlas.html: interactive map of the derived graph
pnpm test                         # also: pnpm typecheck, pnpm lint, pnpm format
```

Inspecting the plot data while porting:

```sh
pnpm meplot find me1 'Virmire.*Kaidan' --type State
pnpm meplot outline 'me1:CH2_Virmire.The_Choice'          # porting worksheet: states, conditions, writers
pnpm meplot show me1.bool.3828                            # + its aliases in later games
pnpm meplot bind me1.virmire.rescued_kaidan=me1:CH2_Virmire.The_Choice.Rescued_Kaidan \
                 me1.world.time_for_virmire_open=me1:Global_Plots.World_Progress.Time_For_Virmire_Open
```

Testing in the game (setup in `docs/modding.md`):

```sh
pnpm storylet plotstate --game le3 --seed 3 --until me3.citadel.coup -o patch.json   # career -> save patch
pnpm meplot plot diff before.json after.json --bound   # what a scene changed, between two save dumps
pnpm meplot plot log plot-log.jsonl --writes           # a PlotHarness log, by name
pnpm meplot gamecode me3.cond.1043                     # the game's own code (needs an export)
pnpm meplot uses me1.bool.3021                         # every place each game checks or sets it
pnpm meplot effects me1.trans.2302                     # what a transition does, from the game
pnpm meplot lifted                                     # lifted conditions and bound transitions vs. the game
pnpm meplot suggest --only                             # transitions that make a node's effects
pnpm meplot bind me3.citadel.wrex_confrontation=me3.trans.2125   # a node's transitions: and effects
pnpm storylet compile changes/virmire-early.yaml       # a change set's mod sources, in build/mod
pnpm storylet compile changes/wrex-confrontation-marked.yaml   # one that changes a transition (LE3)
pnpm storylet experiment changes/virmire-early.yaml --start me1   # a change set vs. the content, run by run
pnpm storylet validate --overlays                      # the content with each change set on top
```

## Status

| Game | Storylets                                                                                                                                                   | Notes |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| ME1  | 149: critical path, squad, romance, cross-game decisions, Bring Down the Sky, side quests on the Citadel, Feros and Noveria, squad quests, uncharted worlds | v1    |
| ME2  | 87: ME1 import + Genesis, recruitment, loyalty, crit path, N7 assignments, the rule-driven suicide mission, LotSB, Arrival                                  | v2    |
| ME3  | 75: ME2 import, genophage arc, Cerberus coup, Rannoch, Thessia, Horizon, Cronos, Earth + EMS endings, side ops, Leviathan, Omega, Citadel                   | v3    |

Across the trilogy: 312 storylets bound to 971 plot variables, 163 conditionals lifted
verbatim from the plot databases (mission gating, galaxy-map gates, crew survival,
cross-game fates, the Tuchanka bomb timer, the Illusive Man persuasion formula), 469
storylets, choices and outcomes bound to the game transitions that make their effects, and
52 documented `story.*` variables for state the plot tables don't hold or that hasn't been
located yet.

## Docs

- [docs/schema-evolution.md](docs/schema-evolution.md): what each game forced the schema
  to add (v1 ME1, v2 ME2, v3 ME3), and how porting ME3 corrected ME1/ME2 bindings.
- [docs/porting-guide.md](docs/porting-guide.md): the find → bind → write → check loop.
- [docs/data-sources.md](docs/data-sources.md): provenance, licensing, cross-game table
  structure, and what the plot data doesn't contain.
- [docs/modding.md](docs/modding.md): how Legendary Edition mods work in each game, and
  what EA's terms allow.
- [docs/compiling.md](docs/compiling.md): what of the content can compile into each game,
  each game's conditional syntax, and change sets (overlays on the content) that compile
  into mods.
- [docs/gamedata.md](docs/gamedata.md): exports of the game's own conditionals,
  transitions and call sites, and the package list, made by the separate GPL tool
  me-gamedata-export, and their format.
- [docs/debugging.md](docs/debugging.md): problems diagnosed so far, each with its
  symptom, how it was found, the cause and the fix.
- [docs/plans/](docs/plans/): one file per plan, with its review and status.
  `2026-11-10-in-game-storylets.md` is the plan for running storylets in the game.

## Roadmap

- **Plot changes, predicted and played** (step 9 of the in-game plan). The loop is: change
  the content, predict the effect with `storylet experiment`, list the scenes it reaches,
  compile a mod, and play. Two experiments are done:
    - Rannoch's peace became possible without the Geth Fighter Squadrons mission. On a
      real save the game wrote the predicted peace score and offered peace.
    - A new Legion scene before Rannoch: its choice runs a transition of our own, from the
      mod's transition map, and adds to that score. In game the conversation played and
      the score moved from 0 to 1.
- **Compiling the graph into the game** (step 10,
  `docs/plans/2026-11-24-graph-compile.md`): compile the whole storylet graph back into
  the game. A game layer generated from the exports holds every plot check and write; the
  storylets map onto it.
- **Path summaries** (`docs/plans/2026-11-25-path-summaries.md`): sample the paths that
  lead to a storylet and have an LLM summarise each one, from the conversations' text,
  speakers and choices. The export gains what that needs first; the summariser (Anthropic
  or OpenRouter) follows the bundle. The order of work across this repository, the editor
  and the exporter is in `docs/plans/2026-11-10-in-game-storylets.md`.
- **Breadth.** Quest/mission plots bound: ME1 84/84, ME2 47/47, ME3 39/39
  (`pnpm storylet coverage`). ME1's count includes many small side quests and leaves out 6
  cut plots (Pinnacle Station, which the Legendary Edition doesn't include, and three
  unused journals). ME2's counts its 19 N7 assignments and leaves out 6 cut plots and one
  that isn't a quest. ME3's counts the Leviathan, Omega and Citadel DLC missions (14 of
  the 39, all bound), and leaves out 7 cut plots the game never plays. Next are ME2's DLC
  N7s (Firewalker, Overlord), ME3's N7 missions and romances, and the Citadel DLC's
  hangouts. They are mostly content work on the existing schema.
- **Close the `story.*` gaps.** Shiala, Fist, Shepard's sex in ME1. Look for later-game
  conditionals that read them, as was done for Legion and Mordin.
- **Who calls what.** The game data exports now record which conversation line or Kismet
  node checks each conditional and fires each transition (`meplot uses`), and what every
  transition sets (`meplot effects`). Next: use them for dialogue-level edges below each
  storylet, and in place of the plot graph's naming-based transition-target inference.
- **Tighter rules.** Hold-the-line casualty tables and the final ending thresholds are
  approximations; each is marked in `notes`. Rannoch's peace score is now the game's own
  sum, confirmed in game, but persuasion there is still the model's stand-in.
