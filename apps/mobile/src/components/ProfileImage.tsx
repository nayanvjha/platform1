import {
  ProfessionalUpdateResult,
  type ProfessionalSelf,
  type WaitingPhotoKind,
} from '@tatva/contracts';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { api, ApiError } from '@/lib/api';
import { applyWhenApproved } from '@/lib/photo-checks';
import {
  pickImage,
  useImageUpload,
  type PickedImage,
  type UploadPhase,
  type UploadState,
} from '@/lib/upload';
import { space } from '@/theme';
import { Button } from './Button';
import { Avatar } from './Display';
import { FieldMessage } from './FieldMessage';
import { Dialog, useToast } from './Overlays';
import { Banner } from './States';
import { Text } from './Text';
import { UploadRow } from './UploadRow';
import { CropSheet } from './pro/CropSheet';

/** The words of one square image; everything else is the same for the profile photo and the logo. */
export interface SquareImageCopy {
  /** The name of the file in the upload row: "Profile photo". */
  rowLabel: string;
  choose: string;
  change: string;
  take: string;
  removeHint: string;
  held: string;
  caption: string;
  /** Replaces `caption` while the picture is being checked. */
  checking?: string;
  /** The server keeps the picture and uses it once approved: the person may leave. */
  kept: string;
  failed: string;
  /** The confirmation; "Saved" when it needs no name. */
  saved?: string;
  /** The server has not finished checking the picture. */
  notReady: string;
  cropTitle: string;
  cropArea: string;
  removeTitle: string;
  removeBody: string;
}

/**
 * One square image of a professional, from choosing it to using it: crop, resize and re-encode on
 * the phone, upload straight to storage, wait for the check, and only then `onSave` it, by itself.
 * A held or refused picture is never saved; the current one stays. When the check takes longer than
 * the phone waits for it, "Check again" asks the server. As soon as the picture is sent the server is
 * told what it is for, so an approval hours later puts it in place with the app closed.
 */
export function SquareImageField({
  kind,
  has,
  sentBefore = false,
  offline = false,
  picture,
  copy,
  onSave,
  onPhase,
}: {
  kind: WaitingPhotoKind;
  /** Whether an image is set now. */
  has: boolean;
  /** A picture sent on an earlier visit is still being checked. */
  sentBefore?: boolean;
  offline?: boolean;
  /** Draws the image: the local file while the first one uploads, else null (the current one). */
  picture: (localUri: string | null) => ReactNode;
  copy: SquareImageCopy;
  /** Sets the approved file, or null to remove it; throws when the server refuses. */
  onSave: (fileId: string | null) => Promise<void>;
  /** The upload's phase, so the screen can hold Save; idle once the server keeps the picture. */
  onPhase?: (phase: UploadPhase) => void;
}) {
  const upload = useImageUpload('cover');
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [cameraDenied, setCameraDenied] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [saving, setSaving] = useState(false);
  /** The phone stopped waiting for the check, or the approved picture could not be set. */
  const [again, setAgain] = useState(false);
  /** MVP-T5: the picked photo waiting on its square crop; nothing is sent until Use photo. */
  const [cropping, setCropping] = useState<PickedImage | null>(null);
  const applied = useRef<string | null>(null);
  /** The sent picture the server will use by itself once it is approved. */
  const [kept, setKept] = useState<string | null>(null);
  const { phase, fileId, previewUri } = upload.state;
  const busy = phase === 'preparing' || phase === 'uploading' || phase === 'checking';
  const safe = phase === 'checking' && !!fileId && kept === fileId;

  useEffect(() => onPhase?.(safe ? 'idle' : phase), [phase, safe, onPhase]);

  useEffect(() => {
    if (phase !== 'checking' || !fileId) return;
    let active = true;
    applyWhenApproved(kind, fileId)
      .then(() => active && setKept(fileId))
      // Not kept: the screen goes on asking the person to wait, and sets the picture itself.
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [kind, phase, fileId]);

  async function setImage(id: string | null) {
    setSaving(true);
    setError(null);
    try {
      await onSave(id);
      return true;
    } catch (err) {
      setError(refusal(err, copy));
      return false;
    } finally {
      setSaving(false);
    }
  }

  function apply(id: string) {
    applied.current = id;
    void setImage(id).then((ok) => {
      setAgain(!ok);
      if (!ok) return;
      toast(copy.saved ?? 'Saved');
      void upload.reset();
    });
  }

  // Once the worker has approved the new picture, it is used by itself.
  useEffect(() => {
    if (phase !== 'ready' || !fileId || applied.current === fileId) return;
    apply(fileId);
    // onSave, toast and upload.reset are stable for this purpose; the effect keys on the result.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, fileId]);

  function watch(run: Promise<UploadState>) {
    setAgain(false);
    void run.then((last) => setAgain((now) => now || last.phase === 'checking'));
  }

  async function choose(source: 'library' | 'camera') {
    setError(null);
    const picked = await pickImage(source);
    if (picked === 'denied') {
      setCameraDenied(true);
      return;
    }
    setCameraDenied(false);
    if (picked) setCropping(picked);
  }

  function forget() {
    setAgain(false);
    setError(null);
    void upload.reset();
  }

  const waiting = again && !!fileId && (phase === 'checking' || phase === 'ready');
  const off = offline || saving || (busy && !waiting);
  // Sent on an earlier visit and still not decided.
  const earlier = phase === 'idle' && sentBefore;
  // First photo: the local photo sits in the frame, dimmed, while it uploads. Replacing one: the
  // current photo stays until the new one is checked.
  const firstLocal = !has && (phase === 'preparing' || phase === 'uploading') ? previewUri : null;
  return (
    <View style={styles.wrap}>
      <View style={styles.block}>
        <View style={firstLocal ? styles.dim : undefined}>{picture(firstLocal)}</View>
        <View style={styles.actions}>
          <Button
            label={has ? copy.change : copy.choose}
            variant="tertiary"
            size="sm"
            fullWidth={false}
            disabled={off}
            onPress={() => void choose('library')}
          />
          <Button
            label={copy.take}
            variant="tertiary"
            size="sm"
            fullWidth={false}
            disabled={off}
            onPress={() => void choose('camera')}
          />
          {has ? (
            <Button
              label="Remove"
              variant="tertiary"
              size="sm"
              fullWidth={false}
              disabled={off}
              accessibilityHint={copy.removeHint}
              onPress={() => setConfirmRemove(true)}
            />
          ) : null}
        </View>
      </View>
      <UploadRow
        state={upload.state}
        label={copy.rowLabel}
        heldCaption={copy.held}
        onCancel={forget}
        onRetry={() => watch(upload.retry())}
        onRemove={forget}
      />
      {cameraDenied ? (
        <Banner
          tone="neutral"
          icon="camera-off"
          title="Tatva can't use the camera."
          message="Allow camera access in Settings, or choose from your photos instead."
          action={
            <View style={styles.noticeActions}>
              <Button
                label="Open settings"
                variant="secondary"
                size="sm"
                fullWidth={false}
                onPress={() => void Linking.openSettings()}
              />
              <Button
                label="Choose from photos"
                variant="tertiary"
                size="sm"
                fullWidth={false}
                disabled={off}
                onPress={() => void choose('library')}
              />
            </View>
          }
        />
      ) : null}
      {error && !confirmRemove ? <FieldMessage message={error} /> : null}
      {waiting ? (
        <Button
          label={phase === 'ready' ? 'Try again' : 'Check again'}
          variant="secondary"
          size="sm"
          fullWidth={false}
          disabled={offline}
          loading={saving}
          loadingLabel="Checking"
          onPress={() => apply(fileId)}
        />
      ) : null}
      <Text variant="caption" tone="tertiary">
        {offline
          ? 'Connect to the internet to upload.'
          : (safe && !error) || earlier
            ? copy.kept
            : waiting && phase === 'checking' && !error
              ? copy.notReady
              : phase === 'checking' && !waiting && copy.checking
                ? copy.checking
                : copy.caption}
      </Text>
      <CropSheet
        visible={cropping !== null}
        position={1}
        uri={cropping?.uri ?? null}
        crop={null}
        title={copy.cropTitle}
        areaLabel={copy.cropArea}
        saveLabel="Use photo"
        aspects={SQUARE}
        photoRatio={cropping && cropping.height > 0 ? cropping.width / cropping.height : undefined}
        onSave={(crop) => {
          const picked = cropping;
          setCropping(null);
          if (picked) watch(upload.run({ ...picked, crop }));
        }}
        onClose={() => setCropping(null)}
      />
      <Dialog
        visible={confirmRemove}
        title={copy.removeTitle}
        body={copy.removeBody}
        confirmLabel="Remove"
        submittingLabel="Removing"
        cancelLabel="Keep"
        destructive
        submitting={saving}
        error={error}
        onConfirm={() => void setImage(null).then((ok) => ok && setConfirmRemove(false))}
        onCancel={() => {
          setError(null);
          setConfirmRemove(false);
        }}
      />
    </View>
  );
}

const PHOTO_COPY: SquareImageCopy = {
  rowLabel: 'Profile photo',
  choose: 'Choose photo',
  change: 'Change photo',
  take: 'Take photo',
  removeHint: 'Remove profile photo',
  held: 'This photo is held for review by Tatva. Your current photo stays.',
  caption: "Shown at the top of your public profile once you're verified.",
  kept: 'Your photo is being checked. It goes on your profile by itself once it is approved, and you can leave this screen.',
  failed: "We couldn't update your profile photo. Try again.",
  notReady: 'Your photo is still being checked. Try again in a moment.',
  cropTitle: 'Crop profile photo',
  cropArea: 'Profile photo, crop area',
  removeTitle: 'Remove your profile photo?',
  removeBody: 'Your profile will show your initials.',
};

/**
 * The profile photo on P-12 (media-upload sheet 23.11; stored as the avatar `cover_file_id`,
 * D-DA-P-08). The 96 Avatar with initials when there is none; tertiary photo actions beside it;
 * the UploadRow beneath while a new photo moves. The picked photo is cropped square first
 * (MVP-T5, the portfolio CropSheet with one shape; Cancel sends nothing) and set on the profile by
 * itself once approved, without waiting for Save.
 */
export function ProfileImage({
  pro,
  sentBefore,
  offline = false,
  onChanged,
  onPhase,
}: {
  pro: ProfessionalSelf;
  sentBefore?: boolean;
  offline?: boolean;
  onChanged: () => void;
  /** The upload's phase, so P-12 can hold Save while the photo is being checked. */
  onPhase?: (phase: UploadPhase) => void;
}) {
  return (
    <SquareImageField
      kind="profile_photo"
      has={!!pro.cover_file_id}
      sentBefore={sentBefore}
      offline={offline}
      copy={PHOTO_COPY}
      onPhase={onPhase}
      picture={(local) => (
        <Avatar name={pro.display_name} uri={local ?? pro.cover_image_url} size="xl" />
      )}
      onSave={async (id) => {
        await api.request('/professionals/me', {
          method: 'PATCH',
          body: { cover_file_id: id },
          schema: ProfessionalUpdateResult,
        });
        onChanged();
      }}
    />
  );
}

/** Why an uploaded picture could not be set: still being checked, held by the check, or a failure. */
function refusal(err: unknown, copy: SquareImageCopy): string {
  if (!(err instanceof ApiError) || err.code !== 'FILE_NOT_READY') return copy.failed;
  const { moderation_status: review, scan_status: scan } = err.details;
  return review === 'flagged' || review === 'removed' || scan === 'blocked'
    ? copy.held
    : copy.notReady;
}

/** A profile photo shows in a circle and a logo in a square, so both are always cropped square. */
const SQUARE = ['1:1'] as const;

const styles = StyleSheet.create({
  wrap: { gap: space[8] },
  block: { flexDirection: 'row', alignItems: 'center', gap: space[16] },
  dim: { opacity: 0.45 },
  // 8 dp so the small buttons' 48 dp touch areas do not overlap.
  actions: { flex: 1, alignItems: 'flex-start', gap: space[8] },
  noticeActions: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8], marginTop: space[4] },
});
