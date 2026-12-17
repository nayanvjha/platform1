import { ACCESSIBILITY_COPY } from '@tatva/contracts';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AccessibilityPage } from '@/components/accessibility/AccessibilityPage';
import { accessibilityOn } from '@/lib/accessibility-server';

export const metadata: Metadata = {
  title: { absolute: `${ACCESSIBILITY_COPY.title} | Tatva` },
};

/** S-26 (SMC-29): the member's accessibility settings; not found while the switch is off. */
export default async function MemberAccessibility() {
  if (!(await accessibilityOn())) notFound();
  return <AccessibilityPage />;
}
