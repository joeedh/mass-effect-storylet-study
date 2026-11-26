import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { loadCatalog } from '../src/meplot/catalog.ts';
import { haveDatabases } from '../src/meplot/fetch.ts';
import { catalogHolds } from '../src/storylet/compile/analyze.ts';
import { checkLifted } from '../src/storylet/compile/lifted.ts';
import { catalogIdMap } from '../src/storylet/compile/tree.ts';
import { Engine, State } from '../src/storylet/engine.ts';
import { isModRef, registerModIds } from '../src/storylet/modids.ts';
import { variantsOf } from '../src/storylet/model.ts';
import { careerPatch } from '../src/storylet/plotpatch.ts';
import { validate } from '../src/storylet/validate.ts';
import { ROOT, contentFrom } from './helpers.ts';

const PLOTDB = path.join(ROOT, 'build', 'plotdb');
const noDb = haveDatabases(PLOTDB)
  ? false
  : 'run `pnpm meplot fetch` to enable plot-database tests';

const RANGES = `
  mod_ids:
    me3: {state: [30000, 30099], cond: [9000, 9099], trans: [9000, 9099]}
`;

const MOD = `${RANGES}
  game: me3
  vars:
    me3.mod.mail: {ref: me3.int.30000, doc: "A mod's mail state."}
  conditions:
    me3.mod.time_for_mail:
      ref: me3.cond.9000
      code: 'me3.int.30000 == 0 && me3.bool.17789 == true'
  storylets:
    - id: me3.mod.mail_arrives
      requires: 'me3.mod.time_for_mail'
      effects: ['me3.mod.mail = 1']
`;

describe('mod-owned ids', () => {
  it('loads the ranges, and tells refs in them apart', () => {
    const content = contentFrom(MOD);
    assert.deepEqual(content.errors, []);
    const r = content.modRanges.get('me3')!;
    assert.deepEqual(
      [r.state, r.cond, r.trans],
      [
        [30000, 30099],
        [9000, 9099],
        [9000, 9099],
      ],
    );
    assert.ok(isModRef(content, 'me3.int.30000'));
    assert.ok(isModRef(content, 'me3.bool.30099'));
    assert.ok(isModRef(content, 'me3.cond.9000'));
    assert.ok(!isModRef(content, 'me3.int.30100'));
    assert.ok(!isModRef(content, 'me3.cond.216'));
    assert.ok(!isModRef(content, 'me2.int.30000'), 'me2 claims no range');
  });

  it('rejects malformed and repeated ranges', () => {
    const bad = contentFrom(`
      mod_ids:
        me3: {state: [30099, 30000], cond: [9000], trans: [9000, 9099], extra: 1}
        me4: {state: [1, 2], cond: [1, 2], trans: [1, 2]}
    `);
    const msgs = bad.errors.join('\n');
    assert.match(msgs, /mod_ids me3: unknown keys/);
    assert.match(msgs, /mod_ids me3: state must be \[first, last\]/);
    assert.match(msgs, /mod_ids me3: cond must be \[first, last\]/);
    assert.match(msgs, /mod_ids me4: not a game/);
    assert.equal(bad.modRanges.size, 0);
  });

  it('validates against the plot database', { skip: noDb }, () => {
    const content = contentFrom(MOD);
    const catalog = loadCatalog(PLOTDB);
    const rep = validate(content, { catalog, runs: 0 });
    assert.deepEqual(rep.errors, []);

    // A range that holds database ids, and a ref outside every range.
    const clash = contentFrom(`
      mod_ids:
        me3: {state: [25100, 25200], cond: [9000, 9099], trans: [9000, 9099]}
      vars:
        me3.stray: me3.int.40000
    `);
    const errs = validate(clash, { catalog: loadCatalog(PLOTDB), runs: 0 }).errors.join('\n');
    assert.match(errs, /mod_ids me3: me3\.bool\.25139 .* is in the range/);
    assert.match(errs, /me3\.int\.40000 not in plot database/);
  });

  it('makes a mod ref resolve everywhere the catalog is asked', { skip: noDb }, () => {
    const content = contentFrom(MOD);
    const catalog = loadCatalog(PLOTDB);
    registerModIds(catalog, content);
    registerModIds(catalog, content); // twice is harmless

    const el = catalog.get('me3.int.30000')!;
    assert.equal(el.mod, true);
    assert.equal(el.path, 'Mod.me3.mod.mail');
    assert.deepEqual(
      catalog.resolvePath('me3:Mod.me3.mod.mail').map((e) => e.ref),
      ['me3.int.30000'],
    );
    assert.ok(catalogHolds(catalog)('me3.int.30000', 'me3'));
    assert.ok(!catalogHolds(catalog)('me3.int.30000', 'me2'));
    const ids = catalogIdMap(catalog, 'me3');
    assert.equal(ids.ref('int', 30000), 'me3.int.30000');
    assert.equal(ids.id('me3.int.30000'), 30000);

    // A plot-state patch carries the mod's variable.
    const engine = new Engine(content);
    const final = new State([['me3.int.30000', 1]]);
    const patch = careerPatch(engine, catalog, final, new Set(['me3.int.30000']), 'le3');
    assert.deepEqual(patch.skipped, []);
    assert.deepEqual([...patch.state.main.ints], [[30000, 1]]);

    // The lifted check has no game code to compare a mod's conditional with.
    const rows = checkLifted(content, catalog, new Map());
    assert.deepEqual(
      rows.map((r) => [r.ref, r.verdict]),
      [['me3.cond.9000', 'mod']],
    );
  });
});

describe('email scenes', () => {
  it('loads a scene, which the engine ignores', () => {
    const content = contentFrom(`
      game: me3
      storylets:
        - id: me3.x.mail
          trigger: auto
          scene:
            email:
              title: ' Hello '
              body: |-
                Two

                paragraphs.
        - id: me3.x.plain
    `);
    assert.deepEqual(content.errors, []);
    assert.deepEqual(content.storylets.get('me3.x.mail')!.scene, {
      email: { title: 'Hello', body: 'Two\n\nparagraphs.' },
    });
    assert.equal(content.storylets.get('me3.x.plain')!.scene, null);
  });

  it('rejects a malformed scene', () => {
    const content = contentFrom(`
      game: me3
      storylets:
        - id: me3.x.a
          scene: {email: {title: Hi}, cutscene: {}}
        - id: me3.x.b
          scene: {email: {title: Hi, body: Yo, from: Tali}}
        - id: me3.x.c
          scene: 'an email'
    `);
    const msgs = content.errors.join('\n');
    assert.match(msgs, /me3\.x\.a: scene: unknown keys/);
    assert.match(msgs, /me3\.x\.a: scene email needs a body/);
    assert.match(msgs, /me3\.x\.b: scene email: unknown keys/);
    assert.match(msgs, /me3\.x\.c: scene must be a mapping/);
  });

  it('is sent once, and only by LE3', () => {
    const content = contentFrom(`
      storylets:
        - id: me3.x.again
          game: me3
          repeatable: true
          scene: {email: {title: Hi, body: Yo}}
        - id: me2.x.mail
          game: me2
          scene: {email: {title: Hi, body: Yo}}
    `);
    const errs = validate(content, { runs: 0 }).errors.join('\n');
    assert.match(errs, /me3\.x\.again: an email is sent once/);
    assert.match(errs, /me2\.x\.mail: emails compile to LE3 only/);
  });
});

describe('conversation scenes', () => {
  const talk = (
    extra = '',
    replies = 'a: {wheel: agree, paraphrase: Yes., line: "Yes,\\n  Tali.", answer: Good.}',
  ) => `
      game: me3
      storylets:
        - id: me3.x.talk
          ${extra}
          choices: [{id: a}]
          scene:
            conversation:
              with: tali
              lines:
                - tali: "Hello,\\n  Shepard."
                - shepard: Hi.
                - tali: How are you?
              replies: {${replies}}
  `;

  it('loads lines and replies, unwrapped', () => {
    const content = contentFrom(talk());
    assert.deepEqual(content.errors, []);
    assert.deepEqual(content.storylets.get('me3.x.talk')!.scene, {
      conversation: {
        with    : 'tali',
        speakers: [],
        lines: [
          { speaker: 'owner', text: 'Hello, Shepard.', to: null, if: null },
          { speaker: 'shepard', text: 'Hi.', to: null, if: null },
          { speaker: 'owner', text: 'How are you?', to: null, if: null },
        ],
        replies: [
          {
            key        : 'a',
            investigate: false,
            wheel      : 'agree',
            if         : null,
            paraphrase : 'Yes.',
            line       : 'Yes, Tali.',
            then       : [{ speaker: 'owner', text: 'Good.', to: null, if: null }],
          },
        ],
      },
    });
    assert.deepEqual(validate(content, { runs: 0 }).errors, []);
  });

  it('rejects unknown speakers, bad wheels and shared slots', () => {
    const content = contentFrom(`
      game: me3
      storylets:
        - id: me3.x.order
          scene:
            conversation:
              with: tali
              lines: [{tali: One.}, {tali: Two.}, {garrus: Three.}]
              replies: {a: {wheel: up, paraphrase: P, line: L, answer: A}}
        - id: me3.x.even
          scene:
            conversation:
              with: tali
              lines: [{tali: One.}, {shepard: Two.}]
              replies:
                a: {wheel: agree, paraphrase: P, line: L, answer: A}
                b: {wheel: agree, paraphrase: P, line: L, answer: ' '}
        - id: me3.x.both
          scene: {email: {title: Hi, body: Yo}, conversation: {}}
    `);
    const msgs = content.errors.join('\n');
    assert.match(
      msgs,
      /me3\.x\.order: scene conversation: line 3 must be \{<speaker>: \.\.\.\} with an optional to: and if:, the speakers being tali, shepard/,
    );
    assert.match(msgs, /me3\.x\.order: scene conversation: reply a: wheel must be/);
    assert.doesNotMatch(msgs, /me3\.x\.order: scene conversation: line [12]/);
    assert.match(msgs, /me3\.x\.even: scene conversation: two replies share a wheel slot/);
    assert.match(msgs, /me3\.x\.even: scene conversation: reply b: answer must be non-empty text/);
    assert.match(msgs, /me3\.x\.both: a scene is an email or a conversation, not both/);
  });

  it('loads speakers, and lines in any order with to:', () => {
    const content = contentFrom(`
      game: me3
      vars:
        me3.squad.garrus.in_party: {ref: me3.bool.17681, path: 'me3:Utility.Henchmen.In_Party.Garrus'}
      storylets:
        - id: me3.x.three
          requires: 'me3.squad.garrus.in_party'
          choices: [{id: a}]
          scene:
            conversation:
              with: tali
              speakers:
                garrus: {party: me3.squad.garrus.in_party}
                guard: {existing: cit_guard_01}
                voice: voice
              lines:
                - shepard: First.
                - shepard: Second.
                - {garrus: To Tali., to: tali}
                - tali: To Shepard.
                - {voice: To Garrus., to: garrus}
              replies: {a: {wheel: agree, paraphrase: P, line: L, answer: A}}
    `);
    assert.deepEqual(content.errors, []);
    const scene = content.storylets.get('me3.x.three')!.scene!;
    assert.ok('conversation' in scene);
    assert.deepEqual(scene.conversation.speakers, [
      { name: 'garrus', binding: 'party', target: 'me3.squad.garrus.in_party' },
      { name: 'guard', binding: 'existing', target: 'cit_guard_01' },
      { name: 'voice', binding: 'voice', target: null },
    ]);
    assert.deepEqual(
      scene.conversation.lines.flatMap((st) => variantsOf(st).map((l) => [l.speaker, l.to])),
      [
        ['shepard', null],
        ['shepard', null],
        ['garrus', 'owner'],
        ['owner', null],
        ['voice', 'garrus'],
      ],
    );
    assert.deepEqual(validate(content, { runs: 0 }).errors, []);
  });

  it('rejects bad speakers and bad to:', () => {
    const content = contentFrom(`
      game: me3
      storylets:
        - id: me3.x.bad
          choices: [{id: a}]
          scene:
            conversation:
              with: tali
              speakers:
                then: voice
                tali: voice
                guard: {existing: 'not a tag'}
                ghost: {pawn: x}
                kal: voice
              lines:
                - {shepard: Hi., to: tali}
                - {kal: Me., to: kal}
                - {tali: You., to: nobody}
              replies: {a: {wheel: agree, paraphrase: P, line: L, answer: A}}
    `);
    const msgs = content.errors.join('\n');
    assert.match(msgs, /speakers: then: a speaker's name is in lower case, and isn't the owner's/);
    assert.match(msgs, /speakers: tali: a speaker's name/);
    assert.match(msgs, /speakers: guard: existing: not a tag isn't an actor tag/);
    assert.match(
      msgs,
      /speakers: ghost must be voice, \{party: <in-party variable>\} or \{existing: <actor tag>\}/,
    );
    assert.match(msgs, /line 1: Shepard's lines are spoken to the owner, so they take no to:/);
    assert.match(msgs, /line 2: a line can't be spoken to its own speaker/);
    assert.match(msgs, /line 3: to: must be one of tali, shepard, kal/);
  });

  it('needs a party speaker in the party, and in the requires', () => {
    const party = (requires: string, target = 'me3.squad.garrus.in_party'): string =>
      validate(
        contentFrom(`
          game: me3
          vars:
            me3.squad.garrus.in_party: {ref: me3.bool.17681, path: 'me3:Utility.Henchmen.In_Party.Garrus'}
            me3.x.met: {ref: me3.bool.1}
          conditions:
            me3.x.ready: {code: 'me3.x.met && me3.squad.garrus.in_party'}
          storylets:
            - id: me3.x.party
              requires: '${requires}'
              choices: [{id: a}]
              scene:
                conversation:
                  with: tali
                  speakers: {garrus: {party: ${target}}}
                  lines: [{garrus: Hi.}]
                  replies: {a: {wheel: agree, paraphrase: P, line: L, answer: A}}
        `),
        { runs: 0 },
      ).errors.join('\n');
    assert.doesNotMatch(party('me3.x.ready'), /party:/);
    assert.match(
      party('me3.x.met'),
      /party: me3.squad.garrus.in_party must be one of the storylet's requires/,
    );
    assert.match(
      party('me3.x.met || me3.squad.garrus.in_party'),
      /must be one of the storylet's requires, joined with &&/,
    );
    assert.match(
      party('me3.x.met', 'me3.x.met'),
      /party: me3.x.met must be a me3 bool bound to Utility.Henchmen.In_Party/,
    );
  });

  it('may be in ME2, but not ME1', () => {
    const errs = (game: string): string =>
      validate(
        contentFrom(
          talk().replace('game: me3', `game: ${game}`).replace('me3.x.talk', `${game}.x.talk`),
        ),
        { runs: 0 },
      ).errors.join('\n');
    assert.doesNotMatch(errs('me2'), /conversation scenes are for/);
    assert.match(errs('me1'), /conversation scenes are for ME2 and ME3/);
  });

  it('plays once, from the player, with a reply for each choice', () => {
    const errs = (extra: string, replies?: string): string =>
      validate(contentFrom(talk(extra, replies)), { runs: 0 }).errors.join('\n');
    assert.match(errs('repeatable: true'), /a conversation plays once/);
    assert.match(errs('trigger: auto'), /needs trigger: player/);
    assert.match(
      errs('', 'b: {wheel: agree, paraphrase: P, line: L, answer: A}'),
      /replies \(b\) must be the storylet's choices \(a\)/,
    );
  });
});

describe('TLK ids', () => {
  it('must stay below 2^27', () => {
    const bad = contentFrom(`
      mod_ids:
        me3: {state: [30000, 30099], cond: [9000, 9099], trans: [9000, 9099], tlk: [1612500000, 1612500099]}
    `);
    assert.match(bad.errors.join('\n'), /tlk ids must be below 134217728/);
    assert.equal(bad.modRanges.get('me3')!.tlk, null);
  });
});
