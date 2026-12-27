'use server';

import { ProfessionalCount } from '@tatva/contracts';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import {
  directoryParams,
  directoryQuery,
  directoryRequest,
  PINCODE_COOKIE,
  rawFrom,
} from '@/lib/directory-filters';
import { visitorPost } from '@/lib/signed-in';

/** HZ-06: the filters go to the URL; the pincode never does, it is held for this session only. */
export async function applyFilters(form: FormData): Promise<void> {
  const raw = rawFrom(form);
  const typed = form.get('pincode');
  const { pincode } = directoryParams({}, typeof typed === 'string' ? typed : '');
  const jar = await cookies();
  if (pincode)
    jar.set(PINCODE_COOKIE, pincode, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
    });
  else jar.delete(PINCODE_COOKIE);
  redirect(`/professionals?${directoryQuery(directoryParams(raw, null), null)}`);
}

/**
 * How many professionals the chosen filters would show, for the button's live count; null when it
 * could not be read. Reads only: the pincode travels in the body and is not kept until it is applied.
 */
export async function countFilters(form: FormData): Promise<number | null> {
  const typed = form.get('pincode');
  const filters = directoryParams(rawFrom(form), typeof typed === 'string' ? typed : null);
  const { limit: _limit, ...body } = directoryRequest(filters, 1);
  const res = await visitorPost(
    '/professionals/directory',
    { ...body, count_only: true },
    ProfessionalCount,
  );
  return res.kind === 'ok' ? res.data.count : null;
}

/** "Remove pincode" and "Clear filters": forgets the pincode, keeps the query it was given. */
export async function forgetPincode(query: string): Promise<void> {
  (await cookies()).delete(PINCODE_COOKIE);
  const clean = directoryQuery(directoryParams(rawFrom(new URLSearchParams(query)), null), null);
  redirect(`/professionals?${clean}`);
}
