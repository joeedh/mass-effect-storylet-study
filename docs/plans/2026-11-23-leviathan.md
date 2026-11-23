# Step 8b: the Leviathan DLC

## Goal

Step 8 of `2026-11-10-in-game-storylets.md` ports the quests that have no storylets yet.
Step 8a (`2026-11-22-me3-breadth.md`) bound every live base-game ME3 quest and left the
three story DLC to their own plans. This plan ports Leviathan, the smallest of them: four
quest plots, all live.

- Port Leviathan's four quest plots (`DLC_EXP_Pack001.Lev001`-`Lev004`) as storylets,
  gated by the game's own conditionals.
- Replace the `me3.side.leviathan` stand-in in `side_ops.yaml`.
- `storylet coverage` should read ME3 at 29 of 39.

## What is already known

Survey and review, 2026-11-23 (`meplot outline`, `meplot uses` and scratch scripts over
`build/gamedata/le3/`).

- **The quest plots:**
    - `Lev001`: Dr. Bryson's lab on the Citadel. A hub, visited three times: before
      Lev002, between Lev002 and Lev003, and between Lev003 and Lev004.
    - `Lev002`: Mahavid, the asteroid lab where Garneau is hunted.
    - `Lev003`: the dig site where Ann Bryson is found.
    - `Lev004`: Despoina, where Shepard meets Leviathan.
- **The order ints** are in `DLC_Shared.Game_Progress.Mission_Completion_Order`: Lev001
  10771, Lev002 10772, Lev003 10773, Lev004 10774.
- **Lev002-004 count as missions; the lab doesn't.**
    - Every Leviathan `BioP_*` runs the shared `REF_PlaceOnceInPersistent_ME3` sequence
      with its `Completion Order` int, as `BioP_Kro002` does. Its `Mark_Mission_Count`
      stamps the order with `Mission_Count + 1` on every load; it doesn't write
      `Mission_Count`.
    - Lev001 is flagged `Is Hub`, as `CitHub`, `Nor` and `ProEar` are, and `BioD_Lev001`'s
      `Rapid_Transit` sets `order.Lev001` back to 0 on exit. `docs/modding.md` records the
      same in game for the Citadel: a hub's order is stamped and cleared, and
      `Mission_Count` doesn't move.
    - So the `me3.mission` trait fits Lev002-004 and not the lab. The Normandy's Leviathan
      ambients agree: `Time_for_Cortez_Lev002_amb` (3102) is
      `Mission_Count == order.Lev002`.
- **The gates, in the order the game opens them:**

    | Conditional                      | Code                                                                                                                       | Opens             |
    | -------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ----------------- |
    | `Time_for_StartDLC` (2923)       | `Message_StartDLC == 0 && DLC_EXP_Pack001_Downloaded && order.KroGar != 0`                                                 | Hackett's message |
    | `Can_Land_Lev001` (2927)         | `Message_StartDLC >= 2 && order.Lev004 == 0 && !Lev004_GM_Unlocked && (order.Cat003 == 0 \|\| Had_Cat003_Mission_Debrief)` | the lab           |
    | `Lev002_Landable` (2859)         | `Returned_To_GM_Console && order.Lev002 == 0`                                                                              | Mahavid           |
    | `Lev003_Landable` (2866)         | `Unlock_System_Narrow_Downs && Lev003_Scanned && order.Lev003 == 0`                                                        | the dig site      |
    | `Lev004_Landable` (2869)         | `Lev004_GM_Unlocked && Lev004_Scanned && order.Lev004 == 0`                                                                | Despoina          |
    | `Time_for_Lev004_debrief` (2971) | `order.Lev004 != 0 && !Had_Lev004_Debrief`                                                                                 | Hackett's debrief |
    - `Time_for_StartDLC` has no recorded call site: the message system reads it, so the
      lift can't be checked against a caller.

- **The lab's visits:** `BioP_Lev001`'s `Set_Phase` picks the visit from the order ints
  alone: visit 1 while `order.Lev002 == 0`, visit 2 while `order.Lev002 != 0` and
  `order.Lev003 == 0`, visit 3 while `order.Lev003 != 0` and `order.Lev004 == 0`.
  `Leave_Check` keeps Shepard in the lab until the visit's work is done, so each visit is
  one beat.
- **The setters:**
    - `Message_StartDLC` (10784) has no transition: the message system sets it (2 once
      read). Reading it at a terminal runs `Set_Email_Read_True` (5919), which sets
      `Email_Read` (23796) and is gated by `Message_StartDLC >= 2` (3154).
    - Visit 1 ends with `Returned_To_GM_Console` (23078), set by transition 5222 from the
      filter puzzle. Transition 5263 also sets it, but only on lines that need it set
      already.
    - Visit 2 ends with `Unlock_System_Narrow_Downs` (22988), set by transition 5118.
    - Visit 3 ends with `Lev004_GM_Unlocked` (23094), set by transition 5240 from the
      trace conversation's Kismet. This closes the lab: `Can_Land_Lev001` requires it
      false.
    - The scans `Lev003_Scanned` (5234) and `Lev004_Scanned` (5238) have no recorded
      caller: the galaxy map's scanning isn't in the export.
    - `Had_Cat003_Mission_Debrief` (18751) is set by transition 1104, gated by
      `Time_for_Cat003_debrief` (420: `order.Cat003 != 0 && !18751`). Only 420 and 2927
      read 18751. The content has no Citadel II debrief yet, so without one the lab closes
      for good after Citadel II.
- **Decisions and what the rest of the game reads:**
    - **The trace call** in visit 3 (`expak1_m1c_trace_call_m_dlg`): at entry 20 Shepard
      can take reply 20 (`Award_Paragon_Small`) or reply 27 (5241, `Int1_Taken`). Reply 41
      (5242, `Int2_Taken`, then `Award_Renegade_Medium`) comes only after reply 27. So
      there are three paths: neither, `Int1` alone, or both. "Int" may mean interrupt;
      there is no TLK export to confirm it. Hackett's debrief Kismet and James's Lev004
      talk on the Normandy check `Int2_Taken`.
    - **James's husk head** in visit 3: `Took_Husk_Head` (5556). A pawn starts the
      conversation. The Normandy cabin and the Citadel DLC's junk bin
      (`BioD_Cit004_220CIC`) check it.
    - **Despoina's dive** isn't a choice: delaying (5469) loops back to the plunge (5468),
      and only the same conversation reads either bool. Out of scope.
    - **Hackett's debrief** (`BioD_Nor_204bHackettExp1`) runs 5466 (`Had_Lev004_Debrief`),
      5833 (`BonusPower_Dominate`) and 5711 (the Leviathan codex entry), all gated
      by 2971.
    - **The ending:** the Catalyst conversation has Leviathan lines (two replies), gated
      by `Lev004_Complete` (3222: `order.Lev004 != 0`).
    - **War assets** live in a 2DA table the export doesn't cover. The stand-in's 175
      stays approximate.
- **Out of scope:** the squad's Normandy ambients (`Global.Henchmen`), the stores and
  weapons, the rapid transit, the lab's filter puzzle, each level's `LevelDesign` states,
  and the dive. None is read outside its own scene.

## Decisions

- **One file, `content/me3/leviathan.yaml`,** with area `me3.leviathan`. The DLC's vars,
  conditions and war asset go in it, not in `_world.yaml`.
- **The DLC is assumed installed.** `DLC_EXP_Pack001_Downloaded` (22876) is bound with
  `default: true`; the game sets it when it mounts the DLC. Its `doc` says so, and that
  `storylet plotstate` falls back to the default. The Omega and Citadel DLC plans are
  meant to do the same with their own flags. Nothing in the base game reads 22876 except
  the DLC's own conditions.
- **The lab's visits take no trait.** Each visit is gated by the lifted `Can_Land_Lev001`
  and its `Set_Phase` predicate, written as an unbound condition with a note. Storylets
  don't repeat, so no once-guard is needed. The lab counts in coverage through
  `evidence: ['me3:DLC_EXP_Pack001.Lev001']`.
- **Lev002-004 take the `me3.mission` trait.** Their order ints go in a second
  `me3.order.{code}` foreach with the `DLC_Shared` path, so the trait works unchanged.
  Each has `evidence` on its plot, since coverage counts only vars and evidence that lie
  under the plot.
- **Every storylet in the chain requires `!me3.cronos.done`,** player-triggered ones
  included. Nothing in Leviathan's own gates closes it before Earth; the point of no
  return does. The game's `Cluster_Pylos_Open` (3173) checks `order.Cat004 == 0` too.
- **The scans are folded into the visit before them:** `Lev003_Scanned` (5234) into visit
  2, `Lev004_Scanned` (5238) into visit 3, with a note. Their transitions have no recorded
  caller, and a scan is no decision. The lifted landable gates stay verbatim.
- **The email is one player storylet** that sets `Message_StartDLC = 2` and runs 5919. The
  model has no separate "sent" state; the note says so.
- **The Citadel II debrief** gets priority -1, so it follows the standoff instead of tying
  with it.

## Steps

1. **Triage, confirmed.** Check each gate's code with `meplot show`, the callers of each
   transition above, and that Lev002-004's order ints have Kismet references in loaded
   packages (`tests/porting.test.ts` already does). Look for a TLK reader to name the
   trace call's `Int` replies. Add a `docs/debugging.md` entry: a hub's completion order
   is stamped on entry and cleared on exit, so it isn't a mission. Record anything that
   changes this plan.
2. **The Citadel II debrief** in `main.yaml`: an auto storylet at priority -1, gated by
   the lifted `Time_for_Cat003_debrief` (420), running transition 1104.
3. **Leviathan's storylets**, in `leviathan.yaml`, each with `!me3.cronos.done`:
    - `me3.leviathan.message` (player): Hackett's message, gated by the lifted
      `Time_for_StartDLC` (2923).
    - `me3.leviathan.lab_1` (player): gated by `Can_Land_Lev001` and visit 1's phase;
      runs 5222.
    - `me3.leviathan.mahavid` (trait `Lev002`): gated by the lifted `Lev002_Landable`
      (2859).
    - `me3.leviathan.lab_2` (player): gated by `Can_Land_Lev001` and visit 2's phase; runs
      5118 and 5234.
    - `me3.leviathan.dig_site` (trait `Lev003`): gated by the lifted `Lev003_Landable`
      (2866).
    - `me3.leviathan.lab_3` (player): gated by `Can_Land_Lev001` and visit 3's phase; runs
      5240 and 5238. Choices: the trace call's three paths (none; 5241; 5241 and 5242).
    - `me3.leviathan.husk_head` (auto, right after `lab_3`, its own priority): James's
      offer, take it (5556) or leave it.
    - `me3.leviathan.despoina` (trait `Lev004`): gated by the lifted `Lev004_Landable`
      (2869). Sets `story.me3.asset.leviathan`.
    - `me3.leviathan.debrief` (auto): gated by the lifted `Time_for_Lev004_debrief`
      (2971); runs 5466, 5833 and 5711.
    - `me3.earth.catalyst`: a note that the lifted `Lev004_Complete` (3222) adds the
      Catalyst's Leviathan lines.
4. **Retire the stand-in:** remove `leviathan` from both foreach lists in `side_ops.yaml`
   (the var and the storylet), and declare `story.me3.asset.leviathan` in `leviathan.yaml`
   at the stand-in's 175.
5. **Checks** after each of steps 2-4:
    - `pnpm storylet validate` with 0 errors, and no new tie warnings;
    - `meplot lifted` for each lifted condition and bound transition;
    - seeded `simulate` runs, before and after; explain every difference;
    - `pnpm storylet outcomes --start me3`: the EMS shift from moving the asset to the end
      of a chain;
    - `pnpm storylet coverage`: ME3 at 29 of 39;
    - `pnpm test`.
6. **Records:** `README.md`'s counts, `docs/debugging.md` (step 1 and any surprise), this
   plan, and the parent plan's status.

## Risks

- **A longer chain fires less often.** The stand-in was one storylet after Kro001; the
  port is eight player or mission beats plus two auto ones. Random play may finish the
  chain less often before Cronos, lowering mean EMS. Check with `outcomes`; it is the more
  faithful model either way.
- **Seeded runs shift** wherever the new storylets become available (after KroGar). Every
  difference must be explained.
- **The Citadel II debrief** is a new auto storylet in the base game's critical path, so
  it shifts runs after Citadel II too.

## Review

By a fresh-context agent, 2026-11-23. It was given the plan and pointers to the content,
the coverage code, the `meplot` tools and the game data, and checked the plan's claims
against the Kismet and conversation exports. The gate codes, setters, callers and the base
game's reads of Leviathan state all checked out; `default: true` passes the loader and
validator.

1. **Lev001 is a hub, and the `me3.mission` trait doesn't fit it** (high).
   `Mark_Mission_Count` writes the order, not `Mission_Count`, and re-stamps on every
   load; `BioD_Lev001` zeroes `order.Lev001` on exit. Resolved: no trait on the lab, which
   counts through `evidence`; the survey is corrected, and step 1 adds a debugging entry.
2. **The lab's gates didn't match `Set_Phase`** (high), which picks the visit from the
   order ints alone, and `order.Lev001 == 0` reads a var the game zeroes. Resolved: each
   visit is gated by `Can_Land_Lev001` and its phase predicate.
3. **The husk head's window was a lab already closed** (medium): visit 3 sets
   `Lev004_GM_Unlocked`, which shuts the lab. Resolved: an auto storylet straight after
   `lab_3`.
4. **The trace call's two "leads" aren't alternatives** (medium): `Int2` is reachable only
   after `Int1`, and a path takes neither. Resolved: three choices, with names checked in
   step 1.
5. **The dive isn't a choice** (medium): the delay loops back to the plunge. Resolved:
   dropped, out of scope.
6. **Coverage would read 27, not 29** (medium): nothing planned lay under
   `DLC_EXP_Pack001.Lev002` or `.Lev003`. Resolved: `evidence` on each storylet.
7. **Cronos didn't close the player storylets** (medium). Resolved: `!me3.cronos.done` on
   every storylet in the chain.
8. **The Citadel II debrief would tie with the standoff** (low/medium). Resolved: priority
   -1.
9. **Loose survey statements** (low): 5263 only re-sets 23078; 5919 sets `Email_Read`, not
   the message int; 2923 has no call site; "the other DLC plans do the same" described
   plans not yet written. Resolved: all reworded.
10. **Step 4 contradicted the one-file decision** (low), and the stand-in sits in two
    foreach lists. Resolved: the asset is declared in `leviathan.yaml`, and both entries
    are removed.
11. **The scan storylets weren't worth their cost** (low). Resolved: folded into the
    visits before them.
12. **The `default: true` DLC flag** (low) puts Leviathan in every run and is what
    `plotstate` patches by default. Resolved: kept, and the `doc` says so.

## Status

- 2026-11-23: planned and reviewed; twelve findings, all resolved.
- 2026-11-23: **step 1 done.** The plan's gates, setters and callers hold. The game's
  strings name the trace call's replies: Shepard can let James cut the link, interrupt to
  stop him, then interrupt again to press Leviathan for a location. James's husk head is a
  yes-or-no prompt on the head, after three of his ambient lines; the conversation has no
  wheel. The hub entry is in `docs/debugging.md`.
- 2026-11-23: **step 2 done.** `me3.citadel.coup_debrief` is Bailey's wrap-up in the
  embassies (`cat003_wrapup_bailey_d_dlg`), not a Normandy debrief: the plan's "Citadel II
  debrief" was named after its plot node. It follows the standoff in all 20 seeded runs,
  which match the old ones up to it.
- 2026-11-23: **steps 3 and 4 done.** `content/me3/leviathan.yaml` holds nine storylets:
  the message, the lab's three visits, James's husk head, the three missions and Hackett's
  debrief. The stand-in is gone, and the Catalyst's notes mention the Leviathan lines.
    - **Change from the plan:** the husk head is a player storylet open during visit 3,
      not an auto one after it. Visit 3 ends with the trace call, which closes the lab, so
      the head can only be taken before it.
    - **Checks:** `meplot lifted` finds all seven lifted conditions and the twelve bound
      transitions the same as the game's. In 20 seeded runs, each run matches the step-2
      one up to Palaven (`KroGar`), where the message becomes available. The beats always
      come in order, the head always before the trace call, and none after Cronos. 17 of
      the 20 finish the chain; 3 stop after visit 1 or 2.
    - **Outcomes** (`--start me3`, 500 runs): Leviathan's asset is earned in 73.4% of
      runs, against 99.2% for the one-step stand-in. Every run stays in the 2800-3999 EMS
      band either way, and the ending shares move by under two points.
- 2026-11-23: **steps 5 and 6 done.** Checks after each step, as above; coverage reads ME3
  at 29 of 39, with the Omega (5) and Citadel (5) DLC missions left. Records: `README.md`,
  `docs/debugging.md` and the parent plan.
