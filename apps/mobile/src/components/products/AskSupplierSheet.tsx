import { uuidV4 } from '@tatva/core';
import { SHOP_COPY } from '@tatva/contracts';
import type { CatalogueVariant, CatalogueVariantFinish } from '@tatva/contracts';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ApiError } from '@/lib/api';
import { useLoad } from '@/lib/design';
import { useFeatureSnapshot } from '@/lib/features';
import { productsApi, variantSizeText } from '@/lib/products';
import { spineApi, spineOn } from '@/lib/project-spine';
import { color, radius, size, space } from '@/theme';
import { PrivateImage } from '../ai/PrivateImage';
import { Button } from '../Button';
import { Checkbox, Radio } from '../Choice';
import { BottomSheet } from '../Overlays';
import { Banner, useOffline } from '../States';
import { Text } from '../Text';
import { TextField } from '../TextField';
import { ASK_APP as A, SAMPLE_APP } from './copy';

/** The words for a failed ask: the hourly limit, a supplier that stopped taking questions, else retry. */
export function askError(e: unknown, failed: string = A.failed): string {
  if (e instanceof ApiError) {
    if (e.status === 429) return A.limit;
    if (e.code === 'SUPPLIER_NOT_ENQUIRABLE' || e.status === 404) return A.unavailable;
  }
  return failed;
}

/** The finish shown for a size: the one picked if this size has it, else its default, else none. */
export function finishFor(
  variant: CatalogueVariant | null,
  slug: string | null,
): CatalogueVariantFinish | null {
  const all = variant?.finishes ?? [];
  return all.find((f) => f.slug === slug) ?? all.find((f) => f.is_default) ?? all[0] ?? null;
}

/**
 * P2.15: the message a sample request sends, line by line, from the product's own size and finish
 * and (only when ticked) the project's name, then the member's note. It is the `body` the existing
 * route already takes, so the supplier reads it in their enquiries with no new field, and every
 * installed app and the supplier portal read it as they read any question.
 */
export function sampleMessage(p: {
  productName: string;
  variant: CatalogueVariant | null;
  finish: CatalogueVariantFinish | null;
  projectName: string | null;
  note: string;
}): string {
  const lines = [SAMPLE_APP.line(p.productName)];
  if (p.variant) lines.push(SAMPLE_APP.sizeLine(p.variant.label, variantSizeText(p.variant)));
  if (p.finish) lines.push(SAMPLE_APP.finishLine(p.finish.label));
  if (p.projectName) lines.push(SAMPLE_APP.projectLine(p.projectName));
  const note = p.note.trim();
  return note ? `${lines.join('\n')}\n\n${note}` : lines.join('\n');
}

const BODY_MAX = 2000;

type Picked = { id: string; name: string };

/**
 * EC-P-06 "Ask the supplier" on the phone (EC-017, D-EC-1707, D-EC-12: enquiries only, no
 * checkout). The member writes a question and ticks the consent line each time: their first name
 * and the question are shared, never their phone number. One client id per question, so a retry
 * after a dropped connection is a safe replay. Offline the send is off with its reason.
 *
 * Design parity P2.15 (screen 071) adds `mode="sample"`: "Ask for a sample" with the size and
 * finish picked from the product's own sizes (`variants`, each with its `finishes`), and, while
 * the project spine is on, the member's project named in the message (the same `GET /me/projects`
 * list and owner-or-editor rule as P1.3's board picker). The member reads the whole message before
 * ticking the same consent line (D-EC-1707, version unchanged), so nothing reaches the supplier
 * that they did not see.
 */
export function AskSupplierSheet({
  visible,
  onClose,
  productId,
  supplierName,
  mode = 'question',
  productName = '',
  variants = [],
  initialText = '',
  picture,
  onSent,
}: {
  visible: boolean;
  onClose: () => void;
  productId: string;
  supplierName: string;
  mode?: 'question' | 'sample';
  productName?: string;
  variants?: readonly CatalogueVariant[];
  /** SMC-26: the question to start from; the member reads it, may change it, and agrees to it. */
  initialText?: string;
  /** AI-09: one Tatva AI picture the member may send along. Off until they tick it, every time. */
  picture?: { outputId: string; fileId: string };
  onSent?: () => void;
}) {
  const offline = useOffline();
  const spine = spineOn(useFeatureSnapshot());
  const sample = mode === 'sample';
  const [text, setText] = useState(initialText);
  const [consent, setConsent] = useState(false);
  const [sharePicture, setSharePicture] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentId, setSentId] = useState<string | null>(null);
  const [variantId, setVariantId] = useState<string | null>(null);
  const [finishSlug, setFinishSlug] = useState<string | null>(null);
  const [project, setProject] = useState<Picked | null>(null);
  // Kept across retries of the same question; a new question gets a new id.
  const clientId = useRef(uuidV4());

  // Derived in render: the first size until one is picked; the finish follows the size.
  const variant = variants.find((v) => v.id === variantId) ?? variants[0] ?? null;
  const finish = finishFor(variant, finishSlug);
  const lines = sample
    ? sampleMessage({
        productName,
        variant,
        finish,
        projectName: project?.name ?? null,
        note: '',
      })
    : '';
  const noteMax = Math.max(0, BODY_MAX - lines.length - 2);

  const send = async () => {
    if (!sample && !text.trim()) return setError(A.needText);
    if (!consent) return setError(A.needConsent);
    const body = sample
      ? sampleMessage({
          productName,
          variant,
          finish,
          projectName: project?.name ?? null,
          note: text,
        })
      : text.trim();
    if (body.length > BODY_MAX) return setError(SAMPLE_APP.tooLong);
    setBusy(true);
    setError(null);
    try {
      const r = await productsApi.ask(
        productId,
        body,
        clientId.current,
        picture && sharePicture ? picture.outputId : null,
      );
      setSentId(r.enquiry.id);
      clientId.current = uuidV4();
      onSent?.();
    } catch (e) {
      // The picture is still being checked, or was held: the question can go without it.
      const held = picture && sharePicture && e instanceof ApiError && 'state' in e.details;
      if (held) setSharePicture(false);
      setError(held ? SHOP_COPY.pictureHeld : askError(e, sample ? SAMPLE_APP.failed : A.failed));
    } finally {
      setBusy(false);
    }
  };

  const close = () => {
    onClose();
    if (sentId) {
      setText(initialText);
      setConsent(false);
      setSharePicture(false);
      setSentId(null);
      setVariantId(null);
      setFinishSlug(null);
      setProject(null);
    }
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={close}
      title={sample ? SAMPLE_APP.title(supplierName) : A.title(supplierName)}
      footer={
        sentId ? (
          <Button
            label={A.open}
            onPress={() => {
              close();
              router.push(`/products/enquiries/${sentId}`);
            }}
          />
        ) : (
          // Said beside the button: the sheet is longer than the phone, so a note at its end is missed.
          <View style={styles.footer}>
            {error ? <Banner tone="danger" title={error} /> : null}
            <Button
              label={sample ? SAMPLE_APP.send : A.send}
              loading={busy}
              loadingLabel={A.sending}
              disabled={offline}
              reason={offline ? (sample ? SAMPLE_APP.offline : A.offline) : undefined}
              onPress={() => void send()}
              testID="ask-send"
            />
          </View>
        )
      }
    >
      {sentId ? (
        <View accessibilityLiveRegion="polite">
          <Text variant="bodyLg">{sample ? SAMPLE_APP.sent : A.sent}</Text>
        </View>
      ) : sample ? (
        <View style={styles.body}>
          <Text variant="small" tone="secondary">
            {productName}
          </Text>
          <Choices
            label={SAMPLE_APP.size}
            options={variants.map((v) => ({
              value: v.id,
              label: v.label,
              description: variantSizeText(v),
            }))}
            value={variant?.id ?? null}
            onChange={(id) => setVariantId(id)}
            testID="sample-size"
          />
          <Choices
            label={SAMPLE_APP.finish}
            options={(variant?.finishes ?? []).map((f) => ({ value: f.slug, label: f.label }))}
            value={finish?.slug ?? null}
            onChange={(slug) => setFinishSlug(slug)}
            testID="sample-finish"
          />
          {spine && visible ? (
            <ProjectMention
              value={project}
              onChange={(next) => {
                // A new project line is new information for the supplier: tick again for it.
                setProject(next);
                setConsent(false);
              }}
            />
          ) : null}
          <TextField
            label={SAMPLE_APP.note}
            helper={SAMPLE_APP.noteHelp}
            optional
            value={text}
            onChangeText={setText}
            maxLength={noteMax}
            multiline
            testID="ask-text"
          />
          <View style={styles.preview} testID="sample-preview">
            <Text variant="small" tone="secondary">
              {SAMPLE_APP.preview}
            </Text>
            <Text variant="body">
              {sampleMessage({
                productName,
                variant,
                finish,
                projectName: project?.name ?? null,
                note: text,
              })}
            </Text>
          </View>
          <Checkbox label={A.consent(supplierName)} checked={consent} onChange={setConsent} />
          <Text variant="caption" tone="tertiary">
            {SAMPLE_APP.decides}
          </Text>
        </View>
      ) : (
        <View style={styles.body}>
          <TextField
            label={A.question}
            helper={A.questionHelp}
            value={text}
            onChangeText={setText}
            maxLength={BODY_MAX}
            multiline
            testID="ask-text"
          />
          {picture ? (
            <View style={styles.choice}>
              <PrivateImage
                fileId={picture.fileId}
                label={SHOP_COPY.sharePicture}
                variant="thumb"
                style={styles.picture}
              />
              <Checkbox
                label={SHOP_COPY.sharePicture}
                description={SHOP_COPY.sharePictureHelp}
                checked={sharePicture}
                onChange={setSharePicture}
              />
            </View>
          ) : null}
          <Checkbox label={A.consent(supplierName)} checked={consent} onChange={setConsent} />
        </View>
      )}
    </BottomSheet>
  );
}

/**
 * One pick from the product's own list, drawn inline as radio rows (a picker sheet over this sheet
 * stacks two modals on iOS). One option is shown as a plain line; none draws nothing.
 */
function Choices({
  label,
  options,
  value,
  onChange,
  testID,
}: {
  label: string;
  options: { value: string; label: string; description?: string }[];
  value: string | null;
  onChange: (value: string) => void;
  testID: string;
}) {
  if (options.length === 0) return null;
  if (options.length === 1) {
    const only = options[0]!;
    return (
      <View style={styles.choice} testID={testID}>
        <Text variant="small" tone="secondary">
          {label}
        </Text>
        <Text variant="body">{only.label}</Text>
        {only.description ? (
          <Text variant="caption" tone="tertiary">
            {only.description}
          </Text>
        ) : null}
      </View>
    );
  }
  return (
    <View style={styles.choice} testID={testID}>
      <Text variant="small" tone="secondary">
        {label}
      </Text>
      <View accessibilityRole="radiogroup" accessibilityLabel={label}>
        {options.map((o) => (
          <Radio
            key={o.value}
            label={o.label}
            description={o.description}
            selected={o.value === value}
            onSelect={() => onChange(o.value)}
          />
        ))}
      </View>
    </View>
  );
}

/**
 * The member's projects they own or edit (P1.3's rule on `GET /me/projects`), mounted only while
 * the sheet is open and the project spine is on. Off by default: only a tick writes the project's
 * name into the message. With no project, or when the list cannot be read, nothing is drawn (the
 * request is complete without it).
 */
function ProjectMention({
  value,
  onChange,
}: {
  value: Picked | null;
  onChange: (p: Picked | null) => void;
}) {
  const { data } = useLoad(() => spineApi.projects(), 'sample-projects');
  const projects = (data?.data ?? [])
    .filter((p) => !p.invite_id && (p.role === 'owner' || p.role === 'editor'))
    .map((p) => ({ id: p.id, name: p.name }));
  if (projects.length === 0) return null;
  return (
    <View style={styles.choice} testID="sample-project">
      <Checkbox
        label={SAMPLE_APP.mentionProject}
        description={SAMPLE_APP.mentionProjectHelp}
        checked={value !== null}
        onChange={(next) => onChange(next ? projects[0]! : null)}
      />
      {value && projects.length > 1 ? (
        <View accessibilityRole="radiogroup" accessibilityLabel={SAMPLE_APP.project}>
          {projects.map((p) => (
            <Radio
              key={p.id}
              label={p.name}
              selected={p.id === value.id}
              onSelect={() => onChange(p)}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  footer: { gap: space[12] },
  body: { gap: space[16] },
  choice: { gap: space[4] },
  picture: { width: space[64], height: space[64], borderRadius: radius.img },
  preview: {
    gap: space[4],
    paddingVertical: space[12],
    borderTopWidth: size.hairline,
    borderBottomWidth: size.hairline,
    borderColor: color.borderSubtle,
  },
});
