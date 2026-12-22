import type { EnquiryLookInput } from '@tatva/contracts';
import { useLocalSearchParams } from 'expo-router';
import { EnquiryScreen } from '@/components/messaging/EnquiryScreen';

/**
 * M-03 Start an enquiry for one professional (D-P9-25, D-P9-63: by slug, as the profile links).
 * `from=idea&idea={id}` marks an enquiry started on C-02 (D-A2-05, D-A2-13),
 * `from=studio&design={id}` one started on ST-02 (TC-2, D-TC-16), and `from=look` one started on
 * the look screen (INT-03): ids only, never text.
 */
export default function NewEnquiry() {
  const { slug, from, idea, design, source, image, styles } = useLocalSearchParams<{
    slug: string;
    from?: string;
    idea?: string;
    design?: string;
    source?: string;
    image?: string;
    styles?: string;
  }>();
  const isId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/.test(v);
  const ideaId = from === 'idea' && isId(idea) ? idea : null;
  const designId = from === 'studio' && isId(design) ? design : null;
  const styleIds = (styles ?? '').split(',').filter(isId).slice(0, 5);
  const look: EnquiryLookInput | null =
    from === 'look' && (source === 'board' || source === 'idea' || source === 'concept')
      ? {
          source,
          ...(isId(image) ? { portfolio_image_id: image } : {}),
          ...(styleIds.length ? { style_ids: styleIds } : {}),
        }
      : null;
  return (
    <EnquiryScreen
      slug={String(slug ?? '')}
      fromIdea={ideaId}
      fromDesign={designId}
      fromLook={look?.portfolio_image_id || look?.style_ids ? look : null}
    />
  );
}
