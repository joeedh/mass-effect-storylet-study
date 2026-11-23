# Step 8d: the Citadel DLC

## Goal

Step 8 of `2026-11-10-in-game-storylets.md` ports the quests that have no storylets yet.
Steps 8b and 8c ported Leviathan and Omega. This plan ports the Citadel DLC
(`DLC_EXP_Pack003`): Shepard's shore leave on the Citadel, the plot against Shepard, and
the party afterwards.

- Port `Cit001`-`Cit004` and `CitHot` as storylets, gated by the game's own conditionals.
- Port the party, which holds the DLC's two war assets.
- `storylet coverage` should read ME3 at 39 of 39.

## What is already known

Survey, 2026-11-23 (`meplot outline`, `show`, `uses`, and scratch scripts over
`build/gamedata/le3/`). Game strings were read locally to understand scenes; nothing below
quotes them.

- **The quest plots** sit under `DLC_EXP_Pack003`. Their order ints are in
  `DLC_Shared.Game_Progress.Mission_Completion_Order`, beside Leviathan's: Cit001 10809,
  Cit002 10810, Cit003 10811, Cit004 10812, CitHot 10815.
    - `Cit001`: dinner at a restaurant, an ambush, and an escape across the Wards. Brooks,
      an Alliance analyst, joins the crew.
    - `Cit002`: infiltrating a casino to reach the plot's backer.
    - `Cit003`: the Citadel Archives, where Shepard meets the clone, and Brooks turns out
      to be working with it. Shepard's team is trapped.
    - `Cit004`: the clone has taken the Normandy; Shepard retakes it at the docks.
    - `CitHot`: not a mission. It is the persistent level that streams the apartment and
      the casino. Its plot holds the routing flags between missions (the briefings, the
      wrap-up, Hub_Load_ID) and the character moments of the later hub.
- **Levels and missions** (Kismet, `BioP_*` and `BioD_CitHot`):
    - `BioP_Cit001`, `BioP_Cit003` and `BioP_Cit004` run `REF_PlaceOnceInPersistent_ME3`
      with their own order int, `Is Hub` false, and end in the native
      `SFXSeqAct_LeaveMission`.
    - Cit002 has no `BioP_`. It plays in `BioP_CitHot`: `BioD_CitHot` runs the place-once
      sequence with `CitHot`'s int. The casino doesn't end in `LeaveMission`: its
      `Leave_Mission_Logic` sets `Cit002` to `Mission_Count` (550, with no +1), sets
      `Hub_Load_ID` to 3 (549) and teleports Shepard back to the apartment.
      `BioD_CitHot`'s one `LeaveMission` in play (1150, `Area_transition`) fires on
      leaving for Cit003, right after zeroing `CitHot`'s int (548). The apartment's exit
      and the strip's rapid transit also zero it.
    - `LeaveMission` nodes reached in play: Cit001 699, CitHot 1150, Cit003 946,
      Cit004 968. So `Mission_Count` probably rises four times, as for Omega, unconfirmed
      in game; the CitHot one is the weakest evidence. In game `order.Cit002` then equals
      `order.Cit001`; the trait gives it one more. Only the DLC's own `!= 0` checks read
      it.
    - `Hub_Load_ID` (10817) tells the apartment which phase to load. In play: the galaxy
      map's `DLC_Prompt` (`BioD_Nor_203CIC`) sets 6 for the apartment and 0 for the strip;
      `BioP_Cit001` sets 2 on leaving, `BioD_CitHot` 3, `BioP_Cit004` 4; the wrap-up
      (`SEQ_Mission4_Debrief`, 1288) and `BioD_CitHub_DLC` set 0. `BioP_CitApt`'s 1 and
      `BioP_CitSim`'s 5 are only in debug loads.
- **The chain can't be left.** The apartment's exit (`BioD_CitApt_000Global`,
  `Apartment_Exit`) is usable only while `Time_for_Mission1` (3661) holds, and then leads
  to `BioP_Cit001`, or once `Apt_exit_is_usable` (3321, `Had_Mission4_WrapUp`) holds.
  Missions 2 and 3 start from the apartment's briefings, not the exit. So once Shepard
  enters the apartment, nothing else can happen until the wrap-up after `Cit004`.
- **How it opens and runs:**

    | Conditional                                  | Code                                                                           | Opens                   |
    | -------------------------------------------- | ------------------------------------------------------------------------------ | ----------------------- |
    | `Time_for_StartMission` (3239)               | installed (23778, 24582) && `Message_StartMission == 0` && `order.Cat003 != 0` | the shore-leave message |
    | `Can_Land_Apartment` (3245)                  | `Message_StartMission >= 2 && order.Cit004 == 0`                               | the apartment           |
    | `Time_for_Mission1` (3661)                   | `order.Cit001 == 0 && Read_Email_At_Terminal`                                  | the restaurant (Cit001) |
    | `Time_for_Mission2_prehuddle` (3291)         | `Hub_Load_ID == 2`                                                             | the first briefing      |
    | `Time_for_Mission2` (3295)                   | `Had_Mission2_PreHuddle && order.Cit002 == 0`                                  | the casino (Cit002)     |
    | `Time_for_Mission3_prehuddle` (3292)         | `!Had_Mission3_PreHuddle && order.Cit002 != 0`                                 | the second briefing     |
    | `Time_for_Mission3` (3315)                   | `Had_Mission3_PreHuddle && order.Cit003 == 0`                                  | the Archives (Cit003)   |
    | `Time_for_post_Mission4_party_huddle` (3293) | `Hub_Load_ID == 4`                                                             | the wrap-up             |
    - 3245 is checked by the galaxy map (`BioD_Nor_203CIC`); 3239 has no recorded call
      site (the message system reads it). 3291 and 3293 are read by the apartment's
      `SEQ_Set_Apartment_Phase`; 3292, 3295 and 3315 by `BioD_CitHot`'s
      `Leave_Mission_Logic`.
    - Nothing gates `Cit004` by conditional: `Cit003` ends in the trap and the chase to
      the docks. `BioP_Cit003`'s `Area_transition` runs squad selection, then
      `LeaveMission` (946), with no plot writes besides a Wrex counter (6043). Were Cit003
      to return to the apartment with `Hub_Load_ID` 3, every routing condition would be
      false, a dead end; so Cit003 leads straight to Cit004.
    - Before Cit004 the only way in is the galaxy map's 3245: the Citadel hub's rapid
      transit to the strip needs `Can_Land_Hub` (3246, `order.Cit004 != 0`). The galaxy
      map's prompt is suppressed while Citadel II is still landable (cond 63).

- **The setters:**
    - The message (10814) has no transition: the message system sets it, 2 once read.
    - Apartment intro (`BioD_CitApt_00AptIntro`): `Set_Had_Apartment_Intro_True` (6588)
      and `Set_Email_Notification_Done_True` (6590). Joker's invite
      (`Message_MeetJoker`, 11001) follows from `Time_for_MeetJoker` (3662). Reading it at
      the apartment's terminal runs `Set_Read_Email_At_Terminal_True` (6657).
    - First briefing: `Set_Had_Mission2_PreHuddle_True` (5969, Kismet) and
      `Set_Ready_For_Cit002_True` (5991, `cit002_apt_briefing_m_dlg`).
    - Second briefing: `Set_Had_Mission3_PreHuddle_True` (5989, Kismet) and
      `Set_Ready_for_Cit003_True` (5992, `cit003_pre_mission_plan_m_dlg`).
    - Cit002: `Set_Mission_Started_True` (6563) and `Set_Mission_End_True` (6564,
      `BioD_Cit002_700Exit`).
    - Cit004's epilogue runs `Set_Mission_4_Done_True` (7052).
    - The wrap-up (`BioD_CitApt_Party`, `SEQ_Mission4_Debrief`) runs, in order,
      `Set_Glyph_PartyIntro_Done_True` (6985), `Set_Had_Mission4_WrapUp_True` (6015),
      `Hub_Load_ID = 0`, then (if 24909 is false) Alliance credits,
      `GAWAsset_NormandyRepairs` and `Set_Awarded_Normandy_GAW_True` (7221).
    - The first briefing also sets `Friendly_to_Dealer` or `Hostile_to_Dealer`
      (6547/6548), read only by a casino conversation.
- **Choices with plot effects:**
    - **The clone** (`cit004_climax_choice_m_dlg`): at the end of the fight, the clone
      hangs from the shuttle bay. Shepard offers a hand (`Award_Paragon_Large`, 2562) or
      lets it fall (`Award_Renegade_Large`, 2565). Nothing else records the choice.
    - **Brooks** (`cit004_epilogue_m_dlg`): small paragon and renegade awards only.
    - **The party** (`citpar_phase1_glyph_m_dlg`): phase 1 offers a quiet party (6671,
      `chose_phase1_relaxed`), a loud one (6670, `chose_phase1_rowdy`), or a reply that
      sets neither. Phase 2 offers both again (6702/6703) after either, and phase 3 has
      its own pair (6713/6714, 6859/6860), keyed on phase 2. Both phase 3s end in
      `Set_Party_Finished_True` (6875). Nothing outside the party reads these states.
- **The party's steps:** after the wrap-up, `BuySupplies_Phase_Active` (3802,
  `Glyph_PartyIntro_Done && !Party_Item1_Purchased`) wants a party item bought at the
  strip (`Party_Item1_Purchased`, 24565, set natively by the store; its transition 6874
  has no call site), then `InviteGuests_Phase_Active` (3803) the guest list at the
  terminal (`Start_Party`, 24250, 6471). `Time_For_Phase_1` (3484) starts the party. The
  aftermath, the next morning, runs `Set_Aftermath_Started_True` (7223),
  `Set_Awarded_TeamSpirit_GAW_True` (7222, awarding `GAWAsset_TeamSpirit`) and
  `Set_Aftermath_Finished_True` (6984).
- **War assets:** Normandy repairs (the wrap-up) and team spirit (the aftermath). The
  values are in a 2DA table the export doesn't cover, and a web search found no published
  values. Each is awarded once, on the first wrap-up and the first aftermath. No other DLC
  asset award exists in the `Cit*`, `CitApt`, `CitCas` or `CitSim` packages.
  `AwardGAWAssetsForLevel` runs in play only in Cit001 (687) and Cit004 (956), for the
  level's own assets, if any, from the same table; Cit003's and `BioD_CitHot`'s are debug
  commands. `GiveAllianceCredits` runs in the two briefings and the wrap-up.
- **What the rest of the game reads:** nothing outside `DLC_EXP_Pack003` reads its order
  ints, the wrap-up, the party or its aftermath (`meplot uses`).
- **Out of scope:**
    - the character moments in the hub (about twenty hangouts across the apartment and the
      strip, gated by `Moments_PreReq` and `Moments_Gate`), and the party's guest list and
      one-on-ones: a later romance and squad step;
    - the Armax Arena (`CmbtSim`), the casino games, the apartment's customization and
      store;
    - each level's `LevelDesign` states, the squad picks for each mission (including
      `Wrex_In_Party`, 3326), banter and ambients;
    - the dealer's attitude from the first briefing, and the Alliance credits;
    - the apartment terminal's `Give_Email_Rewards`, which pays three base-game email
      assets (Shiala's colonists, the rogue fighter squadron, the Cerberus ex-patriots)
      that the content doesn't model yet;
    - the goodbye scene on the strip (`CharMoment_Goodbye`, after the party).

## Decisions

- **One file, `content/me3/citadel_dlc.yaml`,** area `me3.citadel_dlc`, so its ids don't
  collide with the base game's `me3.citadel.*`.
- **The DLC is assumed installed:** `DLC_EXP_Pack003_Downloaded` (23778) and
  `DLC_EXP_Pack003_Base_Dowloaded` (24582) are bound with `default: true`, as Leviathan's
  and Omega's flags are.
- **Once Shepard enters the apartment, the chain is automatic.** `apartment` is the
  player's choice; every beat after it to the wrap-up is `auto` at priority 10, as Omega's
  are. Each is gated by its own lifted condition, and no two hold at once.
- **`Hub_Load_ID` is bound,** so the briefings and the wrap-up lift 3291 and 3293
  verbatim. The storylets set it as play does: the apartment 6, Cit001 2, Cit002 3, Cit004
  4, the wrap-up 0.
- **The four missions take the `me3.mission` trait,** extending Leviathan's
  `me3.order.{code}` foreach (`DLC_Shared` path) with Cit001-Cit004. `CitHot`'s own int is
  not bound: it is set and zeroed within one visit. Each mission has `evidence` on its
  plot; `CitHot` is covered by the briefing flags.
    - The casino's count bump really happens on leaving for Cit003, and the game's
      `order.Cit002` is one less than the trait's. Only `briefing_2` runs between the two,
      and only `!= 0` checks read the int, so the trait stays, with a note.
- **Every storylet requires `!me3.cronos.done`,** as Leviathan's and Omega's do.
- **The clone is a choice:** offer a hand (2562) or let it fall (2565). The awards are
  bound transitions; the content's paragon and renegade ints are approximated by the
  mission trait, so the choice adds the large award (15) on top, noted.
- **The party is one player storylet** after the wrap-up, gated by the lifted 3802,
  folding in the supplies, the guest list and the aftermath. Its choice of quiet or loud
  models phase 1 only; phases 2 and 3 and the third reply are left out, with a note.
  Guests are not modelled.
- **War asset values are approximate:** Normandy repairs 25 and team spirit 25, declared
  as `story.me3.asset.citadel_{normandy_repairs,team_spirit}` with the `war_asset` tag,
  marked as such, as Leviathan's and Omega's are.

## Steps

1. **Triage, confirmed.** The review settled what this step was to check (Cit003 into
   Cit004, the wrap-up's order and its `Hub_Load_ID = 0`, the clone choice's replies).
   What remains: check each gate's code with `meplot show` once more against the content
   as written.
2. **The chain's storylets** in `citadel_dlc.yaml`, each with `!me3.cronos.done`, and the
   two war-asset variables:
    - `me3.citadel_dlc.message` (player): gated by the lifted 3239; sets the message to 2.
    - `me3.citadel_dlc.apartment` (player): gated by the lifted 3245. Runs 6588, 6590 and
      6657; sets `Message_MeetJoker` to 2 and `Hub_Load_ID` to 6.
    - `me3.citadel_dlc.dinner` (auto, 10, trait `Cit001`): gated by the lifted 3661; sets
      `Hub_Load_ID` to 2.
    - `me3.citadel_dlc.briefing_1` (auto, 10): gated by the lifted 3291; runs 5969
      and 5991.
    - `me3.citadel_dlc.casino` (auto, 10, trait `Cit002`): gated by the lifted 3295; runs
      6563 and 6564; sets `Hub_Load_ID` to 3.
    - `me3.citadel_dlc.briefing_2` (auto, 10): gated by the lifted 3292; runs 5989
      and 5992.
    - `me3.citadel_dlc.archives` (auto, 10, trait `Cit003`): gated by the lifted 3315.
    - `me3.citadel_dlc.normandy` (auto, 10, trait `Cit004`): gated by
      `order.Cit003 != 0 && order.Cit004 == 0`. Choices: offer a hand (2562), let it fall
      (2565). Runs 7052; sets `Hub_Load_ID` to 4.
    - `me3.citadel_dlc.wrap_up` (auto, 10): gated by the lifted 3293. Runs 6985, 6015 and
      7221; sets `Hub_Load_ID` to 0; awards Normandy repairs.
3. **The party:** `me3.citadel_dlc.party` (player), gated by the lifted 3802. Choices:
   quiet (6671), loud (6670). Sets `Party_Item1_Purchased`; runs 6471, 6875, 7223, 7222
   and 6984; awards team spirit.
4. **Checks** after each of steps 2 and 3:
    - `pnpm storylet validate`: 0 errors, no new tie or pre-emption warnings, every choice
      chosen;
    - `meplot lifted` for each lifted condition and bound transition;
    - seeded `simulate` runs, before and after; explain every difference, and check that
      nothing interleaves with the chain;
    - `pnpm storylet outcomes --start me3`: the EMS shift, the choice shares, and the
      Tuchanka bomb's share (the four count bumps can set it off);
    - `pnpm storylet coverage`: ME3 at 39 of 39;
    - `pnpm test`.
5. **Records:** `README.md`'s counts and roadmap, `docs/debugging.md` (any surprise), this
   plan, and the parent plan's status.

## Risks

- **The mission count.** Four bumps is the likelier case but unconfirmed, as for Omega. A
  wrong count moves timing rules that count missions: `Tuchanka_bomb_exploded` (1065) has
  no deadline at Tuchanka, so a bomb still pending after Citadel II can go off during the
  chain. A save from before Cit001 against one after Cit004 would settle it.
- **A long auto chain** could pre-empt base-game autos that are only briefly available.
  The validator's pre-emption warning will show it.
- **Seeded runs shift** wherever the new storylets become available: the message after
  Citadel II, and every run that enters the apartment.
- **The war-asset values** are guesses. They move EMS by at most 50.
- **The party is thinner than the game's.** It has no guests, so any later step that ports
  romances or squad moments will need to split it.

## Review

By a fresh-context agent, 2026-11-23. It was given the plan and pointers to the content,
the engine, the `meplot` tools and the game data, and walked the Kismet and conversation
exports itself. All eight gate codes and their call sites, the chain lock, the
disjointness of the auto gates, the setters, the clone choice (both replies always
offered; checks 11 and 114 sit only on NPC lines), the `Is Hub` flags, the war-asset
awards and the absence of outside readers checked out, and coverage can reach 39. No
finding was high.

1. **`Hub_Load_ID`'s values were wrong** (medium). The 1 and 5 are debug loads; the galaxy
   map sets 6, and the wrap-up sets 0. Resolved: survey corrected (spot-checked);
   `apartment` sets 6 and `wrap_up` 0.
2. **Which levels end in `LeaveMission` was misdescribed** (medium). The casino's end
   isn't one; CitHot's fires on leaving for Cit003, and the casino's stamp has no +1.
   Resolved: survey corrected; the trait stays, with the `order.Cit002` offset noted; the
   Tuchanka bomb's share is added to the checks and risks.
3. **The party's structure was misdescribed** (medium/low). Phase 1 doesn't fix phases 2
   and 3, and has a third reply. Resolved: survey corrected; the choice models phase 1
   only, with a note.
4. **6874 has no call site** (low). Resolved: the party sets the bool, and is gated by the
   lifted 3802.
5. **`AwardGAWAssetsForLevel` was claimed too broadly** (low). Resolved: survey corrected;
   the Alliance credits are noted as out of scope.
6. **The war-asset variables had no declaration step** (low). Resolved: in step 2, with
   names.
7. **Cit003 into Cit004 can be settled from the data** (low). Resolved: recorded in the
   survey; step 1 shrinks.
8. **Two more out-of-scope states** (low): the dealer's attitude and `Wrex_In_Party`.
   Resolved: listed.

## Status

- 2026-11-23: planned and reviewed; eight findings, all resolved.
- 2026-11-23: **steps 1 and 2 done.** `content/me3/citadel_dlc.yaml` holds the chain's
  nine storylets and the two war-asset variables.
    - **Checks:** all eight lifted conditions and every bound transition match the game's.
      Coverage reads ME3 at 39 of 39. In 20 seeded runs, each run matches the old one
      until Bailey's wrap-up, when the message opens; every run plays the whole chain, its
      eight beats back to back from the apartment to the wrap-up, before Cronos.
    - **Outcomes** (`--start me3`, 500 runs): 94% of runs retake the Normandy. Mean EMS
      moves from 3559 to 3585, all in the 2800-3999 band. The Tuchanka bomb goes off in
      1.4% of runs, against 2.0% before; the ending shares move by at most 1.4 points.
    - Validate warns that team spirit is read but never written, until step 3's party
      writes it.
- 2026-11-23: **step 3 done.** `me3.citadel_dlc.party`, with its condition and eight
  variables.
    - **Checks:** the lifted 3802 and the party's seven bound transitions match the
      game's. Validate is back to its two old warnings. In 20 seeded runs, each run
      matches the step-2 one until the wrap-up; 18 throw the party, always after the
      wrap-up and before Cronos.
    - **Outcomes** (`--start me3`, 500 runs): every run that retakes the Normandy throws
      the party, 46% quiet and 54% loud. Mean EMS is 3601, against 3559 before the DLC,
      all in the 2800-3999 band. The Tuchanka bomb goes off in 1.8% of runs, against 2.0%;
      the ending shares move by at most 1.6 points.
- 2026-11-23: **steps 4 and 5 done.** Checks after each step, as above; coverage reads ME3
  at 39 of 39. Records: `README.md` (its counts and roadmap), `docs/debugging.md` (two
  plot-database surprises: a mission without its own `BioP_`, and debug-only Kismet
  writes), and the parent plan.
