import { ProfessionalExtrasSelf } from '@tatva/contracts';
import { LogoMark } from '@/components/discovery/ProfessionalExtras';
import { SquareImageField, type SquareImageCopy } from '@/components/ProfileImage';
import { ToneLine } from '@/components/pro/parts';
import { api } from '@/lib/api';
import type { UploadPhase } from '@/lib/upload';
import { size } from '@/theme';

const LOGO_COPY: SquareImageCopy = {
  rowLabel: 'Logo',
  choose: 'Choose logo',
  change: 'Change logo',
  take: 'Take photo',
  removeHint: 'Remove logo',
  held: 'This logo is held for review by Tatva. Your current logo, if you have one, stays.',
  caption: "Shown on your public profile once you're verified. A square picture works best.",
  checking: 'Being checked. Your logo is added by itself when the check is done.',
  kept: 'Your logo is being checked. It goes on your profile by itself once it is approved, and you can leave this screen.',
  failed: "We couldn't update your logo. Try again.",
  // The check can end when a later step is on screen.
  saved: 'Logo saved',
  notReady: 'Your logo is still being checked. Check again in a moment.',
  cropTitle: 'Crop logo',
  cropArea: 'Logo, crop area',
  removeTitle: 'Remove your logo?',
  removeBody: 'Your profile will show no logo.',
};

/**
 * The logo: the same upload, crop and check as the profile photo, and like it the logo saves itself
 * once Tatva has checked it. A logo the server no longer shows says so and can be replaced.
 */
export function LogoField({
  logo,
  sentBefore,
  offline,
  onChanged,
  onPhase,
}: {
  logo: ProfessionalExtrasSelf['logo'];
  sentBefore: boolean;
  offline: boolean;
  onChanged: (logo: ProfessionalExtrasSelf['logo']) => void;
  onPhase: (phase: UploadPhase) => void;
}) {
  return (
    <>
      <SquareImageField
        kind="logo"
        has={logo !== null}
        sentBefore={sentBefore}
        offline={offline}
        copy={LOGO_COPY}
        onPhase={onPhase}
        picture={(local) => (
          <LogoMark
            uri={local ?? logo?.url ?? null}
            alt="Your logo"
            side={size.avatar.xl}
            placeholder={logo ? "Your logo isn't shown right now" : 'No logo yet'}
          />
        )}
        onSave={async (fileId) => {
          const next = await api.request('/professionals/me/logo', {
            method: 'PUT',
            body: { file_id: fileId },
            schema: ProfessionalExtrasSelf,
          });
          onChanged(next.logo);
        }}
      />
      {logo && !logo.url ? (
        <ToneLine
          icon="status-attention"
          text="Your logo isn't shown right now. Choose another one, or remove it."
        />
      ) : null}
    </>
  );
}
