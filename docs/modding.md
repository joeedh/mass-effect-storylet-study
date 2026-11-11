# Modding the Legendary Edition

How mods for LE1, LE2 and LE3 get their changes into the game, how the three games differ,
and what EA's terms allow. This is groundwork for running storylet content inside the
game. Checked against community documentation and EA's terms on 2026-11-10. The community
tools change often, so re-check a detail before building on it. Sources are listed at the
end.

## What a mod edits

The three games share one updated Unreal Engine 3 build, based on ME3's, but each kept
much of its original game's structure. A mod changes some of these:

- **Packages (`.pcc`)**: maps, scripts, dialogue and assets. A package has a name table, a
  list of objects it defines (exports) and a list of references to objects in other
  packages (imports). Most mods are edits to exports.
- **Texture caches (`.tfc`)**: most texture data. Packages point into them.
- **Coalesced files**: the game's INI-style config, compiled into one file.
- **Talk tables (TLK)**: all text. Packages and conversations refer to lines by string ID.
- **Scripts**: compiled UnrealScript inside packages, and Kismet, BioWare's node graphs
  for level scripting.
- **Plot state**: plot bools, ints and floats, read by conditionals and written by
  transitions. Plot variables aren't declared anywhere; a variable "exists" once something
  sets it to a non-default value.
- **`PCConsoleTOC.bin`**: lists each file and its size. A wrong size can crash the game,
  so the mod manager rebuilds it after every install ("AutoTOC").

## Tools

- **Legendary Explorer** (formerly ME3Explorer) is the authoring tool: package editor,
  Kismet sequence editor, dialogue editor, an UnrealScript compiler that can recompile one
  function inside a package, TLK and plot editors, and editors for cutscenes, pathfinding
  and audio. This project's plot databases come from it (see `data-sources.md`). Its Asset
  Database indexes where each plot element is used across conversations, Kismet sequences,
  conditionals files and the ME1/ME2 UnrealScript conditionals.
- **ME3Tweaks Mod Manager (M3)** installs mods, detects conflicts, and compiles merge mods
  and config deltas. Its Starter Kit generates an empty DLC mod for any of the three
  games, optionally with stubs for plot data.
- **Mass Effect Modder (MEM)** replaces textures. The ALOT installer is built on it.

## How changes reach the game

### DLC mods

The preferred form. The mod is a folder such as `DLC_MOD_Something/`, shaped like official
DLC, and the base game's files are never touched.

- Each DLC has a mount priority in its `Mount.dlc`. A file in a higher-priority DLC
  replaces a same-named file from the base game or a lower DLC.
- Mods register their folder names and priorities with ME3Tweaks. Its guide suggests an
  unused priority between 3300 and 4800. Two installed DLCs with the same priority give
  undefined behaviour.
- A DLC mod can ship its own packages and TLK files. ME3Tweaks suggests TLK string IDs
  picked at random between 1 and 2 billion, so they don't collide with other mods.
- Uninstalling means deleting the folder.

### Base-game replacement

The mod overwrites game files directly. It's the simplest form, but two mods that replace
the same file can't both be installed. M3 tracks replaced files and warns about conflicts.

### Merge mods (`.m3m`)

M3 patches specific objects inside a game file instead of replacing the whole file, so
several mods can change the same file. Used for heavily shared files such as `SFXGame.pcc`
and the Startup packages.

### Config deltas (`.m3cd`)

A DLC mod ships a description of changes to the Coalesced file, and M3 merges every
installed mod's deltas into it. Added for LE1 in M3 8.1; LE2 and LE3 mods can use it too.
Removing a mod means M3 re-merges the Coalesced file.

### ASI plugins

Native-code plugins, loaded by ME3Tweaks' replacement `bink2w64.dll` (LEBinkProxy). The
same proxy also unlocks the console and can skip the launcher. Plugins hook engine
functions, for things packages can't do, such as logging Kismet and plot activity. M3 has
an ASI manager for installing them.

### Textures

MEM matches textures by hash and writes replacements into the packages. It must run after
all content mods. A content mod installed after textures breaks the texture references,
and the fix is to restore the game files and reinstall in order.

## The three games

### LE1

- LE1 is built on the 2011 PS3 port of ME1, which had most of the PC DLC system removed.
  ME3Tweaks rebuilt DLC loading in July 2021 (M3 7.0.3):
    - It hooks the game's `AutoLoad.ini` parser so each DLC's own `AutoLoad.ini` is read.
      That lets a DLC register startup packages, TLK files and 2DA tables.
    - It added a mount priority: a DLC's files replace the base game's entries in the TOC.
      Because movies are in the TOC, DLC can override movies too.
- The INI-merge code was removed in the PS3 port, so a DLC can't change config on its own.
  `.m3cd` deltas fill that gap. Before them, the only option was replacing the base game's
  Coalesced file, which no other mod could share.
- Conditionals are compiled UnrealScript functions named `F<index>` in `PlotManager.u`.
  Transitions are in `PlotManagerAuto.upk`. These file names are from Legendary Explorer's
  wiki, written for the original ME1; check them against an LE1 install.
- The LE1 Community Patch changes many shared files. Most LE1 mods have to stay compatible
  with it, and it publishes technical notes for mod authors.

### LE2

- Native DLC loading with mount priority.
- Conditionals are compiled UnrealScript functions in `PlotManager.pcc`. The game can't
  load conditionals from a DLC. ME3Tweaks Mod Manager works around this with Plot Manager
  Sync: a DLC mod ships its plot-manager changes in specially named files, and M3 merges
  every installed mod's changes into the base game's plot manager. The 2021 announcement
  covers ME1, ME2, LE1 and LE2, but says it didn't yet work for LE1; check whether it does
  now.
- Before Plot Manager Sync, new conditionals needed a hand-built Startup package with some
  hex editing. Legendary Explorer's script editor can now add them directly to the
  `BioAutoConditionals` class.
- Transitions are in `Startup_INT.pcc` (original-ME2 file name; verify in LE2).

### LE3

- Native DLC loading, and the most mature of the three. DLC is unpacked folders; the
  original ME3 shipped DLC as packed `.sfar` archives.
- A DLC mod carries its own config as `Default_DLC_MOD_<name>.bin`, which must exist even
  if empty.
- Conditionals are in a compiled conditionals file, `Conditionals.cnd`, edited in
  Legendary Explorer's Conditionals editor. DLC can add its own, so mods avoid IDs just
  past the last vanilla conditional. The guides cover adding conditionals under new IDs;
  whether a DLC can override a vanilla conditional's ID is unconfirmed.
- Transitions are in `SFXGameInfoSP_SF.pcc`.

### Plot IDs for new state

There is no official reserved range for modders. Mods claim unused plot and conditional
IDs and publish them so others avoid them.

## What this means for this project

- Running storylet content in-game would be a DLC mod. LE3 is the easiest target: a DLC
  can add conditionals, config and TLK strings without touching shared files.
- LE2 can't load conditionals from a DLC, so changed or new gating logic goes through Plot
  Manager Sync, or into `BioAutoConditionals` directly.
- LE1 needs the most workarounds: config through `.m3cd` deltas, and compatibility with
  the Community Patch.
- The plot databases give the conditional IDs and BioWare's code for each game, but they
  are BioWare's development database, not the shipped game: Legendary Explorer's wiki says
  they include many elements that aren't in the game at all. Anything a mod patches has to
  be checked against the game's own compiled conditionals.

## What EA allows

This is a summary of public documents, not legal advice.

### EA's own terms

- **No Mass Effect mod policy.** EA's content policy says: "In general, we don't allow any
  modifications to our games." It publishes mod guidelines only for Command & Conquer and
  The Sims 4.
- **User Agreement, section 2** (updated 2026-05-14): "You may not access, copy, modify or
  distribute any EA Service, Content or Entitlements … unless expressly authorized by EA
  or permitted by law. You may not reverse engineer or attempt to extract or otherwise use
  source code or other data from EA Services, unless expressly authorized by EA or
  permitted by law." EA hasn't authorized Mass Effect modding, so the only exception left
  is what local law permits.
- **Section 7A**: "Attempting to circumvent, disable or tamper with [technical or content
  protection] measures shall terminate this license."
- **Section 7C**: names a "mod" as one kind of "Unauthorized Third-Party Program", meaning
  one that lets users "modify or hack the game interface, environment, protections and/or
  experience in any way not expressly authorized by EA". The enforcement it describes is
  anti-cheat software that runs when you launch an "online-capable" game, and termination
  "if we determine you have been cheating". LE has no multiplayer.
- **Fair use**: the content policy says some uses "for editorial or educational purposes"
  may be permitted under fair use or similar laws.

### BioWare and actual practice

- Before LE launched (February 2021), project director Mac Walters said BioWare had
  contacted modders to help them prepare. No official mod support followed. The modding
  community describes LE as not officially supported.
- LE modding happens openly: Legendary Explorer, M3, the ME3Tweaks site and a large Nexus
  Mods section. I found no report of EA acting against LE single-player modders. That is
  tolerance, not permission, and EA's content policy reserves the right to enforce later.

### What the law permits

The User Agreement's "permitted by law" exception depends on where you live:

- **EU**: the Software Directive (2009/24/EC) lets a lawful user observe, study and test a
  program to understand its underlying ideas (Art. 5(3)). It also allows decompiling to
  make an independently created program interoperate with it (Art. 6). Contract terms
  overriding either are void (Art. 8).
- **US**: there's no general right to reverse engineer. Courts treated it as fair use in
  _Sega v. Accolade_ (1992) and _Sony v. Connectix_ (2000), but enforced contract bans on
  it in _Bowers v. Baystate_ (2003) and _Davidson v. Jung_ (2005). The DMCA has an
  interoperability exception for getting around copy protection (17 U.S.C. §1201(f)).
- **Distributing mods** is a separate question from reverse engineering. A mod that
  contains BioWare's files or extends their story can be a derivative work (_Micro Star v.
  FormGen_, 1998, about user-made levels). Community practice is to stay non-commercial.

### Practical rules for this repository

- Keep following `data-sources.md`: don't commit plot-database data or game files.
- Any mod should be non-commercial and single-player, and should ship only its own
  packages and deltas.
- Don't touch the EA app or any copy protection. Skipping the launcher through the bink
  proxy is the closest standard tooling comes to section 7A, so leave that option off. The
  proxy itself is still needed: it loads ASI plugins, which LE1 DLC loading and
  plot-logging tools rely on.

## Sources

- ME3Tweaks: [Creating DLC mods](https://me3tweaks.com/guides/creating_dlc_mods),
  [LE1 DLC support (July 2021)](https://www.me3tweaks.com/blog/2021/07/),
  [ASI mods](https://me3tweaks.com/mods/asi),
  [Plot Manager Sync (June 2021)](https://me3tweaks.com/blog/?p=214),
  [M3 changelog](https://www.softpedia.com/progChangelog/ME3Tweaks-Mod-Manager-Changelog-268357.html)
  (merge mods, `.m3cd`)
- Legendary Explorer wiki:
  [Introduction to Plot Management](https://github.com/ME3Tweaks/LegendaryExplorer/wiki/Introduction-to-Plot-Management),
  [Asset Database](<https://github.com/ME3Tweaks/LegendaryExplorer/wiki/Finding-in-game-assets-quickly-(Asset-Database)>),
  [Custom conditionals for ME2 mods](https://github-wiki-see.page/m/ME3Tweaks/LegendaryExplorer/wiki/Creating-Startup-Files-and-Adding-Custom-Conditionals-for--ME2-Mods)
- [LE1 Community Patch notes for mod developers](https://www.moddb.com/mods/le1-community-patch/features/le1cp-technical-information-for-mod-developers)
- [Texture install-order guidance (Nexus)](https://www.nexusmods.com/masseffectlegendaryedition/mods/363)
- EA: [User Agreement](https://www.ea.com/terms-of-service),
  [Content policy](https://help.ea.com/en/articles/security-and-rules/ea-content-policy/)
- BioWare and modders, 2021:
  [PC Gamer](https://www.pcgamer.com/uk/bioware-is-working-with-the-modding-community-on-mass-effect-legendary-edition-compatibility),
  [GameSpot](https://www.gamespot.com/articles/bioware-has-reached-out-to-mass-effect-modders-about-legendary-edition/1100-6487227/)
