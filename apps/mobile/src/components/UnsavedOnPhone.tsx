import { useEffect, useState } from 'react';
import { countUnsentWork, type UnsentWork } from '@/lib/kept-work';
import { Banner } from './States';

const WORDS: readonly [keyof UnsentWork, (n: number) => string][] = [
  [
    'canvases',
    (n) =>
      n === 1
        ? '1 canvas or board with unsaved changes'
        : `${n} moodboards or boards with unsaved changes`,
  ],
  ['photos', (n) => (n === 1 ? '1 photo not uploaded' : `${n} photos not uploaded`)],
  ['messages', (n) => (n === 1 ? '1 message not sent' : `${n} messages not sent`)],
  ['visits', (n) => (n === 1 ? '1 site visit not sent' : `${n} site visits not sent`)],
  [
    'quotes',
    (n) => (n === 1 ? '1 quote with unsaved changes' : `${n} quotes with unsaved changes`),
  ],
];

/** "1 canvas or board with unsaved changes, 2 messages not sent and 1 site visit not sent". */
export function unsentWords(work: UnsentWork): string {
  const parts = WORDS.filter(([kind]) => work[kind] > 0).map(([kind, say]) => say(work[kind]));
  const last = parts.pop();
  return parts.length ? `${parts.join(', ')} and ${last}` : (last ?? '');
}

/** Said in a log out question, because logging out removes the phone's copies. Quiet when none. */
export function UnsavedOnPhone() {
  const [words, setWords] = useState('');
  useEffect(() => {
    let live = true;
    void countUnsentWork().then((work) => {
      if (live) setWords(unsentWords(work));
    });
    return () => {
      live = false;
    };
  }, []);
  return words ? (
    <Banner
      tone="warning"
      title="This phone holds work Tatva has not received"
      message={`${words}. Logging out removes it from this phone. To keep it, open it while online and save or send it first.`}
    />
  ) : null;
}
