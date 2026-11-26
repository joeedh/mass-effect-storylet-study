# Prose summaries of the paths to a storylet

Status: planned and reviewed. Step 1 (the export) is next. The summariser (step 3) is
built right after the bundle (step 2), in the order of work the user adopted on 2026-11-25
(`2026-11-10-in-game-storylets.md`, "Order of work").

## Goal

- Sample paths backwards from a storylet node: the storylets, conversations and Kismet
  that can lead to it.
- For each path, gather the conversations' lines and the other context (speakers, the
  player's choices, the checks assumed, plot state, journal entries, places) into one
  bundle.
- Feed the bundle to an LLM and get a prose summary of how the player reaches that point.
- This plan makes sure the exports carry enough for that. The sampler and the summariser
  come after the export.

## What a path needs, against what is exported (checked 2026-11-25)

- **Have:**
    - the story layer: storylets, their `requires` and effects, `notes` (`content/`);
    - who writes a variable a gate reads: `usages.json`'s transitions and conversation
      lines;
    - a conversation's graph: starting list, entries and replies with their checks,
      transitions and links (`conversations.json`). Backward edges are the reverse of
      `next`;
    - each line's `strRef`, and an entry's speaker index;
    - each conditional's decompiled text (`conditionals.json`);
    - plot variables' names, from the plot databases (`meplot`).
- **Missing from `conversations.json`** (`Graphs.cs`, `ReadConversation`):
    - **the speaker list.** `speaker` is an index into `m_SpeakerList` (LE1, LE2; each
      `sSpeakerTag`) or `m_aSpeakerList` (LE3, names), which isn't exported, so the index
      can't be read. -1 is the owner and -2 the player (Legendary Explorer's
      `ConversationExtended`);
    - **the listener**, `nListenerIndex`, on entries and replies;
    - **the dialogue wheel.** Each `ReplyListNew` element has `nIndex`, `srParaphrase`
      (the wheel's text) and `Category`; only `nIndex` is kept, as `next`. A reply's
      `strRef` is the full line Shepard speaks;
    - **line flags:** `bAmbient`, `bNonTextLine`, `eGUIStyle` (charm and intimidate) and
      LE3's `bIsMajorDecision`;
    - **LE3's stage directions**, `m_aStageDirections` (`sText`, `srStrRef`).
- **No text export.** `GameDataExport tlk` prints LE2 and LE3 strings by id, one call at a
  time, `_INT` only.
    - Every game's strings are gendered: LE2 and LE3 TLK files hold a male and a female
      table; LE1's `BioTlkFileSet` points each language at a male (`_M`) and a female
      `BioTlkFile`.
    - LE1's global table is in `Startup_INT.pcc`; a level's LOC package can hold a local
      one.
- **The quest journal and the codex:** `usages.json` keeps plot ids only.
    - A quest has goals (name, description, conditional, state), tasks (name, description,
      plot indices, planet name, waypoint) and plot items (name). It has no title of its
      own.
    - Which plot change shows which task is in the task evals (variable, then per eval:
      quest, task, conditional, state). `ScanQuestMap` keeps only the variable and the
      conditional.
    - Codex pages have a title, a description and a section; sections have their own title
      and description.
- **Who the speakers are.** A speaker tag isn't a name, and the owner is set by the Kismet
  start, often through `BioSeqVar_ObjectFindByTag`. Display names come from the actor's
  type (LE1 `m_oBehavior.m_oActorType.ActorGameNameStrRef`, LE2
  `ActorType.ActorGameNameStrRef`, LE3 `SFXSimpleUseModule.m_srGameName` among others, as
  Legendary Explorer's DialogueDumper resolves them), in level packages the Kismet scan
  doesn't read.
- **Where:** a conversation's copies are all in `_LOC_INT` packages, and one conversation
  can be in several levels (one LE1 conversation in 8). The place comes from the Kismet
  start a path uses. No display names for maps; package names are readable enough.
- **Into a conversation, and the order of visits:** the graph compile plan's step 2 (every
  start kind) and its visit model.
- **Other plot-gated text:** LE2 and LE3 emails and terminal messages (LE3's mail list is
  2DA data, `ModEmails.cs`), and Kismet `ObjComment`, which `Graphs.cs` drops as editor
  bookkeeping but often says what a sequence is for.

## Decisions

- **Text stays local.** Strings, bundles and summaries are derived from game text: they go
  in `build/`, never into the repository. A storylet summary in `content/` is still
  written fresh, at the plot-beat level, by a person (`docs/data-sources.md`). Stage
  directions' `sText` is package text, so `conversations.json` now holds text too.
- **Export every INT string,** male as the main table, with the female string where it
  differs. Where an id is in several TLKs, the one with the highest mount priority wins;
  the file it came from is kept, and conflicts are counted.
- **One schema bump** (version 4) for this and the graph compile plan's step 2, if both
  land close together; otherwise one each.
- **Sampling starts on the story layer.** Until the graph compile plan's mapping (its
  step 6) exists, a storylet's conversations are found from its variables: the lines that
  write what its effects write, and that check what its `requires` reads (`meplot uses`).
- **The summariser supports two providers, Anthropic and OpenRouter** (the user's
  decision, 2026-11-25). Test keys are in `keys/`, which is gitignored; keys are read at
  run time and never printed, logged or committed. It is built right after the bundle.
- **Five test models:** two on Anthropic, and three on OpenRouter, two of them open-weight
  models small enough to self-host on one 24 GB GPU (a dense one and a mixture of
  experts). Comparing them shows how much summary quality depends on model size. Model ids
  stay out of the repository (`CLAUDE.md`): the summariser reads them from local
  configuration beside the keys.

## Steps

1. **The export (me-gamedata-export, schema 4).**
    - `conversations.json`: `speakers` (tags in order), `listener` on every line, each
      entry's `wheel` beside `next` (`{paraphrase, category}` per element), `guiStyle`,
      `ambient`, `nonText` and LE3's `majorDecision` where set, and LE3's
      `stageDirections`.
    - `strings.json`: every INT string by id, from the base game's and each DLC's TLKs
      (LE2, LE3) or `BioTlkFile` exports (LE1), male and female. For LE1's local talk
      files, first count the ids that resolve differently from the global table; store
      only those, with the package.
    - `journal.json`: quests (goals, tasks, plot items, with their strRefs and plot ids),
      the task evals with their quest and task, and codex pages and sections.
    - `actors.json`: from every package, each actor's tag (falling back to its
      archetype's), class and display-name strRef, resolved as DialogueDumper does.
    - `kismet.json`: keep `ObjComment`.
    - Emails and terminal messages: counted and listed as a follow-up, not exported here.
    - **Checks, in the manifest:** strRefs in conversations, the journal and the codex
      that resolve to no string; speaker and listener indices outside the speaker list;
      speaker tags with no actor.
    - Update `docs/gamedata.md`, `docs/data-sources.md` (text in `conversations.json`) and
      `SCHEMA_VERSION` in `src/meplot/gamedata.ts`. Re-export all three games.
2. **The bundle.** A `meplot` command that writes one storylet's backward paths to
   `build/summaries/<storylet>/`:
    - the storylets on each path;
    - each conversation's lines in play order, with text, speaker and listener names, and
      the player's wheel choice and its category;
    - every check assumed along the way, passed or failed, with the conditional's
      decompiled text. A later entry in a reply's list is reached only when the earlier
      ones' checks fail (the order rule);
    - the plot writes and journal entries on the way, and the level of the Kismet start;
    - one fixed Shepard gender per path.

    Paths are sampled, not enumerated, with a seed and a cap.

3. **The summariser,** right after the bundle: reads a bundle and writes a summary beside
   it, through the Anthropic or the OpenRouter API.
4. **Units,** when the graph compile plan's mapping lands: sample through units and their
   gates instead of through variables.

## Risks / open questions

- **Size.** Every string, in every DLC, for three games. LE3's is likely tens of MB;
  acceptable beside `kismet.json` (215 MB).
- **Text with tokens** (`[Shepard]`, gender and class tags) is left as the TLK has it.
- **Paths through hubs.** A hub conversation reached from many places makes backward
  sampling branch widely; the cap and the seed keep it bounded.
- **The order rule has unexplained cases** (the graph compile plan's step 3): a bundle can
  assume a path the game never plays until those are explained.
- **Game text goes to a hosted model.** The summariser sends lines to the provider chosen;
  that is the user's decision above.

## Review

A fresh-context agent reviewed the first draft against Legendary Explorer, the exporter
and the current exports (2026-11-25). Its findings, and how each was resolved:

1. **The journal schema was wrong** (high). A quest has no title; tasks, plot items and
   the task evals' quest and task carry the journal. Resolved: `journal.json` reworked
   (checked in `BioQuestMap.cs` and `BioCodexMap.cs`).
2. **LE1's strings are gendered too** (high). Resolved: male (`_M`) and female tables read
   in every game (`_M` and unsuffixed names checked in `ME1TalkFile.cs`).
3. **Speaker tags aren't names, and the owner is often found by tag** (high). Resolved:
   `actors.json` from every package, as DialogueDumper resolves names, instead of
   following Kismet references.
4. **The place came from the wrong package** (medium). Resolved: from the Kismet start a
   path uses.
5. **DLC string precedence was unspecified** (medium). Resolved: highest mount priority,
   with the source file kept and conflicts counted.
6. **LE1 local talk files would bloat the export** (medium). Resolved: count first, store
   only ids that differ from the global table.
7. **`Category` isn't alignment, and persuasion is elsewhere** (medium). Resolved:
   `guiStyle` and LE3's `majorDecision` added; the categories are documented in
   `gamedata.md`.
8. **Replies have listeners too** (low). Resolved: `listener` on every line.
9. **Bundles must carry the checks they assume** (medium). Resolved: step 2 records each
   check passed or failed, with its decompiled text, and one gender per path.
10. **Emails, terminals and Kismet comments were omitted** (low to medium). Resolved:
    `ObjComment` kept; emails and terminals listed as a follow-up.
11. **Stage directions put text into `conversations.json`** (low). Resolved: noted in the
    text decision and in `data-sources.md` at step 1.
12. **Nothing checked the new fields** (low). Resolved: unresolved strRefs, out-of-range
    indices and unknown tags counted in the manifest.
13. **DialogueDumper already resolves owners and names** (low). Resolved: it is the
    reference for `actors.json`.
