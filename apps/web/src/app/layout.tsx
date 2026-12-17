import '@tatva/tokens/css';
import '@tatva/tokens/css/dark';
import '@tatva/tokens/css/accessibility';
import './globals.css';
import { tokens } from '@tatva/tokens';
import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { savedAccessibility } from '@/lib/accessibility-server';
import { darkThemeOn, htmlTheme } from '@/lib/web-theme';

export const metadata: Metadata = {
  title: { default: 'Tatva', template: '%s · Tatva' },
  description: 'Verified home professionals in Gurugram.',
  icons: { icon: '/brand/tatva-symbol-ink.png' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: tokens.semantic.bg.page,
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Reading request headers renders every page per request, which the CSP nonce requires.
  const surface = (await headers()).get('x-tatva-surface');
  // G-01 (D-G-09): dark tokens ship off. While features.dark_theme is off, <html> is pinned to
  // light, so css/tatva-dark.css never applies, whatever the reader's system setting.
  const theme = htmlTheme(await darkThemeOn());
  // SMC-29: a signed-in member's own choices, from this browser's copy, so the first paint is right.
  // Nothing is added for a visitor, or while `smc_accessibility_settings` is off.
  const accessibility = await savedAccessibility();
  return (
    <html
      lang="en-IN"
      data-surface={surface ?? undefined}
      data-theme={theme}
      {...accessibility}
      // The same attributes change in place when the member changes a setting.
      suppressHydrationWarning
    >
      {/* G-03: the browser reads its error-reporting address from here; absent without SENTRY_DSN. */}
      {process.env.SENTRY_DSN ? (
        <head>
          <meta name="tatva-sentry" content={process.env.SENTRY_DSN} />
          <meta name="tatva-sentry-env" content={process.env.APP_ENV ?? ''} />
          <meta name="tatva-sentry-rate" content={process.env.SENTRY_SAMPLE_RATE ?? ''} />
        </head>
      ) : null}
      <body>{children}</body>
    </html>
  );
}
