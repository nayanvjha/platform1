import {
  FirmFile,
  FirmFileExport,
  type FirmFileCopy,
  type FirmFileFormat,
  type QuoteScope,
} from '@tatva/contracts';
import { memberFetch } from '@/lib/member-api';

const enc = encodeURIComponent;

/** What the client's copy of a quote says, and the files made from it. */
export const filesApi = (firmId: string, jobId: string) => {
  const at = `/firms/${enc(firmId)}/jobs/${enc(jobId)}/estimates`;
  return {
    preview: (version: number) => memberFetch(`${at}/${version}/client-copy`, FirmFile),
    make: (version: number, copy: FirmFileCopy, format: FirmFileFormat) =>
      memberFetch(`${at}/${version}/${copy}-copy`, FirmFileExport, {
        method: 'POST',
        ...(copy === 'client' ? { body: { format } } : {}),
      }),
    file: (version: number, id: string) =>
      memberFetch(`${at}/${version}/files/${enc(id)}`, FirmFileExport),
    saveScope: (scope: QuoteScope) =>
      memberFetch(`${at}/draft/scope`, FirmFile, { method: 'PUT', body: scope }),
  };
};
export type FilesApi = ReturnType<typeof filesApi>;
