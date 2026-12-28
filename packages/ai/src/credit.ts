import {
  AiProviderError,
  type AiCapability,
  type AiCreditRefusal,
  type AiOperation,
  type AiProvider,
} from '@tatva/contracts';
import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * The credit of a provider account (`ai.credits`), minded in one place. The registry wraps every
 * adapter it resolves with `metered`, so no feature can call a provider past its credit, whichever
 * way it was written. The most a call can cost is held before the call and the real cost is written
 * after it. When a credit is used up or over, the call is refused here and nothing is sent.
 */

/** Who a call is made for. Without it a credit for testers pays for nothing. */
export interface AiPayer {
  userId: string;
  runId?: string | undefined;
  /** The project the cost belongs to: its id, never its name. */
  project?: string | undefined;
}
const payer = new AsyncLocalStorage<AiPayer>();
export const paidBy = <T>(who: AiPayer, work: () => Promise<T>): Promise<T> => payer.run(who, work);

/** The provider was not called, so nothing was spent. */
export class CreditRefused extends AiProviderError {
  override name = 'CreditRefused';
  constructor(readonly reason: AiCreditRefusal) {
    super('refused', reason);
  }
}

export interface CreditCall {
  account: string;
  capability: AiCapability;
  model_id: string;
  /** The most it can cost, at the provider's price without tax. */
  most_paise: number;
  payer: AiPayer | undefined;
}
export interface CreditFigures {
  cost_paise: number;
  tokens_in: number;
  tokens_out: number;
  pictures: number;
}
export interface CreditDesk {
  /** Null when this account has no credit of its own, so the call goes on as it always did. */
  hold(call: CreditCall): Promise<{ id: string } | { refused: AiCreditRefusal } | null>;
  settle(id: string, account: string, figures: CreditFigures): Promise<void>;
}

/** Refused by the provider before any work, so not billed. Any other failure may have been. */
const NOT_BILLED = new Set([
  'refused',
  'rate_limited',
  'bad_request',
  'input_rejected',
  'oversize',
]);

type Asked = Parameters<AiProvider['estimate']>[1];
interface Answered {
  billed_paise?: number | undefined;
  usage?: { tokens_in: number; tokens_out: number; images_out: number } | undefined;
}

export function metered(adapter: AiProvider, desk: CreditDesk): AiProvider {
  const paid = async <Q extends Asked, R>(
    op: AiOperation,
    req: Q,
    call: (req: Q) => Promise<R>,
  ): Promise<R> => {
    const most = Math.ceil(Math.max(0, adapter.estimate(op, req).paise));
    const held = await desk.hold({
      account: adapter.name,
      capability: req.capability,
      model_id: 'model_id' in req ? req.model_id : 'unknown',
      most_paise: most,
      payer: payer.getStore(),
    });
    if (!held) return call(req);
    if ('refused' in held) throw new CreditRefused(held.refused);
    // A cost that cannot be written leaves the hold as it is, which counts the call at its most.
    const settle = (f: CreditFigures) =>
      desk.settle(held.id, adapter.name, f).catch(() => undefined);
    let res: R;
    try {
      res = await call(req);
    } catch (err) {
      if (err instanceof AiProviderError && NOT_BILLED.has(err.kind))
        await settle({ cost_paise: 0, tokens_in: 0, tokens_out: 0, pictures: 0 });
      throw err;
    }
    const { billed_paise, usage } = res as Answered;
    await settle({
      cost_paise: billed_paise ?? most,
      tokens_in: usage?.tokens_in ?? 0,
      tokens_out: usage?.tokens_out ?? 0,
      pictures: usage?.images_out ?? 0,
    });
    return res;
  };
  return {
    name: adapter.name,
    safety: adapter.safety,
    features: adapter.features,
    analyseImage: (req) => paid('analyseImage', req, (r) => adapter.analyseImage(r)),
    generateText: (req) => paid('generateText', req, (r) => adapter.generateText(r)),
    editImage: (req) => paid('editImage', req, (r) => adapter.editImage(r)),
    ...(adapter.segment
      ? { segment: (req) => paid('segment', req, (r) => adapter.segment!(r)) }
      : {}),
    ...(adapter.generateImage
      ? { generateImage: (req) => paid('generateImage', req, (r) => adapter.generateImage!(r)) }
      : {}),
    ...(adapter.upscale
      ? { upscale: (req) => paid('upscale', req, (r) => adapter.upscale!(r)) }
      : {}),
    estimate: (op, req) => adapter.estimate(op, req),
    health: () => adapter.health(),
  };
}
