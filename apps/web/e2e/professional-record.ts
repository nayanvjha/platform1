import type { AdminProfessionalRecord } from '@tatva/contracts';
import { uid } from './operations-routes';

/** A made-up professional on the staff record, for the register and the verification case specs. */
export const AT = '2026-12-16T05:00:00.000Z';
export const ID = uid(5101);
export const CASE = uid(5102);
export const TRADE = { id: uid(11), name: 'Electrician' };

/** Sent from an app version that asks for none of the sign-up additions. */
export const LIVE: AdminProfessionalRecord = {
  id: ID,
  user_id: uid(5100),
  slug: 'asha-electricals',
  display_name: 'Asha Electricals',
  business_name: 'Asha Electricals',
  headline: 'Home wiring and repairs',
  bio: 'Twelve years of home wiring.',
  years_experience: 12,
  team_size: 3,
  phone_masked: '+91 XXXXX X3210',
  account_status: 'active',
  is_sample: false,
  registered_at: AT,
  onboarding_completed_at: AT,
  missing_items: [],
  stage: 'live',
  verification_status: 'verified',
  verified_at: AT,
  verification_suspension: null,
  listing: { live: true, blockers: [], hidden_at: null, hidden_by: null },
  primary_category: TRADE,
  additional_categories: [],
  services: [{ id: uid(12), name: 'Wiring' }],
  areas: [{ id: uid(13), name: 'Sector 56' }],
  coa_registration_no: null,
  coa_checked_at: null,
  projects: [
    {
      id: uid(14),
      title: 'Flat rewiring',
      status: 'published',
      photos: 3,
      ready_photos: 3,
      moderation_hidden: false,
    },
  ],
  cases: [
    {
      id: CASE,
      kind: 'initial',
      status: 'verified',
      submitted_at: AT,
      review_started_at: AT,
      decided_at: AT,
      decided_by: 'Meera Ops',
      decision_reason_code: null,
    },
  ],
  logo_file_id: null,
  qualifications: [],
  rates: [],
  declarations: [],
  notes: [],
  history: [
    {
      action: 'professional.create',
      actor: 'member',
      staff_name: null,
      reason: null,
      created_at: AT,
    },
  ],
};

/** The same person with everything a professional can add about themselves. */
export const WITH_EXTRAS: AdminProfessionalRecord = {
  ...LIVE,
  logo_file_id: uid(5110),
  qualifications: [
    {
      id: uid(5111),
      kind: 'licence',
      title: 'Wireman licence',
      institution: 'Sample State Licensing Board',
      year: 2014,
      checked_at: null,
      checked_by: null,
      updated_at: AT,
    },
    {
      id: uid(5112),
      kind: 'certificate',
      title: 'Home automation course',
      institution: null,
      year: null,
      checked_at: AT,
      checked_by: 'Meera Ops',
      updated_at: AT,
    },
  ],
  rates: [
    {
      basis: 'per_point',
      amount_min_paise: 45_000,
      amount_max_paise: 60_000,
      note: 'Wire and switches included',
    },
    { basis: 'per_project', amount_min_paise: 15_000_000, amount_max_paise: null, note: null },
  ],
  declarations: [{ version: '2026-12-draft-1', accepted_at: AT, case_id: CASE }],
};
