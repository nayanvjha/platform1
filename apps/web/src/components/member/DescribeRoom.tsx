'use client';

import { DESIGNER_SENTENCE_MAX } from '@tatva/contracts';
import { HOME } from '@tatva/contracts/copy/home';
import { buttonClass } from '@tatva/ui-web';
import { Field } from '@tatva/ui-web/ui/Field';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { keepBrief } from '@/components/ai-workspace/brief-handover';
import { DESIGNER_BRIEF_PATH } from '@/components/ai-workspace/paths';
import { useOnline } from '@/components/ui/useOnline';
import styles from './projects.module.css';

/**
 * UX-04 FR-4 on the web: one sentence on Home, taken to the guided Tatva AI flow. Nothing is sent to
 * Tatva AI here; it runs only after the person confirms there with Go. The words wait in this tab and
 * never go in the address. The page draws it only while that flow can open.
 */
export function DescribeRoom() {
  const router = useRouter();
  const online = useOnline();
  const [text, setText] = useState('');
  const empty = text.trim().length === 0;
  return (
    <form
      className={styles.describe}
      data-testid="home-describe"
      onSubmit={(e) => {
        e.preventDefault();
        if (empty || !online) return;
        keepBrief(text.trim());
        router.push(DESIGNER_BRIEF_PATH);
      }}
    >
      <Field
        label={HOME['home.describe.label'].en}
        placeholder={HOME['home.describe.hint'].en}
        helper={HOME[online ? 'home.describe.helper' : 'home.describe.offline'].en}
        value={text}
        maxLength={DESIGNER_SENTENCE_MAX}
        disabled={!online}
        onChange={(e) => setText(e.target.value)}
      />
      <p className={styles.nextActions}>
        <button
          type="submit"
          className={buttonClass('secondary', 'md')}
          disabled={empty || !online}
        >
          {HOME['home.describe.go'].en}
        </button>
      </p>
    </form>
  );
}
