import {
  OnboardingHomeownerResult,
  OnboardingHomeownerState,
  OnboardingIntent,
  OnboardingRoom,
  ProBudgetBand,
  type OnboardingHomeownerRequest,
} from '@tatva/contracts';
import type { Href } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { z } from 'zod';
import { api } from './api';
import { featureOn, type Features } from './features';
import { createChoices, type CreateChoiceId } from './nav-v3';
import { projectHref } from './project-routes';
import { spineOn } from './project-spine';

/**
 * UX-05: what the phone needs for a homeowner's first intent. The answers wait on the phone until
 * the server has them, so closing the app or losing the connection loses nothing. A kept entry is
 * also the only thing that brings someone back to the step: a member who was never sent to it on
 * this phone is never asked.
 */
const Held = z.object({
  intent: OnboardingIntent.nullable(),
  city: z.string(),
  pincode: z.string(),
  room: OnboardingRoom.nullable(),
  budget_band: ProBudgetBand.nullable(),
});
export type HeldAnswers = z.infer<typeof Held>;

export const EMPTY_ANSWERS: HeldAnswers = {
  intent: null,
  city: '',
  pincode: '',
  room: null,
  budget_band: null,
};

const keyFor = (userId: string) => `tatva.onboarding.${userId}`;

export async function heldAnswers(userId: string): Promise<HeldAnswers | null> {
  try {
    const raw = await SecureStore.getItemAsync(keyFor(userId));
    if (!raw) return null;
    const parsed = Held.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function holdAnswers(userId: string, answers: HeldAnswers): Promise<void> {
  try {
    await SecureStore.setItemAsync(keyFor(userId), JSON.stringify(answers));
  } catch {
    // The step still works; only resuming after a close is lost.
  }
}

export async function dropAnswers(userId: string): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(keyFor(userId));
  } catch {
    // Asked again once; the server says it is done and the entry is dropped then.
  }
}

/** The request body. An emptied field is left out the first time, and cleared when changing. */
export function requestBody(a: HeldAnswers, changing: boolean): OnboardingHomeownerRequest | null {
  if (!a.intent) return null;
  const body: Record<string, unknown> = { intent: a.intent };
  const put = (key: string, v: string | null) => {
    if (v) body[key] = v;
    else if (changing) body[key] = null;
  };
  put('city', a.city.trim());
  put('pincode', a.pincode.trim());
  put('room', a.room);
  put('budget_band', a.budget_band);
  return body as OnboardingHomeownerRequest;
}

export const onboardingApi = {
  state: () => api.request('/me/onboarding/homeowner', { schema: OnboardingHomeownerState }),
  finish: (body: OnboardingHomeownerRequest) =>
    api.request('/me/onboarding/homeowner', {
      method: 'POST',
      body,
      schema: OnboardingHomeownerResult,
    }),
};

export const onboardingOn = (f: Features) => featureOn(f, 'mvx_onboarding_intent');

const CHOICE: Record<OnboardingIntent, CreateChoiceId | null> = {
  redesign: 'redesign',
  inspiration: 'inspiration',
  moodboard: 'moodboard',
  professional: 'professional',
  plan: 'plan',
  start_project: null,
  // Spec FR-5: someone just looking lands on Ideas.
  just_looking: 'inspiration',
};

/**
 * The screen for an intent, from the same choices the Create sheet uses. Null when that flow is off
 * on this phone: the member stays on Home.
 */
export function landingRoute(intent: OnboardingIntent, projectId: string, f: Features): Href | null {
  const id = CHOICE[intent];
  if (!id) return spineOn(f) ? projectHref(projectId) : null;
  const choice = createChoices(f, true, 'homeowner', {
    latestProject: null,
    projectsOn: spineOn(f),
  }).find((c) => c.id === id);
  return choice?.route ?? null;
}
