import { RoomType } from './portfolio';
import { ProBudgetBand } from './professionals';
import { CitySlug } from './taxonomy';
import { z } from './zod';

/**
 * PT-01 (TATVA-MVP-EXPERIENCE): the member's taste, read by the personalised Ideas feed (PT-02) and
 * the directory prefill (HZ-06). Private to the member: never shown to anyone else and never used to
 * train anything. Served on sibling routes `GET`, `PUT` and `DELETE /studio/preferences/taste`
 * (not on `/studio/preferences`, whose strict response installed apps parse). 404 while
 * `features.mvx_taste_onboarding` is off.
 */

/** The rooms a member can pick: every room type but `other` (12). */
export const TasteRoom = RoomType.exclude(['other']);
export type TasteRoom = z.infer<typeof TasteRoom>;
export const TASTE_ROOMS: readonly TasteRoom[] = TasteRoom.options;

/** FR-1: at least 3 and at most 8 rooms and styles together when any are sent. */
export const TASTE_MIN_PICKS = 3;
export const TASTE_MAX_PICKS = 8;

/** FR-2: the four HZ-01 bands, plus "Not sure". */
export const TasteBudgetBand = z.enum([...ProBudgetBand.options, 'not_sure']);
export type TasteBudgetBand = z.infer<typeof TasteBudgetBand>;

/** FR-5: a homeowner, or a professional looking for ideas (trades instead of a budget). */
export const TasteRole = z.enum(['homeowner', 'professional']);
export type TasteRole = z.infer<typeof TasteRole>;

/** FR-7: the first-run step was finished or skipped; null when never seen. */
export const TasteOnboarding = z.enum(['done', 'skipped']);
export type TasteOnboarding = z.infer<typeof TasteOnboarding>;

const StyleSlug = z
  .string()
  .max(64)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
const TradeSlug = StyleSlug;

/** The stored taste. Every list is empty and every choice null for a member who never answered. */
export const TasteProfile = z
  .object({
    rooms: z.array(TasteRoom),
    styles: z.array(z.string()),
    trades: z.array(z.string()),
    city_slug: z.string().nullable(),
    city_name: z.string().nullable(),
    budget_band: TasteBudgetBand.nullable(),
    role: TasteRole.nullable(),
    onboarding: TasteOnboarding.nullable(),
    /** FR-7: show the "Tell us your taste" card in Ideas now (skipped, not dismissed, weekly). */
    show_card: z.boolean(),
    /**
     * PT-02 FR-5: the styles and rooms the member said "See fewer" to in Ideas, so Your taste can
     * list and undo them. Empty until PT-02 is on.
     */
    see_fewer: z.object({ styles: z.array(z.string()), rooms: z.array(z.string()) }).strict(),
  })
  .strict();
export type TasteProfile = z.infer<typeof TasteProfile>;

/** One style tile: the active styles of the taxonomy, with their own swatch colours as the image. */
export const TasteStyleOption = z
  .object({ slug: z.string(), name: z.string(), swatch: z.array(z.string()) })
  .strict();
export type TasteStyleOption = z.infer<typeof TasteStyleOption>;

export const TasteOptions = z
  .object({
    rooms: z.array(TasteRoom),
    styles: z.array(TasteStyleOption),
    trades: z.array(z.object({ slug: z.string(), name: z.string() }).strict()),
    cities: z.array(z.object({ slug: z.string(), name: z.string() }).strict()),
  })
  .strict();
export type TasteOptions = z.infer<typeof TasteOptions>;

/** `GET /studio/preferences/taste`: the stored taste and what can be picked. */
export const TasteView = z.object({ taste: TasteProfile, options: TasteOptions }).strict();
export type TasteView = z.infer<typeof TasteView>;

/**
 * `PUT /studio/preferences/taste`: a field that is absent is kept; a list that is sent replaces
 * that list. After the change, rooms and styles together hold 3 to 8 picks, or none (FR-1, checked
 * by the server against what is stored: 400 `VALIDATION_FAILED`, field `picks`). `onboarding:
 * skipped` stores no picks; `dismiss_card` hides the Ideas card for good.
 */
export const PutTaste = z
  .object({
    rooms: z.array(TasteRoom).max(TASTE_MAX_PICKS).optional(),
    styles: z.array(StyleSlug).max(TASTE_MAX_PICKS).optional(),
    trades: z.array(TradeSlug).max(TASTE_MAX_PICKS).optional(),
    city_slug: CitySlug.nullable().optional(),
    budget_band: TasteBudgetBand.nullable().optional(),
    role: TasteRole.optional(),
    onboarding: TasteOnboarding.optional(),
    /** FR-7: the Ideas card was shown now (starts the week). */
    card_shown: z.literal(true).optional(),
    dismiss_card: z.literal(true).optional(),
    /** PT-02 FR-5: stop seeing fewer of these styles and rooms (undo from Your taste). */
    undo_see_fewer: z
      .object({
        styles: z.array(StyleSlug).max(50).optional(),
        rooms: z.array(TasteRoom).max(12).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type PutTaste = z.infer<typeof PutTaste>;
