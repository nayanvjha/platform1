'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { directoryParams, directoryQuery, PINCODE_COOKIE, rawFrom } from '@/lib/directory-filters';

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

/** "Remove pincode" and "Clear filters": forgets the pincode, keeps the query it was given. */
export async function forgetPincode(query: string): Promise<void> {
  (await cookies()).delete(PINCODE_COOKIE);
  const clean = directoryQuery(directoryParams(rawFrom(new URLSearchParams(query)), null), null);
  redirect(`/professionals?${clean}`);
}
