import { ProfessionalExtras as Extras, type ProfessionalProfile } from '@tatva/contracts';
import { PROFESSIONAL_RATE_BASIS_LABEL } from '@tatva/core';
import { Icon } from '@tatva/icons/native';
import { Image, StyleSheet, View } from 'react-native';
import { Text } from '@/components/Text';
import { api } from '@/lib/api';
import { usePublicRead } from '@/lib/discovery';
import { useFailedPhoto } from '@/lib/failed-photo';
import { localised, useLocale } from '@/lib/i18n';
import { rupees } from '@/lib/pro-tools';
import { color, radius, size, space } from '@/theme';
import { firstName } from './copy';

const WORDS = localised({
  en: {
    more: (first: string) => `More about ${first}`,
    qualifications: 'Qualifications',
    prices: 'Typical prices',
    kind: {
      degree: 'Degree',
      diploma: 'Diploma',
      certificate: 'Certificate',
      licence: 'Licence',
      training: 'Training',
    },
    stated: (first: string) => `Stated by ${first}. Not checked by Tatva.`,
    checked: 'Checked by Tatva',
    pricesNote: (first: string) =>
      `Typical prices, set by ${first}. Ask for a quotation for your home.`,
    range: (min: string, max: string) => `${min} to ${max}`,
    basis: PROFESSIONAL_RATE_BASIS_LABEL,
  },
  hi: {
    // TODO(P3.1-hi-legal): `stated` and `checked` say what Tatva did and did not check, so they stay
    // English until counsel signs off, as the facts sheet does.
    more: (first: string) => `${first} के बारे में और`,
    qualifications: 'योग्यताएँ',
    prices: 'आम कीमतें',
    kind: {
      degree: 'डिग्री',
      diploma: 'डिप्लोमा',
      certificate: 'सर्टिफ़िकेट',
      licence: 'लाइसेंस',
      training: 'ट्रेनिंग',
    },
    pricesNote: (first: string) => `आम कीमतें, ${first} की बताई हुई। अपने घर के लिए कोटेशन माँगें।`,
    range: (min: string, max: string) => `${min} से ${max}`,
    basis: {
      design_fee_sqft: 'प्रति वर्ग फ़ुट, डिज़ाइन फ़ीस',
      per_sqft: 'प्रति वर्ग फ़ुट',
      per_running_ft: 'प्रति रनिंग फ़ुट',
      per_room: 'प्रति कमरा',
      per_piece: 'प्रति पीस',
      per_point: 'प्रति पॉइंट',
      per_visit: 'प्रति विज़िट',
      per_hour: 'प्रति घंटा',
      per_day: 'प्रति दिन',
      per_project: 'प्रति प्रोजेक्ट',
    },
  },
});

/**
 * A logo on a square, whole and never cropped again. With no picture, or one that does not load, it
 * is left out; the owner's own screen asks for the `placeholder` instead.
 */
export function LogoMark({
  uri,
  alt,
  side,
  placeholder,
}: {
  uri: string | null;
  alt: string;
  side: number;
  /** What to say in place of a picture, for the owner. */
  placeholder?: string;
}) {
  const [failed, setFailed] = useFailedPhoto<string | null>(null);
  const shown = uri && failed !== uri ? uri : null;
  if (!shown && !placeholder) return null;
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={shown ? alt : placeholder}
      style={[styles.logo, { width: side, height: side }]}
    >
      {shown ? (
        <Image
          source={{ uri: shown }}
          accessibilityIgnoresInvertColors
          resizeMode="contain"
          style={styles.fill}
          onError={() => setFailed(shown)}
        />
      ) : (
        <Icon name="image" size={size.iconLg} color={color.textTertiary} />
      )}
    </View>
  );
}

/** Qualifications, each with who vouches for it, then the professional's own prices. */
export function ExtrasFacts({
  first,
  qualifications,
  rates,
}: { first: string } & Pick<Extras, 'qualifications' | 'rates'>) {
  useLocale();
  return (
    <>
      {qualifications.length ? (
        <View style={styles.group}>
          <Text variant="title3" accessibilityRole="header">
            {WORDS.qualifications}
          </Text>
          {qualifications.map((q, i) => (
            <View key={i} accessible style={styles.item}>
              <Text variant="body">{q.title}</Text>
              <Text variant="small" tone="secondary">
                {[WORDS.kind[q.kind], q.institution, q.year].filter(Boolean).join(' · ')}
              </Text>
              <Text variant="caption" tone="tertiary">
                {q.checked ? WORDS.checked : WORDS.stated(first)}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
      {rates.length ? (
        <View style={styles.group}>
          <View style={styles.item}>
            <Text variant="title3" accessibilityRole="header">
              {WORDS.prices}
            </Text>
            <Text variant="small" tone="secondary">
              {WORDS.pricesNote(first)}
            </Text>
          </View>
          {rates.map((r, i) => {
            const min = rupees(r.amount_min_paise);
            const range = r.amount_max_paise !== null && r.amount_max_paise > r.amount_min_paise;
            return (
              <View key={i} accessible style={styles.item}>
                <Text variant="body" style={styles.figures}>
                  {range ? WORDS.range(min, rupees(r.amount_max_paise!)) : min}{' '}
                  {WORDS.basis[r.basis]}
                </Text>
                {r.note ? (
                  <Text variant="small" tone="secondary">
                    {r.note}
                  </Text>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}
    </>
  );
}

/**
 * What a professional added about themselves (D-PM-06 to D-PM-09), under Services on H-32: the logo,
 * qualifications and their own typical prices. It is read apart from the profile, follows the live
 * marketplace as the profile does, and shows nothing when there is nothing or the read failed.
 */
export function ProfessionalExtras({
  pro,
}: {
  pro: Pick<ProfessionalProfile, 'slug' | 'display_name' | 'business_name'>;
}) {
  useLocale();
  const { data } = usePublicRead(
    `profile-extras:${pro.slug}`,
    () =>
      api.request(`/professionals/${encodeURIComponent(pro.slug)}/extras`, {
        schema: Extras,
        screenId: 'H-32',
      }),
    Extras,
  );
  return data ? <ExtrasSection pro={pro} data={data} /> : null;
}

/** The same section from extras already read (the owner's preview). */
export function ExtrasSection({
  pro,
  data,
}: {
  pro: Pick<ProfessionalProfile, 'display_name' | 'business_name'>;
  data: Extras;
}) {
  useLocale();
  const { logo, qualifications, rates } = data;
  const facts = qualifications.length > 0 || rates.length > 0;
  if (!logo && !facts) return null;
  const first = firstName(pro.display_name);
  const title = facts ? WORDS.more(first) : (pro.business_name ?? pro.display_name);
  return (
    <View style={styles.section}>
      <View style={styles.head}>
        {logo ? <LogoMark uri={logo.url} alt={logo.alt} side={size.avatar.lg} /> : null}
        <Text variant="title2" accessibilityRole="header" style={styles.flex}>
          {title}
        </Text>
      </View>
      <ExtrasFacts first={first} qualifications={qualifications} rates={rates} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  // The profile's own section rhythm (H-32).
  section: { gap: space[16], paddingTop: space[40] - space[12] },
  head: { flexDirection: 'row', alignItems: 'center', gap: space[12] },
  group: { gap: space[12] },
  item: { gap: space[2] },
  figures: { fontVariant: ['tabular-nums'] },
  logo: {
    borderRadius: radius.tile,
    borderWidth: size.hairline,
    borderColor: color.borderSubtle,
    backgroundColor: color.surfaceRaised,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fill: { width: '100%', height: '100%' },
});
