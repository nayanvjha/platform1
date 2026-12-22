import {
  OnboardingIntent,
  OnboardingRoom,
  ProBudgetBand,
  ProjectRequestBrief,
  RoomType,
  type OnboardingHomeownerRequest,
  type OnboardingHomeownerState,
} from '@tatva/contracts';

/**
 * UX-05: what an answer becomes in `home_projects.request_brief`, and back. Pure. Only the keys
 * this step owns are written or cleared: HZ-09's `timeline`, `area_sqft` and `locality_id` are
 * never touched.
 */
export function briefChange(body: OnboardingHomeownerRequest): {
  set: Record<string, string | boolean>;
  clear: string[];
} {
  const set: Record<string, string | boolean> = {};
  const clear: string[] = [];
  const field = (key: 'city' | 'pincode' | 'budget_band') => {
    const v = body[key];
    if (v === null) clear.push(key);
    else if (v !== undefined) set[key] = v;
  };
  field('city');
  field('pincode');
  field('budget_band');
  if (body.room === null) clear.push('room_focus', 'whole_home');
  else if (body.room === 'whole_home') {
    set.whole_home = true;
    clear.push('room_focus');
  } else if (body.room !== undefined) {
    set.room_focus = RoomType.parse(body.room);
    clear.push('whole_home');
  }
  return { set, clear };
}

const text = (v: unknown) => (typeof v === 'string' && v.length > 0 ? v : null);

/** The stored answers, for prefilling "Change my interests and goals". */
export function answersFrom(stored: unknown): OnboardingHomeownerState['answers'] {
  const o = (stored && typeof stored === 'object' ? stored : {}) as Record<string, unknown>;
  const room = OnboardingRoom.safeParse(o.whole_home === true ? 'whole_home' : o.room_focus);
  const band = ProBudgetBand.safeParse(o.budget_band);
  return {
    city: text(o.city),
    pincode: text(o.pincode),
    room: room.success ? room.data : null,
    budget_band: band.success ? band.data : null,
  };
}

/** The stored column as the project context reads it (HZ-09's shape) and the city beside it. */
export function contextFacts(stored: unknown): {
  requestBrief: ProjectRequestBrief | null;
  city: string | null;
} {
  const parsed = ProjectRequestBrief.safeParse(stored ?? undefined);
  return {
    requestBrief: parsed.success ? parsed.data : null,
    city: answersFrom(stored).city,
  };
}

export const storedIntent = (v: unknown): OnboardingIntent | null => {
  const r = OnboardingIntent.safeParse(v);
  return r.success ? r.data : null;
};
