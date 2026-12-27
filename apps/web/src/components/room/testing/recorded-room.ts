import type { QuoteCheckResult, QuoteLineIn, RoomShareContent, room } from '@tatva/contracts';
import looked from '../../../../../../packages/core/testing/bedroom-look.json';
import steps from '../../../../../../packages/core/testing/bedroom-steps.json';

/**
 * One example room and its steps, as Tatva's server answered them. It stands in for the server in
 * tests of the pages and works nothing out: any change asked for is the one that was recorded.
 */
const start = steps.start as unknown as room.RoomDone;
const change = steps.change as unknown as room.RoomDone;
const accepted = steps.accepted as unknown as room.RoomDone;
const look = looked as unknown as Pick<room.RoomDone, 'reply'> & {
  proposal: room.Proposal;
  proposal_options: room.Project['proposal_options'];
  version: room.Version;
};
export const recordedDrawing = steps.drawing as unknown as room.RoomDrawing;
export const recordedRoom = (): room.Project => structuredClone(start.project);

export function recordedStep(p: room.Project | null, job: room.RoomJob): Promise<room.RoomDone> {
  const done = (project: room.Project, reply = start.reply) =>
    Promise.resolve(structuredClone({ project, reply }));
  if (!p) return done({ ...start.project, id: crypto.randomUUID() });
  const n = p.versions.length + 1;
  switch (job.do) {
    case 'say':
      return done({ ...p, proposal: change.project.proposal }, change.reply);
    case 'look':
      return done(
        { ...p, proposal: look.proposal, proposal_options: look.proposal_options },
        look.reply,
      );
    case 'accept': {
      const made =
        p.proposal?.id === look.proposal.id ? look.version : accepted.project.versions[1]!;
      return done(
        { ...p, versions: [...p.versions, { ...made, n }], current: n, proposal: null },
        accepted.reply,
      );
    }
    case 'choose': {
      const c = p.concepts.find((x) => x.id === job.id)!;
      const made = { ...p.versions[0]!, n, title: c.name, scene: c.scene, estimate: c.estimate };
      return done({ ...p, versions: [...p.versions, made], current: n, proposal: null });
    }
    case 'open':
      return done({ ...p, current: job.n, proposal: null });
    default:
      return done({ ...p, proposal: null });
  }
}

/** What a professional would read of the recorded room. */
export const recordedShare = (price: boolean, budget: boolean): RoomShareContent => {
  const v = start.project.versions[0]!;
  return {
    title: 'Bedroom, 12 by 14 feet',
    version: v.n,
    pieces: v.estimate.by_piece.map((p) => ({
      piece: p.piece,
      facts: [],
      amount_paise: price ? p.amount_paise : null,
    })),
    total_paise: price ? v.estimate.total_paise : null,
    budget_paise: budget ? 30_000_000 : null,
    not_included: [],
    finish: v.options.finish,
    plan: v.scene,
  };
};

/** An answer to a quotation of two lines, of which the first is for the wardrobe. */
export const recordedQuote = (lines: readonly QuoteLineIn[]): QuoteCheckResult => {
  const of = (thing: 'wardrobe' | 'bed') => lines.filter((l) => l.is?.things.includes(thing));
  const open = lines.filter((l) => !l.is).map((l) => l.id);
  return {
    pieces: (['wardrobe', 'bed'] as const).map((thing) => ({
      piece: thing === 'bed' ? 'Bed' : 'Wardrobe',
      thing,
      state: of(thing).length ? 'named' : open.length ? 'not_sure' : 'missing',
      lines: of(thing).map((l) => l.id),
      facts: [],
      plan_paise: 100,
      quotation_paise: null,
    })),
    extra: lines.filter((l) => l.is?.things.includes('other')).map((l) => l.id),
    not_checked: open,
    guesses: lines
      .filter((l) => !l.is && l.text.startsWith('Wardrobe'))
      .map((l) => ({ line: l.id, is: { things: ['wardrobe'], left_out: false } })),
    look_again: [],
    not_work: [],
    ask_about: [],
  };
};
