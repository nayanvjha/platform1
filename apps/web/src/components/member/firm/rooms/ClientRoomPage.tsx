'use client';

import { firmRoleCan, type CostChange, type CostSheetRead } from '@tatva/contracts';
import type { Project } from '../../../room-view/types';
import { Button } from '@tatva/ui-web/ui/Button';
import { TextAreaField } from '@tatva/ui-web/ui/Field';
import { Tabs, tabId, tabPanelId } from '@tatva/ui-web/ui/Tabs';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Room } from '../../../room/Room';
import { serverEngine, type Engine } from '../../../room/room-engine';
import { currentVersion, money } from '../../../room/room-model';
import spine from '../../spine.module.css';
import { costApi, type CostApi } from '../cost-api';
import { CostView } from '../CostPage';
import { FIRM_PATHS, firmClient, firmProblem } from '../firm-client';
import { useFirmRead } from '../use-firm-read';
import { BriefTab } from './BriefTab';
import { CostTab } from './CostTab';
import { proposalApi, type ProposalApi } from '../proposal-api';
import { ProposalDeskTab, ProposalTab } from './ProposalTab';
import { roomsApi, type RoomsApi } from './rooms-api';
import { siteApi, type SiteApi } from '../site-api';
import { SiteWork } from '../SiteWork';
import styles from './rooms.module.css';
import { useRoom } from './use-room';

interface Ids {
  firmId: string;
  jobId: string;
}
/** The firm and the job a room belongs to, both read through the firm's own checks. */
function useJob({ firmId, jobId }: Ids) {
  const { data: firm, wait } = useFirmRead(useCallback(() => firmClient.get(firmId), [firmId]));
  const {
    data: job,
    wait: jobWait,
    again,
  } = useFirmRead(useCallback(() => firmClient.job(firmId, jobId), [firmId, jobId]));
  return { firm, job, wait: wait ?? jobWait, again };
}

/** A room starts with what the client wrote, wherever they wrote it. They need no account. */
export function NewClientRoom({ firmId, jobId }: Ids) {
  const router = useRouter();
  const { firm, job, wait } = useJob({ firmId, jobId });
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!firm || !job) return wait;
  const open = job.status === 'open' || job.status === 'approved';
  const start = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return setError('Paste what the client wrote first.');
    setBusy(true);
    setError(null);
    const api = roomsApi(firmId, jobId);
    try {
      const rates = await api.rates();
      const { project } = await serverEngine().run(null, { do: 'take', words: text, rates });
      const r = await api.save(project, null);
      if (r.ok) return router.replace(FIRM_PATHS.room(firmId, jobId, project.id));
      setError(firmProblem(r));
    } catch {
      setError('That did not go through. Your text is still here. Try again.');
    }
    setBusy(false);
  };
  return (
    <article className={spine.page} aria-labelledby="room-title">
      <Link href={FIRM_PATHS.job(firmId, jobId)}>{job.title}</Link>
      <h1 id="room-title" className="t-title-1">
        A bedroom for {job.client.name}
      </h1>
      {!open || !firmRoleCan(firm.role, 'price.write') ? (
        <p>{open ? 'Your role in this firm cannot start a room.' : 'This job is closed.'}</p>
      ) : (
        <form className={styles.start} noValidate onSubmit={(e) => void start(e)}>
          <TextAreaField
            label="Paste what the client wrote"
            helper="In English or Hindi. For one bedroom. It stays inside your firm."
            rows={8}
            maxLength={4_000}
            value={text}
            error={error}
            onChange={(e) => setText(e.target.value)}
          />
          <div>
            <Button type="submit" loading={busy} loadingLabel="Reading">
              Read the message
            </Button>
          </div>
        </form>
      )}
    </article>
  );
}

/** One client's room: the brief, the design, the cost and the proposal of the same version. */
export function ClientRoomPage({
  roomId,
  itemRates,
  proposals,
  site,
  open = null,
  ...ids
}: Ids & {
  roomId: string;
  itemRates?: true | undefined;
  proposals?: true | undefined;
  site?: true | undefined;
  open?: Tab | null | undefined;
}) {
  const [tab, setTab] = useState<Tab | null>(open);
  const { firmId, jobId } = ids;
  const { firm, job, wait, again: jobAgain } = useJob(ids);
  const [round, setRound] = useState(0);
  const api = useMemo(() => roomsApi(firmId, jobId), [firmId, jobId]);
  const costs = useMemo(
    () => (itemRates ? costApi(firmId, roomId) : undefined),
    [itemRates, firmId, roomId],
  );
  // A proposal is made from the cost sheet, so it needs both switches.
  const desk = useMemo(
    () => (itemRates && proposals ? proposalApi(firmId, roomId) : undefined),
    [itemRates, proposals, firmId, roomId],
  );
  const work = useMemo(
    () => (site ? siteApi(firmId, jobId, roomId) : undefined),
    [site, firmId, jobId, roomId],
  );
  const {
    data: room,
    again,
    wait: roomWait,
  } = useFirmRead(
    useCallback(async () => {
      const r = await api.open(roomId);
      // A room of another job of this firm is not this page.
      return r.ok && r.data.job_id !== jobId
        ? ({ ok: false, status: 404, code: 'NOT_FOUND', details: {} } as const)
        : r;
    }, [api, roomId, jobId]),
  );
  if (!firm || !job) return wait;
  if (!room) return roomWait;
  const closed = job.status !== 'open' && job.status !== 'approved';
  return (
    <ClientRoom
      key={`${round}.${room.revision}`}
      api={api}
      costs={costs}
      desk={desk}
      site={work}
      firmId={firmId}
      tab={tab}
      onTab={setTab}
      firmName={firm.name}
      clientName={job.client.name}
      back={{ href: FIRM_PATHS.job(firmId, jobId), label: job.title }}
      first={{ project: room.project as unknown as Project, revision: room.revision }}
      readOnly={
        closed
          ? 'This job is closed. The room can be read, not changed.'
          : firmRoleCan(firm.role, 'price.write')
            ? null
            : 'Your role in this firm reads rooms and does not change them.'
      }
      onReload={() => {
        jobAgain();
        again();
        setRound(round + 1);
      }}
    />
  );
}

type Tab = 'brief' | 'design' | 'cost' | 'proposal' | 'site';
const SAVING = { saved: 'Saved for your firm', saving: 'Saving' } as const;

export function ClientRoom({
  api,
  costs,
  desk,
  site,
  firmId,
  tab: chosen = null,
  onTab,
  firmName,
  clientName,
  back,
  first,
  readOnly,
  onReload,
  engine,
}: {
  api: RoomsApi;
  /** The firm prices item by item: its cost sheet is the one price on every tab. */
  costs?: CostApi | undefined;
  /** The firm sends proposals. */
  desk?: ProposalApi | undefined;
  /** The work after the client agreed. */
  site?: SiteApi | undefined;
  firmId: string;
  tab?: Tab | null;
  onTab: (t: Tab) => void;
  firmName: string;
  clientName: string;
  back: { href: string; label: string };
  first: { project: Project; revision: number };
  readOnly: string | null;
  onReload: () => void;
  engine?: Engine;
}) {
  const r = useRoom(api, first, engine);
  const { project, saving } = r;
  const v = currentVersion(project);
  const tab = (chosen === 'site' && !site ? null : chosen) ?? (v ? 'design' : 'brief');
  const setTab = onTab;
  const [read, setRead] = useState<CostSheetRead | null>(null);
  const [priceTry, setPriceTry] = useState({ n: 0, failed: false });
  const n = v?.n;
  // The sheet is made from what the server keeps, so it waits for the save.
  useEffect(() => {
    if (!costs || n === undefined || saving !== 'saved') return;
    let live = true;
    void costs.read(n).then((x) => {
      if (!live) return;
      if (x.ok) setRead(x.data);
      setPriceTry((t) => ({ ...t, failed: !x.ok }));
    });
    return () => {
      live = false;
    };
  }, [costs, n, saving, priceTry.n]);
  const sheet = costs ? (read && read.sheet.version === n ? read : null) : undefined;
  const waitsFor = project.proposal?.id;
  const [change, setChange] = useState<CostChange | 'failed' | null>(null);
  // The change that waits for an answer, at the same rates as the sheet.
  useEffect(() => {
    if (!costs || !waitsFor || saving !== 'saved') return;
    let live = true;
    void costs.change().then((x) => {
      if (live) setChange(x.ok ? x.data : 'failed');
    });
    return () => {
      live = false;
    };
  }, [costs, waitsFor, saving]);
  const total = sheet === undefined ? v?.estimate.total_paise : sheet?.sheet.total_paise;
  // A rate set on the sheet is the new price here too; another material is a new version of the room.
  const sheetApi = useMemo<CostApi | undefined>(
    () =>
      costs && {
        ...costs,
        setRate: async (b) => {
          const x = await costs.setRate(b);
          if (x.ok) setRead(x.data);
          return x;
        },
        swap: async (...a) => {
          const x = await costs.swap(...a);
          if (x.ok) onReload();
          return x;
        },
      },
    [costs, onReload],
  );
  const { brief } = r;
  // Work on top of a colleague's newer room, or on a job that was closed, could never be kept.
  const stuck = saving === 'changed_elsewhere' || saving === 'closed';
  const locked = stuck ? 'Nothing more can be changed until you open it again.' : readOnly;
  const waiting = (
    <p>
      There is no design yet.{' '}
      <button type="button" className={styles.link} onClick={() => setTab('brief')}>
        Check the brief first
      </button>
    </p>
  );
  return (
    <article className={spine.page} aria-labelledby="room-title">
      <Link href={back.href}>{back.label}</Link>
      <div className={spine.head}>
        <h1 id="room-title" className="t-title-1">
          Bedroom for {clientName}
        </h1>
        <p className={styles.now} data-testid="room-now">
          {v ? (
            <>
              <span>Version {v.n}</span>{' '}
              <strong>{total === undefined ? 'Pricing' : money(total)}</strong>
            </>
          ) : (
            <span>Brief only</span>
          )}
        </p>
      </div>
      {saving === 'saved' || saving === 'saving' ? (
        <p className={styles.quiet} role="status">
          {readOnly ?? SAVING[saving]}
        </p>
      ) : (
        <div className={styles.stop} role="alert">
          <p>
            {saving === 'changed_elsewhere'
              ? 'A colleague changed this room first. Your last step is not saved. Open the room again to see theirs.'
              : saving === 'closed'
                ? 'This job was closed. Your last step is not saved.'
                : 'Your last step is not saved yet. Keep this page open.'}
          </p>
          <Button variant="secondary" size="sm" onClick={stuck ? onReload : r.saveAgain}>
            {stuck ? 'Open it again' : 'Save again'}
          </Button>
        </div>
      )}
      <Tabs<Tab>
        label="Parts of this room"
        idPrefix="room"
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'brief', label: 'Brief' },
          { key: 'design', label: 'Design' },
          { key: 'cost', label: 'Cost' },
          { key: 'proposal', label: 'Proposal' },
          ...(site ? [{ key: 'site' as const, label: 'Site' }] : []),
        ]}
      />
      <div role="tabpanel" id={tabPanelId('room', tab)} aria-labelledby={tabId('room', tab)}>
        {r.failed && tab !== 'design' ? (
          <div className={styles.stop} role="alert">
            <p>{r.failed.why} Nothing was changed.</p>
            <Button variant="secondary" size="sm" onClick={() => void r.run(r.failed!.job)}>
              Try again
            </Button>
          </div>
        ) : null}
        {sheet === null && priceTry.failed ? (
          <div className={styles.stop} role="alert">
            <p>The price could not be worked out just now.</p>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setPriceTry({ n: priceTry.n + 1, failed: false })}
            >
              Try again
            </Button>
          </div>
        ) : null}
        {tab === 'site' && site ? (
          <SiteWork api={site} client={clientName} onProposal={() => setTab('proposal')} />
        ) : !brief && (tab === 'brief' || tab === 'proposal') ? (
          r.failed ? null : (
            <p role="status">Reading the brief</p>
          )
        ) : tab === 'brief' && brief ? (
          <BriefTab
            brief={brief}
            version={v?.n ?? null}
            busy={r.busy}
            readOnly={locked !== null}
            onFix={(change, walls) => r.run({ do: 'correct', change, walls })}
            onMessage={(words) => void r.run({ do: 'take', words })}
            onDesign={() =>
              void r.run({ do: 'design' }, () => {
                setTab('design');
                // The design is seen from its top, not from where the button was.
                window.scrollTo({ top: 0 });
              })
            }
          />
        ) : !v ? (
          waiting
        ) : tab === 'design' ? (
          <Room
            project={project}
            reply={r.reply}
            busy={r.busy}
            failed={r.failed}
            run={(job, done) => void r.run(job, done)}
            whose="client"
            readOnly={locked}
            cost={sheet && sheet.sheet}
            change={costs && (change === 'failed' || change?.change === waitsFor ? change : null)}
          />
        ) : sheet === null ? (
          priceTry.failed ? null : (
            <p role="status">Working out the price</p>
          )
        ) : tab === 'cost' ? (
          sheet && sheetApi ? (
            <div className={styles.cost}>
              <CostView key={v.n} api={sheetApi} first={sheet} write={locked === null} inside />
            </div>
          ) : (
            <CostTab version={v} />
          )
        ) : brief && desk ? (
          saving === 'saved' ? (
            <ProposalDeskTab
              key={v.n}
              api={desk}
              brief={brief}
              write={locked === null}
              firm={{ id: firmId, name: firmName }}
              projectId={project.id}
              onCost={() => setTab('cost')}
            />
          ) : (
            <p role="status">Saving this version first</p>
          )
        ) : brief ? (
          <ProposalTab
            version={v}
            brief={brief}
            firm={firmName}
            client={clientName}
            cost={sheet?.sheet}
          />
        ) : null}
      </div>
    </article>
  );
}
