import { z } from './zod';

/**
 * Pages of the website that the phone app shows inside itself, signed in with the session the app
 * already holds. The app asks for the address, then opens it with its own bearer header; the answer
 * keeps that same session in the page's cookie, so signing out of the app ends it there too.
 */

/** At the end of the app's browser name, so that the website leaves its own header and menu out. */
export const APP_PAGES_AGENT = 'TatvaApp';

const ID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
/** Every page that may be shown this way, with the switch it stands behind. */
const PAGES = [
  { page: /^\/firm(\/[a-z0-9-]+)*$/, needs: 'lab_firms' },
  { page: /^\/studio\/room\/send$/, needs: 'lab_send_room' },
  { page: /^\/studio\/room\/quotation$/, needs: 'lab_quote_check' },
  { page: new RegExp(`^/messages/${ID}/room$`), needs: 'lab_send_room' },
] as const;
export type AppPageSwitch = (typeof PAGES)[number]['needs'];

/** The switch of the page at this address, or null when the app never shows that page. */
export function appPageNeeds(address: string): AppPageSwitch | null {
  const m = /^(\/[^?#]*)(\?[A-Za-z0-9=&_-]*)?$/.exec(address);
  return PAGES.find((p) => m && p.page.test(m[1]!))?.needs ?? null;
}

/** `POST /auth/app-page`: where the app opens this page. */
export const AppPageOpen = z
  .object({
    page: z
      .string()
      .max(400)
      .refine((p) => appPageNeeds(p) !== null, { error: 'not a page the app shows' }),
  })
  .strict();
export type AppPageOpen = z.infer<typeof AppPageOpen>;
export const AppPageAddress = z.object({ url: z.url() }).strict();
export type AppPageAddress = z.infer<typeof AppPageAddress>;
