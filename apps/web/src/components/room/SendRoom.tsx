'use client';

import {
  CONSULTATION_MESSAGE_MAX,
  CONSULTATION_TIMELINE_LABELS,
  ConsultationCreated,
  DirectoryList,
  HomeRoomRead,
  RoomShareList,
  RoomSharePreview,
  type ConsultationTimeline,
  type DirectoryCard,
  type ProBudgetBand,
} from '@tatva/contracts';
import { ButtonLink, Button } from '@tatva/ui-web/ui/Button';
import { CheckboxField, SelectField, TextAreaField } from '@tatva/ui-web/ui/Field';
import { useCallback, useEffect, useRef, useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import { BUDGET_BANDS } from '@/lib/pro-registration';
import { sendRefusal } from '../consultation/consultation-copy';
import { RoomShut, type Shut } from './RoomShut';
import { SharedRoomView } from './SharedRoomView';
import room from './room.module.css';
import styles from './send.module.css';

const PAGE = 12;
const nameOf = (p: DirectoryCard) => p.business_name ?? p.display_name;
const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  });

/**
 * One kept room goes to one professional. The page shows the very content that would be
 * shared; the yes names the fingerprint of it, and the server refuses anything else.
 */
export function SendRoom({ roomId, fetcher }: { roomId: string; fetcher?: typeof fetch }) {
  const [version, setVersion] = useState<number | null>(null);
  const [shut, setShut] = useState<Shut | null>(null);
  const [ticks, setTicks] = useState({ price: false, budget: false });
  const [preview, setPreview] = useState<RoomSharePreview | 'reading' | 'failed'>('reading');
  const [pros, setPros] = useState<DirectoryCard[] | 'reading' | 'failed'>('reading');
  const [more, setMore] = useState<string | null>(null);
  const [pro, setPro] = useState<DirectoryCard | null>(null);
  const [band, setBand] = useState<ProBudgetBand | ''>('');
  const [timeline, setTimeline] = useState<ConsultationTimeline | ''>('');
  const [note, setNote] = useState('');
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ to: string; conversation: string } | null>(null);
  const [shares, setShares] = useState<RoomShareList['data']>([]);
  // One id for one parcel, so that a lost answer never sends the room twice.
  const parcel = useRef<{ what: string; id: string } | null>(null);
  const turn = useRef(0);

  const readRoom = useCallback(async () => {
    const r = await memberFetch(`/home-rooms/${roomId}`, HomeRoomRead, {}, fetcher);
    if (!r.ok) return setShut(r.status === 401 ? 'signed-out' : r.status === 404 ? 'gone' : 'away');
    setShut(null);
    setVersion(Number(r.data.project.current));
  }, [roomId, fetcher]);

  const readShares = useCallback(async () => {
    const r = await memberFetch(`/home-rooms/${roomId}/shares`, RoomShareList, {}, fetcher);
    if (r.ok) setShares(r.data.data);
  }, [roomId, fetcher]);

  const readPros = useCallback(
    async (cursor: string | null) => {
      const r = await memberFetch(
        '/professionals/directory',
        DirectoryList,
        { method: 'POST', body: { limit: PAGE, ...(cursor ? { cursor } : {}) } },
        fetcher,
      );
      if (!r.ok) return setPros((p) => (Array.isArray(p) ? p : 'failed'));
      setPros((p) => (cursor && Array.isArray(p) ? [...p, ...r.data.data] : r.data.data));
      setMore(r.data.next_cursor);
    },
    [fetcher],
  );

  const readPreview = useCallback(async () => {
    if (version === null) return;
    const mine = ++turn.current;
    setPreview('reading');
    const yes = (b: boolean) => (b ? 'yes' : 'no');
    const r = await memberFetch(
      `/home-rooms/${roomId}/share-preview?version=${version}&price=${yes(ticks.price)}&budget=${yes(ticks.budget)}`,
      RoomSharePreview,
      {},
      fetcher,
    );
    // A slower answer to an earlier tick is not what is on the page now.
    if (mine === turn.current) setPreview(r.ok ? r.data : 'failed');
  }, [roomId, version, ticks, fetcher]);

  useEffect(() => {
    // Read from the server when the page opens; the answers set the state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void readRoom();
    void readShares();
    void readPros(null);
  }, [readRoom, readShares, readPros]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => void readPreview(), [readPreview]);

  const send = async () => {
    setAsked(true);
    if (!pro || !band || !timeline || typeof preview === 'string' || busy) return;
    const what = JSON.stringify([pro.id, preview.fingerprint, band, timeline, note.trim()]);
    if (parcel.current?.what !== what) parcel.current = { what, id: crypto.randomUUID() };
    setBusy(true);
    setError(null);
    const r = await memberFetch(
      `/home-rooms/${roomId}/send`,
      ConsultationCreated,
      {
        method: 'POST',
        headers: { 'idempotency-key': parcel.current.id },
        body: {
          consultation: {
            professional_id: pro.id,
            room_type: 'bedroom',
            budget_band: band,
            timeline,
            mode: 'message_first',
            client_msg_id: parcel.current.id,
            ...(note.trim() ? { message: note.trim() } : {}),
          },
          share: {
            room_id: roomId,
            version: preview.content.version,
            with_price: ticks.price,
            with_budget: ticks.budget,
            fingerprint: preview.fingerprint,
          },
        },
      },
      fetcher,
    );
    setBusy(false);
    if (r.ok) {
      setSent({ to: nameOf(pro), conversation: r.data.conversation.id });
      void readShares();
      window.scrollTo({ top: 0 });
      return;
    }
    if (r.code === 'INVALID_STATE') {
      setError(
        'The room has changed since you read it. Read it again below, then send. Nothing was shared.',
      );
      void readPreview();
    } else if (r.status === 0 || r.status >= 500)
      // The answer was lost, so the page cannot know. The same parcel again never sends twice.
      setError('No answer came back, so it may or may not have gone. Press Send again: it will not go twice.'); // prettier-ignore
    else
      setError(
        `${sendRefusal(r.status, r.code).replace('Your answers are kept. ', '')} Nothing was shared.`,
      );
  };

  if (shut)
    return (
      <RoomShut
        why={shut}
        next={`/studio/room/send?room=${roomId}`}
        onAgain={() => void readRoom()}
      />
    );
  const have = <WhoHasIt shares={shares} fetcher={fetcher} onChanged={() => void readShares()} />;
  if (sent)
    return (
      <div className={styles.page}>
        <header>
          <h1>Sent to {sent.to}</h1>
          <p>
            They can see the plan you read and the answers you gave. They reply in your messages.
          </p>
        </header>
        <p className={styles.row}>
          <ButtonLink href={`/messages/${sent.conversation}`}>Open the conversation</ButtonLink>
          <a className={room.link} href={`/studio/room?room=${roomId}`}>
            Back to my room
          </a>
        </p>
        {have}
      </div>
    );
  return (
    <div className={styles.page}>
      <header>
        <h1>Send my room</h1>
        <p>
          One professional sees this version of your room. Nothing is shared until you press Send,
          and you can take it back.
        </p>
      </header>

      <section aria-labelledby="send-who">
        <h2 id="send-who">Who to send it to</h2>
        {pros === 'reading' ? <p role="status">Reading the verified professionals</p> : null}
        {pros === 'failed' ? (
          <p role="alert">
            The professionals could not be read.{' '}
            <button type="button" className={room.link} onClick={() => void readPros(null)}>
              Try again
            </button>
          </p>
        ) : null}
        {Array.isArray(pros) && !pros.length ? (
          <p>No verified professional is taking requests yet.</p>
        ) : null}
        {Array.isArray(pros) && pros.length ? (
          <fieldset
            className={styles.pros}
            aria-describedby={asked && !pro ? 'who-error' : undefined}
          >
            <legend className="visually-hidden">Professional</legend>
            {pros.map((p) => (
              <label key={p.id}>
                <input
                  type="radio"
                  name="professional"
                  checked={pro?.id === p.id}
                  onChange={() => setPro(p)}
                />
                <span>
                  <span className={styles.strong}>{nameOf(p)}</span>
                  <span className={room.quiet}>
                    {[
                      p.primary_category.name,
                      ...p.localities.slice(0, 2).map((l) => l.name),
                      ...(p.is_sample ? ['Sample profile'] : ['Verified by Tatva']),
                    ].join(', ')}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
        ) : null}
        {asked && !pro ? (
          <p id="who-error" className={styles.error} role="alert">
            Choose a professional.
          </p>
        ) : null}
        {more ? (
          <button type="button" className={room.link} onClick={() => void readPros(more)}>
            Show more
          </button>
        ) : null}
      </section>

      <section aria-labelledby="send-what">
        <h2 id="send-what">What they will see</h2>
        <div className={styles.ticks}>
          <CheckboxField
            label="Show the example price"
            helper="At Tatva’s example rates. They quote their own."
            checked={ticks.price}
            onChange={(e) => setTicks({ ...ticks, price: e.target.checked })}
          />
          {typeof preview === 'string' || preview.budget_known || ticks.budget ? (
            <CheckboxField
              label="Show the budget I gave for this room"
              helper="The exact amount, as you typed it."
              checked={ticks.budget}
              onChange={(e) => setTicks({ ...ticks, budget: e.target.checked })}
            />
          ) : null}
        </div>
        {preview === 'failed' ? (
          <p role="alert">
            What they would see could not be read, so nothing can be sent.{' '}
            <button type="button" className={room.link} onClick={() => void readPreview()}>
              Try again
            </button>
          </p>
        ) : preview === 'reading' ? (
          <p role="status">Reading what they will see</p>
        ) : (
          <SharedRoomView content={preview.content} />
        )}
        <p className={room.quiet}>
          Not shared: the words you typed, your other versions, your other rooms and your phone
          number.
        </p>
      </section>

      <section aria-labelledby="send-request">
        <h2 id="send-request">Your request</h2>
        <p>These answers go with the room, so that they can reply in one message.</p>
        <div className={styles.fields}>
          <SelectField
            label="Budget for the whole work"
            value={band}
            error={asked && !band ? 'Choose a budget range.' : null}
            onChange={(e) => setBand(e.target.value as ProBudgetBand | '')}
          >
            <option value="">Choose</option>
            {BUDGET_BANDS.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="When do you want to start"
            value={timeline}
            error={asked && !timeline ? 'Choose a timeline.' : null}
            onChange={(e) => setTimeline(e.target.value as ConsultationTimeline | '')}
          >
            <option value="">Choose</option>
            {Object.entries(CONSULTATION_TIMELINE_LABELS).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </SelectField>
        </div>
        <TextAreaField
          label="Your message (optional)"
          helper="Do not put a phone number here."
          maxLength={CONSULTATION_MESSAGE_MAX}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </section>

      {error ? (
        <p className={room.look} role="alert">
          {error}
        </p>
      ) : null}
      <div className={styles.row}>
        <Button
          loading={busy}
          loadingLabel="Sending"
          disabled={typeof preview === 'string'}
          onClick={() => void send()}
        >
          {pro ? `Send my room to ${nameOf(pro)}` : 'Send my room'}
        </Button>
        <a className={room.link} href={`/studio/room?room=${roomId}`}>
          Back to my room
        </a>
      </div>
      {have}
    </div>
  );
}

/** Who can see this room now, and who could. */
function WhoHasIt({
  shares,
  fetcher,
  onChanged,
}: {
  shares: RoomShareList['data'];
  fetcher?: typeof fetch;
  onChanged: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  if (!shares.length) return null;
  const back = async (id: string) => {
    setBusy(id);
    const r = await memberFetch(`/room-shares/${id}/withdraw`, null, { method: 'POST' }, fetcher);
    setBusy(null);
    setFailed(!r.ok);
    if (r.ok) onChanged();
  };
  return (
    <section aria-labelledby="send-have">
      <h2 id="send-have">Who has this room</h2>
      <ul className={styles.have}>
        {shares.map((s) => (
          <li key={s.id}>
            <span>
              <span className={styles.strong}>{s.professional ?? 'A former member'}</span>
              <span className={room.quiet}>
                {s.withdrawn_at
                  ? `Version ${s.version}, taken back on ${day(s.withdrawn_at)}`
                  : `Version ${s.version}, sent on ${day(s.shared_at)}${s.with_price ? ', with the example price' : ''}${s.with_budget ? ', with your budget' : ''}`}
              </span>
            </span>
            {s.withdrawn_at ? null : (
              <Button
                variant="secondary"
                size="sm"
                loading={busy === s.id}
                loadingLabel="Taking it back"
                aria-label={`Take the room back from ${s.professional ?? 'a former member'}`}
                onClick={() => void back(s.id)}
              >
                Take it back
              </Button>
            )}
          </li>
        ))}
      </ul>
      {failed ? (
        <p className={room.look} role="alert">
          It could not be taken back just now, so they can still see it. Try again.
        </p>
      ) : null}
      <p className={room.quiet}>
        Taking it back removes the room from their screen at once. What they already read or wrote
        down stays with them.
      </p>
    </section>
  );
}
