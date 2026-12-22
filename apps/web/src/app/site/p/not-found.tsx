import { NotAvailable } from '@/components/states/NotAvailable';
import { PUBLICATION_COPY as C } from '@/components/publications/publication-copy';

/** PT-08: a published page that is private, withdrawn, held, unknown or switched off (404). */
export default function PublicationNotFound() {
  return (
    <NotAvailable title={C.gone} code="NOT_FOUND" action={<a href="/">{C.make_own}</a>}>
      {C.gone_help}
    </NotAvailable>
  );
}
