import { FORMER_PROFESSIONAL_NAME, projectEventFallbackText } from '@tatva/contracts';
import { APPROVAL_FORMER_MEMBER } from '@tatva/core';
import { LIBRARY_HOLDER_USER_ID, setSqlScope } from '@tatva/db';
import type { Storage } from '@tatva/storage';
import type { Sql, TransactionSql } from 'postgres';
import { eraseFirm, runFirmDeletions } from './firm-erasure';

/**
 * J-10 deletion (07 §9.2), every 15 minutes: erases accounts whose grace period has ended.
 * Built for the tables that exist in P3; each later phase adds its own step here (consultations,
 * professional data, homeowner data, notifications, files, leads, reports). Conversations are
 * step 2 since P9; blocks and report notes since P10 (steps 5 and 8, D-P10-31); boards since MB-3
 * (step 4); project records since PR-1 (step 2, `keepProjects`, D-PR1-14).
 *
 * Steps run in one transaction per request, so a crash leaves the row `processing` with all or
 * nothing applied; a `processing` row older than 15 minutes is picked up again.
 *
 * Not done yet (recorded in docs/phase-03-implementation.md): the legal hold exception (ADM-22,
 * P14; open reports do not stop an erasure, 07 §9.2 and D-P10-31), the NTF-39 completion email (notification core), the PostHog person
 * deletion (P14) and the S3 erasure ledger (needs AWS).
 */
export const DELETION_JOB = 'j10-deletion';

const BATCH = 20;

export interface DeletionResult {
  erased: number;
  /** Firms whose own deletion was due. */
  firms?: number;
}

export async function runDeletion(
  sql: Sql,
  ledger?: Pick<Storage, 'write'>,
): Promise<DeletionResult> {
  const firms = await runFirmDeletions(sql, ledger);
  const due = await sql<{ id: string; user_id: string }[]>`
    UPDATE data_requests SET status = 'processing', started_at = now()
    WHERE id IN (
      SELECT id FROM data_requests
      WHERE kind = 'deletion'
        AND ((status = 'pending' AND execute_after <= now())
          OR (status = 'processing' AND started_at < now() - interval '15 minutes'))
      ORDER BY execute_after
      LIMIT ${BATCH}
      FOR UPDATE SKIP LOCKED)
    RETURNING id, user_id`;

  let erased = 0;
  for (const request of due) {
    await sql.begin(async (tx) => {
      const [current] = await tx<{ status: string }[]>`
        SELECT status FROM data_requests WHERE id = ${request.id} FOR UPDATE`;
      // Restored between pick-up and now (the member cancelled at the last moment).
      if (current?.status !== 'processing') return;
      // The content library holder (D-TC-52) owns every library file: erasing it would erase the
      // library. Its request is set aside for staff, never run.
      if (request.user_id === LIBRARY_HOLDER_USER_ID) {
        await tx`
          UPDATE data_requests SET status = 'exception',
                 exception_note = 'library holder account is never erased'
           WHERE id = ${request.id}`;
        return;
      }
      await eraseUser(tx, request.user_id, ledger);
      await tx`
        UPDATE data_requests SET status = 'completed', completed_at = now()
        WHERE id = ${request.id}`;
      await tx`
        INSERT INTO audit_log (actor_type, action, entity_type, entity_id)
        VALUES ('system', 'user.erased', 'user', ${request.user_id})`;
      erased += 1;
    });
  }
  return { erased, ...(firms > 0 ? { firms } : {}) };
}

/** The verification part of step 3 (D-P7-16), before the profile becomes a tombstone. */
export async function eraseVerification(tx: TransactionSql, userId: string): Promise<void> {
  const cases = await tx<{ id: string; professional_id: string; open: boolean }[]>`
    SELECT vc.id, vc.professional_id, vc.status IN ('pending', 'needs_more') AS open
      FROM verification_cases vc
      JOIN professionals pr ON pr.id = vc.professional_id
     WHERE pr.user_id = ${userId}
     FOR UPDATE OF vc`;
  if (cases.length === 0) return;
  const ids = cases.map((c) => c.id);
  for (const c of cases.filter((x) => x.open)) {
    await tx`
      INSERT INTO verification_events (professional_id, case_id, kind)
      VALUES (${c.professional_id}, ${c.id}, 'withdrawn')`;
  }
  await tx`
    UPDATE verification_cases
    SET status = CASE WHEN status IN ('pending', 'needs_more') THEN 'withdrawn'::verification_case_status
                      ELSE status END,
        decision_note = NULL,
        proposed_changes = CASE WHEN kind = 're_review' THEN '{}'::jsonb END,
        references_data = (
          SELECT coalesce(jsonb_agg(
                   CASE WHEN r.item->>'erased_at' IS NOT NULL THEN r.item
                        ELSE r.item || jsonb_build_object(
                          'name_enc', NULL, 'phone_enc', NULL, 'phone_last4', NULL,
                          'enc_key_version', NULL, 'outcome_note', NULL,
                          'erased_at', to_jsonb(now()))
                   END ORDER BY r.ord), '[]'::jsonb)
            FROM jsonb_array_elements(references_data) WITH ORDINALITY AS r(item, ord))
    WHERE id IN ${tx(ids)}`;
  await tx`
    UPDATE verification_documents
    SET id_number_enc = NULL, id_number_hmac = NULL, id_number_last4 = NULL,
        enc_key_version = NULL, note = NULL
    WHERE case_id IN ${tx(ids)}`;
}

/**
 * Step 2 (07 §9.2 line 3471, ENQUIRY-009, D-P9-23): the person's conversations close with a
 * `member_left` line and their messages stay for the other person (retention KEEP, shown as a
 * former member, MSG-014). A conversation whose other participant was already erased has nobody
 * left to read it, so it is erased whole (07 line 3491).
 */
export async function closeConversations(tx: TransactionSql, userId: string): Promise<void> {
  const mine = await tx<{ id: string; status: string; other_deleted: boolean }[]>`
    SELECT c.id, c.status,
           CASE WHEN c.homeowner_user_id = ${userId} THEN pu.status = 'deleted' OR pr.deleted_at IS NOT NULL
                ELSE hu.status = 'deleted' END AS other_deleted
      FROM conversations c
      JOIN professionals pr ON pr.id = c.professional_id
      JOIN users pu ON pu.id = pr.user_id
      JOIN users hu ON hu.id = c.homeowner_user_id
     WHERE c.homeowner_user_id = ${userId} OR pr.user_id = ${userId}
     FOR UPDATE OF c`;
  if (mine.length === 0) return;
  const gone = mine.filter((c) => c.other_deleted).map((c) => c.id);
  if (gone.length > 0) {
    await tx`
      UPDATE conversations SET homeowner_last_read_message_id = NULL,
                               professional_last_read_message_id = NULL
       WHERE id IN ${tx(gone)}`;
    // PR-1 (D-PR1-14): a project hangs off its conversation with ON DELETE RESTRICT, so the projects of a
    // conversation erased whole go first; versions, lines and events cascade.
    // HZ-05 (0311): a review holds its job row (ON DELETE RESTRICT) and nobody is left to read it.
    await tx`
      DELETE FROM professional_reviews
       WHERE project_id IN (SELECT id FROM projects WHERE conversation_id IN ${tx(gone)})`;
    await tx`DELETE FROM projects WHERE conversation_id IN ${tx(gone)}`;
    await tx`DELETE FROM messages WHERE conversation_id IN ${tx(gone)}`;
    await tx`DELETE FROM conversations WHERE id IN ${tx(gone)}`;
  }
  const kept = mine.filter((c) => !c.other_deleted).map((c) => c.id);
  if (kept.length === 0) return;
  await keepProjects(tx, userId, kept);
  const open = mine.filter((c) => !c.other_deleted && c.status !== 'closed').map((c) => c.id);
  if (open.length > 0) {
    await tx`
      UPDATE conversations SET status = 'closed', closed_at = now() WHERE id IN ${tx(open)}`;
    for (const id of open) {
      await tx`
        INSERT INTO messages (conversation_id, kind, system_event, created_at)
        VALUES (${id}, 'system', ${JSON.stringify({ type: 'member_left' })}::jsonb, clock_timestamp())`;
    }
  }
  // The person's own read marker goes with them; the other side's marker stays.
  await tx`
    UPDATE conversations c
       SET homeowner_last_read_message_id = CASE WHEN c.homeowner_user_id = ${userId}
                                                 THEN NULL ELSE c.homeowner_last_read_message_id END,
           professional_last_read_message_id = CASE WHEN c.homeowner_user_id = ${userId}
                                                    THEN c.professional_last_read_message_id ELSE NULL END
     WHERE c.id IN ${tx(kept)}`;
}

/**
 * PR-1 (D-PR1-14) for the conversations kept for the other side. The homeowner's projects stay for the
 * professional (the user row reads "Former member") and lose their design link, since the homeowner's designs
 * go with them. The professional's open projects (proposed, active or in handover, W4.02) become cancelled with code
 * `account_closed`, a history row with no actor and a `project_event` card whose body is the plain line an
 * older build shows; the business name snapshot stays (F-PR-5 default (a)).
 */
export async function keepProjects(
  tx: TransactionSql,
  userId: string,
  kept: readonly string[],
): Promise<void> {
  if (kept.length === 0) return;
  await tx`
    UPDATE projects SET design_project_id = NULL, design_version = NULL
     WHERE homeowner_user_id = ${userId} AND conversation_id IN ${tx(kept)}
       AND design_project_id IS NOT NULL`;
  const open = await tx<
    { id: string; conversation_id: string; title: string; professional_name: string | null }[]
  >`
    SELECT p.id, p.conversation_id, p.title, p.professional_name
      FROM projects p
      JOIN professionals pr ON pr.id = p.professional_id
     WHERE pr.user_id = ${userId} AND p.conversation_id IN ${tx(kept)}
       AND p.status IN ('proposed', 'active', 'handover')
     ORDER BY p.created_at
     FOR UPDATE OF p`;
  for (const p of open) {
    await tx`
      UPDATE projects SET status = 'cancelled', cancelled_at = now(), cancel_code = 'account_closed'
       WHERE id = ${p.id}`;
    const [event] = await tx<{ id: string }[]>`
      INSERT INTO project_events (project_id, kind, actor_user_id, payload)
      VALUES (${p.id}, 'project_cancelled', NULL, ${JSON.stringify({ cancel_code: 'account_closed' })}::jsonb)
      RETURNING id`;
    const card = {
      type: 'project_event',
      event_id: event!.id,
      project_id: p.id,
      kind: 'project_cancelled',
      title: p.title,
      professional_name: p.professional_name ?? FORMER_PROFESSIONAL_NAME,
    };
    const body = projectEventFallbackText('project_cancelled', {
      actor: card.professional_name,
      title: p.title,
    });
    const [message] = await tx<{ id: string }[]>`
      INSERT INTO messages (conversation_id, sender_user_id, kind, body, card, client_msg_id, created_at)
      VALUES (${p.conversation_id}, NULL, 'project_event', ${body}, ${JSON.stringify(card)}::jsonb,
              gen_random_uuid(), clock_timestamp())
      RETURNING id`;
    await tx`UPDATE project_events SET message_id = ${message!.id} WHERE id = ${event!.id}`;
  }
}

/**
 * P2.6 design parity (0143): portfolio consents. As a homeowner, the person's agreements end with the
 * account: an agreed request becomes withdrawn (`account_closed`) and its portfolio project is hidden
 * if published; an unanswered one is cancelled. As a professional, their unanswered requests are
 * cancelled (their portfolio projects are deleted below; the request rows lose that link). Every row
 * stays as proof (07 §9.1 KEEP, as `consents`) with an appended system event; none holds anything the
 * person wrote, only ids, dates, a wording version and a content hash.
 */
export async function closePortfolioConsents(tx: TransactionSql, userId: string): Promise<void> {
  // One lock order everywhere, as in the API: the projects first (by id), then their consents. This
  // also waits for a publish in flight before hiding.
  await tx`
    SELECT 1 FROM portfolio_projects
     WHERE id IN (
       SELECT portfolio_project_id FROM portfolio_consents
        WHERE (homeowner_user_id = ${userId} AND status IN ('pending', 'granted'))
           OR (status = 'pending'
               AND professional_id IN (SELECT id FROM professionals WHERE user_id = ${userId})))
     ORDER BY id FOR UPDATE`;
  const revoked = await tx<{ id: string; portfolio_project_id: string | null }[]>`
    UPDATE portfolio_consents SET status = 'revoked', revoked_at = now(), revoke_reason = 'account_closed'
     WHERE homeowner_user_id = ${userId} AND status = 'granted'
     RETURNING id, portfolio_project_id`;
  const hide = revoked.map((r) => r.portfolio_project_id).filter((id): id is string => id !== null);
  if (hide.length > 0) {
    await tx`UPDATE portfolio_projects SET status = 'hidden' WHERE id IN ${tx(hide)} AND status = 'published'`;
  }
  const cancelled = await tx<{ id: string }[]>`
    UPDATE portfolio_consents SET status = 'cancelled', cancelled_at = now(), cancel_reason = 'account_closed'
     WHERE status = 'pending'
       AND (homeowner_user_id = ${userId}
            OR professional_id IN (SELECT id FROM professionals WHERE user_id = ${userId}))
     RETURNING id`;
  const events = [
    ...revoked.map((r) => ({ id: r.id, action: 'withdrawn' })),
    ...cancelled.map((r) => ({ id: r.id, action: 'cancelled' })),
  ];
  for (const e of events) {
    await tx`
      INSERT INTO portfolio_consent_events (consent_id, action, actor_user_id, wording_version, content_sha256, channel)
      SELECT id, ${e.action}, NULL, wording_version, content_sha256, 'system'
        FROM portfolio_consents WHERE id = ${e.id}`;
  }
}

/**
 * A firm's clients, jobs, plans and quotes are the firm's, not the person's. When the
 * last owner's account goes, the longest-serving person who already works on them becomes owner: a
 * manager, else an estimator, else a designer. A viewer only reads, so is never made one. With nobody
 * left the firm and all its private data are erased. This runs before the person's own files, exports
 * and links go, so the firm's own stay with whoever carries it on.
 */
export async function handOverFirms(
  tx: TransactionSql,
  userId: string,
  ledger?: Pick<Storage, 'write'>,
): Promise<void> {
  const firms = await tx<{ firm_id: string }[]>`
    SELECT f.id AS firm_id FROM firms f
     WHERE EXISTS (SELECT 1 FROM firm_members m WHERE m.firm_id = f.id AND m.user_id = ${userId})
        OR EXISTS (SELECT 1 FROM projects p JOIN project_estimate_exports x ON x.project_id = p.id
                    WHERE p.firm_id = f.id AND x.requested_by_user_id = ${userId})
     ORDER BY f.id FOR UPDATE`;
  for (const { firm_id } of firms) {
    const [heir] = await tx<{ id: string; user_id: string; role: string }[]>`
      SELECT m.id, m.user_id, m.role FROM firm_members m JOIN users u ON u.id = m.user_id
       WHERE m.firm_id = ${firm_id} AND m.status = 'active' AND m.user_id <> ${userId}
         AND m.role <> 'viewer' AND u.deleted_at IS NULL
       ORDER BY array_position(ARRAY['owner', 'manager', 'estimator', 'designer'], m.role),
                m.responded_at, m.created_at, m.id LIMIT 1`;
    const [owner] = await tx`
      SELECT 1 FROM firm_members WHERE firm_id = ${firm_id} AND status = 'active' AND role = 'owner'
         AND user_id <> ${userId} LIMIT 1`;
    if (!heir) {
      await eraseFirm(tx, firm_id, ledger);
      continue;
    }
    if (!owner) await tx`UPDATE firm_members SET role = 'owner' WHERE id = ${heir.id}`;
    await tx`
      UPDATE files SET owner_user_id = ${heir.user_id}
       WHERE owner_user_id = ${userId} AND deleted_at IS NULL
         AND id IN (SELECT x.file_id FROM project_estimate_exports x
                      JOIN projects p ON p.id = x.project_id WHERE p.firm_id = ${firm_id})`;
    await tx`
      UPDATE project_estimate_exports SET requested_by_user_id = ${heir.user_id}
       WHERE requested_by_user_id = ${userId}
         AND project_id IN (SELECT id FROM projects WHERE firm_id = ${firm_id})`;
    await tx`
      UPDATE project_estimate_shares SET created_by_user_id = ${heir.user_id}
       WHERE created_by_user_id = ${userId}
         AND project_id IN (SELECT id FROM projects WHERE firm_id = ${firm_id})`;
  }
  // The professional profile becomes a tombstone below, and its rates go, so no firm keeps the link.
  await tx`UPDATE firms SET professional_id = NULL
            WHERE professional_id IN (SELECT id FROM professionals WHERE user_id = ${userId})`;
  await tx`UPDATE firms SET created_by_user_id = NULL WHERE created_by_user_id = ${userId}`;
  await tx`DELETE FROM firm_members WHERE user_id = ${userId}`;
  await tx`UPDATE firm_members SET invited_by_user_id = NULL WHERE invited_by_user_id = ${userId}`;
  await tx`UPDATE firm_job_approvals SET recorded_by_user_id = NULL
            WHERE recorded_by_user_id = ${userId}`;
  // The firm's Tatva Intelligence projects, versions and rate book stay (0463), without the name.
  await tx`UPDATE intelligence_versions SET created_by_user_id = NULL WHERE created_by_user_id = ${userId}`;
  await tx`UPDATE intelligence_item_rates SET created_by_user_id = NULL WHERE created_by_user_id = ${userId}`;
  await tx`UPDATE intelligence_projects
              SET created_by_user_id = nullif(created_by_user_id, ${userId}::uuid),
                  updated_by_user_id = nullif(updated_by_user_id, ${userId}::uuid)
            WHERE ${userId}::uuid IN (created_by_user_id, updated_by_user_id)`;
  await tx`UPDATE intelligence_rate_books SET updated_by_user_id = NULL WHERE updated_by_user_id = ${userId}`;
  // Its rate versions stay too (0466): the firm's quotes were made with them.
  await tx`UPDATE firm_rate_books
              SET created_by_user_id = nullif(created_by_user_id, ${userId}::uuid),
                  withdrawn_by_user_id = nullif(withdrawn_by_user_id, ${userId}::uuid)
            WHERE ${userId}::uuid IN (created_by_user_id, withdrawn_by_user_id)`;
  // What was timed, checked and recorded stays the firm's, without the person.
  await tx`UPDATE firm_timings SET started_by_user_id = NULL WHERE started_by_user_id = ${userId}`;
  await tx`UPDATE firm_timing_events SET user_id = NULL WHERE user_id = ${userId}`;
  await tx`UPDATE firm_quote_checks SET checked_by_user_id = NULL WHERE checked_by_user_id = ${userId}`;
  await tx`UPDATE firm_actuals SET recorded_by_user_id = NULL WHERE recorded_by_user_id = ${userId}`;
  await tx`UPDATE firm_proposals SET created_by_user_id = NULL WHERE created_by_user_id = ${userId}`;
  // What the firm allowed and asked for stays, without who pressed the button.
  await tx`UPDATE firm_permissions SET decided_by_user_id = NULL WHERE decided_by_user_id = ${userId}`;
  await tx`UPDATE firm_exports SET requested_by_user_id = NULL WHERE requested_by_user_id = ${userId}`;
  await tx`UPDATE firm_deletions
              SET requested_by_user_id = nullif(requested_by_user_id, ${userId}::uuid),
                  cancelled_by_user_id = nullif(cancelled_by_user_id, ${userId}::uuid)
            WHERE ${userId}::uuid IN (requested_by_user_id, cancelled_by_user_id)`;
}

/** 07 §9.2 steps 2 to 7 and 9 for the tables built so far; consents stay as proof (07 §9.1 KEEP). */
async function eraseUser(
  tx: TransactionSql,
  userId: string,
  ledger?: Pick<Storage, 'write'>,
): Promise<void> {
  // The person's name stands on rows of every firm they worked in, also ones they have left.
  const [mine] = await tx<{ firms: string[] }[]>`SELECT tatva_firms_of_person(${userId}) AS firms`;
  await setSqlScope(tx, { firmIds: mine!.firms });
  await closeConversations(tx, userId);
  await closePortfolioConsents(tx, userId);
  await handOverFirms(tx, userId, ledger);
  // Step 3 (P4 part): the professional row becomes a tombstone (07 §3.5.2: id, user, primary
  // category and verification state kept; display name literally "Former member"); the slug was
  // built from the person's name, so it is replaced. Links to categories, services and localities
  // are deleted. Their files (cover now; portfolio and verification images later) are marked
  // deleted and J-15 removes the objects; message attachments stay for the other person
  // (07 §3.6.1, FND-DEL-3).
  // P6 portfolio step (D-P6-16): the professional's portfolio image files are marked deleted,
  // then every project (soft-deleted or not) is deleted, its images cascading, so no image row
  // still points at a file and the next J-15 run removes objects and rows.
  await tx`
    UPDATE files SET deleted_at = coalesce(deleted_at, now())
    WHERE id IN (
      SELECT pi.file_id FROM portfolio_images pi
      JOIN portfolio_projects pp ON pp.id = pi.project_id
      JOIN professionals pr ON pr.id = pp.professional_id
      WHERE pr.user_id = ${userId})`;
  await tx`
    DELETE FROM portfolio_projects WHERE professional_id IN
      (SELECT id FROM professionals WHERE user_id = ${userId})`;
  // P7 verification step (D-P7-16): open cases are withdrawn, reference contacts erased (the
  // outcome stays), sealed ID numbers with their blind index and last 4 removed, and staff notes
  // and proposed changes cleared. The photos are marked deleted with the person's other files
  // below. History rows stay: they hold kinds, dates, staff ids and reason codes only.
  await eraseVerification(tx, userId);
  // 0200: internal staff notes may describe the person. The professional row stays as a tombstone,
  // so the cascade never fires and the notes are deleted here.
  await tx`
    DELETE FROM professional_notes WHERE professional_id IN
      (SELECT id FROM professionals WHERE user_id = ${userId})`;
  // 0201: what the person said about themself and their prices go for the same reason. Their
  // declarations stay with the kept verification cases: a wording version and a time, nothing typed.
  await tx`
    DELETE FROM professional_qualifications WHERE professional_id IN
      (SELECT id FROM professionals WHERE user_id = ${userId})`;
  await tx`
    DELETE FROM professional_rates WHERE professional_id IN
      (SELECT id FROM professionals WHERE user_id = ${userId})`;
  // HZ-03 (0311): claim values are registration and tax numbers and typed words; the tombstone
  // professional row never cascades, so they are deleted here.
  await tx`
    DELETE FROM professional_claims WHERE professional_id IN
      (SELECT id FROM professionals WHERE user_id = ${userId})`;
  // HZ-05 (0311): the professional's own words on reviews they received go; the homeowner's review
  // is the homeowner's (FR-8).
  await tx`
    UPDATE professional_reviews SET reply_body = NULL, replied_at = NULL
     WHERE professional_id IN (SELECT id FROM professionals WHERE user_id = ${userId})`;
  await tx`
    UPDATE review_disputes SET note = NULL
     WHERE review_id IN (SELECT r.id FROM professional_reviews r
                           JOIN professionals pr ON pr.id = r.professional_id
                          WHERE pr.user_id = ${userId})`;
  await tx`
    UPDATE professionals
    SET display_name = 'Former member', business_name = NULL, headline = NULL, bio = NULL,
        gstin = NULL, coa_registration_no = NULL, cover_file_id = NULL, logo_file_id = NULL,
        waiting_cover_file_id = NULL, waiting_logo_file_id = NULL, previous_slugs = '{}',
        budget_bands = '{}', languages = '{}', travel_limit_km = NULL, remote_ok = false,
        years_experience = NULL, team_size = NULL,
        slug = 'former-' || replace(id::text, '-', ''), deleted_at = coalesce(deleted_at, now())
    WHERE user_id = ${userId}`;
  // BF-131 / DS-058 (D-DS-331, [COUNSEL]): a homeowner's linked copy of this professional's
  // quotation stays with the homeowner's plan, with the name replaced.
  await tx`
    UPDATE plan_quotes SET professional_name_snapshot = 'Former Tatva professional'
    WHERE professional_id IN (SELECT id FROM professionals WHERE user_id = ${userId})`;
  await tx`
    UPDATE files SET deleted_at = coalesce(deleted_at, now())
    WHERE owner_user_id = ${userId} AND purpose <> 'message'`;
  await tx`
    DELETE FROM professional_categories WHERE professional_id IN
      (SELECT id FROM professionals WHERE user_id = ${userId})`;
  await tx`
    DELETE FROM professional_services WHERE professional_id IN
      (SELECT id FROM professionals WHERE user_id = ${userId})`;
  await tx`
    DELETE FROM professional_localities WHERE professional_id IN
      (SELECT id FROM professionals WHERE user_id = ${userId})`;
  // HZ-01 (0213): the pincodes they serve and the styles they work in.
  await tx`
    DELETE FROM professional_pincodes WHERE professional_id IN
      (SELECT id FROM professionals WHERE user_id = ${userId})`;
  await tx`
    DELETE FROM professional_styles WHERE professional_id IN
      (SELECT id FROM professionals WHERE user_id = ${userId})`;
  // DQ-2 (0142): the professional's quotation details (name, address, phone, email, payment words),
  // number counters and rate library. Rooms and items go with their project types (cascade).
  await tx`
    DELETE FROM pro_quote_profiles WHERE professional_id IN
      (SELECT id FROM professionals WHERE user_id = ${userId})`;
  // INT-04: the same details as printed on sent quotes, which stay with the client's project.
  await tx`
    UPDATE project_estimates SET business_snapshot = NULL
     WHERE business_snapshot IS NOT NULL AND project_id IN
       (SELECT p.id FROM projects p JOIN professionals pr ON pr.id = p.professional_id
         WHERE pr.user_id = ${userId})`;
  // The notes they wrote beside what a quote includes. What it includes stays.
  await tx`
    UPDATE lab_estimate_scopes SET scope = lab_scope_without_notes(scope)
     WHERE project_id IN
       (SELECT p.id FROM projects p JOIN professionals pr ON pr.id = p.professional_id
         WHERE pr.user_id = ${userId})`;
  // And every PDF drawn from their quotes, whoever asked for it: it prints the same details.
  await tx`
    UPDATE files SET deleted_at = coalesce(deleted_at, now()) WHERE id IN
      (SELECT x.file_id FROM project_estimate_exports x
         JOIN projects p ON p.id = x.project_id
         JOIN professionals pr ON pr.id = p.professional_id
        WHERE pr.user_id = ${userId})`;
  await tx`
    DELETE FROM project_estimate_exports WHERE requested_by_user_id = ${userId} OR project_id IN
      (SELECT p.id FROM projects p JOIN professionals pr ON pr.id = p.professional_id
        WHERE pr.user_id = ${userId})`;
  await tx`
    DELETE FROM pro_quote_counters WHERE professional_id IN
      (SELECT id FROM professionals WHERE user_id = ${userId})`;
  await tx`
    DELETE FROM pro_rate_project_types WHERE professional_id IN
      (SELECT id FROM professionals WHERE user_id = ${userId})`;
  // DQ-2: a share link opens a quotation to anyone holding it, so every link to a job ends when
  // either side's account is erased. The fee choice made through it stays, without the link.
  await tx`
    DELETE FROM project_estimate_shares
     WHERE created_by_user_id = ${userId}
        OR project_id IN (SELECT id FROM projects WHERE homeowner_user_id = ${userId})`;

  // Step 4: homeowner data.
  await tx`DELETE FROM homeowner_profiles WHERE user_id = ${userId}`;
  // TC-6a (D-TC-91): the person's "Not for me" list and chosen interests. The user row stays as a
  // tombstone, so the ON DELETE CASCADE on both tables never fires on its own.
  await tx`DELETE FROM studio_hidden WHERE user_id = ${userId}`;
  await tx`DELETE FROM user_interests WHERE user_id = ${userId}`;
  // TC-15 (D-EV-03): the person's "Real projects only" choice.
  await tx`DELETE FROM studio_preferences WHERE user_id = ${userId}`;
  // PT-01 (0216): the taste step's city, budget feel and card state (picks are user_interests).
  await tx`DELETE FROM member_discovery_prefs WHERE user_id = ${userId}`;
  // EC-007: the person's recently viewed Ideas (the tombstone user row keeps the cascade idle).
  await tx`DELETE FROM idea_views WHERE user_id = ${userId}`;
  // G-07 (0072): the member's design views for Trending.
  await tx`DELETE FROM design_views WHERE user_id = ${userId}`;
  // G-10 (0073): the project spine. First the person's own home projects lose their assets and
  // members (they also cascade with the projects further down), then the person's memberships of
  // other people's projects and the invitations they made, then the assets they added to other
  // people's projects (those projects keep everything else). Assets never own bytes; dropping them
  // releases the RESTRICT file references, so J-15 can remove the files marked deleted below.
  // INT-02 (0395): Tatva AI choices the person made on other people's projects, and a note they wrote
  // on someone else's choice. Their own projects' rows go with the assets below (cascade).
  await tx`DELETE FROM project_ai_selections WHERE created_by = ${userId}`;
  await tx`UPDATE project_ai_selections SET note = NULL, note_by = NULL WHERE note_by = ${userId}`;
  await tx`DELETE FROM project_assets
            WHERE project_id IN (SELECT id FROM home_projects WHERE owner_user_id = ${userId})`;
  await tx`DELETE FROM project_members
            WHERE project_id IN (SELECT id FROM home_projects WHERE owner_user_id = ${userId})`;
  await tx`DELETE FROM project_members WHERE user_id = ${userId} OR invited_by = ${userId}`;
  await tx`DELETE FROM project_assets WHERE added_by = ${userId}`;
  // HZ-08 (0270): a professional the person put on another member's shortlist, with the private note they
  // wrote. The person's own projects' lists cascade with the projects below.
  await tx`DELETE FROM project_shortlist WHERE added_by_user_id = ${userId}`;
  // 0335: a note they wrote on an entry someone else added. The entry stays with that project.
  await tx`UPDATE project_shortlist SET note = NULL, note_author_user_id = NULL
            WHERE note_author_user_id = ${userId}`;
  // HZ-06 (0331): the person's saved directory searches (their filters, pincode included). The user
  // row is kept and anonymised, so the foreign key never cascades.
  await tx`DELETE FROM saved_directory_searches WHERE user_id = ${userId}`;
  // HZ-08 (0334): professionals saved outside a project.
  await tx`DELETE FROM saved_professionals WHERE user_id = ${userId}`;
  // INT-03 (0333): the photo and styles sent with an enquiry, whichever of the two people is erased.
  await tx`DELETE FROM conversation_looks WHERE conversation_id IN
             (SELECT id FROM conversations WHERE homeowner_user_id = ${userId}
                 OR professional_id IN (SELECT id FROM professionals WHERE user_id = ${userId}))`;
  // INT-03 (0476): what they asked staff to look for, with the note.
  await tx`DELETE FROM look_requests WHERE user_id = ${userId}`;
  // HZ-09 (0271): the structured facts of the consultation requests the person sent (area, budget,
  // pincode, note). The first message stays with the conversation as any message does (KEEP).
  await tx`DELETE FROM consultation_requests WHERE requested_by_user_id = ${userId}`;
  // HZ-11: the erased professional's badge grants, staff reasons and dates.
  await tx`DELETE FROM professional_badges WHERE professional_id IN
             (SELECT id FROM professionals WHERE user_id = ${userId})`;
  await tx`DELETE FROM professional_complete_since WHERE professional_id IN
             (SELECT id FROM professionals WHERE user_id = ${userId})`;
  // PT-09 (0399): what the person follows, and who follows them; the questions they asked with their
  // answers, and every question asked of the erased professional, with their answer figures.
  await tx`
    DELETE FROM follows WHERE follower_user_id = ${userId}
      OR (target_kind = 'professional' AND target_id IN
            (SELECT id FROM professionals WHERE user_id = ${userId}))
      OR (target_kind = 'board' AND target_id IN
            (SELECT id FROM publications WHERE owner_user_id = ${userId}))`;
  await tx`
    DELETE FROM photo_questions WHERE asker_user_id = ${userId}
      OR professional_id IN (SELECT id FROM professionals WHERE user_id = ${userId})`;
  await tx`
    DELETE FROM professional_question_stats WHERE professional_id IN
      (SELECT id FROM professionals WHERE user_id = ${userId})`;
  // HZ-10 (0272, 0302): a lead's private note, hand moves and stored figures. Both ways: what the
  // erased professional wrote, and what a professional wrote about the erased homeowner. The
  // conversation and the professional row stay, so no cascade fires.
  await tx`
    DELETE FROM lead_notes WHERE
      professional_id IN (SELECT id FROM professionals WHERE user_id = ${userId})
      OR conversation_id IN (SELECT id FROM conversations WHERE homeowner_user_id = ${userId})`;
  await tx`
    DELETE FROM lead_stage_events WHERE
      professional_id IN (SELECT id FROM professionals WHERE user_id = ${userId})
      OR conversation_id IN (SELECT id FROM conversations WHERE homeowner_user_id = ${userId})`;
  await tx`
    DELETE FROM lead_pipeline WHERE
      professional_id IN (SELECT id FROM professionals WHERE user_id = ${userId})
      OR conversation_id IN (SELECT id FROM conversations WHERE homeowner_user_id = ${userId})`;
  await tx`
    DELETE FROM professional_metrics WHERE professional_id IN
      (SELECT id FROM professionals WHERE user_id = ${userId})`;
  // G-13 (0077): elements the person made in other members' canvases are those canvases' content: they
  // pass to the document's owner. The person's own canvases go (with a project they cascade too).
  await tx`
    UPDATE canvas_elements e SET created_by = d.owner_user_id
      FROM canvas_documents d
     WHERE e.document_id = d.id AND e.created_by = ${userId} AND d.owner_user_id <> ${userId}`;
  await tx`DELETE FROM canvas_documents WHERE owner_user_id = ${userId}`;
  // G-15 (0080): on other people's canvases their comments keep their rows with no body and no author
  // (as plan comments); their threads and versions keep their place with no person named; their read
  // markers and share links go; their exports go and the files are marked for J-15.
  await tx`
    UPDATE canvas_comments SET body = NULL, mentions = '{}', deleted_at = coalesce(deleted_at, now()),
                               author_user_id = NULL
     WHERE author_user_id = ${userId}`;
  await tx`UPDATE canvas_comments SET mentions = array_remove(mentions, ${userId}::uuid)
            WHERE ${userId}::uuid = ANY (mentions)`;
  await tx`UPDATE canvas_threads SET created_by = NULL WHERE created_by = ${userId}`;
  await tx`UPDATE canvas_threads SET resolved_by = NULL WHERE resolved_by = ${userId}`;
  await tx`UPDATE canvas_versions SET made_by = NULL WHERE made_by = ${userId}`;
  await tx`DELETE FROM canvas_comment_reads WHERE user_id = ${userId}`;
  // MB-07 (0361): and what they were asked to look at on other people's moodboards.
  await tx`DELETE FROM canvas_shares WHERE created_by = ${userId} OR invitee_user_id = ${userId}`;
  await tx`
    UPDATE files SET deleted_at = coalesce(deleted_at, now())
     WHERE id IN (SELECT file_id FROM canvas_exports WHERE requested_by = ${userId} AND file_id IS NOT NULL)`;
  await tx`DELETE FROM canvas_exports WHERE requested_by = ${userId}`;
  // MB-08 (0251): the person's Tatva AI assist runs on any moodboard go (their brief and picked saves);
  // the ai_runs row itself is erased with the other AI runs below.
  await tx`DELETE FROM canvas_assist_runs WHERE member_id = ${userId}`;
  // MB-03 (0360): what they asked to have cut out goes; the pictures made are their own files, which go
  // with the rest of their files, and an item on someone else's moodboard keeps its place.
  await tx`DELETE FROM canvas_cutout_jobs WHERE member_id = ${userId}`;
  // MB-3 (prompt 04 section 10, D-MB3-10): the person's boards go whole, their items and shares
  // cascading. A `board` card they posted stays with the conversation (messages are KEEP) and reads
  // "No longer shared" without the board name, because its board no longer exists. Ideas on other
  // members' boards that point at this person's photos stay and read as unavailable (the portfolio
  // step above clears their source through ON DELETE SET NULL).
  // TB-3 (D-TB-30): a `brief` card the person sent is a message too, so it stays with the conversation
  // under the same KEEP rule as their text messages; it carries a frozen snapshot and no file, and
  // their brief runs are erased with the other AI runs below.
  // A4 (D-A4-20): canvases and export rows cascade with the boards; any export PDF still waiting
  // for the sweep is marked deleted below with the AI files.
  // PT-08 (0260): published pages close first. The proof stays (hash, dates, statement version) but
  // the person's name, the board's title and the frozen items go.
  await tx`INSERT INTO publication_events (publication_id, kind, actor_user_id)
           SELECT id, 'withdrawn', ${userId} FROM publications
            WHERE owner_user_id = ${userId} AND status <> 'withdrawn'`;
  await tx`UPDATE publications
              SET status = 'withdrawn', withdrawn_at = coalesce(withdrawn_at, now()),
                  display_name = 'Former member', title = 'Former board'
            WHERE owner_user_id = ${userId}`;
  await tx`DELETE FROM publication_items
            WHERE publication_id IN (SELECT id FROM publications WHERE owner_user_id = ${userId})`;
  await tx`UPDATE publication_proofs
              SET display_name = 'Former member', title = 'Former board', items = '[]'::jsonb
            WHERE publication_id IN (SELECT id FROM publications WHERE owner_user_id = ${userId})`;
  await tx`DELETE FROM boards WHERE owner_user_id = ${userId}`;
  // PT-05 (0220): their places on other members' boards go; activity lines keep the change but no
  // longer name them (the subject id in `detail` is dropped with it).
  await tx`DELETE FROM board_members WHERE user_id = ${userId} OR invited_by = ${userId}`;
  await tx`DELETE FROM board_number_invites WHERE invited_by = ${userId}`;
  // PT-05 (0404): their comments there keep their rows with no words and no author, as moodboard comments.
  await tx`
    UPDATE board_comments SET body = NULL, deleted_at = coalesce(deleted_at, now()), author_user_id = NULL
     WHERE author_user_id = ${userId}`;
  await tx`DELETE FROM board_invite_links WHERE created_by = ${userId}`;
  await tx`UPDATE board_activity SET actor_user_id = NULL WHERE actor_user_id = ${userId}`;
  await tx`UPDATE board_activity SET detail = detail - 'user_id' WHERE detail->>'user_id' = ${userId}`;
  // EC-012 stage 1 = DS-037 (0052): plan room links go first (they would also cascade with either side).
  await tx`DELETE FROM plan_room_links WHERE owner_user_id = ${userId}`;
  // EC-018 (0065): links and conversation shares the person made, and any approval naming them, go
  // first (they also cascade with the projects deleted just below).
  // AI-12 FR-5 (0412): and what other people sent to them, with the note.
  await tx`
    DELETE FROM redesign_shares WHERE created_by = ${userId} OR recipient_user_id = ${userId}`;
  // P2.5 design parity (0140): what the person shared into an enquiry goes (items by cascade; the
  // board and plan conversation shares it points at go with their own rows).
  await tx`DELETE FROM enquiry_project_shares WHERE shared_by = ${userId}`;
  await tx`
    UPDATE design_projects SET approved_redesign_version_id = NULL, approved_by_user_id = NULL,
                               approved_at = NULL
     WHERE approved_by_user_id = ${userId}`;
  // ARD 03A: the person's AI Redesign workspace rows go first (they also cascade with the projects
  // just below); an edit names the version it started from (RESTRICT), so edits go before versions.
  // Their run step events go with the runs further down (ON DELETE CASCADE).
  // AI3-06 (0104): what Tatva AI remembers of the person's projects (the member's own words).
  await tx`DELETE FROM design_project_memory WHERE user_id = ${userId}`;
  // AI3-09 (0106): the person's furniture specs (their words and values).
  await tx`DELETE FROM furniture_specs WHERE owner_id = ${userId}`;
  // AI3-10 (0107): the person's check records (their typed sizes). Approvals keep only the ids.
  await tx`DELETE FROM validation_records WHERE owner_id = ${userId}`;
  // AI3-12 (0108): the person's revision reasons and preference pairs (ids and codes only).
  await tx`DELETE FROM design_revisions WHERE actor_id = ${userId}`;
  await tx`DELETE FROM ai_preference_pairs WHERE owner_id = ${userId}`;
  // AI-09 (0370): the pictures the person sent to makers and their shop choice. The products they
  // were shown go with their projects just below (ON DELETE CASCADE).
  await tx`DELETE FROM supplier_enquiry_pictures WHERE shared_by = ${userId}`;
  await tx`DELETE FROM shop_preferences WHERE user_id = ${userId}`;
  await tx`DELETE FROM workspace_turns WHERE user_id = ${userId}`;
  await tx`DELETE FROM workspace_edits WHERE user_id = ${userId}`;
  await tx`DELETE FROM workspace_references WHERE user_id = ${userId}`;
  await tx`DELETE FROM workspace_specs WHERE user_id = ${userId}`;
  // AI design slice (26-AI-DESIGN-PLATFORM): the person's room projects go whole, versions cascading.
  await tx`DELETE FROM design_projects WHERE owner_user_id = ${userId}`;
  // DS-063 (D-DS-252): drawing sheet exports the person asked for go (their PDFs are marked deleted
  // below for J-15, which removes the stored objects). Exports of the person's own plans would also
  // cascade with the plans just below; this removes any row first, whatever plan it points at.
  await tx`DELETE FROM plan_exports WHERE requested_by_user_id = ${userId}`;
  // EC-011a (D-EC-11A05): redesign PNG exports the person asked for go (they also cascade with the
  // projects deleted above); their files are marked deleted below for J-15.
  await tx`DELETE FROM redesign_exports WHERE requested_by_user_id = ${userId}`;
  // Scenario 2 W4.02 (0121): handover packs the person asked for go (their PDFs are marked deleted with
  // their other files below for J-15); the other person's packs of the same job stay theirs.
  await tx`DELETE FROM project_exports WHERE requested_by_user_id = ${userId}`;
  // BF-140 / DS-059 and DS-060 (D-DS rows): sharing and comments. Their memberships and the invitations
  // and links they made go; their comments on other people's plans keep the thread but lose the text
  // ("Comment removed") and the author; their mentions and read state go; threads they started or
  // resolved keep their place with no person named. Versions they saved as an editor on someone
  // else's plan stay (KEEP: the plan's history, shown as "Former member").
  await tx`DELETE FROM plan_members WHERE user_id = ${userId} OR invited_by = ${userId}`;
  await tx`DELETE FROM plan_shares WHERE created_by = ${userId}`;
  await tx`
    UPDATE plan_comments SET body = NULL, mentions = '{}', deleted_at = coalesce(deleted_at, now()),
                             author_user_id = NULL
     WHERE author_user_id = ${userId}`;
  await tx`UPDATE plan_comments SET mentions = array_remove(mentions, ${userId}::uuid)
            WHERE ${userId}::uuid = ANY (mentions)`;
  await tx`UPDATE plan_threads SET created_by = NULL WHERE created_by = ${userId}`;
  await tx`UPDATE plan_threads SET resolved_by = NULL WHERE resolved_by = ${userId}`;
  await tx`DELETE FROM plan_comment_reads WHERE user_id = ${userId}`;
  // BF-141 / DS-054 and DS-055 (D-DS rows, REVIEW; retention wording [COUNSEL]): as the owner,
  // reviews, visits, measurements and approvals of their plans cascade with the plans below, and
  // the wall photos taken on those visits are marked deleted for J-15 first. As a reviewer or a
  // visitor on someone else's plan, the record stays for that owner with the name replaced by
  // "Former Tatva professional" and no link to the person; their comments keep their text as part
  // of the owner's review record, with no author. Approvals keep their times with no person named.
  // The wall photos a visitor took are their own files and are marked deleted with their other files
  // below; the measured lengths stay in the owner's record.
  await tx`
    UPDATE files SET deleted_at = coalesce(deleted_at, now())
     WHERE id IN (SELECT ph.file_id FROM site_measurement_photos ph
                    JOIN site_measurements m ON m.id = ph.measurement_id
                    JOIN site_visits v ON v.id = m.visit_id
                    JOIN home_plans p ON p.id = v.plan_id
                   WHERE p.owner_user_id = ${userId})`;
  // Design parity P2.10 (0144): site capture. As the owner, a plan's captured readings, photo links
  // and notes cascade with the plan below, and the room photos on it are marked deleted for J-15
  // first. As an editor on someone else's plan, the readings and notes stay in that owner's record
  // with no person named ("a former member"); the photos they took are their own files and are
  // marked deleted with their other files below.
  await tx`
    UPDATE files SET deleted_at = coalesce(deleted_at, now())
     WHERE id IN (SELECT ph.file_id FROM site_capture_photos ph
                    JOIN home_plans p ON p.id = ph.plan_id
                   WHERE p.owner_user_id = ${userId})`;
  await tx`
    UPDATE site_capture_measurements SET measured_by_user_id = NULL
     WHERE measured_by_user_id = ${userId}`;
  await tx`UPDATE site_capture_photos SET added_by_user_id = NULL WHERE added_by_user_id = ${userId}`;
  await tx`
    UPDATE site_capture_notes SET updated_by_user_id = NULL WHERE updated_by_user_id = ${userId}`;
  await tx`
    UPDATE plan_reviews SET reviewer_user_id = NULL, reviewer_professional_id = NULL,
                            reviewer_name_snapshot = 'Former Tatva professional',
                            registration_body = NULL, registration_no_snapshot = NULL,
                            registration_checked_at = NULL
     WHERE reviewer_user_id = ${userId}`;
  await tx`UPDATE plan_review_comments SET author_user_id = NULL WHERE author_user_id = ${userId}`;
  await tx`
    UPDATE site_visits SET visitor_user_id = NULL, visitor_professional_id = NULL,
                           visitor_name_snapshot = 'Former Tatva professional'
     WHERE visitor_user_id = ${userId}`;
  await tx`
    UPDATE execution_approvals SET reviewer_user_id = NULL, reviewer_name_snapshot = 'Former Tatva professional'
     WHERE reviewer_user_id = ${userId}`;
  await tx`UPDATE execution_approvals SET withdrawn_by = NULL WHERE withdrawn_by = ${userId}`;
  // W0.04 (0093): the person's approvals rows stay (append-only, the dispute record); only the name
  // snapshot is replaced with the fixed former-member wording the freeze trigger allows.
  await tx`
    UPDATE approvals SET approver_name_snapshot = ${APPROVAL_FORMER_MEMBER}
     WHERE approver_user_id = ${userId} AND approver_name_snapshot <> ${APPROVAL_FORMER_MEMBER}`;
  // Scenario 2 W0.06 (0094): a design asset a supplier member uploaded belongs to the supplier; it
  // stays (its rights record is the supplier's) and no longer names the person.
  await tx`UPDATE design_assets SET created_by_user = NULL WHERE created_by_user = ${userId}`;
  // SI-003 (0069): a plan capture the person last changed on another member's plan stays with that
  // plan and no longer names them (their own plans' captures cascade with the plans below).
  await tx`UPDATE spatial_captures SET updated_by_user_id = NULL WHERE updated_by_user_id = ${userId}`;
  // Scenario 2 W1.07 (0097): a lock the person added to another member's plan stays in force (the
  // owner relies on it); it no longer names them or keeps their own words. Their own plans' locks
  // go with the plans below.
  await tx`
    UPDATE plan_locks SET created_by = NULL, created_by_name_snapshot = NULL,
                          lock = jsonb_set(lock, '{quote}', 'null'::jsonb)
     WHERE created_by = ${userId}`;
  await tx`UPDATE plan_locks SET removed_by = NULL WHERE removed_by = ${userId}`;
  // Plan Studio (PS-1, D-PS-15): the person's home plans go whole, versions cascading (0090 lets a
  // version go only with its plan). BF-131 / DS-058 quote links and their acceptance history go with
  // the plans too: that record is the homeowner's own (W0.02 decision, written in migration 0090).
  // A link or an acceptance the person made on a plan that is not theirs (none can be made through
  // the API) is another member's record: it stays, with the name replaced, as 0090 RESTRICT requires.
  await tx`
    UPDATE plan_quotes SET linked_by_name_snapshot = 'Former Tatva member'
     WHERE linked_by_user_id = ${userId}`;
  await tx`
    UPDATE plan_quote_acceptances SET by_name_snapshot = 'Former Tatva member'
     WHERE by_user_id = ${userId}`;
  // Scenario 2 W3.01 (0110): a specification line the person wrote on another member's plan stays
  // (it is that plan's record) with no author; lines on their own plans go with the plans.
  await tx`UPDATE spec_items SET created_by = NULL WHERE created_by = ${userId}`;
  // Scenario 2 W3.02 (0111): a sample the person asked for or photographed on another member's plan
  // stays with that plan (the decision is in approvals) and no longer names them; their photo file is
  // marked deleted with their other files, and the purge clears the link (0111 allows only that).
  await tx`UPDATE spec_samples SET requested_by = NULL WHERE requested_by = ${userId}`;
  await tx`UPDATE spec_samples SET recorded_by = NULL WHERE recorded_by = ${userId}`;
  // Scenario 2 W4.04 (0116): the person's evidence photos on a job go (their files are marked deleted
  // with their other files); milestones and their date history stay for the other person of the job
  // (D-PR-19), with the mover no longer named.
  await tx`DELETE FROM project_evidence WHERE uploaded_by_user_id = ${userId}`;
  await tx`
    UPDATE project_milestone_date_changes SET changed_by_user_id = NULL
     WHERE changed_by_user_id = ${userId}`;
  // Rooms they showed a professional go (0461), also from conversations that are kept.
  await tx`DELETE FROM room_shares WHERE owner_user_id = ${userId}`;
  // AHS-P02.4 (0129): geometry previews the person asked for, on any plan, go (derived and rebuilt
  // on demand from the plan's own spec); the rest go with their plans just below.
  await tx`DELETE FROM geometry_jobs WHERE requested_by = ${userId}`;
  await tx`DELETE FROM home_plans WHERE owner_user_id = ${userId}`;
  // EC-018 (0065): checklist steps they wrote go, and a step they ticked keeps its tick with no
  // person named (steps also cascade with the home projects just below).
  await tx`DELETE FROM home_project_steps WHERE created_by = ${userId}`;
  await tx`UPDATE home_project_steps SET done_by = NULL WHERE done_by = ${userId}`;
  // BF-081 / DS-009: then the person's home projects (plans point at them with RESTRICT).
  await tx`DELETE FROM home_projects WHERE owner_user_id = ${userId}`;
  // INT-07 (0385): stages they marked "Not needed" on someone else's project.
  await tx`DELETE FROM home_project_stage_skips WHERE user_id = ${userId}`;
  // INT-05 (0385): why they declined a quote, in their own words. The declined version stays.
  await tx`
    UPDATE project_estimates SET decline_reason = NULL
     WHERE decline_reason IS NOT NULL AND decided_by_user_id = ${userId}`;
  // TB-11 (D-TB-112): the person's professional documents go, drafts and sent ones. A `document` card
  // they sent is a message and stays with the conversation under the KEEP rule, with its frozen snapshot.
  await tx`DELETE FROM pro_documents WHERE author_user_id = ${userId}`;
  // MB-8 (prompt 09 section 10 item 13): the person's AI runs go whole, outputs cascading; their AI
  // input photos and outputs are marked deleted for J-15; usage rows go. Boards were deleted just
  // above, so no board item of theirs still points at an output (board_items FK is SET NULL).
  await tx`
    UPDATE files SET deleted_at = coalesce(deleted_at, now())
     WHERE owner_user_id = ${userId}
       AND purpose IN ('ai_input', 'ai_output', 'board_export', 'plan_export', 'redesign_export',
                       'ai_master', 'ai_mask', 'ai_reference', 'plan_input', 'geometry_preview')`;
  // EC-008: the person's saved rooms go (their photos were marked deleted just above); room
  // findings cascade with the runs.
  await tx`DELETE FROM room_photo_sets WHERE user_id = ${userId}`;
  // G-24: the credit history goes before the runs it names, then the balance.
  await tx`DELETE FROM credit_ledger WHERE user_id = ${userId}`;
  await tx`DELETE FROM credit_accounts WHERE user_id = ${userId}`;
  // 0478: the money was spent, so the row stays, without whose it was.
  await tx`UPDATE ai_credit_calls SET user_id = NULL, project = NULL WHERE user_id = ${userId}`;
  await tx`DELETE FROM ai_runs WHERE user_id = ${userId}`;
  await tx`DELETE FROM ai_usage WHERE user_id = ${userId}`;
  // EC-017 (D-EC-1710): the person's "Ask the supplier" enquiries go whole (messages cascade). A
  // supplier membership ends with its phone number cleared; replies they wrote for a supplier keep
  // their text with no person named.
  await tx`DELETE FROM catalogue_supplier_enquiries WHERE user_id = ${userId}`;
  await tx`
    UPDATE catalogue_supplier_members
       SET status = 'removed', removed_at = coalesce(removed_at, now()), phone = NULL, user_id = NULL,
           removed_reason = coalesce(removed_reason, 'Account deleted')
     WHERE user_id = ${userId}`;
  await tx`UPDATE catalogue_supplier_enquiry_messages SET sender_user_id = NULL WHERE sender_user_id = ${userId}`;
  await tx`UPDATE catalogue_suppliers SET profile_draft_by = NULL WHERE profile_draft_by = ${userId}`;

  // Step 5: access and transient rows.
  await tx`DELETE FROM devices WHERE user_id = ${userId}`; // P11: no push reaches an erased person
  await tx`DELETE FROM sessions WHERE user_id = ${userId}`;
  await tx`DELETE FROM idempotency_keys WHERE user_id = ${userId}`;
  await tx`DELETE FROM otp_challenges WHERE user_id = ${userId}`;
  await tx`DELETE FROM data_requests WHERE user_id = ${userId} AND kind = 'export'`;
  await tx`DELETE FROM user_roles WHERE user_id = ${userId}`;
  await tx`DELETE FROM notification_preferences WHERE user_id = ${userId}`;
  await tx`DELETE FROM accessibility_preferences WHERE user_id = ${userId}`; // SMC-29
  await tx`DELETE FROM member_last_opened WHERE user_id = ${userId}`; // INT-08
  await tx`DELETE FROM notifications WHERE user_id = ${userId}`; // deliveries cascade
  // P10 (07 step 5, blocks ERASE): the person's blocks, both ways. The user row stays as a
  // tombstone, so the foreign key cascade alone would never remove them.
  await tx`DELETE FROM blocks WHERE blocker_user_id = ${userId} OR blocked_user_id = ${userId}`;

  // Step 6: other members' notifications no longer point at the person ("Former member" is
  // rendered by the API for a null actor; notifications with an actor arrive with messaging, P9).
  await tx`UPDATE notifications SET actor_user_id = NULL WHERE actor_user_id = ${userId}`;

  // Step 7: analytics rows lose the person.
  await tx`
    UPDATE analytics_events
    SET user_id = NULL,
        anonymous_id = NULL,
        forward_state = CASE WHEN forward_state = 'pending' THEN 'never'::analytics_forward_state
                             ELSE forward_state END
    WHERE user_id = ${userId}`;
  // ANL §7.2 (P15 7.9, P15.5-3): in anyone's rows, a prop or entity naming this person or their
  // professional record now reads "deleted" (a profile view, a subject id). Ids only were ever
  // stored, so nothing else in a row can name them. A full read of the table: fine at pilot volume.
  await tx`
    WITH gone AS (
      SELECT ${userId}::uuid AS id
      UNION SELECT id FROM professionals WHERE user_id = ${userId}
    )
    UPDATE analytics_events e
       SET props = (SELECT jsonb_object_agg(p.key, CASE WHEN p.value #>> '{}' IN (SELECT id::text FROM gone)
                                                       THEN '"deleted"'::jsonb ELSE p.value END)
                      FROM jsonb_each(e.props) AS p),
           entity_id = CASE WHEN e.entity_id IN (SELECT id FROM gone) THEN NULL ELSE e.entity_id END
     WHERE e.entity_id IN (SELECT id FROM gone)
        OR EXISTS (SELECT 1 FROM jsonb_each(e.props) AS p
                    WHERE jsonb_typeof(p.value) = 'string' AND p.value #>> '{}' IN (SELECT id::text FROM gone))`;

  // A lead the person became (P8, `leads.converted_user_id`): J-18 never erases a converted lead,
  // so its contact fields go here and the link to the person with them; the row keeps kind,
  // category, locality, source and status, as J-18 leaves it (TC14.4 deletion diff, D-TC-111).
  await tx`
    UPDATE leads
       SET name = NULL, phone = NULL, email = NULL, message = NULL,
           erased_at = coalesce(erased_at, now()), converted_user_id = NULL
     WHERE converted_user_id = ${userId}`;

  // Step 8 (P10): reports are kept (07 §9.1 KEEP) but lose what the person wrote in them.
  await tx`UPDATE reports SET note = NULL WHERE reporter_user_id = ${userId} AND note IS NOT NULL`;
  // PT-10 (0285): a counter-notice and an appeal are kept the same way, without the words.
  await tx`UPDATE removal_requests SET counter_notice_text = NULL
            WHERE counter_notice_by = ${userId} AND counter_notice_text IS NOT NULL`;
  await tx`UPDATE moderation_appeals SET reason = NULL
            WHERE requested_by = ${userId} AND reason IS NOT NULL`;

  // Step 9: tombstone (07 §9.1 users ANONYMISE, §9.3). The phone can register a new account.
  await tx`
    UPDATE users
    SET status = 'deleted',
        deleted_at = now(),
        phone = NULL,
        google_sub = NULL,
        name = NULL,
        email = NULL,
        email_verified_at = NULL,
        email_verification_token_hash = NULL,
        email_verification_expires_at = NULL,
        active_role = NULL,
        suspended_at = NULL,
        suspension_reason_code = NULL,
        contact_warning_seen_at = NULL,
        last_seen_at = NULL
    WHERE id = ${userId}`;
}
