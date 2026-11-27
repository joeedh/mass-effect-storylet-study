# Debugging guide

A running log of problems that were hard to diagnose in this project: what they looked
like and what actually caused them. Add to it whenever something takes more than a quick
look to figure out.

## Tools

| Question                                         | Command                                                                          |
| ------------------------------------------------ | -------------------------------------------------------------------------------- |
| What can fire from this state?                   | `pnpm storylet available --set me1.world.therum_done=true`                       |
| Play one career, forcing some choices            | `pnpm storylet simulate --seed 3 --choose me3.rannoch.reaper_base=peace --state` |
| Can a long chain be reached at all?              | write a fixed policy as in `tests/trilogy.test.ts` and trace it step by step     |
| What does a plot variable mean?                  | `pnpm meplot show me2.bool.1664` (also lists its aliases in later games)         |
| What does a later game read from an earlier one? | the `READ_RE` loop in `docs/porting-guide.md`                                    |
| Where do outcomes land over many careers?        | `pnpm storylet outcomes --start me1 --runs 500`                                  |

To evaluate any expression against a traced state:

```ts
import { parse } from "./src/storylet/expr.ts";
engine.eval(parse("me3.rannoch.peace_possible"), state);
```

## Validator messages

**"X is read by [...] but never written."** Something tests a variable no storylet sets.
This is either a real gap, or a variable read only inside a lifted conditional that the
model doesn't drive (for example the squadmate-fired variants of the Citadel II standoff).
In the second case, declare it with `default:` and a `doc` that says it isn't modeled.

**"never fired / never chosen in N simulated playthroughs."** Either the requires can
never hold, or the chain is long and simulation rarely completes it. Simulation is
coverage-guided, but chains such as Rannoch peace (about eight prerequisite decisions
across ME2 and ME3) were still missed until a real bug was fixed. Check with a fixed
policy before assuming it's just rare.

**"is an alias; bind me1.bool.N".** You bound an LE3 import-region element. Bind the
canonical ME1/ME2 variable instead.

**"requires reads [...], which X's own effects write" (error).** A choice is offered
before its storylet's effects apply, so the choice tests the old value, usually the
default, and is probably never offered. Test the input the effect is computed from, or set
the variable in an earlier storylet. When the variable is written only by the storylet's
traits (morality, reputation, EMS), this is reported as info: the choice sees the value
from before this mission, which is usually acceptable.

**"auto storylet was available, never fired, then became unavailable".** Another auto beat
at the same or higher priority fired first and closed its window. Give the pre-empted
storylet a higher priority. The info line "auto storylets tied at equal priority" lists
the ties behind such problems. Ties whose effects don't interact are harmless, but any tie
means file order is deciding.

## Cases

### Rannoch peace could never be chosen

- **Symptom:** `me3.rannoch.reaper_base/peace` was never chosen, even on a hand-written
  "golden" career.
- **Found by:** tracing the golden policy and printing `peace_possible`, `peace_chance`
  and `persuasive` at each step. At the end of the run every condition was true.
- **Cause:** choice `requires` are evaluated before the storylet's own `effects` are
  applied. The ME2-derived peace bonuses were effects of the same storylet, so they never
  counted towards its choices.
- **Fix:** apply the bonuses in an earlier storylet (`me3.rannoch.dreadnought`). **Rule:**
  state a choice depends on must be set before the storylet that offers the choice.
- **Follow-up:** the rule was broken again (next case), so `pnpm storylet validate` now
  enforces it. Changing the engine to evaluate choices after effects was considered and
  rejected. It would shift every persuasion check by one mission's accrual from the
  mission trait, which makes ME2's ratio-based check _harder_ for balanced Shepards. It
  would also invert the trap: a choice testing `me3.order.<code> == 0` would see its own
  mission already counted.
- **Superseded (step 9a):** the bonuses above were the model's own guess. The next entry
  replaces them with the game's sum, made in `me3.rannoch.reaper`, the storylet before the
  choice.

### Rannoch's peace score was the model's guess, not the game's

- **Symptom:** checking the game's peace test with its own argument
  (`me3.rannoch.peace_chance_at_least(5)`) held in none of 500 runs. The model gated peace
  on 3.
- **Found by:** `meplot uses me3.int.10212`. The score is written only by
  `Adjust_Peace_Chance` (`me3.trans.217`, `+= argument`), and that runs only in Rannoch's
  big choice (`gth002_bigchoice_m_dlg`), entries 13 to 17. The conversation export
  (`build/gamedata/le3/conversations.json`) gives each entry's check and argument.
- **Cause:** the model accrued points over the missions: ME2's rewritten heretics, a loyal
  Tali, Koris and the Geth Fighter Squadrons mission, one each. The game adds them up in
  the conversation, after entry 12 checks cond 157, from different sources:
    - heretics _destroyed_ in ME2, 2;
    - Koris's mission done (cond 483), 1;
    - Tali an admiral (cond 216), 2;
    - Koris saved, 1;
    - ME2's Tali and Legion kept at peace (`me2.bool.1585`), 1. The reply after each
      passing entry leads to the first passing entry after it, so the entries add up. Geth
      Fighter Squadrons isn't a source; it is a term of cond 157.
- **Fix:** `me3.rannoch.reaper` (the mission) makes the same sum in an outcome gated on
  cond 157. The choices moved to `me3.rannoch.reaper_base`, which follows it, and peace
  needs 5. Peace rose from about 6% to about 9% of ME2- and ME1-started runs. The model's
  persuasion still stands in for the game's `Charm_Level_4` and `Intimidate_Level_4`,
  whose threshold the game sets natively.
- **Confirmed in game** (2026-11-24): a real career that played Rannoch has 10212 = 6 in
  its save, the sum of its sources. In step 9a's modded run the game wrote 0 → 5 → 6 in
  one tick as the final conversation began.

### Priority: Rannoch ran without either optional mission

- **Symptom:** in 500 ME2-started runs, 111 played Priority: Rannoch with neither Geth
  Fighter Squadrons nor Admiral Koris's mission done.
- **Found by:** the review of step 9a's plan. LE3's galaxy map lands on Rannoch only under
  `Planet_Gth002_Landable` (`me3.cond.56`): either mission done, and Rannoch not.
- **Cause:** the model gated the mission on the Geth Dreadnought alone. The sampler then
  launched it early and skipped both side missions, which Rannoch closes.
- **Fix:** cond 56 is lifted into `me3.rannoch.reaper`'s `requires`. Because more runs now
  play Geth Fighter Squadrons first, peace is possible in theory in about 20% of runs
  rather than 15%. The golden career in `tests/trilogy.test.ts` holds Priority: Rannoch
  back, as it does other storylets that close optional content.

### Mordin could never be talked out of the cure

- **Symptom:** `me3.genophage.shroud/sabotage_persuade: never chosen` in every validation
  run.
- **Found by:** a script listing choices whose `requires` read what their own storylet
  writes, which is now the validator check above.
- **Cause:** the choice required `me3.genophage.eve_dead`, which only the same storylet's
  effects set. Same mistake as the Rannoch case.
- **Fix:** require the input instead (`!me2.mordin.saved_data`: Maelon's data destroyed in
  ME2).

### The romance scene depended on file names

- **Symptom:** none yet; found by instrumenting ties in simulation.
  `me1.normandy.romance_night` and `me1.ilos.unlock` are both auto with priority 0 after
  the Normandy's escape.
- **Cause:** ties among auto storylets go to the first in content order, which is sorted
  file order. `romance.yaml` sorts before `virmire_endgame.yaml`. Renamed, Ilos would open
  first, Vigil would set `enter_archives`, and the scene would silently never play.
- **Fix:** `priority: 10` on the scene (and on the ME2 loyalty conflicts, which tied with
  crit-path beats harmlessly). The validator now warns on pre-emption and lists ties.

### The golden career silently skipped two of its picks

- **Symptom:** none: `test_golden_career` passed while the career shot Kaidan at the
  Citadel and never did the krogan team mission. Caught by a new assertion that every
  GOLDEN pick is in `final.chosen`.
- **Cause:** (1) Genesis's rachni choice wasn't scripted, so the queen was released and
  the scripted `free_breeder` was unavailable. Priority: Tuchanka then closed the mission.
  (2) The policy took scripted picks as soon as they appeared, so in ME3 it rushed the
  priority missions and reached Citadel II without the reputation that `talk_down` needs.
- **Fix:** script the Genesis choice. In ME3 the policy plays optional content first. In
  ME2 it keeps taking scripted picks promptly, because doing optional missions first
  brings the crew abduction forward and closes Legion's reactivation. Any fallback now
  fails the test.

### A golden-path test made disastrous choices

- **Symptom:** the ME2 golden career lost Legion, Kasumi and Thane; the loyalty missions
  never ran.
- **Cause:** a test bug. `GOLDEN.get(st.id) == cid` is true for any storylet with no
  choices that is not in the dict (`None == None`), so the policy launched the suicide
  mission immediately.
- **Fix:** `st.id in GOLDEN and GOLDEN[st.id] == cid`.

### `foreach` produced "unknown variable 'True'"

- **Cause:** template substitution used Python's `str()` on YAML booleans (before the
  TypeScript port).
- **Fix:** the loader substitutes booleans as `true`/`false`.

### `seen(x)` reported "unknown variable x"

- **Cause:** the arguments of `seen()`/`chose()` were parsed as name nodes and checked as
  variables.
- **Fix:** `Node.names()` skips arguments of special forms (`seen`, `chose`, `total`).

### A YAML key `y:` loaded as `true` (TypeScript port)

- **Symptom:** in a test, var `y: me2.bool.2` was unknown ("unknown variable 'y'").
- **Found by:** the engine tests, after a whole-content comparison of PyYAML and `yaml`
  had passed. No content file happened to use `y` or `n`.
- **Cause:** the `yaml` package's YAML 1.1 schema reads `y`/`n` as booleans, `1e5` as a
  float and `09` as an int. PyYAML reads all three as strings, and the content was written
  against PyYAML.
- **Fix:** `YAML_OPTIONS` in `src/storylet/loader.ts` swaps in PyYAML's narrower scalar
  regexes. A test pins the cases.
- **Still booleans, as in PyYAML:** `yes`, `no`, `on` and `off`. A choice `id: yes` loads
  as the id `true`, and a `replies:` key `yes:` as `true` too, so they still match. Found
  in step 7b's compiler tests, where an error named "choice true". Quote such ids, or pick
  others.

### `pnpm lint` passed, but the type-aware rules had never run

- **Symptom:** an `any` member access and an `any` assignment were not reported.
- **Cause:** the lintrix npm package lints through a bundled WASM engine when no native
  binary is found. WASM has no TypeScript type server, so it skips every type-aware rule
  (`no-unsafe-*`, `strict-boolean-expressions`, `no-floating-promises`) and says nothing.
- **Fix:** `pnpm lint` passes `--engine native`, which fails with exit code 2 when no
  native `lintrix` is on PATH.

### The derived graph had ME2 → ME1 edges

- **Cause:** Genesis (ME2) writes ME1 variables so that ME3 sees a consistent history, and
  ME1 storylets read them. That data flow is real, but campaign gating makes those edges
  impossible.
- **Fix:** `graph.build` drops edges that run backwards in game order when the content is
  gated.

### The derived graph was unreadably dense

- **Cause:** "infrastructure" variables (mission counters, morality points, EMS) are
  written by dozens of storylets and connect everything to everything.
- **Fix:** `pnpm storylet graph --max-writers 10` drops edges through such variables. The
  atlas uses it.

### An optional DLC never ran (Arrival)

- **Cause:** the ME2 → ME3 bridge was `trigger: auto` with high priority, so it fired as
  soon as ME2 ended and pre-empted the post-game content.
- **Fix:** moving to the next game is a player decision, so the bridge is
  `trigger: player`.

### PlotHarness blamed a transition's writes on a conditional

- **Symptom:** in the first LE3 log, opening the galaxy map wrote `Currently_Open` with
  cause `conditional me3.cond.4147` (`TestSplit_Notify_Part1_Missing`). Conditionals only
  read.
- **Found by:** reading the raw `plot-log.jsonl`. The writes sat one line before
  `transition me3.trans.81`, which the catalog names `Galaxy_Map.Set_Currently_Open_True`.
  Closing the map did the same with transition 82.
- **Cause:** the game runs a Kismet transition node's plot work natively and only then
  sends the node's `Activated` event, which is what the ASI hooks. The ASI diffs the table
  as each event starts, so the writes were found there and given to the previous event.
- **Fix:** writes found as a transition or consequence node's event starts now belong to
  that node (`Attribution::CauseBefore` in the ASI, commit `37c971d`). The log lists these
  writes before the node's line.
- **Still misleading:** a native write in the same window gets the node too. The galaxy
  map's cursor coordinates (`Current_Galaxy_X`/`_Y`) are written by the map itself, but on
  opening they land in the same window as transition 81.

### PlotHarness blamed StoryManager writes on state checks

- **Symptom:** on Thessia, 17 writes had a `state` or `check-state` cause, and both only
  read. Each puzzle bool `ProtheanObject_<n>_Active` was blamed on a check of itself.
- **Found by:** the raw log. A check of the bool read false, the bool changed outside any
  event, and the next check read true.
- **Cause:** the writer isn't hooked: Kismet actions writing through StoryManager
  variables, or a conversation (`Utility.Dialog.Line`). The ASI gave such writes to the
  tick's last event, which was the check.
- **Fix:** read-only events are never a cause (ASI `4c8bd0f`). These writes now have a
  `null` cause, which is the truth: the log can't see who made them.

### `Mission_Count` changed, but the log had no write for it

- **Symptom:** Thessia moved `Mission_Count` from 26 to 27 in the save, but no write
  appeared. It was the only one of the mission's 103 net changes missing from the log.
- **Found by:** replaying the log's writes over the "before" dump and comparing with the
  "after" dump.
- **Cause:** the count changes in the tick the level changes back to the Normandy. When
  the world changed, the ASI retook its copy of the table without diffing first.
- **Fix:** the plot table outlives worlds, so the ASI now diffs it at a level change and
  logs what changed with cause `load` (`4c8bd0f`). A save load does the same, because its
  values are already in the table by then. The exception is leaving the main menu.

### An overridden conditional was true, but its scene didn't play

- **Symptom:** with Wrex's confrontation conditional (`me3.cond.1043`) overridden to true,
  the log showed it true at every Kismet site, but trying to leave the Citadel did
  nothing: no scene, and no return to the Normandy.
- **Found by:** reading the Kismet with scratchpad tools on LegendaryExplorerCore. When
  1043 is true, `Streaming_Setup` picks the streaming state `Phase3_Docks_Confront`, which
  loads the scene's level in the background. `Return_to_Normandy` then makes it visible
  and waits for the scene to report it's done. The level's own Kismet never ran (its first
  check, conditional 194, never appeared in the log).
- **Cause:** the run loaded a save made on the Citadel. Arriving from the Normandy
  instead, the scene played. Probably the save restores its own streaming state after
  `Streaming_Setup` runs; not proven. LE2 didn't behave this way: its 738 override set the
  Normandy's `stream_primeCR` from a save made on the Normandy, and the call played.
- **Fix:** test a hub scene by travelling there from a save made elsewhere. LE3's
  streaming states live on `BioTriggerStream` actors (`BioD_CitHub`'s
  `BioTriggerStream_24` for the docks), not on the world info.

### A deleted LE2 mod left a line in the game's config

- **Symptom:** after deleting the LE2 proof mod, the game-folder comparison showed every
  `BioGame\Config\*.ini` rewritten, and `BIOEngine.ini` 10 bytes larger.
- **Found by:** searching that file for the mod's name: it still had
  `SeekFreePCPaths=..\BIOGame\DLC\DLC_MOD_StoryletProof2\CookedPC`.
- **Cause:** the game rewrites its config files every time it quits, and merges each DLC's
  `BIOEngine.ini` into them. Mod Manager deletes the DLC folder but doesn't touch the
  generated config, so the mod's line stays.
- **Fix:** none needed; the path points at a folder that no longer exists. Expect the
  config files in any before/after comparison of an LE2 folder, and check the merged
  `BIOEngine.ini` for leftovers by name.

### PlotHarness blamed an LE1 conversation's writes on `Dialog.SelectLine`

- **Symptom:** in LE1's Virmire run, `Virmire_Open` (4104) was written with cause
  transition 3649 (`Utility.Dialog.SelectLine`), not 2302 (`Set_Virmire_Open_True`), the
  transition that sets it. 2302 never appeared in the log.
- **Found by:** reading the raw log around the write. Kismet ran 3649 (picking the
  conversation's line), then started the conversation in the same tick; the write
  followed.
- **Cause:** LE1 conversations run their plot transitions natively, without the script
  calls PlotHarness hooks. Their writes go to the innermost open writing event, the Kismet
  transition just before.
- **Fix:** none in the harness yet. Treat a write blamed on 3649, or any transition
  started just before a conversation, as possibly the conversation's. Check the
  conversation's transitions (plot scanner) to name the real one.

### An LE3 reply's transition wrote with no cause, at the next line

- **Symptom:** in step 9b's Legion run, the "prepare" reply's diagnostic bool (30023) was
  written at 133.35 s, but its transition's writes (30013, and the peace score 10212 0→1)
  came at 140.08 s, with no cause, in the same tick as the next line's diagnostic bool
  (30020).
- **Found by:** reading the plot log's times line by line against the conversation's
  diagnostic bools (`changes/legion-ceasefire.yaml`).
- **Cause:** the game runs a node's `nStateTransition` natively, when the node ends and
  the next begins. No script call runs it, so PlotHarness has nothing to name as the
  cause, and the writes share a tick with the next node's Kismet.
- **Fix:** none needed. Inside a conversation, read a write with no cause as the
  transition of the node that just ended. A diagnostic bool on the reply itself shows when
  the reply began, so a reply that played but whose transition didn't run still shows.

### Mod Manager installed a second LE1 autoloader

- **Symptom:** after the LE1 proof, `Binaries\Win64\ASI` held both
  `LE1AutoloadEnabler.asi` (already installed) and `LE1AutoloadEnabler-v13.asi`.
- **Found by:** the before/after comparison of the game folder.
- **Cause:** installing a DLC mod makes Mod Manager install its own build of the
  autoloader under its own file name; it doesn't recognise one installed under another
  name.
- **Fix:** keep one. Both loaded in the run without visible trouble, but two autoloaders
  may mount every DLC mod twice.

### The LE3 export had hundreds of conditionals defined twice

- **Symptom:** the first LE3 export had 3,992 conditional definitions for 3,748 ids,
  though step 3 had found only 2078 redefined.
- **Found by:** listing the files the duplicates came from: most were
  `ConditionalsDLC_Shared.cnd`, in several DLC folders.
- **Cause:** several DLCs ship a file of that name. The game loads one copy by name, the
  one with the highest mount priority, but the exporter read every copy.
- **Fix:** the exporter reads only the used copy of each `.cnd` file. Now 3,749
  definitions for 3,748 ids, with 2078 the only id defined twice.

### LE3 conditionals compiled from the content didn't match the game's bytes

- **Symptom:** every lifted condition, emitted from the content and compiled with
  `GameDataExport compile`, matched the game byte for byte in LE1 and LE2, but only 6 of
  22 did in LE3. `meplot lifted` said all 22 were the same as the game's.
- **Found by:** sorting each condition's terms and comparing them with the game's: all 16
  were the same terms in a different order. 1630 is `13028 || 13029 || 15543 || 19769` in
  the plot database and `15543 || 19769 || 13028 || 13029` in the game.
- **Cause:** for these LE3 conditionals, the plot databases list the terms in a different
  order from the compiled game code. The content lifts the databases' order.
- **Fix:** none needed. A change set emits an unchanged condition from the game's own
  code, so it comes out byte-identical. For a changed one, writing the terms in the game's
  order (`meplot gamecode`) makes the output comparable with the original.

### A literal in LE3 arithmetic came out as an int

- **Symptom:** `meplot lifted` reported 2711 as the same as the game's, but with "literal
  kinds differ (int/float)".
- **Cause:** the content writes `(1.0 + me3.float.10065)`. A literal took its kind only
  from the variable it is compared with, and here that is an int (`> me3.int.10644`), so
  `1.0` became `i1`. The game has `f1`.
- **Fix:** in arithmetic, a literal beside an expression that reads a float is a float
  (`readsFloat` in `src/storylet/compile/tree.ts`).

### `meplot lifted` couldn't read Omega's `Path_Redemption`

- **Symptom:** `meplot lifted` reported "le3's code for 3138 is outside the subset" for
  Omega's `Path_Redemption` (`<= -6`), and the same for 3424, and exited with an error.
- **Found by:** `meplot gamecode me3.cond.3138` showed `(plot.ints[10796] <= ())`. The
  bytes end in an int expression with op 1 over the literal 6.
- **Cause:** the game writes a negative constant as op 1 (negation) over a positive
  literal. Legendary Explorer's decompiler knows only addition among int expressions and
  prints any other as `()`. 35 LE3 conditionals have one, all in the Omega and Citadel
  DLC; `docs/gamedata.md` had listed them as a round-trip gap.
- **Fix:** me-gamedata-export (`71dab90`) writes each as the literal `i-N`, which the
  content's parser reads. It recompiles to a literal, not the game's negation, so these 35
  still don't round-trip byte for byte. Re-export after updating the tool.

### A mod's transition didn't run, though the mod was loaded (LE3)

- **Symptom:** a DLC mod redefined transition 81 (`Set_Currently_Open_True`) in its own
  `StateTransitionMap`, adding a write to an unused bool. Opening the galaxy map ran 81
  and made the vanilla write, but never the added one. The mod's `.cnd` override in the
  same mod worked, so the mod was mounted.
- **Found by:** giving the mod's map a new id, 90000, and running both from the console
  with `BioTransition <id> 0`. 90000 made its write; 81 again made only the vanilla one.
- **Cause:** when two state event maps define the same id, LE3 uses the base game's
  definition. Conditionals work the other way: the last-mounted `.cnd` wins.
- **Fix:** a vanilla transition can't be replaced from a DLC map. The exporter's `wins`
  for transitions now picks the earliest definition. A DLC mod can still change it, by
  shipping its own copy of `SFXGameInfoSP_SF.pcc`, the package that holds the base map
  (`modding.md`, `GameDataExport override-transitions`).

### A transition ran, but PlotHarness didn't log its write

- **Symptom:** a transition known to run (from the console, or logged as executed) shows
  no write for a variable it sets.
- **Cause:** PlotHarness logs changes to the plot table, not writes. Setting a variable to
  the value it already has leaves no line. A save past the scene has the transition's
  bools set already.
- **Fix:** before a test, read the variables with `plot get` and `plot set` any that
  already hold the transition's value to something else. Don't keep the save. Step 7's LE3
  test did this for 19769, 22014 and 17700 (the plan review caught it beforehand).

### `format:check` failed on files an earlier commit had checked

- **Symptom:** `pnpm format:check` flagged `src/meplot/gameuses.ts` and two fixtures, then
  later `tests/transition-changes.test.ts`, all committed after the check had passed. The
  wanted change was only alignment (`id: 10` to `id       : 10`).
- **Found by:** running the formatter on a long one-line object in a scratch file. One
  pass broke it onto several lines unaligned; a second pass aligned it. A run without
  `--cache` flagged the committed file, while the cached check passed.
- **Cause:** `@pathtx/prettier`'s `alignPropertyValues` isn't idempotent: it aligns an
  object's values only once the object is already multi-line. The scripts used `--cache`,
  which recorded the first pass's output as formatted, so the check skipped those files
  until the cache was cleared.
- **Fix:** `pnpm format` runs prettier twice, and neither script uses `--cache` (it saved
  nothing: about 2 s either way). The fork's non-idempotence is still there.

### A package copied over a base-game file has the wrong size in the TOC

- **Symptom:** none seen, but a risk. A package the tool rewrites is a few bytes larger or
  smaller than the game's (LE2 `Startup_INT.pcc` 37 smaller, LE1 `BIOC_Materials.pcc` 93
  larger), and the base `PCConsoleTOC.bin` still lists the old size.
- **Cause:** a hand copy skips Mod Manager's AutoTOC. Its entries are
  `u16 entrySize, u16 flags, i32 size, 20-byte SHA-1, name`, and the name is the path from
  the game folder (`BioGame\CookedPCConsole\Startup_INT.pcc`).
- **Fix:** ship base-game files through Mod Manager. For a test, set the entry's size,
  after checking the old one, and restore the backed-up TOC afterwards. In LE1, with a DLC
  copy of the same name installed, AutoTOC drops the base file's entry altogether.

### Deleting an LE2 mod left its lines in the generated config

- **Symptom:** after a DLC mod is deleted, `BioGame\Config\BIOEngine.ini` still lists its
  startup packages and `BIOGame.ini` its `ConditionalClasses`.
- **Cause:** LE2 merges each mounted DLC's config into the generated files and doesn't
  take it out again when the DLC goes.
- **Fix:** remove the lines naming the deleted mod. After step 9's LE2 run, that brought
  both files back to their recorded sizes. A `SeekFreePCPaths` line naming the mod stays
  (`modding.md`).
- **LE1:** after the gating run (2026-11-21), `BIOEngine.ini` was back to the size
  recorded before the 2026-11-19 runs, naming no mod; it had been 4,927 bytes larger when
  the run began. It was rewritten as the game launched with the gating mod installed; the
  baseline launch without a mod had left it alone. What rewrote it, the game or Mod
  Manager, isn't known.

### A new LE3 email showed its string ids instead of its text

- **Symptom:** step 7's email arrived on time, and its plot int went 0 → 1 → 2 as
  expected, but the mail list showed `$1612500001` and the email had no text.
- **How it was found:** the TLK was well formed (6 male entries, ours first and in order,
  1 female), and `tlk` read both strings from the installed file. Every BioWare LE3 TLK
  (base game and all DLC) tops out at 134217731 = 2^27 + 3, its male/female marker; real
  strings stop near 815,000.
- **Cause:** the game finds no string at or above 2^27. Our ids were 1612500000 and
  1612500001; Mod Manager's advice for the internal-name id ("above 10 million") stays
  below the limit. Confirmed by the rerun: the same strings at 61250000 and 61250001, in
  an otherwise identical mod, showed correctly.
- **Fix:** the `tlk` range is now 61250000-61250099, with the kit's internal-name id at
  61250100, and the loader rejects a range reaching 2^27.

### A new LE3 conversation skipped its first line and played only the reply

- **Symptom:** the 7b probe's conversation started and ended cleanly, but showed only
  Shepard's reply: no line from Tali and no wheel.
- **How it was found:**
    - The diagnostic bools showed 30003 (played), then 30001 (the reply's node) one tick
      later, then 30004 (the start's Out) 6 s later: the reply's length.
    - 30007, on the entry's node, was never written, though both nodes are wired the same
      way.
    - The entry's text (624427) and the paraphrase (624435) were taken from R2's first
      entry. Neither is in any INT TLK, base or DLC; R2's opening line has voice but no
      subtitle.
- **Cause:** an entry with neither text nor audio is skipped without firing its node.
  Confirmed by probe 2: the same build with the mod's own strings ran the entry (30007)
  and showed its subtitle.
- **Fix:** use strings that exist in a loaded TLK.

### An unvoiced line stayed up until skipped, with no wheel

- **Symptom:** in probe 2, Tali's line (3 s of `InterpData`) stayed on screen for 45 s,
  until the player pressed skip, and no wheel appeared. Shepard's reply then ended by
  itself after its 6 s.
- **How it was found:** the diagnostic bools timed each node: 30007 when the entry
  started, 30001 when the player skipped, 30004 6.05 s later. The conversation controller
  (`SFXGame.BioConversationController`) has the config
  `m_bAutoAdvanceSkippableLinesWithNoVO = FALSE` and `m_fShowRepliesOffset = 2.0`. Every
  entry in R2 has `bSkippable = True`; replies have no such flag set.
- **Cause:** a skippable line with no VO never ends by itself, and the wheel is timed
  against the line's VO. Skipping a line with one reply takes that reply, so no wheel was
  needed.
- **Fix:** at first, `add-conversation` wrote unvoiced entries with `bSkippable = False`
  (the spec's `skippable`), so they ended with their `InterpData` as replies do. Confirmed
  by probe 3: the unskippable line ended by itself after its 3 s, and the wheel showed
  both replies. But the player couldn't skip them.
- **Later fix (2026-11-26):** the level editor's skippable-lines probe found that an
  unvoiced entry with both `bSkippable` and `bNonTextLine` shows its text (from the VO
  elements track), ends by itself after its `InterpLength`, shows a following wheel while
  it is still up, and can be skipped. Without `bNonTextLine` it still waits, though its
  Interp's Completed fires on time. So `compile` now marks every entry skippable, and
  `build-conversations` sets `bNonTextLine` on the spoken ones. Silent entries stay
  skippable with `bNonTextLine` false, as vanilla's are. Not yet played: skipping a line
  that leads to a wheel, and skipping Shepard's replies.

### Shepard's line between two NPC lines never played

- **Symptom:** in step 7b's run, Tali's first line was followed straight by her second.
  Shepard's line between them, an auto-continue reply with its own string, never showed.
  The rest of the conversation played.
- **How it was found:**
    - The reply's node bool (30011) was never written, and Tali's second line started 8.51
      s after her first: her line's length, with nothing for Shepard's 2.5 s.
    - The same with `stage: copy`, and with the reply unskippable, so neither the staging
      nor skipping was the cause.
    - The reply matched R2's auto-continue replies field for field. But none of R2's 18
      auto-continue replies has a string in any TLK, and nor has any of LE3's 21,179
      distinct auto-continue reply strings. Of its 10,169 standard reply strings, 9,567
      have text.
    - R2's Shepard lines without a wheel, such as "How are your people doing?", are
      standard replies: the entry's only reply, category `DEFAULT`, with a paraphrase id
      no TLK holds.
- **Cause:** `REPLY_AUTOCONTINUE` is a silent pass-through. The game follows its link
  without playing the reply or firing its node. The 7b plan's review had read R2's opening
  as entry, Shepard line, entry; it is entry, pass-through, entry.
- **Fix:** the compiler makes Shepard's opening lines standard replies whose paraphrase is
  an id after the scene's strings that no TLK holds. Confirmed in both runs: 30011 was
  written 8.51 s after Tali's first line, her second followed 2.5 s later, and no wheel
  showed for it.

### A wheel with one passing reply never showed

- **Symptom:** in the level editor's play test of the graph features (run A, on Tali's
  save), a silent entry carried a wheel with two replies, one hidden by an unset bool. No
  wheel appeared: the visible reply's line played straight after Shepard's line.
- **How it was found:** the two candidate causes were that a wheel on a silent entry
  doesn't show, or that the game skips a wheel with one passing reply.
    - Vanilla LE3 puts wheels on silent entries routinely: over 20 LOC packages, 129
      silent entries carry two or more standard replies with a paraphrase, 72 of them with
      a checked reply. That made the first cause unlikely.
    - Run A2, the same entry with both replies passing, showed the wheel with both.
    - Run C, a spoken entry with one passing reply, also played the reply with no wheel;
      the reply's bool was written exactly the line's 9.1 s after it started.
- **Cause:** the game's rule: when one reply passes, it is taken without a wheel.
- **Fix:** none needed in the lowering. Authors should know that a choice whose `requires`
  hides every other one is taken without the player choosing; recorded in
  `schema-evolution.md`'s scene format section.

### PlotHarness couldn't set a mod bool in a fresh save

- **Symptom:** in the same play test, `plot set` had no effect on a mod-owned bool (in the
  30,000s) in a save where no mod bool had been set yet.
- **Cause:** the save's bool table ends at 25,120. The game grows it, in 32-bit words,
  when Kismet sets a higher bool; PlotHarness doesn't.
- **Fix:** play once so the mod sets one of its bools, save there, and use that save for
  later runs.

### `--allow-modded` doesn't see a mod DLC's `.cnd`

- **Symptom:** with the email mod installed,
  `GameDataExport compile le3 ... --allow-modded` reported "0 match the game" for
  conditional 9000. In step 9a, `export --allow-modded` listed only the vanilla definition
  of conditional 157, with the mod that overrides it installed.
- **Cause:** `Install` lists loaded files with `includeModDLC: false`, and the export
  reads only official DLC's `.cnd` files. A mod DLC's `Conditionals*.cnd` isn't among
  them. That is by design: the export describes the unmodded game.
- **Check instead:** compare the installed `.cnd` with the built one by hash, and look for
  it in the mod's `PCConsoleTOC.bin`.

### `GameDataExport dump` refused the modded install, then printed the usage

- **Symptom:** in scene format step 4, `GameDataExport dump le3 ...` refused the install
  for its mod DLCs, although `dump` only reads. With `--allow-modded` it printed the usage
  text instead.
- **Cause:** the exporter's `bin/Release` build was older than the commit that added
  `dump` (and made the inspection commands allow mods). The source was current; the binary
  wasn't.
- **Fix:** build the committed source somewhere else, so the exporter's own `bin` is left
  alone: `dotnet build src/GameDataExport -c Release -o <scratch dir>`. Run the usage text
  first to see which commands a binary has.

### The gate finder missed the docking bay's route to Zhu's Hope

- **Symptom:** `meplot gates me1.feros.zhus_hope` listed one start, the embassy's
  `re_sta20_UdinaSpeaks`. Step 8's review found the scene in the docking bay
  (`BIOA_STA30_02A_DSG`), and the game played it there.
- **Found by:** walking back from the docking bay's `BioSeqAct_StartConversation_1` by
  hand. It is reached from `SequenceReference_0`'s `Out`, and the referenced sequence's
  `SeqAct_FinishSequence` has no `OutputLabel` in `kismet.json`.
- **Cause:** two. A property left at its class default isn't in the package, so the finish
  op's label (`Out`) was missing and matched no output; every route out of a sequence by
  its default label was lost. And `tidy` dropped repeated and absorbed paths with their
  stops, so a second route with the same checks vanished from the report.
- **Fix:** read a missing `OutputLabel` as `Out` and `InputLabel` as `In`
  (`docs/gamedata.md`); a path that `tidy` drops gives its stops to the one that stays.
  The docking bay's level load is now a start, with 671 on every path. The conversation
  begins when Anderson's action station is interrupted, which no Kismet link shows, so the
  trigger isn't a start.
- **Knock-on:** with the new routes, more gates pass the 48-path cap. The `limit` path
  standing for the cut ones had no checks, so a check on every real path read as "some
  paths" (671 did). It now carries the checks the cut paths share.

### Gates depended on which node was asked about first

- **Symptom:** `meplot lifted --gates` gave `me1.ilos.unlock` no checks, while
  `meplot gates me1.ilos.unlock` gave two lifted and one not.
- **Cause:** a walk that comes back to one still in progress gets no paths from it, to cut
  the cycle. Those cut-short results were memoized, so a later walk reaching the same
  object from elsewhere got them. One finder serves every node in `--gates`, so the order
  mattered.
- **Fix:** a cut-short result is memoized only once the walk it closed on is done, and
  reused only inside that walk until then (`#walk` in `src/meplot/gates.ts`). Results no
  longer depend on order. Inside one walk a route through a cycle can still be missed:
  never reusing cut-short results finds one more unlifted conditional for
  `me1.ilos.unlock`, but takes 2 minutes instead of 20 seconds for `--gates`.

### A capped path hid a gate conditional

- **Symptom:** the node report left out `me3.cond.164` (Legion) on the choice whose own
  line checks it, though every one of the choice's paths carried it.
- **Cause:** the report skipped paths with a `limit` stop, taking them for incomplete. All
  of that node's paths had one.
- **Fix:** they count. Their upstream part was cut, but their checks are real, and a check
  they lack can only show as "some paths".

### The reach took nearly two minutes in LE2

- **Symptom:** `storylet compile` on an LE2 change set took 1m43s, in the suicide mission.
- **Cause:** the hop back followed every check on a node's paths, through setters with
  about a thousand callers each.
- **Fix:** hop only from checks on every path (one on some paths doesn't gate the node),
  and skip setters with more than 20 callers: they are general-purpose (LE1's 3649 records
  every dialogue choice, from 147 places). The report counts the skipped ones.

### A romance went unchosen after loyalty missions gained choices

- **Symptom:** after step 8e gave several ME2 loyalty missions choices,
  `storylet validate` warned
  `me2.normandy.romance/thane: never chosen in 300 simulated playthroughs`. Nothing about
  Thane or the romance had changed.
- **Found by:** `outcomes --start me2 --expr me2.romance.thane` gave 2% before and 0%
  after over 500 runs, while Thane's loyalty and Shepard's sex were unchanged. With
  `--uniform`, 5% of runs chose it; `validate --runs 1000` chose it.
- **Cause:** the coverage-guided policy weights every available storylet-and-choice pair
  by how rarely it has been taken, so adding choices anywhere changes the order in which
  storylets fire. The romance storylet fires once, with whichever loyal squadmates are
  available at that moment, so a romance whose loyalty mission tends to come late can drop
  below the sampler's reach. Which ordering change did it here wasn't traced.
- **Fix:** none needed in the content; it is the sampler, not the model. Before chasing a
  "never chosen" warning that appears after unrelated choices were added, check it with
  `--uniform` and with more runs.

### A Normandy conversation after the ending

- **Symptom:** after step 8g added Bring Down the Sky, seeded run 4 ended on "Normandy:
  Tali after Rannoch", one step after the Catalyst.
- **Found by:** running 400 seeded careers and listing every storylet that fired after
  `me3.earth.catalyst`: only that one, in 11 runs. The new ME1 storylets only changed the
  random draws.
- **Cause:** a run ends when nothing is available. `me3.rannoch.tali_after_rannoch` had no
  closing gate: the game's own (848) compares mission-progress ints the content doesn't
  model.
- **Fix:** `&& !me3.cronos.done`, as the other side content closes, and a test in
  `tests/trilogy.test.ts` that nothing fires after the Catalyst. Give every player
  storylet that can stay available a closing gate.

### Bring Down the Sky played while the Normandy was grounded

- **Symptom:** step 8h made `me1.citadel.escape` a player storylet, so that quests placed
  only while grounded could be played. Bring Down the Sky's finale then fired between the
  grounding and the escape in 7 of 149 runs, and its engineers in 2.
- **Found by:** listing every storylet between `me1.citadel.grounded` and
  `me1.citadel.escape` over 400 seeds, as step 8h's plan review predicted.
- **Cause:** the auto escape had always fired the moment the ship was grounded, so no
  closing gate was ever needed. The galaxy map is locked while grounded.
- **Fix:** `!me1.citadel.grounded` on the two storylets, `!me1.citadel.escape_over` on
  Conrad, and tests in `tests/trilogy.test.ts`: only Citadel storylets while grounded, and
  nothing from an earlier game once the next has begun. Turning an auto storylet into a
  player one opens a window; audit what becomes available in it.

### Two thirds of simulated runs never reached ME1's grounding

- **Symptom:** calibrating step 8j's reputation thresholds, a run of
  `engine.run(engine.initial(), rng, 2000, undefined, { until: 'me1.citadel.grounded' })`
  over 600 seeds reached the grounding in only 217.
- **Found by:** tallying each missed run's length, last storylet and whether it entered
  ME2. They all ended at ME3's catalyst, about a third of them without touching ME2.
- **Cause:** not a gating bug. `campaign.yaml`'s first storylet is a player choice of
  which game to start, so the sampler starts in ME2 or ME3 about two times in three.
- **Fix:** none needed. A per-game measurement should filter on the run reaching its
  `until` storylet and size the seed count for about a third of runs, or start from a
  state with `story.game` already set.

## Plot-database surprises

- Some labels are corrupted by an old find-and-replace (`EndBossUnion` → `Enle1ssUnion`).
  `pnpm meplot build` lists them in `build/anomalies.txt`.
- ME1 has two roster families: `Utility.Henchman.<Race>` and
  `Utility.Henchman.InParty.<Race>`. ME3 treats `InParty` as "recruited", so bind that
  one.
- `Wrex_is_dead` is not "Wreav leads". LE3's Wreav checks (`Check_Wreav`,
  `Time_for_KroGru_Wreav_*`, `Wreav_in_warroom`) test whether Wrex ended ME1 in the squad
  (`!Utility.Henchmen.ME1.Wrex_is_present`). An ME1 Wrex who was never recruited, a
  Genesis "Wrex died", and a fresh ME3 start all count as not dead but still give Wreav.
  The model derived leadership from `Wrex_is_dead` and had Wrex leading in all three. It
  now lifts `Wrex_is_present`.
- Transition targets are inferred from names and can be wrong; treat a "medium" confidence
  match as a hint, not as fact.
- Not every LE3 conditional is in the syntax our parser accepts. Found while scanning all
  6,964 conditionals to define the compilable subset (`docs/compiling.md`):
    - Four don't parse. `me3.cond.1686`, `1746` and `2631` (the store and treasure checks)
      group with `{ }` as well as `( )`. `me3.cond.1960` (`Check_Ruins_False`) chains
      `me3.int.10165 == me3.int.10179 == 0`, which means different things in C and in
      Python.
    - Five use `True`, `False` or `Argument` (for example `me3.cond.1485`,
      `Scorpion_Available`), which our parser reads as unknown variable names. LE3's
      compiler presumably ignores case.
    - None of them is lifted. Before lifting one, decide what the game actually does with
      it, and extend the parser rather than hand-editing the code.
- LE2 and LE3 saves carry a second plot table, the ME1 table they were imported with
  (`me1Record` in `tse-plot`'s dumps). In every real save checked it is empty; only one of
  the save editor's sample files has a filled one. Even so, LE3 reads it: values patched
  into an LE2 save's ME1 table reached LE3's ME1 range (+10000) in a new game
  (`modding.md`, checklist item 7, 2026-11-17).
    - LE2 doesn't hold ME1 variables at ME1's ids. Its `ME1_Plots_for_ME2` region has
      LE2's own ids (`me2.bool.1528` is Ashley's romance), so the catalog maps no ME1
      variable to LE2, and a career patch for LE2 skips them all unless `--me1-record` is
      given.
    - With an empty ME1 table, a new LE3 game starts with only two ME1 values set (Save
      the Council, chose Anderson), presumably derived from LE2's variables. A career
      further on had nine, so LE3 fills more in later.
- ME3's plot database keeps cut missions beside live ones, and their pieces can still run.
  Kal'Reegar's mission (`Geth_Quarian.GthN7b`) has no level, and its landable conditional
  (59) is compiled as `false`. Yet its `Quest_Accepted` transition (129) runs from a
  Normandy line, Tali's Gth002 talk checks its `Quest_Done`, and its combat transitions
  1435-1438 run from replies in Genesis 2's `dlc_dhme1proto_dlg` (reply 90), which reuses
  them. So a transition that runs doesn't make its plot live. Coverage calls a mission cut
  when its order int has no Kismet reference in a loaded package (`ME3_CUT` in
  `src/storylet/porting.ts`, and its test).
- A quest plot with a completion order isn't always a mission. LE3's hubs keep one too:
  Leviathan's lab (`DLC_Shared...Mission_Completion_Order.Lev001`), like the Citadel and
  the Normandy, is flagged `Is Hub` in its `BioP_*`'s shared
  `REF_PlaceOnceInPersistent_ME3` sequence. That sequence's `Mark_Mission_Count` stamps
  the order with `Mission_Count + 1` on every load and never writes `Mission_Count`, and
  `BioD_Lev001`'s `Rapid_Transit` sets the order back to 0 on exit. Found while planning
  step 8b: a first reading of `Mark_Mission_Count` took its `ScalarMathUnit` for an
  increment of `Mission_Count`, but the sum goes to a local. Before giving a plot the
  `me3.mission` trait, check its `Is Hub` flag.
- A mission needn't have a `BioP_` of its own, or end the way other missions do. The
  Citadel DLC's casino (`Cit002`) plays inside `BioP_CitHot`, which also streams the
  apartment. The place-once sequence stamps `CitHot`'s int, not `Cit002`'s. On leaving,
  `Leave_Mission_Logic` sets `order.Cit002` to `Mission_Count` with no +1, so it equals
  `order.Cit001`. `LeaveMission` only fires later, on leaving for the Archives. Found
  while planning step 8d. Check how each mission's order int is written before giving it
  the `me3.mission` trait.
- ME3 reads some ME2 state that LE2 never sets. Jacob's father's fate
  (`Leading_Man_Loyalty.Leader_dealt_with` and its substates marooned, arrested and
  killed, 359-362) is read by Jacob's ME3 mission, but their setters (411-413) have no
  caller in LE2. LE2 records only `Father_killed` (3728). Likewise `Zaeed_dead` (6261) is
  read by nine ME3 conditionals and its setter (5952) is never called. Found in step 8e's
  review. Before binding a variable because a later game reads it, check that something in
  the earlier game sets it (`meplot uses` on its setter).
- ME2's N7 landings looked ungated: the `Set_N7_<X>_Landing_Open_True` setters and the
  `Check_N7_<X>_Landing_Open_True` conditionals have no Kismet or conversation usage, and
  LE2's galaxy-map 2DAs list only the story planets. The gates are properties of the
  galaxy map's objects (`BioD_Nor_103aGalaxyMap.pcc`): cluster, system and planet
  visibility, the planet's landing condition, and the scan anomaly's visibility and probe
  transition. Found with the exporter's `objects` command in step 8f; see
  `docs/gamedata.md`. Watch the ids: bools 4272-4274 (star charts) share their numbers
  with the transitions that open Spdr2, Spdr3 and VIQ1's landings, and the first survey
  read the cluster gates as those transitions.
- LE1's quest maps switch journals on with conditionals as well as bools. The first ME1
  cut triage called `DLC_UNC.Minefield_Journal` unplayed: nothing under it is used, and
  its quest map has no bool record. Its record is conditional 1798, which reads two bools
  live Kismet sets. LE2's quest-map conditionals only complete journals, and counting them
  there wrongly un-cuts three plots, so the cut test counts them for LE1 only. Found in
  step 8g's review.
- LE1's galaxy-map gates are 2DA columns (`VisibleFunction`, `UsableFunction`,
  `UsablePlanetFunction` naming conditionals in `BIOG_2DA_GalaxyMap_X`, and per-DLC tables
  such as `BIOG_2DA_UNC_GalaxyMap_X`), unlike LE2's, which are object properties. 974 is
  `Utility.Functions.True` and 975 `False`. Print them with the exporter's `twoda`
  command.
- LE1's Citadel side quests lock off at the escape, not at the grounding. Their lockoff
  flags come from one transition (5829) in the Normandy airlock's Kismet, which needs
  `Timer_begins`, set only by Anderson's escape conversation. The lockoffs only update the
  journal. Two quests (RP104, RP107) are placed only while grounded. Found in step 8h's
  review.
- A real ME1 quest was missing from `storylet coverage`. `isTestArea` dropped any plot
  whose path contained `TEST`, and Kahoku's missing-marines quest is
  `Light_Content_Subplots.SP122_CerberusTheTest`. Every real test region carries the word
  in its first path segment (`TEST_Sanle1x`, `TEST_Sandbox`, `DLC_00_Test`, `DLC_Test*`),
  so the filter now tests only that segment, plus any segment starting with `DELETED`.
  Across the three games only SP122 changed. Found in step 8j's research.
- A substate under an AND parent (`parentOr: false`) doesn't clear its siblings.
  `meplot lifted` had expanded every substate as clearing its siblings, which would make
  an AND parent impossible to satisfy. Yet LE1's galaxy map opens Amaranthine on SP109's
  AND parent `Killed_Crimelords` (5881), whose two children are set one after the other.
  The native plot code isn't exported (LegendaryExplorer only serializes the flag), so
  this is inferred; `src/storylet/compile/effects.ts` now clears siblings only under
  `parentOr`. LE1 has 26 AND parents and LE2 33. RP101's three wiretap nodes are one, and
  are now all bound. Found in step 8j's review.
- ME1's `Colonist_Killed_Counter` (int.40) counts surviving colonists, not kills. WAR00's
  `Update_Count` starts at 16 and subtracts each colonist killed and not gassed. The
  content had bound it as `colonists_killed` and set 0 for sparing them, which is the
  game's value for everyone dead. ME2's `Colony_Survived` import read `== 0`, so the two
  mistakes cancelled and nothing looked wrong. Found in step 8i's research; the Kismet
  that reads it (`Was_colony_Saved?`, WAR20_03a) compares it with the side-quest
  thresholds int.75 and int.76. Don't trust a variable's name for its meaning; read what
  writes it.
- In the ME1 outlines, `⇒` entries such as `Asari_Companion.Plot_Complete` (4766) are
  consequence-map rewards (XP, credits, salvage), and the `←` list beside a state can name
  one with its numeric argument (`me1.trans.4840=6`). `meplot effects` shows which map an
  id is from; only the state-transition map's entries set plot state.
- Kismet writes in debug sequences look like play writes in the export. Found while
  planning step 8d: a first survey took `Hub_Load_ID`'s 1 and 5 for play values, but they
  sit in `SetupDebugLoad`. In play, the galaxy map writes 6. Other examples:
    - Omega's `OMG_Henchmen` score nudges fire only from `SeqEvent_Console`.
    - `AwardGAWAssetsForLevel` in Cit003 and `BioD_CitHot` sits in `Debug_Commands`.
      Before counting a write, trace its sequence back to an event that fires in play.
- LE3 copies a few values at import, between variables the catalog doesn't link
  (`plot info` lists the rules; type 1 is int, 2 is bool). Childhood, Reputation and the
  player's sex go from the ME1 range (`me3.int.10001`, `10002`, `me3.bool.14639`) and from
  ME2 (`me2.int.7`, `8`, `me2.bool.66`) to LE3's own `Utility.Player_Info` variables
  (`me3.int.10296`, `10297`, `me3.bool.17662`); ME2's class (`me2.int.230`) goes to
  `me3.int.10151`. A storylet that reads one of these in ME3 should bind LE3's copy.
- `sequence` is the editor's sort key among siblings, and the catalog used to truncate it
  to an integer. The truncation was inherited from the Python version, where `int(193.75)`
  silently gave 193. It was kept through the TypeScript port so outputs could be compared
  byte for byte, then fixed.
    - **What the values are.** About half are fractional (27,698), and the fractions are
      meaningful. Inserting an element halves the gap to 200: 100, 150, 175, 187.5,
      193.75, 196.875, … 199.9999. Truncation turns that whole tail into 199, so those
      siblings fall back to element-id order and lose the order the designers gave them.
    - **Scope.** 2,163 parents have siblings that truncate to the same integer, but the
      order actually changes under only 95 of them (10 in LE1, 25 in LE2, 60 in LE3; 810
      children move).
    - **Impact.** Found by building with truncated and with float sequences and diffing
      `build/`. Only outlines change (440 lines across 35 files). `catalog.json` and
      `plotgraph.json` are byte-identical, so transition-target inference, `bind` and the
      storylets are unaffected.
    - **Ties left after the fix.** Repeated halving runs out of precision, so late
      insertions land on exactly 200 and tie (184 parents, up to 153 siblings under one).
      Elements with no `sequence` count as 0 and tie too. Both fall back to element id,
      which is the best order available.
    - **Fix.** `sequenceOf` (`src/meplot/catalog.ts`) now keeps the number as-is instead
      of calling `Math.trunc(v)`. Every `sequence` in the pinned databases is a JSON
      number or missing, never a string. `tests/catalog.test.ts` checks one sibling pair
      that truncation swapped.
