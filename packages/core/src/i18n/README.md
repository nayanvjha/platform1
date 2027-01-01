# Locale string layer (P0.1)

One place for translated words. English is complete and is the source of truth; every other
locale (today only `hi`, for Wave 3) is a partial override that falls back to English key by key.
No runtime dependency: plain TypeScript here, a small store in the app.

## Where things live

| Piece | File | What it holds |
|---|---|---|
| Pure layer | `packages/core/src/i18n/index.ts` | `LOCALES`, `normaliseLocale`, `LocaleTable`, `resolveLocalised`. No state, safe for API, web and app. |
| App binding | `apps/mobile/src/lib/i18n.ts` | Active locale (stored choice, else phone language), `setLocaleOverride`, `useLocale`, `localised()`. |
| Worked example | `apps/mobile/src/components/collections/copy.ts` | The first `copy.ts` on the convention. |

## The shared catalogue (UX-09)

Words used by more than one screen or surface live in `packages/contracts/src/copy/`, one file per
namespace (`nav`, `create`, `home`, `states`, `labels`). Add new shared words there, not in a new
table. Each entry is `'home.start.title': { en, hi?, notes?, review, reviewed_by?, reviewed_on?, long? }`.

- Read them with `t(id, params)`: `@/lib/t` on the phone; on the website, `createT` from
  `@tatva/contracts/copy` over only the namespaces the page shows (`@tatva/contracts/copy/states`).
  Never import `@tatva/contracts/copy/all` on the website: it is the whole catalogue.
- Hindi shows only when it is `reviewed`, or when the person chose Hindi in a preview build.
- `node scripts/lint-copy.mjs` checks each entry: English there, placeholders the same in both
  languages, at most 140 characters unless `long`, a promise word only in a `reviewed` entry, and
  no `reviewed` without a name and a day.
- `node scripts/copy-extract.mjs --hindi` counts the Hindi by namespace.

Tables on `localised()` that have not moved keep working as below.

## The convention for a `copy.ts`

Keep the export name and shape; wrap the words in `localised({ en: ... })`:

```ts
import { localised } from '@/lib/i18n';

export const COLLECTIONS = localised({
  en: {
    title: 'Collections',
    designs: (n: number) => `${n} designs`,
    sizes: { small: 'Small', large: 'Large' },
  } as const,
  hi: {
    title: 'संग्रह', // only the keys that are translated
  },
});
```

Call sites do not change: `COLLECTIONS.title`, `COLLECTIONS.designs(3)`, `COLLECTIONS.sizes.small`.

Rules:

1. `en` is complete. `hi` may hold any subset of English's keys, at any depth. A key English does
   not have is a type error.
2. Missing, `null` or blank words fall back to English. A value of the wrong kind (a string where
   English has a function) also falls back. A screen never shows a blank or a raw key.
3. Functions are replaced whole and must take the same parameters as English's.
4. Read copy inside render. Each property read resolves against the active locale, so a change
   shows on the next render. A value copied out at module scope (`const T = COLLECTIONS.title`)
   freezes in the locale of the moment it was read.
5. Copy rules still apply in every locale: "Tatva AI", never bare "AI"; no em dashes. Legal,
   consent or billing wording in another locale needs counsel's sign-off before it ships.
6. Migrate files one at a time when their screen is touched; do not bulk-convert.

## Which locale is active

1. The person's choice on this phone (`setLocaleOverride('hi')`), kept in SecureStore under
   `tatva.locale.override.v1` and read synchronously at first use.
2. Otherwise the phone's language (`Intl`), reduced by `normaliseLocale` (`hi-IN` to `hi`).
3. Otherwise English.

Why on the phone and not on the server: `users.locale` and `PATCH /me` already exist, but the
contract accepts only `en-IN` (comment: "Hindi arrives only if SC-32 ships"), and every account
defaults to `en-IN`, so the server cannot yet tell "chose English" from "never chose". Widening
`UpdateMe.locale` and syncing the choice is a P3.1 follow-up. `apps/api/src/modules/settings/keys.ts`
was checked and is not the home: it holds platform-wide settings and flags, not per-person ones.

## P3.1: Hindi on six screens (done, awaiting review)

- Hindi words exist for Home (114), the project hub's mode bar, Rooms and Project Brain (115),
  Messages (117) and a professional's profile (119), plus the Start chooser and the Language row.
  The hub shell and the Brief live in `components/plans` (owned by the plan work) and stay English
  for now; room capture (118) has no screen yet.
- **Not switched on.** A phone set to Hindi still opens in English: only locales in
  `REVIEWED_LOCALES` (`apps/mobile/src/lib/i18n.ts`, today `['en']`) follow the phone. Hindi shows
  after an explicit choice on the Account screen's Language row, and that row is drawn only in
  preview builds (`hindiPreview()`: development, or `EXPO_PUBLIC_HINDI_PREVIEW=1`). Add `'hi'` to
  `REVIEWED_LOCALES` once a native speaker's review is recorded (`TODO(P3.1-hi-review)`).
- Legal, privacy, verification and money wording stays English (`TODO(P3.1-hi-legal)`).
- `RootLayout` and each of the six screens call `useLocale()`, because a navigator does not
  re-render a mounted screen when its parent does.
- A value computed at module scope (a mode list's `label`) reads through a getter so it follows
  the active locale.
