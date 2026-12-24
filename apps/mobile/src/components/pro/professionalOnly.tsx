import type { ComponentType } from 'react';
import { featureOn, useFeatures, type Features } from '@/lib/features';
import { useProfessionalRole } from '@/lib/pro-onboarding';
import { RoleCard } from './parts';
import { ProScreen } from './ProScreen';

/**
 * A page of the professional side, opened while using Tatva as a homeowner (an old link, a phone
 * alert): the one step that helps, not "check your connection". The page loads once the role
 * changes. With the page's own switch off it says so itself, as before.
 */
export function professionalOnly(
  title: string,
  on: (f: Features) => boolean,
  Page: ComponentType,
): ComponentType {
  return function ProfessionalOnly() {
    const open = on(useFeatures());
    const role = useProfessionalRole();
    if (!open || !role.mismatch) return <Page />;
    return (
      <ProScreen appBarTitle={title}>
        <RoleCard
          switching={role.switching}
          error={role.error}
          onSwitch={() => void role.switchToProfessional()}
        />
      </ProScreen>
    );
  };
}

/** INT-05: the professional's quotes, their details and their rates. */
export const quotesOn = (f: Features) => featureOn(f, 'quotation_studio');
