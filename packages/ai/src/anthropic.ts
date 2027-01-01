import { fxBasis, inrPerUsd } from './fx';
import Anthropic from '@anthropic-ai/sdk';
import {
  AiProviderError,
  type AiOperation,
  type AiProvider,
  type CostEstimate,
  type ImageEditRequest,
  type ImageResult,
  type ProviderFeatures,
  type ProviderSafety,
  type SegmentRequest,
  type StructuredRequest,
  type StructuredResult,
} from '@tatva/contracts';
import { safeFetch, statusError, type FetchLike } from './http';
import { nativeSchemaCapabilities, toStrictSchema, UnsupportedSchemaError } from './strict-schema';

/**
 * EC-009a (Claude): the first real adapter. Text and image understanding through the Anthropic
 * Messages API (`room_analysis`, `design_brief`, `moodboard`, the assistant, the plan and pro
 * capabilities). Claude does not make images, so `editImage` (`room_redesign`, `plan_render`) is
 * refused and those routes stay on another provider. Every call goes through `safeFetch` (21/04
 * section 6.3): the SDK's own fetch is replaced, retries are off (J-30 owns retry and failover), and
 * errors leave as `AiProviderError` kinds, never provider text.
 */
export const ANTHROPIC_ADAPTER = 'anthropic';
/**
 * The same Claude, paid by a second organization with a key of its own, so that live Tatva AI for
 * testers can never draw on the credit the running app depends on.
 */
export const ANTHROPIC_TESTERS_ADAPTER = 'anthropic-testers';

/**
 * AI3-01: routes (`ai.routes`) always name the model; there is no hidden default for live traffic.
 * `ANTHROPIC_HEALTH_MODEL` is the model the provider check looks up (the one every seeded route uses).
 * `ANTHROPIC_PRICE_FALLBACK_MODEL` prices a model missing from the price table at the dearest line,
 * so the monthly envelope stays an upper estimate.
 */
export const ANTHROPIC_HEALTH_MODEL = 'claude-sonnet-5-5';
export const ANTHROPIC_PRICE_FALLBACK_MODEL = 'claude-opus-5-5';

const BASE_URL = 'https://api.anthropic.com';

export const ANTHROPIC_SAFETY: ProviderSafety = {
  baseUrls: [`${BASE_URL}/`],
  followRedirects: false,
  maxResponseBytes: 4 * 1024 * 1024,
  timeoutMs: 120_000,
  allowLoopbackHttp: false,
  redaction: 'ids_tokens_cost_latency_only',
};

/**
 * ARD 03B (D-ARD-08): text and image understanding only. Up to 4 images per request (the
 * `StructuredRequest` maximum). Anthropic's Commercial Terms, read 23 Nov 2026: "Anthropic may not
 * train models on Customer Content from Services."
 */
export const ANTHROPIC_FEATURES: ProviderFeatures = {
  ops: ['analyseImage', 'generateText'],
  mask: 'none',
  seed: false,
  max_refs: 4,
  aspects: [],
  max_long_edge: 0,
  n_per_call: 1,
  trains_on_inputs: false,
  terms_source:
    'https://www.anthropic.com/legal/commercial-terms (section B: no training on Customer Content)',
  terms_read: '2026-11-23',
};

/**
 * Price lines (USD per million tokens) from the Anthropic pricing page, read 27 Dec 2026, converted at
 * 95.71 rupees per US dollar (the rate in the Year-1 Technology Budget v2.0). Estimates only; the
 * provider's invoice is the record. A model not listed is estimated at the Opus 5.5 line.
 */
interface Price {
  input: number;
  output: number;
  /** Reading kept input again. Without a line of its own it counts as new input. */
  cached?: number;
}
const PRICES: Readonly<Record<string, Price>> = {
  'claude-opus-5-6': { input: 4, output: 20, cached: 0.2 },
  'claude-opus-5-5': { input: 4, output: 20, cached: 0.2 },
  'claude-sonnet-5-6': { input: 2, output: 10, cached: 0.1 },
  'claude-sonnet-5-5': { input: 2, output: 10, cached: 0.1 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5 },
};
/** Models that have no backup of the provider's own for a declined request. */
const NO_BACKUP = /^claude-haiku-/;
/** Room for adaptive thinking on top of the visible answer (thinking counts against `max_tokens`). */
const THINKING_HEADROOM = 8000;
/** A five-minute cache write costs 1.25 times an input token. */
const CACHE_WRITE_FACTOR = 1.25;

type Block = Anthropic.Beta.BetaContentBlockParam;

function requestUrl(input: string | URL | Request): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

/** The SDK's fetch, routed through the safety layer. */
export function anthropicFetch(safety: ProviderSafety, fetchImpl: FetchLike = fetch) {
  return async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const res = await safeFetch(requestUrl(input), init ?? {}, safety, fetchImpl);
    return new Response(res.body as BodyInit, { status: res.status, headers: res.headers });
  };
}

/** Finds the `AiProviderError` the safety layer threw, wherever the SDK wrapped it. */
function providerCause(err: unknown): AiProviderError | undefined {
  let at: unknown = err;
  for (let i = 0; i < 5 && at; i++) {
    if (at instanceof AiProviderError) return at;
    at = (at as { cause?: unknown }).cause;
  }
  return undefined;
}

/** Maps any failure to an `AiProviderError` kind (no provider text leaves the adapter). */
export function toProviderError(err: unknown): AiProviderError {
  const cause = providerCause(err);
  if (cause) return cause;
  if (err instanceof Anthropic.APIConnectionTimeoutError)
    return new AiProviderError('timeout', 'provider_timeout');
  if (err instanceof Anthropic.RateLimitError)
    return new AiProviderError('rate_limited', 'provider_429');
  if (err instanceof Anthropic.APIError) {
    const status: number = typeof err.status === 'number' ? err.status : 0;
    if (status === 529 || status >= 500)
      return new AiProviderError('unavailable', `provider_${status}`);
    // ARD 03B (debt 6): 400 about the image is input_rejected, other 400, 404 and 422 bad_request,
    // 401 and 403 refused, 402 unavailable, 413 oversize. The SDK's message is matched, never kept.
    return (
      statusError(status, err.message) ?? new AiProviderError('bad_request', `provider_${status}`)
    );
  }
  if (err instanceof Anthropic.APIConnectionError)
    return new AiProviderError('unavailable', 'network');
  return new AiProviderError('unavailable', 'unknown');
}

/** The JSON object in a reply (a fenced block or bare), or `malformed`. */
export function parseJsonReply(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const body = (fenced?.[1] ?? text).trim();
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) throw new AiProviderError('malformed', 'no_json');
  try {
    return JSON.parse(body.slice(start, end + 1)) as unknown;
  } catch {
    throw new AiProviderError('malformed', 'invalid_json');
  }
}

/** Legacy mode: the schema travels inside the system prompt and the reply is scraped for JSON. */
function systemPrompt(req: StructuredRequest): string {
  return [
    req.system,
    'Answer with one JSON object only, with no text before or after it.',
    `The object must match this JSON schema:\n${JSON.stringify(req.schema)}`,
  ].join('\n\n');
}

/** Native mode: the API enforces the schema, so the system prompt carries only the instructions. */
function nativeSystemPrompt(req: StructuredRequest): string {
  return [req.system, 'Answer with one JSON object that follows the response format.'].join('\n\n');
}

/** Options for the adapter (AI3-01). */
export interface AnthropicOptions {
  /** `ANTHROPIC_NATIVE_SCHEMA`: capabilities that use native structured output (default none). */
  nativeSchema?: string | undefined;
  /** The account this key belongs to (`ANTHROPIC_TESTERS_ADAPTER`), `anthropic` when left out. */
  name?: string | undefined;
}

function userContent(req: StructuredRequest): Block[] {
  const images: Block[] = req.images.map((img) => ({
    type: 'image',
    source: { type: 'url', url: img.url },
  }));
  return [...images, { type: 'text', text: req.user_text.length > 0 ? req.user_text : '-' }];
}

/** The price line of a model; a dated name (`claude-sonnet-5-5-20261101`) reads the same line. */
function priceOf(modelId: string): Price {
  return PRICES[modelId.replace(/-\d{8}$/, '')] ?? PRICES[ANTHROPIC_PRICE_FALLBACK_MODEL]!;
}

function usdOf(modelId: string, tokensIn: number, tokensOut: number): number {
  const price = priceOf(modelId);
  return (tokensIn * price.input + tokensOut * price.output) / 1_000_000;
}

const toPaise = (usd: number): number => Math.ceil(usd * inrPerUsd() * 100);

/** What a number of tokens costs in paise at the listed price. */
export function anthropicPaise(modelId: string, tokensIn: number, tokensOut: number): number {
  return toPaise(usdOf(modelId, tokensIn, tokensOut));
}

/** The token counts of an answer that carry a price. */
export interface AnthropicUsage {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  iterations?: readonly (Omit<AnthropicUsage, 'iterations'> & { model?: string | null })[] | null;
}

/**
 * What an answered call cost, from the tokens the API reported; undefined when it reported none.
 * `output_tokens` already includes thinking. After a server-side fallback the top-level counts cover
 * only the attempt that answered, so every entry of `iterations` is priced at its own model. A
 * declined attempt is counted even where it may not be billed: this figure feeds the caps, so it leans
 * high. A model with no price line of its own is
 * read at the Opus 5.5 line, so a dearer backup model would be recorded too low.
 */
export function anthropicBilledPaise(
  requestedModel: string,
  answeredModel: string,
  usage: AnthropicUsage,
): number | undefined {
  const usd = (model: string, u: Omit<AnthropicUsage, 'iterations'>) =>
    usdOf(
      model,
      u.input_tokens + (u.cache_creation_input_tokens ?? 0) * CACHE_WRITE_FACTOR,
      u.output_tokens,
    ) +
    ((u.cache_read_input_tokens ?? 0) * (priceOf(model).cached ?? priceOf(model).input)) /
      1_000_000;
  const answer = usd(answeredModel, usage);
  const attempts = (usage.iterations ?? []).reduce(
    (sum, it) => sum + usd(it.model ?? requestedModel, it),
    0,
  );
  const total = Math.max(answer, attempts);
  return total > 0 ? toPaise(total) : undefined;
}

export class AnthropicAdapter implements AiProvider {
  readonly name: string;
  readonly safety = ANTHROPIC_SAFETY;
  readonly features = ANTHROPIC_FEATURES;
  private readonly client: Anthropic;
  private readonly native: ReadonlySet<string> | 'all';
  /**
   * `capability@prompt_version` pairs the API refused in native mode (for example "The compiled
   * grammar is too large", seen for plan_edit p2 on staging, 27 Nov 2026). They stay on the legacy
   * mode for the life of the process, so a refused schema costs one extra call, not one per run.
   */
  private readonly nativeRefused = new Set<string>();

  constructor(apiKey: string, fetchImpl: FetchLike = fetch, options: AnthropicOptions = {}) {
    this.name = options.name ?? ANTHROPIC_ADAPTER;
    this.native = nativeSchemaCapabilities(options.nativeSchema);
    this.client = new Anthropic({
      apiKey,
      baseURL: BASE_URL,
      maxRetries: 0,
      timeout: ANTHROPIC_SAFETY.timeoutMs,
      fetch: anthropicFetch(ANTHROPIC_SAFETY, fetchImpl),
    });
  }

  analyseImage(req: StructuredRequest): Promise<StructuredResult> {
    return this.structured(req);
  }

  generateText(req: StructuredRequest): Promise<StructuredResult> {
    return this.structured(req);
  }

  editImage(_req: ImageEditRequest): Promise<ImageResult> {
    return Promise.reject(new AiProviderError('refused', 'unsupported_operation'));
  }

  /** Whether this capability uses native structured output (AI3-01, gated per capability). */
  usesNativeSchema(capability: string): boolean {
    return this.native === 'all' || this.native.has(capability);
  }

  private async structured(req: StructuredRequest): Promise<StructuredResult> {
    const refusedKey = `${req.capability}@${req.prompt_version}`;
    if (this.usesNativeSchema(req.capability) && !this.nativeRefused.has(refusedKey)) {
      let schema: Record<string, unknown> | undefined;
      try {
        schema = toStrictSchema(req.schema);
      } catch (err) {
        if (!(err instanceof UnsupportedSchemaError)) throw err;
      }
      if (schema) {
        try {
          return await this.call(req, schema);
        } catch (err) {
          // A 400 in native mode is most likely the schema; the legacy mode is retried once.
          if (!(err instanceof AiProviderError) || err.kind !== 'bad_request') throw err;
          this.nativeRefused.add(refusedKey);
        }
      }
    }
    return this.call(req, undefined);
  }

  private async call(
    req: StructuredRequest,
    nativeSchema: Record<string, unknown> | undefined,
  ): Promise<StructuredResult> {
    const started = Date.now();
    const system = nativeSchema ? nativeSystemPrompt(req) : systemPrompt(req);
    let message: Anthropic.Beta.BetaMessage;
    try {
      message = await this.client.beta.messages.create({
        model: req.model_id,
        max_tokens: req.max_output_tokens + THINKING_HEADROOM,
        ...(NO_BACKUP.test(req.model_id)
          ? {}
          : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }),
        output_config: nativeSchema
          ? { effort: 'medium', format: { type: 'json_schema', schema: nativeSchema } }
          : { effort: 'medium' },
        system: req.reuse_system
          ? [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }]
          : system,
        messages: [{ role: 'user', content: userContent(req) }],
      } as Anthropic.Beta.MessageCreateParamsNonStreaming);
    } catch (err) {
      throw toProviderError(err);
    }
    if (message.stop_reason === 'refusal') throw new AiProviderError('policy', 'provider_refusal');
    if (message.stop_reason === 'max_tokens') throw new AiProviderError('malformed', 'truncated');
    const text = message.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('');
    const billed = anthropicBilledPaise(req.model_id, message.model, message.usage);
    return {
      output: parseJsonReply(text),
      usage: {
        tokens_in:
          message.usage.input_tokens +
          (message.usage.cache_read_input_tokens ?? 0) +
          (message.usage.cache_creation_input_tokens ?? 0),
        tokens_out: message.usage.output_tokens,
        images_out: 0,
      },
      provider: this.name,
      model_id: message.model,
      region: 'global',
      latency_ms: Date.now() - started,
      ...(billed === undefined ? {} : { billed_paise: billed }),
    };
  }

  estimate(
    op: AiOperation,
    req: StructuredRequest | ImageEditRequest | SegmentRequest,
  ): CostEstimate {
    if (op === 'editImage' || op === 'segment')
      return { paise: 0, basis: 'anthropic: image editing and segmentation not offered' };
    const r = req as StructuredRequest;
    const price = priceOf(r.model_id);
    // Three bytes a token for text leaves room (English is nearer four letters, and a Hindi letter has
    // three bytes); an image costs about width x height / 750 tokens. The schema is sent as text too.
    const imageTokens = r.images.reduce(
      (n, img) => n + Math.ceil((img.width * img.height) / 750),
      0,
    );
    const text = Buffer.byteLength(r.system + r.user_text + JSON.stringify(r.schema));
    const tokensIn =
      Math.ceil((text / 3) * (r.reuse_system ? CACHE_WRITE_FACTOR : 1)) + imageTokens;
    const tokensOut = r.max_output_tokens + THINKING_HEADROOM;
    return {
      paise: anthropicPaise(r.model_id, tokensIn, tokensOut),
      basis: `anthropic ${r.model_id}: USD ${price.input}/${price.output} per M tokens in/out (pricing page, read 27 Dec 2026) at ${fxBasis()}; upper estimate`,
    };
  }

  async health(): Promise<{ ok: boolean; latency_ms: number }> {
    const started = Date.now();
    try {
      await this.client.models.retrieve(ANTHROPIC_HEALTH_MODEL);
      return { ok: true, latency_ms: Date.now() - started };
    } catch {
      return { ok: false, latency_ms: Date.now() - started };
    }
  }
}
