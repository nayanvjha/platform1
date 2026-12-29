import { ProBudgetBand } from './professionals';
import { z } from './zod';

/**
 * UX-05: the homeowner's first intent and first project. Behind `mvx_onboarding_intent` (404 while
 * off). The answers are kept in `home_projects.request_brief` (HZ-09), never in `brief`, which
 * installed apps parse strictly; the intent is kept on `homeowner_profiles`.
 */
export const OnboardingIntent = z.enum([
  // The Create sheet's six for a homeowner (UX-02), then the way past them.
  'redesign',
  'inspiration',
  'moodboard',
  'professional',
  'plan',
  'start_project',
  'just_looking',
]);
export type OnboardingIntent = z.infer<typeof OnboardingIntent>;

/** Where to start. `whole_home` is not a `RoomType`: it is kept as `whole_home`, with no room. */
export const OnboardingRoom = z.enum(['living', 'bedroom', 'kitchen', 'bathroom', 'whole_home']);
export type OnboardingRoom = z.infer<typeof OnboardingRoom>;

export const ONBOARDING_CITY_MAX = 80;
export const ONBOARDING_PINCODE = /^[1-9][0-9]{5}$/;

/** Only the intent is required. A field left out is left as it is; null clears it. */
export const OnboardingHomeownerRequest = z
  .object({
    intent: OnboardingIntent,
    city: z.string().trim().min(1).max(ONBOARDING_CITY_MAX).nullable().optional(),
    pincode: z.string().regex(ONBOARDING_PINCODE).nullable().optional(),
    room: OnboardingRoom.nullable().optional(),
    /** "Not sure" is no band: send null or leave it out. */
    budget_band: ProBudgetBand.nullable().optional(),
  })
  .strict();
export type OnboardingHomeownerRequest = z.infer<typeof OnboardingHomeownerRequest>;

/** The screen to open next: the client maps it to its own route. */
export const OnboardingLanding = OnboardingIntent;
export type OnboardingLanding = OnboardingIntent;

export const OnboardingHomeownerResult = z.object({
  project_id: z.uuid(),
  landing: OnboardingLanding,
});
export type OnboardingHomeownerResult = z.infer<typeof OnboardingHomeownerResult>;

/** What the member answered, as they answered it. Null: not said, or cleared later. */
export const OnboardingAnswers = z.object({
  city: z.string().nullable(),
  pincode: z.string().nullable(),
  room: OnboardingRoom.nullable(),
  budget_band: ProBudgetBand.nullable(),
});
export type OnboardingAnswers = z.infer<typeof OnboardingAnswers>;

export const OnboardingHomeownerState = z.object({
  /** True only for a homeowner who has not finished this and has no project at all. */
  needed: z.boolean(),
  completed: z.boolean(),
  project_id: z.uuid().nullable(),
  intent: OnboardingIntent.nullable(),
  answers: OnboardingAnswers,
});
export type OnboardingHomeownerState = z.infer<typeof OnboardingHomeownerState>;
