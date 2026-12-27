import { ProfileMinimumCode } from '@tatva/contracts';

/** HZ-02: the professional's profile checklist and "Preview as client" on the web. */
export const CHECKLIST_PATH = '/professionals/checklist';

/** The checklist, opened at one missing item. */
export const checklistItemPath = (code: ProfileMinimumCode) =>
  `${CHECKLIST_PATH}?item=${encodeURIComponent(code)}`;

/** The item an address names; null for anything that is not one of the published items. */
export function checklistItemFrom(raw: string | string[] | undefined): ProfileMinimumCode | null {
  const item = ProfileMinimumCode.safeParse(raw);
  return item.success ? item.data : null;
}
