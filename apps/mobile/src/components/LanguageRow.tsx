import type { Locale } from '@tatva/core';
import { useState } from 'react';
import { View } from 'react-native';
import { ValueChevron } from '@/components/AccountParts';
import { Radio } from '@/components/Choice';
import { ListRow } from '@/components/Display';
import { BottomSheet } from '@/components/Overlays';
import { saveAccountLocale } from '@/lib/account-locale';
import { hindiPreview, localeOverride, localised, setLocaleOverride, useLocale } from '@/lib/i18n';

/**
 * P3.1 (design parity 114 to 119): the Language row in Account's Preferences. The choice is kept on
 * this phone (`setLocaleOverride`) and on the account (`account-locale.ts`, UX-09). Hindi covers six screens (Home, the project hub's modes, Rooms
 * and Project Brain, Messages, a professional's profile); every other screen stays English.
 *
 * The Hindi words await a native speaker's review, so the row shows only in preview builds
 * (`hindiPreview()`: development, or EXPO_PUBLIC_HINDI_PREVIEW=1). TODO(P3.1-hi-review).
 */
export const LANGUAGE_COPY = localised({
  en: {
    title: 'Language',
    phone: 'Same as this phone',
    english: 'English',
    hindi: 'हिन्दी (Hindi)',
    hindiNote: 'Preview. Some screens stay in English.',
    sheetTitle: 'Choose a language',
    kept: 'Kept with your account.',
  } as const,
  hi: {
    title: 'भाषा',
    phone: 'फ़ोन जैसी',
    hindiNote: 'झलक। कुछ स्क्रीन अंग्रेज़ी में ही रहेंगी।',
    sheetTitle: 'भाषा चुनें',
    kept: 'आपके खाते के साथ रखा जाता है।',
  },
});

type Choice = Locale | 'phone';

function labelOf(choice: Choice): string {
  if (choice === 'phone') return LANGUAGE_COPY.phone;
  return choice === 'hi' ? LANGUAGE_COPY.hindi : LANGUAGE_COPY.english;
}

export function LanguageRow({ dense }: { dense?: boolean }) {
  // Subscribing re-renders this row (and the Account screen around it) when the choice changes.
  useLocale();
  const [open, setOpen] = useState(false);
  if (!hindiPreview()) return null;
  const current: Choice = localeOverride() ?? 'phone';
  const choose = (next: Choice) => {
    setOpen(false);
    void setLocaleOverride(next === 'phone' ? null : next).then(saveAccountLocale);
  };
  return (
    <>
      <ListRow
        title={LANGUAGE_COPY.title}
        trailing={<ValueChevron value={labelOf(current)} />}
        accessibilityLabel={`${LANGUAGE_COPY.title}, ${LANGUAGE_COPY.kept}, ${labelOf(current)}`}
        supporting={LANGUAGE_COPY.kept}
        dense={dense}
        onPress={() => setOpen(true)}
        testID="language-row"
      />
      <BottomSheet visible={open} onClose={() => setOpen(false)} title={LANGUAGE_COPY.sheetTitle}>
        <View accessibilityRole="radiogroup">
          {(['phone', 'en', 'hi'] as const).map((c) => (
            <Radio
              key={c}
              label={labelOf(c)}
              description={c === 'hi' ? LANGUAGE_COPY.hindiNote : undefined}
              selected={current === c}
              onSelect={() => choose(c)}
            />
          ))}
        </View>
      </BottomSheet>
    </>
  );
}
