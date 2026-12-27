import type {
  AiProvider,
  ImageEditRequest,
  RoomEvalCandidate,
  RoomEvalCase,
} from '@tatva/contracts';
import { ADAPTER_FEATURES } from './adapters';
import { AnthropicAdapter } from './anthropic';
import { GeminiAdapter, GEMINI_ADAPTER, geminiPriceRecorded } from './gemini';
import { OpenAiImageAdapter, OPENAI_IMAGE_ADAPTER, openAiImagePriceRecorded } from './openai-image';

/**
 * AI-11 (FR-2): checks the candidate matrix against this repository's own registry and price
 * tables, and estimates what a run would cost. It calls no provider: the adapters below are built
 * with no real key and a fetch that refuses, and only their `estimate()` is used.
 */

const noCalls = () => Promise.reject(new Error('an estimate never calls a provider'));

function estimator(provider: string): AiProvider | null {
  if (provider === GEMINI_ADAPTER) return new GeminiAdapter('estimate-only', noCalls);
  if (provider === OPENAI_IMAGE_ADAPTER) return new OpenAiImageAdapter('estimate-only', noCalls);
  return null;
}

function priceRecorded(c: RoomEvalCandidate): boolean {
  if (!c.model_id) return false;
  if (c.provider === GEMINI_ADAPTER) return geminiPriceRecorded(c.model_id, c.long_edge);
  if (c.provider === OPENAI_IMAGE_ADAPTER) return openAiImagePriceRecorded(c.model_id);
  return false;
}

/**
 * Why a candidate cannot run, in words; empty when it can. A candidate whose model or price is not
 * recorded stays in the matrix, but its cost is unknown, so a run of it cannot be bounded.
 */
export function candidateProblems(c: RoomEvalCandidate): string[] {
  const features = ADAPTER_FEATURES[c.provider];
  if (!features) return [`no adapter named ${c.provider} exists in this repository`];
  const out: string[] = [];
  if (!features.ops.includes('editImage')) out.push(`${c.provider} makes no pictures`);
  if (features.trains_on_inputs) out.push(`${c.provider} may train on what it is sent`);
  if (c.long_edge > features.max_long_edge)
    out.push(`${c.provider} makes at most ${features.max_long_edge} px, ${c.long_edge} asked`);
  if (c.quality && !features.options?.includes('quality'))
    out.push(`${c.provider} has no quality setting`);
  if (!c.model_id) out.push('the model is unknown: the registry does not record it');
  else if (!priceRecorded(c))
    out.push(`the price of ${c.model_id} at ${c.long_edge} px is unknown: no price table lists it`);
  return out;
}

export interface CandidateEstimate {
  candidate: RoomEvalCandidate;
  problems: string[];
  cases: number;
  /** Paise for every picture once, or null when the model or price is unknown. */
  images_paise: number | null;
  /** Paise for the judge once per case (Claude, optional); 0 when it is left out. */
  judge_paise: number;
  /** Paise at most: every picture and every judge call tried twice, as the harness may. */
  most_paise: number | null;
  /** The price line used, from the adapter. */
  basis: string | null;
}

const FILE = {
  file_id: '00000000-0000-4000-8000-000000000012',
  url: 'estimate',
  mime: 'image/png' as const,
  sha256: '0'.repeat(64),
};

/** The size a case is sent at when it is not known before the run: a 4:3 photo. */
const SENT = { width: 1200, height: 900 };

function requestFor(c: RoomEvalCandidate, model: string, kase: RoomEvalCase): ImageEditRequest {
  const features = ADAPTER_FEATURES[c.provider]!;
  const refs = kase.kind === 'redesign' ? (kase.references ?? []).slice(0, features.max_refs) : [];
  return {
    capability: kase.kind === 'edit' ? 'room_edit' : 'room_redesign',
    model_id: model,
    prompt_version: 'c4',
    // The longest instruction the harness sends.
    instruction: 'x'.repeat(4000),
    images: [
      { ...FILE, ...SENT, role: kase.kind === 'edit' ? 'base' : 'room' },
      ...refs.map(() => ({ ...FILE, ...SENT, role: 'reference_style' as const })),
    ],
    concepts: 1,
    output: { long_edge: c.long_edge },
    ...(c.quality ? { options: { quality: c.quality } } : {}),
    ...(kase.kind === 'edit' && features.mask !== 'none' ? { mask: { ...FILE, ...SENT } } : {}),
  };
}

/** What one candidate would cost over these cases, from the recorded price lines. Calls nothing. */
export function estimateCandidate(
  c: RoomEvalCandidate,
  cases: readonly RoomEvalCase[],
  judge: { model_id: string; system: string } | null = null,
): CandidateEstimate {
  const problems = candidateProblems(c);
  const adapter = estimator(c.provider);
  const known = adapter !== null && c.model_id !== null && priceRecorded(c);
  const lines = known
    ? cases.map((k) => adapter.estimate('editImage', requestFor(c, c.model_id!, k)))
    : [];
  const images = known ? lines.reduce((n, l) => n + l.paise, 0) : null;
  const judgePaise = judge
    ? cases.length *
      new AnthropicAdapter('estimate-only', noCalls).estimate('analyseImage', {
        capability: 'room_check',
        model_id: judge.model_id,
        prompt_version: 'j1',
        system: judge.system,
        user_text: 'x'.repeat(400),
        images: [],
        schema: {},
        max_output_tokens: 400,
      }).paise
    : 0;
  return {
    candidate: c,
    problems,
    cases: cases.length,
    images_paise: images,
    judge_paise: judgePaise,
    most_paise: images === null ? null : (images + judgePaise) * 2,
    basis: lines[0]?.basis ?? null,
  };
}
