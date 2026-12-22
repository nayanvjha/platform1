import { EnquiryLookInput, type LookResults } from '@tatva/contracts';
import { profilePath } from './seo';

/**
 * INT-03 FR-6 and FR-7 on the web: the look an enquiry starts from, carried in the page address as
 * ids only (never text, an area or a pincode), so signing in on the way does not lose it.
 */
type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (typeof v === 'string' && v ? v : undefined);

export function enquireHref(slug: string, look?: EnquiryLookInput | null): string {
  const path = `${profilePath(slug)}/enquire`;
  if (!look) return path;
  const q = new URLSearchParams({ look: look.source });
  if (look.portfolio_image_id) q.set('image', look.portfolio_image_id);
  if (look.style_ids?.length) q.set('styles', look.style_ids.join(','));
  return `${path}?${q.toString()}`;
}

/** The look in an address, or null when there is none or it names nothing. */
export function lookFrom(params: Params): EnquiryLookInput | null {
  const styles = one(params.styles)?.split(',');
  const image = one(params.image);
  const read = EnquiryLookInput.safeParse({
    source: one(params.look),
    ...(image ? { portfolio_image_id: image } : {}),
    ...(styles ? { style_ids: styles } : {}),
  });
  return read.success && (image || styles) ? read.data : null;
}

/** What an answer on the look page would send: its photo and the styles in use. */
export function lookOf(
  source: EnquiryLookInput['source'],
  data: Pick<LookResults, 'look_image' | 'applied'>,
): EnquiryLookInput | null {
  const styles = data.applied.styles.map((s) => s.id);
  if (!data.look_image && styles.length === 0) return null;
  return {
    source,
    ...(data.look_image ? { portfolio_image_id: data.look_image.image_id } : {}),
    ...(styles.length ? { style_ids: styles } : {}),
  };
}
