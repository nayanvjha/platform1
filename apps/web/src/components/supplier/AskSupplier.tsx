'use client';

import {
  SHOP_COPY,
  SHOP_PICTURE_CONSENT_VERSION,
  SUPPLIER_ENQUIRY_CONSENT_TEXT,
  SUPPLIER_ENQUIRY_CONSENT_VERSION,
  WebSignInStatus,
} from '@tatva/contracts';
import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { CheckboxField, TextAreaField } from '@/components/ui/Field';
import { memberFetch } from '@/lib/member-api';
import { ASK_COPY as A } from './copy';
import { SUPPLIER_SIGN_IN_PATH, myEnquiryPath } from './paths';
import { askSupplier, supplierError } from './supplier-client';
import styles from './supplier.module.css';

type Who = 'loading' | 'off' | 'signed_out' | 'signed_in';

/**
 * EC-P-06 "Ask the supplier" (EC-017, D-EC-1707, D-EC-12: enquiries only, no checkout). Shown only
 * when the supplier can take questions (an active supplier with someone to answer). The member ticks
 * the consent line each time: their first name and the question are shared, never their phone
 * number. Signed out, it links to sign-in and back to this product.
 */
export function AskSupplier({
  productId,
  supplierName,
  initialText = '',
  startOpen = false,
  picture,
}: {
  productId: string;
  supplierName: string;
  initialText?: string;
  startOpen?: boolean;
  /** AI-09: one Tatva AI picture the member may send along. Off until they tick it. */
  picture?: { outputId: string; src: string };
}) {
  const [who, setWho] = useState<Who>('loading');
  const [open, setOpen] = useState(startOpen);
  const [text, setText] = useState(initialText);
  const [sharePicture, setSharePicture] = useState(false);
  // Kept across retries of one question, so a lost answer never sends it twice.
  const messageId = useRef<string | null>(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentId, setSentId] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      const status = await memberFetch('/auth/web/status', WebSignInStatus);
      if (!live) return;
      if (!status.ok || !status.data.enabled) return setWho('off');
      const me = await memberFetch('/me', null);
      if (live) setWho(me.ok ? 'signed_in' : 'signed_out');
    })();
    return () => {
      live = false;
    };
  }, []);

  if (who === 'loading' || who === 'off') return null;
  if (who === 'signed_out')
    return (
      <p>
        <Link
          href={`${SUPPLIER_SIGN_IN_PATH}?next=${encodeURIComponent(`/products/item/${productId}`)}`}
        >
          {A.signIn}
        </Link>
      </p>
    );
  if (sentId)
    return (
      <div className={styles.ask} role="status">
        <p>{A.sent}</p>
        <Link href={myEnquiryPath(sentId)}>{A.open}</Link>
      </div>
    );
  if (!open)
    return (
      <div>
        <Button variant="secondary" onClick={() => setOpen(true)}>
          {A.button}
        </Button>
      </div>
    );

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return setError(A.needText);
    if (!consent) return setError(A.needConsent);
    setBusy(true);
    setError(null);
    const r = await askSupplier(productId, {
      body: text.trim(),
      client_msg_id: (messageId.current ??= crypto.randomUUID()),
      consent: true,
      consent_version: SUPPLIER_ENQUIRY_CONSENT_VERSION,
      ...(picture && sharePicture
        ? {
            context: {
              kind: 'concept_match' as const,
              output_id: picture.outputId,
              share_picture: true as const,
              consent_version: SHOP_PICTURE_CONSENT_VERSION,
            },
          }
        : {}),
    });
    setBusy(false);
    if (!r.ok && r.code === 'AI_OUTPUT_UNDER_REVIEW') {
      setSharePicture(false);
      return setError(SHOP_COPY.pictureHeld);
    }
    if (!r.ok) return setError(supplierError(r));
    messageId.current = null;
    setSentId(r.data.enquiry.id);
  };

  return (
    <form
      className={styles.ask}
      onSubmit={(e) => void send(e)}
      noValidate
      aria-label={A.title(supplierName)}
    >
      <h2 className="t-title-3">{A.title(supplierName)}</h2>
      <TextAreaField
        label={A.question}
        helper={A.questionHelp}
        value={text}
        maxLength={2000}
        rows={4}
        onChange={(e) => setText(e.target.value)}
      />
      {picture ? (
        <>
          {/* The member's own private picture by its API link; never next/image. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className={styles.sharedThumb} src={picture.src} alt={SHOP_COPY.sharePicture} />
          <CheckboxField
            label={SHOP_COPY.sharePicture}
            helper={SHOP_COPY.sharePictureHelp}
            checked={sharePicture}
            onChange={(e) => setSharePicture(e.target.checked)}
          />
        </>
      ) : null}
      <CheckboxField
        label={SUPPLIER_ENQUIRY_CONSENT_TEXT(supplierName)}
        checked={consent}
        onChange={(e) => setConsent(e.target.checked)}
      />
      {error ? <p role="alert">{error}</p> : null}
      <div className={styles.actions}>
        <Button type="submit" loading={busy} loadingLabel={A.sending}>
          {A.send}
        </Button>
      </div>
    </form>
  );
}
