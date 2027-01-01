import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { NTF, type InAppCopy } from '../src/modules/notifications/catalogue';

/**
 * INT-08 AC-3: every notice id added since the UX-01 baseline (ec311e61) still reads in an app
 * installed then. The two shapes below are copied from that baseline's
 * `packages/contracts/src/notifications.ts`; do not update them with the current ones.
 */
const installedCode = z.string().regex(/^NTF-\d{2}$/);
const installedRow = z.object({
  event_code: installedCode,
  event_group: z.enum([
    'security',
    'account',
    'messages',
    'consultations',
    'verification',
    'safety',
    'updates',
    'ops',
  ]),
  title: z.string(),
  body: z.string().nullable(),
  deep_link: z.string().nullable(),
});
const installedPush = z
  .object({
    v: z.number().int().min(1),
    n: z.uuid().optional(),
    code: installedCode.optional(),
    link: z.string().max(200).optional(),
  })
  .passthrough();

const id = randomUUID();
const added: InAppCopy[] = [
  NTF.canvasInvite('Asha', 'TEST board', 'viewer', id),
  NTF.reviewReceived('TEST job', id),
  NTF.reviewDecided('remove', 'TEST job', id),
  NTF.reviewDisputeDecided('publish', 'TEST job', id),
  NTF.boardInvited('Asha'),
  NTF.designSent('Asha', true, id),
];

describe('new notice ids in an older app', () => {
  it('cover the six ids added since the baseline', () => {
    expect(added.map((n) => n.code).sort()).toEqual([
      'NTF-42',
      'NTF-60',
      'NTF-61',
      'NTF-62',
      'NTF-63',
      'NTF-65',
    ]);
  });

  it.each(added)('$code parses as a centre row and as a push, with 0 failures', (copy) => {
    installedRow.parse({
      event_code: copy.code,
      event_group: copy.group,
      title: copy.title,
      body: copy.body,
      deep_link: copy.deepLink,
    });
    installedPush.parse({ v: 1, n: id, code: copy.code, link: copy.deepLink ?? undefined });
  });
});
