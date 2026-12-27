import {
  FIRM_PRIVACY_WORDING,
  FirmAccessHistory,
  FirmDataExport,
  FirmDeletionPreview,
  FirmDeletionReport,
  FirmPrivacy,
  type FirmPermissionPurpose,
} from '@tatva/contracts';
import { memberFetch } from '@/lib/member-api';

const enc = encodeURIComponent;

/** What a firm allows, its copy of its data, its deletion and who looked. */
export const privacyApi = {
  get: (id: string) => memberFetch(`/firms/${enc(id)}/privacy`, FirmPrivacy),
  decide: (id: string, purpose: FirmPermissionPurpose, allowed: boolean) =>
    memberFetch(`/firms/${enc(id)}/privacy/${purpose}`, FirmPrivacy, {
      method: 'PUT',
      body: { allowed, wording_version: FIRM_PRIVACY_WORDING },
    }),
  history: (id: string) => memberFetch(`/firms/${enc(id)}/access-history`, FirmAccessHistory),
  makeCopy: (id: string) =>
    memberFetch(`/firms/${enc(id)}/data-exports`, FirmDataExport, { method: 'POST' }),
  copy: (id: string, exportId: string) =>
    memberFetch(`/firms/${enc(id)}/data-exports/${enc(exportId)}`, FirmDataExport),
  preview: (id: string) => memberFetch(`/firms/${enc(id)}/deletion`, FirmDeletionPreview),
  askDeletion: (id: string, firm_name: string) =>
    memberFetch(`/firms/${enc(id)}/deletion`, FirmPrivacy, { method: 'POST', body: { firm_name } }),
  keep: (id: string) =>
    memberFetch(`/firms/${enc(id)}/deletion`, FirmPrivacy, { method: 'DELETE' }),
  report: (deletionId: string) =>
    memberFetch(`/firm-deletions/${enc(deletionId)}`, FirmDeletionReport),
};
export type PrivacyApi = typeof privacyApi;
