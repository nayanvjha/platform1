import {
  ProjectBrain,
  REQUIREMENT_STATUS_LABELS,
  type Approval,
  type BrainAttention,
  type BrainEvidence,
  type BrainSource,
  type MeasurementState,
} from '@tatva/contracts';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { api } from '@/lib/api';
import { formatDay, formatTime } from '@/lib/dates';
import { useLoad } from '@/lib/design';
import { localised, useLocale } from '@/lib/i18n';
import { space } from '@/theme';
import { Button } from '../Button';
import { ListRow, StatusPill } from '../Display';
import { BottomSheet } from '../Overlays';
import { Banner, Skeleton, useOffline } from '../States';
import { Text } from '../Text';
import { factWords } from '@/lib/journey-words';

const enc = encodeURIComponent;

/** P2.3 (design parity 027): the one route the Brain sheet reads. */
export const brainApi = {
  read: (id: string) =>
    api.request(`/home-projects/${enc(id)}/brain`, { schema: ProjectBrain, screenId: 'EC-J-06' }),
};

/** The Brain sheet's words (P0.1 locale convention: English complete, other locales override). */
export const BRAIN_COPY = localised({
  en: {
    title: 'Project Brain',
    sections: {
      attention: 'Needs a person',
      asked: 'What you asked for',
      decisions: 'Decisions',
      approvals: 'Approvals',
      finishes: 'Chosen finishes',
      constraints: 'Budget and constraints',
      rooms: 'Rooms',
    },
    kind: { conflict: 'Conflict', open: 'Open', room_no_size: 'No size' },
    resolve: 'Resolve',
    resolveLabel: (what: string) => `Resolve: ${what}`,
    evidence: {
      verified_source: 'Verified source',
      project_provided: 'Project-provided',
      calculated: 'Calculated',
      inferred: 'Inferred',
      generated: 'Generated',
    } satisfies Record<BrainEvidence, string>,
    size: {
      estimated: 'Estimated size',
      calibrated: 'Calibrated size',
      site_verified: 'Site-verified size',
    } satisfies Record<MeasurementState, string>,
    confirmed: (name: string, version: number, day: string) =>
      `Confirmed by ${name} on plan version ${version}, ${day}`,
    remembered: (day: string) => `You asked Tatva AI to remember this, ${day}`,
    source: {
      brief: 'brief',
      requirements: 'requirements',
      decisions: 'decisions',
      approvals: 'approvals',
      plan: 'plan',
      rooms: 'rooms',
      finishes: 'finishes',
      estimates: 'estimates',
      remembered: 'what you asked Tatva AI to remember',
    } satisfies Record<BrainSource, string>,
    planVersion: (v: number) => `plan version ${v}`,
    readFrom: (sources: string, time: string) => `Read from: ${sources}. Updated ${time}.`,
    refresh: 'Refresh',
    empty:
      'Nothing here yet. Write a brief or start a plan, and what this project knows shows here, with where each fact came from.',
    loadFailed: 'The Project Brain could not load. Try again.',
    offline: "You're offline. Connect to read the Project Brain.",
    tryAgain: 'Try again',
    /** Between two short facts on one line (P3.1: Hindi uses its own full stop). */
    sep: '. ',
  },
  // P3.1 (115): "Project Brain" stays the product's name, as reference 115 draws it. Hindi needs a
  // native speaker's review before it is switched on (TODO(P3.1-hi-review)).
  hi: {
    sections: {
      attention: 'किसी व्यक्ति का ध्यान चाहिए',
      asked: 'आपने क्या माँगा',
      decisions: 'फ़ैसले',
      approvals: 'मंज़ूरियाँ',
      finishes: 'चुनी गई फ़िनिश',
      constraints: 'बजट और सीमाएँ',
      rooms: 'कमरे',
    },
    kind: { conflict: 'टकराव', open: 'खुला', room_no_size: 'नाप नहीं' },
    resolve: 'सुलझाएँ',
    resolveLabel: (what: string) => `सुलझाएँ: ${what}`,
    evidence: {
      verified_source: 'सत्यापित स्रोत से',
      project_provided: 'प्रोजेक्ट से मिला',
      calculated: 'गणना से',
      inferred: 'अंदाज़े से',
      generated: 'बनाया गया',
    },
    size: {
      estimated: 'अनुमानित नाप',
      calibrated: 'अंशांकित नाप',
      site_verified: 'साइट पर जाँचा गया नाप',
    },
    confirmed: (name: string, version: number, day: string) =>
      `${name} ने नक्शे के संस्करण ${version} पर पुष्टि की, ${day}`,
    remembered: (day: string) => `आपने Tatva AI से इसे याद रखने को कहा, ${day}`,
    source: {
      brief: 'ज़रूरतें',
      requirements: 'माँगें',
      decisions: 'फ़ैसले',
      approvals: 'मंज़ूरियाँ',
      plan: 'नक्शा',
      rooms: 'कमरे',
      finishes: 'फ़िनिश',
      estimates: 'अनुमान',
      remembered: 'जो आपने Tatva AI से याद रखने को कहा',
    },
    planVersion: (v: number) => `नक्शे का संस्करण ${v}`,
    readFrom: (sources: string, time: string) => `इनसे पढ़ा गया: ${sources}। ${time} को अपडेट हुआ।`,
    refresh: 'ताज़ा करें',
    empty:
      'अभी यहाँ कुछ नहीं है। अपनी ज़रूरतें लिखें या नक्शा शुरू करें, फिर यह प्रोजेक्ट जो जानता है वह यहाँ दिखेगा, और हर बात कहाँ से आई।',
    loadFailed: 'Project Brain नहीं खुल सका। फिर कोशिश करें।',
    offline: 'आप ऑफ़लाइन हैं। Project Brain पढ़ने के लिए इंटरनेट से जुड़ें।',
    tryAgain: 'फिर कोशिश करें',
    sep: '। ',
  },
});

/** The "Read from" line: the records this read used, with the plan version where there is one. */
export function readFromLine(b: ProjectBrain): string {
  const words = b.sources.map((s) =>
    s === 'plan' && b.plan_version !== null
      ? BRAIN_COPY.planVersion(b.plan_version)
      : BRAIN_COPY.source[s],
  );
  return BRAIN_COPY.readFrom(words.join(', '), formatTime(b.generated_at));
}

const PILL = {
  conflict: { tone: 'danger', icon: 'status-attention' },
  open: { tone: 'neutral', icon: 'status-pending' },
  room_no_size: { tone: 'warning', icon: 'status-warning' },
} as const;

/** One fact in words, with the lines that say where it came from. */
export function Fact({
  text,
  lines,
  testID,
}: {
  text: string;
  lines: (string | null | undefined)[];
  testID?: string;
}) {
  const shown = lines.filter((l): l is string => !!l);
  return (
    <View
      style={styles.fact}
      accessible
      accessibilityLabel={[text, ...shown].join(BRAIN_COPY.sep)}
      testID={testID}
    >
      <Text variant="body">{text}</Text>
      {shown.map((l, i) => (
        <Text key={i} variant="caption" tone="tertiary">
          {l}
        </Text>
      ))}
    </View>
  );
}

/** What a person settled, with who and when. */
export function DecisionFact({ decision: d }: { decision: ProjectBrain['decisions'][number] }) {
  return (
    <Fact
      text={d.label}
      lines={[
        d.source === 'confirmation' && d.by_name && d.version
          ? BRAIN_COPY.confirmed(d.by_name, d.version, formatDay(d.at))
          : BRAIN_COPY.remembered(formatDay(d.at)),
        BRAIN_COPY.evidence[d.evidence],
      ]}
    />
  );
}

/** A room on the plan, its area, and how sure its size is. */
export function RoomFact({ room: r }: { room: ProjectBrain['rooms'][number] }) {
  return (
    <Fact
      text={r.text}
      lines={[
        r.detail,
        [BRAIN_COPY.evidence[r.evidence], r.size ? BRAIN_COPY.size[r.size] : null]
          .filter(Boolean)
          .join(BRAIN_COPY.sep),
      ]}
      testID={`brain-room-${r.key}`}
    />
  );
}

function Section({
  id,
  title,
  count,
  open,
  onToggle,
  children,
}: {
  id: string;
  title: string;
  count: number;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  if (count === 0) return null;
  return (
    <View testID={`brain-section-${id}`}>
      <ListRow
        title={title}
        value={String(count)}
        expanded={open}
        onPress={onToggle}
        testID={`brain-toggle-${id}`}
      />
      {open ? <View style={styles.body}>{children}</View> : null}
    </View>
  );
}

/**
 * P2.3 (design parity 027): the Project Brain sheet over the home project hub. One read of
 * `GET /home-projects/:id/brain`, a synthesis the server computes from the project's existing
 * records (North Star section 4: a way of reading the spine, not a new store). Each fact shows
 * its evidence label; each room its size confidence. "Resolve" opens where a person settles it:
 * the Brief (requirement list) or the plan. A project with nothing yet shows a real empty state.
 */
export function ProjectBrainSheet({
  projectId,
  name,
  onClose,
  onResolveBrief,
  approvalLine,
}: {
  projectId: string;
  name?: string;
  onClose: () => void;
  /** Opens the hub's Brief mode, where the owner or the professional confirms requirements. */
  onResolveBrief: () => void;
  /** The hub's own words for an approval row, so both read the same. */
  approvalLine: (a: Approval) => { title: string; detail: string };
}) {
  useLocale(); // P3.1: re-render on a language change (Hindi, screens 114 to 119)
  const offline = useOffline();
  const brain = useLoad(() => brainApi.read(projectId), `hp-brain:${projectId}`);
  const [open, setOpen] = useState<Record<string, boolean>>({ attention: true });
  const toggle = (k: string) => setOpen((o) => ({ ...o, [k]: !o[k] }));
  const b = brain.data;
  const C = BRAIN_COPY;

  const resolve = (a: BrainAttention) => {
    if (a.resolve === 'plan' && b?.plan_id) {
      onClose();
      router.push(`/plans/${enc(b.plan_id)}`);
      return;
    }
    onClose();
    onResolveBrief();
  };

  const counts = b
    ? [
        b.attention.length,
        b.asked.length,
        b.decisions.length,
        b.approvals?.length ?? 0,
        b.finishes.length,
        b.constraints.length,
        b.rooms.length,
      ]
    : [];
  const nothing = b !== null && counts.every((n) => n === 0);

  const footer = b ? (
    <View style={styles.footer}>
      <Text variant="caption" tone="tertiary" style={styles.flex} testID="brain-read-from">
        {readFromLine(b)}
      </Text>
      <Button
        label={C.refresh}
        icon="refresh"
        variant="secondary"
        size="sm"
        fullWidth={false}
        onPress={brain.reload}
        testID="brain-refresh"
      />
    </View>
  ) : undefined;

  return (
    <BottomSheet visible onClose={onClose} title={C.title} footer={footer}>
      <View testID="brain-sheet" style={styles.sheet}>
        {name ? (
          <Text variant="small" tone="secondary">
            {name}
          </Text>
        ) : null}
        {!b && !brain.error ? <Skeleton preset="row" /> : null}
        {brain.error && !b ? (
          <View style={styles.body}>
            <Banner tone="neutral" title={offline ? C.offline : C.loadFailed} />
            <Button label={C.tryAgain} variant="secondary" onPress={brain.reload} />
          </View>
        ) : null}
        {nothing ? (
          <Text variant="small" tone="secondary" testID="brain-empty">
            {C.empty}
          </Text>
        ) : null}
        {b ? (
          <>
            <Section
              id="attention"
              title={C.sections.attention}
              count={b.attention.length}
              open={!!open.attention}
              onToggle={() => toggle('attention')}
            >
              {b.attention.map((a) => (
                <View key={a.key} style={styles.attention} testID={`brain-attention-${a.key}`}>
                  <View style={styles.row}>
                    <StatusPill
                      tone={PILL[a.kind].tone}
                      icon={PILL[a.kind].icon}
                      label={C.kind[a.kind]}
                    />
                    {a.resolve === 'brief' || b.plan_id ? (
                      <Button
                        label={C.resolve}
                        variant="tertiary"
                        size="sm"
                        fullWidth={false}
                        trailingIcon="chevron-right"
                        accessibilityLabel={C.resolveLabel(a.text)}
                        onPress={() => resolve(a)}
                        testID={`brain-resolve-${a.key}`}
                      />
                    ) : null}
                  </View>
                  <Fact text={factWords(a.text)} lines={[a.detail, C.evidence[a.evidence]]} />
                </View>
              ))}
            </Section>
            <Section
              id="asked"
              title={C.sections.asked}
              count={b.asked.length}
              open={!!open.asked}
              onToggle={() => toggle('asked')}
            >
              {b.asked.map((r) => (
                <Fact
                  key={r.key}
                  text={`${REQUIREMENT_STATUS_LABELS[r.status]}: ${r.text}`}
                  lines={[r.detail, C.evidence[r.evidence]]}
                />
              ))}
            </Section>
            <Section
              id="decisions"
              title={C.sections.decisions}
              count={b.decisions.length}
              open={!!open.decisions}
              onToggle={() => toggle('decisions')}
            >
              {b.decisions.map((d) => (
                <DecisionFact key={d.key} decision={d} />
              ))}
            </Section>
            <Section
              id="approvals"
              title={C.sections.approvals}
              count={b.approvals?.length ?? 0}
              open={!!open.approvals}
              onToggle={() => toggle('approvals')}
            >
              {(b.approvals ?? []).map((a) => {
                const l = approvalLine(a);
                return (
                  <Fact key={a.id} text={l.title} lines={[l.detail, C.evidence.project_provided]} />
                );
              })}
            </Section>
            <Section
              id="finishes"
              title={C.sections.finishes}
              count={b.finishes.length}
              open={!!open.finishes}
              onToggle={() => toggle('finishes')}
            >
              {b.finishes.map((f) => (
                <Fact
                  key={f.key}
                  text={factWords(f.text)}
                  lines={[f.detail, C.evidence[f.evidence]]}
                />
              ))}
            </Section>
            <Section
              id="constraints"
              title={C.sections.constraints}
              count={b.constraints.length}
              open={!!open.constraints}
              onToggle={() => toggle('constraints')}
            >
              {b.constraints.map((f) => (
                <Fact
                  key={f.key}
                  text={factWords(f.text)}
                  lines={[f.detail, C.evidence[f.evidence]]}
                />
              ))}
            </Section>
            <Section
              id="rooms"
              title={C.sections.rooms}
              count={b.rooms.length}
              open={!!open.rooms}
              onToggle={() => toggle('rooms')}
            >
              {b.rooms.map((r) => (
                <RoomFact key={r.key} room={r} />
              ))}
            </Section>
          </>
        ) : null}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  sheet: { gap: space[8] },
  body: { gap: space[12], paddingBottom: space[8] },
  fact: { gap: space[2] },
  attention: { gap: space[4] },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  footer: { flexDirection: 'row', alignItems: 'center', gap: space[12] },
  flex: { flex: 1 },
});
