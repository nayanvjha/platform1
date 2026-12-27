'use client';

import { Icon } from '@tatva/icons/web';
import { buttonClass } from '@tatva/ui-web';
import { useState } from 'react';
import styles from './ideas.module.css';

export const SHARE_IDEA_COPY = {
  share: 'Share',
  whatsapp: 'Share on WhatsApp',
  copied: 'Link copied',
  copyFailed: (url: string) => `Copy this link: ${url}`,
} as const;
const W = SHARE_IDEA_COPY;

/**
 * PT-03 FR-4 on the web: Share. The browser's own share menu where there is one, else the link is
 * copied; WhatsApp is a plain link, so it works without script. The words say what the picture is,
 * as on the phone, and nothing about the person sharing.
 */
export function ShareIdea({ words, url }: { words: string; url: string }) {
  const [said, setSaid] = useState('');
  const copy = () => {
    // `clipboard` is absent on a page that is not served securely.
    const clipboard = navigator.clipboard as Clipboard | undefined;
    if (!clipboard) return setSaid(W.copyFailed(url));
    clipboard.writeText(url).then(
      () => setSaid(W.copied),
      () => setSaid(W.copyFailed(url)),
    );
  };
  const share = () => {
    setSaid('');
    // Absent in some desktop browsers, whatever its type says.
    if (!('share' in navigator)) return copy();
    navigator.share({ title: words, text: words, url }).catch((e: unknown) => {
      // Closing the menu is a choice, not a failure.
      if (!(e instanceof DOMException && e.name === 'AbortError')) copy();
    });
  };
  return (
    <>
      <button
        type="button"
        className={`${buttonClass('tertiary')} ${styles.action}`}
        onClick={share}
      >
        <Icon name="share" size={20} />
        {W.share}
      </button>
      <a
        className={`${buttonClass('tertiary')} ${styles.action}`}
        href={`https://wa.me/?text=${encodeURIComponent(`${words} ${url}`)}`}
        target="_blank"
        rel="noopener noreferrer"
      >
        {W.whatsapp}
      </a>
      <p role="status" className={`t-small ${styles.said}`}>
        {said}
      </p>
    </>
  );
}
