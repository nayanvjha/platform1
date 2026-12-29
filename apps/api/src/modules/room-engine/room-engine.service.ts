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
});

/**
 * Tatva's side of the room service. It knows the shape of a request and an
 * answer, and nothing about how a room is worked out.
 */
@Injectable()
export class RoomEngineService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly flags: FeatureFlagsService,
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
  async designs({ round, ...ask }: RoomDesignsAsk): Promise<RoomDesigns> {
    await this.flags.assertOn('lab_room_designs');
    const { designs, previews } = await this.ask(
      'design',
      { ...ask, seed: `round-${round}`, previews: true },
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
      })),
      open: [...new Set(designs.flatMap((d) => d.open))],
    };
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
