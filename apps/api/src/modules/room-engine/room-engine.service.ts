import { Inject, Injectable } from '@nestjs/common';
import {
  RoomCheckDone,
  QuoteCheckResult,
  RoomDesigns,
  RoomDrawingDone,
  RoomLiveDone,
  RoomShareContent,
  RoomStepDone,
  type QuoteCheckAsk,
  type RoomCheck,
  type RoomDesignsAsk,
  type RoomDrawingAsk,
  type RoomLiveAsk,
  type RoomShareAsk,
  type RoomStep,
} from '@tatva/contracts';
import { z } from 'zod';
import { ApiError } from '../../common/errors/api-error';
import { ENV, type Env } from '../../config/env';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';

const TIMEOUT_MS = 25_000;
const away = () => new ApiError('SERVICE_UNAVAILABLE', { service: 'room_engine' });

/** The parts of a design whose colour a person is shown, in this order, and what they are called. */
const COLOUR_OF: Record<string, string> = {
  wall: 'Walls',
  'head wall': 'Wall behind the bed',
  dado: 'Lower walls',
  made: 'Made pieces',
  quilt: 'Bed cover',
  curtain: 'Curtains',
  rug: 'Rug',
  cushion: 'Cushions',
};
const D = RoomDesigns.shape.designs.element.shape;
const Piece = D.pieces.unwrap().element;
/** What a page needs of the service's answer. Anything else in it is left behind here. */
const Designed = z.object({
  designs: z.array(
    z.object({
      title: D.title,
      idea: D.idea,
      colours: z.array(z.object(D.colours.element.shape)),
      materials: z.array(z.object(D.materials.element.shape)),
      decisions: z.array(z.object(D.reasons.element.shape)),
      light: z.array(z.object(D.light.element.shape)),
      weak: D.weak,
      open: RoomDesigns.shape.open,
    }),
  ),
  previews: z.array(z.base64()),
  furnished: z
    .object({
      designs: z.array(
        z.object({
          pieces: z.array(
            z.object({
              what: Piece.shape.what,
              size_mm: Piece.shape.size_mm,
              use: Piece.shape.why,
            }),
          ),
        }),
      ),
      directions: z.array(
        z.object({ points: z.array(z.object({ topic: z.string(), says: z.array(z.string()) })) }),
      ),
    })
    .optional(),
});
/** What is done to the room itself, under the names a person is shown. */
const SURFACE_OF: Record<string, string> = {
  Walls: 'Wall behind the bed',
  Ceiling: 'Ceiling',
  'Lights and fan': 'Fan and other light',
};

/** The furniture and the room itself of one design. What the service remembers stays behind. */
function furnishedOf(f: z.infer<typeof Designed>['furnished'], i: number) {
  const pieces = f?.designs[i]?.pieces ?? [];
  const own = new Set(pieces.map((p) => p.what.toLowerCase()));
  return {
    pieces: pieces.map(({ what, size_mm, use }) => ({ what, size_mm, why: use })),
    surfaces: Object.entries(SURFACE_OF).flatMap(([topic, where]) => {
      // A lamp that is one of the pieces is not said twice.
      const says = (f?.directions[i]?.points.find((p) => p.topic === topic)?.says ?? []).filter(
        (s) => !own.has(s.toLowerCase()),
      );
      return says.length ? [{ where, what: says.join('. ').slice(0, 400) }] : [];
    }),
  };
}

/**
 * Tatva's side of the room service. It knows the shape of a request and an
 * answer, and nothing about how a room is worked out.
 */
@Injectable()
export class RoomEngineService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly flags: FeatureFlagsService,
    private readonly settings: SettingsService,
  ) {}

  async step(body: RoomStep): Promise<RoomStepDone> {
    // A look has a switch of its own.
    if (body.job.do === 'look') await this.flags.assertOn('lab_room_looks');
    return this.ask('room', body, RoomStepDone);
  }

  /** What to ask the model about a message, and what its answer comes to. */
  live(body: RoomLiveAsk): Promise<RoomLiveDone> {
    return this.ask('live', body, RoomLiveDone);
  }

  drawing(body: RoomDrawingAsk): Promise<RoomDrawingDone> {
    return this.ask('drawing', body, RoomDrawingDone);
  }

  /** Three designs for the look of the room. The same ask gets the same ones, so none is kept. */
  async designs({ round, furnish, ...ask }: RoomDesignsAsk): Promise<RoomDesigns> {
    await this.flags.assertOn('lab_room_designs');
    if (furnish) await this.flags.assertOn('lab_room_furnish');
    const { designs, previews, furnished } = await this.ask(
      'design',
      {
        ...ask,
        seed: `round-${round}`,
        previews: true,
        // Nothing is remembered between asks, so the service learns nothing about anybody.
        ...(furnish && { furnish: { shell: true, at: new Date().toISOString() } }),
      },
      Designed,
    );
    return {
      designs: designs.map(({ title, idea, colours, materials, decisions, light, weak }, i) => ({
        title,
        idea,
        colours: Object.entries(COLOUR_OF).flatMap(([part, where]) => {
          const c = colours.find((x) => x.where === part);
          return c ? [{ ...c, where }] : [];
        }),
        materials,
        reasons: decisions,
        light,
        weak,
        drawing: previews[i] ?? null,
        ...(furnish && furnishedOf(furnished, i)),
      })),
      open: [...new Set(designs.flatMap((d) => d.open))],
      ...((await this.picturesForAll()) && { pictures: true as const }),
    };
  }

  private async picturesForAll(): Promise<boolean> {
    const { key, schema } = SETTING.aiRoomPictures;
    return (
      (await this.flags.isOn('lab_room_picture')) &&
      (await this.settings.getOptional(key, schema))?.open_to === 'everyone'
    );
  }

  /** Which of these designs are not what their plans say they are. The caller checked its switch. */
  async wrong(versions: RoomCheck['versions']): Promise<RoomCheckDone['wrong']> {
    if (!versions.length) return [];
    return (await this.send('check', { versions }, RoomCheckDone)).wrong;
  }

  /** What somebody reads of this design when it is shared. */
  share(body: RoomShareAsk): Promise<RoomShareContent> {
    return this.ask('share', body, RoomShareContent);
  }

  /** A quotation beside this design. */
  quote(body: QuoteCheckAsk): Promise<QuoteCheckResult> {
    return this.ask('quote', body, QuoteCheckResult);
  }

  private async ask<T>(what: string, body: object, shape: z.ZodType<T>): Promise<T> {
    // A person's own room, or a client's room in a firm's job.
    if (!(await this.flags.isOn('lab_client_rooms'))) await this.flags.assertOn('lab_room_page');
    return this.send(what, body, shape);
  }

  /** Asks with the key. Whoever calls has checked the person and the switches. */
  async send<T>(what: string, body: object, shape: z.ZodType<T>): Promise<T> {
    const { ROOM_ENGINE_URL: url, ROOM_ENGINE_KEY: key } = this.env;
    if (!url || !key) throw away();
    let answer: unknown;
    try {
      const res = await fetch(`${url}/v1/${what}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(String(res.status));
      answer = await res.json();
    } catch {
      throw away();
    }
    const done = shape.safeParse(answer);
    if (!done.success) throw away();
    return done.data;
  }
}
