/*
 * RR-4 (00-RR-ROADMAP section 3): the calm result row under the picture on the phone. At most
 * three main actions: "Save design" (the existing Keep; once saved the same place offers Share and
 * Download), "Refine with Tatva AI" (opens the Chat tab) and "More like this" (a new design with the same
 * choices, one use, never run by itself). Everything else that used to sit beside them ("Change one
 * part", "All versions", Share, Download) is in one "More" row. Nothing was removed, only grouped.
 * AIA-5 adds "Design details" to the More row for an AI concept (palette, materials, lighting,
 * what is kept and what is proposed). T2-7a adds "Plan this room in 3D" next to "Make the
 * moodboard": it opens the approximate room sheet with this design's furniture.
 * The buttons only call what the screen passes in, so the server calls stay the existing ones.
 * AHS-P08.5 (`photo`, only while `ahs_photo_tools` is on, for a Tatva AI picture): the web's row,
 * Save and "Continue from this" (opens "Change one part" with this picture as the base, so the
 * same entry is not offered twice in More), with "Refine with Tatva AI" and "More like this"
 * moved into More. Nothing is removed, only grouped.
 */

import { SURFACE_COPY } from '@tatva/contracts';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { space } from '@/theme';
import { t } from './workspace-copy';
import type { ResultActions } from './workspace-model';
import { WsButton, WsMenu, WsText } from './ws-kit';

/** Runs once when the open More list is drawn. */
function OnShown({ run }: { run: () => void }) {
  const first = useRef(run);
  useEffect(() => first.current(), []);
  return null;
}

export function ResultActionRow({
  actions,
  readOnly,
  review,
  saving,
  moreLike,
  edit,
  surfaces,
  keepParts,
  onSave,
  onShare,
  onDownload,
  onRefine,
  onMoreLike,
  onAll,
  onDetails,
  board,
  moodboard,
  plan3d,
  project,
  findPros,
  problem,
  report,
  photo,
  tools,
  shop,
  saveShare,
  useInProject,
}: {
  /** AHS-P08.5: the photo tools row; `onContinue` null when there is no picture to edit. */
  photo?: { onContinue: (() => void) | null; notSetUp: boolean };
  actions: ResultActions;
  /** Offline or the 24 h copy: nothing that writes. */
  readOnly: boolean;
  /** ARD 13: an image still being checked can be seen but not shared or downloaded. */
  review: 'checking' | 'held' | undefined;
  /** Keep is waiting for the server (the button does not send twice). */
  saving: boolean;
  /** The Generate bar's state for "More like this": off with its reason, else the uses line. */
  moreLike: { disabled: boolean; line: string | null };
  /** "Change one part" (only while `edits_state` is not `off`). */
  edit?: { notSetUp: boolean; onEdit: () => void };
  /** AI-06: "Surfaces and light" (only while `mvx_ai_surfaces` is on). */
  surfaces?: { disabled: boolean; onOpen: () => void };
  /**
   * T2 lock elements: "Keep parts and redesign the rest" (a generated version only), and `kept`,
   * the "Kept: bed, walls" line when this design holds the saved locks.
   */
  keepParts?: { kept: string | null; disabled: boolean; onOpen: () => void };
  onSave: () => void;
  onShare: () => void;
  onDownload: () => void;
  onRefine: () => void;
  onMoreLike: () => void;
  /** "All versions" (only once there is a version). */
  onAll?: () => void;
  /** AIA-5: "Design details" (only for an AI concept with a stored report source). */
  onDetails?: () => void;
  /** 050: "Send to board", this picture onto a board the member has; off while it is checked. */
  board?: { onOpen: () => void };
  /** T2-3: "Make the moodboard" from this concept (an AI concept only); `busy` while it is made. */
  moodboard?: { busy: boolean; onMake: () => void };
  /** T2-7a: "Plan this room in 3D" (an AI concept, while the approximate room is on). */
  plan3d?: { disabled: boolean; hint?: string; onOpen: () => void };
  /** 024: puts this version into one of the member's home projects; `note` says what happened. */
  project?: { note: string | null; onAdd: () => void };
  /** INT-03: professionals for a kept Tatva AI concept. */
  findPros?: () => void;
  /** 052: "What is wrong?" on this picture (a Tatva AI one only); `sent` once it was told. */
  /** `onShown`: the row came into view, so what was said before can be read. */
  problem?: { sent: boolean; onOpen: () => void; onShown?: () => void };
  /** PT-10 FR-1: Report on this Tatva AI picture, to our team. */
  report?: { onOpen: () => void };
  /** AI-09: "Shop the look" (a Tatva AI picture, while `mvx_ai_shop_look` is on). */
  shop?: { onOpen: () => void };
  /** AI-12: "Save and share" (a Tatva AI picture, while `mvx_ai_save_share` is on). */
  saveShare?: { onOpen: () => void };
  /** INT-02: "Use in my project" on a kept Tatva AI picture (while `mvx_ai_project_records` is on). */
  useInProject?: ReactNode;
  /** Make it wider, Adjust light and Enlarge, for a Tatva AI picture whose tools are on. */
  tools?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const closed = readOnly || review !== undefined;
  const both = actions.share && actions.download;
  // AHS-P08.5: with the photo tools row, Refine and More like this sit in More, and "Change one
  // part" is the main row's "Continue from this".
  const onContinue = photo?.onContinue ?? null;
  const refineInMenu = !!photo && actions.refine;
  const moreLikeInMenu = !!photo && actions.moreLike;
  const editInMenu = onContinue ? undefined : edit;
  const menuCount =
    (refineInMenu ? 1 : 0) +
    (moreLikeInMenu ? 1 : 0) +
    (keepParts ? 1 : 0) +
    (actions.share ? 1 : 0) +
    (actions.download ? 1 : 0) +
    (editInMenu ? 1 : 0) +
    (surfaces ? 1 : 0) +
    (onAll ? 1 : 0) +
    (onDetails ? 1 : 0) +
    (board ? 1 : 0) +
    (moodboard ? 1 : 0) +
    (plan3d ? 1 : 0) +
    (project ? 1 : 0) +
    (findPros ? 1 : 0) +
    (problem ? 1 : 0) +
    (report ? 1 : 0) +
    (shop ? 1 : 0) +
    (saveShare ? 1 : 0) +
    (tools ? 1 : 0);
  const anything =
    actions.save !== null ||
    actions.refine ||
    actions.moreLike ||
    onContinue !== null ||
    menuCount > 0 ||
    !!useInProject;
  if (!anything) return null;
  // Held by the check: say why, and offer nothing that would use the picture.
  if (review === 'held')
    return (
      <View style={s.wrap} testID="ws-result-actions">
        <WsText variant="small" tone="secondary" live testID="ws-review-held">
          {t('ws.review.held')}
        </WsText>
      </View>
    );

  // Once saved, the save place offers sharing: one of the two at once, or both in the More row.
  const shareLabel = both
    ? t('ws.result.share_or_download')
    : actions.share
      ? t('ws.canvas.share')
      : t('ws.canvas.export');
  const pressShare = () => {
    // AI-12: the one sheet with every way to share; without it, both actions are in the More row.
    if (saveShare) saveShare.onOpen();
    else if (both) setOpen(true);
    else if (actions.share) onShare();
    else onDownload();
  };

  return (
    <View style={s.wrap} testID="ws-result-actions">
      {review === 'checking' ? (
        <WsText variant="caption" tone="secondary" testID="ws-review-checking">
          {t('ws.review.checking')}
        </WsText>
      ) : null}
      <View style={s.row}>
        {actions.save === 'save' ? (
          <WsButton
            testID="ws-keep"
            label={saving ? t('ws.result.saving') : t('ws.result.save')}
            // AI-08 (blueprint 09): Make it on a proposal is the only filled button on the screen.
            variant="secondary"
            small
            grow
            disabled={readOnly}
            busy={saving}
            onPress={onSave}
          />
        ) : null}
        {actions.save === 'saved' ? (
          actions.share || actions.download ? (
            <WsButton
              testID="ws-save-share"
              label={shareLabel}
              // UX w3: outlined like Save, so Make it stays the only filled button.
              variant="secondary"
              small
              grow
              disabled={closed}
              accessibilityLabel={`${t('ws.result.saved')}. ${shareLabel}`}
              onPress={pressShare}
            />
          ) : (
            <WsText variant="caption" testID="ws-saved-mark">
              {t('ws.result.saved')}
            </WsText>
          )
        ) : null}
        {onContinue ? (
          <WsButton
            testID="ws-continue"
            label={t('ws.result.continue')}
            variant="secondary"
            small
            grow
            disabled={readOnly || photo?.notSetUp === true}
            hint={photo?.notSetUp ? t('ws.edit.not_set_up') : undefined}
            onPress={onContinue}
          />
        ) : null}
        {actions.refine && !refineInMenu ? (
          <WsButton
            testID="ws-refine"
            label={t('ws.result.refine')}
            variant="secondary"
            small
            onPress={onRefine}
          />
        ) : null}
        {actions.moreLike && !moreLikeInMenu ? (
          <WsButton
            testID="ws-more-like"
            label={t('ws.result.more_like')}
            variant="secondary"
            small
            disabled={moreLike.disabled}
            hint={moreLike.line ?? t('ws.result.more_like_hint')}
            onPress={onMoreLike}
          />
        ) : null}
      </View>
      {useInProject}
      {menuCount > 0 ? (
        <WsMenu>
          <WsButton
            testID="ws-more"
            label={open ? t('ws.result.less') : t('ws.result.more')}
            accessibilityLabel={t('ws.result.menu_label')}
            variant="tertiary"
            small
            expanded={open}
            onPress={() => setOpen((v) => !v)}
          />
        </WsMenu>
      ) : null}
      {actions.moreLike && !moreLikeInMenu && moreLike.line ? (
        <WsText variant="caption" tone="secondary" testID="ws-more-like-line">
          {moreLike.line}
        </WsText>
      ) : null}
      {keepParts?.kept ? (
        <WsText variant="caption" tone="secondary" testID="ws-kept-line">
          {keepParts.kept}
        </WsText>
      ) : null}
      {open && menuCount > 0 ? (
        <WsMenu label={t('ws.result.menu_label')} testID="ws-more-menu">
          {refineInMenu ? (
            <WsButton
              testID="ws-refine"
              label={t('ws.result.refine')}
              variant="secondary"
              small
              onPress={onRefine}
            />
          ) : null}
          {moreLikeInMenu ? (
            <WsButton
              testID="ws-more-like"
              label={t('ws.result.more_like')}
              variant="secondary"
              small
              disabled={moreLike.disabled}
              hint={moreLike.line ?? t('ws.result.more_like_hint')}
              onPress={onMoreLike}
            />
          ) : null}
          {/* Changing the picture comes first: below the rest of this list it was not found. */}
          {surfaces ? (
            <WsButton
              testID="ws-surfaces"
              label={SURFACE_COPY.open}
              variant="secondary"
              small
              disabled={surfaces.disabled}
              onPress={surfaces.onOpen}
            />
          ) : null}
          {editInMenu ? (
            <WsButton
              testID="ws-edit-region"
              label={t('ws.canvas.edit_region')}
              variant="secondary"
              small
              disabled={editInMenu.notSetUp}
              hint={editInMenu.notSetUp ? t('ws.edit.not_set_up') : undefined}
              onPress={editInMenu.onEdit}
            />
          ) : null}
          {shop ? (
            <WsButton
              testID="ws-shop-look"
              label={t('ws.shop.open')}
              hint={review === 'checking' ? t('ws.shop.checking') : t('ws.shop.open_hint')}
              variant="secondary"
              small
              disabled={closed}
              onPress={shop.onOpen}
            />
          ) : null}
          {shop && review === 'checking' ? (
            <WsText variant="caption" tone="secondary" testID="ws-shop-checking">
              {t('ws.shop.checking')}
            </WsText>
          ) : null}
          {saveShare ? (
            <WsButton
              testID="ws-save-share-open"
              label={t('ws.saveshare.open')}
              hint={t('ws.saveshare.open_hint')}
              variant="secondary"
              small
              onPress={saveShare.onOpen}
            />
          ) : null}
          {onDetails ? (
            <WsButton
              testID="ws-design-details"
              label={t('ws.details.open')}
              variant="secondary"
              small
              onPress={onDetails}
            />
          ) : null}
          {project ? (
            <WsButton
              testID="ws-add-to-project"
              label={t('ws.result.add_to_project')}
              variant="secondary"
              small
              disabled={readOnly}
              onPress={project.onAdd}
            />
          ) : null}
          {findPros ? (
            <WsButton
              testID="ws-find-pros"
              label={t('ws.result.find_pros')}
              variant="secondary"
              small
              disabled={readOnly}
              onPress={findPros}
            />
          ) : null}
          {keepParts ? (
            <WsButton
              testID="ws-keep-parts-open"
              label={t('ws.lock.open')}
              variant="secondary"
              small
              disabled={keepParts.disabled}
              onPress={keepParts.onOpen}
            />
          ) : null}
          {board ? (
            <WsButton
              testID="ws-send-board"
              label={t('ws.board.open')}
              variant="secondary"
              small
              disabled={closed}
              onPress={board.onOpen}
            />
          ) : null}
          {moodboard ? (
            <WsButton
              testID="ws-make-moodboard"
              label={moodboard.busy ? t('ws.moodboard.making') : t('ws.moodboard.make')}
              variant="secondary"
              small
              disabled={readOnly || moodboard.busy}
              onPress={moodboard.onMake}
            />
          ) : null}
          {plan3d ? (
            <WsButton
              testID="ws-plan-3d"
              label={t('ws.plan3d.open')}
              variant="secondary"
              small
              disabled={readOnly || plan3d.disabled}
              hint={plan3d.hint}
              onPress={plan3d.onOpen}
            />
          ) : null}
          {actions.share ? (
            <WsButton
              testID="ws-share"
              label={t('ws.canvas.share')}
              variant="secondary"
              small
              disabled={closed}
              onPress={onShare}
            />
          ) : null}
          {actions.download ? (
            <WsButton
              testID="ws-export"
              label={t('ws.canvas.export')}
              variant="secondary"
              small
              disabled={closed}
              onPress={onDownload}
            />
          ) : null}
          {problem?.onShown ? <OnShown run={problem.onShown} /> : null}
          {problem ? (
            <WsButton
              testID="ws-problem"
              label={problem.sent ? t('ws.result.problem_sent') : t('ws.result.problem')}
              variant="secondary"
              small
              disabled={readOnly}
              onPress={problem.onOpen}
            />
          ) : null}
          {report ? (
            <WsButton
              testID="ws-report"
              label={t('ws.result.report')}
              variant="secondary"
              small
              disabled={readOnly}
              onPress={report.onOpen}
            />
          ) : null}
          {onAll ? (
            <WsButton
              testID="ws-all-versions"
              label={t('ws.versions.all')}
              variant="tertiary"
              small
              onPress={onAll}
            />
          ) : null}
        </WsMenu>
      ) : null}
      {open ? tools : null}
      {open && moreLikeInMenu && moreLike.line ? (
        <WsText variant="caption" tone="secondary" testID="ws-more-like-line">
          {moreLike.line}
        </WsText>
      ) : null}
      {project?.note ? (
        <WsText variant="caption" tone="secondary" live testID="ws-project-note">
          {project.note}
        </WsText>
      ) : null}
      {open && plan3d?.disabled && plan3d.hint ? (
        <WsText variant="caption" tone="secondary" testID="ws-plan-3d-hint">
          {plan3d.hint}
        </WsText>
      ) : null}
      {open && editInMenu?.notSetUp ? (
        <WsText variant="caption" tone="secondary" testID="ws-edit-not-set-up">
          {t('ws.edit.not_set_up')}
        </WsText>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: space[8] },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[8] },
});
